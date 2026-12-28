import {writeFile} from 'node:fs/promises';
import worker from '../dist/server/index.js';
let output={};
for(const method of ['server/discover','tools/list']){
 const r=await worker.fetch(new Request('http://fixture.invalid/mcp',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params:{}})}),{});
 if(!r.ok)throw Error('Contract discovery failed');
 const body=await r.json();if(!body.result)throw Error('Missing discovery result');output[method]=body.result;
}
await writeFile('docs/mcp-tools.json',JSON.stringify(output,null,2)+'\n');
console.log('Exported '+output['tools/list'].tools.length+' native tools.');
