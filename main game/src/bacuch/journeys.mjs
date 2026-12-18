import paths from './deliveries.json' with {type:'json'}

const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const speed=1.35
function route(actor,side) {
  const points=paths[actor.person.id][side].slice()
  points.push([side?-102.08:-102.92,-280])
  const lengths=[0]
  for(let i=1;i<points.length;i++) lengths.push(lengths.at(-1)+distance(points[i],points[i-1]))
  return {actor,points,lengths,duration:lengths.at(-1)/speed}
}

function walk({actor,points,lengths},time,back) {
  const metres=Math.max(0,Math.min(lengths.at(-1),time*speed))
  let i=1
  while(lengths[i]<metres)i++
  const a=points[i-1],b=points[i],f=(metres-lengths[i-1])/(lengths[i]-lengths[i-1])
  return {position:a.map((x,j)=>x+f*(b[j]-x)),clip:actor.walk,
    yaw:Math.atan2(b[0]-a[0],b[1]-a[1])+(back?Math.PI:0)}
}

// Each party arrives from their workplace. The buyer leaves just in time
// for long journeys. Both hands reach the same two points across the lane.
export function journey(seller,buyer,offer) {
  const routes=[route(seller,0),route(buyer,1)]
  const arrival=Math.max(...routes.map(r=>r.duration))
  return {seller,buyer,offer,routes,arrival,time:0,paid:false}
}

export function advance(job,states,dt,settle) {
  job.time+=dt
  const t=job.time-job.arrival
  if(t>=2&&!job.resolved) {
    job.resolved=true
    job.paid=settle()
  }
  const back=Math.max(0,t-4)
  const reach=Math.max(0,Math.min(1,t-0.4,3.6-t))
  for(const [side,r] of job.routes.entries()) {
    const {actor,duration}=r
    const moving=t<0||back>0
    const state=walk(r,duration+Math.min(t,0)-back,back>0)
    if(!moving || t < -duration || back>=duration) {
      state.clip='idle'
      if(!moving) state.yaw=side?-Math.PI/2:Math.PI/2
    }
    const goods=Boolean(side)===job.paid
    if(back<duration) state.delivery={reach,hand:job.paid?'l':'r',item:goods?job.offer.item:'coins',price:job.offer.price}
    states[actor.index]=state
  }
  return back>=job.arrival
}
