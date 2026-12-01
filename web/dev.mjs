import {createServer} from 'node:http';
import {Readable} from 'node:stream';
import {execFileSync,spawn} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';

process.chdir(fileURLToPath(new URL('.',import.meta.url)));
if(process.env.NODE_ENV!=='production')execFileSync(process.execPath,['build.mjs'],{stdio:'inherit'});
const {default:worker}=await import('./dist/server/index.js');
const {transcode}=await import('./dist/server/transcode.mjs');
const arg=name=>process.argv.includes(name)?process.argv[process.argv.indexOf(name)+1]:undefined;
const port=Number(arg('--port')||process.env.PORT||4177);
const host=arg('--host')||process.env.HOST||'127.0.0.1';
const origin=process.env.PUBLIC_ORIGIN?new URL(process.env.PUBLIC_ORIGIN):null;
const production=process.env.NODE_ENV==='production';
if(production&&(!origin||origin.protocol!=='https:'||origin.pathname!=='/'||origin.username||origin.password||origin.search||origin.hash||! /^[a-f\d]{64}$/i.test(process.env.SESSION_KEY||''))){
  throw new Error('Em produção, configure PUBLIC_ORIGIN com a URL HTTPS do site e SESSION_KEY com 64 dígitos hexadecimais.');
}
function localKey(){
  const file='.nexo-local-key';
  try {
    writeFileSync(file,randomBytes(32).toString('hex'),{mode:0o600,flag:'wx'});
  } catch(error) {
    if(error.code!=='EEXIST')throw error;
  }
  return readFileSync(file,'utf8').trim();
}
const env={
  ...process.env,
  ALLOW_HTTP_MEDIA:process.env.ALLOW_HTTP_MEDIA??String(!production&&!origin&&host==='127.0.0.1'),
  SESSION_KEY:process.env.SESSION_KEY??localKey()
};
const server=createServer(async(req,res)=>{
  const localHost=req.headers.host?.replace(/:\d+$/,'');
  if((!origin&&!['127.0.0.1','localhost'].includes(localHost))||!req.url?.startsWith('/')||req.url.startsWith('//')){
    res.writeHead(403).end('Abra o endereço configurado para o site.');
    return;
  }
  try{
    const base=origin?.origin||'http://'+req.headers.host;
    const url=new URL(req.url,base);
    if(url.origin!==base){res.writeHead(403).end();return;}
    if(Number(req.headers['content-length'])>8192){
      res.writeHead(413,{'Connection':'close'}).end('Solicitação grande demais.');
      return;
    }
    const controller=new AbortController();
    res.on('close',()=>controller.abort());
    const options={method:req.method,headers:req.headers,signal:controller.signal};
    if(!['GET','HEAD','DELETE'].includes(req.method)){
      let size=0;
      options.body=Readable.toWeb(req).pipeThrough(new TransformStream({
        transform(chunk,stream){
          size+=chunk.length;
          if(size>8192)stream.error(new Error('Solicitação grande demais.'));
          else stream.enqueue(chunk);
        }
      }));
      options.duplex='half';
    }
    const request=new Request(url,options);
    const out=await (url.pathname.startsWith('/api/compatible/')?transcode(request,env,url):worker.fetch(request,env));
    if(res.destroyed){await out.body?.cancel();return;}
    res.writeHead(out.status,Object.fromEntries(out.headers));
    if(out.body){
      const stream=Readable.fromWeb(out.body);
      res.on('close',()=>stream.destroy());
      stream.on('error',()=>res.destroy()).pipe(res);
    }else res.end();
  }catch{
    if(res.headersSent)res.destroy();
    else res.writeHead(500).end('Não foi possível atender o pedido.');
  }
});
server.once('error',error=>{
  console.error(error.code==='EADDRINUSE'?'A porta '+port+' já está em uso.':error.message);
  process.exitCode=1;
});
for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>process.exit(0));
server.listen(port,host,()=>{
  const url=(origin?.origin||'http://'+host+':'+port)+'/';
  console.log('Nexo Play em '+url);
  if(process.argv.includes('--open')){
    const browser=spawn('xdg-open',[url],{stdio:'ignore',detached:true});
    browser.on('error',()=>console.log('Abra o endereço acima manualmente.'));
    browser.unref();
  }
});
