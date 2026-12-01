import {api} from './api.js';
import {assets} from './assets.js';

const security={
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer',
  'Content-Security-Policy':"default-src 'self'; img-src 'self' https: data:; media-src 'self' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self' https:; object-src 'none'; base-uri 'none'; form-action 'self'"
};
export default {
  async fetch(request,env){
    const url=new URL(request.url);
    if(url.pathname.startsWith('/api/'))return api(request,env,url);
    if(!['GET','HEAD'].includes(request.method))return new Response('Método inválido.',{status:405});
    const path=url.pathname==='/'?'/index.html':url.pathname;
    const asset=assets[path];
    if(!Array.isArray(asset))return new Response('Página não encontrada.',{status:404,headers:security});
    const [type,encoded]=asset;
    const length=Math.floor(encoded.length*3/4)-(encoded.endsWith('==')?2:encoded.endsWith('=')?1:0);
    const headers=new Headers({...security,'Content-Type':type,'Accept-Ranges':'bytes','Cache-Control':!path.startsWith('/assets/')?'no-cache':'public, max-age=3600'});
    let start=0,end=length-1,status=200;
    const range=request.headers.get('range')?.match(/^bytes=(\d*)-(\d*)$/);
    if(range&&(range[1]||range[2])){
      if(range[1]){start=Number(range[1]);if(range[2])end=Math.min(end,Number(range[2]));}
      else start=Math.max(0,length-Number(range[2]));
      if(start>end||start>=length)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+length}});
      status=206;headers.set('Content-Range','bytes '+start+'-'+end+'/'+length);
    }
    headers.set('Content-Length',String(end-start+1));
    let body=null;
    if(request.method==='GET') {
      const aligned=start-start%3;
      const data=atob(encoded.slice(aligned/3*4,Math.ceil((end+1)/3)*4));
      body=Uint8Array.from(data.slice(start-aligned,end-aligned+1),c=>c.charCodeAt(0));
    }
    return new Response(body,{status,headers});
  }
};
