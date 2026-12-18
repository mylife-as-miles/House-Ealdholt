import test from 'node:test'
import assert from 'node:assert/strict'
import {cast} from './market.mjs'
import {createResponse,lanes} from './response.mjs'
import {partition} from './destruction.mjs'
import {EALDHOLT_VILLAGE_POPULATION as pop} from '../../../shared/legacy/aethelgard/characters/village-population.ts'
import {createBuildingConflagration,stepBuildingConflagration} from '../../../shared/legacy/aethelgard/observer/building-conflagration.ts'
import {createVillageBuildingDamage} from '../../../shared/legacy/aethelgard/observer/building-damage.ts'
import {requestLocalBuildingRebuild} from '../../../shared/legacy/aethelgard/observer/building-disaster-session.ts'
import {parseObserverSave,serializeObserverSave} from '../../../shared/legacy/aethelgard/observer/observer-save.ts'

const sk={land:{height:()=>0,riverDist:()=>({d:1})},colliders:{resolve(){}}}
const worldKey='fire-test'
function incident(id){
  const actors=cast(pop)
  const binding={buildingId:id,siteIndex:0,catalogueId:'bacuch-1565-homes',profile:'desktop',sourceSha256:'a'.repeat(64)}
  const [x,z]=actors.find(a=>a.home===id).path[0]
  const buildings=[{binding,position:[x,0,z-4],bounds:{min:[x-3,0,z-7],max:[x+3,6,z-1]},parts:[],bearing:'east',outward:[1,0,0]}]
  const team=createResponse(sk,actors,buildings)
  const fire=createBuildingConflagration({worldKey,seed:worldKey,buildings,absoluteMinute:540})
  const {state}=stepBuildingConflagration(fire,{absoluteMinute:540,damageOutcome:{worldKey,raidId:'raid-540-1',startMinute:540,settledMinute:540,outcome:'burned',binding,targetLabel:id}})
  const save={...parseObserverSave(null,worldKey),buildingFire:{status:'valid',state}}
  return {save,team,buildings,binding}
}
function next(s,team){
  const f=s.buildingFire.state
  const {state}=stepBuildingConflagration(f,{absoluteMinute:f.absoluteMinute+1,weather:[{atMinute:f.absoluteMinute,rain:0,windX:0,windZ:0}]})
  return team.advance({...s,buildingFire:{status:'valid',state}})
}
test('well crew must arrive, water receipts extinguish a near house and survive reload',()=>{
  let {save,team}=incident('rych')
  assert.equal(team.jobs(save,540).size,1)
  save=next(save,team)
  assert.equal(save.buildingFire.state.deliveryIds.length,0)
  for(let i=0;i<14;i++)save=next(save,team)
  const round=parseObserverSave(serializeObserverSave(save),worldKey)
  assert.equal(round.buildingFire.state.buildings[0].phase,'extinguished')
  assert.equal(round.buildingFire.state.buildings[0].collapsedAtMinute,null)
  assert.ok(round.buildingFire.state.deliveryIds.length>=2)
})
test('dry distant fire collapses, then reserves 12 timber, delivers once and restores only after 180 worker minutes',()=>{
  let {save,team,buildings,binding}=incident('log3_2')
  for(let i=0;i<34;i++)save=next(save,team)
  const f=save.buildingFire.state
  assert.ok(f.buildings[0].collapsedAtMinute)
  const atMinute=f.absoluteMinute
  const order={population:pop,worldKey,binding,atMinute,buildings,stations:[],workerIds:team.workers(binding),proceduralWorkers:team.workers}
  save.buildingDamage={status:'valid',state:createVillageBuildingDamage(worldKey,atMinute)}
  assert.equal(requestLocalBuildingRebuild(save,order).ok,false)
  save.buildingDamage.state={...save.buildingDamage.state,timber:12}
  assert.equal(requestLocalBuildingRebuild(save,{...order,proceduralWorkers:undefined}).ok,false)
  const result=requestLocalBuildingRebuild(save,order)
  assert.equal(result.ok,true,result.reason)
  save=result.save
  assert.equal(save.buildingDamage.state.timber,0)
  for(let i=0;i<68;i++)save=next(save,team)
  save=parseObserverSave(serializeObserverSave(save),worldKey)
  assert.equal(save.buildingFire.state.buildings[0].repairTimber,12)
  assert.ok(save.buildingFire.state.buildings[0].repairLabour>0)
  assert.deepEqual(team.advance(save),save)
  for(let i=0;i<75;i++)save=next(save,team)
  const check=parseObserverSave(serializeObserverSave(save),worldKey)
  assert.equal(check.buildingFire.state.buildings[0].phase,'sound')
  assert.ok(check.localRebuildOrders.state.orders[0].completedAtMinute)
})
test('terrain lanes go around obstructions and reject blocked starts',()=>{
  const route=lanes({...sk,colliders:{resolve(p){if(p[0]===0&&Math.abs(p[2])<2)p[0]++}}})
  assert.equal(route([0,0],[2,0]),null)
  assert.ok(route([-2,0],[2,0]).some(p=>Math.abs(p[1])>=2))
})
test('fragment draws conserve all source triangles and solid material boundaries',()=>{
  const positions=new Float32Array(48)
  for(let i=3;i<6;i++)positions.fill(4,i*8,i*8+3)
  const chunks=partition(positions,[0,1,2,3,4,5],3,p=>p,incident('rych').buildings[0])
  assert.equal(chunks.length,2)
  assert.deepEqual(chunks.flatMap(c=>c.indices),[0,1,2,3,4,5])
  assert.deepEqual(chunks.map(c=>c.solid),[3,0])
})
test('saved fire catalogue order is independent of procedural instance order',()=>{
  const {team,binding}=incident('log3_2')
  const row={binding,phase:'charred',ignition:{minute:540,outcome:{raidId:'raid-540-1'}}}
  const save={buildingFire:{state:{buildings:[{phase:'sound',binding:{siteIndex:1}},row]}},
    localRebuildOrders:{state:{orders:[{binding,completedAtMinute:null,orderedAtMinute:570,
      incidentId:'building-fire:raid-540-1:0:540',workerIds:team.workers(binding)}]}}}
  const jobs=team.jobs(save,620)
  assert.equal(jobs.size,2)
  for(const job of jobs.values())assert.equal(job.clip,'work_hammer_bench')
})
