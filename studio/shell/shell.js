// Only the packaged editor loads this file. The website owns its own guide tab.
'use strict';
if (location.search === '?android') {
  // Android transfers one private port to the top-level editor. A JavaScript
  // interface would also give online content access to files and Bluetooth.
  const channel = new Promise(resolve => {
    function receive(event) {
      if (event.source || event.data !== 'studio-port' || !event.ports.length) return;
      window.removeEventListener('message',receive);
      resolve(event.ports[0]);
    }
    window.addEventListener('message',receive);
  });
  window.mobile = {request(id,raw) {
    channel.then(port => port.postMessage(id+'\n'+raw));
  }};
}

// The WebAssembly compiler owns all lesson operations. The OS supplies the
// file picker and the brick connection. Stop never queues behind the worker.
window.studioHost = raw => {
  if (window.mobile) return new Promise(resolve => {
    requests.set(++ticket, resolve);
    window.mobile.request(ticket, raw);
  });
  return window.pywebview.api.request(raw);
};
