import {crowdResidentFile, crowdClipLibraryFile} from '../../../shared/legacy/aethelgard/characters/village-population.ts'
import sites from './sites.json' with {type:'json'}

const distance = (a,b) => Math.hypot(a[0]-b[0],a[1]-b[1])
const face = (a,b) => Math.atan2(b[0]-a[0],b[1]-a[1])
const forgeClips = {
  'village-smith-v1':'work_hammer','smithy-child-v1':'work_bellows',
  'smithy-elder-v1':'work_carving','smithy-spinner-v1':'work_spindle'
}

// Paths start at walkable thresholds, use the pinned valley's road and
// collision data and end at individual working positions in metres.
export function cast(population) {
  const actors=population.residents.map((person,index)=>{
    const site=sites[person.id]
    if (!site) throw Error('Missing Bacúch assignment for '+person.id)
    const {path,home,work}=site
    const set=person.appearance.existingSet
    const model=set ? set+'/'+set.slice(0,-3)+'-desktop-lod0.glb' : crowdResidentFile(person)
    const library=set ? model : crowdClipLibraryFile(person.appearance.archetype)
    const motion=person.appearance.motion
    const task=forgeClips[set] || motion.roleClips.find(c=>/^(work_|guard_stand|guard_lookout|crouch_gather|play_hop|play_skip)/.test(c) && !c.includes('seated')) || 'look_around'
    const lengths=[0]
    for(let i=1;i<path.length;i++) lengths.push(lengths[i-1]+distance(path[i-1],path[i]))
    // Stagger the household members and guard shifts across the hour.
    const offset=(index*17)%60
    return {person,index,model,library,home,work,path,lengths,stop:path.at(-1),
      task,start:420+offset,end:1020+offset,walk:motion?.walk||'walk'}
  })
  for(const a of actors) {
    const others=actors.filter(b=>b!==a && distance(a.stop,b.stop)<6)
    others.sort((b,c)=>distance(a.stop,b.stop)-distance(a.stop,c.stop))
    a.partner=others[0]?.stop || a.path.at(-2)
  }
  return actors
}

function travel(actor,metres,returning) {
  const {path,lengths}=actor
  let i=1
  while(i<lengths.length-1 && metres>lengths[i]) i++
  const a=path[i-1],b=path[i]
  const f=(metres-lengths[i-1])/(lengths[i]-lengths[i-1])
  return {position:a.map((v,k)=>v+(b[k]-v)*f),yaw:returning?face(b,a):face(a,b),clip:actor.walk}
}

export function pose(actor,hour,seconds) {
  const {stop,partner,index,start,end,task}=actor
  const minutes=hour*60, length=actor.lengths.at(-1)
  const speed=4.8 // metres per game minute at Bacúch's default 96-minute day
  if(minutes<start || minutes>end+length/speed) return null
  if(minutes>=end) return travel(actor,Math.max(0,length-(minutes-end)*speed),true)
  if((minutes-start)*speed<length) return travel(actor,(minutes-start)*speed,false)
  const phase=(seconds+index*19)%90
  // Short inspections and errands along the same checked route.
  const reach=Math.min(8,length*.7)
  const step=Math.min(phase,18-phase)*1.15
  if(phase<18 && (!task.startsWith('guard')||actor.person.appearance.motion?.roleClips.includes('guard_patrol_walk')) && hour<16.9 && minutes>start+length/speed+1) {
    const state=travel(actor,length-Math.min(step,reach),phase<9)
    if(step>reach) state.clip='idle'
    return state
  }
  return {position:stop,yaw:face(stop,partner),clip:phase<32?'talk':phase<43?'idle':task}
}

// Keep neighbours apart where an errand crosses another route. Copy the
// positions so corrections never move a saved doorway or job site.
export function villageFrame(actors,hour,seconds,sk,place) {
  const states=actors.map(a=>pose(a,hour,seconds))
  place?.(states)
  const outside=states.filter(Boolean)
  for(const state of outside) state.position=[...state.position]
  function step(p,x,z) {
    if(sk) {
      const y=sk.land.height(x,z), point=[x,y,z]
      sk.colliders.resolve(point,.29,0,y)
      if(sk.land.riverDist(point[0],point[2]).d<.2) return
      x=point[0];z=point[2]
    }
    p[0]=x;p[1]=z
  }
  for(let pass=0;pass<6;pass++) {
    let clear=true
    for(let i=1;i<outside.length;i++) for(let j=0;j<i;j++) {
      const p=outside[i].position,q=outside[j].position
      const dx=p[0]-q[0], dz=p[1]-q[1], d2=dx*dx+dz*dz
      if(d2>=.78*.78) continue
      clear=false
      const d=Math.sqrt(d2),push=(.8-d)/2
      const x=d?dx*push/d:push,z=d?dz*push/d:0
      // Leave the two hand targets fixed. Passers-by step around the pair.
      if(!outside[i].delivery) {
        const scale=outside[j].delivery?2:1
        step(p,p[0]+scale*x,p[1]+scale*z)
      }
      if(!outside[j].delivery) {
        const scale=outside[i].delivery?2:1
        step(q,q[0]-scale*x,q[1]-scale*z)
      }
    }
    if(clear) break
  }
  return states
}
