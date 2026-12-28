import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,cpSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {makeGuideWorker} from '../storage/runtime.mjs';
import {makeReadOnlyGuideWorker} from '../storage/readonly.mjs';
const root=resolve(import.meta.dirname,'..'),tmp=mkdtempSync(join(tmpdir(),'field-guide-demo-')),sha=b=>createHash('sha256').update(b).digest('hex');
const run=(a)=>execFileSync('python3',[join(root,'storage/pack.py'),...a],{stdio:'inherit'});
try {
 const base=join(tmp,'base'),next=join(tmp,'next'),content=join(tmp,'content');cpSync(join(root,'dist'),content,{recursive:true});
 run([content,base]);const prior=JSON.parse(readFileSync(join(base,'manifest.json')));
 const objects=new Map(), writes=[],reads=[];const bucket={
  async put(k,v,opts={}){if(opts.onlyIf?.get('If-None-Match')==='*'&&objects.has(k))return null;objects.set(k,{bytes:Buffer.from(v),customMetadata:opts.customMetadata});writes.push(k);return{}},
  async head(k){const o=objects.get(k);return o?{size:o.bytes.length,customMetadata:o.customMetadata}:null},
  async get(k,opts={}){const o=objects.get(k);if(!o)return null;const b=opts.range?o.bytes.subarray(opts.range.offset,opts.range.offset+opts.range.length):o.bytes;reads.push({k,range:opts.range});return{body:true,size:o.bytes.length,customMetadata:o.customMetadata,text:async()=>b.toString(),arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)}}
 };
 const verified=new WeakMap(),getOwnerId=async(request)=>verified.get(request)||null,env={GUIDE_ARCHIVE:bucket},origin='https://guide.example.org';
 const worker=(envelope,mode)=>mode==='seed'?makeGuideWorker({...envelope,getOwnerId},'seed'):makeReadOnlyGuideWorker({...envelope,getOwnerId});
 const req=(w,path,method='GET',body,owner='fictional-owner',manifest)=>{const r=new Request(origin+path,{method,headers:{Origin:origin,...(manifest?{'X-Guide-Manifest':manifest}:{}),...(body?{'Content-Type':'application/octet-stream'}:{})},...(body?{body}:{})});if(owner)verified.set(r,owner);return w.fetch(r,env)};
 async function seed(e,folder){const s=worker(e,'seed'),post=(path,body)=>req(s,'/__guide_migration/'+path,'POST',body,'fictional-owner',e.sha256);
 for(const h of e.manifest.groups.slice(e.manifest.baseline_groups).flat()){const b=readFileSync(join(folder,'packs','pack-'+h+'.bin'));assert.equal((await post('pack/'+h,b)).status,200);const before=writes.length;assert.equal((await (await post('pack/'+h,b)).json()).duplicate,true);assert.equal(writes.length,before)}
 for(let i=0;i<e.manifest.groups.length;i++)assert.equal((await post('group/'+i)).status,200);
 assert.equal((await post('seal/full')).status,200);return worker(e,'final')}
 async function check(w,paths){for(const [path,e] of Object.entries(paths)){const r=await req(w,path);assert.equal(r.status,200,path);assert.equal(r.headers.get('content-type'),e.mime);assert.equal(sha(Buffer.from(await r.arrayBuffer())),e.sha256)}}
 const initial=await seed(prior,base);await check(initial,prior.manifest.new_paths);
 // Only synthetic bytes, never packaged as real history: large multipart transport exercises two bounded reads.
 writeFileSync(join(content,'guide-index-000000000000.gzip-base64.txt'),Buffer.alloc(4194304+113,65));
 writeFileSync(join(content,'index.html'),readFileSync(join(content,'index.html'),'utf8')+'\n<!-- synthetic next release -->\n');
 run([content,next,'--parent',join(base,'manifest.json')]);const appended=JSON.parse(readFileSync(join(next,'manifest.json')));
 assert.deepEqual(appended.manifest.groups.slice(0,appended.manifest.baseline_groups),prior.manifest.groups);
 const seedNext=worker(appended,'seed');await check(seedNext,prior.manifest.new_paths);assert.equal((await req(worker(appended,'final'),'/')).status,503);
 const final=await seed(appended,next);await check(final,{...appended.manifest.old_paths,...appended.manifest.new_paths});await check(initial,prior.manifest.new_paths);
 assert.equal((await req(final,'/','GET',undefined,null)).status,401);assert.equal((await req(final,'/','GET',undefined,'different')).status,403);assert.equal((await req(final,'/','HEAD')).status,200);assert.equal((await req(final,'/','POST')).status,405);assert.equal((await req(final,'/__guide_migration')).status,404);assert.equal((await req(final,'/not-present')).status,404);
 const e=appended.manifest.new_paths['/guide-index-000000000000.gzip-base64.txt'];assert.equal(e.parts.length,2);const o=objects.get('guide-v1/packs/'+e.parts[1].pack);o.bytes[0]^=1;assert.equal((await req(final,'/guide-index-000000000000.gzip-base64.txt')).status,503);
 assert.equal(writes.filter(k=>k.startsWith('guide-v1/packs/')&&prior.manifest.packs[k.split('/').at(-1)]).length,Object.keys(prior.manifest.packs).length);
 assert.ok(reads.filter(r=>r.range).every(r=>r.range.length<=4194304));
 console.log('PASS seed, immutable append, old URL parity, read-only current/rollback, exact MIME/hash, auth, method/path denial, multipart and corrupt-slice refusal');
}finally{rmSync(tmp,{recursive:true,force:true})}
