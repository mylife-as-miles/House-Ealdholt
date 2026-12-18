import {homes} from './homes.mjs'
import {createResponse} from './response.mjs'
import {destruction} from './destruction.mjs'
import {flightLayer} from './flight.mjs'
import {createPopulationRaidRoster} from '../../../shared/legacy/aethelgard/observer/bandit-raid.ts'
import {adoptGuardhouse,villageSite,houseCatalogue} from './site.mjs'
import {raidLayer} from './raid.mjs'
import {openEconomy} from './economy.mjs'
import {cast} from './market.mjs'
import {install} from './renderer.mjs'
import {EALDHOLT_VILLAGE_POPULATION as roster} from '../../../shared/legacy/aethelgard/characters/village-population.ts'
import {createVillagePopulationStore} from '../../../shared/legacy/aethelgard/characters/village-population-store.ts'
import {createVillagePopulationObserver,sampleVillagePopulationRuntime} from '../../../shared/legacy/aethelgard/characters/village-population-runtime.ts'
import {sampleWorldEnvironment} from '../../../shared/legacy/aethelgard/environment/world-environment-state.ts'
import './world.css'

const actors=cast(roster)
const watch=createPopulationRaidRoster(roster)
const index=new Map(actors.map(a=>[a.person.id,a.index]))
const views={
  overview:[[-114,39,-222],[-107,1,-278],59],
  churchyard:[[-146,1.7,-252],[-154,1,-252],47],
  well:[[-110,1.7,-286],[-115.5,1,-289.5],57],
  lakeside:[[-102.33,1.62,-278.34],[-102.5,1.16,-280],45],
  riverside:[[-26,2.6,-285],[-21,1,-290],50]
}
function storage(){try{return window.localStorage}catch{return null}}

