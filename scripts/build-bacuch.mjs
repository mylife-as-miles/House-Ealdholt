import {homes} from '../main game/src/bacuch/homes.mjs'
import {buildHouse} from './build-house-ui.mjs'
import {execFileSync} from 'node:child_process'
import {cpSync, existsSync, mkdirSync, readFileSync, writeFileSync, rmSync} from 'node:fs'
import {resolve} from 'node:path'
import {EALDHOLT_VILLAGE_POPULATION} from '../shared/legacy/aethelgard/characters/village-population.ts'
import {planCrowdProps} from '../shared/legacy/aethelgard/characters/crowd-presentation.ts'
import {cast} from '../main game/src/bacuch/market.mjs'

const commit = '15221dc8ffd30ed21bf2b6bfddfe6e54f8ec616e'
const source = resolve(process.env.BACUCH_DIR || '.bacuch')
const run = (tool, ...args) => execFileSync(tool, args, {cwd:source, encoding:'utf8'}).trim()
if (!existsSync(source)) {
  mkdirSync(source)
  run('git','init','-q')
  run('git','fetch','--depth=1','https://github.com/Simon8425/Bacuch-1565.git',commit)
  run('git','checkout','--detach',commit)
}
if (run('git','rev-parse','HEAD') !== commit || run('git','status','--porcelain','-uno'))
  throw Error('Expected a clean Bacúch checkout at '+commit)
console.log(run(process.execPath,'tools/data.mjs','join'))
console.log(run(process.execPath,'build.mjs','--out','ealdholt.html'))
const out = 'dist/bacuch'
rmSync(out,{recursive:true,force:true})
mkdirSync(out,{recursive:true})
for (const name of ['assets','bake','book','fonts','icons','LICENSE','CREDITS.md','THIRD_PARTY_NOTICES.md','manifest.webmanifest'])
  cpSync(source+'/'+name,out+'/'+name,{recursive:true})
const html = readFileSync(source+'/ealdholt.html','utf8')
  .replace('SK.clock = { get time()', 'SK.clock = { observe(hour){clock=hour}, get time()')
writeFileSync(out+'/index.html',html.replace(/<title>.*?<\/title>/,'<title>House Ealdholt · My Legacy</title>')
  .replace('<p class="sub">Bacúch</p>','<p class="sub">House Ealdholt · Bacúch</p>')
  .replace('</body>','<div id="root"></div><link rel="stylesheet" href="./house.css"><script type="module" src="./house.js"></script></body>'))
const crowd = 'main game/public/assets/legacy/environment/aethelgard/characters/crowd-v1'
for (const folder of ['', 'clips/']) {
  for (const name of ['SOURCES.md','CC0-1.0.txt','provenance.json',...(folder ? ['CC-BY-4.0.txt'] : [])])
    cpSync(crowd+'/'+folder+name,out+'/crowd-v1/'+folder+name)
}
const libraries=new Map()
function names(path) {
  if(!libraries.has(path)){
    const bytes=readFileSync(crowd+'/../'+path)
    libraries.set(path,JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12))).animations.map(c=>c.name))
  }
  return libraries.get(path)
}
const tools={}
const files=new Set()
for(const actor of cast(EALDHOLT_VILLAGE_POPULATION)) {
  const {person,model,library,walk,task}=actor
  files.add(model).add(library)
  const set=person.appearance.existingSet
  const read=path=>JSON.parse(readFileSync(crowd+'/../'+path,'utf8'))
  if(set) {
    for(const name of ['SOURCES.md','provenance.json','CC-BY-4.0.txt','CC0-1.0.txt'])
      files.add(set+'/'+name)
    const {propsByClip,props,workstation,propClips}=read(set+'/manifest.json')
    const file=set+'/'+props.file
    files.add(file)
    tools[person.id]={clips:names(library),file,propsByClip,workstation,propClips}
  } else {
    const {presentation}=read(model.replace('.glb','.json'))
    const m=person.appearance.motion
    const clips=[...new Set(['idle','talk',walk,task,m.idle,m.talk,...m.roleClips.flatMap(name=>[name,name+"_enter",name+"_exit"]),
      ...Object.keys(presentation.clips),walk+'_start',walk+'_stop','sit','sit_down','stand_up'])]
      .filter(name=>names(library).includes(name))
    for(const name of m.roleClips)if(!clips.includes(name))throw Error(person.id+' lacks '+name)
    const parts=[],visible={},byKey=new Map()
    for(const name of clips){
      const phase=name.endsWith('_enter')?'workEnter':name.endsWith('_exit')?'workExit':'work'
      const plan=planCrowdProps(presentation,{clips:{work:name.replace(/_(enter|exit)$/,''),[phase]:name}})
      visible[name]=plan.visible[phase].map(i=>{
        const p=plan.attachments[i],key=JSON.stringify(p)
        if(!byKey.has(key)){
          const file=presentation.kits[p.kit]
          files.add(file)
          byKey.set(key,parts.push({...p,file})-1)
        }
        return byKey.get(key)
      })
    }
    tools[person.id]={clips,parts,visible}
  }
}
for(const path of files) cpSync(crowd+'/../'+path,out+'/'+path)
writeFileSync(out+'/tools.json',JSON.stringify(tools))
cpSync('third_party/copper-acorn',out+'/copper-acorn',{recursive:true})
cpSync(source+'/tools/trees/LICENSE-ProcThreeTree.txt',out+'/LICENSE-ProcThreeTree.txt')
cpSync('LICENSE',out+'/House-Ealdholt-LICENSE')
cpSync('main game/node_modules/three/LICENSE',out+'/Three-LICENSE')
await buildHouse(out)

const clock=m=>[Math.floor(m/60),m%60].map(v=>String(v).padStart(2,'0')).join(':')
const rows=cast(EALDHOLT_VILLAGE_POPULATION).map(({person,home,work,start,end,path,lengths})=>({
  id:person.id,label:person.label,age:person.ageYears,work,home:homes[home],path,
  family:person.householdId.slice(9,-10).replaceAll('-',' '),meters:Math.round(lengths.at(-1)),
  start:clock(start),end:clock(end)
}))
const page=readFileSync('main game/src/bacuch/directory.html','utf8')
writeFileSync(out+'/directory.html',page.replace('REGISTER_DATA',()=>JSON.stringify(rows).replaceAll('<','\\u003c')))
