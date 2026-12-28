// Safe, local-only GFM token rendering. Marked lexes; its HTML parser is never called.
(() => {
  'use strict';
  const element=(tag,cls)=>{const e=document.createElement(tag);if(cls)e.className=cls;return e};
  const text=(parent,value)=>parent.append(document.createTextNode(String(value??'')));
  const child=(parent,tag,cls)=>{const n=element(tag,cls);parent.append(n);return n};
  // Do not resolve relative or protocol-relative paths against the private app.
  // Explicit ordinary web links are user-clicked only; no preview, prefetch or remote media.
  function safeLink(raw){
    if(typeof raw!=='string'||!/^(?:https?):\/\//i.test(raw)||/[\u0000-\u0020\u007f]/.test(raw))return null;
    try{const u=new URL(raw);return ['https:','http:'].includes(u.protocol)&&u.hostname&&!u.username&&!u.password?u.href:null}catch{return null}
  }
  function checkbox(parent,checked){const n=child(parent,'input','md-task-check');n.type='checkbox';n.checked=!!checked;n.disabled=true;n.setAttribute('aria-label',checked?'Completed task (read only)':'Incomplete task (read only)')}
  const internalMarker=raw=>/^\s*<!-- workbench-request:[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12} -->\s*$/i.test(String(raw??''));
  function render(source){
    const original=String(source??''),host=element('div','markdown-body');
    let budget=20000;
    const spend=depth=>{if(depth>48||--budget<0)throw Error('Markdown nesting limit')};
    function inline(parent,tokens,depth=0){
      for(const t of tokens||[]){
        spend(depth);
        switch(t.type){
          case 'text': case 'escape':
            if(t.tokens?.length)inline(parent,t.tokens,depth+1);else text(parent,t.text??t.raw);break;
          case 'strong': case 'em': case 'del':
            inline(child(parent,t.type==='del'?'s':t.type),t.tokens||[{type:'text',text:t.text}],depth+1);break;
          case 'codespan':text(child(parent,'code'),t.text);break;
          case 'br':child(parent,'br');break;
          case 'link': {
            const url=safeLink(t.href);
            const node=child(parent,url?'a':'span',url?'md-link':'md-unsafe-link');
            if(url){node.href=url;node.target='_blank';node.rel='noopener noreferrer';if(t.title)node.title=String(t.title)}
            inline(node,t.tokens||[{type:'text',text:t.text||t.href}],depth+1);
            if(!url)node.title='Link not opened: unsupported or unsafe URL';
            break;
          }
          case 'image':{const n=child(parent,'span','md-image-placeholder');text(n,t.text?'[Image: '+t.text+' — not loaded]':'[Image — not loaded]');break}
          case 'checkbox':checkbox(parent,t.checked);break;
          case 'html':if(!internalMarker(t.raw??t.text))text(parent,t.raw??t.text);break;
          default:text(parent,t.raw??t.text);break;
        }
      }
    }
    function table(parent,t,depth){
      const box=child(parent,'div','md-table-scroll');box.tabIndex=0;box.setAttribute('role','region');box.setAttribute('aria-label','Scrollable Markdown table');
      const table=child(box,'table'),head=child(child(table,'thead'),'tr');
      function cell(row,c,i,isHead){spend(depth);const n=child(row,isHead?'th':'td');if(isHead)n.scope='col';const a=t.align?.[i];if(['left','center','right'].includes(a))n.style.textAlign=a;inline(n,c.tokens||[{type:'text',text:c.text}],depth+1)}
      t.header.forEach((c,i)=>cell(head,c,i,true));const body=child(table,'tbody');
      for(const source of t.rows||[]){const row=child(body,'tr');source.forEach((c,i)=>cell(row,c,i,false))}
    }
    function block(parent,tokens,depth=0,tight=false){
      for(const t of tokens||[]){
        spend(depth);
        switch(t.type){
          case 'space':break;
          case 'heading':inline(child(parent,'h'+Math.min(6,Math.max(3,Number(t.depth)+2))),t.tokens||[{type:'text',text:t.text}],depth+1);break;
          case 'paragraph':inline(child(parent,'p'),t.tokens||[{type:'text',text:t.text}],depth+1);break;
          case 'text':inline(tight?parent:child(parent,'p'),t.tokens||[{type:'text',text:t.text??t.raw}],depth+1);break;
          case 'blockquote':block(child(parent,'blockquote'),t.tokens,depth+1);break;
          case 'hr':child(parent,'hr');break;
          case 'code':{const p=child(parent,'pre','md-code-scroll');p.tabIndex=0;p.setAttribute('aria-label','Markdown code block');text(child(p,'code'),t.text);break}
          case 'list':{
            const ls=child(parent,t.ordered?'ol':'ul');if(t.ordered&&Number.isSafeInteger(t.start)&&t.start>0)ls.start=t.start;
            for(const item of t.items||[]){spend(depth);const li=child(ls,'li',item.task?'md-task-item':undefined);
              // Marked 18 emits a dedicated checkbox token for task items.
              block(li,item.tokens,depth+1,!item.loose);
            }break;
          }
          case 'checkbox':checkbox(parent,t.checked);break;
          case 'table':table(parent,t,depth+1);break;
          case 'html':if(!internalMarker(t.raw??t.text))text(child(parent,'pre','md-raw-html'),t.raw??t.text);break;
          case 'def':break;
          default:inline(parent,[t],depth+1);break;
        }
      }
    }
    try{
      if(!window.marked?.lexer)throw Error('Lexer unavailable');
      const rendered=element('div');
      block(rendered,window.marked.lexer(original,{...window.marked.defaults,gfm:true,breaks:false}));
      host.append(...rendered.childNodes);
    }catch{
      const warning=child(host,'p','meta');text(warning,'Formatted preview unavailable. Original text follows.');
      text(child(host,'pre','md-raw-html'),original);
    }
    return host
  }
  function copyButton(raw,label='Copy Markdown'){
    const holder=element('div','md-copy-row'),button=child(holder,'button','md-copy'),status=child(holder,'span','meta');
    button.type='button';text(button,label);status.setAttribute('role','status');
    button.onclick=async()=>{try{await navigator.clipboard.writeText(String(raw??''));status.textContent='Copied.'}catch{status.textContent='Clipboard unavailable.'}};
    return holder
  }
  function block(source,copy=false){
    const host=element('div','markdown-block');host.append(render(source));
    if(copy&&String(source??'').length)host.append(copyButton(source));
    return host;
  }
  function replace(target,source,copy=false){target.replaceChildren(block(source,copy))}
  window.WorkbenchMarkdown=Object.freeze({render,block,replace,copyButton})
})();
