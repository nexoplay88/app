import {providerFetch} from './provider-fetch.mjs';
import {safeURL} from './upstream-address.mjs';
import {cinemetaArtwork,cleanTitle,imdbId,titleKey} from './cinemeta.mjs';
import {tmdbArtwork} from './tmdb-addon.mjs';

const CONFIG_URL = 'https://nexoplay88.github.io/app/Aplicativos/dns-codigos/nexo_play_codigos.json';
const kinds = {
  live: ['get_live_categories','get_live_streams','stream_id'],
  movie: ['get_vod_categories','get_vod_streams','stream_id'],
  series: ['get_series_categories','get_series','series_id']
};
const ttl = 60 * 60 * 12;
const encoder = new TextEncoder(), decoder = new TextDecoder();
const store = new Map(), externalStore = new Map();
const json = (data, status=200, headers={}) => Response.json(data,{status,headers:{'Cache-Control':'no-store',...headers}});
const error = (message, status=400) => Object.assign(new Error(message),{status});
const text = value => typeof value === 'string' || typeof value === 'number' ? String(value) : '';
const list = value => Array.isArray(value) ? value : [];
const number = value => Math.max(0,Number(value)||0);
const digits = value => /^\d{1,16}$/.test(text(value));
const format = (value, fallback) => /^(mp4|m4v|mkv|webm|avi|ts|m3u8|mov)$/i.test(text(value)) ? text(value).toLowerCase() : fallback;
const year = (...values) => values.map(v=>text(v).match(/\b(?:19|20)\d{2}\b/)?.[0]).find(Boolean)||'';

