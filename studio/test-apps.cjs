// Playwright matrix for the packaged editor with in-memory OS and EV3 boundaries.
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const {createInterface} = require('node:readline');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');
const YAML = require('yaml');
const typePython = require('./type-python.cjs');

const editorUrl = pathToFileURL(path.join(__dirname, 'dist/native-editor/index.html')).href;
const python = process.env.STUDIO_PYTHON || process.env.PYTHON || [
  path.join(__dirname, '../.venv/Scripts/python.exe'),
  path.join(__dirname, '../.venv/bin/python')
].find(file => fs.existsSync(file)) || (process.platform === 'win32' ? 'python' : 'python3');
const packs = Object.fromEntries(['en', 'nb', 'de', 'ru'].map(lang => [
  lang, YAML.parse(fs.readFileSync(path.join(__dirname, 'locales', lang + '.yml'), 'utf8'))
]));
const windows = scale => ({platform:'windows', layout:scale * 100 + '% DPI', deviceScaleFactor:scale,
  viewport:{width:1440 / scale, height:960 / scale}});
const phone = {platform:'android', layout:'phone', viewport:{width:390, height:844}, deviceScaleFactor:2.75};
const tablet = {platform:'android', layout:'tablet', viewport:{width:800, height:1000}, deviceScaleFactor:2};
// Each screen and each language at least once. With --all every pair of them.
const pairs = process.argv.includes('--all') ?
  [phone, tablet, windows(1), windows(1.5), windows(2)].flatMap(profile => Object.keys(packs).map(lang => [profile, lang])) :
  [[phone, 'en'], [phone, 'ru'], [tablet, 'de'], [windows(1), 'en'], [windows(1.5), 'nb'], [windows(2), 'de']];
const cases = pairs.map(([profile, lang]) => ({profile, lang, name:profile.platform + ' ' + profile.layout + ' ' + lang}));
const recordingData = 'elapsed_ms,p1_pressed\n0,0\n50,1\n';
const recording = 'R261228100000.csv';

function host(platform) {
  const child = spawn(python, ['-u', path.join(__dirname, '../tests/app_bridge.py')], {
    cwd:path.join(__dirname, '..'), stdio:['pipe', 'pipe', 'inherit'],
    env:{...process.env, PYTHONIOENCODING:'utf-8'}
  });
  const waiting = new Map();
  const requests = [];
  let nextId = 0, failed;
  function fail(error) {
    failed = error;
    for (const pending of waiting.values()) pending.error(error);
    waiting.clear();
  }
  createInterface({input:child.stdout}).on('line', line => {
    try {
      const answer = JSON.parse(line);
      const call = waiting.get(answer.id);
      assert.ok(call, 'Unexpected fixture response');
      waiting.delete(answer.id);
      if (answer.failure) call.error(Error(answer.failure));
      else call.done(answer);
    } catch (error) { fail(error); }
  });
  const exited = new Promise(resolve => child.once('close', resolve));
  child.on('error', fail);
  child.on('exit', code => fail(Error('Python bridge fixture exited with ' + code)));
  child.stdin.on('error', fail);
  return {
    requests,
    scenario:'connected',
    call(request, scenario) {
      if (failed) return Promise.reject(failed);
      const id = ++nextId;
      const entry = {request};
      requests.push(entry);
      return new Promise((resolve, reject) => {
        waiting.set(id, {done:answer => {
          Object.assign(entry, answer);
          resolve(JSON.stringify(answer.result));
        }, error:reject});
        child.stdin.write(JSON.stringify({id, platform, request, scenario}) + '\n');
      });
    },
    async close() {
      child.stdin.end();
      await exited;
    }
  };
}

