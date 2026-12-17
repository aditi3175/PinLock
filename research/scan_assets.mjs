import fs from 'node:fs';
const SE='https://api.stellar.expert/explorer/public';
const H='https://horizon.stellar.org';
const j=async u=>{for(let i=0;i<4;i++){try{const r=await fetch(u);if(r.status===429){await new Promise(s=>setTimeout(s,2000));continue;}if(!r.ok)return null;return await r.json();}catch(e){await new Promise(s=>setTimeout(s,1000));}}return null;};
let assets=[];let url=`${SE}/asset?sort=rating&order=desc&limit=200`;
while(assets.length<400&&url){const d=await j(url);if(!d)break;assets.push(...d._embedded.records);url=d._links.next?.href?('https://api.stellar.expert'+d._links.next.href):null;}
const out=[];
for(const a of assets){ if(a.asset==='XLM')continue;
 const [code,issuer]=a.asset.split('-');
 const acc=await j(`${H}/accounts/${issuer}`);
 if(!acc){out.push({asset:a.asset,code,issuer,missing:true});continue;}
 const signers=acc.signers.filter(s=>s.weight>0);
 out.push({asset:a.asset,code,issuer,home:acc.home_domain||'',flags:acc.flags,thresholds:acc.thresholds,signers:signers.map(s=>({k:s.key,w:s.weight,t:s.type})),
  marketCap:a.marketCap||0,supply:a.supply,price:a.price||0,trustlines:a.trustlines?.funded||0,contract:a.contract||null});
}
fs.writeFileSync('assets.json',JSON.stringify(out,null,1));
console.log('scanned',out.length);