function image(value,host) {
  try { return value && text(value).length<1800?safeURL(text(value),host?host+'/':undefined).href:''; } catch { return ''; }
}
async function artwork(value,session,secret) {
  return value?'/api/art/'+await seal({url:value},secret,'art:'+session.profile):'';
}
function browserArtwork(value){
  const src=image(value);
  if(!src)return '';
  const url=new URL(src);
  return url.protocol==='https:'&&!url.port&&!url.search&&!url.hash&&
    ['episodes.metahub.space','images.metahub.space','image.tmdb.org','assets.fanart.tv'].includes(url.hostname)?url.href:'';
}
async function upstream(url,{headers,redirect=false,insecure=false,timeout=12000,signal,fetchUpstream=providerFetch}={}) {
  for(let count=0;count<5;count++) {
    if (url.protocol!=='https:' && !insecure) throw Object.assign(error('O servidor precisa oferecer conexão HTTPS.',502),{code:'HTTP_UPSTREAM_DISABLED'});
    let response;
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),timeout);
    try {
      const combined=signal?AbortSignal.any([controller.signal,signal]):controller.signal;
      response=await fetchUpstream(url,{headers,signal:combined});
    } catch { throw error('O servidor demorou a responder ou está indisponível.',502); }
    finally { clearTimeout(timer); }
    if (response.status<300 || response.status>399) return {response,url};
    const target=response.headers.get('location');
    await response.body?.cancel();
    if(!target)break;
    const next=safeURL(target,url);
    if (!redirect && next.host!==url.host) throw error('O servidor redirecionou para outro endereço.',502);
    url=next;
  }
  throw error('Redirecionamento inválido do servidor.',502);
}
async function loadJson(url, opts={}) {
  const {response}=await upstream(url,{...opts,signal:AbortSignal.timeout(opts.timeout||12000)});
  if(!response.ok){
    await response.body?.cancel();
    if(response.status===401||response.status===403)throw error('Acesso recusado pelo servidor.',401);
    throw error('Não foi possível consultar o servidor.',502);
  }
  const limit=24*1024*1024;
  if (number(response.headers.get('content-length'))>limit) { await response.body?.cancel(); throw error('Catálogo grande demais. Escolha uma categoria.',413); }
  const reader=response.body.getReader(), chunks=[];
  let size=0;
  try {
    for (;;) {
      const {done,value}=await reader.read();
      if (done) break;
      size+=value.length;
      if (size>limit) throw error('Catálogo grande demais. Escolha uma categoria.',413);
      chunks.push(value);
    }
    const bytes=new Uint8Array(size); let offset=0;
    for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length}
    return JSON.parse(decoder.decode(bytes));
  } catch(e) {
    if(e.status) throw e;
    throw error('O servidor não retornou um catálogo válido.',502);
  } finally { await reader.cancel().catch(()=>{}); }
}
function apiURL(session, action='', extra={}) {
  const url=safeURL(session.host+'/player_api.php');
  url.search=new URLSearchParams({username:session.user,password:session.password,...(action?{action}:{}),...extra});
  return url;
}
function tokenBytes(value) { return Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0)); }
function encodeToken(bytes) { return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,''); }
async function key(env){
  const hex=env.SESSION_KEY;
  if(!/^[\da-f]{64}$/i.test(hex||'')) throw error('Login real ainda indisponível nesta instalação.',503);
  return crypto.subtle.importKey('raw',Uint8Array.from(hex.match(/../g),x=>parseInt(x,16)),'AES-GCM',false,['encrypt','decrypt']);
}
async function seal(data, secret, purpose) {
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const encrypted=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(purpose)},secret,encoder.encode(JSON.stringify(data))));
  const combined=new Uint8Array(12+encrypted.length);combined.set(iv);combined.set(encrypted,12);
  return encodeToken(combined);
}
async function unseal(value,secret,purpose) {
  if(!value || value.length>4800)return null;
  try{
    const bytes=tokenBytes(value);
    return JSON.parse(decoder.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.subarray(0,12),additionalData:encoder.encode(purpose)},secret,bytes.subarray(12))));
  }catch{return null}
}
const cookie=(value,age,url)=>'nexo_session='+value+'; Path=/api; HttpOnly; SameSite=Strict; Max-Age='+age+(url.protocol==='https:'?'; Secure':'');
function cache(key,fn,ms=300000,entries=store,max=16){
  const hit=entries.get(key);
  if(hit?.expires>Date.now())return hit.value;
  if(entries.size>=max)entries.delete(entries.keys().next().value);
  const value=fn().catch(e=>{if(entries.get(key)?.value===value)entries.delete(key);throw e});
  entries.set(key,{expires:Date.now()+ms,value});
  return value;
}
async function readInput(req) {
  if(!req.headers.get('content-type')?.startsWith('application/json'))throw error('Informe os dados de acesso.');
  const raw=await req.text();
  if(raw.length>2048)throw error('Dados de acesso inválidos.');
  try{return JSON.parse(raw)||{}}catch{throw error('Dados de acesso inválidos.')}
}
async function serversFor(code,env){
  const config=await cache('codes:'+text(env.CODES_URL),()=>loadJson(safeURL(env.CODES_URL||CONFIG_URL),{timeout:10000,fetchUpstream:env.FETCH_UPSTREAM}));
  const entry=config?.codigos?.[code];
  if(!entry)throw error('Código não encontrado.',401);
  const result=[], seen=new Set();
  for(const [group,source] of list(entry.fontes).entries()){
    for(const server of list(source.servidores)){
      try{
        const rawHost=text(server.serverHost).trim();
        const target=safeURL(rawHost.includes('://')?rawHost:'https://'+rawHost);
        if(env.ALLOW_HTTP_UPSTREAM!=='true')target.protocol='https:';
        const host=target.origin+target.pathname.replace(/\/player_api\.php.*$|\/$/g,'');
        if(seen.has(group+'|'+host))continue;
        seen.add(group+'|'+host);
        const digest=await crypto.subtle.digest('SHA-256',encoder.encode(group+'|'+host));
        const sourceName=(text(source.nomeFonte)||'Nexo Play').slice(0,100);
        result.push({id:encodeToken(new Uint8Array(digest).slice(0,12)),group,source:sourceName,host,name:(text(server.serverName)||sourceName).slice(0,100)});
      }catch{/* Skip invalid entries from the server directory. */}
    }
  }
  if(!result.length)throw error('Este código está sem servidores configurados.',502);
  return result;
}
async function authenticate(candidate, credentials, env){
  const {id:serverId,host,name}=candidate;
  const insecure=host.startsWith('http:') && env.ALLOW_HTTP_UPSTREAM==='true';
  const session={...credentials,serverId,host,name,insecure};
  const opts={insecure,timeout:6500,fetchUpstream:env.FETCH_UPSTREAM};
  let data;
  if(insecure){
    const httpsHost='https:'+host.slice(5);
    try{
      data=await loadJson(apiURL({...session,host:httpsHost}),{...opts,insecure:false,timeout:3000});
      Object.assign(session,{host:httpsHost,insecure:false});
    }catch(failure){
      if(failure.status===401)throw failure;
    }
  }
  data??=await loadJson(apiURL(session),opts);
  if(text(data?.user_info?.auth)!=='1'||text(data.user_info?.status||'Active').toLowerCase()!=='active')return null;
  return session;
}
async function startSession(session,secret,url){
  const digest=await crypto.subtle.digest('SHA-256',encoder.encode(session.code+'\n'+session.user));
  Object.assign(session,{profile:encodeToken(new Uint8Array(digest).slice(0,12)),expires:Date.now()+ttl*1000,nonce:crypto.randomUUID()});
  return json(publicSession(session),200,{'Set-Cookie':cookie(await seal(session,secret,'session'),ttl,url)});
}
function publicSession({profile,name,serverId}){
  return {profile,name,serverId};
}
async function login(req,env,url){
  const {code,user,password}=await readInput(req);
  if(typeof code!=='string'||!/^\d{4}$/.test(code)||typeof user!=='string'||!user.trim()||user.length>128||typeof password!=='string'||!password||password.length>128)throw error('Preencha o código de quatro dígitos, o login e a senha.');
  const secret=await key(env);
  const candidates=(await serversFor(code,env)).slice(0,12);
  let received=false;
  for(let offset=0;offset<candidates.length;offset+=3){
    const attempts=await Promise.allSettled(candidates.slice(offset,offset+3).map(candidate=>authenticate(candidate,{code,user:user.trim(),password},env)));
    received ||= attempts.some(attempt=>attempt.status==='fulfilled'||attempt.reason?.status===401);
    const match=attempts.find(attempt=>attempt.status==='fulfilled'&&attempt.value)?.value;
    if(match)return startSession(match,secret,url);
  }
  throw error(received?'O servidor não aceitou o login ou a conta está inativa.':'Nenhum servidor do código respondeu à validação.',received?401:502);
}
async function changeServer(req,env,url,session,secret){
  const {id}=await readInput(req);
  const candidate=(await serversFor(session.code,env)).find(server=>server.id===id);
  if(!candidate)throw error('Servidor não encontrado.');
  if(id===session.serverId)return json(publicSession(session));
  const {code,user,password}=session;
  const match=await authenticate(candidate,{code,user,password},env);
  if(!match)throw error('A conta não está ativa neste servidor.',403);
  return startSession(match,secret,url);
}

