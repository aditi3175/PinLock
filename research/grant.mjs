import fs from 'node:fs';
import { rpc, Contract, TransactionBuilder, Networks, Account, Address, xdr, contract } from '@stellar/stellar-sdk';
const server=new rpc.Server('https://mainnet.sorobanrpc.com');
const A=Object.fromEntries(JSON.parse(fs.readFileSync('admins.json')).map(a=>[a.code,a]));
const w=fs.readFileSync(`wasm_${A.USDY.wasmHash.slice(0,12)}.wasm`); const spec=contract.Spec.fromWasm(w);
const g=spec.funcs().find(f=>String(f.name)==='grant_role'); console.log('grant_role(',g.inputs.map(i=>String(i.name)).join(','),')');
const src=new Account('GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN','0');
const owner='GDJGIQ2CAX7KJUPZAJXCWLFWICLTI2OGCLWZDVX4HCQN7KAF7L3ACSE3';
const names=g.inputs.map(i=>String(i.name));
const val={caller:new Address(owner).toScVal(),account:new Address(owner).toScVal(),role:xdr.ScVal.scvSymbol('UPGRADER_ROLE')};
for(const role of ['UPGRADER_ROLE','CLAWBACK_ROLE']){val.role=xdr.ScVal.scvSymbol(role);
const tx=new TransactionBuilder(src,{fee:'100',networkPassphrase:Networks.PUBLIC}).addOperation(new Contract(A.USDY.admin).call('grant_role',...names.map(n=>val[n]))).setTimeout(30).build();
const s=await server.simulateTransaction(tx); if(s.error)console.log(role,'ERR',s.error.slice(0,200)); else console.log('✓ USDY grant',role,'to owner — signatures required:',(s.result.auth||[]).map(e=>Address.fromScAddress((e.credentials.address??e.credentials.value).address).toString()).join(','));}
