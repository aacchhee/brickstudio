// Runs inside an opaque, script-only sandbox. Never put the downloaded
// document in the editor DOM or grant the reader access to native methods.
'use strict';
function installReader() {
  // The opaque reader cannot open the editor's storage. Request only the
  // pictures it actually displays. A clone may be inserted before its source
  // image has loaded, so the path travels with the node.
  const base='https://aacchhee.github.io/brickstudio/editor/';
  const src=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src');
  const waiting=new Map();
  let edition=0;
  const lazy=new IntersectionObserver(entries=>{
    for (const {target,isIntersecting} of entries) if (isIntersecting) {
      lazy.unobserve(target);
      request(target,true);
    }
  },{rootMargin:'120px'});
  function request(img,visible=false) {
    const path=img.dataset.guidePicture;
    if (!path || !img.isConnected || img.hasAttribute('src')) return;
    if (img.loading==='lazy' && !visible) return lazy.observe(img);
    if (!waiting.has(path)) {
      waiting.set(path,new Set());
      parent.postMessage({guide:'picture',path,edition},'*');
    }
    waiting.get(path).add(img);
  }
  Object.defineProperty(HTMLImageElement.prototype,'src',{
    configurable:true,
    get() { return this.dataset.guidePicture ? base+this.dataset.guidePicture : src.get.call(this); },
    set(value) {
      const url=new URL(value,base).href;
      if (!url.startsWith(base+'illustrations/')) {
        delete this.dataset.guidePicture;
        return src.set.call(this,value);
      }
      this.removeAttribute('src');
      this.dataset.guidePicture=url.slice(base.length);
      request(this);
    }
  });
  new MutationObserver(records=>{
    for (const record of records) for (const node of record.addedNodes) {
      if (node.nodeType!==1) continue;
      if (node instanceof HTMLImageElement) request(node);
      node.querySelectorAll('img[data-guide-picture]').forEach(img=>request(img));
    }
  }).observe(document,{subtree:true,childList:true});
  window.addEventListener('message',event=>{
    if (event.source!==parent || event.data?.guide!=='picture') return;
    const {path,blob,edition:sent}=event.data;
    if (sent!==edition) return;
    const targets=waiting.get(path);
    if (!targets) return;
    waiting.delete(path);
    function show(value) {
      if (sent!==edition) return;
      for (const img of targets) if (img.dataset.guidePicture===path) src.set.call(img,value);
    }
    if (!blob) return show(base+path);
    const reader=new FileReader();
    reader.onload=()=>show(reader.result);
    reader.onerror=()=>show(base+path);
    reader.readAsDataURL(blob);
  });
  // Size the main drawing inside this frame. Translated captions and the
  // sticky step controls can occupy more room than the page's height estimate.
  document.addEventListener('DOMContentLoaded',()=>{
    // Overview readers size their own drawings, including photo pages.
    if (document.getElementById('startBuild')) return;
    const drawings=document.getElementById('drawings');
    const bar=document.querySelector('#workshop .stepBar');
    if (!drawings || !bar) return;
    let frame;
    function schedule() {
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(()=>{
        const lead=drawings.querySelector('.lead');
        const plate=lead?.querySelector(':scope > .plate,:scope > .panes');
        if (!plate || !plate.offsetWidth || !bar.offsetHeight) return;
        const box=lead.getBoundingClientRect(), picture=plate.getBoundingClientRect();
        const scale=box.width/lead.offsetWidth;
        const top=Math.max(0,box.top+scrollY);
        const room=innerHeight-bar.getBoundingClientRect().height-top-8;
        const height=Math.floor((room-(box.height-picture.height))/scale);
        // On very short screens retain a readable drawing and allow scrolling.
        const value=Math.max(150,height)+'px';
        if (lead.style.getPropertyValue('--lead')!==value) lead.style.setProperty('--lead',value);
      });
    }
    const observer=new ResizeObserver(schedule);
    for (const control of [bar, document.querySelector('header'), document.getElementById('guideNav'),
      document.getElementById('chapters'), document.getElementById('intro')]) if (control) observer.observe(control);
    new MutationObserver(schedule).observe(drawings,{childList:true});
    window.addEventListener('resize',schedule);
    schedule();
  });
  const drawings = () => document.querySelectorAll('img[data-missing]');
  const report = () => parent.postMessage({guide:'pictures',failed:!!drawings().length},'*');
  document.addEventListener('error',event=>{
    const img = event.target;
    if (img instanceof HTMLImageElement && img.src.startsWith('https://')) {
      // Keep the original node and URL for Retry pictures. The standalone
      // reader otherwise replaces failed drawings with a text placeholder.
      if (img.closest('#drawings')) event.stopPropagation();
      img.dataset.missing = '';
      report();
    }
  },true);
  document.addEventListener('load',event=>{
    const img = event.target;
    if (img instanceof HTMLImageElement && img.hasAttribute('data-missing')) {
      delete img.dataset.missing;
      report();
    }
  },true);
  window.addEventListener('message',event=>{
    if (event.source!==parent) return;
    if (event.data?.refreshPictures) {
      // Discard late replies from the previous picture set. Keep the current
      // step and zoom even if a drawing changed under the same URL.
      edition++;
      waiting.clear();
      for (const img of document.querySelectorAll('img[data-guide-picture]')) img.src=img.src;
    }
    if (!event.data?.retryPictures && !event.data?.refreshPictures) return;
    for (const img of drawings()) {
      img.loading='eager';
      img.src=img.src;
    }
    report();
  });
  document.addEventListener('click',event=>{
    const link = event.target.closest('a[href]');
    if (!link || link.protocol !== 'https:') return;
    event.preventDefault();
    if (event.isTrusted) parent.postMessage({guide:'link',href:link.href},'*');
  },true);
}
window.addEventListener('message',function receive(event) {
  if (event.source !== parent || !Object.hasOwn(event.data || {},'html')) return;
  window.removeEventListener('message',receive);
  const html = event.data.html;
  const base = 'https://aacchhee.github.io/brickstudio/editor/';
  const head = '<meta name="referrer" content="no-referrer">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data: blob: '+base+
    '; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; base-uri '+base+'; form-action \'none\'">'+
    '<base href="'+base+'"><style>#back{display:none!important}</style>'+
    '<script>('+installReader.toString()+')()<\/script>';
  document.open();
  document.write(html.replace(/<head(\s[^>]*)?>/i,tag=>tag+head));
  document.close();
});
parent.postMessage({guide:'load'},'*');
