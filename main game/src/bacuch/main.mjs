import {openEconomy} from './economy.mjs'
import {ledger} from './ledger.mjs'
import {EALDHOLT_VILLAGE_POPULATION} from '../../../shared/legacy/aethelgard/characters/village-population.ts'
import {cast} from './market.mjs'
import {install} from './renderer.mjs'

function residentViews(game,sk,cast,people) {
  let index=-1
  const button=document.createElement('button')
  button.type='button'
  button.innerHTML='<kbd>R</kbd>Residents'
  button.title='Visit the next resident outdoors'
  document.getElementById('keys').append(button)
  function next() {
    for(let step=0;step<people.length;step++) {
      index=(index+1)%people.length
      const state=people[index].state
      if (!state) continue
      const {person}=cast[index]
      const [x,z]=state.position
      const y=sk.land.height(x,z)
      const angle=state.yaw+1.05
      const eye=[x+3.2*Math.sin(angle),y+1.58,z+3.2*Math.cos(angle)]
      sk.colliders.resolve(eye,0.3,0,y)
      game.camera.look(eye,[x,y+1.05,z],42)
      game.camera.mode='shot'
      game.camera.orbit=null
      game.camera.shot=-1
      game.camera.onShot({name:person.label+' · '+person.ageYears+' · '+cast[index].work})
      return
    }
    game.camera.setShot(0)
    document.getElementById('shotName').textContent='Households leave after 7'
  }
  button.addEventListener('click',next)
  window.addEventListener('keydown',event=>{
    if(event.code==='KeyR' && !event.repeat && !event.ctrlKey && !event.metaKey &&
      !document.body.matches('.menuing,.mapping')) next()
  })
}

async function start() {
  while(!window.__sk) await new Promise(resolve=>setTimeout(resolve,100))
  const game=window.__sk, sk=window.SK
  if(!game.ready) throw Error(game.errors.join('\n'))
  const households=cast(EALDHOLT_VILLAGE_POPULATION)
  let storage
  try {storage=window.localStorage} catch {}
  const economy=openEconomy(households,storage)
  const refresh=ledger(economy)
  const people=await install(sk,game,households,economy,refresh)
  const views=[
    ['Market day',[-106,4.1,-272],[-105.5,1,-283],66],
    ['Market exchange',[-102.33,1.62,-278.34],[-102.5,1.16,-280],45],
    ['Cloth merchants',[-104.8,1.58,-283.9],[-107.65,1.14,-284.45],55],
    ['Village well',[-110,1.7,-286],[-115.5,1,-289.5],57],
    ['Smithy',[-137,1.65,-173],[-131,1,-175],51],
    ['Reeve hall',[-117,1.8,-295],[-112,1,-299],57],
    ['Mill yard',[-26,1.8,-285],[-21,1,-290],50],
    ['Church path',[-146,1.7,-252],[-154,1,-252],47]
  ]
  views.forEach(([name,pos,target,fov],i)=>{
    Object.assign(sk.SHOTS[i],{name,pos,target,fov})
    const button=document.querySelectorAll('#shots button')[i]
    if(button) {button.title=name; button.setAttribute('aria-label',name)}
  })
  game.camera.setShot(Number(game.ctx.params.get('shot')||1)-1)
  residentViews(game,sk,households,people)
  window.ealdholt={households,people,economy}
}
start().catch(error=>{
  console.error(error)
  const message=document.createElement('pre')
  message.style='position:fixed;inset:1em auto auto 1em;background:white;color:black;z-index:9999'
  message.textContent='House Ealdholt could not load the market. '+error.message
  document.body.append(message)
})
