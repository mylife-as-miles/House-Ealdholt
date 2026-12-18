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
    tools[person.id]={file,propsByClip,workstation,propClips}
  } else {
    const {presentation}=read(model.replace('.glb','.json'))
    const plan=planCrowdProps(presentation,{clips:{idle:'idle',talk:'talk',walk,work:task}})
    const parts=plan.attachments.map(p=>({...p,file:presentation.kits[p.kit]}))
    for(const part of parts) files.add(part.file)
    tools[person.id]={parts,visible:{idle:plan.visible.idle,talk:plan.visible.talk,[walk]:plan.visible.walk,[task]:plan.visible.work}}
  }
}
for(const path of files) cpSync(crowd+'/../'+path,out+'/'+path)
writeFileSync(out+'/tools.json',JSON.stringify(tools))
cpSync('third_party/copper-acorn',out+'/copper-acorn',{recursive:true})
cpSync(source+'/tools/trees/LICENSE-ProcThreeTree.txt',out+'/LICENSE-ProcThreeTree.txt')
cpSync('LICENSE',out+'/House-Ealdholt-LICENSE')
cpSync('main game/node_modules/three/LICENSE',out+'/Three-LICENSE')
await buildHouse(out)

// Display names for the pinned building keys. Larger houses have shared entrances.
const homes = {
  mill:'Mill house',pla1:'High Road 1',log3:'High Road 2',tim1:'High Road 3',
  log2:'High Road 4',pla1b:'High Road 5',tall:'Valley Way 1',log3b:'Valley Way 2',
  log1b:'Valley Way 3',cot2b:'Valley Way 4',long2:'Longhouse',log3c:'Ford Lane 1',
  cot1b:'Ford Lane 2',cot3:'Field Way 1',cot1:'Field Way 2',tim2:'Tavern',
  rych:'Reeve hall',pla2:'Parsonage',log3_2:'Smithy',guardhouse:'Guardhouse'
}
const clock=m=>[Math.floor(m/60),m%60].map(v=>String(v).padStart(2,'0')).join(':')
const rows=cast(EALDHOLT_VILLAGE_POPULATION).map(({person,home,work,start,end,path,lengths})=>({
  id:person.id,label:person.label,age:person.ageYears,work,home:homes[home],path,
  family:person.householdId.slice(9,-10).replaceAll('-',' '),meters:Math.round(lengths.at(-1)),
  start:clock(start),end:clock(end)
}))
const page=readFileSync('main game/src/bacuch/directory.html','utf8')
writeFileSync(out+'/directory.html',page.replace('REGISTER_DATA',()=>JSON.stringify(rows).replaceAll('<','\\u003c')))