function addedTime(row){
  for(const value of [row.added,row.date_added,row.last_modified]){
    const raw=text(value).trim();
    if(/^\d{1,13}$/.test(raw)){
      const stamp=Number(raw);
      if(stamp>0)return stamp<1e12?stamp*1000:stamp;
    }else if(/^\d{4}-\d{2}-\d{2}(?:$|T| )/.test(raw)){
      const stamp=Date.parse(raw);
      if(Number.isFinite(stamp)&&stamp>0)return stamp;
    }
  }
  return 0;
}

function mostRecentlyAdded(a,b){
  const added=b.addedAt-a.addedAt;
  if(added)return added;
  const left=a.id.padStart(16,'0'),right=b.id.padStart(16,'0');
  return right>left?1:right<left?-1:0;
}
function titleIdentity(...records){
  const names=records.flatMap(record=>[record.original_name,record.original_title,record.o_name,record.title])
    .map(text).filter(Boolean).slice(0,4).map(name=>name.slice(0,150));
  const imdb=records.flatMap(record=>[record.imdb_id,record.imdbId,record.imdb,record.imdb_url]).map(imdbId).find(Boolean)||'';
  const tmdb=records.flatMap(record=>[record.tmdb_id,record.tmdbId]).map(text).find(value=>/^[1-9]\d{0,9}$/.test(value))||'';
  return {names,imdb,tmdb};
}
function card(row,kind,host){
  const id=text(row?.[kinds[kind][2]]);
  if(!digits(id))return null;
  return {id,kind,title:text(row.name)||'Sem título',image:image(row.stream_icon||row.cover||row.cover_big,host),addedAt:addedTime(row),year:year(row.year,row.release_date,row.releaseDate,row.name),identity:titleIdentity(row),format:format(row.container_extension,kind==='live'?'m3u8':'mp4')};
}
async function catalogRecords(session,kind,cat,env){
  const action=kinds[kind][1];
  const hostKey=session.host+'|'+session.profile+'|'+session.nonce+'|'+kind;
  const opts={insecure:session.insecure,timeout:25000,fetchUpstream:env.FETCH_UPSTREAM};
  return cache(hostKey+'|'+cat,async()=>{
    const rows=await loadJson(apiURL(session,action,cat?{category_id:cat}:{}),opts);
    if(!Array.isArray(rows))throw error('O servidor não retornou uma lista para esta seção.',502);
    const cards=rows.filter(row=>row&&(!cat||text(row.category_id)===cat||list(row.category_ids).some(id=>text(id)===cat))).map(row=>card(row,kind,session.host)).filter(Boolean);
    return kind==='live'?cards:cards.sort(mostRecentlyAdded);
  });
}
function matchTitleName(value){
  const name=text(value).replace(/(?:\s*[\[(](?:4k|uhd|fhd|hd|dublado|legendado|dual[ -]?áudio)[\])])+\s*$/i,'');
  return titleKey(cleanTitle(name));
}
async function findSavedTitle(req,session,secret,env){
  const {kind,title,year:inputYear,identity}=await readInput(req);
  if(!['movie','series'].includes(kind)||typeof title!=='string'||!title.trim()||title.length>250)throw error('Título inválido.');
  const savedIdentity=titleIdentity({imdb:identity?.imdb,tmdb_id:identity?.tmdb});
  const savedYear=year(inputYear,title);
  const names=new Set([title,...list(identity?.names).slice(0,4)].map(matchTitleName).filter(Boolean));
  const matches=[];
  for(const item of await catalogRecords(session,kind,'',env)){
    const {imdb,tmdb}=item.identity;
    if(savedIdentity.imdb&&imdb&&imdb!==savedIdentity.imdb||savedIdentity.tmdb&&tmdb&&tmdb!==savedIdentity.tmdb)continue;
    const exactId=Boolean(imdb&&imdb===savedIdentity.imdb||tmdb&&tmdb===savedIdentity.tmdb);
    if(!exactId&&savedYear&&item.year&&item.year!==savedYear)continue;
    if(!exactId&&![item.title,...item.identity.names].some(name=>names.has(matchTitleName(name))))continue;
    const score=exactId?3:(item.year&&item.year===savedYear?2:1);
    matches.push({item,score});
  }
  matches.sort((a,b)=>b.score-a.score||mostRecentlyAdded(a.item,b.item));
  const strongest=matches.filter(match=>match.score===matches[0]?.score).slice(0,12);
  const items=await Promise.all(strongest.map(async ({item})=>({...item,image:await artwork(item.image,session,secret)})));
  return json({items});
}
async function catalog(session,url,kind,secret,env){
  const [categoryAction]=kinds[kind];
  const cat=url.searchParams.get('category')||'';
  const q=(url.searchParams.get('q')||'').trim().toLocaleLowerCase('pt-BR').slice(0,100);
  const offset=Math.min(100000,Math.floor(number(url.searchParams.get('offset'))));
  const recent=kind!=='live'&&url.searchParams.get('sort')==='recent';
  const limit=recent?10:36;
  if(cat&&!digits(cat))throw error('Categoria inválida.');
  const hostKey=session.host+'|'+session.profile+'|'+session.nonce+'|'+kind;
  const opts={insecure:session.insecure,timeout:25000,fetchUpstream:env.FETCH_UPSTREAM};
  const categoryTask=recent?Promise.resolve([]):cache(hostKey+'|categories',async()=>list(await loadJson(apiURL(session,categoryAction),opts)).filter(c=>digits(c.category_id)).map(c=>({id:text(c.category_id),name:text(c.category_name)}))).catch(()=>[]);
  const records=await catalogRecords(session,kind,cat,env);
  const matches=q?records.filter(r=>r.title.toLocaleLowerCase('pt-BR').includes(q)):records;
  const items=await Promise.all(matches.slice(offset,offset+limit).map(async item=>({...item,image:await artwork(item.image,session,secret)})));
  return json({items,next:offset+limit<matches.length?offset+limit:null,categories:await categoryTask});
}
async function readTitle(session,kind,id,env){
  if(!digits(id)||!['movie','series'].includes(kind))throw error('Título inválido.');
  const series=kind==='series';
  const data=await cache('detail|'+session.nonce+'|'+kind+'|'+id,()=>
    loadJson(apiURL(session,series?'get_series_info':'get_vod_info',series?{series_id:id}:{vod_id:id}),
      {insecure:session.insecure,fetchUpstream:env.FETCH_UPSTREAM}));
  if(!data||(!data.info&&!data.movie_data&&!data.episodes))throw error('O servidor não retornou os detalhes deste título.',502);
  return data;
}
function titleImages(data,host){
  const info=data.info||{}, main=data.movie_data||{};
  const art=list(info.backdrop_path).concat(typeof info.backdrop_path==='string'?info.backdrop_path:[]).map(value=>image(value,host)).find(Boolean);
  const cover=[info.cover,info.movie_image,info.cover_big,main.stream_icon].map(value=>image(value,host)).find(Boolean);
  return {art,cover};
}
function episodeImage(episode,host){
  const info=episode?.info;
  return image(info?.movie_image||info?.cover_big||info?.cover,host);
}
async function details(session,kind,id,secret,env){
  const series=kind==='series';
  const data=await readTitle(session,kind,id,env);
  const info=data.info||{}, main=data.movie_data||{};
  const {art,cover}=titleImages(data,session.host);
  const [detailArt,detailCover]=await Promise.all([artwork(art,session,secret),artwork(cover,session,secret)]);
  const item={id,kind,title:text(info.name||main.name||info.title),description:text(info.plot||info.description).slice(0,2000),art:detailArt,image:detailCover,year:year(info.year,info.releaseDate,info.releasedate),genre:text(info.genre),duration:text(info.duration),identity:titleIdentity(info,main),format:format(main.container_extension||info.container_extension,'mp4'),seasons:[]};
  if(series){
    const groups=data.episodes||{};
    item.seasons=Object.entries(groups).filter(([s,episodes])=>/^\d{1,4}$/.test(s)&&Array.isArray(episodes)).sort(([a],[b])=>Number(a)-Number(b)).map(([s,episodes])=>({number:Number(s),episodes:episodes.filter(e=>e&&digits(e.id)).map(e=>({id:text(e.id),number:number(e.episode_num),title:text(e.title)||'Episódio '+text(e.episode_num),description:text(e.info?.plot).slice(0,350),image:episodeImage(e,session.host),duration:text(e.info?.duration),format:format(e.container_extension,'mp4')})).sort((a,b)=>a.number-b.number)})).filter(s=>s.episodes.length);
  }
  await Promise.all(item.seasons.flatMap(season=>season.episodes.map(async episode=>{
    episode.image=await artwork(episode.image,session,secret);
  })));
  return json(item);
}
async function resolveExternalArtwork(data,kind,source,env){
  const info=data.info||{}, main=data.movie_data||{};
  const metadata={
    kind,
    names:[info.original_name,info.original_title,info.o_name,main.original_name,main.original_title,info.name,main.name,info.title],
    date:year(info.year,info.release_date,info.releaseDate,info.releasedate,main.year,info.name,main.name),
    imdb:[info.imdb_id,info.imdbId,info.imdb,info.imdb_url,main.imdb_id,main.imdbId,main.imdb,main.imdb_url],
    tmdb:[info.tmdb_id,info.tmdbId,main.tmdb_id,main.tmdbId].map(text).find(value=>/^[1-9]\d{0,9}$/.test(value))||''
  };
  const read=(origin,path,timeout)=>cache('external|'+origin+path,()=>loadJson(safeURL(origin+path),{
    timeout,fetchUpstream:env.FETCH_UPSTREAM
  }),60*60*1000,externalStore,32);
  return source==='tmdb'
    ?tmdbArtwork(metadata,read)
    :cinemetaArtwork(metadata,path=>read('https://v3-cinemeta.strem.io',path,7000));
}
async function externalArtwork(session,kind,id,secret,env,source){
  const data=await readTitle(session,kind,id,env);
  const found=await resolveExternalArtwork(data,kind,source,env);
  if(!found)return json({art:'',logo:'',episodes:{}});
  const [art,logo]=await Promise.all([found.background,found.logo].map(value=>artwork(image(value),session,secret)));
  const pairs=kind==='series'?await Promise.all(Object.entries(data.episodes||{}).flatMap(([season,episodes])=>
    list(episodes).filter(episode=>episode&&digits(episode.id)).map(async episode=>{
      const key=Number(season)+':'+number(episode.episode_num);
      const url=image(found.episodes.get(key));
      return [text(episode.id),browserArtwork(url)||await artwork(url,session,secret)];
    }))):[];
  return json({art,logo,artDirect:browserArtwork(found.background),logoDirect:browserArtwork(found.logo),episodes:Object.fromEntries(pairs.filter(([,url])=>url))});
}
async function resumeArtwork(session,serverId,id,url,secret,env){
  if(!/^[\w-]{16}$/.test(serverId)||!digits(id))throw error('Título inválido.');
  const season=url.searchParams.get('season')||'0';
  const episodeId=url.searchParams.get('episode')||'';
  const episodeNumber=url.searchParams.get('number')||'0';
  if(!/^\d{1,4}$/.test(season)||episodeId&&!digits(episodeId)||!/^\d{1,6}$/.test(episodeNumber))throw error('Episódio inválido.');
  let provider=session;
  if(serverId!==session.serverId){
    provider=await cache('resume-provider|'+session.nonce+'|'+serverId,async()=>{
      const candidate=(await serversFor(session.code,env)).find(server=>server.id===serverId);
      if(!candidate)throw error('Servidor de origem indisponível.',404);
      const {code,user,password}=session;
      const authorized=await authenticate(candidate,{code,user,password},env);
      if(!authorized)throw error('Conta indisponível no servidor de origem.',403);
      return {...authorized,profile:session.profile,nonce:session.nonce+'|'+serverId};
    });
  }
  const data=await readTitle(provider,'series',id,env);
  const seasonNumber=Number(season);
  const episodes=list(Object.entries(data.episodes||{}).find(([key])=>Number(key)===seasonNumber)?.[1]);
  const episode=episodes.find(item=>item&&text(item.id)===episodeId)||
    episodes.find(item=>item&&episodeNumber!=='0'&&number(item.episode_num)===Number(episodeNumber));
  const position=seasonNumber+':'+(episode?number(episode.episode_num):episodeNumber);
  const {art,cover}=titleImages(data,provider.host);
  const [cinemeta,tmdb]=await Promise.all(['cinemeta','tmdb'].map(source=>
    resolveExternalArtwork(data,'series',source,env).catch(()=>null)));
  const candidates=[
    cinemeta?.episodes.get(position),tmdb?.episodes.get(position),
    episodeImage(episode,provider.host),art,cover,cinemeta?.background,tmdb?.background,cinemeta?.poster,tmdb?.poster
  ];
  const images=await Promise.all([...new Set(candidates.map(value=>image(value)).filter(Boolean))].slice(0,7)
    .map(value=>browserArtwork(value)||artwork(value,session,secret)));
  return json({images});
}
async function coverImage(session,secret,token,env) {
  const asset=await unseal(token,secret,'art:'+session.profile);
  if(!asset)throw error('Imagem indisponível.',404);
  const {response}=await upstream(safeURL(asset.url),{timeout:5000,signal:AbortSignal.timeout(7500),redirect:true,insecure:true,fetchUpstream:env.FETCH_UPSTREAM});
  const type=response.headers.get('content-type')||'';
  if(!response.ok||!/^image\/(jpeg|png|webp|avif|gif)(?:;|$)/i.test(type)){
    await response.body?.cancel();
    throw error('Imagem indisponível.',404);
  }
  return new Response(response.body,{headers:{'Content-Type':type,'Cache-Control':'private, max-age=3600','X-Content-Type-Options':'nosniff'}});
}
function mediaHeaders(response){
  const allowed=['content-type','content-length','content-range','accept-ranges'];
  const headers=new Headers({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"});
  for(const name of allowed){const value=response.headers.get(name);if(value)headers.set(name,value)}
  return headers;
}
const mediaType={mp4:'video/mp4',m4v:'video/mp4',mkv:'video/x-matroska',webm:'video/webm',avi:'video/x-msvideo',ts:'video/mp2t',mov:'video/quicktime'};
export async function openMedia(req,session,secret,parts,env) {
  let target, ext;
  if(parts[0]==='part'){
    const part=await unseal(parts[1],secret,session.nonce);
    if(!part||part.expires<Date.now())throw error('Abra o player novamente.',401);
    target=safeURL(part.url);
  }else{
    const [kind,id,extension]=parts;
    if(!Object.hasOwn(kinds,kind)||!digits(id)||format(extension,'')!==extension)throw error('Conteúdo inválido.');
    ext=extension;
    target=safeURL(session.host+'/'+kind+'/'+encodeURIComponent(session.user)+'/'+encodeURIComponent(session.password)+'/'+id+'.'+ext);
  }
  const range=req.headers.get('range');
  const headers=new Headers({'Accept-Encoding':'identity','Accept':'*/*'});
  if(range&&/^bytes=\d*-\d*$/.test(range))headers.set('Range',range);
  const result=await upstream(target,{
    headers,redirect:true,insecure:session.insecure||env.ALLOW_HTTP_MEDIA==='true',
    timeout:16000,signal:req.signal,fetchUpstream:env.FETCH_UPSTREAM
  }).catch(failure=>{
    if(failure.code==='HTTP_UPSTREAM_DISABLED')throw error('O provedor redirecionou para HTTP. Para habilitar mídia legada, use ALLOW_HTTP_MEDIA no servidor do site.',502);
    throw failure;
  });
  const {response}=result;
  if(!response.ok&&response.status!==416){
    await response.body?.cancel();
    throw error('O servidor de mídia respondeu com HTTP '+response.status+'.',502);
  }
  return {...result,ext};
}
async function manifestText(response) {
  const limit=512000;
  const reader=response.body.getReader();
  let size=0, manifest='', doneReading=false;
  const utf8=new TextDecoder();
  try {
    for(;;){
      const {value,done}=await reader.read();
      if(done){doneReading=true;break;}
      size+=value.length;
      if(size>limit)throw error('Playlist de vídeo excedeu o limite.',502);
      manifest+=utf8.decode(value,{stream:true});
      if(manifest.length>=8&&!manifest.trimStart().startsWith('#EXTM3U'))throw error('O servidor não retornou uma playlist HLS.',502);
    }
  } finally {
    if(!doneReading)await reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
  return (manifest+utf8.decode()).trimStart();
}
async function media(req,url,session,secret,parts,env){
  const {response,url:resolved,ext}=await openMedia(req,session,secret,parts,env);
  const ct=response.headers.get('content-type')||'';
  if(response.status!==416&&(/(?:mpegurl|m3u8)/i.test(ct)||/\.m3u8$/i.test(resolved.pathname)||ext==='m3u8')){
    const manifest=await manifestText(response);
    if(!manifest.startsWith('#EXTM3U'))throw error('Playlist de vídeo inválida.',502);
    const segment=async ref=>'/api/media/part/'+await seal({url:safeURL(ref,resolved).href,expires:Date.now()+7200000},secret,session.nonce);
    const lines=await Promise.all(manifest.split(/\r?\n/).map(async line=>{
      if(!line.trim())return line;
      if(line[0]!=='#')return segment(line.trim());
      const found=[...line.matchAll(/URI="([^"]+)"/g)];
      const paths=await Promise.all(found.map(m=>segment(m[1])));
      let index=0;
      return line.replace(/URI="([^"]+)"/g,()=> 'URI="'+paths[index++]+'"');
    }));
    return new Response(lines.join('\n'),{headers:{'Content-Type':'application/vnd.apple.mpegurl','Cache-Control':'private, no-store'}});
  }
  if(ct&&!/^(video\/|audio\/|application\/(octet-stream|mp4|x-matroska)|binary\/octet-stream)/i.test(ct)){
    await response.body?.cancel();throw error('O servidor retornou um formato de mídia incompatível.',502);
  }
  const headers=mediaHeaders(response);
  if(mediaType[ext]&&(!ct||/octet-stream/i.test(ct)))headers.set('Content-Type',mediaType[ext]);
  return new Response(response.body,{status:response.status,headers});
}

export async function authenticatedSession(req,env){
  const value=req.headers.get('cookie')?.match(/(?:^|;\s*)nexo_session=([^;]*)/)?.[1];
  if(!value)throw error('Entre para acessar o catálogo.',401);
  const secret=await key(env);
  const session=await unseal(value,secret,'session');
  if(!session||session.expires<Date.now()||!session.code)throw error('Sua sessão expirou. Entre novamente.',401);
  return {session,secret};
}
export async function api(req,env,url){
  try{
    const parts=url.pathname.split('/').slice(2);
    if(req.method==='POST'){
      const origin=req.headers.get('origin');
      if(origin&&origin!==url.origin)throw error('Origem da solicitação inválida.',403);
      if(parts[0]==='login')return login(req,env,url).catch(e=>json({error:e.status?e.message:'Não foi possível entrar.'},e.status||500));
      if(parts[0]==='logout')return json({ok:true},200,{'Set-Cookie':cookie('',0,url)});
    }
    const {session,secret}=await authenticatedSession(req,env);
    if(req.method==='POST'&&parts[0]==='switch-server')return await changeServer(req,env,url,session,secret);
    if(req.method==='POST'&&parts[0]==='find-saved-title')return await findSavedTitle(req,session,secret,env);
    if(req.method!=='GET')throw error('Operação inválida.',405);
    if(parts[0]==='session')return json(publicSession(session));
    if(parts[0]==='servers')return json({servers:(await serversFor(session.code,env)).map(({host,...server})=>server)});
    if(parts[0]==='catalog'&&kinds[parts[1]])return await catalog(session,url,parts[1],secret,env);
    if(parts[0]==='detail'&&kinds[parts[1]])return await details(session,parts[1],parts[2],secret,env);
    if(parts[0]==='cinemeta'||parts[0]==='tmdb')return await externalArtwork(session,parts[1],parts[2],secret,env,parts[0]);
    if(parts[0]==='resume-art')return await resumeArtwork(session,parts[1]||'',parts[2],url,secret,env);
    if(parts[0]==='art')return await coverImage(session,secret,parts[1],env);
    if(parts[0]==='media')return await media(req,url,session,secret,parts.slice(1),env);
    throw error('Página inválida.',404);
  }catch(e){return json({error:e.status?e.message:'Não foi possível concluir agora.'},e.status||500)}
}
