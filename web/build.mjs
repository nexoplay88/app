import {mkdir,readdir,readFile,writeFile,copyFile} from 'node:fs/promises';
import {join,extname} from 'node:path';
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.png':'image/png','.webp':'image/webp','.mp4':'video/mp4'};
const assets={};
async function collect(dir,prefix=''){
  for(const item of await readdir(dir,{withFileTypes:true})){
    const path=join(dir,item.name),url=prefix+'/'+item.name;
    if(item.isDirectory()){await collect(path,url);continue}
    const mime=types[extname(path)];
    if(mime)assets[url]=[mime,(await readFile(path)).toString('base64')];
  }
}
await collect('public');
for(const required of ['/index.html','/app.js','/style.css','/assets/hls.min.js','/assets/hero.webp','/assets/demo.mp4']){
  if(!assets[required])throw Error('Arquivo ausente: '+required);
}
await mkdir('dist/server',{recursive:true});
for(const file of ['api.js','provider-fetch.mjs','upstream-address.mjs','cinemeta.mjs','tmdb-addon.mjs','transcode.mjs'])await copyFile('source/'+file,'dist/server/'+file);
await copyFile('source/worker.js','dist/server/index.js');
await writeFile('dist/server/assets.js','export const assets = '+JSON.stringify(assets)+';\n');
console.log('Site compilado, '+Object.keys(assets).length+' recursos.');
