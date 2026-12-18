import test from 'node:test'
import assert from 'node:assert/strict'
import {EALDHOLT_VILLAGE_POPULATION as population} from '../../../shared/legacy/aethelgard/characters/village-population.ts'
import {parseMarket} from '../../../shared/legacy/aethelgard/observer/market-economy.ts'
import {openEconomy} from './economy.mjs'
import {cast,villageFrame} from './market.mjs'

const actors=cast(population)
const find=id=>actors.find(a=>a.person.id==='ealdholt-'+id)
function total({market:m}) {
  return m.coins+m.merchantCoins+m.bakeryCoins+m.supplierCoins+m.households.reduce((sum,h)=>sum+h.coins,0)
}
function run(e,seconds,dt=1) {
  const states=villageFrame(actors,12,seconds)
  e.tick(states.map((state,i)=>({state,completed:state.clip===actors[i].task,tools:[{}]})),12,dt)
}

test('Harvest, bakery fuel, sale and meal transfer conserve coins',()=>{
  const e=openEconomy(actors),initial=total(e.snapshot())
  assert.ok(e.make(find('woodcutter')))
  assert.equal(e.snapshot().market.forest,22)
  assert.equal(e.snapshot().market.merchantTimber,7)
  assert.ok(e.make(find('baker')))
  assert.equal(e.snapshot().market.merchantTimber,6)
  assert.equal(e.snapshot().market.bakeryBread,10)
  const buyer=find('healer'),seller=find('baker')
  const account=()=>e.snapshot().market.households.find(h=>h.id===buyer.person.householdId)
  const price=e.prices().bread
  assert.ok(e.sell(seller,buyer))
  assert.equal(account().coins,16-price)
  assert.equal(account().meals,1)
  assert.equal(e.snapshot().market.bakeryBread,9)
  assert.equal(e.sell(seller,buyer),false)
  assert.equal(total(e.snapshot()),initial)
})

test('Weaving needs yarn and a buyer pays for the cloth only once',()=>{
  const e=openEconomy(actors),initial=total(e.snapshot())
  const weaver=find('master-weaver'),spinner=find('smithy-spinner')
  assert.equal(e.make(weaver),false)
  assert.ok(e.make(spinner))
  assert.ok(e.make(weaver))
  assert.deepEqual(e.snapshot().goods.map(g=>g.name),['cloth'])
  assert.ok(e.sell(weaver,find('baker')))
  assert.equal(e.snapshot().goods[0].bought,find('baker').person.householdId)
  assert.equal(e.sell(weaver,find('healer')),false)
  assert.equal(total(e.snapshot()),initial)
})

test('Nothing produced for a missing tool and no trade at a distance',()=>{
  const e=openEconomy(actors)
  const initial=structuredClone(e.snapshot())
  const frames=actors.map(a=>({state:null}))
  const baker=find('baker')
  frames[baker.index]={state:{position:baker.stop,clip:baker.task},completed:true,tools:[]}
  frames[0]={state:{position:actors[0].stop,clip:'idle'}}
  e.tick(frames,12,5)
  assert.deepEqual(e.snapshot(),initial)
})

test('A market day with the real roster settles once, persists and rejects stale prices',()=>{
  const storage={setItem(k,v){this.raw=v},getItem(){return this.raw}}
  const e=openEconomy(actors,storage)
  const initial=total(e.snapshot())
  for(let t=0;t<180;t+=4)run(e,t,4)
  assert.ok(e.snapshot().market.trades>0)
  assert.ok(e.snapshot().goods.some(g=>g.bought))
  const before=structuredClone(e.snapshot())
  assert.match(e.act('buy-bread',999),/changed/)
  assert.deepEqual(e.snapshot(),before)
  e.tick([],23.99,0)
  e.tick([],0,0)
  e.tick([],0,0)
  assert.equal(e.snapshot().market.day,2)
  assert.equal(total(e.snapshot()),initial)
  assert.deepEqual(parseMarket(e.snapshot().market),e.snapshot().market)
  assert.deepEqual(openEconomy(actors,storage).snapshot(),e.snapshot())
})

test('At the stall, both parties turn to speak only after a settled purchase',()=>{
  const e=openEconomy(actors)
  const seller=find('baker'), buyer=find('healer')
  const frames=actors.map(()=>({state:null}))
  for(const a of [seller,buyer]) frames[a.index].state={clip:'idle',position:a.stop}
  e.tick(frames,12,4)
  const states=frames.map(x=>x.state)
  e.present(states,.1)
  assert.equal(e.snapshot().market.trades,1)
  assert.equal(states[buyer.index].clip,'talk')
  assert.equal(states[seller.index].clip,'talk')
  assert.equal(states[buyer.index].yaw-states[seller.index].yaw,Math.PI)
  states[buyer.index].clip='idle'
  e.present(states,4)
  assert.equal(states[buyer.index].clip,'idle')
})
