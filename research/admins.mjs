import fs from 'node:fs';
import { rpc, xdr, Address } from '@stellar/stellar-sdk';
const server=new rpc.Server('https://mainnet.sorobanrpc.com');
const sac=JSON.parse(fs.readFileSync('sac.json')).filter(x=>x.deployed&&x.admin&&x.admin!==x.issuer);
const J=v=>JSON.parse(JSON.stringify(v,(k,x)=>typeof x==='bigint'?x.toString():(x?.type==='Buffer'?Buffer.from(x.data).toString('hex'):x)));
const instKey=c=>xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({contract:new Address(c).toScAddress(),key:xdr.ScVal.scvLedgerKeyContractInstance(),durability:xdr.ContractDataDurability.persistent}));
const out=[];
for(const s of sac){
  const r=await server.getLedgerEntries(instKey(s.admin));
  if(!r.entries.length){out.push({...s,err:'no instance'});continue;}
  const c=r.entries[0].val.contractData; const raw=c.val.instance;
  const exe=raw.executable; let wasmHash=null; if(exe.type==='contractExecutableWasm'){const h=exe.wasmHash; wasmHash=Buffer.from(h.value??h.toXDR?.()??h).toString('hex');}
  const storage=(raw.storage||[]).map(m=>({k:J(m.key),v:J(m.val)}));
  let fns=[],imports=[];
  if(wasmHash){const ck=xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({hash:Buffer.from(wasmHash,'hex')}));
    const cr=await server.getLedgerEntries(ck); const code=cr.entries[0].val.contractCode.code; fs.writeFileSync(`wasm_${wasmHash.slice(0,12)}.wasm`,code);
    const mod=await WebAssembly.compile(code); fns=WebAssembly.Module.exports(mod).filter(e=>e.kind==='function').map(e=>e.name); imports=WebAssembly.Module.imports(mod).map(i=>i.module+'.'+i.name);}
  out.push({code:s.code,issuer:s.issuer,admin:s.admin,wasmHash,fns,imports,storage});
}
fs.writeFileSync('admins.json',JSON.stringify(out,null,1));
for(const o of out){console.log('\n====',o.code,o.admin,'wasm',o.wasmHash?.slice(0,12));console.log(' fns:',o.fns.join(' '));console.log(' storage:',JSON.stringify(o.storage).slice(0,900));}
