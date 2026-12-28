// Runs inside an opaque, script-only sandbox. Never put the downloaded
// document in the editor DOM or grant the reader access to native methods.
'use strict';
function installReader() {
  const drawings = () => document.querySelectorAll('img[data-missing]');
  const report = () => parent.postMessage({guide:'pictures',failed:!!drawings().length},'*');
  document.addEventListener('error',event=>{
    const img = event.target;
    if (img instanceof HTMLImageElement && img.src.startsWith('https://')) {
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
    if (event.source !== parent || !event.data?.retryPictures) return;
    for (const img of drawings()) img.src = img.src;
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
  const html = event.data.html || bundledReader;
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
