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
uniform vec4 bones[192];
out vec2 tex;
out vec3 n;
void main() {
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

function upload(gl,mesh) {
  const vao=gl.createVertexArray()
  gl.bindVertexArray(vao)
  const geometry=mesh.geometry
  for (const [index,key] of ['position','normal','uv','skinIndex','skinWeight'].entries()) {
    const attr=geometry.getAttribute(key)
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(attr.array),gl.STATIC_DRAW)
    gl.enableVertexAttribArray(index)
    gl.vertexAttribPointer(index,attr.itemSize,gl.FLOAT,false,0,0)
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer())
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint32Array(geometry.index.array),gl.STATIC_DRAW)
  gl.bindVertexArray(null)
  gl.bindBuffer(gl.ARRAY_BUFFER,null)
  const texture=gl.createTexture()
  gl.activeTexture(gl.TEXTURE15)
  gl.bindTexture(gl.TEXTURE_2D,texture)
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false)
  gl.texImage2D(gl.TEXTURE_2D,0,gl.SRGB8_ALPHA8,gl.RGBA,gl.UNSIGNED_BYTE,mesh.material.map.image)
  gl.generateMipmap(gl.TEXTURE_2D)
  gl.bindTexture(gl.TEXTURE_2D,null)
  return {vao,texture,count:geometry.index.count}
}

function resident(gl,actor,scene,animations,index) {
  const meshes=[]
  scene.traverse(m=>{if(m.isSkinnedMesh) meshes.push(m)})
  const mesh=meshes[0]
  if (!mesh || mesh.skeleton.bones.length>64) throw Error('Unexpected rig '+actor.person.id)
  const mixer=new AnimationMixer(scene)
  const actions={}
  for(const key of new Set(['idle','talk',actor.walk,actor.task])) {
    const clip=animations.find(c=>c.name===key)
    if (!clip) throw Error('Missing '+key+' in '+actor.library)
    actions[key]=mixer.clipAction(clip)
  }
  const model=new Matrix4(), joint=new Matrix4()
  const bones=new Float32Array(192*4)
  let current
  return {parts:meshes.map(m=>upload(gl,m)),model,bones,id:actor.person.id,
    update(frame,sk,state) {
      this.state=state
      if (!state) return
      const action=actions[state.clip]
      if (action!==current) {
        current?.fadeOut(0.22)
        action.reset().play()
        if (current) action.fadeIn(0.22)
        action.time=(index*0.37)%action.getClip().duration
        current=action
      }
      mixer.update(frame.dt)
      scene.updateMatrixWorld(true)
      mesh.skeleton.update()
      const [x,z]=state.position
      model.makeRotationY(state.yaw).setPosition(x,sk.land.height(x,z),z)
      // Transform bind-space vertices directly into the animated scene.
      for(let i=0;i<mesh.skeleton.bones.length;i++) {
        joint.fromArray(mesh.skeleton.boneMatrices,i*16).multiply(mesh.bindMatrix).transpose()
        for(let k=0;k<12;k++) bones[i*12+k]=joint.elements[k]
      }
    }}
}

export async function install(sk,game,cast) {
  const loader=new GLTFLoader(), files=new Map()
  function load(path) {
    if (!files.has(path)) files.set(path,loader.loadAsync(path))
    return files.get(path)
  }
  const assets=await Promise.all(cast.map(a=>Promise.all([load(a.model),load(a.library)])))
  const {gl}=game.ctx
  const people=assets.map(([body,library],i)=>resident(gl,cast[i],body.scene,library.animations,i))
  const surface=new sk.Program(gl,vertex,sk.GLSL_PLATES_LIVE+fragment,'Ealdholt clothing')
  const shadow=new sk.Program(gl,vertex,'void main(){}','Ealdholt shadows')
  let lastFrame
  function render(frame,vp,program) {
    if(lastFrame!==frame) {
      lastFrame=frame
      const states=villageFrame(cast,sk.clock.time,frame.time,sk)
      people.forEach((person,i)=>person.update(frame,sk,states[i]))
    }
    gl.disable(gl.CULL_FACE)
    program.use().set('vp',vp).set('cloth',15)
    gl.activeTexture(gl.TEXTURE15)
    for(const person of people) {
      if(!person.state) continue
      program.set('model',person.model.elements).set('bones',person.bones)
      for(const part of person.parts) {
        if(program===surface) gl.bindTexture(gl.TEXTURE_2D,part.texture)
        gl.bindVertexArray(part.vao)
        gl.drawElements(gl.TRIANGLES,part.count,gl.UNSIGNED_INT,0)
      }
    }
    gl.bindVertexArray(null)
    gl.bindTexture(gl.TEXTURE_2D,null)
    gl.enable(gl.CULL_FACE)
  }
  game.engine.addCustom({name:'Ealdholt',plates:true,castShadow:true,sways:true,
    draw:frame=>render(frame,frame.viewProj,surface),
    drawShadow:(frame,vp)=>render(frame,vp,shadow)})
  return people
}
