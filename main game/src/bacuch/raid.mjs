import {Camera,Scene,WebGLRenderer} from 'three'
import {createRaidScene} from '../legacy/aethelgard/observer/raid-scene.ts'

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
  return {
    update(visual,sky,seconds,reduced){
      if(!visual&&!raid?.active)return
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
    dispose(){raid?.dispose();renderer?.domElement.remove();renderer?.dispose()}
  }
}
