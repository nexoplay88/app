import {spawn} from 'node:child_process';
import {createReadStream, mkdtempSync, rmSync} from 'node:fs';
import {readFile, stat, readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {authenticatedSession, openMedia} from './api.js';

const jobs = new Map();
const slots = 2;
const idle = 120000;
const maxDisk = 1536 * 1024 ** 2;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const fail = (message, status) => Response.json({error:message}, {status,headers:{'Cache-Control':'no-store'}});
let root;

function remove(job) {
  jobs.delete(job.id);
  job.abort.abort();
  if (job.process?.exitCode === null && job.process.signalCode === null) {
    job.process.kill('SIGKILL');
    job.process.once('close', () => rmSync(job.path, {recursive:true,force:true}));
  } else rmSync(job.path, {recursive:true,force:true});
}
const cleanup = setInterval(async () => {
  for (const job of jobs.values()) {
    if (Date.now()-job.accessed>idle) { remove(job); continue; }
    try {
      let size = 0;
      for (const file of await readdir(job.path)) size+=(await stat(join(job.path,file))).size;
      if (size>maxDisk) remove(job);
    } catch { /* O player pode encerrar durante a leitura. */ }
  }
}, 15000);
cleanup.unref();
process.on('exit', () => {
  for (const job of jobs.values()) job.process?.kill('SIGKILL');
  if (root) rmSync(root, {recursive:true,force:true});
});

async function convert(job, request, session, secret, parts, env) {
  try {
    const input=new Request(request.url,{signal:job.abort.signal});
    const {response}=await openMedia(input,session,secret,parts,env);
    if (!response.ok || !response.body || /text\/html|application\/json|mpegurl/i.test(response.headers.get('content-type')||'')) {
      await response.body?.cancel();
      throw new Error('O servidor não entregou um arquivo de vídeo para converter.');
    }
    const args=[
      '-hide_banner','-loglevel','error','-nostdin','-filter_threads','1',
      ...(job.live?[]:['-readrate','4']),
      '-protocol_whitelist','pipe','-i','pipe:0','-map','0:v:0','-map','0:a:0?','-sn','-dn',
      '-vf',"scale='min(1280,iw)':-2,format=yuv420p",
      '-c:v','libx264','-threads','2','-preset','ultrafast','-crf','25','-maxrate','1200k','-bufsize','2400k',
      '-force_key_frames','expr:gte(t,n_forced*2)','-c:a','aac','-ac','2','-b:a','128k',
      '-f','hls','-hls_time','2','-hls_flags',job.live?'delete_segments+independent_segments+temp_file':'independent_segments+temp_file',
      ...(job.live?['-hls_list_size','6']:['-hls_playlist_type','event']),
      '-hls_segment_filename','segment-%08d.ts','index.m3u8'
    ];
    if (job.abort.signal.aborted) { await response.body.cancel(); return; }
    const child=spawn(env.FFMPEG_PATH||'ffmpeg',args,{cwd:job.path,stdio:['pipe','ignore','ignore']});
    job.process=child;
    child.on('error', () => { job.failure='FFmpeg indisponível no servidor.'; });
    child.on('close', code => { if(code!==0&&!job.failure)job.failure='Não foi possível converter o vídeo enviado pelo servidor.'; });
    await pipeline(Readable.fromWeb(response.body),child.stdin,{signal:job.abort.signal}).catch(() => {});
  } catch (failure) {
    if (!job.abort.signal.aborted) job.failure=failure.status?failure.message:'Não foi possível abrir a mídia neste servidor.';
  }
}

export async function transcode(request, env, url) {
  try {
    const origin=request.headers.get('origin');
    if (origin&&origin!==url.origin) return fail('Origem inválida.',403);
    const {session,secret}=await authenticatedSession(request,env);
    const parts=url.pathname.split('/').slice(3);
    if (request.method==='POST'&&parts[0]==='start') {
      const media=parts.slice(1);
      const [kind,id,ext]=media;
      if (media.length!==3|| !/^(live|movie|series)$/.test(kind)||!/^\d{1,16}$/.test(id)||!/^(mp4|m4v|mkv|webm|avi|ts|mov)$/.test(ext))return fail('Conteúdo inválido.',400);
      if (request.signal.aborted) return fail('Reprodução cancelada.',408);
      for (const job of jobs.values()) if(job.owner===session.nonce)remove(job);
      if (jobs.size>=slots) return fail('O conversor está ocupado. Tente novamente em instantes.',503);
      root ??= mkdtempSync(join(tmpdir(),'nexo-video-'));
      const job={id:randomUUID(),owner:session.nonce,live:kind==='live',accessed:Date.now(),abort:new AbortController()};
      job.path=mkdtempSync(join(root,'video-'));
      jobs.set(job.id,job);
      void convert(job,request,session,secret,media,env);
      return Response.json({id:job.id,src:'/api/compatible/'+job.id+'/index.m3u8'},{headers:{'Cache-Control':'no-store'}});
    }
    const [id,file]=parts;
    const job=jobs.get(id);
    if (!job || job.owner!==session.nonce) return fail('Abra o player novamente.',404);
    if (request.method==='DELETE'){remove(job);return new Response(null,{status:204});}
    if (request.method!=='GET'||! /^(?:index\.m3u8|segment-\d{8}\.ts)$/.test(file||'')) return fail('Arquivo inválido.',404);
    job.accessed=Date.now();
    const path=join(job.path,file);
    if (file==='index.m3u8'){
      for(let tries=0;tries<80;tries++){
        if(request.signal.aborted||job.abort.signal.aborted)break;
        const manifest=await readFile(path,'utf8').catch(()=>null);
        if(manifest?.includes('#EXTINF:'))return new Response(manifest,{headers:{'Content-Type':'application/vnd.apple.mpegurl','Cache-Control':'no-store'}});
        if(job.failure)break;
        await wait(250);
      }
      return fail(job.failure||'O vídeo compatível ainda está sendo preparado.',502);
    }
    const info=await stat(path).catch(()=>null);
    if(!info)return fail('Trecho indisponível.',404);
    return new Response(Readable.toWeb(createReadStream(path)),{headers:{'Content-Type':'video/mp2t','Content-Length':String(info.size),'Cache-Control':'private, max-age=180'}});
  } catch(failure) {
    return fail(failure.status?failure.message:'Não foi possível preparar o vídeo compatível.',failure.status||500);
  }
}
