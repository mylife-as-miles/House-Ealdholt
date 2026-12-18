import {journey,advance} from './journeys.mjs'
import {createMarket,parseMarket,marketAction,marketPrices,quote} from '../../../shared/legacy/aethelgard/observer/market-economy.ts'

// Local extensions to the My Legacy timber and bread ledger. Each entry is
// an output, an optional input and a reference price for consignment sales.
export const recipes={
  work_hoe:['grain',null,2],work_sow:['grain',null,2],work_reap:['grain',null,2],
  work_tend_mill:['flour','grain',3],work_hammer:['ironwork','timber',6],
  work_spindle:['yarn',null,2],work_card_wool:['wool',null,2],
  work_weave:['cloth','yarn',5],work_carving:['spoons',null,2],
  work_saw:['boards','timber',4],work_plane:['boards','timber',4],
  work_cobble:['shoes',null,4],work_throw_pot:['pots',null,3],
  work_weave_basket:['baskets',null,3],work_dip_candles:['candles',null,2],
  work_chop_block:['meat',null,4],work_milk:['milk',null,2],
  work_grind_herbs:['remedies',null,3],work_stitch_leather:['leather',null,4]
}
const key='house-ealdholt.bacuch.market.v1'
export function openEconomy(cast,storage,observer) {
  let market=createMarket(), goods=[], events=[], limits={}, warning=storage||observer?'':'Session only'
  const actors=new Map(cast.map(a=>[a.person.id,a]))
  const family=a=>market.households.find(h=>h.id===a.person.householdId)
  const wallet=id=>family(actors.get(id))
  function snapshot(){return {market,goods,events,limits}}
  let saved,initialized=false,blocked=false
  // Pull the practice market only on changes. Never mutate the observer's
  // state in place. Player actions and handoffs share its guarded save.
  function sync(){
    if(!observer)return true
    const record=observer()?.practiceMarket()
    if(!record||blocked)return false
    if(initialized&&saved===record.state)return true
    try {
      const next=record.state?parseMarket(record.state):createMarket()
      if(!initialized&&record.cargo) {
        const data=JSON.parse(record.cargo)
        restore({...data,market:next})
        if(data.day!==next.day){limits={};goods=goods.filter(g=>!g.bought)}
      }
      if(market.day!==next.day){
        limits={};goods=goods.filter(g=>!g.bought);job=null
      }
      market=next;saved=record.state;initialized=true
      return true
    }catch{blocked=true;warning='Invalid village inventory';return false}
  }
  function restore(data){
      const parsed=parseMarket(data.market)
      if(!Array.isArray(data.goods)||data.goods.length>500||
        data.goods.some(g=>!actors.has(g.owner)||!Number.isInteger(g.price)||g.price<1||g.price>20||typeof g.name!=='string')||
        !Array.isArray(data.events)||data.events.some(e=>typeof e!=='string')||
        !data.limits||Object.values(data.limits).some(n=>!Number.isSafeInteger(n)||n<0))
        throw Error('Invalid ledger')
      ;({goods,events,limits}=data)
      market=parsed
  }
  try {
    const raw=storage?.getItem(key)
    if(raw)restore(JSON.parse(raw))
  } catch {storage=null;warning='Save unavailable · session only'}
  function record(text) {
    events.unshift(text)
    events.length=Math.min(40,events.length)
    if(observer){
      const state=parseMarket(market)
      if(!observer()?.settlePracticeMarket(state,JSON.stringify({goods,events,limits,day:market.day}))){
        blocked=true;warning='Village save unavailable'
        if(saved)market=parseMarket(saved)
        return false
      }
      saved=state
    }
    try {storage?.setItem(key,JSON.stringify(snapshot()))}
    catch {warning='Save unavailable · session only'}
    return true
  }
  function act(action,price) {
    if(price!==undefined && price!==marketPrices(market)[{
      'buy-bread':'bread','sell-bread':'breadSell','buy-timber':'timberBuy',
      'sell-timber':'timberSell','broker-bakery':'timberBuy'
    }[action]]) return 'Price changed. Check the new quote.'
    const r=marketAction(market,action)
    if(r.ok) {
      market=r.state
      if(action==='next-day') {
        job=null
        // Purchased supplies leave the public ledger after consumption.
        goods=goods.filter(g=>!g.bought)
        limits={}
      }
      record(r.message)
    }
    return r.message
  }
  // Only invoked after a full work loop while the resident is at the site.
  function make(a) {
    const id=a.person.id, label=a.person.label, task=a.task
    const n=limits[id]||0
    if(n>=4) return false
    let text
    if(task==='work_chop_wood') {
      if(market.forest<2||market.merchantTimber>18||market.merchantCoins<2) return false
      market.forest-=2
      market.merchantTimber+=2
      market.merchantCoins-=2
      family(a).coins+=2
      text=label+' cut 2 timber · 2 coins in wages'
    } else if(id==='ealdholt-baker') {
      const r=marketAction(market,'broker-bakery')
      if(!r.ok) return false
      market=r.state
      text=r.message
    } else {
      const recipe=recipes[task]
      if(!recipe||goods.length>=500) return false
      const [name,input,price]=recipe
      if(goods.filter(g=>g.owner===id&&!g.bought).length>=4) return false
      if(input==='timber') {
        const cost=marketPrices(market).timberBuy
        if(!market.merchantTimber||family(a).coins<cost) return false
        family(a).coins-=cost
        market.merchantCoins+=cost
        market.merchantTimber--
        market.timberDemand++
        market.trades++
      } else if(input) {
        const i=goods.findIndex(g=>g.name===input&&!g.bought&&g!==job?.offer.good)
        if(i<0||family(a).coins<goods[i].price) return false
        const [g]=goods.splice(i,1)
        family(a).coins-=g.price
        wallet(g.owner).coins+=g.price
        market.trades++
      }
      goods.push({owner:id,name,price})
      text=label+' · '+(input?input+' → ':'produced ')+name
    }
    limits[id]=n+1
    return record(text)
  }
  function offerFor(seller,buyer) {
    const h=family(buyer),id=seller.person.id
    if(h===family(seller)) return
    const bread=id==='ealdholt-baker'
    const saleKey=(bread?'meal:':'goods:')+h.id
    if(limits[saleKey]) return
    if(bread) {
      const price=marketPrices(market).bread
      if(market.bakeryBread && h.coins>=price) return {item:'bread',price,saleKey}
      return
    }
    const good=goods.find(g=>!g.bought&&g.owner===id)
    if(!good) return
    const stock=goods.filter(x=>x.name===good.name&&!x.bought).length
    const price=quote(good.price,stock,3,0).ask
    if(h.coins>=price) return {item:good.name,price,good,saleKey}
  }
  function sell(seller,buyer,offer=offerFor(seller,buyer)) {
    if(!offer) return false
    const h=family(buyer),{item,price,good,saleKey}=offer
    if(limits[saleKey]||h.coins<price) return false
    if(good) {
      if(!goods.includes(good)||good.bought) return false
      family(seller).coins+=price
      good.bought=h.id
    } else {
      if(!market.bakeryBread) return false
      market.bakeryBread--
      market.bakeryCoins+=price
      market.breadDemand++
      h.meals++
    }
    h.coins-=price
    market.trades++
    limits[saleKey]=1
    return record(buyer.person.label+' bought '+item+' from '+seller.person.label+' · '+price+' coins')
  }

  let job,cursor=0
  const near=a=>Math.hypot(a.stop[0]+102.5,a.stop[1]+280)
  const sellers=cast.filter(a=>recipes[a.task]||a.person.id==='ealdholt-baker')
    .sort((a,b)=>Number(b.person.id==='ealdholt-baker')-Number(a.person.id==='ealdholt-baker')||near(a)-near(b))
  const buyers=cast.filter(a=>a.person.ageYears>=16).sort((a,b)=>near(a)-near(b))
  function present(states,dt) {
    if(!sync()||!job) return
    const {seller,buyer,offer}=job
    if(states[seller.index]?.alarm||states[buyer.index]?.alarm||!states[seller.index]||!states[buyer.index]||
      advance(job,states,dt,()=>sell(seller,buyer,offer))) job=null
  }
  function dispatch(people) {
    const ready=a=>{
      const s=people[a.index]?.state
      return s&&!s.alarm&&!s.delivery&&s.clip!==a.walk&&Math.hypot(s.position[0]-a.stop[0],s.position[1]-a.stop[1])<.8
    }
    for(let n=0;n<sellers.length;n++) {
      const seller=sellers[cursor]
      cursor=(cursor+1)%sellers.length
      if(!ready(seller)) continue
      for(const buyer of buyers) {
        if(!ready(buyer)) continue
        const offer=offerFor(seller,buyer)
        if(!offer) continue
        job=journey(seller,buyer,offer)
        return
      }
    }
  }
  let lastHour,elapsed=0
  function tick(people,hour,dt) {
    if(!sync())return
    if(lastHour>23.9 && hour<.1 && (hour+24-lastHour)<.05) act('next-day')
    lastHour=hour
    if(dt===0)return
    for(const a of cast) {
      const p=people[a.index]
      if(p?.completed && p.state?.clip===a.task && p.tools.length) make(a)
    }
    elapsed+=dt
    if(elapsed<4) return
    elapsed%=4
    if(!job && hour>=7 && hour<17) dispatch(people)
  }
  return {snapshot,act,tick,make,sell,present,get delivery(){return job},get warning(){return warning},prices:()=>marketPrices(market)}
}
