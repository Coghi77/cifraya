import test from 'node:test';
import assert from 'node:assert/strict';
import {pixelStats} from '../dist/metaStats.js';

const run=()=>pixelStats(new Date('2026-12-01T06:00Z'),new Date('2026-12-02T06:00Z'),'WEB_ONLY','secret-test','123');
test('reads hourly stats only within the local day and follows cursors on Meta only',async t=>{
 let calls=0;
 t.mock.method(globalThis,'fetch',async (url,options)=>{
   assert.equal(url.hostname,'graph.facebook.com');
   assert.equal(url.searchParams.get('event_source'),'WEB_ONLY');
   assert.equal(options.headers.Authorization,'Bearer secret-test');
   assert.equal(url.href.includes('secret-test'),false);
   if(calls++) {
     assert.equal(url.searchParams.get('after'),'next');
     return Response.json({data:[{start_time:'2026-12-01T07:00Z',data:[{event:'Purchase',count:1}]}]});
   }
   return Response.json({data:[
     {start_time:'2026-12-01T06:00Z',data:[{value:'Purchase',count:'2'},{value:'Custom',count:5}]},
     {start_time:'2026-12-02T06:00Z',data:[{value:'Purchase',count:7}]}
   ],paging:{next:'https://example.org',cursors:{after:'next'}}});
 });
 assert.deepEqual(await run(),{counts:{Purchase:3,Custom:5},hourly:[
   {time:Date.parse("2026-12-01T06:00Z"),counts:{Purchase:2,Custom:5}},
   {time:Date.parse("2026-12-01T07:00Z"),counts:{Purchase:1}}
 ]});
});
test('denied token never exposes Graph response',async t=>{
 t.mock.method(globalThis,'fetch',async()=>Response.json({error:{code:190,message:'secret-test'}},{status:400}));
 assert.deepEqual(await run(),{error:'permission',diagnostic:'190'});
});
test('partial stats are unavailable instead of zero',async t=>{
 t.mock.method(globalThis,'fetch',async()=>Response.json({data:[],paging:{next:'more'}}));
 assert.deepEqual(await run(),{error:'unavailable',diagnostic:'pagination'});
});
