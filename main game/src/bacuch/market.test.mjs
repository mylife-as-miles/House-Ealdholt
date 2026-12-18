import {performanceClip,transitions} from './motion.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {EALDHOLT_VILLAGE_POPULATION as population} from '../../../shared/legacy/aethelgard/characters/village-population.ts'
import {cast,pose,villageFrame} from './market.mjs'

const people=cast(population)
test('The complete roster lives in intact households with distinct work positions',()=>{
  assert.equal(new Set(people.map(a=>a.person.id)).size,100)
  const homes=new Map()
  for(const a of people) {
    const family=a.person.householdId
    if(homes.has(family)) assert.equal(homes.get(family),a.home)
    homes.set(family,a.home)
    assert.ok(a.work && a.home && a.path.length>1)
    for(const b of people.slice(0,a.index)) {
      assert.ok(Math.hypot(a.stop[0]-b.stop[0],a.stop[1]-b.stop[1])>1.6)
    }
  }
  assert.equal(homes.size,25)
  assert.equal(new Set(homes.values()).size,20)
})

const cache=new Map()
function glb(path) {
  if(cache.has(path)) return cache.get(path)
  const bytes=readFileSync(new URL('../../public/assets/legacy/environment/aethelgard/characters/'+path,import.meta.url))
  assert.equal(bytes.toString('ascii',0,4),'glTF')
  const data=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)))
  cache.set(path,data)
  return data
}
test('All individual meshes and work animations fit the shader and rig',()=>{
  assert.equal(new Set(people.map(a=>a.model)).size,100)
  for(const actor of people) {
    const body=glb(actor.model),library=glb(actor.library)
    assert.equal(body.meshes.length,actor.person.appearance.existingSet?4:1)
    assert.ok(body.skins[0].joints.length<=64)
    const bones=new Set(body.nodes.map(n=>n.name))
    const m=actor.person.appearance.motion
    const names=m.library?[m.walk,m.talk,m.idle,...m.roleClips,...['sit','sit_down','stand_up'].filter(n=>library.animations.some(c=>c.name===n))]:library.animations.map(a=>a.name)
    for(const name of new Set([actor.walk,'talk','idle',actor.task,...names])) {
      const clip=library.animations.find(a=>a.name===name)
      assert.ok(clip,actor.library+' '+name)
      for(const c of clip.channels) assert.ok(bones.has(library.nodes[c.target.node].name))
    }
  }
})
test('Every resident commutes, works and returns to the same entrance',()=>{
  for(const a of people) {
    assert.equal(pose(a,3,0),null)
    assert.equal(pose(a,21,0),null)
    const near=(t,point)=>{
      const state=pose(a,t/60,0)
      assert.equal(state.clip,a.walk)
      assert.ok(Math.hypot(...state.position.map((x,i)=>x-point[i]))<.01)
    }
    const duration=a.lengths.at(-1)/4.8
    near(a.start+.001,a.path[0])
    near(a.start+duration-.001,a.stop)
    near(a.end+.001,a.stop)
    near(a.end+duration-.001,a.path[0])
    const atWork=pose(a,12,90-(a.index*19)%90+54)
    assert.equal(atWork.clip,a.task)
    assert.deepEqual(atWork.position,a.stop)
  }
})

test('Pedestrians keep space on shared routes without moving the sites',()=>{
  const before=JSON.stringify(people.map(a=>a.path))
  for(const h of [7,12,17]) for(let s=0;s<400;s+=.5) {
    const visible=villageFrame(people,h+s/240,s).filter(Boolean)
    if(h===12) assert.equal(visible.length,100)
    for(let i=1;i<visible.length;i++) for(let j=0;j<i;j++) {
      const a=visible[i].position,b=visible[j].position
      assert.ok((a[0]-b[0])**2+(a[1]-b[1])**2>.65**2)
    }
  }
  assert.equal(JSON.stringify(people.map(a=>a.path)),before)
})

test('The My Legacy runtime can resolve Bacúch homes and market journeys',async()=>{
  const {villageSite}=await import('./site.mjs')
  const {createVillagePopulationStore}=await import('../../../shared/legacy/aethelgard/characters/village-population-store.ts')
  const {sampleVillagePopulationRuntime}=await import('../../../shared/legacy/aethelgard/characters/village-population-runtime.ts')
  const {resolveVillageSitePath}=await import('../../../shared/legacy/aethelgard/characters/village-site.ts')
  const site=villageSite(people,()=>0,'2'.repeat(64))
  const store=createVillagePopulationStore({entryIdentity:'bacuch-test',storage:null,at:()=>1000})
  store.attachSite(site)
  const sample=sampleVillagePopulationRuntime(store.advance(),site)
  assert.equal(sample.missingHomeBindings,0)
  for(const {person} of people) {
    const path=resolveVillageSitePath(site,person.homePlaceId,'village-courtyard',person.id)
    assert.ok(path?.lengthMetres>0,person.label)
  }
  store.dispose()
})

test('every assigned role is reachable and uses its own rig, including gait transitions',()=>{
  for(const a of people){
    const clips=glb(a.library).animations.map(c=>c.name),actor={...a,clips}
    let previous='idle'
    const visited=new Set()
    for(let cycle=22;cycle<34;cycle++){
      for(const [clip,t] of [[a.walk,2],['talk',24],['idle',36],[a.task,54]]){
        const name=performanceClip(actor,{clip},cycle*90+t-a.index*19)
        for(const key of [...transitions(actor,previous,name),name]){
          assert.ok(clips.includes(key),a.person.id+' lacks '+key)
          visited.add(key)
        }
        previous=name
      }
    }
    for(const name of a.person.appearance.motion.roleClips)
      assert.ok(visited.has(name),a.person.id+' never selected '+name)
    if(a.person.appearance.existingSet)assert.ok(visited.has('work_enter')&&visited.has('work_exit'))
  }
})
