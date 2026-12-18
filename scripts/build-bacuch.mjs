import {execFileSync} from 'node:child_process'
import {cpSync, existsSync, mkdirSync, readFileSync, writeFileSync, rmSync} from 'node:fs'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {EALDHOLT_VILLAGE_POPULATION} from '../shared/legacy/aethelgard/characters/village-population.ts'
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
writeFileSync(out+'/index.html',html.replace(/<title>.*?<\/title>/,'<title>House Ealdholt · My Legacy</title>')
  .replace('<p class="sub">Bacúch</p>','<p class="sub">House Ealdholt · Bacúch</p>')
  .replace('</body>','<script type="module" src="./market.js"></script></body>'))
const crowd = 'main game/public/assets/legacy/environment/aethelgard/characters/crowd-v1'
for (const folder of ['', 'clips/']) {
  for (const name of ['SOURCES.md','CC0-1.0.txt','provenance.json',...(folder ? ['CC-BY-4.0.txt'] : [])])
    cpSync(crowd+'/'+folder+name,out+'/crowd-v1/'+folder+name)
}
for (const actor of cast(EALDHOLT_VILLAGE_POPULATION))
  for (const path of [actor.model,actor.library])
    cpSync(crowd+'/../'+path,out+'/'+path)
cpSync(source+'/tools/trees/LICENSE-ProcThreeTree.txt',out+'/LICENSE-ProcThreeTree.txt')
cpSync('LICENSE',out+'/House-Ealdholt-LICENSE')
cpSync('main game/node_modules/three/LICENSE',out+'/Three-LICENSE')
await build({entryPoints:['main game/src/bacuch/main.mjs'],bundle:true,format:'esm',outfile:out+'/market.js'})
