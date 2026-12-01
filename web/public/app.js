const fileMode = location.protocol==='file:';
const $ = id => document.getElementById(id);
const main = $('main'), dialog = $('player'), video = $('video');
const labels = {live:'TV ao vivo',movie:'Filmes',series:'Séries'};
const routes = {'ao-vivo':'live',filmes:'movie',series:'series'};
const catalogRoute = {live:'ao-vivo',movie:'filmes',series:'series'};
const icons = {
  trash:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v6m4-6v6"/></svg>',
  back:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14 6-6 6 6 6M8 12h12"/></svg>',
  play:'<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>',
  plus:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  check:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>'
};
const art = i=>'./assets/frame-'+i+'.webp';
const demoSeries = {
  kind:'series',id:'1',title:'Ecos da Neblina',year:'2026',genre:'Mistério',art:'./assets/hero.webp',image:art(0),
  description:'Uma investigadora retorna à cidade onde cresceu depois que um observatório desativado começa a transmitir sinais. Cada mensagem revela um detalhe de um desaparecimento que ela nunca conseguiu explicar.',
  seasons:[
    {number:1,episodes:[
      {title:'O sinal',description:'Uma transmissão interrompe a noite e leva Lia até o antigo observatório.',duration:'44 min'},
      {title:'Frequência perdida',description:'Uma fita esquecida revela que a transmissão já aconteceu antes.',duration:'47 min'},
      {title:'Luzes no vale',description:'Lia segue os sinais até uma trilha fechada há décadas.',duration:'45 min'},
      {title:'O outro lado',description:'O último registro coloca em dúvida tudo o que Lia lembra da cidade.',duration:'49 min'}
    ].map((e,i)=>({...e,number:i+1,id:String(i+1),image:art(i),format:'mp4'}))},
    {number:2,episodes:[
      {id:'5',number:1,title:'Linha de retorno',description:'O observatório volta a transmitir quando a cidade fica sem energia.',duration:'48 min',image:art(3),format:'mp4'},
      {id:'6',number:2,title:'Maré alta',description:'Um sinal ouvido perto do porto leva Lia a um laboratório submerso.',duration:'46 min',image:art(2),format:'mp4'}
    ]}
  ]
};
const sample = [
  demoSeries,
  {kind:'movie',id:'2',title:'O Último Sinal',year:'2025',genre:'Suspense',duration:'1h 34min',image:art(1),art:art(1),format:'mp4',description:'Durante uma tempestade, um operador de rádio recebe uma chamada vinda de uma estação que fechou vinte anos atrás.'},
  {kind:'movie',id:'3',title:'Luzes do Vale',year:'2026',genre:'Drama',duration:'1h 42min',image:art(2),art:art(2),format:'mp4',description:'De volta ao litoral, uma fotógrafa segue um rastro de luzes que só aparecem nas noites mais frias.'},
  {kind:'live',id:'4',title:'Nexo Play · Canal Demo',image:art(3),format:'mp4'}
];

