import http from 'node:http';
import https from 'node:https';
import {lookup} from 'node:dns';
import {publicAddress} from './upstream-address.mjs';
import {Readable} from 'node:stream';
import {createGunzip, createInflate, createBrotliDecompress} from 'node:zlib';

function publicLookup(host, {all}, callback) {
  lookup(host, {all:true}, (failure, records) => {
    if (failure) return callback(failure);
    const addresses = records.filter(({address})=>publicAddress(address));
    if (!addresses.length) return callback(new Error('Endereço de rede local bloqueado.'));
    if (all) callback(null, addresses);
    else callback(null, addresses[0].address, addresses[0].family);
  });
}

const agents = {
  'http:':new http.Agent({keepAlive:true,lookup:publicLookup}),
  'https:':new https.Agent({keepAlive:true,lookup:publicLookup})
};

export function providerFetch(url, {headers, signal} = {}) {
  return new Promise((resolve, reject) => {
    const transport = url.protocol === 'https:' ? https : http;
    const outgoing = new Headers(headers);
    if (!outgoing.has('user-agent')) outgoing.set('user-agent', 'NexoPlay/1.2');
    if (!outgoing.has('accept-encoding')) outgoing.set('accept-encoding', 'gzip, deflate, br');
    const request = transport.get(url, {headers:Object.fromEntries(outgoing), agent:agents[url.protocol], signal}, response => {
      const headers = new Headers();
      for (const [name, value] of Object.entries(response.headers)) headers.set(name, String(value));
      if ([204,205,304].includes(response.statusCode)) {
        response.resume();
        return resolve(new Response(null, {status:response.statusCode, headers}));
      }
      const compressions = {gzip:createGunzip, deflate:createInflate, br:createBrotliDecompress};
      const decompress = compressions[headers.get('content-encoding')];
      let stream = response;
      if (decompress) {
        stream = decompress();
        response.on('error', failure => stream.destroy(failure));
        stream.on('close', () => response.destroy());
        response.pipe(stream);
        headers.delete('content-encoding');
        headers.delete('content-length');
      }
      resolve(new Response(Readable.toWeb(stream,{strategy:{highWaterMark:128*1024,size:chunk=>chunk.byteLength}}), {status:response.statusCode, headers}));
    });
    request.on('error', reject);
  });
}
