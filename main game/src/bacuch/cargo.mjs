import {Vector3,Quaternion,Matrix4,SphereGeometry,CylinderGeometry,BoxGeometry} from 'three'

const point=b=>b.getWorldPosition(new Vector3())
function aim(bone,child,direction) {
  const turn=new Quaternion().setFromUnitVectors(point(child).sub(point(bone)).normalize(),direction.normalize())
  const parent=bone.parent.getWorldQuaternion(new Quaternion())
  bone.quaternion.premultiply(parent.clone().invert().multiply(turn).multiply(parent))
  bone.updateMatrixWorld(true)
}

// Solve the elbow triangle in actor space, with a low, outward elbow.
// Use the same wrist targets on both sides of the transaction.
export function reachFor(scene,side,amount,height) {
  const arm=scene.getObjectByName('upperarm_'+side),fore=scene.getObjectByName('forearm_'+side)
  const hand=scene.getObjectByName('hand_'+side),finger=scene.getObjectByName('middle_01_'+side)
  const sign=side==='r'?-1:1
  const shoulder=point(arm),a=shoulder.distanceTo(point(fore)),b=point(fore).distanceTo(point(hand))
  const wrist=new Vector3(sign*.205,shoulder.y-.29,.23)
    .lerp(new Vector3(sign*.17,height,.32),amount)
  const axis=wrist.sub(shoulder),d=Math.min(a+b-.001,axis.length())
  axis.normalize()
  const along=(a*a-b*b+d*d)/(2*d)
  const pole=new Vector3(sign*.42,-1,-.3)
  pole.addScaledVector(axis,-pole.dot(axis)).normalize()
  const elbow=axis.clone().multiplyScalar(along).addScaledVector(pole,Math.sqrt(Math.max(0,a*a-along*along)))
  aim(arm,fore,elbow.clone())
  aim(fore,hand,axis.multiplyScalar(d).sub(elbow))
  aim(hand,finger,new Vector3(0,.08,1))
  return point(hand).lerp(point(finger),.8)
}

export function cargo(prepare) {
  const colors=new Map(),shapes=new Map()
  function part(shape,color,x,y,z,sx,sy,sz,angle=0) {
    const key=shape+color
    if(!shapes.has(key)) {
      if(!colors.has(color)) {
        const image=document.createElement('canvas')
        image.width=image.height=2
        const ctx=image.getContext('2d')
        ctx.fillStyle=color
        ctx.fillRect(0,0,2,2)
        colors.set(color,{image})
      }
      const geometry=shape==='round'?new SphereGeometry(.5,24,16):
        shape==='disc'?new CylinderGeometry(.5,.5,1,28):new BoxGeometry()
      shapes.set(key,prepare({geometry,material:{map:colors.get(color)}}))
    }
    return {...shapes.get(key),world:new Matrix4().makeRotationY(angle)
      .scale(new Vector3(sx,sy,sz)).setPosition(x,y,z)}
  }
  return (scene,model,{item,price,hand,reach,height})=>{
    let palm
    for(const side of ['r','l']) {
      if(side!==hand&&!reach) continue
      const p=reachFor(scene,side,reach,height)
      if(side===hand) palm=p
    }
    const parts=[]
    const add=(...args)=>parts.push(part(...args))
    if(item==='water') {
      // A short ballistic sheet breaking into droplets beyond the rim.
      for(let i=0;i<36;i++){
        const t=(i/36+price*2)%1
        const y=.12+1.6*t-2.35*t*t
        add('round',i%2?'#81bdd4':'#d1edf5',.09*Math.sin(i*4)*t,y,.28+t*2.4,.048,.052,.112)
      }
    } else if(item==='coins') {
      for(let i=0;i<price;i++) {
        const y=.033+i*.013
        add('disc','#b67217',0,y,0,.085,.013,.085)
        add('disc','#ffdb60',0,y+.005,0,.088,.005,.088)
      }
      add('disc','#ca8627',0,.029+price*.013,0,.063,.005,.063)
    } else if(item==='bread') {
      add('round','#864317',0,.088,0,.235,.145,.29)
      for(const z of [-.065,0,.065]) add('round','#ce8935',0,.158-Math.abs(z)*.11,z,.152,.025,.037,.3)
    } else if(item==='wool'||item==='yarn') {
      for(const x of [-.05,.05]) add('round','#eee0bc',x,.095,0,.14,.15,.21)
      add('box','#925333',0,.103,0,.218,.14,.027)
    } else {
      const color=({cloth:'#43778a',meat:'#953b29',ironwork:'#575356',leather:'#884327'})[item]||'#c09156'
      add('box',color,0,.105,0,.21,.15,.24)
      add('box','#f5deb0',0,.105,0,.218,.16,.022)
      add('box','#f5deb0',0,.105,0,.022,.16,.248)
    }
    const base=model.clone().multiply(new Matrix4().makeTranslation(palm.x,palm.y,palm.z))
    for(const p of parts) p.world.premultiply(base)
    return parts
  }
}
