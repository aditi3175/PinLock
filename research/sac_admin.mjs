import fs from 'node:fs';
import { rpc, xdr, Address, scValToNative, Asset, Networks } from '@stellar/stellar-sdk';
const server=new rpc.Server('https://mainnet.sorobanrpc.com');
const assets=JSON.parse(fs.readFileSync('assets.json')).filter(a=>!a.missing);
const res=[];
for(let i=0;i<assets.length;i+=50){
  const batch=assets.slice(i,i+50);
  const keys=batch.map(a=>{const cid=a.contract||new Asset(a.code,a.issuer).contractId(Networks.PUBLIC);a.cid=cid;
    return xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({contract:new Address(cid).toScAddress(),key:xdr.ScVal.scvLedgerKeyContractInstance(),durability:xdr.ContractDataDurability.persistent}));});
  const r=await server.getLedgerEntries(...keys);
  const byCid={};
  for(const e of r.entries){const c=e.val.contractData;const cid=Address.fromScAddress(c.contract).toString();
    const J=JSON.parse(JSON.stringify(c.val,(k,x)=>typeof x==='bigint'?x.toString():x)).contract_instance;
    let admin=null;for(const m of (J.storage||[])){if(m.key.vec&&m.key.vec[0]?.symbol==='Admin')admin=m.val.address;}
    byCid[cid]={admin,exec:typeof J.executable==='string'?J.executable:JSON.stringify(J.executable)};}
  for(const a of batch){const b=byCid[a.cid];res.push({code:a.code,issuer:a.issuer,cid:a.cid,deployed:!!b,admin:b?.admin??null,exec:b?.exec,flags:a.flags,signers:a.signers.length,thr:a.thresholds.high_threshold,marketCap:a.marketCap,trustlines:a.trustlines});}
}
fs.writeFileSync('sac.json',JSON.stringify(res,null,1));
const moved=res.filter(x=>x.deployed&&x.admin&&x.admin!==x.issuer);
console.log('deployed SACs',res.filter(x=>x.deployed).length,'of',res.length);
console.log('SAC admin != issuer:',moved.length);
for(const x of moved)console.log(x.code,x.issuer,'-> admin',x.admin,'| flags',JSON.stringify(x.flags),'| issuer signers',x.signers,'| holders',x.trustlines);
