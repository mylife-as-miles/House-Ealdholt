import {occupiedHomes} from './site.mjs'
import {Euler,Matrix4} from 'three'
import {createBuildingCollapse} from '../../../shared/legacy/aethelgard/observer/building-collapse.ts'
import {buildingDisasterConditions} from '../../../shared/legacy/aethelgard/observer/building-disaster-session.ts'

// Bacúch batches every copy of a house in a single instanced draw. Reuse
// its uploaded vertices, partition only the indices of the stricken copy,
// and redirect that instance's colour and shadow submissions together.
export function partition(vertices,indices,solid,world,building){
  const groups=new Map(),{min,max}=building.bounds
  const stride=8
  for(let i=0;i<indices.length;i+=3){
    const c=[0,0,0]
    for(let j=i;j<i+3;j++)for(let k=0;k<3;k++)c[k]+=vertices[indices[j]*stride+k]/3
    const p=world(c)
    const cell=p.map((v,k)=>Math.max(0,Math.min(2,Math.floor(3*(v-min[k])/(max[k]-min[k])))))
    const id=building.binding.buildingId+'/'+cell.join('-')
    if(!groups.has(id)){
      const lo=min.map((v,k)=>v+cell[k]*(max[k]-v)/3)
      const hi=lo.map((v,k)=>v+(max[k]-min[k])/3)
      groups.set(id,{part:{id,kind:cell[1]===2?'roof':'wall',bounds:{min:lo,max:hi}},indices:[],solid:0})
    }
    const g=groups.get(id)
    g.indices.push(indices[i],indices[i+1],indices[i+2])
    if(i<solid)g.solid+=3
  }
  return [...groups.values()]
}

function fracture(sk,game,building,t){
  const {gl}=game.ctx,k=t.k,l=k.level[k.o.levels.length-1]
  function read(buffer,Type){
    gl.bindBuffer(gl.COPY_READ_BUFFER,buffer)
    const data=new Type(gl.getBufferParameter(gl.COPY_READ_BUFFER,gl.BUFFER_SIZE)/4)
    gl.getBufferSubData(gl.COPY_READ_BUFFER,0,data)
    gl.bindBuffer(gl.COPY_READ_BUFFER,null)
    return data
  }
  const groups=partition(read(l.geo.vbo,Float32Array),read(l.geo.ibo,Uint32Array),l.solid,
    p=>sk.m4.transformPoint(t.m,p),building)
  gl.bindVertexArray(l.vao)
  const instances=gl.getVertexAttrib(5,gl.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING)
  gl.bindVertexArray(null)
  const fragments=groups.map(({part,indices,solid})=>{
    const ibo=gl.createBuffer()
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,ibo)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint32Array(indices),gl.STATIC_DRAW)
    const vao=game.engine.makeVao({vbo:l.geo.vbo,ibo},instances)
    gl.bindVertexArray(null)
    const batch=[]
    const slot=k.out.length
    k.out.push(batch)
    k.level.push({vao,solid,count:indices.length})
    return {part,batch,slot,d:t.d.slice(),ibo,vao}
  })
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,null)
  const submit={push(_,share){for(const f of fragments)f.batch.push(f,share)}}
  const proxy={...k,out:k.out.map(()=>submit)}
  const solver=createBuildingCollapse({buildings:[{...building,parts:fragments.map(f=>f.part)}],
    groundHeight:(x,z)=>sk.land.height(x,z),secondsPerWorldMinute:()=>4})
  const base=new Matrix4().fromArray(t.m)
  return {
    update(condition,minute){
      t.k=proxy
      solver.update([condition],minute)
      for(const move of solver.transforms()){
        const f=fragments.find(x=>x.part.id===move.sourcePartId)
        const c=move.centre
        const m=new Matrix4().makeTranslation(...c.map((v,i)=>v+move.translation[i]))
          .multiply(new Matrix4().makeRotationFromEuler(new Euler(...move.rotation)))
          .multiply(new Matrix4().makeTranslation(...c.map(v=>-v))).multiply(base)
        f.d.set(m.elements)
        f.d.fill(move.state==='restored'?1:.27,16,19)
      }
    },
    dispose(){
      t.k=k
      for(const f of fragments){
        gl.deleteBuffer(f.ibo);gl.deleteVertexArray(f.vao)
        // Other fallen copies of this same kind may still own later slots.
        k.out[f.slot]=[];k.level[f.slot]=null
      }
      while(!k.level.at(-1)){k.level.pop();k.out.pop()}
    }
  }
}

export function destruction(sk,game,buildings){
  const homes=occupiedHomes(sk)
  const houses=buildings.map(b=>{
    const t=homes.find(h=>h.key===b.binding.buildingId).t
    return {t,tint:t.d?.slice(16,19),building:b}
  })
  function restore(h){
    h.fall?.dispose();h.fall=null
    if(h.tint)h.t.d.set(h.tint,16)
  }
  return {
    update(save,minute){
      const conditions=buildingDisasterConditions(save)
      for(const h of houses){
        const id=h.building.binding.siteIndex,row=save.buildingFire?.state.buildings.find(r=>r.binding.siteIndex===id)
        if(!h.tint||!row||row.phase==='sound'){if(h.fall||h.marked)restore(h);h.marked=false;continue}
        h.marked=true
        const shade=1-.8*Math.min(1,row.structuralDamage/700)*(1-row.repairLabour/180)
        h.t.d.set(h.tint.map(v=>v*shade),16)
        if(row.collapsedAtMinute===null)continue
        const condition=conditions.find(c=>c.binding.siteIndex===id)
        if(!condition)continue
        h.fall??=fracture(sk,game,h.building,h.t)
        h.fall.update(condition,minute)
      }
    },dispose(){houses.forEach(restore)}
  }
}
