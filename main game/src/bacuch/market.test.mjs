import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {EALDHOLT_VILLAGE_POPULATION as population} from '../../../shared/legacy/aethelgard/characters/village-population.ts'
import {cast,pose} from './market.mjs'

const people=cast(population)
test('Ten existing residents from three intact households',()=>{
  assert.equal(new Set(people.map(a=>a.person.id)).size,10)
  const households=new Set(people.map(a=>a.person.householdId))
  assert.equal(households.size,3)
  assert.deepEqual(new Set(people.map(a=>a.person)),new Set(population.residents.filter(r=>households.has(r.householdId))))
})

function glb(path) {
  const bytes=readFileSync(new URL('../../public/assets/legacy/environment/aethelgard/characters/'+path,import.meta.url))
  assert.equal(bytes.toString('ascii',0,4),'glTF')
  return JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)))
}
test('Each published mesh fits the skin shader and has all four motions',()=>{
  for(const actor of people) {
    const body=glb(actor.model),library=glb(actor.library)
    assert.equal(body.meshes.length,1)
    assert.ok(body.skins[0].joints.length<=64)
    const bones=new Set(body.nodes.map(n=>n.name))
    for(const name of ['walk','talk','idle','look_around']) {
      const clip=library.animations.find(a=>a.name===name)
      assert.ok(clip,actor.library+' '+name)
      for(const c of clip.channels) assert.ok(bones.has(library.nodes[c.target.node].name))
    }
  }
})
test('Each resident travels both ways and leaves the market overnight',()=>{
  for(const actor of people) {
    assert.equal(pose(actor,3,0),null)
    assert.equal(pose(actor,19,0),null)
    const start=540+actor.pair*6+actor.side*3
    const departure=pose(actor,(start+0.001)/60,0)
    assert.equal(departure.clip,'walk')
    assert.ok(Math.abs(departure.position[0]-actor.home[0])<0.01)
    const back=pose(actor,(1050+actor.pair*6+(1-actor.side)*3+0.001)/60,0)
    assert.equal(back.clip,'walk')
    assert.ok(Math.abs(back.position[0]-actor.stop[0])<0.01)
    const clips=new Set(Array.from({length:48},(_,s)=>pose(actor,15,s).clip))
    for(const name of ['talk','idle','look_around']) assert.ok(clips.has(name))
    assert.equal(clips.has('walk'),Boolean(actor.side))
  }
})
test('Commuting and browsing keep space between people',()=>{
  for(const start of [540,900,1050]) {
    for(let t=0;t<210;t+=0.125) {
      const positions=people.map(actor=>pose(actor,(start+t/4)/60,t)?.position).filter(Boolean)
      for(const [i,[x,z]] of positions.entries()) {
        for(const [u,v] of positions.slice(i+1)) assert.ok(Math.hypot(x-u,z-v)>0.72)
      }
    }
  }
})
