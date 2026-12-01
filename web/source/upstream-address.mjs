import {BlockList,isIP} from 'node:net';

const blocked = new BlockList();
for(const [network,bits] of [
  ['0.0.0.0',8], ['10.0.0.0',8], ['100.64.0.0',10], ['127.0.0.0',8],
  ['169.254.0.0',16], ['172.16.0.0',12], ['192.0.0.0',24], ['192.0.2.0',24],
  ['192.168.0.0',16], ['198.18.0.0',15], ['198.51.100.0',24], ['203.0.113.0',24],
  ['224.0.0.0',4], ['240.0.0.0',4]
]) blocked.addSubnet(network,bits);
for(const [network,bits] of [['2001::',23],['2001:db8::',32],['2002::',16],['3fff::',20]]) {
  blocked.addSubnet(network,bits,'ipv6');
}
const globalIPv6 = new BlockList();
globalIPv6.addSubnet('2000::',3,'ipv6');

export function publicAddress(address) {
  const family=isIP(address);
  if(family===4)return !blocked.check(address,'ipv4');
  return family===6&&globalIPv6.check(address,'ipv6')&&!blocked.check(address,'ipv6');
}

export function safeURL(value,base) {
  let url;
  try { url=new URL(value,base); }
  catch { throw Object.assign(new Error('Endereço de servidor inválido.'),{status:400}); }
  const hostname=url.hostname.replace(/\.$/,'').toLowerCase();
  const address=hostname.replace(/^\[|\]$/g,'');
  const validHost=isIP(address)?publicAddress(address):
    /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}$/i.test(hostname)
      &&! /\.(?:local|localhost|internal|test|invalid|onion|arpa|lan|home)$/.test(hostname);
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||!validHost){
    throw Object.assign(new Error('Endereço de servidor inválido ou fora da rede pública.'),{status:400});
  }
  return url;
}
