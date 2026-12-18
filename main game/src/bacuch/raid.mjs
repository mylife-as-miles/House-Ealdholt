import {Group,Camera,Scene,WebGLRenderer} from 'three'
import {createRoofFire,createRaidScene} from '../legacy/aethelgard/observer/raid-scene.ts'

// The valley owns its WebGL state. The original My Legacy torch, rider,
// flame and smoke shaders share its camera via a transparent second pass.
export function raidLayer(host,sk,game,buildings) {
  let renderer,raid
  const scene=new Scene(),camera=new Camera()
  camera.matrixAutoUpdate=false
  function start(){
    const bindings=buildings.map(({binding,position,bearing,outward})=>({
      index:binding.siteIndex,position,bearing,outward,buildingBinding:binding
    }))
    renderer=new WebGLRenderer({alpha:true})
    renderer.domElement.style.cssText='position:absolute;inset:0;pointer-events:none'
    host.append(renderer.domElement)
    raid=createRaidScene(scene,camera,bindings,undefined,(x,z)=>sk.land.height(x,z))
  }
  const fires=new Map()
  let clear=false
  return {scene,
    update(visual,sky,seconds,reduced,effects,rows=[]){
      for(const row of rows){
        const i=row.binding.siteIndex
        if(row.phase!=='burning'){
          fires.get(i)?.fx.dispose()
          fires.delete(i)
          continue
        }
        const b=buildings[i]
        if(!fires.has(i)){
          const g=new Group()
          scene.add(g)
          fires.set(i,{g,fx:createRoofFire(g)})
        }
        const {g,fx}=fires.get(i)
        g.position.fromArray(b.position)
        g.position.y+=row.collapsedAtMinute===null?(b.bounds.max[1]-b.position[1])*.63:1
        fx.update(row.intensity/1000,seconds,sky,reduced)
      }
      effects=effects||fires.size>0
      if(!visual&&!raid?.active&&!effects&&!clear)return
      clear=effects
      if(!renderer)start()
      const {clientWidth:w,clientHeight:h}=host
      if(renderer.domElement.width!==w||renderer.domElement.height!==h)renderer.setSize(w,h,false)
      camera.matrix.fromArray(game.camera.view).invert()
      camera.matrixWorldNeedsUpdate=true
      camera.projectionMatrix.fromArray(game.camera.proj)
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
      raid.update(visual,sky,seconds,reduced)
      renderer.render(scene,camera)
    },
    dispose(){for(const {fx} of fires.values())fx.dispose();raid?.dispose();renderer?.domElement.remove();renderer?.dispose()}
  }
}
