// Executable policy tests use the actual modal handler and selection code in
// a bounded DOM stub. They verify the logic, not OS clipboard delivery.
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
const source=readFileSync(new URL('../web/app.js',import.meta.url),'utf8');
const state=source.slice(source.indexOf('let issueAttempt=null'),source.indexOf('const formatSize='));
const logic=source.slice(source.indexOf('function renderIssueFiles(){'),source.indexOf('async function manifestFile('));
function fixture(){
 let handler;
 const issueDialog={open:true,addEventListener:(type,cb)=>{assert.equal(type,'paste');handler=cb}};
 const issueFileInput={files:[],value:''},error={textContent:''};
 const context=vm.createContext({File,issueDialog,issueFileInput,$:()=>error});
 vm.runInContext(state+logic+'\nrenderIssueFiles=()=>{};makeIssuePreview=()=>{};',context);
 const run=code=>vm.runInContext(code,context);
 const getFiles=()=>Array.from(run('issueFiles.map(e=>e.file)'));
 const paste=(items,files,text='')=>{
  let prevented=false;
  handler({clipboardData:{items,files,getData:type=>(assert.equal(type,'text/plain'),text)},preventDefault:()=>{prevented=true}});
  return prevented;
 };
 return {getFiles,paste,run,context,error,issueDialog,issueFileInput};
}
const file=(name='',mime='image/png',bytes=Uint8Array.of(1,2,3))=>new File([bytes],name,{type:mime,lastModified:123});
const item=f=>({kind:'file',type:f.type,getAsFile:()=>f});
test('clipboard: one representation, unnamed PNG/JPEG, exact bytes, mixed plain text default, files fallback',async()=>{
 const q=fixture(),a=file(),b=file('image.jpg','image/jpeg',Uint8Array.of(7,8,9));
 assert.equal(q.paste([item(a)],[a]),true);assert.equal(q.getFiles().length,1);
 assert.equal(q.getFiles()[0].name,'Pasted-Image-1.png');assert.deepEqual(new Uint8Array(await q.getFiles()[0].arrayBuffer()),Uint8Array.of(1,2,3));
 assert.equal(q.paste([item(b)],[b],'**ordinary Markdown**'),false);
 assert.equal(q.getFiles()[1].name,'Pasted-Image-2.jpg');assert.deepEqual(new Uint8Array(await q.getFiles()[1].arrayBuffer()),Uint8Array.of(7,8,9));
 const named=file('screenshot-from-device.png');
 assert.equal(q.paste([], [named]),true);assert.equal(q.getFiles()[2],named);
 assert.equal(q.paste([],[],'plain text'),false);assert.equal(q.getFiles().length,3);
});
test('clipboard: modal scope, picker shares collection, unsupported and per-file/count caps retain existing entries',()=>{
 const q=fixture(),a=file('record.png');
 q.issueDialog.open=false;assert.equal(q.paste([item(a)],[a]),false);assert.equal(q.getFiles().length,0);
 q.issueDialog.open=true;q.issueFileInput.files=[a];q.issueFileInput.onchange();assert.equal(q.getFiles()[0],a);
 const bad=file('spoof.png','image/svg+xml');assert.equal(q.paste([item(bad)],[bad]),true);assert.match(q.error.textContent,/Unsupported file/);assert.equal(q.getFiles().length,1);
 const large=file('large.png','image/png',new Uint8Array(5*1024*1024+1));q.paste([item(large)],[large]);assert.match(q.error.textContent,/Unsupported file or size/);assert.equal(q.getFiles().length,1);
 for(let i=0;i<5;i++)q.paste([item(file('image.png'))],[]);
 assert.equal(q.getFiles().length,5);assert.match(q.error.textContent,/Maximum 5 Files/);
 q.run('issueAttempt={set_id:"fixture"}');assert.equal(q.paste([item(file())],[]),false);assert.equal(q.getFiles().length,5);q.issueFileInput.files=[file()];q.issueFileInput.onchange();assert.equal(q.getFiles().length,5);
 q.run('issueAttempt=null;issueBusy=true');assert.equal(q.paste([item(file())],[]),false);assert.equal(q.getFiles().length,5);
 assert.ok(!logic.includes('navigator.clipboard'));assert.ok(!logic.includes('submit('));
});
test('clipboard: combined picker total cap 20MiB, explicit removal and reset selection',()=>{
 const q=fixture();q.issueFileInput.files=Array.from({length:4},(_,i)=>file('file'+i+'.txt','text/plain',new Uint8Array(5*1024*1024)));
 q.issueFileInput.onchange();assert.equal(q.getFiles().length,4);
 q.paste([item(file())],[]);assert.equal(q.getFiles().length,4);assert.match(q.error.textContent,/20 MiB Total/);
 q.run('issueFiles=issueFiles.slice(0,3)');q.paste([item(file())],[]);assert.equal(q.getFiles().length,4);
 q.run('clearIssueFiles()');assert.equal(q.getFiles().length,0);
 q.paste([item(file())],[]);assert.equal(q.getFiles()[0].name,'Pasted-Image-1.png');
});
