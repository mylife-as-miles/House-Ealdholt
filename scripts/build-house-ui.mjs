import {build} from 'esbuild'
import {cpSync,existsSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {createHash} from 'node:crypto'

export async function buildHouse(out) {
  const src=resolve('main game/src')
  const tracks=['sanguis-et-terra','le-roi-muet','la-felure-demure','krom-shahid','cyning-slieht','slay-the-iron-slave']
  const music=tracks.every(name=>existsSync('main game/public/audio/soundtrack/'+name+'.mp3'))
  if(music)cpSync('main game/public/audio/soundtrack',out+'/audio/soundtrack',{recursive:true})
  const hash=createHash('sha256').update(readFileSync(src+'/bacuch/sites.json')).digest('hex')
  // Keep the standalone House entry and its inherited session. Only the
  // source discovery and rendering modules change for this distribution.
  await build({entryPoints:[src+'/house-main.tsx'],bundle:true,format:'esm',jsx:'automatic',
    outfile:out+'/house.js',external:['/fonts/*','/assets/*'],minify:true,
    define:{'import.meta.env':JSON.stringify({BASE_URL:'./',DEV:false,PROD:true,HOUSE_NO_TRACKS:!music}),
      'process.env.NODE_ENV':'"production"',__BACUCH_SITES__:JSON.stringify(hash)},
    plugins:[{name:'bacuch-world',setup(b){
      b.onResolve({filter:/^\.\/legacy\/release-village$/},()=>({path:'release',namespace:'valley'}))
      b.onLoad({filter:/.*/,namespace:'valley'},()=>({contents:'export const desktopReleaseVillage={urls:{base:new URL("./",document.baseURI).href}}'}))
      b.onResolve({filter:/^\.\/village-view$/},args=>args.importer.endsWith('/AethelgardPreview.tsx')?{path:src+'/bacuch/main.mjs'}:undefined)
    }}]})
  const css=out+'/house.css'
  writeFileSync(css,readFileSync(css,'utf8').replaceAll('/fonts/','./fonts/'))
  cpSync('main game/public/fonts',out+'/fonts',{recursive:true})
  cpSync(src+'/bacuch/valley.webp',out+'/assets/legacy/ealdholt-loading.webp')
  cpSync(src+'/legacy/aethelgard/threeui-community/LICENSE',out+'/ThreeUI-LICENSE')
}
