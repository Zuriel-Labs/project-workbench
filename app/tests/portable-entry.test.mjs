import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import worker from '../dist/server/index.js';
const url='https://fixture.invalid';
test('portable production bundle is unbound and does not contain a synthetic owner-state seed',()=>{
 const conf=JSON.parse(fs.readFileSync(new URL('../dist/.openai/hosting.json',import.meta.url),'utf8'));
 if(conf.project_id)assert.match(conf.project_id,/^appgprj_[A-Za-z0-9]+$/);
 else assert.deepEqual(conf,{d1:'DB',r2:'BOARDS',capabilities:['mcp']});
 const content=fs.readFileSync(new URL('../dist/server/index.js',import.meta.url),'utf8');
 assert.ok(!content.includes('fixture-only'));
 assert.ok(!content.includes('QA Visual Choices'));
 assert.ok(!content.includes('QA Fixture'));
});
test('production Worker requires gateway identity for private UI, data and all application tool calls; discovery is static',async()=>{
 for(const path of ['/','/api/projects','/api/visual-board/test/group']){
  const r=await worker.fetch(new Request(url+path),{});assert.equal(r.status,401);
 }
 const call=async(method,params)=>worker.fetch(new Request(url+'/mcp',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})}),{});
 const result=await (await call('tools/list',{})).json();
 assert.ok(result.result.tools.length>=50);
 assert.ok(!JSON.stringify(result).includes('QA Fixture'));
 const r=await call('tools/call',{name:'get_workspace',arguments:{}});const data=await r.json();
 assert.ok(r.status===401||data.error||data.result?.isError,'Anonymous data read should fail');
});
