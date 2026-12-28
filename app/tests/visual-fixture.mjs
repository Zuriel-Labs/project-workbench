// Fully generated original fixture. Contains no externally sourced raster data.
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {deflateSync} from 'node:zlib';
export const SHA=x=>createHash('sha256').update(x).digest('hex');
export const specs=[
 ['01-Layout.png','layout','Layout',['Stack','Grid','Rail','Tabs','Focus']],
 ['02-Accent.png','accent','Accent',['Mint','Amber','Sky','Rose','Violet']],
 ['03-Spacing.png','spacing','Spacing',['Compact','Balanced','Open','Inset','Wide']],
 ['04-Icon.png','icon','Icon',['Circle','Diamond','Square','Stripe','Pill']]
];
function crc32(x){let v=0xffffffff;for(const b of x){v^=b;for(let i=0;i<8;i++)v=(v>>>1)^(v&1?0xedb88320:0)}return (v^0xffffffff)>>>0}
function chunk(type,data){let t=Buffer.from(type),joined=Buffer.concat([t,data]),head=Buffer.alloc(4),tail=Buffer.alloc(4);head.writeUInt32BE(data.length);tail.writeUInt32BE(crc32(joined));return Buffer.concat([head,joined,tail])}
function png(board,width=2172,height=724){
 const colors=[[75,182,155],[228,168,83],[95,158,231],[208,108,153],[160,137,237]],raw=Buffer.alloc((width*3+1)*height),edges=[0,435,870,1304,1738,2172];
 for(let y=0;y<height;y++){let offset=y*(width*3+1);for(let x=0;x<width;x++){let i=edges.findIndex((k,j)=>j>0&&x<k)-1,local=x-edges[i],w=edges[i+1]-edges[i],c=colors[(i+board)%5],inside=local>=19&&local<w-19&&y>=24&&y<height-24,accent=inside&&((y>=54&&y<100)||(y>=220&&y<490&&local>60&&local<w-60&&((board+i)%2===0||Math.abs(local-w/2)+Math.abs(y-355)<185)));let v=accent?c:inside?[30+board*4,40+board*4,52+board*4]:[9,14,23];raw.set(v,offset+1+x*3)}}
 const h=Buffer.alloc(13);h.writeUInt32BE(width);h.writeUInt32BE(height,4);h[8]=8;h[9]=2;
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',h),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))])
}
export function syntheticBoards(){
 const edges=[0,435,870,1304,1738,2172],width=2172,height=724;
 return specs.map(([file,group_key,title,labels],n)=>{let bytes=png(n,width,height);return {file,bytes,group:{group_key,title,source_ref:'Generated Synthetic Raster',image:{sha256:SHA(bytes),bytes:bytes.length,mime:'image/png',width,height},options:labels.map((label,i)=>({label,crop:[edges[i],0,edges[i+1]-edges[i],height]}))}}})
}
if(process.argv[2]==='--output'){const dir=process.argv[3];if(!dir)throw Error('Output directory required');mkdirSync(dir,{recursive:true});for(const b of syntheticBoards())writeFileSync(join(dir,b.file),b.bytes)}
export class FixtureR2{
 constructor(){this.files=new Map()}
 async head(key){const bytes=this.files.get(key);return bytes?{size:bytes.length}:null}
 async put(key,bytes){this.files.set(key,Buffer.from(bytes));return {key}}
 async get(key,options){let bytes=this.files.get(key);if(bytes&&options?.range)bytes=bytes.subarray(options.range.offset,options.range.offset+options.range.length);return bytes?{body:Uint8Array.from(bytes),arrayBuffer:async()=>Uint8Array.from(bytes).buffer}:null}
}