async function runCase(browser, profile, lang) {
  const {platform, viewport, deviceScaleFactor} = profile;
  const android = platform === 'android';
  const context = await browser.newContext({
    viewport, deviceScaleFactor, isMobile:android, hasTouch:android, offline:true
  });
  const page = await context.newPage();
  const bridge = host(platform);
  page.setDefaultTimeout(20000);
  const browserErrors = [];
  const network = [];
  const site = 'https://aacchhee.github.io/brickstudio/editor/';
  const live = lang === 'en';
  let pictures = false, revision = 1, captureName = recording;
  const refreshes = [];
  let drawings = 0;
  page.on('pageerror', error => browserErrors.push(error.message));
  // The editor checks its runtime manifest and revalidates the reader. Simulate a new website revision,
  // an offline launch, failed images and subsequent recovery without live traffic.
  await context.route(/^https?:/, route => {
    const url = route.request().url();
    if (url === 'https://aacchhee.github.io/brickstudio/app-v1/manifest.json') return route.abort();
    if (url === site+'build.html') {
      refreshes.push(route.request().method());
      if (!revision) return route.abort();
      const headers = {'Access-Control-Allow-Origin':'*',
        'Last-Modified':new Date(Date.UTC(2090,0,revision)).toUTCString()};
      if (route.request().method() === 'HEAD') return route.fulfill({headers,status:200});
      if (revision === 3) return route.fulfill({headers,contentType:'text/html',
        body:'<head></head><div id="library"></div><div id="guideNav"></div>'});
      if (live) {
        const html = fs.readFileSync(path.join(__dirname,'dist/editor/build.html'),'utf8');
        return route.fulfill({body:html.replace('<head>', '<head data-revision="'+revision+'"><meta name="updated">'),
          contentType:'text/html',headers});
      }
    } else if (url.startsWith(site+'illustrations/')) {
      ++drawings;
      if (pictures) return route.fulfill({path:path.join(__dirname,'dist/editor',url.slice(site.length))});
    } else network.push(url);
    return route.abort();
  });
  let holdListing, holdPairing, heldReply, delayedLink, stillRunning=false;
  await page.exposeFunction('workerResult',async (request,result)=>{
    bridge.requests.push({request,result,worker:true});
    if (request.method === heldReply?.method) await heldReply.wait;
  });
  await page.exposeFunction('nativeCall', async raw => {
    const request = JSON.parse(raw);
    assert.ok(!['init','compile','convert','wrap','unwrap','simulate','check','practice','problems'].includes(request.method));
    if (['play','direct','upload'].includes(request.method)) assert.equal(request.compiled.version,3);
    if (stillRunning && (request.method==='runs' || (request.method==='play' && request.capture && captureName===null))) {
      if (request.method===heldReply?.method) await heldReply.wait;
      return JSON.stringify({error:'user program already active'});
    }
    if (request.method==='play' && request.capture?.only) {
      assert.equal(request.compiled.mask,0);
      assert.ok(request.compiled.recording);
      const bytes=Buffer.from(request.compiled.image,'base64');
      assert.ok(bytes.includes(Buffer.from('elapsed_ms,B_deg')));
      return JSON.stringify({running:stillRunning,recording:captureName});
    }
    if (request.method==='open' && bridge.scenario==='notPython')
      return JSON.stringify({name:'Stop.py',source:'\uFEFF\n<!DOCTYPE html><html>Web page</html>'});
    if (request.method === 'paired' && holdListing) await holdListing;
    if (request.method === 'connect' && holdPairing) await holdPairing;
    const result = await bridge.call(request, bridge.scenario);
    if (stillRunning && request.method==='play') {
      assert.ok(JSON.parse(result).size>0);
      return JSON.stringify({...JSON.parse(result),running:true});
    }
    if (request.method === 'guideLink' && delayedLink) {
      await delayedLink;
      return JSON.stringify({error:'problem'});
    }
    if (request.method === heldReply?.method) await heldReply.wait;
    return result;
  });
  await page.addInitScript(android => {
    if (android) window.mobile = {request(id, raw) {
      window.nativeCall(raw).then(response => window.complete(id, response));
    }};
    else window.pywebview = {api:{request:window.nativeCall}};
  }, android);
  const locator = id => page.locator('#' + id);
  const ui = (key, values = {}) => packs[lang].ui[key].replace(/\{(\w+)\}/g,
    (match, name) => Object.hasOwn(values, name) ? String(values[name]) : match);
  const requests = method => bridge.requests.filter(entry => entry.request.method === method);
  const settled = () => page.waitForFunction(() => !busy && !stopping);
  const visible = async id => {
    const control = locator(id);
    if (!(await control.isVisible())) await locator('menu').click();
    await control.waitFor();
    return control;
  };
  const click = async id => {
    await (await visible(id)).click();
    await settled();
  };
  const footer = async text => {
    const bar=page.locator('footer');
    assert.equal(await bar.innerText(), text);
    assert.ok(await bar.evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight+1));
  };
  const compiled = async () => assert.equal(
    (await page.locator('footer').innerText()).replace(/[0-9]+(?=[^0-9]*$)/,'0'), ui('compiled', {size:0}));
  const layout = async () => {
    await page.waitForFunction(() => {
      const header = document.querySelector('header');
      const row = header.getBoundingClientRect();
      return header.scrollWidth <= header.clientWidth + 1 &&
        ['connect', 'play', 'simulate', 'compile', 'stopRobot'].every(id => {
          const rect = document.getElementById(id).getBoundingClientRect();
          return rect.width > 0 && rect.left >= row.left && rect.right <= row.right + 1 &&
            rect.top >= row.top && rect.bottom <= row.bottom + 1;
        });
    });
  };
  const connect = async ({cancel = false, fromRun = false, address = 'AABBCCDDEEFF'} = {}) => {
    await locator(fromRun ? 'play' : 'connect').click();
    if (!android) {
      await locator('pair').waitFor();
      if (cancel) await page.locator('#pair [value=cancel]').click();
      else {
        if (fromRun || bridge.scenario==='noBluetooth') {
          if (!await locator('manualPair').evaluate(el=>el.open)) await page.locator('#manualPair summary').click();
          await locator('address').fill(address);
          if (fromRun) {
            await locator('address').press('Enter');
            await locator('pair').waitFor({state:'hidden'});
          }
          else await page.locator('#pair [value=ok]').click();
        } else {
          const mac=address.match(/../g).join(':');
          await locator('pairedBricks').selectOption(mac);
          await page.locator('#pair [value=ok]').click();
        }
      }
    }
    await settled();
  };
  const disconnected = async () => {
    assert.equal(await locator('connect').getAttribute('aria-label'), ui('connect'));
    assert.deepEqual(await page.locator('[data-robot]:disabled').evaluateAll(buttons =>
      buttons.map(button => button.id).sort()), ['direct', 'stopRecording', 'stopRobot', 'upload']);
    assert.equal(await locator('physical').isVisible(), false);
  };
  const simulate = async () => {
    await click('simulate');
    const eventLog = await locator('events').innerText();
    for (const tone of [523, 784]) assert.ok(eventLog.includes(tone + ' ' + ui('hz')), eventLog);
    await page.waitForFunction(() => !playing);
    if (await locator('close').isVisible()) await click('close');
  };
  const waitForRequest = async (method, completed, after=0) => {
    const expires = Date.now() + 20000;
    while (Date.now() < expires) {
      const entry = requests(method).slice(after).at(-1);
      if (entry && Object.hasOwn(entry, 'result') === completed) return entry;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    throw Error('Timed out waiting for ' + method + ' bridge request');
  };

  // Let the OS finish the request but hold back its reply until Stop has failed.
  const refusedStopDuring = async (method, control) => {
    const recording = !['simulate','wrap'].includes(method);
    const before = requests(method).length;
    let finish;
    heldReply = {method, wait:new Promise(resolve => { finish = resolve; })};
    try {
      await control.click();
      await waitForRequest(method, true, before);
      bridge.scenario = 'refused';
      await locator(recording ? 'stopRecording' : 'stopRobot').click();
      await page.waitForFunction(() => !stopping && connected !== null);
      await footer(ui('stopFailed'));
    } finally {
      finish();
      heldReply = null;
      bridge.scenario = 'connected';
    }
    await settled();
    await footer(ui('stopFailed'));
    if (recording) assert.equal(await locator('dataMessage').innerText(), ui('stopFailed'));
  };

  try {
    await page.goto(editorUrl);
    await page.waitForSelector('html[data-engine=wasm] #play:enabled',{timeout:45000});
    await page.evaluate(()=>{
      const request=studioCore.request;
      studioCore.request=async raw=>{
        const result=await request(raw);
        const req=JSON.parse(raw);
        if (['compile','simulate','wrap'].includes(req.method)) await window.workerResult(req,JSON.parse(result));
        return result;
      };
    });
    await click('palette');
    assert.equal(await page.locator('.blocklyToolbox').isVisible(), false);
    const language = await visible('language');
    await language.selectOption(lang);
    await page.waitForFunction(lang => document.documentElement.lang === lang, lang);
    await settled();
    assert.equal(await locator('palette').textContent(), ui('showList'));
    assert.equal(await page.locator('.blocklyToolbox').isVisible(), false);
    await click('palette');
    assert.ok(await page.locator('.blocklyToolbox').isVisible());
    assert.equal(await locator('palette').textContent(), ui('hideList'));
    assert.equal(await page.evaluate(() => devicePixelRatio), deviceScaleFactor);
    assert.equal(await locator('play').getAttribute('aria-label'), ui('play'));
    assert.equal(await locator('simulate').getAttribute('aria-label'), ui('simulate'));
    assert.ok((await locator('canvas').textContent()).replaceAll('\u00a0', ' ').includes(packs[lang].blocks.start));
    await layout();
    await disconnected();

    await click('compile');
    await compiled();
    await simulate();
    assert.ok(requests('compile').at(-1).request.program);
    assert.ok(requests('simulate').at(-1).request.program);
    await click('save');
    await footer(ui('saved'));
    const blocksFile = requests('export').at(-1).file;
    assert.match(blocksFile, /^from studio import classroom[^]*robot\.beep\(523,/);
    await click('open');
    await footer(ui('opened'));
    assert.equal(await locator('python').getAttribute('aria-pressed'), 'true');
    const initial = await locator('code').inputValue();
    const beforeInvalid=await page.evaluate(()=>JSON.stringify(files.snapshot()));
    bridge.scenario='notPython';
    await click('open');
    await footer(ui('notPython'));
    assert.ok(await locator('warning').isVisible());
    assert.equal(await locator('code').inputValue(),initial);
    assert.equal(await page.evaluate(()=>JSON.stringify(files.snapshot())),beforeInvalid);
    await page.locator('#warning button.close').click();
    bridge.scenario='connected';
    assert.match(initial, /^robot\.volume\(20\)\n/);
    await click('compile');
    await compiled();
    await simulate();
    assert.equal(requests('compile').at(-1).request.source, initial);
    assert.equal(requests('simulate').at(-1).request.source, initial);
    const moves = "robot.note('E4', 0.25)\nrobot.drive_until(robot.pressed(1), 0, 25)\nrobot.motor_until('A', robot.pressed(1), 25)\n";
    await typePython(page,moves);
    await click('blocks');
    await click('compile');
    assert.equal(requests('compile').at(-1).result.mask,7);
    await click('save');
    const newLesson=requests('export').at(-1).file;
    for (const method of ['note','drive_until','motor_until']) assert.ok(newLesson.includes('robot.'+method+'('));
    await click('open');
    await footer(ui('opened'));
    assert.equal(await locator('code').inputValue(),moves);
    await click('blocks');
    await click('python');
    assert.equal(await locator('code').inputValue(),moves);
    const annotated = '# Føler · Датчик · Gerät\n' + initial;
    await typePython(page, annotated);
    await click('save');
    const pythonFile = requests('export').at(-1).file;
    assert.match(pythonFile, /\n    # Føler · Датчик · Gerät\n/);
    await click('open');
    assert.equal(await locator('code').inputValue(), annotated);
    await click('blocks');
    await click('save');
    assert.equal(requests('export').at(-1).file, pythonFile);

    assert.deepEqual(refreshes,['GET']);
    assert.equal(drawings, 0);
    const beforeGuide = await page.evaluate(()=>JSON.stringify(editor.read()));
    await click('guides');
    // A cached reader can take a full startup and fallback cycle on slow devices.
    const waitForReader=()=>page.waitForFunction(() => $('book')?.open &&
      $('book').dataset.ready === 'true', null, {timeout:45000});
    await waitForReader();
    const reader = page.frameLocator('#book iframe');
    assert.equal(await reader.locator('meta[name=updated]').count(), live ? 1 : 0);
    assert.equal(await reader.locator('#lang').inputValue(), lang);
    assert.equal(await reader.locator('body').evaluate(()=>{
      try { return !!parent.document; } catch { return false; }
    }), false);
    assert.equal(context.pages().length, 1);
    assert.equal(requests('guideLink').length, 0);
    await reader.locator('[data-id=discovery]').first().dispatchEvent('click');
    const startBuild=reader.locator('#startBuild');
    await startBuild.waitFor({state:'visible'});
    assert.equal(await page.locator('#book>p').evaluate(el=>getComputedStyle(el).position),'absolute');
    if (profile.layout==='phone' && lang==='en') {
      // An offline overview must retain its photo node so reconnect can retry
      // in place without changing the language, robot or selected step.
      const portrait=reader.locator('#portrait img');
      await portrait.scrollIntoViewIfNeeded();
      await reader.locator('#portrait img[data-missing]').waitFor({state:'attached'});
      pictures=true;
      await locator('retryDrawings').click();
      await reader.locator('#portrait img[data-missing]').waitFor({state:'detached'});
      assert.ok(await portrait.evaluate(img=>img.complete && img.naturalWidth>0));
      pictures=false;
    }
    await startBuild.click();
    await reader.locator('#stepNumber').waitFor({state:'visible'});
    assert.deepEqual(await reader.locator('body').evaluate(()=>{
      const img=new Image();
      img.src='illustrations/pending.png';
      const printButtons=['printStep','printPage'].map(id=>getComputedStyle(document.getElementById(id)).display);
      let prints=0;
      const original=window.print;
      window.print=()=>prints++;
      try {
        for (const key of ['ctrlKey','metaKey']) document.dispatchEvent(
          new KeyboardEvent('keydown',{code:'KeyP',[key]:true,cancelable:true}));
      } finally { window.print=original; }
      return [img.complete,...printButtons,prints];
    }),[false,'none','none',0]);
    const stepNumber=reader.locator('#stepNumber');
    const initialStep=await stepNumber.inputValue();
    await reader.locator('#stepNext').click();
    const selectedStep=await stepNumber.inputValue();
    assert.notEqual(selectedStep,initialStep);
    await reader.locator('#detail img[data-missing]').first().waitFor({state:'attached'});
    pictures = true;
    await locator('retryDrawings').click();
    await reader.locator('#detail img[data-missing]').first().waitFor({state:'detached'});
    assert.ok(drawings > 0);
    if (profile.layout==='tablet') {
      for (const size of [{width:1120,height:800},{width:1024,height:600},viewport]) {
        await page.setViewportSize(size);
        const drawing=reader.locator('#drawings .lead .plate').first();
        await drawing.waitFor();
        const fits=await drawing.evaluate(async element=>{
          for (let attempt=0;attempt<40;attempt++) {
            await new Promise(next=>setTimeout(next,50));
            const r=element.getBoundingClientRect(), bar=document.querySelector('#workshop .stepBar').getBoundingClientRect();
            if (r.top>=0 && r.height>130 && r.bottom<=bar.top && r.left>=0 && r.right<=innerWidth) return true;
          }
          return false;
        });
        assert.ok(fits,'Guide behind step controls at '+size.width+' in '+lang);
      }
    }
    const checkScroll=profile.layout==='150% DPI';
    const stepScroll=()=>reader.locator('body').evaluate(()=>scrollY);
    if (checkScroll) await reader.locator('body').evaluate(()=>scrollTo(0,60));
    const offset=checkScroll ? await stepScroll() : 0;
    if (checkScroll) assert.ok(offset>0,'Guide must be scrolled before switching');
    await locator('guideEditor').click();
    await locator('book').waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>JSON.stringify(editor.read())),beforeGuide);
    await click('guides');
    assert.equal(await stepNumber.inputValue(),selectedStep);
    if (checkScroll) assert.equal(await stepScroll(),offset,'Guide lost its scroll position');
    if (live) {
      await reader.locator('#lang').selectOption('nb');
      await page.waitForFunction(()=>language==='nb' && !busy);
      assert.equal(await locator('guideEditor').innerText(),'← Redigering');
      await reader.locator('#lang').selectOption('en');
      await page.waitForFunction(()=>language==='en' && !busy);
      assert.equal(await stepNumber.inputValue(),selectedStep);
    }
    await reader.locator('#list').click();
    await reader.locator('#moreRobots').click();
    const {url} = await waitForRequest('guideLink',true);
    assert.equal(url,site+'proprietary.html?lang='+lang);
    await locator('guideEditor').click();
    assert.deepEqual(refreshes,['GET']);

    assert.equal(await page.evaluate(() => typeof AIFeedback), 'undefined');
    await click('ai');
    const ai = page.locator('#ai-feedback-settings[open]');
    await ai.waitFor();
    assert.ok((await ai.innerText()).includes(ui('aiSettings')));
    await page.keyboard.press('Escape');
    await ai.waitFor({state:'hidden'});
    await click('python');
    await typePython(page, 'robot.wiat(1)');
    await page.waitForSelector('#problems:not([hidden]) .bar');
    await page.locator('#problems .bar').click();
    const ask = page.locator('#problems .ask');
    assert.equal(await ask.innerText(), ui('askAI'));
    await ask.click();
    await ai.waitFor();
    await ai.locator('select').filter({has:page.locator('option[value="copy"]')}).selectOption('copy');
    await ai.locator('.ai-feedback-settings-grid > button').last().click();
    await ai.waitFor({state:'hidden'});
    await ask.click();
    await page.locator('#problems .ai-feedback-prompt').waitFor();
    await typePython(page, initial);
    await click('blocks');
    const setTone = value => page.evaluate(value => {
      editor.workspace.getBlocksByType('ev_beep')[0].getInputTargetBlock('A0').setFieldValue(value, 'VALUE');
    }, value);
    await setTone(120);
    await click('compile');
    const blockAsk = page.locator('#warning .ask');
    assert.equal(await blockAsk.innerText(), ui('askAI'));
    await blockAsk.click();
    const blockPrompt = page.locator('#warning .ai-feedback-prompt');
    await blockPrompt.waitFor();
    assert.doesNotMatch(await blockPrompt.textContent(), /robot\.beep/);
    await page.locator('#warning .close').click();
    await setTone(523);

    await click('mapPorts');
    await locator('wiringDialog').waitFor();
    assert.ok(await locator('scanPorts').isDisabled());
    await locator('wireModel').selectOption('discovery');
    const places = page.locator('#wireFields select');
    await locator('useGuide').click();
    assert.ok((await places.evaluateAll(items => items.map(item => item.value))).includes(''));
    await locator('closeWiring').click();

    if (!android) {
      await connect({cancel:true});
      assert.equal(requests('connect').length, 0);
      await disconnected();
    }
    bridge.scenario = 'noBluetooth';
    await connect();
    await footer(ui(android ? 'pairFirst' : 'portOpenFailed'));
    await disconnected();
    if (android) {
      bridge.scenario = 'denied';
      await connect();
      await footer(ui('allow'));
      await disconnected();
    }
    bridge.scenario = 'wrongBrick';
    await connect();
    await footer(ui('noBatteryReply'));
    await disconnected();
    assert.equal(requests('play').length, 0);

    bridge.scenario = 'connected';
    await connect({fromRun:true});
    await footer(ui('battery'));
    assert.equal(requests('play').length, 0, 'Connecting from Run only connects');
    assert.match(await locator('connect').getAttribute('aria-label'), /93/);
    assert.ok(await locator('stopRobot').isEnabled());
    if (!android) {
      await connect({cancel:true});
      assert.ok(await locator('stopRobot').isEnabled());
      await locator('connect').click();
      assert.equal(await locator('pairedBricks').inputValue(),'AA:BB:CC:DD:EE:FF');
      assert.equal(await page.locator('#pairedBricks option').count(),2);
      const priorCount=requests('connect').length;
      let releaseList;
      holdListing=new Promise(resolve=>{releaseList=resolve;});
      try {
        await page.locator('#manualPair summary').click();
        await locator('address').fill('001653000000');
        await locator('refreshBricks').click();
        assert.ok(await locator('address').isDisabled());
        assert.ok(await locator('pairedBricks').isDisabled());
        assert.ok(await page.locator('#pair [value=ok]').isDisabled());
        await page.evaluate(()=>$('pair').querySelector('form').requestSubmit());
        assert.ok(await locator('pair').isVisible());
      } finally {
        releaseList();
        holdListing=null;
      }
      await page.waitForFunction(()=>!$('refreshBricks').disabled);
      assert.equal(requests('connect').length, priorCount);
      await page.locator('#pair [value=disconnect]').click();
      await settled();
      await footer(ui('disconnected'));
      await disconnected();
      // Model Windows holding on to a completed request past the deadline.
      // A late reply must be disconnected before another attempt is accepted.
      if (lang==='en' && deviceScaleFactor===1) {
        const releases=requests('disconnect').length;
        let finish;
        holdPairing = new Promise(resolve => { finish=resolve; });
        await page.evaluate(()=>{
          const original=window.setTimeout;
          window.setTimeout=(fn,ms,...args)=>original(fn,ms===15000?120:ms,...args);
          window.resetTimeout=()=>{ window.setTimeout=original; };
        });
        try {
          await connect();
          await footer(ui('linkTimeout'));
          assert.ok((await locator('warning').innerText()).includes(ui('linkTimeout')));
          await disconnected();
          await click('compile');
          assert.ok(requests('compile').at(-1).result.size>0);
          await connect();
          await footer(ui('linkTimeout'));
        } finally {
          await page.evaluate(()=>window.resetTimeout());
          holdPairing=null;
          finish();
        }
        await waitForRequest('disconnect',true,releases);
        await disconnected();
        assert.equal(requests('play').length,0);
      }
      await connect();
      await footer(ui('battery'));
    }
    await click('guides');
    assert.ok(await locator('guideStop').isVisible());
    await locator('guideEditor').click();
    assert.match(await locator('connect').getAttribute('aria-label'), /93/);
    await layout();
    if (android && viewport.width === 390) {
      for (const width of [320, 341, 350, 390]) {
        await page.setViewportSize({width, height:viewport.height});
        await page.waitForFunction(w => innerWidth === w, width);
        await layout();
      }
    }
    for (const zoom of ['150%', '300%', '100%']) {
      await page.evaluate(zoom => {
        if (zoom === '100%') $('scale').click();
        else for (let i=0; i<6 && $('scale').textContent !== zoom; ++i) $('larger').click();
      }, zoom);
      assert.equal(await locator('scale').innerText(), zoom);
      await layout();
    }
    await (await visible('direct')).click();
    await bridge.call({method:'waitMonitor'}, bridge.scenario);
    await click('stopRobot');
    await footer(ui('directStopped'));
    assert.equal(requests('direct').at(-1).result.stopped, true);
    assert.equal(requests('stop').length, 0);
    await click('play');
    await footer(ui('played'));
    assert.ok(requests('play').at(-1).request.program);
    assert.ok(requests('play').at(-1).result.size > 0);
    await click('guides');
    await click('guideStop');
    assert.equal(await locator('book').isVisible(),false);
    await footer(ui('noLesson'));
    assert.equal(requests('stop').at(-1).result.stopped, false);

    for (const failure of ['refused','wrongBrick']) {
      const before = requests('stop').length;
      bridge.scenario = failure;
      let release, failLink;
      delayedLink = new Promise(resolve=>{failLink=resolve;});
      heldReply = {method:'stop',wait:new Promise(resolve=>{release=resolve;})};
      try {
        await click('guides');
        const links = requests('guideLink').length;
        // The first visit above checks the pointer. On reopening the guide
        // exercise keyboard activation independently of scroll restoration.
        await reader.locator('#moreRobots').press('Enter');
        await waitForRequest('guideLink',true,links);
        await locator('guideStop').click();
        await waitForRequest('stop',true,before);
        await page.evaluate(()=>{
          for (const id of ['guides','mapPorts','mapPhysicalPorts','ai']) $(id).click();
        });
        assert.ok(await page.evaluate(()=>stopping && $('tools').inert && $('workbench').inert &&
          !document.querySelector('dialog[open]')));
      } finally {
        release();
        heldReply = null;
      }
      await settled();
      failLink();
      delayedLink = null;
      await page.waitForFunction(()=>!requests.size);
      assert.ok(await page.evaluate(()=>!$('tools').inert && !$('workbench').inert &&
        !document.querySelector('dialog[open]')));
      if (failure === 'refused') {
        await footer(ui('stopFailed'));
        assert.ok(await locator('stopRobot').isEnabled());
      } else {
        await footer(ui('interrupted'));
        await disconnected();
        bridge.scenario = 'connected';
        await connect();
      }
    }

    await click('mapPorts');
    await locator('scanPorts').click();
    await settled();
    assert.equal(await locator('wireScanInfo').innerText(), ui('wireScan'));
    assert.equal(await locator('wireSockets').isVisible(), true);
    const motors = page.locator('#wireFields select').filter({has:page.locator('option[value="A"]')});
    assert.ok(await motors.count() >= 2);
    await motors.nth(0).selectOption('B');
    await motors.nth(1).selectOption('B');
    assert.ok((await locator('wireStatus').innerText()).includes(ui('wireConflict', {port:'B'})));
    await locator('closeWiring').click();

    const lessonName = requests('export').at(-1).request.name;
    await refusedStopDuring('ports', await visible('recordings'));
    await locator('closeData').click();
    await click('recordings');
    assert.ok(await locator('dataDialog').isVisible());
    await refusedStopDuring('runs', locator('refreshData'));
    await click('refreshData');
    const saveCsv = page.locator('#savedRuns button:enabled');
    const partialCsv = page.locator('#savedRuns button:disabled');
    assert.equal(await saveCsv.innerText(), ui('captureSave'));
    assert.equal(await partialCsv.innerText(), ui('capturePartial'));
    await refusedStopDuring('csv', saveCsv);
    assert.equal(requests('exportCsv').length, 0);
    await refusedStopDuring('exportCsv', saveCsv);
    await saveCsv.click();
    await settled();
    assert.equal(await locator('dataMessage').innerText(), ui('captureCopy', {rows:2}));
    assert.equal(requests('exportCsv').at(-1).request.name, recording);
    assert.equal(requests('exportCsv').at(-1).file, recordingData);
    const beforeRecording=await page.evaluate(()=>JSON.stringify(files.snapshot()));
    await page.locator('#channels select[name="B"]').selectOption('degrees');
    stillRunning=true;
    await click('sampleData');
    const signals=ui('captureSignals')+' '+ui('captureRefresh')+' · '+recording;
    await footer(signals);
    assert.equal(await locator('dataMessage').innerText(),signals);
    assert.ok(await locator('stopRecording').isEnabled());
    assert.ok(await locator('stopRecording').evaluate(button=>{
      const b=button.getBoundingClientRect(), dialog=button.closest('dialog').getBoundingClientRect();
      return b.top>=dialog.top-1 && b.bottom<=dialog.bottom+1;
    }));
    captureName=null;
    await click('sampleData');
    await footer(ui('captureBusy'));
    assert.equal(await locator('dataMessage').innerText(),ui('captureBusy'));
    captureName=recording;
    await click('refreshData');
    assert.equal(await locator('dataMessage').innerText(),ui('captureBusy'));
    stillRunning=false;
    await click('refreshData');
    assert.ok((await locator('dataMessage').innerText()).startsWith(ui('captureDone',{name:recording})));
    await footer(ui('captureDone',{name:recording}));
    // Closing during a busy reply must not leave the old error behind after reopening.
    for (const name of [recording,'R261228090000.csv','R261228075500.csv']) {
      captureName=name;
      stillRunning=true;
      await click('sampleData');
      if (name===recording) {
        bridge.scenario='refused';
        await click('stopRecording');
        await footer(ui('stopFailed'));
        bridge.scenario='connected';
      }
      let releaseBusy;
      heldReply={method:'runs',wait:new Promise(resolve=>{releaseBusy=resolve;})};
      try {
        await locator('refreshData').click();
        await page.waitForFunction(()=>busy && $('dataMessage').textContent===t('captureRead'));
        await locator('closeData').click();
      } finally {
        releaseBusy();
        heldReply=null;
      }
      await settled();
      await footer(ui('captureBusy'));
      stillRunning=false;
      await click('recordings');
      const result=ui(name===recording?'captureDone':'captureUnconfirmed',{name});
      await footer(result);
      assert.ok((await locator('dataMessage').innerText()).startsWith(result));
      await page.locator('#channels select[name="B"]').selectOption('degrees');
    }
    captureName=recording;
    await click('sampleData');
    assert.equal(await locator('dataMessage').innerText(),ui('captureDone',{name:recording}));
    captureName='R261228090000.csv'; // This file has no EV3 completion marker.
    await click('sampleData');
    const incomplete=ui('captureUnconfirmed',{name:captureName});
    await footer(incomplete);
    assert.equal(await locator('dataMessage').innerText(),incomplete);
    assert.equal(await partialCsv.innerText(),ui('capturePartial'));
    assert.equal(await page.evaluate(()=>JSON.stringify(files.snapshot())),beforeRecording);
    await locator('closeData').click();
    await click('save');
    assert.equal(requests('export').at(-1).request.name, lessonName);

    await click('python');
    await typePython(page, "ratio = 0.625\nrobot.mark(2)\nrobot.motor_at('C', 1, 'seconds', 20)");
    // Dismissing a pending recording must never launch a motor program.
    for (const dismiss of ['button', 'escape']) {
      await click('recordings');
      await page.locator('#channels select[name="B"]').selectOption('degrees');
      const variable=page.locator('#variableChoices label');
      assert.equal(await variable.innerText(),'ratio → v_ratio');
      await variable.locator('input').check();
      assert.equal(await locator('recordEvents').isChecked(),false);
      await locator('recordEvents').check();
      const before = requests('compile').length, plays = requests('play').length;
      let finish;
      heldReply = {method:'compile', wait:new Promise(resolve => { finish = resolve; })};
      try {
        await locator('runData').click();
        const pending = await waitForRequest('compile', true, before);
        assert.deepEqual(pending.request.capture.variables,['ratio']);
        assert.equal(pending.request.capture.events,true);
        assert.ok(pending.result.mask, JSON.stringify(pending.result));
        if (dismiss === 'button') await locator('closeData').click();
        else await page.keyboard.press('Escape');
        await locator('dataDialog').waitFor({state:'hidden'});
      } finally {
        finish();
        heldReply = null;
      }
      await settled();
      assert.equal(requests('play').length, plays, 'Cancelled recording must never start Run');
    }
    bridge.scenario = 'wiring';
    await click('play');
    const mismatch = requests('play').at(-1).result.mismatch;
    assert.deepEqual(mismatch, {port:'C', allowed:[7, 8], found:126});
    await footer(ui('wiringMismatch', {
      port:'C', need:ui('devMotor'), found:ui('devEmpty'), hint:ui('devAt', {ports:'A, B, D'})
    }));
    // A prior Studio program may still be active when a new Run fails its port check.
    bridge.scenario = 'stopDuringScan';
    await locator('play').click();
    await bridge.call({method:'waitMonitor'}, bridge.scenario);
    const previousStops = requests('stop').length;
    await click('stopRobot');
    await footer(ui('robotStopped'));
    assert.deepEqual(requests('play').at(-1).result.mismatch, mismatch);
    assert.equal(requests('stop').length, previousStops + 1);
    assert.equal(requests('stop').at(-1).result.stopped, true);
    await typePython(page, initial);
    bridge.scenario = 'stop';
    await locator('play').click();
    await bridge.call({method:'waitMonitor'}, bridge.scenario);
    const running = await waitForRequest('play', false);
    assert.equal(running.request.source, initial);
    assert.ok(await locator('stopRobot').isEnabled());
    await click('stopRobot');
    await footer(ui('robotStopped'));
    assert.equal(requests('interrupt').at(-1).request.runId, running.request.runId);
    assert.deepEqual(running.result, {stopped:true});
    await layout();

    // The EV3 accepted Stop but refused the motor-idle check. A second Stop
    // would only see the now-empty slot and hide the failed confirmation.
    bridge.scenario = 'idleRefused';
    const guardedStops = requests('stop').length;
    await locator('play').click();
    await bridge.call({method:'waitMonitor'}, bridge.scenario);
    await click('stopRobot');
    await footer(ui('stopFailed'));
    assert.equal(requests('play').at(-1).result.error, 'stopFailed');
    assert.equal(requests('stop').length, guardedStops);

    bridge.scenario = 'drop';
    await locator('play').click();
    await bridge.call({method:'waitMonitor'}, bridge.scenario);
    const lost = await waitForRequest('play', false);
    await bridge.call({method:'release'}, bridge.scenario);
    await settled();
    await footer(ui('interrupted'));
    assert.ok(lost.result?.error);
    await disconnected();
    await simulate();

    bridge.scenario = 'connected';
    await connect();
    await footer(ui('battery'));
    // A physical Stop takes priority over a running replay or a late simulation reply.
    bridge.scenario = 'wrongBrick';
    await locator('simulate').click();
    await page.waitForFunction(() => playing);
    const controls = await page.evaluate(() => {
      if (!playing) return null;
      const labels = [$('simulate').querySelector('span').textContent,
        $('stopRobot').querySelector('span').textContent, $('simulate').querySelector('b').textContent];
      if (document.documentElement.classList.contains('symbols') &&
          getComputedStyle($('stopRobot'), '::after').content !== '"EV3"') return null;
      $('stopRobot').click();
      return playing ? null : labels;
    });
    assert.deepEqual(controls, [ui('stopSim'), ui('stopRobot'), '×']);
    assert.notEqual(controls[0], controls[1]);
    await settled();
    await footer(ui('interrupted'));
    await disconnected();
    if (await locator('close').isVisible()) await click('close');
    bridge.scenario = 'connected';
    await connect();
    // Let the battery resize the toolbar and move Save to its final menu.
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
    const exportsBeforeStop=requests('export').length;
    await refusedStopDuring('wrap', await visible('save'));
    assert.equal(requests('export').length,exportsBeforeStop,'Save covered the Stop result');
    await refusedStopDuring('simulate', locator('simulate'));
    assert.equal(await page.evaluate(() => playing), false);
    await footer(ui('stopFailed'));
    if (await locator('close').isVisible()) await click('close');
    bridge.scenario = 'connected';
    await click('mapPorts');
    bridge.scenario = 'wrongBrick';
    await click('scanPorts');
    assert.equal(await locator('wireScanInfo').innerText(), ui('interrupted'));
    assert.ok(await locator('scanPorts').isDisabled());
    await locator('closeWiring').click();
    await disconnected();
    bridge.scenario = 'connected';
    await connect();
    await footer(ui('battery'));
    stillRunning=true;
    await click('play');
    await footer(ui('onRobot'));
    stillRunning=false;
    // Different addresses may share an Android name or the Windows suffix.
    const oldLabel=await page.evaluate(()=>connected.device);
    await connect({address:'11223344EEFF'});
    assert.equal(await page.evaluate(()=>connected.device),oldLabel);
    await footer(ui('previousBrick')+' '+ui('battery'));
    stillRunning=true;
    await click('play');
    await footer(ui('onRobot'));
    stillRunning=false;
    // While a new target is being probed, Stop cannot be queued for that brick.
    const stops = requests('stop').length;
    let resume;
    holdPairing = new Promise(resolve => { resume = resolve; });
    bridge.scenario = android ? 'denied' : 'noBluetooth';
    const switching = connect();
    try {
      await page.waitForFunction(() => busy && !connected && $('stopRobot').disabled);
      await footer(ui('switchBrick'));
      await page.evaluate(() => $('stopRobot').click());
    } finally {
      resume();
      await switching;
    }
    assert.equal(requests('stop').length, stops);
    await footer(ui('previousBrick')+' '+ui(android ? 'allow' : 'portOpenFailed'));
    await disconnected();
    const lastPlay = requests('play').length;
    await connect({fromRun:true});
    assert.equal(requests('play').length, lastPlay, 'Failed reconnect must clear the former robot');

    await page.reload();
    await page.waitForSelector('html[data-engine=wasm] #play:enabled',{timeout:45000});
    assert.equal(await page.locator('html').getAttribute('lang'), lang);
    assert.equal(await locator('code').inputValue(), initial);
    assert.ok(bridge.requests.filter(entry => entry.request.method !== 'init' &&
      !['waitMonitor', 'release'].includes(entry.request.method)).every(entry => entry.request.lang === lang));
    if (live) {
      await click('guides');
      await waitForReader();
      assert.equal(await reader.locator('meta[name=updated]').count(),1);
    }
    assert.deepEqual(refreshes,['GET',live?'HEAD':'GET']);
    if (live && profile.layout === '100% DPI') {
      // A working update survives a broken revision and an offline restart.
      for (revision of [2,1,3,0]) {
        await page.reload();
        await page.waitForSelector('html[data-engine=wasm] #play:enabled',{timeout:45000});
        await click('guides');
        await waitForReader();
        assert.equal(await reader.locator('head').getAttribute('data-revision'),'2');
        if (revision === 2) await page.waitForFunction(async url=>
          (await caches.match(url))?.headers.get('last-modified') === new Date(Date.UTC(2090,0,2)).toUTCString(),
          site+'build.html');
      }
      assert.deepEqual(refreshes,['GET','HEAD','HEAD','GET','HEAD','HEAD','GET','HEAD']);
    }
    assert.deepEqual(browserErrors, []);
    assert.deepEqual(network, []);
  } finally {
    await context.close();
    await bridge.close();
  }
}

(async () => {
  const browser = await chromium.launch({
    ...(process.env.STUDIO_CHROMIUM ? {executablePath:process.env.STUDIO_CHROMIUM} : {channel:'chromium'}),
    args:['--disable-background-networking']
  });
  try {
    const failures = [];
    // Keep the browser responsive when several fresh contexts load Blockly and Monaco.
    for (let offset = 0; offset < cases.length; offset += 3) {
      await Promise.all(cases.slice(offset, offset + 3).map(async ({profile, lang, name}) => {
        try {
          await runCase(browser, profile, lang);
          console.log('Passed ' + name);
        } catch (error) {
          failures.push(name);
          console.error(name, error);
        }
      }));
    }
    assert.deepEqual(failures, [], 'Native editor cases that failed');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
