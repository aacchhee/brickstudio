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
  return windowsRequest(raw);
};

// A Windows driver may outlive a socket timeout. Keep Check and the file
// menu usable. Never let a late connection enable Run or replace a new one.
let changingLink = false, listingDevices = false;
async function windowsRequest(raw) {
  const {method,lang} = JSON.parse(raw);
  const api = window.pywebview.api;
  const list = method === 'paired';
  if (!list && method !== 'connect' && method !== 'disconnect') return api.request(raw);
  const failure = list ? '{"bricks":[],"unavailable":true}' : '{"error":"linkTimeout"}';
  if (list ? listingDevices : changingLink) return failure;
  if (list) listingDevices = true;
  else changingLink = true;
  let timer, expired = false;
  const timeout = new Promise(resolve => {
    timer = setTimeout(() => { expired = true; resolve(failure); }, list ? 4000 : 15000);
  });
  async function attempt() {
    try {
      const response = await api.request(raw);
      if (expired && method === 'connect') await api.request(JSON.stringify({method:'disconnect',lang}));
      return response;
    } catch {
      return failure;
    } finally {
      clearTimeout(timer);
      if (list) listingDevices = false;
      else changingLink = false;
    }
  }
  return Promise.race([attempt(), timeout]);
}
