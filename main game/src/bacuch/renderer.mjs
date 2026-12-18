import {cargo,reachFor} from './cargo.mjs'
import {equipment} from './equipment.mjs'
import {performanceClip,transitions} from './motion.mjs'
import {AnimationMixer,Matrix4} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {villageFrame} from './market.mjs'

// Use Bacúch's depth, shadow and material passes. Each joint takes three
// uniform vectors, keeping all 64 bones within WebGL2's minimum limit.
const vertex = `
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec2 uv;
layout(location=3) in vec4 joints;
layout(location=4) in vec4 weights;
uniform mat4 vp, model;
uniform bool rigid;
uniform vec4 bones[192];
out vec2 tex;
out vec3 n;
void main() {
  if(rigid) {
    tex=uv;
    n=transpose(inverse(mat3(model)))*normal;
    gl_Position=vp*model*vec4(position,1.0);
    return;
  }
  mat3x4 rows = mat3x4(0.0);
  for(int i=0;i<4;i++) {
    int j=int(joints[i])*3;
    rows+=weights[i]*mat3x4(bones[j],bones[j+1],bones[j+2]);
  }
  tex=uv;
  n=mat3(model)*(vec4(normal,0.0)*rows);
  gl_Position=vp*model*vec4(vec4(position,1.0)*rows,1.0);
}`
const fragment = `
in vec2 tex;
in vec3 n;
uniform sampler2D cloth;
void main() {
  SKSurface s;
  s.N=s.Ng=normalize(n);
  s.rough=0.85;
  s.albedo=texture(cloth,tex).rgb;
  s.ao=1.0;
  s.metal=s.thin=0.0;
  sk_plate(s,1.0,0);
}`

function upload(gl,mesh,textures) {
  const vao=gl.createVertexArray()
  gl.bindVertexArray(vao)
  const geometry=mesh.geometry
  for (const [index,key] of ['position','normal','uv','skinIndex','skinWeight'].entries()) {
    const attr=geometry.getAttribute(key)
    if(!attr && index>=3) continue
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(attr.array),gl.STATIC_DRAW)
    gl.enableVertexAttribArray(index)
    gl.vertexAttribPointer(index,attr.itemSize,gl.FLOAT,false,0,0)
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer())
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint32Array(geometry.index.array),gl.STATIC_DRAW)
  gl.bindVertexArray(null)
  gl.bindBuffer(gl.ARRAY_BUFFER,null)
  const map=mesh.material.map
  if(textures.has(map)) return {vao,texture:textures.get(map),count:geometry.index.count}
  const texture=gl.createTexture()
  textures.set(map,texture)
  gl.activeTexture(gl.TEXTURE15)
  gl.bindTexture(gl.TEXTURE_2D,texture)
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false)
  gl.texImage2D(gl.TEXTURE_2D,0,gl.SRGB8_ALPHA8,gl.RGBA,gl.UNSIGNED_BYTE,mesh.material.map.image)
  gl.generateMipmap(gl.TEXTURE_2D)
  gl.bindTexture(gl.TEXTURE_2D,null)
  return {vao,texture,count:geometry.index.count}
}

function resident(upload,actor,scene,animations,index,equip,carry) {
  const meshes=[]
  scene.traverse(m=>{if(m.isSkinnedMesh) meshes.push(m)})
  const mesh=meshes[0]
  if (!mesh || mesh.skeleton.bones.length>64) throw Error('Unexpected rig '+actor.person.id)
  const mixer=new AnimationMixer(scene)
  const actions={}
  for(const key of actor.clips) {
    const clip=animations.find(c=>c.name===key)
    if (!clip) throw Error('Missing '+key+' in '+actor.library)
    actions[key]=mixer.clipAction(clip)
  }
  const model=new Matrix4(), joint=new Matrix4()
  const bones=new Float32Array(192*4)
  const motion=actor.person.appearance.motion
  for(const name of ['face_blink','face_gaze'])actions[name]?.play()
  let current,worked=0,wanted,queue=[],remaining=0
  return {parts:meshes.map(upload),tools:[],model,bones,id:actor.person.id,
    update(frame,sk,state) {
      this.state=state
      this.completed=false
      if (!state) {worked=0;wanted=null;return}
      const desired=performanceClip(actor,state,frame.seconds)
      if(wanted!==desired){
        queue=wanted&&!state.alarm&&!state.delivery?transitions(actor,wanted,desired):[]
        wanted=desired
        remaining=0
      }
      const dt=frame.dt*(motion?.rate??1)
      if(!dt&&this.clip!==wanted){queue=[];remaining=0}
      remaining-=dt
      const name=remaining>0?this.clip:queue.shift()??desired
      const action=actions[name]
      this.clip=name
      if(actions.face_jaw) {
        if(name==='talk')actions.face_jaw.play()
        else actions.face_jaw.stop()
      }
      if (action!==current) {
        if(dt)current?.fadeOut(0.22)
        else current?.stop()
        action.reset().play()
        if (current&&dt) action.fadeIn(0.22)
        if(name!==desired)remaining=action.getClip().duration
        else if(!/^(work|sit)/.test(name))action.time=(index*.37)%action.getClip().duration
        current=action
      }
      if(state.alarm&&state.poseTime!=null)action.time=state.poseTime%action.getClip().duration
      mixer.update(state.pour?0:dt)
      worked=!state.alarm&&name===actor.task ? worked+dt : 0
      const period=Math.max(4,action.getClip().duration)
      if(worked>=period) {
        this.completed=true
        worked%=period
      }
      scene.updateMatrixWorld(true)
      const [x,z]=state.position
      model.makeRotationY(state.yaw).setPosition(x,sk.land.height(x,z),z)
      if(state.delivery) state.delivery.height=1.18+sk.land.height(-102.5,-280)-model.elements[13]
      this.tools=state.delivery?carry(scene,model,state.delivery):equip(model,name,action.time)
      if(state.pour){
        const lift=Math.min(1,Math.sin(Math.PI*state.tip)*1.7)
        const pivot=reachFor(scene,'r',lift,1.39)
        this.tools=equip(model,name,action.time)
        const turn=new Matrix4().makeTranslation(...pivot.toArray())
          .multiply(new Matrix4().makeRotationX(-1.95*lift))
          .multiply(new Matrix4().makeTranslation(...pivot.toArray().map(v=>-v)))
        const delta=model.clone().multiply(turn).multiply(model.clone().invert())
        for(const tool of this.tools)if(tool.bone?.name==='hand_r')tool.world.premultiply(delta)
        if(lift>.85)this.tools=[...this.tools,...carry(scene,model,{item:'water',hand:'r',reach:lift,height:1.39,price:state.tip})]
      }
      mesh.skeleton.update()
      // Transform bind-space vertices directly into the animated scene.
      for(let i=0;i<mesh.skeleton.bones.length;i++) {
        joint.fromArray(mesh.skeleton.boneMatrices,i*16).multiply(mesh.bindMatrix).transpose()
        for(let k=0;k<12;k++) bones[i*12+k]=joint.elements[k]
      }
    }}
}

