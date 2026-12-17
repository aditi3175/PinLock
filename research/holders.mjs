import fs from 'node:fs';
import { rpc, Contract, TransactionBuilder, Networks, Account, Address, scValToNative, Asset } from '@stellar/stellar-sdk';
const server=new rpc.Server('https://mainnet.sorobanrpc.com');
const [code,issuer]=process.argv.slice(2);
const sac=new Asset(code,issuer).contractId(Networks.PUBLIC);
const latest=(await server.getLatestLedger()).sequence;
const addrs=new Set();let start=latest-120000,cursor=null,pages=0;
while(pages<60){let r;try{r=await server.getEvents(cursor?{filters:[{type:'contract',contractIds:[sac]}],cursor,limit:1000}:{startLedger:start,filters:[{type:'contract',contractIds:[sac]}],limit:1000});}catch(e){const m=/range:\s*(\d+)/.exec(e.message)||/(\d{6,})\s*-\s*\d+/.exec(e.message);if(!cursor&&m){start=Number(m[1])+10;continue;}console.error(e.message.slice(0,200));break;}
 for(const ev of r.events){for(const t of ev.topic.slice(1)){try{const v=scValToNative(t);if(typeof v==='string'&&v.startsWith('C'))addrs.add(v);}catch{}}}
 pages++; if(r.events.length<1000)break; cursor=r.cursor;}
const src=new Account(issuer,'0');const bal=[];
for(const a of addrs){const tx=new TransactionBuilder(src,{fee:'100',networkPassphrase:Networks.PUBLIC}).addOperation(new Contract(sac).call('balance',new Address(a).toScVal())).setTimeout(30).build();
 const s=await server.simulateTransaction(tx); if(!s.error)bal.push([a,Number(scValToNative(s.result.retval))/1e7]);}
bal.sort((x,y)=>y[1]-x[1]);console.log(code,'SAC',sac,'| contracts seen',addrs.size,'| events pages',pages);for(const [a,b] of bal.slice(0,8))console.log(' ',a,b.toLocaleString('en-US',{maximumFractionDigits:0}));
fs.writeFileSync(`holders_${code}.json`,JSON.stringify(bal));
