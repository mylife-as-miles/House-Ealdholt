import {Matrix4,AnimationMixer} from 'three'

// Bone placements come from the character publisher. The smithy GLBs
// already carry their local transforms and animated workplace hierarchies.
export async function equipment(cast,assets,load,upload) {
  const response=await fetch('./tools.json')
  if(!response.ok) throw Error('Missing Ealdholt tool manifests')
  const plans=await response.json()
  const cache=new WeakMap()
  return Promise.all(cast.map(async (actor,i)=>{
    const plan=plans[actor.person.id], body=assets[i][0].scene
    const kit=plan.file && await load(plan.file)
    const props=kit && new AnimationMixer(kit.scene)
    const clips=new Map()
    actor.clips=plan.clips
    for(const name of plan.clips) {
      const list=plan.file ? [...(plan.propsByClip[name]||[])] :
        (plan.visible[name]||[]).map(index=>plan.parts[index])
      if(kit && plan.workstation && (name===actor.task||name.startsWith("work_"))) list.push(plan.workstation)
      const parts=[]
      for(const item of list) {
        const tree=kit || await load(item.file)
        const root=tree.scene.getObjectByName(item.node)
        const bone=item.bone && body.getObjectByName(item.bone)
        if(!root || item.bone&&!bone) throw Error(actor.person.id+' cannot attach '+item.node)
        const placement=item.matrix && new Matrix4().fromArray(item.matrix)
        root.traverse(mesh=>{
          if(!mesh.isMesh) return
          if(!cache.has(mesh)) cache.set(mesh,upload(mesh))
          parts.push({...cache.get(mesh),mesh,bone,placement,node:mesh.name,world:new Matrix4()})
        })
      }
      const clip=kit?.animations.find(c=>c.name===plan.propClips?.[name])
      clips.set(name,{parts,action:clip && props.clipAction(clip)})
    }
    return (model,name,time)=>{
      const {action,parts}=clips.get(name)
      if(action) {
        action.play()
        props.setTime(time)
      }
      kit?.scene.updateMatrixWorld(true)
      for(const p of parts) {
        p.world.copy(model)
        if(p.bone) p.world.multiply(p.bone.matrixWorld)
        p.world.multiply(p.placement || p.mesh.matrixWorld)
      }
      return parts
    }
  }))
}