export async function install(sk,game,cast,economy,refresh,speed,activity) {
  const loader=new GLTFLoader(), files=new Map()
  function load(path) {
    if (!files.has(path)) files.set(path,loader.loadAsync(path))
    return files.get(path)
  }
  const assets=await Promise.all(cast.map(a=>Promise.all([load(a.model),load(a.library)])))
  const {gl}=game.ctx
  const textures=new WeakMap()
  const prepare=mesh=>upload(gl,mesh,textures)
  const carry=cargo(prepare)
  const kits=await equipment(cast,assets,load,prepare)
  const people=assets.map(([body,library],i)=>resident(prepare,cast[i],body.scene,library.animations,i,kits[i],carry))
  const surface=new sk.Program(gl,vertex,sk.GLSL_PLATES_LIVE+fragment,'Ealdholt clothing')
  const shadow=new sk.Program(gl,vertex,'void main(){}','Ealdholt shadows')
  let lastFrame,lastTime,simulationTime=0
  function render(frame,vp,program) {
    if(lastFrame!==frame) {
      lastFrame=frame
      const elapsed=frame.time-lastTime
      lastTime=frame.time
      const dt=(elapsed>0 && elapsed<=4 ? elapsed : frame.dt)*speed()
      simulationTime+=dt
      const states=villageFrame(cast,sk.clock.time,simulationTime,sk,s=>{
        for(const a of cast) {
          const action=activity(a)
          if(action?.alarm)s[a.index]={...action}
          else if(action==='away'||action==='shelter')s[a.index]=null
          if(action==='defend')s[a.index]={position:a.stop,yaw:0,clip:'idle',alarm:true}
        }
        economy.present(s,dt)
      })
      people.forEach((person,i)=>person.update({dt,seconds:simulationTime},sk,states[i]))
      economy.tick(people,sk.clock.time,dt)
      refresh()
    }
    gl.disable(gl.CULL_FACE)
    program.use().set('vp',vp).set('cloth',15)
    gl.activeTexture(gl.TEXTURE15)
    for(const person of people) {
      if(!person.state) continue
      program.set('rigid',0).set('model',person.model.elements).set('bones',person.bones)
      for(const part of person.parts) draw(part)
      program.set('rigid',1)
      for(const tool of person.tools) {
        program.set('model',tool.world.elements)
        draw(tool)
      }
      function draw(part) {
        if(program===surface) gl.bindTexture(gl.TEXTURE_2D,part.texture)
        gl.bindVertexArray(part.vao)
        gl.drawElements(gl.TRIANGLES,part.count,gl.UNSIGNED_INT,0)
      }
    }
    gl.bindVertexArray(null)
    gl.bindTexture(gl.TEXTURE_2D,null)
    gl.enable(gl.CULL_FACE)
  }
  const layer=game.engine.addCustom({name:'Ealdholt',plates:true,castShadow:true,sways:true,
    draw:frame=>render(frame,frame.viewProj,surface),
    drawShadow:(frame,vp)=>render(frame,vp,shadow)})
  return {people,dispose(){const list=game.engine.customs,i=list.indexOf(layer);if(i>=0)list.splice(i,1)}}
}
