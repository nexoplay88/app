import {imdbId,titleKey,titleMatch,cleanTitle,releaseYear,metaArtwork} from './cinemeta.mjs';

const main='https://94c8cb9f702d-tmdb-addon.baby-beamup.club';
const mirror='https://tmdb.elfhosted.com';
// Preferência pública do addon codificada a partir de {"language":"pt-BR"}.
const locale='/N4IgNghgdg5grhGBTEAuEAHALgWgEIBKIAvkA';
const tmdbId=value=>typeof value==='string'&&/^tmdb:[1-9]\d{0,9}$/.test(value)?value:'';

export async function tmdbArtwork(details,read){
  let origin=main;
  async function readAddon(path){
    const selected=origin;
    try{return await read(selected,locale+path,selected===main?4000:7000);}
    catch{
      if(selected===mirror)return null;
      origin=mirror;
      return read(mirror,locale+path,7000).catch(()=>null);
    }
  }
  async function load(id){
    const result=await readAddon('/meta/'+details.kind+'/'+id+'.json');
    const meta=result?.meta;
    if(!meta||meta.type&&meta.type!==details.kind)return null;
    if(id.startsWith('tmdb:')&&meta.id!==id)return null;
    if(id.startsWith('tt')&&((meta.imdb_id&&imdbId(meta.imdb_id)!==id)||!tmdbId(meta.id)&&meta.id!==id))return null;
    return meta;
  }
  if(details.tmdb){
    const meta=await load('tmdb:'+details.tmdb);
    if(meta)return metaArtwork(meta);
  }
  const imdb=details.imdb.map(imdbId).find(Boolean);
  if(imdb){
    const meta=await load(imdb);
    if(meta&&(!details.tmdb||!tmdbId(meta.id)||meta.id==='tmdb:'+details.tmdb))return metaArtwork(meta);
  }

  const names=details.names.map(cleanTitle).filter(Boolean);
  const keys=names.map(titleKey);
  const short=names.find(title=>(title.match(/\b\d+\b/g)||[]).length>=2&&title.split(/\s+/).length>3);
  const queries=[...new Set([...(short?[short.split(/[\s:]+/).slice(0,3).join(' ')]:[]),...names.slice(-3).reverse()])].slice(0,3);
  if(!queries.length)return null;
  const results=await Promise.all(queries.map(title=>readAddon('/catalog/'+details.kind+'/tmdb.search/search='+encodeURIComponent(title)+'.json')));
  const matches=new Map();
  for(const result of results){
    for(const entry of Array.isArray(result?.metas)?result.metas:[]){
      if(!entry||entry.type&&entry.type!==details.kind)continue;
      const id=tmdbId(entry.id);
      if(!id||details.tmdb&&id!=='tmdb:'+details.tmdb)continue;
      const rank=Math.max(0,...[entry.name,entry.original_name,entry.original_title].flatMap(title=>
        keys.map(query=>titleMatch(titleKey(cleanTitle(title)),query))));
      if(!rank||rank===1&&!details.date||details.date&&releaseYear(entry)!==details.date)continue;
      matches.set(id,Math.max(matches.get(id)||0,rank));
    }
  }
  const [best,next]=[...matches].sort((a,b)=>b[1]-a[1]);
  if(!best||best[1]===next?.[1])return null;
  const meta=await load(best[0]);
  return meta?metaArtwork(meta):null;
}
