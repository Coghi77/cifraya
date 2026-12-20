import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const source = readFileSync(new URL('../src/metaPixel.ts', import.meta.url), 'utf8').replace('import.meta.env.VITE_META_PIXEL_ID', 'undefined');
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
function setup() {
  const calls = [], stored = new Map();
  const context = { exports: {}, window: { location: { pathname: '/rifa/test', search: '' }, fbq: (...args) => calls.push(args), addEventListener() {} }, history: { pushState() {} }, queueMicrotask, sessionStorage: { getItem: key => stored.get(key), setItem: (key, value) => stored.set(key, value) } };
  vm.runInNewContext(js, context);
  context.exports.startMetaPixel();
  return { context, calls, track: context.exports.trackRaffleStep };
}
test('funnel milestones deduplicate per raffle and omit personal data', () => {
  const { track, calls } = setup();
  const raffle = { slug: 'anniversary', buyerName: 'Never send this' };
  track('PackageSelected', raffle, 3, 'manual');
  track('PackageSelected', raffle, 5, 'manual');
  track('NumbersSelected', raffle, 3, 'manual');
  const custom = calls.filter(call => call[0] === 'trackCustom');
  assert.equal(custom.length, 2);
  assert.deepEqual(Object.keys(custom[0][2]), ['content_ids', 'num_items', 'selection_mode']);
});
test('admin and test raffles are excluded; tracking errors cannot break checkout', () => {
  const { track, calls, context } = setup();
  track('ReservationCreated', { slug: 'test', isTest: true }, 3, 'random');
  context.window.location.pathname = '/estudio-vnova';
  track('ReservationCreated', { slug: 'real' }, 3, 'random');
  assert.equal(calls.filter(call => call[0] === 'trackCustom').length, 0);
  context.window.location.pathname = '/rifa/real';
  context.window.fbq = () => { throw new Error('blocked'); };
  assert.doesNotThrow(() => track('ReservationCreated', { slug: 'real' }, 3, 'random'));
});

test('checkout and proof stages count once per tab even on retries',()=>{
  const {context,calls,track}=setup();
  const raffle={slug:'demo',title:'Demo'};
  for(let i=0;i<2;i++){
    context.exports.trackInitiateCheckout(raffle,2000,2);
    for(const step of ['ProofSelected','ProofUploadFailed','ProofUploaded']) track(step,raffle,2,'random');
  }
  assert.equal(calls.filter(c=>c[1]==='InitiateCheckout').length,1);
  assert.deepEqual(calls.filter(c=>c[0]==='trackCustom').map(c=>c[1]),['CheckoutOpened','ProofSelected','ProofUploadFailed','ProofUploaded']);
});

test('all custom events deduplicate on retries and never fire in preview',()=>{
  const {context,track,calls}=setup();
  const steps=['PackageSelected','NumberSelectionStarted','NumbersSelected','ReservationSubmitted','ReservationCreated','ReservationFailed','ProofSelected','ProofUploaded','ProofUploadFailed','HoldExpired','NumberSelectionFailed','CheckoutOpened','CheckoutClosed','FormStarted'];
  for(const path of ['/estudio-vnova/vista-previa','/rifa/test','/rifa/test']){
    context.window.location.pathname=path;
    for(const step of steps)track(step,{slug:path},2,'random');
  }
  assert.deepEqual(calls.filter(c=>c[0]==='trackCustom').map(c=>c[1]),steps);
});
test('confirmed SINPE counts once even if storage is blocked, and excludes test orders',()=>{
  const {context,calls}=setup();
  const order={status:'CONFIRMED',paymentMethod:'SINPE',confirmedAt:new Date().toISOString(),totalCrc:2000,orderNumber:42};
  for(const patch of [{campaign:{isTest:true}},{paymentMethod:'CASH'},{status:'PENDING_REVIEW'},{confirmedAt:null},{confirmedAt:'2000-01-01'}])context.exports.trackPurchase({...order,...patch});
  assert.equal(calls.filter(c=>c[1]==='Purchase').length,0);
  for(let i=0;i<5;i++)context.exports.trackPurchase(order);
  assert.deepEqual(calls.filter(c=>c[1]==='Purchase').map(c=>c[3].eventID),['purchase-42']);
});
test('repeat initialization, same URL and private order paths do not add PageViews',async()=>{
  const {context,calls}=setup();
  context.exports.startMetaPixel();
  context.history.pushState(); await Promise.resolve();
  context.window.location.pathname='/pedido';
  context.history.pushState();await Promise.resolve();
  assert.equal(calls.filter(c=>c[1]==='PageView').length,1);
});

test('browser and server share one PageView identifier without query parameters',async()=>{
  const {context,calls}=setup();
  const sent=[];
  context.crypto={randomUUID:()=> '84893ea3-1670-4fcb-b17e-7874bdd09caa'};
  context.document={cookie:'_fbp=fb.1.123.456'};
  context.fetch=async(_,options)=>sent.push(JSON.parse(options.body));
  context.window.location.pathname='/ganadores';
  context.window.location.search='?utm_campaign=test';
  context.history.pushState();await Promise.resolve();
  context.history.pushState();await Promise.resolve();
  assert.equal(sent.length,1);
  assert.equal(sent[0].path,'/ganadores');
  assert.equal(sent[0].eventId,calls.filter(c=>c[1]==='PageView').at(-1)[3].eventID);
});
test('ViewContent fires once per raffle and excludes test mode',()=>{
  const {context,calls}=setup();
  const raffle={slug:'demo',title:'Demo',priceCrc:2000};
  context.exports.trackViewContent({...raffle,isTest:true});
  assert.equal(calls.filter(c=>c[1]==='ViewContent').length,0);
  context.exports.trackViewContent(raffle);context.exports.trackViewContent(raffle);
  assert.equal(calls.filter(c=>c[1]==='ViewContent').length,1);
});

test('public visits include closed pages once, survive blocked storage and exclude private paths',async()=>{
 const {context,calls}=setup();
 const posts=[];
 Object.assign(context,{crypto,URLSearchParams,innerWidth:360,location:context.window.location,
   sessionStorage:{getItem(){throw Error()},setItem(){throw Error()}},
   fetch:async(url,options)=>{posts.push(JSON.parse(options.body));return {ok:true}}});
 const visit=context.exports.measurePublicVisit;
 const before=calls.length;
 for(const path of ['/estudio-vnova','/estudio-vnova/vista-previa','/pedido','/unknown']){
   context.location.pathname=path;
   visit(true);visit(false);
 }
 assert.equal(posts.length,0);
 for(const path of ['/','/ganadores','/buscar-boletos','/rifa/test']){
   context.location.pathname=path;
   visit(null);visit(true);
 }
 visit(false);visit(false);
 assert.deepEqual(posts.map(p=>p.step),['ComingSoon','Landing']);
 assert.equal(posts[0].session,posts[1].session);
 assert.equal(posts[0].device,'Móvil');
 assert.equal(calls.length,before);
});
