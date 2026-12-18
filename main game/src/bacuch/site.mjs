import {createBuildingConflagration,parseBuildingConflagration,matchesBuildingConflagrationCatalogue} from '../../../shared/legacy/aethelgard/observer/building-conflagration.ts'
import journeys from './deliveries.json' with {type:'json'}

// Bacúch uses a procedural height field. Lift the pinned walkable routes
// once per world. The observer and renderer use the same metre coordinates.
export function villageSite(actors,height,sha) {
  const anchors=[],routes=[],residentPlaceBindings=[],placeBindings=[]
  const workByName=new Map()
  const ground=([x,z])=>Object.freeze([x,height(x,z),z])
  function anchor(id,sourceActor,p) {
    anchors.push(Object.freeze({id,sourceActor,sourceGroundPoint:p,capsuleBottomPoint:p,standingOnly:true}))
    return id
  }
  function route(from,to,path) {
    const points=Object.freeze(path.map(ground))
    const lengthMetres=points.slice(1).reduce((sum,p,i)=>sum+Math.hypot(...p.map((v,k)=>v-points[i][k])),0)
    routes.push(Object.freeze({id:'lane-'+routes.length,from,to,reversible:true,
      sourceGroundPolyline:points,capsuleBottomPolyline:points,lengthMetres}))
  }
  const square=anchor('square','market',ground([-103,-280]))
  for(const a of actors) {
    const {id,homePlaceId,workPlaceId}=a.person
    const home=anchor('home-'+a.index,a.home,ground(a.path[0]))
    const work=anchor('work-'+a.index,a.work,ground(a.stop))
    route(home,work,a.path)
    route(work,square,journeys[id][0])
    const bind=(placeId,anchorId)=>residentPlaceBindings.push(Object.freeze({residentId:id,placeId,anchorId,status:'mapped-exterior'}))
    bind(homePlaceId,home)
    if(workPlaceId!==homePlaceId)bind(workPlaceId,work)
    if(!workByName.has(a.work))workByName.set(a.work,work)
  }
  for(const [placeId,name] of Object.entries({
    'village-well':'Village well','riverside-bank':'Riverbank','smithy-forge':'Forge yard',
    'proposed-bakehouse':'Bread stall','proposed-house-hall':'Reeve hall','proposed-mill':'Mill yard',
    'proposed-guard-yard':'Guard drill','proposed-pasture':'Pasture','proposed-fields':'East crofts',
    'proposed-watch-post':'Valley watch','churchyard':'St Nicholas','proposed-church':'St Nicholas',
    'proposed-herb-garden':'Herb garden','proposed-lanes':'High road','proposed-green':'Green market',
    'woodland-edge':'Woodlot','village-courtyard':'square'
  })) {
    const anchorId=name==='square'?square:workByName.get(name)
    if(anchorId)placeBindings.push(Object.freeze({placeId,anchorId,status:'mapped-exterior'}))
  }
  return Object.freeze({profile:'desktop',sourceSha256:sha,frame:'source-root-local-metres',
    capsule:Object.freeze({height:1.8,radius:.29}),anchors:Object.freeze(anchors),routes:Object.freeze(routes),
    residentPlaceBindings:Object.freeze(residentPlaceBindings),placeBindings:Object.freeze(placeBindings)})
}

// Bind the occupied procedural interiors by their authored instance keys.
// Project the room extents through the same world matrix used by Bacúch.
export function houseCatalogue(sk,site,actors){
  const buildings=[],associations=[]
  const occupied=new Set(actors.map(a=>a.home))
  for(const h of occupiedHomes(sk)){
    if(!occupied.delete(h.key))continue
    const {X,Z,crown}=h.S
    if(![X,Z,crown].every(v=>Number.isFinite(v)&&v>0))continue
    const world=(x,y,z)=>Array.from(sk.m4.transformPoint(h.t.m,[x,y,z]))
    const position=world(0,0,0)
    const corners=[]
    for(const x of [-X,X])for(const y of [0,crown])for(const z of [-Z,Z])corners.push(world(x,y,z))
    const bounds={min:position.map((_,k)=>Math.min(...corners.map(p=>p[k]))),
      max:position.map((_,k)=>Math.max(...corners.map(p=>p[k])))}
    const dx=position[0]+105,dz=position[2]+280,d=Math.hypot(dx,dz)||1
    const binding={buildingId:h.key,siteIndex:buildings.length,profile:site.profile,
      sourceSha256:site.sourceSha256,catalogueId:'bacuch-1565-homes'}
    const bearing=Math.abs(dx)>Math.abs(dz)?(dx<0?'west':'east'):(dz<0?'north':'south')
    buildings.push({binding,bounds,position,bearing,outward:[dx/d,0,dz/d],parts:[]})
    for(const a of actors)if(a.home===h.key)associations.push({binding,residentId:a.person.id,
      placeId:a.person.homePlaceId,anchorId:'home-'+a.index,sourceDoorActor:h.key,sourceDoorOrdinal:0})
  }
  return {site,siteIdentity:site.sourceSha256,buildings,associations,stations:[],obstacles:[],
    groundHeight:(x,z)=>sk.land.height(x,z)}
}

// The open guard lodge is placed by 35zc-rychtar, outside the interior
// registry. Use its unique authored instance and plan, appended last so
// the other nineteen saved bindings retain their site indices.
export function occupiedHomes(sk){
  const guards=sk.models?.list.filter(t=>t.k.name==='guardhouse')??[]
  if(guards.length!==1||sk.HOMES.some(h=>h.key==='guardhouse'))return sk.HOMES
  return [...sk.HOMES,{key:'guardhouse',t:guards[0],S:{X:3.9,Z:2.3,crown:4.55}}]
}
export function adoptGuardhouse(save,buildings){
  const old=save.buildingFire?.state
  if(!old||old.catalogue.length!==19||buildings.length!==20||
    buildings[19].binding.buildingId!=='guardhouse'||
    !matchesBuildingConflagrationCatalogue(old,buildings.slice(0,19)))return save
  const fresh=createBuildingConflagration({buildings,worldKey:old.worldKey,absoluteMinute:old.absoluteMinute,seed:old.seed})
  const state=parseBuildingConflagration({...old,catalogue:fresh.catalogue,
    buildings:fresh.buildings.map(row=>old.buildings.find(b=>b.binding.siteIndex===row.binding.siteIndex)??row)},old.worldKey)
  return {...save,buildingFire:{status:'valid',state}}
}
