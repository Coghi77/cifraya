import test from 'node:test';
import assert from 'node:assert/strict';
import {visit,filters} from '../dist/analytics.js';
import {pagePayload} from '../dist/metaConversions.js';

const example={visitor:crypto.randomUUID(),session:crypto.randomUUID(),device:'Móvil',source:'promo_1',campaignId:'demo',step:'CheckoutOpened'};
test('browser cannot declare a sale or attach private data',()=>{
  assert.equal(visit.safeParse(example).success,true);
  for(const change of [{step:'Purchase'},{buyerPhone:'12345678'},{step:'ReservationCreated'},{campaignId:''},{source:'test@example.org'},{step:'Landing'}]){
    assert.equal(visit.safeParse({...example,...change}).success,false);
  }
});
test('dashboard accepts CR periods and rejects reversed or impossible dates',()=>{
  assert.equal(filters.safeParse({dateFrom:'2026-10-12',dateTo:'2026-10-12',campaignId:'demo'}).success,true);
  assert.equal(filters.safeParse({dateFrom:'2026-10-12',dateTo:'2026-10-01'}).success,false);
  assert.equal(filters.safeParse({dateFrom:'2026-02-30'}).success,false);
});
test('CAPI uses the browser PageView id without order details',()=>{
  const id=crypto.randomUUID();
  const event=pagePayload(id,'/rifa/demo','fb.1.123.456','test');
  assert.equal(event.event_id,id);
  assert.equal(event.event_name,'PageView');
  assert.equal(new URL(event.event_source_url).pathname,'/rifa/demo');
  assert.deepEqual(Object.keys(event.user_data),['fbp','client_user_agent']);
});

test('CAPI purchase identifier and value agree with the browser for order 42',async()=>{
  const {purchasePayload}=await import('../dist/metaConversions.js');
  const payload=purchasePayload({orderNumber:42,confirmedAt:new Date(),totalCrc:2000,buyerName:'Prueba local',buyerEmail:'qa@example.invalid',buyerPhone:'00000000',campaign:{title:'Demo',slug:'demo'}},'https://example.invalid');
  assert.equal(payload.event_id,'purchase-42');
  assert.equal(payload.event_name,'Purchase');
  assert.equal(payload.custom_data.value,2000);
  assert.equal(payload.custom_data.currency,'CRC');
});

test('closed and open visits use the site scope only',()=>{
 for(const step of ['ComingSoon','Landing']){
   assert.equal(visit.safeParse({...example,step,campaignId:''}).success,true);
   assert.equal(visit.safeParse({...example,step}).success,false);
 }
});