export function createEaldholtVillageView(options) {
  const {host}=options
  const observer=createVillagePopulationObserver()
  const activities=new Map()
  let response,damage,fireRows,crew=new Map()
  let site,source,store,key,link,game,sk,people,economy,observed,sample,frame=0,disposed=false
  let active=options.active,interactive=false,following,target,latestStatus,view='overview'
  let flight,loading,animation,installed,raid,environment,reduced=options.reducedMotion
  const point=([x,z],dy=0)=>[x,sk.land.height(x,z)+dy,z]
  const position=id=>people?.[index.get(id)]?.state?.position
  function look(eye,at,fov) {
    target=at
    game.camera.look(eye,at,fov)
    game.camera.orbit=null
    game.camera.mode='shot'
  }
  function setView(id){
    view=id
    following=null
    if(!game)return
    const [eye,at,fov]=views[id]
    const lift=([x,y,z])=>point([x,z],y)
    look(lift(eye),lift(at),fov)
  }
  function orbit(yaw,pitch,zoom=0){
    if(!target||!interactive)return
    following=null
    const [x,y,z]=game.camera.pos.map((v,i)=>v-target[i])
    const radius=Math.min(220,Math.max(1.5,Math.hypot(x,y,z)*Math.exp(zoom)))
    const angle=Math.atan2(x,z)+yaw,tilt=Math.max(-.4,Math.min(1.5,Math.atan2(y,Math.hypot(x,z))+pitch))
    const r=radius*Math.cos(tilt)
    const eye=[target[0]+r*Math.sin(angle),target[1]+radius*Math.sin(tilt),target[2]+r*Math.cos(angle)]
    eye[1]=Math.max(eye[1],sk.land.height(eye[0],eye[2])+.5)
    look(eye,target,game.camera.fov)
  }
  function follow(id){
    following=id
    const p=position(id)
    if(!p)return false
    const [x,y,z]=point(p),state=people[index.get(id)].state
    // A builder or a bucket carrier faces the wall. Start from the street
    // side, then check the entire sightline so a clear endpoint behind a
    // wall cannot put the camera inside the building.
    const angles=state.contact?[2.15,-2.15,Math.PI,1.58,-1.58]:[1.02,-1.02,2.15,-2.15,Math.PI]
    let eye,best=0
    for(const offset of angles){
      const a=state.yaw+offset
      for(let i=1;i<=10;i++){
        const r=.34*i,u=x+r*Math.sin(a),v=z+r*Math.cos(a)
        const test=[u,y+1.62,v]
        sk.colliders.resolve(test,.26,0,y)
        if(Math.hypot(test[0]-u,test[2]-v)>.03||sk.land.height(u,v)>y+1.25)break
        if(i>best){eye=test;best=i}
      }
      if(best===10)break
    }
    look(eye??[x,y+3,z+.5],[x,y+1,z],43)
    return true
  }
  function animate(){
    if(disposed)return
    if(active&&flight?.active)flight.update()
    else if(active&&following&&link?.speed()!==0&&!reduced)follow(following)
    animation=requestAnimationFrame(animate)
  }
  function read(projected){
    if(!store||!game||!people)return null
    const canonical=store.getSnapshot()
    const elapsed=canonical.clock.simulatedElapsedMilliseconds
    const requested=link?.simulatedMilliseconds(elapsed)??elapsed
    observed=link?.runtimeSnapshot()??observer.observe(canonical,requested,{site,
      signalsAt:minute=>link?.safetySignals?.(minute)??[],
      environmentAt:minute=>link?.override(minute)
    })
    const logical=projected??sampleVillagePopulationRuntime(observed,site)
    const time=logical.time
    const sky=sampleWorldEnvironment(time,key,link?.override(time.absoluteWorldMinute))
    environment=sky
    const stamp=time.absoluteWorldMinute+sky.weather
    if(latestStatus!==stamp){
      latestStatus=stamp
      options.onWorldStatus(sky)
      sk.weather.set(({clear:'jasno',overcast:'oblacno',rain:'dazd'})[sky.weather],true)
    }
    const speed=link?.speed()??1
    sk.clock.day=speed?96/speed:0
    const hour=(time.dayMinute+time.fractionalMinute)/60
    sk.clock.observe?.(hour)
    const residents=logical.residents.map(row=>{
      const i=index.get(row.residentId),state=people[i]?.state
      if(!state)return row
      const moving=state.clip===actors[i].walk||Boolean(state.alarm&&!state.contact&&state.clip.endsWith("_walk"))
      const delivery=state.delivery
      return {...row,position:point(state.position),yawRadians:state.yaw,moving,presentable:true,
        status:moving?'travelling':'at-place',reason:null,
        ...(state.activity?{activity:state.activity}:{}),
        ...(delivery?{activity:(moving?'Carrying ':'Trading ')+delivery.item+' at market.'}:{})}
    })
    sample={...logical,residents}
    return sample
  }
  function attach(){
    if(!site||!key)return
    store=createVillagePopulationStore({entryIdentity:key,storage:storage()})
    store.attachSite(site)
    // Adopt the source before making an observer checkpoint. Otherwise the
    // save would contain a navigation cursor from before the village loaded.
    store.advance()
  }
  async function ready(){
    if(disposed)return
    if(!window.__sk){
      const progress=Number(document.getElementById('loaderBar')?.style.transform.match(/scaleX\(([.\d]+)\)/)?.[1])
      options.onProgress({stage:progress<.62?'download':progress<.96?'woodland':'environment',fraction:progress||null})
      loading=setTimeout(ready,150)
      return
    }
    try{
      game=window.__sk;sk=window.SK
      if(!game.ready)throw Error(game.errors.join('\n'))
      options.onProgress({stage:'residents',fraction:null})
      host.append(game.ctx.gl.canvas)
      setView(view)
      economy=openEconomy(actors,null,()=>link)
      installed=await install(sk,game,actors,economy,()=>{
        frame++
        // Keep the two WebGL surfaces on the very same camera frame.
        if(active&&environment&&observed)raid?.update(link?.raid()??null,environment,observed.clock.simulatedElapsedMilliseconds/1000,reduced,flight?.active,fireRows)
      },()=>active&&store&&link?link.speed():0,
        a=>crew.get(a.person.id)??activities.get(a.person.id))
      if(disposed){installed.dispose();return}
      people=installed.people
      site=villageSite(actors,(x,z)=>sk.land.height(x,z),__BACUCH_SITES__)
      attach()
      source=houseCatalogue(sk,site,actors)
      if(!source.buildings.length)throw Error('No occupied houses in Bacúch')
      raid=raidLayer(host,sk,game,source.buildings)
      flight=flightLayer(sk,game,raid.scene,source.buildings,people,(...args)=>{following=null;look(...args)},()=>target)
      damage=destruction(sk,game,source.buildings)
      const work=createResponse(sk,actors,source.buildings)
      response={...work,adopt:save=>adoptGuardhouse(save,source.buildings),label:b=>homes[b.buildingId]??b.buildingId,publish(save,minute){
        crew=work.jobs(save,minute)
        for(const job of crew.values())job.poseTime=minute*4
        fireRows=save.buildingFire?.state.buildings
        damage.update(save,minute)
      }}
      window.ealdholt={households:actors,people,economy}
      animate()
      options.onReady()
    }catch(error){console.error(error);options.onError()}
  }
  loading=setTimeout(ready,0)
  function flush(){store?.flush()}
  window.addEventListener('pagehide',flush)
  return {
    get response(){return response},
    get flight(){return flight?.controls},
    setActive(v){active=v},setInteractive(v){interactive=v;host.style.pointerEvents=v?'auto':'none'},
    setQuality(){},setPanelMode(){},setReducedMotion(value){reduced=value},
    setView,orbit,resetView(){setView('overview')},follow,
    setPopulationEntry(id){
      if(key===id)return
      store?.dispose();observer.clear();key=id;observed=sample=null
      store=null
      attach()
    },
    setObserver(value){link=value;observer.clear()},
    sampleResidents:read,placeResidents:read,
    showActivities(rows){
      activities.clear()
      const phase=link?.raid()?.phase
      for(const row of rows){
        if(row.away)activities.set(row.residentId,'away')
        else if(row.alarm&&(phase==='approach'||phase==='clash'))
          activities.set(row.residentId,watch.person(row.residentId)?.guard?'defend':'shelter')
      }
    },
    readCanonicalPopulation(){return source?store?.advance()??null:null},
    readObservedPopulation(){return observed??null},
    viewLabels:{lakeside:'Market square'},
    buildingDisasterSource(){return source??null},
    raidSites(){return source?.buildings.map(({binding,bearing})=>({index:binding.siteIndex,bearing,buildingBinding:binding}))??[]},
    inspectBuilding(binding){
      const building=source?.buildings[binding.siteIndex]
      if(!game||!building||building.binding.buildingId!==binding.buildingId||binding.sourceSha256!==__BACUCH_SITES__)return false
      const [x,,z]=building.position
      following=null
      const door=actors.find(a=>a.home===binding.buildingId).path[0]
      const length=Math.hypot(door[0]-x,door[1]-z)||1
      const height=building.bounds.max[1]-building.position[1]
      const d=Math.max(length+9,height*1.9)
      const eye=point([x+d*(door[0]-x)/length,z+d*(door[1]-z)/length],Math.max(7,height))
      look(eye,point([x,z],height*.45),52)
      return true
    },
    residentAvailability(id){
      const p=position(id)
      return {residentId:id,position:p?point(p):null,body:p?'qualified':'pending',bodyReady:!!p,
        drawnFrame:p?frame:null,renderFrame:frame,reason:p?null:'presentation-pending'}
    },
    voiceAnchor(_,id){const p=position(id);return p?point(p,1.9):null},
    project([x,y,z],out){
      if(!game)return false
      const m=game.camera.viewProj,axis=i=>m[i]*x+m[i+4]*y+m[i+8]*z+m[i+12]
      const w=axis(3)
      if(w<=0)return false
      out.x=(1+axis(0)/w)*host.clientWidth/2
      out.y=(1-axis(1)/w)*host.clientHeight/2
      out.distance=w
      return true
    },
    dispose(){
      disposed=true;clearTimeout(loading);cancelAnimationFrame(animation)
      window.removeEventListener('pagehide',flush)
      damage?.dispose();flight?.dispose();raid?.dispose();installed?.dispose();store?.dispose()
    }
  }
}
