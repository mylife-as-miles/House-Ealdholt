import {cast} from './market.mjs'
import {villageSite,houseCatalogue} from './site.mjs'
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
