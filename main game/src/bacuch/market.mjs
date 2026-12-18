import {crowdResidentFile, crowdClipLibraryFile} from '../../../shared/legacy/aethelgard/characters/village-population.ts'

// Positions in Bacúch metres on the south side of the bread and cloth stalls.
// Each pair has its own space to approach and talk, and its own return stop.
const pairs = [
  ['baker', 'healer', [-102.45,-284.42], [-102.05,-283.05], [-101,-280.9]],
  ['master-weaver', 'fuller', [-107.25,-285.25], [-107.8,-283.75], [-110,-282.55]],
  ['master-mason', 'thatcher', [-104.95,-283.7], [-104.15,-282.65], [-101.4,-281.6]],
  ['healer-apprentice', 'mason-apprentice', [-100,-282.65], [-98.7,-282.25], [-94,-280.15]],
  ['weaver-mother', 'weaver-apprentice', [-111,-283.8], [-112.25,-283.2], [-116,-282.7]]
]
const homes = {
  'ealdholt-mason-household': [-88.6,-279],
  'ealdholt-weaver-household': [-66.8,-276],
  'ealdholt-healer-household': [-45,-273]
}
export function cast(population) {
  return pairs.flatMap(([a,b,stand,visit,away],pair) => [a,b].map((role,side) => {
    const person = population.residents.find(p=>p.id==='ealdholt-'+role)
    const home = homes[person.householdId]
    if (!home || person.appearance.kind!=='crowd') throw Error('Unmapped resident '+role)
    return {person,home,pair,side,stop:side?visit:stand,partner:side?stand:visit,away,
      model:crowdResidentFile(person),library:crowdClipLibraryFile(person.appearance.archetype)}
  }))
}

const distance = (a,b) => Math.hypot(a[0]-b[0],a[1]-b[1])
const face = (a,b) => Math.atan2(b[0]-a[0],b[1]-a[1])
function walk(path,metres) {
  for (let i=1;i<path.length;i++) {
    const a=path[i-1], b=path[i], length=distance(a,b)
    if (metres<=length || i===path.length-1) {
      const t=Math.min(1,metres/length)
      return {position:a.map((v,k)=>v+(b[k]-v)*t),yaw:face(a,b),clip:'walk'}
    }
    metres-=length
  }
}

// A market-day excursion between the roster's morning and evening routines.
// 96 real minutes per game day at the default clock speed.
export function pose(actor,hour,seconds) {
  const {home,stop,partner,pair,side,away}=actor
  const minute=hour*60
  const start=540+pair*6+side*3, end=1050+pair*6+(1-side)*3
  const route=[home,[-94,-280], [stop[0],-280.5+(stop[0]+98)*0.105],stop]
  const commute=route.slice(1).reduce((d,p,i)=>d+distance(p,route[i]),0)
  if (minute<start || minute>end+commute/4.8) return null
  if (minute>=end) return walk(route.reverse(),(minute-end)*4.8)
  if ((minute-start)*4.8<commute) return walk(route,(minute-start)*4.8)

  const phase=hour>=10 && hour<17 ? (seconds+pair*9)%48 : 0
  const length=distance(stop,away), travel=length/1.15
  if (side && phase>=21 && phase<33+travel) {
    if (phase<21+travel) return walk([stop,away],(phase-21)*1.15)
    if (phase<33) return {position:away,yaw:face(away,stop),clip:'look_around'}
    return walk([away,stop],(phase-33)*1.15)
  }
  const visiting=phase<21 || phase>=33+travel
  const speaking=visiting && Math.floor(phase/4)%2===side
  return {position:stop,yaw:face(stop,partner),clip:speaking?'talk':visiting?'idle':'look_around'}
}
