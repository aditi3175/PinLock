import fs from 'node:fs';
import { rpc, Contract, TransactionBuilder, Networks, Account, nativeToScVal, scValToNative, xdr } from '@stellar/stellar-sdk';
const server=new rpc.Server('https://mainnet.sorobanrpc.com');
const admins=JSON.parse(fs.readFileSync('admins.json'));
const src=new Account('GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN','0');
async function call(cid,fn,...args){const tx=new TransactionBuilder(src,{fee:'100',networkPassphrase:Networks.PUBLIC}).addOperation(new Contract(cid).call(fn,...args)).setTimeout(30).build();
 const s=await server.simulateTransaction(tx); if(s.error) return {err:s.error.slice(0,120)}; return scValToNative(s.result.retval);}
const out={};
for(const a of admins){ if(!a.fns.includes('get_role_member'))continue;
  const roles=a.fns.includes('get_existing_roles')?await call(a.admin,'get_existing_roles'):null;
  const res={roles:{}};
  for(const r of (Array.isArray(roles)?roles:[])){const n=await call(a.admin,'get_role_member_count',xdr.ScVal.scvSymbol(r));const mem=[];
    for(let i=0;i<Math.min(Number(n)||0,10);i++)mem.push(await call(a.admin,'get_role_member',xdr.ScVal.scvSymbol(r),nativeToScVal(i,{type:'u32'})));
    res.roles[r]=mem;}
  if(a.fns.includes('owner'))res.owner=await call(a.admin,'owner');
  if(a.fns.includes('get_admin'))res.admin=await call(a.admin,'get_admin');
  if(a.fns.includes('get_all_sc_addresses'))res.supplyControllers=await call(a.admin,'get_all_sc_addresses');
  out[a.code]=res; console.log(a.code,JSON.stringify(res,(k,x)=>typeof x==='bigint'?x.toString():x));
}
fs.writeFileSync('roles.json',JSON.stringify(out,(k,x)=>typeof x==='bigint'?x.toString():x,1));
