import {waterStand} from './water-stand.mjs'
import {stepBuildingConflagration} from '../../../shared/legacy/aethelgard/observer/building-conflagration.ts'
import {buildingFireIncidentId,parseBuildingLocalRebuildOrders} from '../../../shared/legacy/aethelgard/observer/building-disaster-session.ts'

const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const facing=(a,b)=>Math.atan2(b[0]-a[0],b[1]-a[1])
const well=[-114,-289],yard=[-103,-280]
const directions=[[-1,0],[0,-1],[1,0],[0,1],[-1,-1],[1,-1],[-1,1],[1,1]]

// Half-metre grid. Check the same foot capsule and river edge as villageFrame.
// Cache only immutable terrain routes. No render time enters a saved receipt.
export function lanes(sk){
  const cells=new Map()
  function open(x,z){
    const id=x*4096+z
    if(!cells.has(id)){
      const y=sk.land.height(x,z),p=[x,y,z]
      sk.colliders.resolve(p,.32,0,y)
      cells.set(id,Number.isFinite(y)&&Math.hypot(p[0]-x,p[2]-z)<.025&&sk.land.riverDist(x,z).d>=.2)
    }
    return cells.get(id)
  }
  return (from,goal)=>{
    const queue=[],best=new Map()
    function offer(x,z,prev,d){
      const id=x*4096+z
      if(d>360||d>=(best.get(id)??Infinity)||!open(x,z))return
      best.set(id,d)
      const score=d+1.15*distance([x,z],goal)
      let l=0,r=queue.length
      while(l<r){const m=(l+r)>>1;if(queue[m].score>score)l=m+1;else r=m}
      queue.splice(l,0,{x,z,d,prev,score,id})
    }
    offer(...from,null,0)
    while(queue.length&&best.size<60000){
      const n=queue.pop(),{x,z,d}=n
      if(best.get(n.id)<d)continue
      if(distance([x,z],goal)<.72){
        const points=[]
        for(let p=n;p;p=p.prev)points.push([p.x,p.z,p.d])
        return points.reverse()
      }
      for(const [i,j] of directions){
        if(i&&j&&(!open(x+i/2,z)||!open(x,z+j/2)))continue
        offer(x+i/2,z+j/2,n,d+Math.hypot(i,j)/2)
      }
    }
    return null
  }
}
function along(path,d,back=false){
  const at=Math.max(0,Math.min(path.at(-1)[2],d))
  let i=1
  while(path[i][2]<at)i++
  const a=path[i-1],b=path[i],t=(at-a[2])/(b[2]-a[2])
  return {position:[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t],yaw:facing(a,b)+(back?Math.PI:0)}
}
export function createResponse(sk,actors,buildings){
  const plan=lanes(sk),cache=new Map()
  const adults=actors.filter(a=>a.person.ageYears>=18&&a.person.ageYears<60)
  const trained=name=>adults.filter(a=>a.person.appearance.motion?.roleClips.includes(name))
  const carriers=trained('carry_bucket_walk')
  const builders=trained('work_hammer_bench').sort((a,b)=>a.person.id.localeCompare(b.person.id))
  const byId=new Map(actors.map(a=>[a.person.id,a]))
  function path(binding,water,slot=0){
    const b=buildings[binding.siteIndex]
    if(!b||binding.buildingId!==b.binding.buildingId||binding.sourceSha256!==b.binding.sourceSha256)return
    const key=binding.buildingId+':'+water+':'+slot
    if(!cache.has(key)){
      const [x,z]=actors.find(a=>a.home===binding.buildingId).path[0]
      const goal=slot?[x+1.5,z]:[x,z]
      const route=water?waterStand(plan(well,goal)):plan(yard,goal)
      cache.set(key,route?.length>1?route:null)
    }
    return cache.get(key)
  }
  function workers(binding){
    return builders.filter((a,i)=>path(binding,false,i)).map(a=>a.person.id)
  }
  function jobs(save,minute){
    const fire=save.buildingFire?.state,out=new Map()
    if(!fire)return out
    const burning=fire.buildings.filter(b=>b.phase==='burning'&&path(b.binding,true))
      .sort((a,b)=>a.ignition.minute-b.ignition.minute||a.binding.siteIndex-b.binding.siteIndex)
    if(burning.length){
      // Keep a crew on the first reachable fire until the incident ends.
      const b=burning[0],lane=path(b.binding,true),length=lane.at(-1)[2]
      const travel=Math.ceil(length/6)
      carriers.forEach((a,i)=>{
        const age=minute-b.ignition.minute-i*2
        if(age<0)return
        const t=age%(travel*2+2),pour=t>=travel+1&&t<travel+2,back=t>=travel+2
        const k=back?(travel*2+2-t)/travel:(t-1)/travel
        const state=along(lane,length*k,back)
        const [x,,z]=buildings[b.binding.siteIndex].position
        if(pour)state.yaw=facing(state.position,[x,z])
        out.set(a.person.id,{...state,alarm:true,binding:b.binding,pour,tip:pour?t-travel-1:0,contact:pour,water:true,
          clip:'carry_bucket_walk',activity:pour?'Dousing the fire':back?'Returning to the well':t<1?'Filling a bucket':'Carrying water to the fire'})
      })
    }
    for(const order of save.localRebuildOrders?.state.orders??[]){
      if(order.completedAtMinute!==null)continue
      const b=fire.buildings.find(row=>row.binding.siteIndex===order.binding.siteIndex)
      if(!b||b.phase==='burning'||buildingFireIncidentId(b)!==order.incidentId)continue
      for(const [i,id] of order.workerIds.entries()){
        if(out.has(id))continue
        const a=byId.get(id),slot=builders.indexOf(a)
        if(slot<0)continue
        const lane=path(order.binding,false,slot)
        if(!lane)continue
        const d=(minute-order.orderedAtMinute-i)*5
        if(d<0)continue
        const state=along(lane,d),contact=d>=lane.at(-1)[2]
        const [x,,z]=buildings[b.binding.siteIndex].position
        if(contact)state.yaw=facing(state.position,[x,z])
        out.set(id,{...state,alarm:true,binding:b.binding,contact,order,
          clip:contact?'work_hammer_bench':i===0?'carry_bundle_walk':a.walk,
          activity:contact?'Rebuilding the house':i===0?'Bringing repair timber':'Joining the builders'})
      }
    }
    return out
  }
  function advance(save){
    const fire=save.buildingFire?.state
    if(!fire||!fire.buildings.some(b=>b.phase!=='sound'))return save
    const atMinute=fire.absoluteMinute,firefighting=[],repairs=[]
    const orders=save.localRebuildOrders?.state
    const next=orders?.orders.map(o=>({...o}))??[]
    for(const [residentId,j] of jobs(save,atMinute)){
      if(!j.contact)continue
      const {binding}=j,{sourceSha256,profile,buildingId}=binding
      const id=['bacuch',buildingId,residentId,atMinute].join(':')
      if(fire.deliveryIds.includes(id))continue
      const receipt={id,worldKey:fire.worldKey,binding,residentId,atMinute,
        proof:{sourceSha256,profile,buildingId,operationId:id,arrivalId:'arrival:'+id,contactMinute:atMinute}}
      if(j.water)firefighting.push({...receipt,water:115})
      else{
        const o=next.find(o=>o.id===j.order.id)
        const timber=residentId===o.workerIds[0]?o.reservedTimber-o.deliveredTimber:0
        o.deliveredTimber+=timber
        if(o.deliveredTimber===o.reservedTimber)repairs.push({...receipt,timber,labourMinutes:1})
      }
    }
    if(!firefighting.length&&!repairs.length)return save
    const {state,events}=stepBuildingConflagration(fire,{absoluteMinute:atMinute,firefighting,repairs})
    for(const e of events)if(e.kind==='repaired'){
      const o=next.find(o=>o.binding.buildingId===e.binding.buildingId&&o.completedAtMinute===null)
      if(o)o.completedAtMinute=e.minute
    }
    return {...save,buildingFire:{status:'valid',state},...(orders?{localRebuildOrders:{status:'valid',
      state:parseBuildingLocalRebuildOrders({...orders,orders:next},fire.worldKey)}}:{})}
  }
  return {advance,jobs,workers,path}
}
