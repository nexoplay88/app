const imdbId=value=>String(value||'').match(/^(tt\d{6,12})$|^https?:\/\/(?:www\.)?imdb\.com\/title\/(tt\d{6,12})(?:[/?#]|$)/i)?.slice(1).find(Boolean)?.toLowerCase();
const items=value=>Array.isArray(value)?value:[];
const string=value=>typeof value==='string'?value:'';
const titleKey=value=>string(value).normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const titleYear=value=>string(value).match(/\b(?:19|20)\d{2}\b/)?.[0];
const cleanTitle=value=>string(value).replace(/\s*\((?:19|20)\d{2}\)\s*$/,'').trim().slice(0,150);

async function findId(details,read){
  const queries=[...new Map(details.names.map(cleanTitle).filter(Boolean).map(title=>[titleKey(title),title])).values()].slice(0,3);
  const names=new Set(queries.map(titleKey));
  if(!queries.length)return null;
  const catalogs=await Promise.all(queries.map(title=>read('/catalog/'+details.kind+'/top/search='+encodeURIComponent(title)+'.json').catch(()=>null)));
  const ids=new Set(), matchingTmdb=new Set();
  for(const {metas} of catalogs.filter(Boolean)){
    for(const entry of items(metas)){
      if(!entry||entry.type&&entry.type!==details.kind)continue;
      const id=imdbId(entry.imdb_id)||imdbId(entry.id);
      if(!id)continue;
      if(details.tmdb&&String(entry.moviedb_id||entry.tmdb_id||'')===details.tmdb)matchingTmdb.add(id);
      if(![entry.name,entry.original_name,...items(entry.aliases)].some(name=>names.has(titleKey(cleanTitle(name)))))continue;
      if(details.date&&titleYear(entry.releaseInfo||String(entry.year||'')||entry.released)!==details.date)continue;
      ids.add(id);
    }
  }
  if(matchingTmdb.size===1)return [...matchingTmdb][0];
  return ids.size===1?[...ids][0]:null;
}

export async function cinemetaArtwork(details,read){
  const id=details.imdb.map(imdbId).find(Boolean)||await findId(details,read);
  if(!id)return null;
  const {meta}=await read('/meta/'+details.kind+'/'+id+'.json').catch(()=>({}));
  if(!meta)return null;
  const episodes=new Map();
  for(const video of items(meta.videos)){
    if(!video||typeof video.thumbnail!=='string')continue;
    const [,idSeason,idEpisode]=string(video.id).split(':');
    const season=Number(video.season??idSeason), episode=Number(video.episode??idEpisode);
    if(Number.isInteger(season)&&season>=0&&Number.isInteger(episode)&&episode>0)episodes.set(season+':'+episode,video.thumbnail);
  }
  return {background:string(meta.background),episodes};
}