let account=null, demo=false, sequence=0, activeItem=null, activeSeason=0, activePlayer=null, hls=null, dismissToast=0;
const cardIndex = new Map();
const storage = {
  get(key,fallback) { try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback} },
  set(key,value) { try{localStorage.setItem(key,JSON.stringify(value))}catch{} }
};
const legacyScope=type=>'nexo-web:'+account?.profile+':'+type;
const scoped=type=>legacyScope('shared:'+type);
const idOf=item=>item.kind+':'+item.id;
const savedId=(item,serverId=item.serverId||account?.serverId||'demo')=>serverId+':'+idOf(item);
const getProgress=()=>storage.get(scoped('progress'),{});
const getList=()=>storage.get(scoped('list'),{});
const serverNames=()=>storage.get(scoped('servers'),{});
const originName=item=>item.serverName||serverNames()[item.serverId]||'Servidor de origem';
const originKey=item=>{
  const state=history.state;
  return state?.profile===account?.profile&&state?.serverId===account?.serverId&&state?.target===idOf(item)?state.savedKey:null;
};
function savedEntry(records,item){
  const current=savedId(item,account?.serverId||'demo'), origin=originKey(item);
  return records[current]?[current,records[current]]:[origin,origin?records[origin]:null];
}
const progressFor=item=>savedEntry(getProgress(),item)[1];
function canResume(item){
  const saved=progressFor(item);
  return Boolean(saved&&(item.kind==='movie'||resumeEpisode(item,saved)));
}
function migrateSaved(){
  if(storage.get(scoped('migrated'),false))return;
  const prefix=legacyScope(''), serverId=account.serverId||'demo';
  try{
    const keys=Object.keys(localStorage).filter(key=>key.startsWith(prefix));
    const oldMigrated=storage.get(legacyScope('migrated'),false);
    for(const type of ['progress','list']){
      const records=storage.get(scoped(type),{});
      for(const key of keys){
        const [source,section,extra]=key.slice(prefix.length).split(':');
        const legacy=!section&&source===type&&!oldMigrated;
        if(!legacy&&(section!==type||extra||source==='shared'))continue;
        for(const item of Object.values(storage.get(key,{}))){
          if(!item||!['movie','series'].includes(item.kind)||!item.id)continue;
          const origin=legacy?serverId:source;
          const entry={...item,serverId:origin};
          if(origin===serverId)entry.serverName=account.name;
          records[savedId(entry)]??=entry;
        }
      }
      storage.set(scoped(type),records);
    }
    storage.set(scoped('migrated'),true);
  }catch{/* O site pode rodar com armazenamento indisponível. */}
}
function rememberServers(servers){
  const names=serverNames();
  for(const {id,name} of servers)if(id&&name)names[id]=name;
  storage.set(scoped('servers'),names);
}
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function artwork(value){
  if(typeof value!=='string'||!value)return '';
  if(/^\/api\/art\/[\w-]+$/.test(value))return new URL(value,location.origin).href;
  if(/^\.\/assets\/[\w.-]+$/.test(value))return new URL(value,document.baseURI).href;
  try{const url=new URL(value);return url.protocol==='https:'?url.href:''}catch{return ''}
}
function thumb(value,fallback='',cinemeta=false){
  const secondary=artwork(fallback);
  const src=artwork(value)||secondary;
  return src?'<img src="'+esc(src)+'"'+(cinemeta?' data-cinemeta-thumb':'')+(secondary&&secondary!==src?' data-fallback="'+esc(secondary)+'"':'')+' alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">':'';
}
async function request(path,options={}){
  const res=await fetch('/api/'+path,{cache:'no-store',...options});
  const data=await res.json().catch(()=>({error:'O servidor não respondeu corretamente.'}));
  if(!res.ok)throw Object.assign(new Error(data.error||'Não foi possível concluir.'),{status:res.status});
  return data;
}
function toast(message){
  clearTimeout(dismissToast);$('toast').textContent=message;$('toast').hidden=false;
  dismissToast=setTimeout(()=>$('toast').hidden=true,2600);
}
function toggleMenu(open) {
  $('account-menu').hidden=!open;$('account').setAttribute('aria-expanded',String(open));
}
function enter(profile,isDemo=false){
  account=profile;demo=isDemo;
  migrateSaved();
  rememberServers([{id:profile.serverId,name:profile.name}]);
  if(profile.serverId&&!demo)request('servers').then(({servers})=>{
    if(account?.profile!==profile.profile)return;
    rememberServers(servers);
    for(const label of main.querySelectorAll('[data-origin][data-unknown="true"]')){
      const name=servers.find(server=>server.id===label.dataset.origin)?.name;
      if(name)label.textContent=name;
    }
  }).catch(()=>{});
  $('servers-button').hidden=isDemo;
  $('servers-button').title=profile.name?'Trocar servidor · '+profile.name:'Trocar servidor';
  try{sessionStorage.setItem('nexo-demo',isDemo?'1':'0')}catch{}
  $('access').hidden=true;$('header').hidden=false;main.hidden=false;
  $('avatar').textContent=isDemo?'D':'N';$('account').title=profile.name||'Nexo Play';
  if(!location.hash||location.hash==='#'){location.hash='#inicio';return}
  renderRoute();
}
async function leave(){
  if(dialog.open){saveProgress();dialog.close()}
  try{if(!demo)await request('logout',{method:'POST'})}catch{toast('Não foi possível encerrar a sessão no servidor.');return}
  try{sessionStorage.removeItem('nexo-demo')}catch{}
  account=null;demo=false;sequence++;toggleMenu(false);
  $('access').hidden=false;$('header').hidden=true;main.hidden=true;main.replaceChildren();$('signin').reset();history.replaceState(null,'',location.href.split('#')[0]);
}
function selectNav(name){
  const watchlist=$('watchlist-link');
  if(name==='lista')watchlist.setAttribute('aria-current','page');
  else watchlist.removeAttribute('aria-current');
  for(const a of $('nav').querySelectorAll('a')){
    if(a.hash==='#'+name)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
  }
}
function failView(message,retry=true){
  main.innerHTML='<div class="message-page"><p class="error" role="alert">'+esc(message)+'</p>'+(retry?'<button class="button secondary" data-retry>Tentar novamente</button>':'')+'</div>';
}
async function loadCatalog(kind,filters={}){
  if(demo){
    return {items:sample.filter(i=>i.kind===kind&&(!filters.q||i.title.toLowerCase().includes(filters.q.toLowerCase()))),categories:[],next:null};
  }
  return request('catalog/'+kind+'?'+new URLSearchParams(filters));
}
async function getTitle(kind,id){
  const card=cardIndex.get(kind+':'+id);
  if(demo)return sample.find(i=>i.kind===kind&&i.id===id);
  const record=await request('detail/'+kind+'/'+id);
  const identity={
    imdb:record.identity?.imdb||card?.identity?.imdb||'',
    tmdb:record.identity?.tmdb||card?.identity?.tmdb||'',
    names:[...new Set([...(record.identity?.names||[]),...(card?.identity?.names||[])])].slice(0,4)
  };
  return {...card,...record,identity,title:record.title||card?.title||'Sem título',image:record.image||card?.image||'',fallbackImage:card?.image||''};
}
function resumeThumb(item){
  const [src,...fallbacks]=[...new Set([...(item.resumeImages||[]),item.image,item.art].map(artwork).filter(Boolean))];
  return src?'<img src="'+esc(src)+'" data-resume-image="'+esc(JSON.stringify(fallbacks))+'" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">':'';
}
function tile(item,{poster=false,resume=false,saved=false}={}){
  const key=saved||resume?'saved:'+savedId(item):idOf(item);
  cardIndex.set(key,item);
  const label=(saved||resume)&&item.serverId&&item.serverId!=='demo'?
    '<span class="card-origin" data-origin="'+esc(item.serverId)+'" data-unknown="'+String(!item.serverName&&!serverNames()[item.serverId])+'">'+esc(originName(item))+'</span>':'';
  const pct=resume&&item.duration?Math.min(100,100*item.time/item.duration):0;
  const button='<button class="tile'+(poster?' poster':'')+'" data-card="'+esc(key)+'"><div class="thumb">'+(resume?resumeThumb(item):thumb(item.image||item.art))+label+(item.kind==='live'?'<span class="play-mark">'+icons.play+'</span>':'')+(pct?'<span class="progress"><span style="width:'+pct+'%"></span></span>':'')+'</div><span class="item-text"><strong>'+esc(item.title)+'</strong><small>'+esc(resume&&item.episodeTitle?item.episodeTitle:item.year||labels[item.kind])+'</small></span></button>';
  if(!resume)return button;
  return '<article class="resume-card" data-resume-card="'+esc(savedId(item))+'">'+button
    +'<button type="button" class="resume-remove" data-remove-progress="'+esc(savedId(item))+'" aria-label="Apagar progresso de '+esc(item.title)+'" title="Apagar progresso">'+icons.trash+'</button></article>';
}
function shelf(title,items,{resume=false}={}){
  const className=resume?'home-strip':'home-strip poster-strip';
  const cards=items.map(item=>tile(item,{poster:!resume,resume})).join('');
  return '<section class="home-section"><h2>'+esc(title)+'</h2><div class="'+className+'" tabindex="0" aria-label="'+esc(title)+'">'+cards+'</div></section>';
}
function hero(item){
  const seasons=item.seasons||[];
  const meta=[item.year,seasons.length?seasons.length+(seasons.length===1?' temporada':' temporadas'):(item.kind==='movie'?item.duration:''),item.genre].filter(Boolean);
  const hasResume=canResume(item);
  const canPlay=item.kind!=='series'||seasons.some(s=>s.episodes.length);
  return '<section class="hero"><button type="button" class="button secondary detail-back" data-back>'+icons.back+'Voltar</button><div class="hero-content"><p class="eyebrow">'+(item.kind==='series'?'Série':item.kind==='movie'?'Filme':'TV ao vivo')+'</p><h1>'+esc(item.title)+'</h1>'+(meta.length?'<div class="meta">'+meta.map(x=>'<span>'+esc(x)+'</span>').join('')+'</div>':'')+(item.description?'<p class="synopsis">'+esc(item.description)+'</p>':'')+'<div class="actions">'+(canPlay?'<button class="button primary" data-play>'+icons.play+(hasResume?'Continuar assistindo':'Assistir')+'</button>':'')+'<button class="button secondary" data-list></button></div></div></section>';
}
function tintFromArt(item, container){
  const hero=container.querySelector('.hero');
  const preferred=item.cinemetaArtFailed?[]:[item.cinemeta?.art,item.cinemeta?.artDirect].map(artwork).filter(Boolean);
  const other=[item.tmdb?.art,item.tmdb?.artDirect,item.art,item.image,item.fallbackImage].map(artwork).filter(Boolean);
  const targets=[...new Set([...preferred,...other])];
  if(!targets.length)return;
  const revision=targets.join(' ');
  hero.dataset.artRevision=revision;
  const canvas=document.createElement('canvas');canvas.width=32;canvas.height=18;
  const probe=new Image();
  probe.referrerPolicy='no-referrer';
  probe.onerror=()=>{
    if(!hero.isConnected||hero.dataset.artRevision!==revision)return;
    if(preferred.includes(probe.src)&&!preferred.includes(targets[0])){
      item.cinemetaArtFailed=true;
      void loadTmdbArtwork(item,sequence);
    }
    if(targets.length)probe.src=targets.shift();
  };
  probe.onload=()=>{
    if(!hero.isConnected||hero.dataset.artRevision!==revision)return;
    hero.style.setProperty('--hero-art','url("'+probe.src.replaceAll('"','%22')+'")');
    try{
      const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(probe,0,0,32,18);
      const {data}=ctx.getImageData(0,0,32,18);const sum=[0,0,0];let count=0;
      for(let y=6;y<18;y++)for(let x=2;x<30;x++){
        const i=(y*32+x)*4;const [r,g,b]=data.subarray(i,i+3);
        if(Math.max(r,g,b)>170||Math.max(r,g,b)<12)continue;
        sum[0]+=r;sum[1]+=g;sum[2]+=b;count++;
      }
      if(count){
        const value=sum.map(x=>Math.round(7+0.59*x/count)).join(' ');
        for(const el of container.querySelectorAll('.hero,.detail-body'))el.style.setProperty('--tint',value);
      }
    }catch{/* Browser keeps the theme tint when the image host forbids pixel access. */}
  };
  probe.src=targets.shift();
}
function showDetail(item){
  activeItem=item;
  const resume=progressFor(item);
  activeSeason=Math.max(0,(item.seasons||[]).findIndex(s=>s.number===resume?.season));
  main.innerHTML=hero(item)+'<div class="detail-body"><div class="curve" aria-hidden="true"></div><div id="episode-section"></div></div>';
  tintFromArt(item,main);
  paintList();paintEpisodes();
}
async function enrichArtwork(item,token){
  const assets=await request('cinemeta/'+item.kind+'/'+item.id).catch(()=>null);
  if(token!==sequence||activeItem!==item)return;
  item.cinemeta=assets;
  if(assets?.art)tintFromArt(item,main);
  if(assets?.logo)showTitleLogo(assets.logo,assets.logoDirect,item,()=>{
    item.cinemetaLogoFailed=true;
    if(item.tmdb?.logo)showTitleLogo(item.tmdb.logo,item.tmdb.logoDirect,item);
    else void loadTmdbArtwork(item,token);
  });
  refreshEpisodeThumbnails(item);
  const missingEpisode=item.seasons?.some(season=>season.episodes.some(episode=>!assets?.episodes?.[episode.id]));
  if(!assets?.art||!assets?.logo||missingEpisode)void loadTmdbArtwork(item,token);
}
async function loadTmdbArtwork(item,token){
  if(item.tmdbTask)return;
  item.tmdbTask=request('tmdb/'+item.kind+'/'+item.id).catch(()=>null);
  const assets=await item.tmdbTask;
  if(!assets||token!==sequence||activeItem!==item)return;
  item.tmdb=assets;
  if(assets.art&&(!item.cinemeta?.art||item.cinemetaArtFailed))tintFromArt(item,main);
  if(assets.logo&&(!item.cinemeta?.logo||item.cinemetaLogoFailed))showTitleLogo(assets.logo,assets.logoDirect,item);
  refreshEpisodeThumbnails(item);
}
function refreshEpisodeThumbnails(item){
  const episodes=item.seasons?.[activeSeason]?.episodes;
  if(!episodes)return;
  for(const card of main.querySelectorAll('[data-episode]')){
    const episode=episodes[Number(card.dataset.episode)];
    const image=artwork(episodeArt(episode,item));
    if(!image)continue;
    const thumbnail=card.querySelector('.thumb');
    const current=thumbnail.querySelector('img');
    if(current?.src===image)continue;
    current?.remove();
    thumbnail.insertAdjacentHTML('afterbegin',episodeThumb(episode));
  }
}
function showTitleLogo(value,fallback,item,onFailure){
  const source=artwork(value);
  if(!source)return;
  const title=main.querySelector('.hero h1');
  const logo=new Image();
  logo.className='detail-logo';
  logo.alt='';
  logo.decoding='async';
  logo.referrerPolicy='no-referrer';
  let alternate=artwork(fallback);
  logo.onerror=()=>{
    if(activeItem!==item||!title?.isConnected)return;
    if(alternate&&alternate!==logo.src){
      logo.src=alternate;
      alternate='';
    }else onFailure?.();
  };
  logo.onload=()=>{
    if(activeItem!==item||!title?.isConnected)return;
    if(logo.naturalWidth<32||logo.naturalHeight<12){logo.onerror();return;}
    title.before(logo);
    title.classList.add('logo-title');
  };
  logo.src=source;
}
function cinemetaEpisode(episode,item){
  return episode&&!episode.cinemetaFailed?item.cinemeta?.episodes?.[episode.id]:'';
}
function episodeArt(episode,item){
  return episode&&(cinemetaEpisode(episode,item)||item.tmdb?.episodes?.[episode.id]);
}
function episodeThumb(episode){
  return thumb(episodeArt(episode,activeItem),episode.image||activeItem.image,Boolean(cinemetaEpisode(episode,activeItem)));
}
function paintList(){
  const button=main.querySelector('[data-list]');
  if(!button||!activeItem)return;
  const saved=Boolean(savedEntry(getList(),activeItem)[1]);
  button.setAttribute('aria-pressed',String(saved));
  button.innerHTML=(saved?icons.check:icons.plus)+(saved?'Na minha lista':'Minha lista');
}
function paintEpisodes(){
  const container=$('episode-section');
  if(!container||activeItem.kind!=='series')return;
  const seasons=activeItem.seasons||[];
  if(!seasons.length){container.innerHTML='<p class="empty">Nenhum episódio disponível.</p>';return}
  const season=seasons[activeSeason];
  container.innerHTML='<section class="section"><div class="section-bar"><h2>Episódios</h2><label><select aria-label="Temporada" id="season">'+seasons.map((s,i)=>'<option value="'+i+'"'+(i===activeSeason?' selected':'')+'>Temporada '+s.number+'</option>').join('')+'</select></label></div><div class="episodes" id="episode-cards"></div></section>';
  injectEpisodes(season);
  $('season').onchange=e=>{activeSeason=Number(e.target.value);injectEpisodes(seasons[activeSeason])};
}
function injectEpisodes(season){
  const saved=progressFor(activeItem);
  const savedEpisode=resumeEpisode(activeItem,saved)?.episode;
  $('episode-cards').innerHTML=season.episodes.map((ep,i)=>{
    const pct=savedEpisode===ep&&saved.duration?100*saved.time/saved.duration:0;
    return '<button class="episode" data-episode="'+i+'"><div class="thumb">'+episodeThumb(ep)+'<span class="play-mark">'+icons.play+'</span>'+(pct?'<span class="progress"><span style="width:'+Math.min(pct,100)+'%"></span></span>':'')+'</div><span class="item-text"><strong>'+esc((ep.number||i+1)+'. '+ep.title)+'</strong><small>'+esc(ep.duration||ep.description||'')+'</small></span></button>';
  }).join('');
}
function renderContinueShelf(){
  const target=$('continue-shelf');
  if(!target)return;
  const continues=Object.values(getProgress())
    .filter(item=>item&&['movie','series'].includes(item.kind))
    .sort((a,b)=>b.updated-a.updated).slice(0,10);
  target.innerHTML=continues.length?shelf('Continue assistindo',continues,{resume:true}):'';
  const missing=[...target.querySelectorAll('[data-resume-card]')].filter(card=>{
    const item=cardIndex.get('saved:'+card.dataset.resumeCard);
    return item?.kind==='series'&&(!item.resumeImages?.length||item.resumeNeedsArtwork);
  });
  async function fill(){
    while(missing.length){
      const card=missing.shift();
      if(!card.isConnected)return;
      await hydrateResumeImage(card);
    }
  }
  if(missing.length)void Promise.all([fill(),fill()]);
}
async function hydrateResumeImage(card){
  if(!card?.isConnected||card.dataset.artRequested)return;
  const key=card.dataset.resumeCard, original=getProgress()[key];
  if(!original||original.kind!=='series')return;
  card.dataset.artRequested='true';
  const profile=account?.profile;
  let images;
  try{
    if(demo){
      const item=sample.find(title=>title.id===original.id&&title.kind==='series');
      images=item?playbackImages(item,resumeEpisode(item,original)?.episode).images:[];
    }else{
      const query=new URLSearchParams({season:original.season??0,episode:original.episode||'',number:original.episodeNumber||0});
      ({images}=await request('resume-art/'+encodeURIComponent(original.serverId)+'/'+encodeURIComponent(original.id)+'?'+query));
    }
    if(!images?.length||account?.profile!==profile)return;
    const records=getProgress(), current=records[key];
    if(!current||current.episode!==original.episode||current.season!==original.season)return;
    const resumeImages=[...new Set([...images,...(current.resumeImages||[])])].slice(0,10);
    const updated={...current,resumeImages,resumeNeedsArtwork:false};
    records[key]=updated;
    storage.set(scoped('progress'),records);
    if(!card.isConnected)return;
    cardIndex.set('saved:'+key,updated);
    const thumb=card.querySelector('.thumb');
    thumb.querySelector('img')?.remove();
    thumb.insertAdjacentHTML('afterbegin',resumeThumb(updated));
  }catch{/* A capa disponível permanece visível. */}
}
function home(token){
  main.innerHTML='<div class="home-page"><h1 id="home-heading" tabindex="-1">Início</h1>'
    +'<div id="continue-shelf"></div><div id="latest-movie"></div><div id="latest-series"></div></div>';
  renderContinueShelf();

  for(const kind of ['movie','series']){
    const section=$('latest-'+kind);
    const title=labels[kind]+' · Últimos adicionados';
    const status=message=>'<section class="home-section"><h2>'+esc(title)+'</h2>'+message+'</section>';
    const load=async()=>{
      section.innerHTML=status('<p class="empty" role="status">Carregando…</p>');
      try{
        const {items}=await loadCatalog(kind,{sort:'recent'});
        if(token!==sequence)return;
        section.innerHTML=items.length?shelf(title,items.slice(0,10)):status('<p class="empty">Nenhum título disponível.</p>');
      }catch(error){
        if(token!==sequence)return;
        section.innerHTML=status('<p class="error" role="alert">'+esc(error.message)+'</p><button class="button secondary">Tentar novamente</button>');
        section.querySelector('button').onclick=load;
      }
    };
    load();
  }
}
function catalog(kind,token){
  main.innerHTML='<section class="catalog"><h1>'+labels[kind]+'</h1><form class="catalog-filters" id="filters"><input class="search" type="search" name="q" placeholder="Buscar em '+labels[kind].toLowerCase()+'" aria-label="Buscar no catálogo"><select aria-label="Categoria" name="category"><option value="">Todas as categorias</option></select><button class="button secondary">Buscar</button></form><div class="tiles" id="tiles"></div><p class="empty" id="catalog-status" role="status"></p><div class="all-items"><button class="button secondary" id="load-more" hidden>Carregar mais</button></div></section>';
  const form=$('filters'), tiles=$('tiles'), category=form.elements.category, status=$('catalog-status'), more=$('load-more');
  const savedFilters=history.state?.catalogFilters;
  let next=null, revision=0, initialCategory='';
  if(savedFilters?.kind===kind){
    form.elements.q.value=savedFilters.query;
    initialCategory=savedFilters.category;
  }
  async function fetchPage(add=false){
    const selected=++revision;
    if(!add)tiles.replaceChildren();
    status.textContent='Carregando…';more.disabled=true;
    const query=form.elements.q.value, requestedCategory=initialCategory||category.value;
    initialCategory='';
    history.replaceState({...history.state,catalogFilters:{kind,query,category:requestedCategory}},'');
    try{
      const result=await loadCatalog(kind,{q:query,category:requestedCategory,offset:add?next:0});
      if(token!==sequence||selected!==revision)return;
      if(category.options.length===1)for(const group of result.categories)category.add(new Option(group.name,group.id));
      category.value=requestedCategory;
      const cards=result.items.map(item=>tile(item,{poster:kind!=='live'})).join('');
      tiles.insertAdjacentHTML('beforeend',cards);
      status.textContent=tiles.children.length?'':'Nenhum resultado nesta categoria.';
      next=result.next;more.hidden=next===null;
    }catch(e){if(token===sequence&&selected===revision){status.textContent=e.message;more.hidden=true}}
    finally{if(selected===revision)more.disabled=false}
  }
  form.onsubmit=e=>{e.preventDefault();fetchPage()};category.onchange=()=>fetchPage();more.onclick=()=>{if(next!==null)fetchPage(true)};
  fetchPage();
}
async function renderRoute(){
  if(!account)return;
  const token=++sequence;
  const [route,kind,id]=location.hash.slice(1).split('/');
  if(dialog.open)dialog.close();
  activeItem=null;toggleMenu(false);window.scrollTo(0,0);
  selectNav(route==='titulo'?catalogRoute[kind]:route||'inicio');
  if(routes[route]){catalog(routes[route],token);return}
  main.innerHTML=$('loading').innerHTML;
  try {
    if(route==='titulo'&&['movie','series'].includes(kind)&&/^\d+$/.test(id)){
      const state=history.state;
      if(state?.savedKey&&(state.profile!==account.profile||state.serverId!==account.serverId)){
        const item=state.profile===account.profile&&(getProgress()[state.savedKey]||getList()[state.savedKey]);
        history.replaceState(null,'','#'+catalogRoute[kind]);
        renderRoute();
        if(item)promptSavedServer(item,state.savedKey);
        return;
      }
      const item=await getTitle(kind,id);
      if(token!==sequence)return;
      if(!item)throw Error('Título indisponível.');
      showDetail(item);
      if(!demo)void enrichArtwork(item,token);
    }else if(route==='lista'){
      const items=Object.values(getList());
      main.innerHTML='<section class="catalog"><h1>Minha lista</h1><div class="section">'+(items.length?'<div class="tiles">'+items.map(i=>tile(i,{poster:true,saved:true})).join('')+'</div>':'<p class="empty">Adicione filmes e séries para encontrá-los aqui.</p>')+'</div></section>';
    }else home(token);
  } catch(e){if(token===sequence)failView(e.message)}
}
function storedTitle(item,serverId=account?.serverId||'demo',serverName=account?.name){
  const {id,title,kind,image,year,identity}=item;
  return {id,title,kind,image,year,identity,serverId,serverName};
}
function playbackImages(item,episode){
  const thumbnails=episode?[cinemetaEpisode(episode,item),item.tmdb?.episodes?.[episode.id],episode.image]:[];
  const images=[...new Set([...thumbnails,item.cinemeta?.art,item.tmdb?.art,item.art,item.image,item.fallbackImage].filter(Boolean))];
  return {images,needsArtwork:item.kind==='series'&&!thumbnails.some(Boolean)};
}
function storePlayback(playback,time,duration,next){
  const {item,serverId,serverName,resumeKey}=playback;
  const records=getProgress(), key=savedId(item,serverId);
  if(resumeKey&&resumeKey!==key)delete records[resumeKey];
  if(next){
    const previous=records[key];
    const sameEpisode=previous?.episode===next.episode?.id&&previous?.season===next.season;
    const {images,needsArtwork}=playbackImages(item,next.episode);
    const resumeImages=[...new Set([...images,...(sameEpisode?previous?.resumeImages||[]:[])])].slice(0,10);
    records[key]={
      ...storedTitle(item,serverId,serverName),season:next.season,episode:next.episode?.id,
      episodeNumber:next.episode?.number,episodeTitle:next.episode?.title,time,duration,resumeImages,
      resumeNeedsArtwork:needsArtwork&&(!sameEpisode||previous?.resumeNeedsArtwork!==false),updated:Date.now()
    };
  }else delete records[key];
  Object.entries(records).filter(([,record])=>record.serverId===serverId)
    .sort((a,b)=>(b[1].updated||0)-(a[1].updated||0)).slice(160).forEach(([id])=>delete records[id]);
  storage.set(scoped('progress'),records);
}
function saveProgress(force=false){
  const p=activePlayer;
  if(!p||p.item.kind==='live'||p.ended||p.resumePending||!Number.isFinite(video.duration))return;
  const time=video.currentTime;
  if(time<1||(!force&&Math.abs(time-p.last)<4))return;
  storePlayback(p,time,video.duration,p);
  p.last=time;
}
function continueAtEnd(){
  const p=activePlayer;
  if(!p||p.item.kind==='live')return;
  p.ended=true;
  const episodes=(p.item.seasons||[]).flatMap(s=>s.episodes.map(e=>({episode:e,season:s.number})));
  const index=episodes.findIndex(e=>e.episode.id===p.episode?.id&&e.season===p.season);
  storePlayback(p,0,0,index>=0?episodes[index+1]:null);
}
function resumeEpisode(item,saved){
  if(!saved)return null;
  const season=item.seasons?.find(season=>season.number===saved.season);
  if(!season)return null;
  const local=saved.serverId===(account?.serverId||'demo');
  const normalized=value=>String(value||'').normalize('NFD').replace(/\p{M}/gu,'').trim().toLocaleLowerCase('pt-BR');
  const title=normalized(saved.episodeTitle);
  const number=saved.episodeNumber||Number(title.match(/[st]\d+\s*e(\d+)\b/i)?.[1]);
  const episode=(local&&season.episodes.find(ep=>ep.id===saved.episode))
    ||(number&&season.episodes.find(ep=>ep.number===number))
    ||(title&&season.episodes.find(ep=>normalized(ep.title)===title));
  return episode?{episode,season:season.number}:null;
}
function openPlayer(item,episode=null,season=null){
  const [resumeKey,stored]=savedEntry(getProgress(),item);
  const savedEpisode=resumeEpisode(item,stored);
  if(item.kind==='series'&&!episode){
    const initial=item.seasons?.find(s=>s.episodes.length);
    episode=savedEpisode?.episode||initial?.episodes[0];
    season=savedEpisode?.season??initial?.number;
    if(!episode){toast('Nenhum episódio disponível.');return}
  }
  const resume=Number(stored&&(item.kind==='movie'||(savedEpisode?.episode===episode&&savedEpisode?.season===season))?stored.time:0)||0;
  const source=episode||item, kind=item.kind, ext=kind==='live'?'m3u8':source.format||'mp4';
  $('player-title').textContent=item.title;
  $('player-subtitle').textContent=(episode?'T'+season+' · E'+episode.number+' · '+episode.title:labels[kind])+(demo?' · Prévia da demonstração':'');
  const warning=$('player-error'), status=$('player-status');
  warning.hidden=true;
  const showStatus=message=>{status.textContent=message;status.hidden=!message};
  showStatus('Carregando vídeo…');
  const origin=stored&&(item.kind==='movie'||savedEpisode)?resumeKey:null;
  const playback={item,episode,season,resumeKey:origin,serverId:account?.serverId||'demo',serverName:account?.name,last:resume,ended:false,resumePending:resume>0,abort:new AbortController(),job:null};
  activePlayer=playback;
  video.poster=artwork(episodeArt(episode,item)||episode?.image||(!item.cinemetaArtFailed&&item.cinemeta?.art)||item.tmdb?.art||item.art||item.image);
  if(!dialog.open)dialog.showModal();

  const current=()=>activePlayer===playback&&!playback.abort.signal.aborted;
  const showError=message=>{
    if(!current())return;
    showStatus('');
    warning.textContent=message;
    warning.hidden=false;
  };
  const playWhenReady=()=>{
    if(!current()||video.readyState<1)return;
    if(playback.resumePending){
      const end=video.seekable.length?video.seekable.end(video.seekable.length-1):0;
      if(resume>=end&&playback.job){
        showStatus('Preparando o ponto em que você parou…');
        return;
      }
      if(resume<video.duration-1||end>resume) video.currentTime=resume;
      playback.resumePending=false;
    }
    if(video.readyState>=3)showStatus('');
    if(!playback.started){
      playback.started=true;
      video.play().catch(()=>{});
    }
  };
  function attach(src,isPlaylist,onFailure){
    if(!current())return;
    video.onerror=null;
    if(hls){hls.destroy();hls=null;}
    video.removeAttribute('src');
    video.load();
    video.onloadedmetadata=video.oncanplay=video.ondurationchange=playWhenReady;
    video.onwaiting=()=>{if(current()&&playback.started)showStatus('Carregando vídeo…')};
    video.onplaying=()=>{if(current())showStatus('')};
    video.onerror=onFailure;
    if(isPlaylist&&!video.canPlayType('application/vnd.apple.mpegurl')){
      if(!window.Hls?.isSupported()){
        showError('Este navegador não oferece suporte a vídeo HLS.');
        return;
      }
      hls=new window.Hls({startPosition:playback.job&&kind!=='live'?0:-1,liveDurationInfinity:false});
      hls.on(window.Hls.Events.ERROR,(_,info)=>{if(info.fatal)onFailure(info)});
      hls.loadSource(src);hls.attachMedia(video);
    }else video.src=src;
  }
  async function compatible(){
    if(!current()||playback.retried)return;
    playback.retried=true;
    playback.started=false;
    showStatus('Preparando vídeo compatível…');
    video.onerror=null;
    if(hls){hls.destroy();hls=null;}
    video.removeAttribute('src');video.load();
    try{
      const result=await request('compatible/start/'+kind+'/'+source.id+'/'+(kind==='live'?'ts':ext),{method:'POST',signal:playback.abort.signal});
      if(!current()){void finishConversion(result.id);return;}
      playback.job=result.id;
      attach(result.src,true,async ()=>{
        if(!current()||playback.reporting)return;
        playback.reporting=true;
        try{
          const result=await fetch('/api/compatible/'+playback.job+'/index.m3u8',{signal:playback.abort.signal});
          const data=result.ok?null:await result.json().catch(()=>null);
          if(result.ok)await result.body?.cancel();
          showError(data?.error||'O navegador não conseguiu reproduzir o vídeo compatível.');
        }catch{showError('A reprodução foi interrompida.');}
      });
    }catch(failure){showError(failure.message);}
  }
  const direct='/api/media/'+kind+'/'+source.id+'/'+ext;
  if(demo)attach('./assets/demo.mp4',false,()=>showError('Não foi possível reproduzir a demonstração.'));
  else if(['mkv','avi','ts'].includes(ext))void compatible();
  else if(kind==='live'||ext!=='m3u8')attach(direct,ext==='m3u8',compatible);
  else attach(direct,true,()=>showError('Não foi possível reproduzir a playlist deste título.'));
}
async function finishConversion(job){
  if(job)await request('compatible/'+job,{method:'DELETE',keepalive:true}).catch(()=>{});
}

