// Leave space for the actor's reach and the arc of water. Trim only the
// last approach, keeping the stand on the collision-checked lane.
export function waterStand(lane){
  if(!lane?.length)return lane
  const door=lane.at(-1)
  while(lane.length>2){
    const p=lane.at(-1)
    if(Math.hypot(p[0]-door[0],p[1]-door[1])>=1.7)break
    lane.pop()
  }
  return lane
}
