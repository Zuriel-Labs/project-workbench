// Exact single JPEG raster with bounded inert trailing alignment; strict marker and entropy validation.
const JPEG_PAD_MAX=65536;
function jpegOrientation(b,start,end){
 if(end-start<14||String.fromCharCode(...b.subarray(start,start+6))!=='Exif\x00\x00')return null;
 const t=start+6,v=new DataView(b.buffer,b.byteOffset,b.byteLength),little=b[t]===73&&b[t+1]===73;
 if(!little&&!(b[t]===77&&b[t+1]===77)||v.getUint16(t+2,little)!==42)return null;
 const offset=v.getUint32(t+4,little),p=t+offset;if(offset<8||p+2>end)return null;
 const n=v.getUint16(p,little);if(n>512||p+2+n*12>end)return null;
 for(let i=0;i<n;i++){const q=p+2+i*12;if(v.getUint16(q,little)===0x112&&v.getUint16(q+2,little)===3&&v.getUint32(q+4,little)===1){const o=v.getUint16(q+8,little);return o>=1&&o<=8?o:null}}
 return null;
}
function checkJpegRaster(b){
 const invalid=()=>fail('Invalid JPEG raster or unsupported JPEG encoding.');
 const v=new DataView(b.buffer,b.byteOffset,b.byteLength);if(b.length<24||b[0]!==0xff||b[1]!==0xd8)invalid();
 let p=2,frame=null,scans=0,markers=0,restart=0,orientation=1,orientationSeen=false;
 const quant=new Set(),dc=new Set(),ac=new Set(),u16=n=>v.getUint16(n);
 for(;;){
  if(p>=b.length||b[p++]!==255||++markers>4096)invalid();while(p<b.length&&b[p]===255)p++;
  if(p>=b.length)invalid();const m=b[p++];
  if(m===0xd9){
   if(!frame||!scans||[...frame.components.values()].some(c=>c.levels.some(x=>x===null))||b.length-p>JPEG_PAD_MAX)invalid();
   for(let i=p;i<b.length;i++)if(b[i]!==0&&b[i]!==255)invalid();
   let actual;try{actual=validateJpegEntropy(b.subarray(0,p))}catch{fail('JPEG image failed bounded raster decoding.')}
   if(actual.width!==frame.width||actual.height!==frame.height)invalid();return {width:frame.width,height:frame.height,orientation};
  }
  if(p+2>b.length||m===0||m===0xd8||m===1||m>=0xd0&&m<=0xd7)invalid();
  const n=u16(p),start=p+2,end=p+n;if(n<2||end>b.length)invalid();p=end;
  if(m>=0xe0&&m<=0xef||m===0xfe){if(m===0xe1){const o=jpegOrientation(b,start,end);if(o!==null){if(orientationSeen&&orientation!==o)invalid();orientation=o;orientationSeen=true}}continue}
  if(m===0xdb){let q=start;while(q<end){const t=b[q++],precision=t>>4,id=t&15;if(precision>1||id>3||q+64*(precision+1)>end)invalid();for(let j=0;j<64;j++){const x=precision?u16(q):b[q];if(!x)invalid();q+=precision+1}quant.add(id)}if(q!==end||n<67)invalid();continue}
  if(m===0xc4){let q=start;while(q<end){if(q+17>end)invalid();const t=b[q++],kind=t>>4,id=t&15;if(kind>1||id>3)invalid();let count=0,slots=1;for(let i=0;i<16;i++){slots=slots*2-b[q+i];if(slots<0)invalid();count+=b[q+i]}q+=16;if(!count||count>256||!slots||q+count>end)invalid();for(let i=0;i<count;i++){const a=b[q+i];if(!kind&&a>11||kind&&(a&15)>10)invalid()}q+=count;(kind?ac:dc).add(id)}if(q!==end||n<20)invalid();continue}
  if(m===0xdd){if(n!==4)invalid();restart=u16(start);continue}
  if(m===0xc0||m===0xc1||m===0xc2){if(frame||n<11||b[start]!==8)invalid();const height=u16(start+1),width=u16(start+3),count=b[start+5];if(!height||!width||height*width>VIS_PIXEL_MAX||![1,3,4].includes(count)||n!==8+3*count)invalid();const components=new Map();let sampling=0;for(let j=0;j<count;j++){const q=start+6+3*j,id=b[q],hv=b[q+1],h=hv>>4,z=hv&15,qt=b[q+2];if(components.has(id)||h<1||h>4||z<1||z>4||qt>3)invalid();sampling+=h*z;components.set(id,{qt,levels:Array(64).fill(null)})}if(sampling>10)invalid();frame={width,height,progressive:m===0xc2,components};continue}
  if(m!==0xda||!frame||++scans>64||n<8)invalid();const count=b[start];if(count<1||count>frame.components.size||n!==6+2*count)invalid();
  const ss=b[end-3],se=b[end-2],ah=b[end-1]>>4,al=b[end-1]&15;
  if(!frame.progressive){if(ss!==0||se!==63||ah||al)invalid()}else if(ss>se||se>63||ss===0&&se!==0||ss>0&&count!==1||ah>13||al>13||ah&&ah!==al+1)invalid();
  const selected=new Set();for(let j=0;j<count;j++){const q=start+1+j*2,id=b[q],table=b[q+1],c=frame.components.get(id);if(!c||selected.has(id)||table>>4>3||(table&15)>3||!quant.has(c.qt))invalid();selected.add(id);if((!frame.progressive||ss===0&&!ah)&&!dc.has(table>>4)||(!frame.progressive||ss>0)&&!ac.has(table&15))invalid();for(let k=ss;k<=se;k++){if(ah?c.levels[k]!==ah:c.levels[k]!==null)invalid();c.levels[k]=al}}
  let entropy=0,rst=0,found=false;while(p<b.length){if(b[p]!==255){p++;entropy++;continue}const pos=p++;if(p>=b.length)invalid();while(p<b.length&&b[p]===255)p++;if(p>=b.length)invalid();const q=b[p];if(q===0){if(p!==pos+1)invalid();p++;entropy++;continue}if(q>=0xd0&&q<=0xd7){if(!restart||q!==0xd0+(rst++%8))invalid();p++;continue}p=pos;found=true;break}if(!found||!entropy)invalid();
 }
}
