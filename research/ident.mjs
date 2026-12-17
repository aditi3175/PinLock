import { rpc, xdr, Address } from '@stellar/stellar-sdk';
const server=new rpc.Server('https://mainnet.sorobanrpc.com');
const J=v=>JSON.parse(JSON.stringify(v,(k,x)=>typeof x==='bigint'?x.toString():(x?.type==='Buffer'?Buffer.from(x.data).toString('hex'):x)));
for(const cid of process.argv.slice(2)){
 const r=await server.getLedgerEntries(xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({contract:new Address(cid).toScAddress(),key:xdr.ScVal.scvLedgerKeyContractInstance(),durability:xdr.ContractDataDurability.persistent})));
 const i=r.entries[0].val.contractData.val.instance; const h=Buffer.from(i.executable.wasmHash.value).toString('hex');
 const cr=await server.getLedgerEntries(xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({hash:Buffer.from(h,'hex')})));
 const mod=await WebAssembly.compile(cr.entries[0].val.contractCode.code);
 console.log('\n##',cid,'wasm',h.slice(0,12)); console.log(' fns:',WebAssembly.Module.exports(mod).filter(e=>e.kind==='function').map(e=>e.name).join(' ').slice(0,900));
 console.log(' storage:',JSON.stringify((i.storage||[]).map(m=>[J(m.key),J(m.val)])).slice(0,1500));}
