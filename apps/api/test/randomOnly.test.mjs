import test from 'node:test';
import assert from 'node:assert/strict';
import {selectNumbers} from '../dist/selectionHolds.js';

const campaign = {id:'test',invertedEnabled:true,numberWidth:2};
function draw(existing, values) {
  const tx = {
    $queryRaw: async()=>[],
    campaign:{findUnique:async()=>({status:'LIVE'})},
    numberProposal:{findUnique:async()=>existing,upsert:async({update})=>({...update,changesUsed:0})},
    entryNumber:{updateMany:async({where})=>({count:where.value.in?.length || 0}),count:async()=>2}
  };
  return selectNumbers({$transaction:fn=>fn(tx)},campaign,'session',{quantity:2,values,includeInverted:true});
}
const current = {quantity:2,values:[54,12],expiresAt:new Date(Date.now()+60000),changesUsed:0};
test('only the existing random selection can be reaffirmed', async()=>{
  for(const existing of [null,current,{...current,consumedAt:new Date()},{...current,expiresAt:new Date(0)}]){
    await assert.rejects(draw(existing, existing===current?[12,13]:[54,12]),/NUMBER_UNAVAILABLE/);
  }
  await assert.rejects(draw(current,[54]),/NUMBER_UNAVAILABLE/);
  const result=await draw(current,[54,12]);
  assert.deepEqual(result.values,[54,12]);
  assert.deepEqual(result.invertedValues,[45,21]);
});
