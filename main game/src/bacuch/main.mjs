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
      game.camera.onShot({name:person.label+' · '+person.ageYears})
      return
    }
    game.camera.setShot(0)
    document.getElementById('shotName').textContent='Market opens after 9'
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
  const people=await install(sk,game,households)
  const views=[
    ['Market day',[-104,1.65,-276.8],[-105,1,-284],53],
    ['Bread stall',[-98.6,1.55,-281.6],[-102.4,1.25,-283.9],46],
    ['Cloth merchants',[-111,1.6,-281.3],[-107.4,1.1,-284.8],45]
  ]
  views.forEach(([name,pos,target,fov],i)=>{
    Object.assign(sk.SHOTS[i],{name,pos,target,fov})
    const button=document.querySelectorAll('#shots button')[i]
    if(button) {button.title=name; button.setAttribute('aria-label',name)}
  })
  game.camera.setShot(Number(game.ctx.params.get('shot')||1)-1)
  residentViews(game,sk,households,people)
  window.ealdholt={households,people}
}
start().catch(error=>{
  console.error(error)
  const message=document.createElement('pre')
  message.style='position:fixed;inset:1em auto auto 1em;background:white;color:black;z-index:9999'
  message.textContent='House Ealdholt could not load the market. '+error.message
  document.body.append(message)
})
