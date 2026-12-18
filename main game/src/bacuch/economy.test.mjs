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
  e.present(states,dt)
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

test('Goods and payment change hands once at the square, then travel back',()=>{
  const e=openEconomy(actors)
  const seller=find('baker'), buyer=find('healer')
  const states=actors.map(()=>null)
  for(const a of [seller,buyer]) states[a.index]={clip:'idle',position:a.stop}
  e.tick(states.map(state=>({state})),12,4)
  const {arrival,offer}=e.delivery
  const initial=total(e.snapshot())
  const held=()=>[seller,buyer].map(a=>states[a.index].delivery.item)
  e.present(states,1)
  assert.deepEqual(held(),['bread','coins'])
  assert.equal(states[seller.index].clip,seller.walk)
  assert.notDeepEqual(states[seller.index].position,seller.stop)
  e.present(states,arrival+.8)
  assert.equal(e.snapshot().market.trades,0)
  assert.equal(states[buyer.index].delivery.reach,1)
  assert.equal(Math.abs(states[buyer.index].yaw-states[seller.index].yaw),Math.PI)
  e.present(states,.3)
  assert.deepEqual(held(),['coins','bread'])
  assert.equal(e.snapshot().market.trades,1)
  assert.equal(e.snapshot().market.households.find(h=>h.id===buyer.person.householdId).coins,16-offer.price)
  e.present(states,3)
  assert.deepEqual(held(),['coins','bread'])
  assert.equal(states[buyer.index].clip,buyer.walk)
  e.present(states,arrival)
  assert.equal(e.delivery,null)
  assert.equal(e.snapshot().market.trades,1)
  assert.equal(total(e.snapshot()),initial)
})

test('Yarn in transit cannot be woven or sold twice',()=>{
  const e=openEconomy(actors),seller=find('smithy-spinner'),buyer=find('healer')
  assert.ok(e.make(seller))
  const states=actors.map(()=>null)
  for(const a of [seller,buyer]) states[a.index]={clip:'idle',position:a.stop}
  const start=total(e.snapshot())
  e.tick(states.map(state=>({state})),12,4)
  assert.equal(e.delivery.offer.item,'yarn')
  const {arrival}=e.delivery
  assert.ok(arrival>50)
  assert.equal(e.make(find('master-weaver')),false)
  e.present(states,arrival)
  assert.equal(e.snapshot().market.trades,0)
  e.present(states,2)
  assert.equal(e.snapshot().goods[0].bought,buyer.person.householdId)
  assert.equal(states[buyer.index].delivery.item,'yarn')
  e.present(states,1)
  assert.equal(e.snapshot().market.trades,1)
  assert.equal(total(e.snapshot()),start)
})

test('Interrupted trip releases its stock without charging either household',()=>{
  const e=openEconomy(actors),seller=find('smithy-spinner'),buyer=find('healer')
  assert.ok(e.make(seller))
  const states=actors.map(()=>null)
  for(const a of [seller,buyer]) states[a.index]={clip:'idle',position:a.stop}
  const before=structuredClone(e.snapshot())
  e.tick(states.map(state=>({state})),12,4)
  e.present(states,2)
  states[buyer.index]=null
  e.present(states,2)
  assert.equal(e.delivery,null)
  assert.deepEqual(e.snapshot(),before)
  assert.ok(e.make(find('master-weaver')))
})

test('Player and carriers use the same original observer save across reloads',async()=>{
  const {parseObserverSave,serializeObserverSave}=await import('../../../shared/legacy/aethelgard/observer/observer-save.ts')
  const {applyPracticeMarketAction}=await import('../../../shared/legacy/aethelgard/observer/market-village.ts')
  const key='house-view-test'
  let save=parseObserverSave(null,key)
  const observer=()=>({
    practiceMarket:()=>({state:save.market?.state,cargo:save.bacuchCargo}),
    settlePracticeMarket(state,cargo){
      save={...save,market:{status:'valid',state},bacuchCargo:cargo}
      return true
    }
  })
  const e=openEconomy(actors,null,observer)
  const result=applyPracticeMarketAction(save,key,'gather')
  assert.ok(result.ok)
  save=result.save
  e.present([],0)
  assert.equal(e.snapshot().market.timber,2)
  assert.ok(e.make(find('smithy-spinner')))
  assert.ok(e.sell(find('baker'),find('healer')))
  save=parseObserverSave(serializeObserverSave(save),key)
  const restored=openEconomy(actors,null,observer)
  restored.present([],0)
  assert.deepEqual(restored.snapshot(),e.snapshot())
  assert.equal(save.market.state.bakeryBread,7)
  assert.equal(save.market.state.timber,2)
})
