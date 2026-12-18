import {cast} from './market.mjs'
import {villageSite,houseCatalogue,adoptGuardhouse} from './site.mjs'
import {createBuildingConflagration,stepBuildingConflagration} from "../../../shared/legacy/aethelgard/observer/building-conflagration.ts"
import {EALDHOLT_VILLAGE_POPULATION as pop} from '../../../shared/legacy/aethelgard/characters/village-population.ts'
import {createVillagePopulationStore} from '../../../shared/legacy/aethelgard/characters/village-population-store.ts'
import {advanceBuildingDisasterProjection} from '../../../shared/legacy/aethelgard/observer/building-disaster-projection.ts'
import {createBuildingDisasterFrame} from '../../../shared/legacy/aethelgard/observer/building-disaster-view.ts'
import {parseObserverSave,serializeObserverSave} from '../../../shared/legacy/aethelgard/observer/observer-save.ts'
import test from 'node:test'
import assert from 'node:assert/strict'

test('Bacúch buildings attach to the original fire and population checkpoint across reloads',()=>{
  const actors=cast(pop)
  const site=villageSite(actors,()=>0,'a'.repeat(64))
  const sk={HOMES:[...new Set(actors.map(a=>a.home))].map((key,i)=>({key,t:{m:i},S:{X:4,Z:3,crown:6}})),m4:{transformPoint:(i,[x,y,z])=>[x+20*i,y,z]},land:{height:()=>0}}
  const source=houseCatalogue(sk,site,actors)
  const sites=source.buildings.map(({binding,bearing})=>({buildingBinding:binding,bearing,index:binding.siteIndex}))
  let t=1000
  const key='test-world'
  const store=createVillagePopulationStore({entryIdentity:key,storage:null,at:()=>t})
  store.attachSite(site)
  let save=parseObserverSave(null,key)
  assert.equal(source.buildings.length,20)
  assert.equal(source.associations.length,100)
  for(let i=0;i<3;i++){
   const canonical=store.advance()
   const result=advanceBuildingDisasterProjection(save,{canonical,requestedMilliseconds:t-1000,sites,buildings:source.buildings,site,maxWorldMinutes:4,
   repairStationsAt:()=>[],frameAt:(s,minute)=>createBuildingDisasterFrame(s,{...source,absoluteMinute:minute,populationSnapshot:canonical,secondsPerWorldMinute:4})})
   assert.equal(result.status,'ready',result.error)
   assert.equal(result.sample.residents.length,100)
   assert.equal(result.sample.time.absoluteWorldMinute,540+i)
   save=parseObserverSave(serializeObserverSave(result.save),key)
   assert.equal(save.buildingEmergency.status,'valid')
   assert.equal(save.buildingFire.state.buildings.length,20)
   t+=4000
  }
  store.dispose()
})

test('adding the guard lodge preserves existing fires only for a matching village',()=>{
  const actors=cast(pop)
  const site=villageSite(actors,()=>0,'a'.repeat(64))
  const sk={HOMES:[...new Set(actors.map(a=>a.home))].filter(k=>k!=='guardhouse')
    .map((key,i)=>({key,t:{m:i},S:{X:4,Z:3,crown:6}})),
    models:{list:[{k:{name:'guardhouse'},m:19}]},
    m4:{transformPoint:(i,[x,y,z])=>[x+20*i,y,z]},land:{height:()=>0}}
  const {buildings,associations}=houseCatalogue(sk,site,actors)
  assert.equal(buildings.length,20)
  assert.equal(associations.length,100)
  assert.equal(buildings[19].binding.buildingId,'guardhouse')
  const worldKey='test-world'
  const fire=createBuildingConflagration({worldKey,absoluteMinute:540,seed:'test',buildings:buildings.slice(0,19)})
  const {state}=stepBuildingConflagration(fire,{absoluteMinute:540,damageOutcome:{
    worldKey,raidId:'raid-540-1',startMinute:540,settledMinute:540,outcome:'burned',
    binding:buildings[0].binding,targetLabel:'test'}})
  const saved={buildingFire:{status:'valid',state}}
  const upgraded=adoptGuardhouse(saved,buildings)
  const rows=upgraded.buildingFire.state.buildings
  assert.equal(rows.length,20)
  assert.deepEqual(rows.filter(r=>r.binding.siteIndex!==19),state.buildings)
  assert.equal(rows.find(r=>r.binding.siteIndex===0).phase,'burning')
  assert.equal(rows.find(r=>r.binding.siteIndex===19).phase,'sound')
  assert.equal(adoptGuardhouse(upgraded,buildings),upgraded)
  const changed=houseCatalogue(sk,{...site,sourceSha256:'b'.repeat(64)},actors)
  assert.equal(adoptGuardhouse(saved,changed.buildings),saved)
})