video.addEventListener('timeupdate',()=>saveProgress());
video.addEventListener('pause',()=>saveProgress(true));
video.addEventListener('ended',continueAtEnd);
dialog.addEventListener('close',()=>{
  saveProgress(true);
  activePlayer?.abort.abort();
  void finishConversion(activePlayer?.job);
  activePlayer=null;
  video.onloadedmetadata=video.oncanplay=video.ondurationchange=video.onwaiting=video.onplaying=video.onerror=null;
  if(hls){hls.destroy();hls=null}
  video.pause();video.removeAttribute('src');video.load();
  if(activeItem&&main.querySelector('[data-play]')){
    main.querySelector('[data-play]').innerHTML=icons.play+(canResume(activeItem)?'Continuar assistindo':'Assistir');
    if(activeItem.seasons?.length)injectEpisodes(activeItem.seasons[activeSeason]);
  }
});
$('close-player').onclick=()=>dialog.close();
window.addEventListener('pagehide',()=>{saveProgress(true);void finishConversion(activePlayer?.job)});
main.addEventListener('error',event=>{
  const img=event.target;
  if(img.tagName!=='IMG')return;
  if(img.hasAttribute('data-resume-image')){
    const staged=JSON.parse(img.dataset.resumeImage);
    const next=staged.shift();
    if(next){img.dataset.resumeImage=JSON.stringify(staged);img.src=next;}
    else{
      const card=img.closest('[data-resume-card]');
      img.remove();
      void hydrateResumeImage(card);
    }
    return;
  }
  if(img.hasAttribute('data-cinemeta-thumb')&&activeItem){
    const card=img.closest('[data-episode]');
    const episode=activeItem.seasons?.[activeSeason]?.episodes[Number(card?.dataset.episode)];
    if(episode){
      episode.cinemetaFailed=true;
      const alternate=artwork(activeItem.tmdb?.episodes?.[episode.id]);
      img.removeAttribute('data-cinemeta-thumb');
      if(alternate&&alternate!==img.src){img.src=alternate;return;}
      void loadTmdbArtwork(activeItem,sequence);
    }
  }
  if(!img.dataset.fallback){img.remove();return}
  img.src=img.dataset.fallback;
  delete img.dataset.fallback;
},true);
const removalDialog=$('remove-progress-dialog');
let pendingRemoval=null;
function confirmProgressRemoval(key,button){
  const record=getProgress()[key];
  if(!record)return;
  const buttons=[...$('continue-shelf').querySelectorAll('[data-remove-progress]')];
  pendingRemoval={key,profile:account?.profile,index:buttons.indexOf(button)};
  $('remove-progress-message').textContent='Apagar o progresso de “'+record.title+'”? A próxima reprodução começará do início.';
  removalDialog.showModal();
}
$('cancel-remove-progress').onclick=()=>removalDialog.close();
$('confirm-remove-progress').onclick=()=>{
  if(!pendingRemoval||pendingRemoval.profile!==account?.profile)return;
  const {key,index}=pendingRemoval;
  const records=getProgress();
  delete records[key];
  storage.set(scoped('progress'),records);
  cardIndex.delete('saved:'+key);
  removalDialog.close();
  renderContinueShelf();
  const buttons=$('continue-shelf')?.querySelectorAll('[data-remove-progress]');
  (buttons?.[index]||buttons?.[index-1]||$('home-heading'))?.focus();
  toast('Progresso apagado.');
};
removalDialog.addEventListener('close',()=>{pendingRemoval=null;});
main.onclick=e=>{
  const button=e.target.closest('button');
  if(!button)return;
  if('removeProgress'in button.dataset){confirmProgressRemoval(button.dataset.removeProgress,button);return;}
  if('retry'in button.dataset){renderRoute();return}
  if('back'in button.dataset){
    if(history.state?.nexoDetail)history.back();
    else{
      history.replaceState(null,'','#'+catalogRoute[activeItem.kind]);
      renderRoute();
    }
    return;
  }
  if('play'in button.dataset){openPlayer(activeItem);return}
  if('list'in button.dataset){
    const saved=getList(), [id,record]=savedEntry(saved,activeItem);
    if(record){delete saved[id];toast('Removido da Minha lista.')}
    else{const entry=storedTitle(activeItem);saved[savedId(entry)]=entry;toast('Adicionado à Minha lista.');}
    storage.set(scoped('list'),saved);paintList();return;
  }
  if('episode'in button.dataset){
    const season=activeItem.seasons[activeSeason];
    openPlayer(activeItem,season.episodes[Number(button.dataset.episode)],season.number);return;
  }
  if(button.dataset.card){
    const item=cardIndex.get(button.dataset.card);
    if(!item)return;
    if(item.kind==='live'){openPlayer(item);return;}
    if(button.dataset.card.startsWith('saved:')){
      const key=savedId(item);
      if(item.serverId!=='demo'&&item.serverId!==account?.serverId){promptSavedServer(item,key);return;}
      openDetail(item,key);
    }else openDetail(item);
  }
};
window.addEventListener('hashchange',renderRoute);
$('account').onclick=()=>toggleMenu($('account-menu').hidden);
document.addEventListener('click',e=>{if(!$('account-menu').hidden&&!e.target.closest('.profile'))toggleMenu(false)});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('account-menu').hidden){toggleMenu(false);$('account').focus()}});
$('logout').onclick=leave;
function openDetail(item,key=null,profile=account){
  if(profile.serverId!==account.serverId)cardIndex.clear();
  const target=idOf(item);
  cardIndex.set(target,item);
  history.pushState({nexoDetail:true,savedKey:key,profile:profile.profile,serverId:profile.serverId,target},'','#titulo/'+item.kind+'/'+item.id);
  if(profile!==account)enter(profile);
  else renderRoute();
}
function connectServer(id){
  return request('switch-server',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id})});
}
const savedDialog=$('saved-server-dialog');
let savedSelection=null;
function promptSavedServer(item,key){
  const source=originName(item);
  savedSelection={item,key,results:[],busy:false};
  $('saved-title').textContent=item.title;
  $('saved-context').textContent='Salvo em '+source+'. Você está conectado a '+account.name+'.';
  $('saved-search').textContent='Procurar em '+account.name;
  $('saved-origin').textContent='Mudar para '+source;
  $('saved-result').replaceChildren();
  $('saved-status').hidden=true;
  savedDialog.showModal();
}
async function selectSavedServer(action){
  const selection=savedSelection;
  if(!selection||selection.busy)return;
  const {item,key}=selection;
  const status=$('saved-status'), result=$('saved-result');
  selection.busy=true;
  const buttons=savedDialog.querySelectorAll('button');
  for(const button of buttons)button.disabled=true;
  result.replaceChildren();
  status.hidden=false;
  status.textContent=action==='origin'?'Conectando a '+originName(item)+'…':'Procurando em '+account.name+'…';
  try{
    if(action==='origin'){
      const profile=await connectServer(item.serverId);
      savedDialog.close();
      openDetail(item,key,profile);
      toast('Conectado a '+profile.name);
      return;
    }
    const {kind,title,year,identity}=item;
    const {items}=await request('find-saved-title',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({kind,title:String(title).slice(0,250),year,identity})
    });
    if(!items.length){status.textContent='Esse título não foi encontrado em '+account.name+'.';return;}
    if(items.length===1){savedDialog.close();openDetail(items[0],key);return;}
    selection.results=items;
    status.textContent='Escolha a versão que deseja abrir.';
    result.innerHTML=items.map((item,index)=>'<button type="button" class="button secondary saved-match" data-match="'+index+'">'
      +'<span>'+esc(item.title)+'</span><small>'+esc([item.year,item.format?.toUpperCase()].filter(Boolean).join(' · '))+'</small></button>').join('');
    result.querySelector('button')?.focus();
  }catch(error){status.textContent=error.message;}
  finally{
    selection.busy=false;
    for(const button of buttons)button.disabled=false;
  }
}
$('saved-search').onclick=()=>void selectSavedServer('current');
$('saved-origin').onclick=()=>void selectSavedServer('origin');
$('close-saved-server').onclick=()=>{if(!savedSelection?.busy)savedDialog.close();};
savedDialog.addEventListener('cancel',event=>{if(savedSelection?.busy)event.preventDefault();});
$('saved-result').onclick=event=>{
  const match=event.target.closest('[data-match]');
  const item=savedSelection?.results[Number(match?.dataset.match)];
  if(!item)return;
  savedDialog.close();
  openDetail(item,savedSelection.key);
};
const serverDialog=$('servers-dialog');
let changingServer=false;
$('servers-button').onclick=async ()=>{
  const list=$('servers-list'), status=$('servers-status'), failure=$('servers-error');
  list.replaceChildren();failure.hidden=true;
  status.hidden=false;status.textContent='Carregando servidores…';
  serverDialog.showModal();
  try {
    const {servers}=await request('servers');
    const groups=new Map();
    for(const server of servers){
      if(!groups.has(server.group))groups.set(server.group,[]);
      groups.get(server.group).push(server);
    }
    list.innerHTML=[...groups.values()].map(group=>
      '<section class="server-source"><h3>'+esc(group[0].source)+'</h3><div class="server-grid">'+
      group.map(server=>'<button type="button" class="button secondary server-choice" data-server="'+esc(server.id)+'"'+(server.id===account.serverId?' aria-current="true"':'')+'><span>'+esc(server.name)+'</span>'+(server.id===account.serverId?'<small>Conectado</small>':'')+'</button>').join('')+'</div></section>'
    ).join('');
    if(serverDialog.open)(list.querySelector('[aria-current]')||list.querySelector('button'))?.focus();
  }catch(error){failure.textContent=error.message;failure.hidden=false;}
  finally{status.hidden=true;}
};
$('close-servers').onclick=()=>{if(!changingServer)serverDialog.close()};
serverDialog.addEventListener('cancel',event=>{if(changingServer)event.preventDefault()});
$('servers-list').onclick=async event=>{
  const choice=event.target.closest('[data-server]');
  if(!choice||changingServer)return;
  const id=choice.dataset.server;
  if(id===account.serverId){serverDialog.close();return}
  const status=$('servers-status'), failure=$('servers-error');
  changingServer=true;
  failure.hidden=true;status.hidden=false;status.textContent='Conectando a '+choice.querySelector('span').textContent+'…';
  const buttons=$('servers-list').querySelectorAll('button');
  for(const button of buttons)button.disabled=true;
  try {
    const profile=await connectServer(id);
    cardIndex.clear();
    history.replaceState(null,'','#inicio');
    serverDialog.close();enter(profile);
    toast('Conectado a '+profile.name);
  }catch(error){failure.textContent=error.message;failure.hidden=false;}
  finally{
    changingServer=false;status.hidden=true;
    for(const button of buttons)button.disabled=false;
    if(serverDialog.open)choice.focus();
  }
};
$('show-password').onclick=()=>{
  const field=$('password'), show=field.type==='password';
  field.type=show?'text':'password';$('show-password').textContent=show?'Ocultar':'Mostrar';
  $('show-password').setAttribute('aria-label',show?'Ocultar senha':'Mostrar senha');
};
$('signin').onsubmit=async event=>{
  event.preventDefault();
  const button=$('enter'), failure=$('login-error');
  button.disabled=true;button.textContent='Entrando…';failure.hidden=true;
  try{
    const data=Object.fromEntries(new FormData(event.target));
    const profile=await request('login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
    $('password').value='';enter(profile);
  } catch(e){failure.hidden=false;failure.textContent=e.message}
  finally{button.disabled=false;button.textContent='Entrar'}
};
$('demo').onclick=()=>{if(!$('enter').disabled)enter({profile:'demo',name:'Demonstração'},true)};
let demoSession=false;
try{demoSession=sessionStorage.getItem('nexo-demo')==='1'}catch{}
if(fileMode){
  $('signin').hidden=true;
  $('file-access').hidden=false;
}
if(demoSession)enter({profile:'demo',name:'Demonstração'},true);
else if(!fileMode)request('session').then(profile=>{if(!account)enter(profile)}).catch(()=>{});
