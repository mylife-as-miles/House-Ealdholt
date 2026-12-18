export function ledger(economy) {
  const panel=document.createElement('aside')
  panel.id='market-ledger'
  panel.hidden=true
  const style=document.createElement('style')
  style.textContent=`
    #market-ledger{position:fixed;top:3vh;right:2vw;z-index:200;box-sizing:border-box;
      color:#faf1db;background:rgba(30,36,29,.95);border:1px solid #bda374;
      box-shadow:0 8px 32px #0004;width:min(326px,96vw);max-height:94vh;overflow:auto;
      padding:18px;font:14px/1.35 system-ui;text-align:left;pointer-events:auto}
    #market-ledger h2{font:26px Georgia;margin:4px 0 12px}
    #market-ledger small{color:#edce91;font:600 11px system-ui;letter-spacing:1.5px}
    #market-ledger p{margin:7px 0}
    #market-ledger section{border-top:1px solid #baa57766;padding:10px 0}
    #market-ledger button{color:#faf1db;background:#ffffff0d;border:1px solid #ae9a7166;
      border-radius:3px;cursor:pointer;font:13px system-ui;padding:6px 8px;margin:2px}
    #market-ledger button:hover{background:#79603c}
    #market-ledger summary{cursor:pointer;color:#edce91}
    #market-ledger output{display:block;color:#f2cf8b}
    #market-ledger [data-close]{float:right}
    #market-ledger [data-prices]{display:grid;grid-template-columns:1fr 1fr}
    #market-ledger [data-log] p{font-size:13px}
  `
  panel.innerHTML=`<button data-close aria-label="Close market">×</button><small data-day></small>
    <h2>Village market</h2><section data-trip hidden></section><section data-stock></section><section><small>TRADE BOOK</small><div data-log></div></section>
    <details><summary>Trade &amp; supplies</summary><p data-pack></p><div data-prices></div><output></output></details>
    <details><summary>Household wallets</summary><div data-homes></div></details>`
  document.head.append(style)
  document.body.append(panel)
  const find=key=>panel.querySelector('[data-'+key+']')
  const toggle=()=>{panel.hidden=!panel.hidden; refresh()}
  const open=document.createElement('button')
  open.innerHTML='<kbd>B</kbd>Market'
  open.onclick=toggle
  document.getElementById('keys').append(open)
  find('close').onclick=toggle
  window.addEventListener('keydown',e=>{
    if(e.code==='KeyB'&&!e.repeat&&!e.ctrlKey&&!e.metaKey) toggle()
  })
  let shown={}
  for(const [action,label,price] of [
    ['buy-bread','Buy bread','bread'],['sell-bread','Sell bread','breadSell'],
    ['buy-timber','Buy timber','timberBuy'],['sell-timber','Sell timber','timberSell'],
    ['gather','Gather timber'],['broker-bakery','Broker fuel','timberBuy'],
    ['bake','Bake bread'],['eat','Eat bread'],['donate-timber','Donate 12 timber']
  ]) {
    const b=document.createElement('button')
    b.dataset.label=label
    b.dataset.price=price||''
    b.onclick=()=>{
      panel.querySelector('output').textContent=economy.act(action,shown[price])
      refresh()
    }
    find('prices').append(b)
  }
  let previous
  function refresh() {
    if(panel.hidden) return
    const {market:m,goods,events}=economy.snapshot()
    const trip=economy.delivery
    find('trip').hidden=!trip
    if(trip) {
      const phase=trip.paid?'Paid':trip.resolved?'Declined':trip.time<trip.arrival?'To market':'Exchanging'
      find('trip').textContent=phase+" · "+trip.seller.person.label+" → "+trip.buyer.person.label+" · "+trip.offer.item+" · "+trip.offer.price+" coins"
    }
    const stamp=JSON.stringify([m.day,m.trades,events,goods.length,m.energy,m.coins])
    if(stamp===previous) return
    previous=stamp
    shown=economy.prices()
    find('day').textContent='EALDHOLT   /   DAY '+m.day+'   ·   '+m.trades+' TRADES'
    const stock=new Map()
    for(const g of goods) if(!g.bought)stock.set(g.name,(stock.get(g.name)||0)+1)
    find('stock').innerHTML=`<small>STALLS</small><p>Bread &nbsp; ${m.bakeryBread} loaves · ${m.bakeryCoins} coins</p>
      <p>Timber &nbsp; ${m.merchantTimber} units · ${m.merchantCoins} coins</p><p data-goods></p>`
    find('goods').textContent=[...stock].map(([k,n])=>n+' '+k).join(' · ')
    find('pack').textContent=`${m.coins} coins · ${m.bread} bread · ${m.timber} timber · ${m.energy} energy`
    for(const b of find('prices').children) b.textContent=b.dataset.label+(b.dataset.price?' · '+shown[b.dataset.price]:'')
    function lines(where,items) {
      find(where).replaceChildren(...items.map(text=>{const p=document.createElement('p');p.textContent=text;return p}))
    }
    lines('log',[economy.warning,...events.slice(0,5)].filter(Boolean))
    lines('homes',m.households.map(h=>h.id.slice(9,-10).replaceAll('-',' ')+' · '+h.coins+' coins · '+h.meals+' meals'))
  }
  return refresh
}
