import {PerspectiveCamera,Vector3,HemisphereLight,DirectionalLight} from 'three'
import {createEaldholtEagleMode,paintEagleRelief} from '../legacy/aethelgard/eagle/eagle-mode.ts'
import {createEagleMinimapProjection} from '../../../shared/legacy/aethelgard/eagle/eagle-flight.ts'

// The valley renderer uses instancing outside Three. Sample its metre grid
// and stamp the occupied roofs into both of Crownfall's flight layers.
export function flightLayer(sk,game,scene,buildings,people,look,target) {
  const camera=new PerspectiveCamera()
  const sun=new DirectionalLight(0xffefd2,2.4)
  sun.position.set(3,6,2)
  scene.add(sun,new HemisphereLight(0xfff4de,0xdbc4aa,1.8))
  const village={minX:-230,maxX:10,minZ:-400,maxZ:-160,maxY:440}
  const world={minX:-455,maxX:195,minZ:-640,maxZ:-48,maxY:440}
  function capture(bounds,width) {
    const {minX,minZ,maxX,maxZ}=bounds
    const height=Math.round(width*(maxZ-minZ)/(maxX-minX))
    const heights=new Float32Array(width*height),projection=createEagleMinimapProjection(bounds)
    const canvas=document.createElement('canvas')
    canvas.width=width;canvas.height=height
    const ctx=canvas.getContext('2d'),water=[]
    for(let j=0;j<height;j++)for(let i=0;i<width;i++){
      const {x,z}=projection.toWorld(i/(width-1),j/(height-1))
      heights[j*width+i]=sk.land.height(x,z)
      if(sk.land.riverDist(x,z).d<0)water.push(j*width+i)
    }
    for(const {bounds:{min,max}} of buildings){
      const a=projection.toMap(min[0],min[2]),b=projection.toMap(max[0],max[2])
      for(let j=Math.max(0,Math.floor(a.v*height));j<Math.min(height,b.v*height);j++)
        for(let i=Math.max(0,Math.floor(a.u*width));i<Math.min(width,b.u*width);i++)heights[j*width+i]=max[1]
    }
    const field={bounds,width,height,heights},image=ctx.createImageData(width,height)
    image.data.set(paintEagleRelief(field))
    for(const i of water)image.data.set([54,92,108,255],4*i)
    ctx.putImageData(image,0,0)
    return {field,map:{bounds,canvas,projection}}
  }
  let handlers,last
  const mode=createEaldholtEagleMode({scene,camera,canvas:game.ctx.gl.canvas,capture,
    worldBounds:()=>world,villageBounds:()=>village,requestRender(){},
    onRequestGodMode:()=>handlers?.godMode(),onToggleMap:()=>handlers?.toggleMap()})
  const controls={
    setEagleHandlers(h){handlers=h},
    setEagle(on){
      if(on===mode.active)return true
      if(on){
        camera.position.fromArray(game.camera.pos)
        mode.start({position:camera.position,target:new Vector3().fromArray(target())})
        last=performance.now()
      }else{
        const p=mode.stop()
        if(p)look(p.position.toArray(),p.target.toArray(),54)
      }
      return true
    },
    prepareEagleMaps(){mode.ensureMaps();return true},
    eagleMaps:()=>mode.maps,eagleSnapshot:()=>mode.snapshot,setEagleView:v=>mode.setView(v),
    flyTo(x,z){
      if(mode.active)mode.flyTo(x,z)
      else {const y=sk.land.height(x,z);look([x,y+49,z+28],[x,y,z],53)}
    },
    cameraOnMap(){
      const [x,,z]=game.camera.pos,t=target()
      return {x,z,yaw:Math.atan2(t[0]-x,t[2]-z)}
    },
    villagerPoints:()=>people.flatMap(p=>p.state?[{x:p.state.position[0],z:p.state.position[1]}]:[]),
    mapLandmarks:()=>[{id:'church',x:-154,z:-252},{id:'well',x:-115,z:-289},{id:'Market',x:-103,z:-280}]
  }
  return {controls,get active(){return mode.active},
    update(){
      const now=performance.now(),p=mode.update(Math.min(.1,(now-last)/1000))
      last=now
      if(p)look(camera.position.toArray(),p.toArray(),62)
    },dispose:()=>mode.dispose()}
}
