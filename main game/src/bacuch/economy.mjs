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
export function openEconomy(cast,storage) {
  let market=createMarket(), goods=[], events=[], limits={}, warning=storage?'':'Session only'
  const actors=new Map(cast.map(a=>[a.person.id,a]))
  const family=a=>market.households.find(h=>h.id===a.person.householdId)
  const wallet=id=>family(actors.get(id))
  function snapshot(){return {market,goods,events,limits}}
  try {
    const raw=storage?.getItem(key)
    if(raw) {
      const data=JSON.parse(raw)
      const parsed=parseMarket(data.market)
      if(!Array.isArray(data.goods)||data.goods.length>500||
        data.goods.some(g=>!actors.has(g.owner)||!Number.isInteger(g.price)||g.price<1||g.price>20||typeof g.name!=='string')||
        !Array.isArray(data.events)||data.events.some(e=>typeof e!=='string')||
        !data.limits||Object.values(data.limits).some(n=>!Number.isSafeInteger(n)||n<0))
        throw Error('Invalid ledger')
      ;({goods,events,limits}=data)
      market=parsed
    }
  } catch {storage=null;warning='Save unavailable · session only'}
  function record(text) {
    events.unshift(text)
    events.length=Math.min(40,events.length)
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
        const i=goods.findIndex(g=>g.name===input&&!g.bought)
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
  function sell(seller,buyer) {
    const h=family(buyer),id=seller.person.id
    if(h===family(seller)) return false
    const bread=id==='ealdholt-baker'
    const saleKey=(bread?'meal:':'goods:')+h.id
    if(limits[saleKey]) return false
    let item,price
    if(bread) {
      price=marketPrices(market).bread
      if(market.bakeryBread<1||h.coins<price) return false
      market.bakeryBread--
      market.bakeryCoins+=price
      market.breadDemand++
      h.meals++
      item='bread'
    } else {
      const g=goods.find(g=>!g.bought&&wallet(g.owner)!==h&&
        (id==='ealdholt-pedlar'||g.owner===id))
      if(!g) return false
      item=g.name
      const stock=goods.filter(x=>x.name===item&&!x.bought).length
      price=quote(g.price,stock,3,0).ask
      if(h.coins<price) return false
      wallet(g.owner).coins+=price
      g.bought=h.id
    }
    h.coins-=price
    market.trades++
    limits[saleKey]=1
    return record(buyer.person.label+' bought '+item+' from '+seller.person.label+' · '+price+' coins')
  }
  // Keep the two participants facing each other for a short exchange.
  let meeting
  function present(states,dt) {
    if(!meeting) return
    meeting.time-=dt
    const a=states[meeting.seller.index],b=states[meeting.buyer.index]
    if(meeting.time<=0 || !a || !b || a.clip===meeting.seller.walk ||
      b.clip===meeting.buyer.walk || Math.hypot(a.position[0]-b.position[0],a.position[1]-b.position[1])>3.3) {
      meeting=null
      return
    }
    a.yaw=Math.atan2(b.position[0]-a.position[0],b.position[1]-a.position[1])
    b.yaw=a.yaw+Math.PI
    a.clip=b.clip='talk'
  }
  let lastHour,elapsed=0
  function tick(people,hour,dt) {
    if(lastHour>23.9 && hour<.1 && (hour+24-lastHour)<.05) act('next-day')
    lastHour=hour
    for(const a of cast) {
      const p=people[a.index]
      if(p?.completed && p.state?.clip===a.task && p.tools.length) make(a)
    }
    elapsed+=dt
    if(elapsed<4) return
    elapsed%=4
    for(const seller of cast) {
      if(!['ealdholt-baker','ealdholt-master-weaver','ealdholt-pedlar','ealdholt-flour-seller'].includes(seller.person.id)) continue
      const s=people[seller.index].state
      if(!s||s.clip===seller.walk||Math.hypot(s.position[0]-seller.stop[0],s.position[1]-seller.stop[1])>.8) continue
      for(const buyer of cast) {
        const b=people[buyer.index].state
        if(!b||b.clip===buyer.walk||Math.hypot(b.position[0]-s.position[0],b.position[1]-s.position[1])>3.3) continue
        if(sell(seller,buyer)) {
          meeting={seller,buyer,time:3}
          return
        }
      }
    }
  }
  return {snapshot,act,tick,make,sell,present,get warning(){return warning},prices:()=>marketPrices(market)}
}
