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
