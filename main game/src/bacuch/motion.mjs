// Preserve the economic task and route separately from the clip performing it.
export function performanceClip(a,state,seconds) {
  if(state.alarm||state.delivery)return state.clip
  const m=a.person.appearance.motion
  const phase=seconds+a.index*19,cycle=Math.floor(phase/90)
  if(state.clip==='talk')return m?.talk??'talk'
  if(state.clip==='idle'){
    const t=phase%90
    if(t>=32&&t<43&&cycle%3===1&&a.clips.includes('sit'))return 'sit'
    return m?.idle??'idle'
  }
  if(!m)return state.clip
  const moving=[],standing=[]
  for(const name of m.roleClips)
    (/walk|^carry_|^play_(chase|tag|skip)|^fetch_carry/.test(name)?moving:standing).push(name)
  if(state.clip===a.walk&&moving.length&&phase%90<18&&cycle%2)
    return moving[Math.floor(cycle/2)%moving.length]
  if(state.clip===a.task&&standing.length)return standing[cycle%standing.length]
  return state.clip
}

export function transitions(actor,from,to) {
  const pair=clip=>clip==='sit'?['sit_down','stand_up']:
    clip===actor.walk?[clip+'_start',clip+'_stop']:
    actor.person.appearance.existingSet&&clip===actor.task?['work_enter','work_exit']:
    [clip+'_enter',clip+'_exit']
  return [pair(from)[1],pair(to)[0]].filter(name=>actor.clips.includes(name))
}
