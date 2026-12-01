export const imdbId=value=>String(value||'').match(/^(tt[0-9]{6,12})$|^https?:\/\/(?:www\.)?imdb\.com\/title\/(tt[0-9]{6,12})(?:[/?#]|$)/i)?.slice(1).find(id=>id&&/[1-9]/.test(id))?.toLowerCase();
const items=value=>Array.isArray(value)?value:[];
const string=value=>typeof value==='string'?value:'';
export const titleKey=value=>string(value).normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const titleYear=value=>String(value??'').match(/\b(?:19|20)\d{2}\b/)?.[0];
export const cleanTitle=value=>string(value).replace(/\s*\((?:19|20)\d{2}\)\s*$/,'').trim().slice(0,150);
const withoutArticle=title=>title.replace(/^(?:a|as|o|os|um|uma|the|an|el|los|la|las|le|les) /,'');
const numbers=title=>title.match(/\b\d+\b/g)||[];
const tmdbId=entry=>String(entry.moviedb_id||entry.tmdb_id||'');
export const releaseYear=entry=>titleYear(entry.releaseInfo)||titleYear(entry.year)||titleYear(entry.released);
const catalogPath=(kind,title)=>'/catalog/'+kind+'/top/search='+encodeURIComponent(title)+'.json';

export function titleMatch(candidate,query){
  if(candidate===query)return 3;
  if(withoutArticle(candidate)===withoutArticle(query))return 2;
  const numeric=numbers(query);
  if(numeric.length<2||numeric.join()!==numbers(candidate).join())return 0;
  const words=new Set(candidate.split(' ').filter(word=>/^\p{L}{3,}$/u.test(word)));
  return query.split(' ').some(word=>words.has(word))?1:0;
}

export async function cinemetaArtwork(details,read){
  const loadMeta=async id=>{
    const result=await read('/meta/'+details.kind+'/'+id+'.json').catch(()=>null);
    const candidate=result?.meta;
    return candidate&&imdbId(candidate.imdb_id||candidate.id)===id?candidate:null;
  };
  const direct=details.imdb.map(imdbId).find(Boolean);
  let meta=direct?await loadMeta(direct):null;
  if(meta&&details.tmdb&&tmdbId(meta)&&tmdbId(meta)!==details.tmdb)meta=null;
  if(!meta)meta=await searchTitle(details,read,loadMeta);
  return meta?metaArtwork(meta):null;
}

export function metaArtwork(meta){
  const episodes=new Map();
  for(const video of items(meta.videos)){
    if(!video||typeof video.thumbnail!=='string')continue;
    const [idSeason,idEpisode]=string(video.id).split(':').slice(-2);
    const season=Number(video.season??idSeason), episode=Number(video.episode??idEpisode);
    if(Number.isInteger(season)&&season>=0&&Number.isInteger(episode)&&episode>0)episodes.set(season+':'+episode,video.thumbnail);
  }
  return {background:string(meta.background),logo:string(meta.logo),poster:string(meta.poster),episodes};
}

async function searchTitle(details,read,loadMeta){
  const names=[...new Map(details.names.map(cleanTitle).filter(title=>titleKey(title)).map(title=>[titleKey(title),title])).values()].slice(0,3);
  if(!names.length)return null;
  const normalized=names.map(titleKey);
  const shorter=names.find(title=>numbers(titleKey(title)).length>=2&&titleKey(title).split(' ').length>3);
  const queries=[...new Set([...names,...(shorter?[shorter.split(/[\s:]+/).slice(0,3).join(' ')]:[])])];
  const results=await Promise.all(queries.map(query=>read(catalogPath(details.kind,query)).catch(()=>null)));
  const matches=new Map();
  for(const result of results){
    for(const entry of items(result?.metas).slice(0,12)){
      if(!entry||entry.type&&entry.type!==details.kind)continue;
      const id=imdbId(entry.imdb_id)||imdbId(entry.id);
      if(!id)continue;
      const date=releaseYear(entry);
      const rank=Math.max(0,...[entry.name,entry.original_name,...items(entry.aliases)].flatMap(name=>
        normalized.map(query=>titleMatch(titleKey(cleanTitle(name)),query))));
      const identified=details.tmdb&&tmdbId(entry)===details.tmdb;
      if(!identified&&details.date&&date&&date!==details.date)continue;
      const score=identified?5:(rank===1&&(!date||date!==details.date)?0:rank);
      const previous=matches.get(id);
      if(!previous||score>previous.score)matches.set(id,{id,score,date});
    }
  }
  const ranked=[...matches.values()].sort((left,right)=>right.score-left.score);
  if(details.tmdb){
    // Os resultados de busca do Cinemeta podem omitir o TMDB. Confirme no objeto completo.
    const candidates=ranked.filter(candidate=>candidate.score||candidate.date===details.date).slice(0,6);
    const verified=(await Promise.all(candidates.map(candidate=>loadMeta(candidate.id))))
      .filter(candidate=>candidate&&tmdbId(candidate)===details.tmdb);
    if(verified.length===1)return verified[0];
  }
  const [best,next]=ranked;
  if(!best?.score||best.score===next?.score)return null;
  // Quando o catálogo tem o ano, confirme também nos detalhes, pois alguns resultados omitem a data.
  const resolved=await loadMeta(best.id);
  if(!resolved)return null;
  if(details.tmdb&&tmdbId(resolved)&&tmdbId(resolved)!==details.tmdb)return null;
  if(details.date&&releaseYear(resolved)!==details.date&&best.date!==details.date)return null;
  return resolved;
}
