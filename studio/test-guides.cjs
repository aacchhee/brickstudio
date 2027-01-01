// The building guides, offline from the built files. Run after npm --prefix studio run build.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {availableParallelism}=require('node:os'), {pathToFileURL}=require('node:url');
const fs=require('node:fs'), path=require('node:path'), yaml=require('yaml');
const source=file=>path.join(__dirname,'guides',file);
const read=file=>yaml.parse(fs.readFileSync(source(file),'utf8'));
const own=fs.readdirSync(source('own')).filter(id=>id!=='parts');
const tracked=fs.readdirSync(source('lessons/cad-tracked'));
const stepDrawings=id=>tracked.filter(name=>name.startsWith(id+'-step-')).length;
// What the guides should show comes from the staged sources, so a release with other guides passes too.
const models=Object.fromEntries(own.map(id=>[id,require('./guides/own/'+id+'/model.json')]));
const inventory=require('./guides/catalogue.json');
const lessons=Object.assign({},...['kits','partners','ev3lessons','track3r'].map(file=>read('lessons/'+file+'.yml')));
const assemblies=read('lessons/assemblies.yml'), needs=read('lessons/needs.yml'), projects=read('lessons/projects.yml');
const reasons=Object.values(read('status.yml'));
const statusOf=id=>reasons.find(reason=>reason.models.includes(id));
const chapterSteps=chapter=>chapter.include ? assemblies[chapter.include].flatMap(part=>part.steps) : chapter.steps;
const lessonSteps=id=>lessons[id].chapters.flatMap(chapterSteps);
// The battery steps follow the last building step under this heading.
const builtSteps=id=>lessons[id].chapters.filter(chapter=>chapter.title?.[0]!=='Change the batteries').flatMap(chapterSteps);
// The two rovers are written as Quarto pages: their sheets, then their chapters with a page for every step.
function rover(id) {
  const [head,...chapters]=fs.readFileSync(source('lessons/_'+id+'.qmd'),'utf8').split(/^:+ \{\.chapter /m);
  return {sheets:head.match(/^- !\[/gm).length, chapters:chapters.map(text=>({
    tab:text.match(/^data-tab="(\w+)"/)?.[1],
    pages:[...text.matchAll(/\{\.step [^}]*data-page="(\d+)"/g)].map(match=>Number(match[1]))
  }))};
}
const needsRows=id=>Array.isArray(needs[id]) ? needs[id][0].split('\n') : Object.values(needs[id]).flat().map(row=>row[0]);
const spaces=text=>text.replace(/\s+/g,' ').trim();
const pngSize=file=>{ const head=fs.readFileSync(source(file)); return [head.readUInt32BE(16),head.readUInt32BE(20)]; };
// The picture on a card: our drawing, the lesson's cover, a window on an author's page or a poster.
function cardPicture(id) {
  const page=require('./guides/card-pages.json')[id];
  if (own.includes(id)) return ['illustrations/own/'+id+'/cover.webp'];
  if (lessons[id]?.cover) return ['illustrations/assemblies/'+lessons[id].cover+'.png',...pngSize('lessons/cad-tracked/'+lessons[id].cover+'.png')];
  if (page) return ['illustrations/ev3lessons/'+id+'/'+page[0]+'.webp',page[1],page[2]];
  if (fs.existsSync(source('lessons/cad-covers/'+id+'.png'))) return ['illustrations/covers/'+id+'.png',...pngSize('lessons/cad-covers/'+id+'.png')];
}
// A guide of our own drawings with steps that add parts and steps that only move them.
const drawnGuide=['gyro-boy',...own].find(id=>models[id] && !models[id].variantOf && !models[id].modules &&
  models[id].steps.some((step,i)=>i && !step.parts));
// Lined steps are several elements, so their words are compared without the spaces between them.
const bare=text=>text.replace(/\s+/g,'');

async function inView(book,selector) {
  return book.locator(selector).evaluate(element=>{
    const rect=element.getBoundingClientRect();
    return rect.width>0 && rect.top>=0 && rect.left>=0 && rect.bottom<=innerHeight+1 && rect.right<=innerWidth+1;
  });
}

// A robot opens on its overview. Most checks go on to the steps from there.
async function openRobot(book,id,build=true) {
  await book.locator('#cards [data-id="'+id+'"]').dispatchEvent('click');
  await checkOverview(book,id);
  if (build) await book.locator('#startBuild').click();
}
async function checkOverview(book,id) {
  const about=book.locator('#about'), start=book.locator('#chapters button').first();
  assert.ok(await about.isVisible(),id);
  assert.equal(await book.locator('#workshop').isVisible(),false,id);
  assert.equal(await start.getAttribute('aria-current'),'step',id);
  assert.ok((await book.locator('#summary').textContent()).trim(),id);
  if (['green','yellow'].includes(statusOf(id)?.colour)) {
    assert.equal(await book.locator('#portrait img').count(),1,id);
    assert.ok([3,4].includes(await book.locator('#features li').count()),id);
  }
}
// Step 1 is the first real building step, so its overview is one press on Back or 0 away.
const toOverview=book=>book.locator('#chapters button').first().click();
// The steps that change the batteries follow the last building step and are counted apart.
const buildingSteps=async book=>await book.locator('#stepNumber option').count()-
  await book.locator('.course:not([hidden]) [data-service] .step').count();

async function checkCompactGuide(book) {
  const size=book.viewportSize();
  const zoom=book.locator('#guideZoom'), menu=book.locator('#zoomMenu');
  await openRobot(book,'discovery');
  const ports=book.locator('#ports'), toggle=book.locator('#wiring'), steps=book.locator('#stepNumber');
  assert.ok(await toggle.isVisible());
  assert.equal(await ports.isVisible(),false);
  await toggle.click();
  await book.locator('#lang').selectOption('ru');
  assert.ok(await ports.isVisible());
  await steps.selectOption(String(await steps.locator('option').count()-2));
  assert.equal(await ports.isVisible(),false);
  await book.locator('#stepNext').click();
  assert.ok(await ports.isVisible());
  await toggle.click();
  await book.locator('#lang').selectOption('en');
  assert.equal(await ports.isVisible(),false);
  await book.locator('#stepPrev').click();
  await book.locator('#stepNext').click();
  assert.ok(await ports.isVisible());
  for (const width of [320,360,375,390,600]) {
    await book.setViewportSize({width,height:820});
    for (const language of ['en','nb','ru','de']) {
      await book.locator('#lang').selectOption(language);
      const layout=await book.locator('#guideNav').evaluate(nav=>{
        const controls=[...nav.querySelectorAll('#list,[role=tab],#zoomMenu,#lang')];
        const row=controls.map(control=>control.getBoundingClientRect());
        const viewport=document.documentElement.clientWidth;
        const visible=rect=>rect.left>=0 && rect.right<=viewport+1 && rect.width>=44 && rect.height>=44;
        const onRow=(rect,first)=>rect.top<first.bottom && rect.bottom>first.top;
        const feedback=[...document.querySelectorAll('#feedback button')].map(button=>button.getBoundingClientRect());
        return [
          controls.every(control=>control.getAttribute('aria-label') && control.scrollWidth<=control.clientWidth+1),
          row.every(rect=>visible(rect) && onRow(rect,row[0])),
          feedback.length===2 && feedback.every(visible),
          [...document.querySelectorAll('#guideWiring,#ports div,#attribution,#modelDirectory')].every(item=>{
            const rect=item.getBoundingClientRect();
            return rect.left>=0 && rect.right<=viewport+1 && item.scrollWidth<=item.clientWidth+1;
          }),
          document.documentElement.scrollWidth<=viewport+1
        ];
      });
      assert.deepEqual(layout,[true,true,true,true,true],width+' '+language);
    }
  }

  await book.setViewportSize({width:320,height:820});
  const controls=()=>book.locator('#guideNav, .stepBar').evaluateAll(rows=>rows.map(row=>{
    const box=row.getBoundingClientRect();
    return [box.width,box.height];
  }));
  const normal=await controls();
  await menu.click();
  for (let scale=125;scale<=300;scale+=25) {
    await book.locator('#more').click();
    assert.equal(await menu.textContent(),scale+'%');
    assert.deepEqual(await controls(),normal,'Keep both navigation rows fixed at '+scale+'%');
    assert.ok(await book.locator('#ports div').evaluateAll(rows=>rows.every(row=>
      row.scrollWidth<=row.clientWidth+1 && row.firstChild.scrollHeight<=row.firstChild.clientHeight+1
    )), 'Optional part numbers and port labels fit at '+scale+'%');
    assert.ok(await book.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
  }
  await book.locator('#less').click();
  assert.equal(await menu.textContent(),'275%');
  await book.locator('#scale').click();
  assert.equal(await menu.textContent(),'100%');
  await book.keyboard.press('Escape');
  assert.equal(await zoom.evaluate(control=>control.open),false);
  assert.equal(await menu.evaluate(control=>control===document.activeElement),true);

  // The Build tab keeps optional parts within reach without crowding other tabs.
  const devices=book.locator('#ports [data-part]');
  assert.deepEqual(await devices.allTextContents(),['99455','95648','99380','95650','95652']);
  await book.locator('#sure summary').click();
  assert.equal(await book.locator('#sure').evaluate(status=>status.open),true);
  await book.keyboard.press('Escape');
  assert.equal(await book.locator('#sure').evaluate(status=>status.open),false);
  for (const id of ['buildTab','ideasTab','variantsTab']) {
    const tab=book.locator('#'+id);
    await tab.click();
    const panel=book.locator('#'+await tab.getAttribute('aria-controls'));
    const bounds=await panel.boundingBox();
    const bottom=bounds.y+bounds.height;
    // The question about the build stands in the last step itself.
    for (const secondary of ['#modelDirectory',...id==='buildTab' ? [] : ['#builtIt','#problem']])
      assert.ok((await book.locator(secondary).boundingBox()).y>bottom,id+' '+secondary);
    assert.equal(await toggle.isVisible(),id==='buildTab');
    assert.equal(await ports.isVisible(),id==='buildTab');
    if (id!=='buildTab') continue;
    await book.locator('#ports [data-part="99380"]').click();
    assert.equal(await book.locator('#partNumber').innerText(),'99380');
    assert.match(await book.locator('#partSets').innerText(),/45544/);
    await book.locator('#closePart').click();
    assert.equal(await tab.getAttribute('aria-selected'),'true');
  }
  await book.locator('#buildTab').click();
  await steps.selectOption('0');
  await book.locator('#lang').selectOption('en');
  await book.locator('#list').click();
  // Switching language in the catalogue must reach the next guide on opening.
  for (const [id,language] of [['simple-sugo','ru'],['discovery','de'],['simple-sugo','en']]) {
    await book.locator('#lang').selectOption(language);
    await openRobot(book,id);
    if (id==='simple-sugo' && await book.locator('#variantsTab').isVisible()) {
      await book.locator('#variantsTab').click();
      await book.locator('[data-version="simple-sugo"]').click();
      await checkOverview(book,id);
      await book.locator('#startBuild').click();
    }
    assert.equal(await book.locator('.step:visible span[lang]:visible').getAttribute('lang'),language);
    if (id==='simple-sugo') {
      await toOverview(book);
      const notes=await book.locator('#needs li').allTextContents();
      // Two rows about parts, then two about batteries.
      assert.equal(notes.length,4);
      assert.match(notes[0],/55981.*20896/);
      assert.match(notes[1],/45544/);
      assert.match(notes[2],/rechargeable battery|аккумулятор/);
      assert.match(notes[3],/^6 .*AA/);
      assert.equal(await book.locator('#needs [data-part]').count(),3);
      const sensor=book.locator('#needs [data-part="95650"]');
      assert.equal(await book.locator('#needs img').count(),0);
      await sensor.click();
      assert.ok(await book.locator('#partPicture').isVisible());
      assert.equal(await book.locator('#partNumber').innerText(),'95650');
      assert.match(await book.locator('#partSets').innerText(),/45544[\s\S]*31313/);
      assert.doesNotMatch(await book.locator('#partSets').innerText(),/45560/);
      await book.locator('#closePart').click();
      for (const part of [55981,20896]) {
        await book.locator('[data-part="'+part+'"]').click();
        assert.equal(await book.locator('#partNumber').innerText(),'55981 / 20896');
        assert.equal(await book.locator('#partSets').isVisible(),false);
        await book.locator('#closePart').click();
      }
      await book.locator('#startBuild').click();
      const source=book.locator('#credits a');
      assert.match(await source.getAttribute('href'),/^https:\/\/ev3lessons\.com\/RobotDesigns\/instructions\/EV3SuGo\.pdf(#page=\d+)?$/);
      assert.equal(await source.getAttribute('target'),'_blank');
      assert.match(await source.getAttribute('rel'),/noopener/);
      const credit=await book.locator('#attribution').innerText();
      assert.equal(credit.split('Phil Malone').length,2);
      assert.match(await source.innerText(),/Phil Malone, GEARS · © 2020 EV3Lessons\.com$/);
      assert.match(credit,/Brick Studio/);
      assert.equal(await book.locator('#licence').getAttribute('href'),'https://creativecommons.org/licenses/by-nc-sa/4.0/');
      assert.equal(await book.locator('#lesson,#access,#credit,#wireStart,#wiringDialog').count(),0);
      const video=book.locator('#videoLink');
      assert.equal(await video.getAttribute('href'),'https://www.youtube.com/watch?v=WTfB839J_Ew');
      assert.equal(await video.getAttribute('target'),'_blank');
      assert.equal(await book.locator('iframe,video').count(),0);
      assert.ok(await toggle.isVisible());
      assert.equal(await ports.isVisible(),false);
      const last=await steps.locator('option').count();
      for (const [step,open] of [[8,false],[9,false],[last,true]]) {
        await steps.selectOption(String(step-1));
        assert.equal(await ports.isVisible(),open,language+' SuGO step '+step);
      }
      const wiring=await book.locator('#guideWiring').innerText();
      assert.doesNotMatch(wiring+credit,/simple-sugo|WebP|Illustrated guide|Lesson wiring/);
      assert.deepEqual(await book.locator('#ports b').allTextContents(),['A','D','1','4']);
      if (language==='en') {
        assert.match(credit,/Core Set-only adaptation by Brick Studio/);
        assert.equal(await book.locator('#wiring').innerText(),'Ports');
        assert.match(wiring,/Left motor[\s\S]*Right motor/);
      }
      await steps.selectOption('0');
    } else {
      assert.equal(await book.locator('#videoLink').getAttribute('href'),null);
    }
    await book.locator('#list').click();
  }
  await openRobot(book,'egg-decorator');
  assert.equal(await book.locator('#link').getAttribute('href'),'https://www.youtube.com/watch?v=1yc62Ku6-4I');
  assert.equal(await book.locator('#videoLink:visible,#seePage:visible').count(),0);
  await book.locator('#list').click();
  await book.setViewportSize(size);
}

// The list shows one row of each kind, so tests open a robot with an event instead of a visible click.
// Marks come with words, and a report leaves nothing to type.
const prefix='https://github.com/aacchhee/ev3-models';
async function checkReports(book) {
  // Simulate three results for one family without changing the published evidence.
  const original=await book.evaluate(()=>{
    const saved={...status};
    Object.assign(status,{discovery:'review-pending','discovery-range':'checked','discovery-dual':'built'});
    drawCards();
    return saved;
  });
  const discovery=book.locator('#cards [data-id=discovery]');
  assert.equal(await discovery.locator('.mark').getAttribute('data-colour'),'green');
  await discovery.dispatchEvent('click');
  assert.equal(await book.locator('#mark').textContent(),'Built with real bricks');
  await book.locator('#variantsTab').click();
  const choices=book.locator('#versions .mark');
  assert.deepEqual(await choices.evaluateAll(all=>all.map(m=>m.dataset.colour)),['red','yellow','green']);
  assert.equal(await book.locator('#versions [aria-pressed=true]').getAttribute('data-version'),'discovery-dual');
  for (const lang of ['nb','ru','de','en']) {
    await book.locator('#lang').selectOption(lang);
    assert.equal(new Set(await choices.allTextContents()).size,3);
    assert.ok(await choices.evaluateAll(all=>all.every(m=>m.textContent.trim() && m.title)));
    assert.ok(await book.evaluate(()=>document.body.scrollWidth<=innerWidth+1));
  }
  await book.locator('[data-version=discovery-range]').click();
  assert.equal(await book.locator('#mark').getAttribute('data-colour'),'yellow');
  await book.locator('#problem').click();
  const report=new URL(await book.locator('#reportOpen').getAttribute('href'));
  assert.match(report.searchParams.get('body'),/discovery-range · discovery · [a-f0-9]{7} · yellow/);
  await book.locator('#closeReport').click();
  await book.locator('#list').click();
  const words={green:'Built with real bricks',yellow:'Checked, not built yet',red:'Not checked yet',white:'Original guide only'};
  for (const [colour,text] of Object.entries(words)) {
    await book.locator('#colour').selectOption(colour);
    const marks=await book.locator('#cards .mark').evaluateAll(all=>all.map(mark=>mark.getAttribute('aria-label')));
    assert.ok(marks.length && marks.every(mark=>mark===text),colour);
    if (colour==='white') continue;
    assert.equal(await discovery.locator('.mark').getAttribute('data-colour'),colour);
    await discovery.dispatchEvent('click');
    assert.equal(await book.locator('#mark').getAttribute('data-colour'),colour);
    await book.locator('#list').click();
    assert.equal(await book.locator('#cards .grid>button').count(),marks.length);
  }
  // Only a guide that is not checked yet warns, in one sentence.
  for (const [version,warns] of [['discovery',true],['discovery-range',false],['discovery-dual',false]]) {
    await book.locator('#colour').selectOption('');
    await discovery.dispatchEvent('click');
    await book.locator('#variantsTab').click();
    await book.locator('[data-version='+version+']').click();
    assert.equal(await book.locator('#unchecked').isVisible(),warns,version);
    if (warns) assert.equal(await book.locator('#unchecked').textContent(),'This guide is not checked yet. Some steps may not fit.');
    await book.locator('#list').click();
  }
  await book.locator('#kit').selectOption('core');
  // Basic and range need just one Core Set. Dual needs an extra colour sensor.
  assert.equal(await discovery.locator('.mark').getAttribute('data-colour'),'yellow');
  await book.locator('#colour').selectOption('green');
  assert.equal(await discovery.count(),0);
  await book.locator('#kit').selectOption('core-plus');
  assert.match(await discovery.locator('small').innerText(),/Core \+ colour sensor/);
  await discovery.dispatchEvent('click');
  await checkNeeds(book);
  assert.match(await book.locator('#needs').textContent(),/45544[\s\S]+colour sensor \(95650\)/);
  await book.locator('#list').click();
  await book.locator('#clear').click();
  await book.evaluate(saved=>{Object.assign(status,saved); drawCards();},original);
  assert.deepEqual(await book.locator('#kit option').evaluateAll(all=>all.map(option=>option.value)),['','core','core-plus','home','home-plus','two','more']);
  for (const [set,shown,hidden] of [
    ['core','cor3','droidbot-2'],['home','rac3r','porter'],
    ['core-plus','droidbot-2','cor3'],['core-plus','simple-sugo','porter'],
    ['home-plus','porter','rac3r'],['home-plus','enterprise','discovery'],
    ['two','quadcopter','porter'],['two','seesaw','droidbot-2'],['more','sambot','cor3']
  ]) {
    await book.locator('#kit').selectOption(set);
    assert.equal(await book.locator('#cards [data-id='+shown+']').count(),1);
    assert.equal(await book.locator('#cards [data-id='+hidden+']').count(),0);
  }
  await book.locator('#kit').selectOption('');
  await openRobot(book,'quadcopter',false);
  assert.equal(await book.locator('#needsTitle').innerText(),'Base sets');
  await checkNeeds(book);
  // A second brick counts as another set.
  assert.match(await book.locator('#needs').textContent(),/2 Core Sets 45544/);
  // A module and a version with a note of their own show that one, not the one for the whole guide.
  await book.locator('#module').selectOption('quadcopter/controller');
  await checkNeeds(book);
  await book.locator('#list').click();
  for (const family of ['discovery','enterprise']) {
    await book.locator('[data-id='+family+']').dispatchEvent('click');
    await book.locator('#variantsTab').click();
    await book.locator('[data-version='+family+'-dual]').click();
    await checkNeeds(book);
    await book.locator('#list').click();
  }
  const oldSize=book.viewportSize();
  await book.setViewportSize({width:320,height:720});
  await book.locator('#lang').selectOption('ru');
  await openRobot(book,'compact-bot');
  assert.ok(await book.evaluate(()=>{
    zoom(300);
    const rect=document.querySelector('#drawings .length').getBoundingClientRect();
    const fits=rect.width>0 && rect.right<=document.documentElement.clientWidth+1;
    zoom(100);
    return fits;
  }),'The square length label fits on a narrow screen');
  const axle=book.locator('[data-part="6587"]');
  await toOverview(book);
  await axle.click();
  assert.equal(await book.locator('#partName').innerText(),'Ось 3L с шипом');
  assert.equal(await book.locator('#partLength').innerText(),'3');
  assert.match(await book.locator('#partSets').innerText(),/45544[\s\S]*31313[\s\S]*45560/);
  assert.ok(await book.locator('#partPicture').evaluate(async img=>{
    await img.decode();
    return img.src.startsWith('data:image/webp;') && img.naturalWidth>0;
  }));
  await book.keyboard.press('ArrowRight');
  await book.keyboard.press('Escape');
  await book.locator('#partCard').waitFor({state:'hidden'});
  assert.equal(await book.locator('#stepNumber').inputValue(),'0');
  assert.ok(await axle.evaluate(b=>document.activeElement===b));
  await book.locator('#needs [data-part="95658"]').click();
  assert.equal(await book.locator('#partNumber').innerText(),'95658');
  assert.match(await book.locator('#partSets').innerText(),/45544[\s\S]*31313/);
  await book.locator('#closePart').click();
  await book.locator('#list').click();
  await openRobot(book,'sambot',false);
  const note=book.locator('#needs');
  for (const lang of ['ru','de','nb','en']) {
    await book.locator('#lang').selectOption(lang);
    const visible=await note.innerText();
    assert.match(visible,/45544[\s\S]+95652[\s\S]+32526[\s\S]+64179[\s\S]+56145[\s\S]+55978/);
    const headings=await note.locator('h3').allTextContents();
    assert.equal(new Set(headings).size,6);
    if (lang==='en') {
      assert.deepEqual(headings,['Motors and sensors','Frame','Wheels','Scoop and weights','Options','Batteries']);
      assert.equal(await note.locator('h3 + p').first().innerText(),'1 large motor (95658) and 1 ultrasonic sensor (95652)');
    }
    assert.equal(await note.locator('details[open]').count(),0);
    assert.doesNotMatch(visible,/44309/);
    await note.locator('summary').click();
    assert.match(await note.innerText(),/44309/);
    assert.ok(await note.evaluate(box=>box.scrollWidth<=box.clientWidth+1));
  }
  // No step repeats the note, and Back on step 1 returns to it.
  await book.locator('#startBuild').click();
  assert.equal(await note.isVisible(),false);
  assert.equal(await book.locator('#stepNumber').inputValue(),'0');
  await book.locator('#stepPrev').click();
  assert.equal(await note.isVisible(),true);
  await book.locator('#startBuild').click();
  const last=await book.locator('#stepNumber option').count();
  for (const [step,open] of [[38,false],[last-1,false],[last,true]]) {
    await book.locator('#stepNumber').selectOption(String(step-1));
    assert.equal(await book.locator('#ports').isVisible(),open,'SamBot step '+step);
  }
  await book.locator('#stepNumber').selectOption('0');
  await book.locator('#list').click();
  await book.setViewportSize(oldSize);
  await openRobot(book,'homi3',false);
  assert.equal(await book.locator('#mark').textContent(),words[statusOf('homi3').colour]);
  assert.equal(await book.locator('#problem').isVisible(),true);
  // The overview names the set to have ready. The steps leave the room to the drawing.
  assert.equal(await book.locator('#variantsTab').isVisible(),false);
  assert.match(await book.locator('#needs').innerText(),/^Base set\s+Home Set 31313\s+Batteries\s+Best with the rechargeable battery/);
  await book.locator('#startBuild').click();
  assert.equal(await book.locator('#needs').isVisible(),false);
  await book.locator('#list').click();
  const link=async id=>{
    const url=new URL(await book.locator('#reportOpen').getAttribute('href'));
    assert.equal(url.origin+url.pathname,prefix+'/issues/new');
    assert.ok(url.searchParams.get('body').split('\n').includes(prefix+'/tree/main/robots/'+id));
    return url.searchParams;
  };
  {
      const id=inventory.map(item=>item.id).find(id=>statusOf(id).colour==='green' && models[id] && !models[id].variantOf);
      const steps=book.locator('#stepNumber'), {colour,text}=statusOf(id);
      await openRobot(book,id);
      assert.equal(await book.locator('#mark').getAttribute('data-colour'),colour);
      const name=await book.locator('#title').textContent();
      assert.equal(await book.locator('#why').isVisible(),false);
      await book.locator('#sure summary').click();
      assert.equal(await book.locator('#why').innerText(),text[0]);
      await book.locator('#sure summary').click();
      await steps.selectOption('1');
      await book.locator('#problem').click();
      await book.locator('#reportTicks input').nth(1).check();
      let report=await link(id);
      assert.equal(report.get('title'),'Problem: '+name+' · step 2');
      assert.match(report.get('body'),/- \[ \] A part does not fit\n- \[x\] The picture is unclear/);
      await book.locator('#reportStep select').selectOption('1');
      report=await link(id);
      assert.match(report.get('title'),/step 1$/);
      await book.locator('#closeReport').click();
      await book.locator('#builtIt').click();
      assert.equal(await book.locator('#reportStep').isVisible(),false);
      report=await link(id);
      assert.equal(report.get('title'),'Built: '+name);
      assert.match(report.get('body'),new RegExp('`'+id+' · [\\da-f]{7} · '+colour+'`$'));
      await book.keyboard.press('Escape');
      assert.ok(await book.locator('#workshop').isVisible());
      await book.locator('#list').click();
  }
}

// Every redrawn guide says who made it, and each step shows its words, drawings and parts.
async function checkOwn(book,ids) {
  for (const id of ids) {
    const model=models[id], steps=book.locator('#stepNumber');
    await book.locator('[data-id="'+(model.variantOf || id)+'"]').dispatchEvent('click');
    if (model.variantOf) {
      await book.locator('#variantsTab').click();
      await book.locator('[data-version="'+id+'"]').click();
    }
    await checkOverview(book,id);
    // Attachments are listed in step order, after the base.
    const parts=[id,...(model.modules||[]).map(key=>id+'/'+key)];
    if (model.modules) assert.deepEqual(await book.locator('#module option').evaluateAll(all=>all.map(option=>option.value)),parts);
    assert.equal(await book.locator('#modelDirectory').getAttribute('href'),prefix+'/tree/main/robots/'+id);
    // A redrawn LEGO robot names its designer and keeps the link to LEGO's guide. Our own design can link what inspired it.
    const linked=!!(model.designer || model.variantOf || inventory.find(item=>item.id===id)?.url);
    assert.equal(await book.locator('#link').isVisible(),linked,id);
    if (!linked) assert.equal(await book.locator('#link').getAttribute('href'),null);
    const credits=await book.locator('#credits').textContent(), credit=[model.credit].flat()[0];
    if (model.license)
      assert.ok(credits.startsWith(credit.replace(/ · CC BY-NC-SA 4\.0(?= · |$)/,'')),id);
    else if (model.designer) assert.ok(credits.startsWith(model.designer+' · LEGO · '),id);
    else assert.match(credits,/^Model inspired by Fllcasts .*LDraw\.org/);
    assert.ok((await book.locator('#licence').getAttribute('href')).startsWith(model.license || 'https://library.ldraw.org/'));
    for (const [part,key] of parts.entries()) {
      if (model.modules) await book.locator('#module').selectOption(key);
      // Steps after the last attachment change the batteries, and stand at the end of the base.
      const rows=model.modules ? model.steps.filter(({optional=0})=>optional===part || !part && optional>model.modules.length) : model.steps;
      await book.locator('#startBuild').click();
      assert.equal(await steps.locator('option').count(),rows.length,key);
      // The page walks through its own steps. One call for each step would take most of an hour.
      const walk=await steps.evaluate(async list=>{
        const seen=[], shown=node=>node.getClientRects().length>0 && node.checkVisibility({visibilityProperty:true});
        const all=selector=>[...document.querySelectorAll(selector)];
        for (const option of [...list.options]) {
          list.value=option.value;
          for (const name of ['input','change']) list.dispatchEvent(new Event(name,{bubbles:true}));
          await Promise.all(all('#drawings img').map(img=>img.decode()));
          seen.push({text:all('.course:not([hidden]) .step').filter(shown).flatMap(step=>[...step.querySelectorAll('span[lang]')]).filter(shown).map(span=>span.textContent),
            drawings:all('.drawing').length,insets:all('#drawings .insets img').length,
            parts:all('.inventory strong').length,lengths:all('.inventory .length').map(node=>node.textContent)});
        }
        return seen;
      });
      for (const [i,row] of rows.entries()) {
        const added=row.parts.split(' ').filter(Boolean);
        assert.deepEqual(walk[i],{text:[row.text[0].replaceAll('\n',' ')],drawings:(row.detail?3:2)-(row.parts?0:1),
          insets:row.detail>1 ? row.detail : walk[i].insets,parts:added.length,
          // Longer beams and axles show their length.
          lengths:added.map(entry=>require('./guides/lengths.json')[entry.split('-')[0]]).filter(Boolean)},key+' step '+(i+1));
      }
      // Each part shows the ports it uses, and a part without ports shows none.
      const used=inventory.find(item=>item.id===id)?.partPorts?.[part ? key.split('/')[1] : 'base'];
      if (used!==undefined) assert.equal((await book.locator('#ports b').allTextContents()).join(''),used,key);
      if (used==='') assert.equal(await book.locator('#guideWiring').isVisible(),false);
    }
    // LEGO's redrawn guides take their project notes from the lessons.
    const notes=model.designer && !model.variantOf ? projects.robots.find(robot=>robot.models.includes(id)).use : model.use;
    assert.deepEqual(await book.locator('#use p').allTextContents(),(notes||[]).map(text=>text[0]),id);
    await book.locator('#list').click();
  }
}

// The note about sets and parts shows every staged row: the module's own, else the chosen version's,
// else the note of the guide they share.
async function checkNeeds(book) {
  const [module,version,guide]=await book.evaluate(()=>[section!==guide && section,version,guide]);
  const note=[module,version,guide].find(id=>needs[id]), shown=spaces(await book.locator('#needs').textContent());
  for (const row of needsRows(note)) assert.ok(shown.includes(spaces(row)),note+': '+row);
}
// Several actions become numbered lines in every language, and the words themselves stay the same.
async function checkLines(book) {
  await openRobot(book,'rac3r');
  const step=book.locator('.step:visible');
  for (const [number,count,first] of [
    [3,2,'Fit the long blue end to the collar in the 3L beam.'],
    [5,3,'Count to hole 5 from red elbow.']
  ]) {
    await book.locator('#stepNumber').selectOption({index:number-1});
    assert.equal(await step.locator('.numbered .line:visible').count(),count);
    assert.equal(await step.locator('.line:visible').first().innerText(),first);
    assert.deepEqual(await step.locator('span[lang]').evaluateAll(all=>all.map(span=>
      span.querySelectorAll('.numbered .line').length)),[count,count,count,count]);
  }
  await book.locator('#list').click();
}

// Changing the batteries takes the robot apart after the last building step. These steps have their own count.
async function checkBatterySteps(book,some) {
  const ids=await book.locator('.course:has([data-service])').evaluateAll(all=>all.map(course=>course.id.slice(6)));
  assert.ok(ids.includes('bobb3e') && ids.includes('endeavour'),String(ids));
  for (const id of some(ids.filter(id=>!id.includes('/')))) {
    // A version with drawings of its own is reached through the card of its robot.
    const card=models[id]?.variantOf ??
      inventory.find(item=>item.id!==id && item.profiles.some(profile=>profile.id===id))?.id ?? id;
    await openRobot(book,card,false);
    if (card!==id) {
      await book.locator('#variantsTab').click();
      await book.locator('[data-version="'+id+'"]').click();
      await checkOverview(book,id);
    }
    const steps=book.locator('#stepNumber'), chapters=book.locator('.course:not([hidden]) .chapter');
    const service=await book.locator('.course:not([hidden]) [data-service] .step').count(), built=await buildingSteps(book);
    // Attachments have their numbers between the base and these steps.
    const numbers=await book.locator('.course:not([hidden]) [data-service] .step').evaluateAll(all=>all.map(step=>step.dataset.step));
    assert.ok((await chapters.last().getAttribute('data-service')),id);
    assert.ok((await book.locator('#facts').textContent()).includes(built+' steps'),id);
    await book.locator('#startBuild').click();
    await steps.selectOption(String(built-1));
    assert.equal(await steps.evaluate(list=>list.selectedOptions[0].text),'Step '+built+' / '+built,id);
    assert.equal(await book.locator('#ports').isVisible(),service===0,id);
    for (let i=1;i<=service;i++) {
      await book.locator('#stepNext').click();
      assert.equal(await steps.evaluate(list=>list.selectedOptions[0].text),'Step '+numbers[i-1]+' · '+i+'/'+service,id);
      assert.equal(await book.locator('#ports').isVisible(),i===service,id);
      if (await book.locator('#frameHint').isVisible())
        assert.doesNotMatch(await book.locator('#frameHint').textContent(),/Fit the pieces/,id);
    }
    // The reader keeps the builder's place, and the checks after this one start at step 1.
    await steps.selectOption('0');
    await book.locator('#list').click();
  }
}

// Paper, zoom, phone width and the words that depend on the step or the model.
async function checkStepPage(book) {
  const size=book.viewportSize(), steps=book.locator('#stepNumber'), sheet=book.locator('#printSheet');
  const open=async id=>{
    if (await book.locator('#list').isVisible()) await book.locator('#list').click();
    await openRobot(book,id);
  };
  const width=()=>book.locator('#drawings .lead .plate').evaluate(async img=>{
    await img.decode();
    const box=img.getBoundingClientRect(),zoom=Number(getComputedStyle(document.documentElement).zoom);
    return Math.min(box.width,box.height*img.naturalWidth/img.naturalHeight)*(img.currentCSSZoom ? 1 : zoom);
  });
  await book.setViewportSize({width:1280,height:900});
  await open(drawnGuide);
  await steps.selectOption('0');

  // The overview prints on a sheet of its own: the robot, what it can do and what it takes.
  await toOverview(book);
  await book.evaluate(()=>dispatchEvent(new Event('beforeprint')));
  assert.equal(await sheet.locator('.printHead b').textContent(),'Overview');
  assert.equal(await sheet.locator('.printPicture img').count(),1);
  assert.ok(await sheet.locator('.printWords li').count()>=3);
  assert.ok(spaces(await sheet.locator('.printNotes').textContent()).includes(spaces(needsRows(drawnGuide)[0])));
  await book.evaluate(()=>dispatchEvent(new Event('afterprint')));
  await book.locator('#startBuild').click();

  // The sheet has the step and its credits, and nothing to press. Ports come with the last step.
  await book.evaluate(()=>dispatchEvent(new Event('beforeprint')));
  assert.equal(await sheet.locator('h1').textContent(),await book.locator('#title').textContent());
  assert.equal(await sheet.locator('.printHead b').textContent(),'Step 1 / '+await buildingSteps(book));
  assert.equal(await sheet.locator('.printPicture img').count(),1);
  assert.equal(await sheet.locator('.printNotes').count(),0);
  assert.match(await sheet.locator('.printCredits').textContent(),
    models[drawnGuide].license?.includes('/by-sa/') ? /LEGO.*CC BY-SA 4\.0 \(https:/s : /LEGO.*\(https:/s);
  // Paper can't be tapped: every link is words with its address, on a line of their own.
  assert.equal(await sheet.locator('a').count(),0);
  const links=await sheet.locator('.printLink').evaluateAll(all=>all.map(line=>[line.tagName,line.textContent]));
  assert.ok(links.length && links.every(([tag,text])=>tag==='DIV' && / \(https:\/\/\S+\)$/.test(text)));
  assert.equal(await sheet.locator('button,select,input,.printPorts,[id]').count(),0);
  await book.emulateMedia({media:'print'});
  assert.equal(await sheet.isVisible(),true);
  assert.equal(await book.locator('#instructions').isVisible(),false);
  await book.emulateMedia({media:null});
  await book.evaluate(()=>dispatchEvent(new Event('afterprint')));
  assert.equal(await sheet.count(),0);
  await steps.selectOption({index:await steps.locator('option').count()-1});
  await book.evaluate(()=>dispatchEvent(new Event('beforeprint')));
  assert.equal(await sheet.locator('.printPorts').count(),1);
  await book.evaluate(()=>{ dispatchEvent(new Event('afterprint')); window.printed=0; window.print=()=>window.printed++; });
  await book.locator('#printStep').click();
  await book.waitForFunction(()=>window.printed===1);
  await book.keyboard.press('Control+p');
  assert.equal(await book.evaluate(()=>window.printed),2);
  // A change of language gives the hidden overview a new picture. A hidden lazy picture that is not in memory
  // never loads, so printing must not wait for it.
  await book.locator('#lang').selectOption('nb');
  assert.equal(await book.locator('#portrait img').evaluate(old=>{
    const fresh=new Image();
    fresh.loading=old.loading;
    fresh.src=old.getAttribute('src')+'?new';
    old.replaceWith(fresh);
    return fresh.complete;
  }),false);
  await book.locator('#printStep').click();
  await book.waitForFunction(()=>window.printed===3,null,{timeout:3000});
  await book.evaluate(()=>dispatchEvent(new Event('afterprint')));
  await book.locator('#lang').selectOption('en');

  // Paper ignores the guide zoom, so a zoomed step still fits one sheet.
  await book.evaluate(()=>zoom(150));
  const paper=await book.pdf({format:'A4'});
  assert.equal(paper.toString('latin1').match(/\/Type \/Page\b/g).length,1,'sheets printed at 150 %');
  await book.evaluate(()=>zoom(100));

  // A step that only moves a built part into place adds none.
  const added=models[drawnGuide].steps;
  await steps.selectOption(String(added.findIndex((step,i)=>i && !step.parts)));
  assert.equal(await book.locator('#frameHint').isVisible(),false);
  await steps.selectOption(String(added.findIndex((step,i)=>i && step.parts)));
  assert.match(await book.locator('#frameHint').textContent(),/full colour/);

  // Zooming in never makes the drawing smaller. A zoomed page folds the controls into a menu.
  const press=async id=>{
    if (!await book.locator(id).isVisible()) await book.locator('#zoomMenu').click();
    await book.locator(id).click();
  };
  let last=await width();
  for (let scale=125;scale<=300;scale+=25) {
    await press('#more');
    const now=await width();
    assert.ok(now>=last-4,'drawing at '+scale+'%: '+now+' after '+last);
    last=now;
  }
  await press('#scale');

  // An upright phone gives the drawing its whole width.
  await book.setViewportSize({width:360,height:640});
  assert.ok(await width()>320);
  assert.ok(await book.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
  await book.setViewportSize(size);

  // Back and Next stay on a small screen, and the picture's label never covers the picture.
  for (const id of [drawnGuide,'robot-arm']) {
    await book.setViewportSize({width:320,height:568});
    await open(id);
    await steps.selectOption('2');
    await book.locator('#workshop').evaluate(workshop=>workshop.scrollIntoView());
    assert.ok(await inView(book,'#stepNext'),id+' Next');
    assert.ok(await book.locator('#drawings .lead').evaluate(lead=>
      lead.firstElementChild.getBoundingClientRect().bottom<=lead.lastElementChild.getBoundingClientRect().top+1),id+' label');
    // The enlarged picture keeps its buttons on the screen at any zoom.
    await book.setViewportSize({width:1024,height:768});
    await book.evaluate(()=>zoom(200));
    await book.locator('#drawings .lead').click();
    assert.ok(await inView(book,'#closeDetail'),id+' close');
    assert.ok(await inView(book,'#fitDetail'),id+' fit');
    await book.locator('#closeDetail').click();
    await book.evaluate(()=>zoom(100));
  }
  // A parts box printed into a drawing is repeated as a readable tray where the screen is narrow.
  const boxed=own.find(id=>models[id].boxed && !models[id].variantOf);
  if (boxed) {
    await open(boxed);
    await steps.selectOption(String(models[boxed].steps.findIndex(step=>step.parts)));
    const tray=book.locator('#drawings [data-kind=parts]');
    await book.setViewportSize({width:360,height:640});
    await tray.waitFor({state:'visible'});
    await book.setViewportSize({width:1280,height:900});
    // The reader sets narrow-guide in the resize event after the viewport changes.
    await tray.waitFor({state:'hidden'});
    assert.equal(await tray.count(),1);
  }
  // A picture that never arrives is answered in words.
  await open(drawnGuide);
  await book.locator('#drawings .lead img').evaluate(img=>{ img.src='illustrations/missing.png'; });
  await book.locator('#drawings .lead .missing').waitFor();
  await book.setViewportSize(size);

  // A display model is only built, so its report does not ask about moving or programs.
  for (const [id,answers] of [['quadcopter',2],['driving-base',4]]) {
    await open(id);
    // The finished robot is the moment to tell, so the question stands beside the last building step.
    const place=()=>book.evaluate(()=>!!document.querySelector('#workshop #feedback.done'));
    assert.equal(await place(),false,id);
    await book.locator('#stepNumber').evaluate(steps=>{ steps.selectedIndex=steps.dataset.built-1; steps.onchange(); });
    assert.equal(await place(),true,id);
    await book.locator('#builtIt').click();
    assert.equal(await book.locator('#reportTicks input').count(),answers,id);
    await book.locator('#closeReport').click();
  }
  await book.locator('#list').click();
}

// An upright tablet: the close-ups and parts end above Back and Next, and the drawing keeps its size on every step.
const close=[...own.filter(id=>!models[id].variantOf && models[id].steps.some(step=>step.detail)),'enterprise','discovery'];
async function checkTablets(book,ids) {
  for (const viewport of [{width:768,height:1024},{width:810,height:1010}]) {
    await book.setViewportSize(viewport);
    for (const id of ids) {
      await openRobot(book,id);
      const {seen,low,heights}=await book.evaluate(async()=>{
        const steps=el('stepNumber'), low=[], heights=new Set();
        let seen=0;
        for (let i=0;i<steps.options.length;i++) {
          steps.selectedIndex=i;
          steps.onchange();
          const plate=el('drawings').querySelector('.lead .plate');
          if (plate) heights.add(Math.round(plate.getBoundingClientRect().height));
          if (!el('drawings').querySelector('.closeUps [data-kind=detail]')) continue;
          seen++;
          await Promise.all([...el('drawings').querySelectorAll('img')].map(img=>img.decode()));
          el('place').scrollIntoView();
          const bar=el('stepNext').parentElement.getBoundingClientRect().top;
          if ([...el('drawings').querySelectorAll('.closeUps .drawing')]
              .some(view=>view.getBoundingClientRect().bottom>bar+1)) low.push(i+1);
        }
        return {seen,low,heights:[...heights]};
      });
      assert.ok(seen,id);
      assert.deepEqual(low,[],id+' '+viewport.width);
      assert.equal(heights.length,1,id+' '+viewport.width+' '+heights);
      await book.locator('#list').click();
    }
  }
}

async function checkBoxes(book) {
  // Beside the words the drawing keeps one box too, also in guides with a crowded step or an author's page among the drawings.
  for (const viewport of [{width:1024,height:768},{width:1280,height:900}]) {
    await book.setViewportSize(viewport);
    for (const id of ['bobb3e','enterprise','seesaw']) {
      await openRobot(book,id);
      const boxes=await book.evaluate(async()=>{
        const steps=el('stepNumber'), boxes={};
        for (let i=0;i<steps.options.length;i++) {
          steps.selectedIndex=i;
          steps.onchange();
          const lead=el('drawings').querySelector('.lead');
          await lead.querySelector('img').decode();
          const {x,width,height}=lead.getBoundingClientRect();
          (boxes[[x,width,height].map(Math.round)]??=[]).push(i+1);
        }
        return boxes;
      });
      assert.equal(Object.keys(boxes).length,1,id+' '+viewport.width+' '+JSON.stringify(boxes));
      await book.locator('#list').click();
    }
  }
  // A step that gathers many kinds of parts shows all of them too, upright and sideways.
  const many=lessonSteps('seesaw').findIndex(step=>step.tray?.split(' ').length>9);
  for (const viewport of [{width:768,height:1024},{width:1024,height:768}]) {
    await book.setViewportSize(viewport);
    await openRobot(book,'seesaw');
    await book.locator('#stepNumber').selectOption(String(many));
    assert.ok(await book.locator('#drawings [data-kind=parts]').evaluate(async tray=>{
      await Promise.all([...tray.querySelectorAll('img')].map(img=>img.decode()));
      el('place').scrollIntoView();
      return tray.getBoundingClientRect().bottom<=el('stepNext').parentElement.getBoundingClientRect().top+1;
    }),'seesaw parts '+viewport.width);
    await book.locator('#list').click();
  }
}

// Back and Next keep one place on every step, and close-ups and parts show above them without scrolling.
async function checkPlaces(book) {
  const size=book.viewportSize(), steps=book.locator('#stepNumber');
  const id=own.filter(id=>!models[id].boxed && !models[id].variantOf)
    .sort((a,b)=>models[b].steps.filter(step=>step.detail).length-models[a].steps.filter(step=>step.detail).length)[0];
  for (const viewport of [{width:1280,height:672},{width:800,height:1200},{width:390,height:760}]) {
    await book.setViewportSize(viewport);
    await openRobot(book,id);
    const {places,low,order}=await book.evaluate(async()=>{
      const steps=el('stepNumber'), places=new Set(), low=[], order=[];
      for (let i=0;i<steps.options.length;i++) {
        steps.selectedIndex=i;
        steps.onchange();
        el('place').scrollIntoView();
        await Promise.all([...el('drawings').querySelectorAll('img')].map(img=>img.decode()));
        const box=node=>node.getBoundingClientRect(), bar=box(el('stepNext').parentElement), next=box(el('stepNext'));
        places.add([bar.bottom===innerHeight,Math.round(next.left),Math.round(next.top)].join());
        const near=[...el('drawings').querySelectorAll('.closeUps .drawing')];
        if (near.some(view=>box(view).bottom>bar.top+1)) low.push(i+1);
        // The drawing, close-ups, parts and last the words.
        const words=document.querySelector('.course:not([hidden]) .chapter:not([hidden]) p:not([hidden]) .step');
        if (near.some(view=>box(view).bottom>box(words).top+1) ||
            near.length>1 && near.map(view=>view.dataset.kind).join()!=='detail,parts') order.push(i+1);
      }
      steps.selectedIndex=0;
      steps.onchange();
      return {places:[...places],low,order};
    });
    assert.equal(places.length,1,id+' '+viewport.width+' '+places);
    assert.match(places[0],/^true/);
    assert.deepEqual(order,[],id+' '+viewport.width);
    // A phone has room for the drawing first.
    if (viewport.width>=768) assert.deepEqual(low,[],id+' '+viewport.width);
    // Back on step 1 returns to the overview, and the focus goes with it.
    await book.locator('#stepPrev').click();
    assert.ok(await book.locator('#about').isVisible());
    assert.equal(await book.evaluate(()=>document.activeElement.id),'title');
    // A report from the overview is about the overview.
    if (await book.locator('#problem').isVisible()) {
      await book.locator('#problem').click();
      assert.match(new URL(await book.locator('#reportOpen').getAttribute('href')).searchParams.get('title'),/ · overview$/);
      await book.locator('#closeReport').click();
    }
    await book.locator('#list').click();
  }
  // Another part of a robot opens on its own overview.
  await openRobot(book,'quadcopter');
  await book.locator('#module').selectOption({index:1});
  assert.ok(await book.locator('#about').isVisible());
  await book.locator('#list').click();
  await book.setViewportSize(size);
}

// Adaptations keep the licence of their source. Our own drawings of a LEGO robot are CC BY-SA.
async function checkCredit(book,licence='https://creativecommons.org/licenses/by-nc-sa/4.0/') {
  const link=book.locator('#licence');
  assert.ok(await link.isVisible());
  assert.equal(await link.getAttribute('href'),licence);
  assert.match(await book.locator('#credits').textContent(),/Brick Studio.*LDraw\.org/);
}

async function checkCatalogue(book) {
  // Kinds are the way in. One row of each stays in view until a kind or a filter is chosen.
  const kinds=book.locator('#kinds button');
  assert.equal(await kinds.count(),Object.keys(read('lessons/kinds.yml')).length+1);
  const counts=(await book.locator('#kinds small').allTextContents()).map(Number);
  assert.equal(counts[0],counts.slice(1).reduce((a,b)=>a+b));
  assert.equal(await book.locator('#cards .grid.short').first().locator('>button:visible').count(),2);
  await kinds.nth(1).click();
  assert.equal(await book.locator('#cards .grid>button:visible').count(),counts[1]);
  await book.locator('#level').selectOption('easy');
  assert.ok(await book.locator('#cards .portrait').count()<counts[1]);
  assert.match(await book.locator('#cards .grid small').first().innerText(),/^Easy/);
  await book.locator('#clear').click();
  await kinds.first().click();
  // Words that no name or summary has still find their robots.
  for (const [word,ids] of [['sumo',['simple-sugo','triple-torque','sambot','flipper-sumo','four-wheel-sumo']],['grip',['robot-arm','gripp3r']],['сумо',['sambot']]]) {
    await book.locator('#find').fill(word);
    const found=await book.locator('#cards [data-id]').evaluateAll(cards=>cards.map(card=>card.dataset.id));
    for (const id of ids) assert.ok(found.includes(id),word+' '+id);
  }
  await book.locator('#clear').click();
  assert.equal(await book.locator('#others').count(),0);
  assert.equal(await book.locator('#moreRobots').textContent(),'More proprietary robots');
  assert.equal(await book.locator('#moreRobots').getAttribute('href'),'proprietary.html?lang=en');
  assert.ok(await book.locator('header #guideZoom').isVisible());
  assert.equal(await book.locator('#back').isVisible(),false);
  assert.ok(await book.locator('#lang').isVisible());
  const portraits=book.locator('#cards .portrait img');
  // Variants share a card with their parent while retaining separate guides.
  const publicIds=inventory.map(item=>item.id).filter(id=>!models[id]?.variantOf);
  assert.equal(await portraits.count(),publicIds.filter(cardPicture).length);
  assert.equal(await book.locator('#cards [data-id=domabot] img').count(),0);
  // The decoded covers together can exhaust the browser's image cache. Decode a copy of each and let it go.
  const pictures=await portraits.evaluateAll(async pics=>{
    const sizes=[];
    for (const img of pics) {
      const copy=new Image(), id=img.closest('button').dataset.id;
      copy.src=img.src;
      await copy.decode().catch(error=>{ throw Error(id+' cover: '+error.message); });
      sizes.push([id,img.getAttribute('src'),copy.naturalWidth,copy.naturalHeight]);
      copy.src='';
    }
    return sizes;
  });
  for(const [id,file,w,h] of pictures){
    // A card shows the version that has come furthest, which can have drawings of its own.
    const order=['green','yellow','red','white'], sure=id=>order.indexOf(statusOf(id).colour);
    const [best]=[id,...own.filter(other=>models[other].variantOf===id)].sort((a,b)=>sure(a)-sure(b));
    const [expected,width,height]=cardPicture(best);
    assert.equal(file,expected,id);
    if (width) assert.deepEqual([w,h],[width,height],id);
    else assert.ok(Math.max(w,h)>=1000,id);
  }
  // The introductions need a robot that was opened before.
  await openRobot(book,'discovery',false);
  await book.locator('#list').click();
  // Exercise every introduction without loading any external lesson or motor code.
  const published=await book.locator('#cards').evaluate(cards=>{
    const ids=[...cards.querySelectorAll('.grid>button')].map(b=>b.dataset.id);
    const saved=locale;
    for (const id of ids) {
      for (locale=0;locale<4;locale++) {
        introduction(id);
        const projects=[...el('ideas').children];
        const texts=projects.map(li=>{
          const sections=[...li.querySelectorAll('dd')].map(dd=>dd.textContent.trim());
          if (sections.length!==3 || sections.some(text=>!text)) throw Error(id+' '+locale);
          return li.querySelector('h3').textContent.trim()||'';
        });
        if (texts.length<3 || texts.length>5 || new Set(texts).size!==texts.length || texts.includes('') ||
            !el('summary').textContent.trim()) throw Error(id+' '+locale);
      }
    }
    locale=saved;
    return ids;
  });
  const external=require('./guides/proprietary/links.json');
  const drafts=require('./guides/work-in-progress.json');
  assert.ok(external.length && Object.keys(drafts).length);
  // Only a robot without steps of ours has no picture.
  assert.deepEqual(await book.locator('#cards .grid button:not(:has(.portrait))').evaluateAll(all=>all.filter(card=>
    card.querySelector('.mark').dataset.colour==='white').map(card=>card.dataset.id).sort()),
    publicIds.filter(id=>!cardPicture(id)).sort());
  for (const id of [...external.map(row=>row.id),...Object.keys(drafts)]) assert.ok(!published.includes(id),id);
  assert.deepEqual(published.sort(),publicIds.sort());
}

async function checkRovers(book) {
  const tabNames=read('labels.yml');
  for (const id of ['enterprise','discovery']) {
    const {sheets,chapters}=rover(id), pages=chapters.flatMap(chapter=>chapter.pages), count=pages.length;
    // From the start of the second chapter Next reaches a step, whose page and the one after it are looked at.
    const second=chapters[0].pages.length, page=pages[second+1], onwards=pages.indexOf(page+1);
    const tabName=tabNames[chapters[1].tab];
    assert.ok(chapters.length>2 && onwards>=0 && onwards!==second+1 && new Set(tabName).size===4,id);
    await openRobot(book,id);
    assert.equal(await book.locator('#reader').isVisible(),false);
    assert.equal(await book.locator('.course:visible .chapter:visible').count(),1);
    const tabs=book.locator('#chapters button');
    // The overview comes before the chapters.
    assert.equal(await tabs.count(),chapters.length+1);
    assert.equal(await book.locator('#guideNav').locator('button, select:visible').evaluateAll(controls=>
      ['list','buildTab','ideasTab','variantsTab'].every(id=>controls.some(control=>control.id===id))),true);
    const rowTops=await tabs.evaluateAll(buttons=>buttons.map(button=>button.getBoundingClientRect().top));
    assert.equal(new Set(rowTops).size,1,'all chapters use the same row');
    const stepTops=await book.locator('#workshop .stepBar > *').evaluateAll(controls=>
      controls.map(control=>control.getBoundingClientRect().top));
    assert.equal(new Set(stepTops).size,1,'Back, Step and Next share one row');
    const steps=book.locator('#stepNumber');
    assert.equal(await steps.locator('option').count(),count);
    assert.equal(await book.locator('.course:visible .sheets img').count(),sheets);
    assert.equal(await book.locator('.choice-exercise').count(),0);
    const translations=await book.locator('.course:visible .chapter h2,.course:visible .step').evaluateAll(nodes=>
      nodes.map(node=>Array.from(node.querySelectorAll('span[lang]'),item=>[item.lang,item.textContent.trim()])));
    assert.equal(translations.length,count+chapters.length);
    for (const row of translations) {
      assert.deepEqual(row.map(([lang])=>lang),['en','nb','ru','de']);
      assert.equal(new Set(row.map(([,line])=>line).filter(Boolean)).size,4);
    }
    for (let i=0;i<count;i++) {
      await steps.selectOption(String(i));
      assert.equal(await book.locator('.step:visible').getAttribute('data-step'),String(i+1));
      assert.equal(await book.locator('.drawing[data-kind=build]').count(),1);
      // Every picture is the staged drawing in full size. Part pictures keep a fixed canvas. Build drawings and
      // close-ups are cut to what they show, so they only have a floor that rules out a thumbnail.
      const shown=await book.locator('.drawing img').evaluateAll(async images=>{
        await Promise.all(images.map(img=>img.decode()));
        return images.map(img=>({src:img.getAttribute('src'),
          kind:img.closest('.inventory') ? 'part' : img.closest('.insets') ? 'detail' : 'build',
          size:[img.naturalWidth,img.naturalHeight],
          visible:img.getBoundingClientRect().width>0 && img.getBoundingClientRect().height>0}));
      });
      for (const {src,kind,size,visible} of shown) {
        const where=id+' step '+(i+1)+' '+src, file=src.replace('illustrations/cad/','');
        assert.ok(file!==src && visible,where);
        assert.deepEqual(size,pngSize(['lessons/cad-parts/','lessons/cad/'].map(folder=>folder+file)
          .find(name=>fs.existsSync(source(name)))),where);
        const floor=kind==='part' ? (/^1114[567]\.png$/.test(file) ? 240 : 640) : kind==='detail' ? 700 : 1000;
        assert.ok(Math.max(...size)>=floor,where+' '+size);
      }
      assert.ok(await book.locator('body').evaluate(b=>b.scrollWidth<=b.clientWidth+1));
    }
    assert.equal(await book.locator('#stepNext').isDisabled(),true);
    await tabs.nth(2).click();
    assert.equal(await steps.inputValue(),String(second));
    await book.locator('#stepNext').click();
    await book.locator('.drawing[data-kind=build]').click();
    await book.locator('#fitDetail').click();
    assert.equal(await book.locator('#detailScroll.big img').isVisible(),true);
    await book.keyboard.press('Escape');
    await book.locator('#largeDrawing').waitFor({state:'hidden'});
    await book.locator('#seePage').click();
    assert.equal(await book.locator('#page').inputValue(),String(page));
    await book.locator('#next').click();
    await book.locator('#toSteps').click();
    assert.equal(await steps.inputValue(),String(onwards));
    await book.locator('#variantsTab').click();
    assert.equal(await book.locator('#versions button').count(),3);
    assert.equal(await book.locator('#versions [aria-pressed=true]').getAttribute('data-version'),id);
    await book.locator('[data-version='+id+'-dual]').click();
    // Another version opens on its own overview and keeps the builder's place.
    await checkOverview(book,id+'-dual');
    await book.locator('#startBuild').click();
    assert.equal(await book.locator('#workshop').isVisible(),true);
    assert.match(await book.locator('#ports').textContent(),/1Left colour sensor.*3Right colour sensor/);
    assert.equal(await steps.inputValue(),String(onwards));
    for (const lang of ['nb','ru','de','en']) {
      await book.locator('#lang').selectOption(lang);
      await checkCredit(book);
      assert.equal(await book.inputValue('#lang'),lang);
      assert.equal(await steps.inputValue(),String(onwards));
      assert.equal(await book.locator('#versions [aria-pressed=true]').getAttribute('data-version'),id+'-dual');
      assert.equal(await book.locator('.step:visible span[lang]:visible').getAttribute('lang'),lang);
      assert.equal(await book.locator('.chapter:visible h2 span:visible').getAttribute('lang'),lang);
      assert.equal(await tabs.nth(2).textContent(),'2 · '+tabName[['en','nb','ru','de'].indexOf(lang)]);
      assert.ok(await book.locator('body').evaluate(b=>b.scrollWidth<=b.clientWidth+1));
    }
    await book.locator('#list').click();
  }
}

async function checkLessons(book) {
  // Every robot and attachment has a course, and each TRACK3R tool has a complete one of its own.
  const sections=new Set([...inventory.flatMap(row=>[row.id,...Object.keys(row.modules||{}).map(key=>row.id+'/'+key)]),
    ...Object.keys(read('lessons/track3r.yml'))]);
  assert.deepEqual((await book.locator('#guideContent .course').evaluateAll(all=>all.map(course=>course.id.slice(6)))).sort(),
    [...sections].sort());
  assert.equal(await book.locator('[data-id=mindcub3r],#guide-mindcub3r').count(),0);
  // An author's guide shows every building page as a step, once and in the order the lesson gives.
  for (const [id,{every}] of Object.entries(lessons).filter(([id,lesson])=>lesson.every && !own.includes(id))) {
    const pages=String(every).split(' ').flatMap(range=>{
      const [first,last=first]=range.split('-').map(Number);
      return Array.from({length:last-first+1},(_,i)=>first+i);
    });
    const shown=await book.locator('[id="guide-'+id+'"] .step:not([data-page="0"])').evaluateAll(rows=>rows.map(row=>Number(row.dataset.page)));
    assert.deepEqual(shown,pages,id);
  }
  // Every step of a lesson with our drawings keeps its drawing and the author's page beside it.
  for (const [id,lesson] of Object.entries(lessons).filter(([id,l])=>!l.every && l.pages>1 && !own.includes(id))) {
    const wanted=lessonSteps(id).map(step=>[step.plate||'',step.page??lesson.pageForPlate?.[step.plate]??0]);
    const rows=await book.locator('[id="guide-'+id+'"] .step').evaluateAll(rows=>rows.map(row=>
      [row.dataset.plate||'',Number(row.dataset.page)]));
    assert.deepEqual(rows,wanted,id);
  }
  // Guides drawn again in small steps: every step has our own drawing, and every building page of the author stands beside at least one of them.
  // The skipped DroidBot Jr pages show one loose part, a turn that the step before already shows, or pins that our guide fits later.
  // SamBot's pages 30 to 32 hang the EV3 on arms that block the battery. Our steps mount it otherwise, without them.
  for (const [id,count,pages,from,skipped,plain=0] of [['droidbot-jr',79,62,3,[3,19,23,29,36,37,43,44,45,56,60]],['sambot',67,50,2,[30,31,32]],
    ['im-possible-too',89,59,2,[]],['seesaw',43,16,2,[],1],['nxt-driving-base',36,24,1,[]]]) {
    const rows=await book.locator('#guide-'+id+' .chapter:not([data-service]) .step').evaluateAll(rows=>rows.map(row=>[row.dataset.step,row.dataset.plate||'',Number(row.dataset.page)]));
    assert.equal(rows.length,count,id);
    // DroidBot Jr's drawings are named after what each step adds, the others after its number.
    const drawn=id==='droidbot-jr' ? new Set(rows.map(row=>row[1]).filter(plate=>plate.startsWith(id+'-'))).size
      : rows.filter(([n,plate])=>new RegExp(id+'-step-0*'+n+'\\b').test(plate)).length;
    assert.equal(drawn,count-plain,id);
    const shown=[...new Set(rows.map(row=>row[2]))].filter(Boolean).sort((a,b)=>a-b);
    assert.deepEqual(shown,Array.from({length:pages-from+1},(_,i)=>i+from).filter(page=>!skipped.includes(page)),id);
  }
  await openRobot(book,'droidbot-jr');
  await checkCredit(book);
  assert.equal(await book.locator('#plateSource').isVisible(),false);
  assert.equal(await book.locator('#stepNumber option').count(),lessonSteps('droidbot-jr').length);
  await book.locator('#stepNumber').selectOption('34');
  assert.match(await book.locator('.step:visible').innerText(),/hollow end/);
  // The grey line beside our drawing says how the robot is seen.
  await book.locator('#stepNumber').selectOption('19');
  assert.match(await book.locator('#frameHint').innerText(),/The model is upside down\. Green frame: the same step seen from another side\.$/);
  // Our drawing stands beside the author's page, never instead of it.
  await book.locator('#stepNumber').selectOption('25');
  assert.equal(await book.locator('#drawings .sheetPreview').count(),1);
  const droidbotPlate=book.locator('#drawings .plate');
  assert.match(await droidbotPlate.getAttribute('src'),/droidbot-jr-caster-pins\.png$/);
  await droidbotPlate.evaluate(img=>img.decode());
  await book.locator('#list').click();
  await openRobot(book,'robot-arm');
  const arm=lessonSteps('robot-arm');
  assert.equal(await book.locator('#stepNumber option').count(),arm.length);
  await book.locator('#stepNumber').selectOption('19');
  assert.equal(bare(await book.locator('.step:visible span[lang]:visible').textContent()),bare(arm[19].text[0]));
  if (arm[19].page) assert.ok((await book.locator('#link').getAttribute('href')).endsWith('#page='+arm[19].page));
  await book.locator('#drawings .plate').evaluate(img=>img.decode());
  assert.equal(await book.locator('#plateSource').isVisible(),false);
  await book.locator('#list').click();
  // Wytch3 and TRACK3R have drawings made from Philippe Hurbain's model, and name him.
  for (const id of ['wytch3','track3r']) {
    await openRobot(book,id);
    const steps=book.locator('#stepNumber'), lesson=lessons[id], all=lessonSteps(id);
    const drawn=all.findIndex(step=>!step.plate), positions=drawn<0 ? all : all.slice(0,drawn);
    assert.ok(positions.length && positions.every(step=>step.text.length===4 && step.text.every(Boolean)),id);
    assert.equal(await book.locator('#guide-'+id+' .step[data-plate]').count(),all.filter(step=>step.plate).length);
    assert.equal(await steps.inputValue(),'0');
    assert.ok(await book.locator('#plateSource').isVisible());
    const middle=Math.min(22,positions.length-1);
    for (const [n,step] of positions.entries()) {
      if (n) await book.locator('#stepNext').click();
      assert.equal(await steps.inputValue(),String(n));
      const img=book.locator('#drawings .plate');
      const file='illustrations/assemblies/'+step.plate+'.png';
      assert.equal(await img.getAttribute('src'),file);
      assert.equal(await img.evaluate(async i=>{await i.decode();return Math.max(i.naturalWidth,i.naturalHeight);}),
        Math.max(...pngSize('lessons/cad-tracked/'+step.plate+'.png')));
      assert.equal(await book.locator('#seePage').isVisible(),!!(lesson.pages && step.page),id+' step '+(n+1));
      if (n===middle) {
        await book.locator('#drawings .drawing[data-kind]').first().click();
        assert.equal(await book.locator('#detailScroll img').getAttribute('src'),file);
        await book.locator('#closeDetail').click();
        for (const [i,lang] of ['en','nb','ru','de','en'].entries()) {
          await book.locator('#lang').selectOption(lang);
          assert.equal(await book.locator('html').getAttribute('lang'),lang);
          assert.equal(await steps.inputValue(),String(n));
          assert.equal(bare(await book.locator('.step:visible span[lang]:visible').textContent()),bare(step.text[i%4]));
          assert.ok(await book.locator('body').evaluate(b=>b.scrollWidth<=b.clientWidth+1));
        }
      }
    }
    // After the drawings the author's own pages go on.
    if (drawn>=0) {
      await book.locator('#stepNext').click();
      assert.equal(await book.locator('#seePage').isVisible(),true);
      assert.equal(await book.locator('#drawings .plate').count(),0);
    } else assert.equal(await book.locator('#stepNext').isDisabled(),true);
    if (lesson.license) await checkCredit(book,lesson.license);
    const paged=all.findIndex(step=>step.page && step.plate);
    if (lesson.pages && paged>=0) {
      await steps.selectOption(String(paged));
      await book.locator('#seePage').click();
      const original=book.locator('#picture');
      await original.evaluate(i=>i.decode());
      assert.ok((await original.getAttribute('src')).endsWith('/'+id+'/'+all[paged].page+'.webp'));
    }
    await book.locator('#list').click();
  }
  // A page with nearby pages offers to compare with them.
  {
    const [id,nearby]=Object.entries(require('./guides/related.json'))[0], [page,others]=Object.entries(nearby)[0];
    await openRobot(book,id);
    const index=await book.locator('#guide-'+id+' .step').evaluateAll(
      (steps,number)=>steps.findIndex(step=>Number(step.dataset.page)===number),Number(page));
    await book.locator('#stepNumber').selectOption(String(index));
    await book.locator('#seePage').click();
    const compare=book.locator('#compare button');
    assert.deepEqual(await compare.allTextContents(),others.map(other=>'Page '+other));
    await compare.last().click();
    assert.equal(await book.locator('#page').inputValue(),String(others.at(-1)));
    await book.locator('#list').click();
  }
}

async function checkPages(book) {
  for(const [id,{pages}] of Object.entries(require('./guides/cad/pages.json'))){
    await openRobot(book,id);
    await checkCredit(book);
    if(id==='droidbot-2'){
      // The guide combines original pages and individual assembly drawings.
      const built=builtSteps(id).length;
      assert.equal(await buildingSteps(book),built);
      for(let i=0;i<built;i++){
        await book.locator('#stepNumber').selectOption(String(i));
        const images=book.locator('#drawings img');
        assert.ok(await images.count()>0);
        await images.evaluateAll(pics=>Promise.all(pics.map(p=>p.decode())));
      }
      const final=book.locator('#drawings .plate');
      assert.match(await final.getAttribute('src'),/droidbot-2-final-check-p138[.]png$/);
      assert.equal(await final.evaluate(img=>img.naturalWidth),1500);
      await book.locator('#stepNumber').selectOption('0');
      await book.locator('#seePage').click();
      await book.locator('#page').fill('138');
      await book.locator('#page').press('Tab');
      await book.locator('#picture').evaluate(img=>img.decode());
      assert.match(await book.locator('#picture').getAttribute('src'),/droidbot-2[/]138[.]webp$/);
      await book.locator('#list').click();
      continue;
    }
    for(const n of pages){
      const index=await book.locator('#guide-'+id+' .step').evaluateAll(
        (steps,number)=>steps.findIndex(step=>Number(step.dataset.page)===number),n);
      assert.ok(index>=0,id+' page '+n);
      await book.locator('#stepNumber').selectOption(String(index));
      const pics=book.locator('#drawings img');
      assert.equal(await pics.count(),2);
      const [drawing,original]=await pics.evaluateAll(async images=>{
        await Promise.all(images.map(i=>i.decode()));
        return images.map(i=>i.src);
      });
      assert.ok(drawing.endsWith('/'+id+'-p'+n+'.png'));
      assert.ok(original.endsWith('/'+id+'/'+n+'.webp'));
      assert.ok(await book.locator('body').evaluate(b=>b.scrollWidth<=b.clientWidth+1));
    }
    await book.locator('#drawings .sheetPreview').click();
    assert.equal(await book.locator('#pageDetail .drawing').isVisible(),true);
    await book.locator('#pageDetail .drawing').click();
    await book.locator('#largeDrawing').waitFor();
    await book.keyboard.press('Escape');
    await book.locator('#list').click();
  }
}

async function checkModels(book,some) {
  for (const [id,[,,folder,views]] of some(Object.entries(require('./guides/cad/models.json')).filter(([,[,,folder]])=>folder))) {
    await openRobot(book,id);
    await checkCredit(book);
    assert.match(await book.locator('#description').getAttribute('href'),/RobotDesigns.html#panel/);
    const drawn=stepDrawings(id);
    const path=drawn?[]:require('./guides/cad/order.json')[id]?.map(r=>r[0])||[];
    const handset=id==='flipper-sumo'?1:0;
    const steps=book.locator('#stepNumber');
    assert.equal(await book.locator('#workshop select').count(),1);
    assert.equal(await steps.locator('option').count(),path.length?path.length+handset:await book.locator('.course:visible .step').count());
    const img=book.locator('#drawings .plate').last();
    if(drawn){
      // Our order for a model that its author published without steps: a drawing and its parts on every step.
      // The lesson gives the finished robot's page to one building step.
      const finished=lessonSteps(id).findIndex(step=>step.page===1);
      assert.ok(finished>=0 && finished<builtSteps(id).length &&
        lessonSteps(id).filter(step=>step.page===1).length===1,id);
      assert.equal(await steps.locator('option').count(),drawn);
      for(let i=0;i<drawn;i++){
        if(i) await book.locator('#stepNext').click();
        assert.ok((await img.getAttribute('src')).endsWith('/'+id+'-step-'+String(i+1).padStart(2,'0')+'.png'));
        assert.ok(await book.locator('#drawings img').evaluateAll(async pics=>{
          await Promise.all(pics.map(p=>p.decode()));
          return pics.every(p=>p.naturalWidth>0);
        }));
        // The author's finished robot stands beside our drawing of it. CyberBot goes on with an option.
        assert.equal(await book.locator('#drawings img[src$="/'+id+'/1.webp"]').count(),Number(i===finished));
      }
      assert.equal(await book.locator('#stepNext').isDisabled(),true);
      assert.ok(await book.locator('body').evaluate(b=>b.scrollWidth<=b.clientWidth+1));
      await steps.selectOption(String(finished));
    } else if(!path.length||handset){
      assert.ok((await img.getAttribute('src')).endsWith('/'+id+'.png'));
      assert.equal(await img.evaluate(async i=>{await i.decode();return Math.max(i.naturalWidth,i.naturalHeight);}),1440);
    }
    if(path.length){
      const overviews=new Set();
      for(const [i,n] of path.entries()){
        const position=i+handset;
        if(position) await book.locator('#stepNext').click();
        assert.equal(await steps.inputValue(),String(position));
        assert.ok((await img.getAttribute('src')).endsWith('/'+id+'-s'+n+'.png'));
        const parts=require('./guides/cad/trays.json')[id][n]?.split(' ')||[];
        assert.equal(await book.locator('#drawings .inventory img').count(),parts.length);
        assert.ok(await book.locator('#drawings img').evaluateAll(async pics=>{
          await Promise.all(pics.map(i=>i.decode()));
          return pics.every(i=>Math.max(i.naturalWidth,i.naturalHeight)===(i.classList.contains('plate')?1200:640));
        }));
        assert.ok(await book.locator('body').evaluate(b=>b.scrollWidth<=b.clientWidth+1));
        if([1,8,23,31,36].includes(Number(n))){
          await book.locator('#summaryView').click();
          const view=book.locator('#detailScroll img');
          await view.evaluate(i=>i.decode());
          overviews.add(await view.getAttribute('src'));
          assert.ok(await book.locator('#detailScroll p').textContent());
          await book.locator('#closeDetail').click();
          assert.equal(await steps.inputValue(),String(position));
        }
      }
      assert.deepEqual([...overviews],views.slice(handset).map(s=>'illustrations/cad/'+id+s+'.png'));
      assert.equal(await book.locator('#stepNext').isDisabled(),true);
      assert.equal(await book.locator('.step:visible').count(),1);
      await book.locator('#stepPrev').click();
      assert.equal(await steps.inputValue(),String(path.length+handset-2));
      await steps.selectOption('0');
      await book.locator('#chapters button').last().click();
      assert.ok((await img.getAttribute('src')).endsWith('-s23.png'));
    }
    await book.locator('#seePage').click();
    await book.locator('#picture').evaluate(img=>img.decode());
    await book.locator('#list').click();
  }
}

async function checkReader(book) {
  await book.locator('#find').fill('554');
  assert.equal(await book.locator('[data-id=fll-554]').count(),0);
  assert.equal(await book.locator('#guide-fll-554').count(),0);
  const sources=JSON.parse(require('node:fs').readFileSync('dist/editor/sources.json','utf8'));
  assert.equal(Object.hasOwn(sources,'fll-554'),false);
  await book.locator('#find').fill('Easy Bot');
  assert.equal(await book.locator('[data-id=fll-263],#guide-fll-263').count(),0);
  assert.equal(Object.hasOwn(sources,'fll-263'),false);
  await book.locator('#find').fill('enterprise');
  await openRobot(book,'enterprise');
  const {sheets,chapters}=rover('enterprise');
  await book.locator('#chapters button').nth(3).click();
  await book.locator('#seePage').click();
  assert.equal(await book.locator('#page').inputValue(),String(chapters[2].pages[0]));
  await book.locator('#picture').evaluate(image=>image.decode());
  assert.equal(await book.locator('#picture').evaluate(image=>image.naturalWidth),1701);
  assert.equal(await book.locator('#ports').isVisible(),false);
  await book.locator('#page').fill(String(sheets));
  await book.locator('#page').press('Tab');
  assert.ok(await book.locator('#ports').isVisible());
  await book.locator('#prev').click();
  assert.equal(await book.locator('#ports').isVisible(),false);
  await book.locator('#page').fill('1');
  await book.locator('#page').press('Tab');
  await book.locator('#next').click();
  assert.equal(await book.locator('#page').inputValue(),'2');
  await book.locator('#overview').click();
  await book.locator('#thumbs button').first().click();
  assert.equal(await book.locator('#page').inputValue(),'1');
  for (const language of ['de','ru','nb','en']) {
    await book.locator('#lang').selectOption(language);
    assert.equal(await book.locator('html').getAttribute('lang'),language);
    assert.ok(await book.locator('#reader').isVisible());
    assert.equal(await book.locator('#page').inputValue(),'1');
  }
}

// Every check starts with a fresh page, so several run side by side.
const desktop={width:1250,height:800}, phone={width:390,height:820};
function checks(some) {
  const parts=(name,check,ids,size)=>Array.from({length:Math.ceil(ids.length/6)},(_,i)=>ids.slice(i*6,i*6+6))
    .map(ids=>[name+' '+ids.join(', '),size,book=>check(book,ids)]);
  return [
    ...parts('own guides',checkOwn,some(own),phone),
    ...parts('tablets',checkTablets,some(close),desktop),
    ['batteries',phone,book=>checkBatterySteps(book,some)],
    ['models',phone,book=>checkModels(book,some)],
    ['guide page',desktop,require('./test-page.cjs')],
    ['lessons',phone,checkLessons],
    ['rovers',phone,checkRovers],
    ['compact guide',desktop,checkCompactGuide],
    ['step page',desktop,checkStepPage],
    ['places',desktop,checkPlaces],
    ['boxes',desktop,checkBoxes],
    ['reports',phone,checkReports],
    ['pages',phone,checkPages],
    ['catalogue',phone,checkCatalogue],
    ['lines',phone,checkLines],
    ['reader',desktop,checkReader]
  ];
}

// Words behind the command choose checks by name, so a repair needs only its own: node test-guides.cjs catalogue.
// With --third the checks that repeat for each guide look at every third one, each day at the next.
(async()=>{
  process.chdir(__dirname);
  const third=process.argv.includes('--third'), day=Math.floor(Date.now()/864e5)%3;
  const words=process.argv.slice(2).filter(word=>!word.startsWith('--')), failed=[];
  const waiting=checks(third ? ids=>ids.filter((_,i)=>i%3===day) : ids=>ids)
    .filter(([name])=>!words.length || words.some(word=>name.includes(word))), total=waiting.length;
  assert.ok(total,'No check has this name');
  const url=pathToFileURL(path.resolve('dist/editor/build.html')).href;
  const lane=async()=>{
    const browser=await chromium.launch({channel:process.platform==='win32' ? 'msedge' : 'chromium',args:['--disable-background-networking']});
    try {
      while (waiting.length) {
        const [name,viewport,check,again]=waiting.shift(), from=Date.now();
        const context=await browser.newContext({viewport,offline:true}), book=await context.newPage(), errors=[];
        book.on('pageerror',error=>errors.push(error.message));
        try {
          await book.goto(url);
          await check(book);
          assert.deepEqual(errors,[]);
          console.log(name+' · '+Math.round((Date.now()-from)/1000)+' s');
        } catch (error) {
          console.error(name+' failed\n',error);
          if (again) failed.push(name);
          else waiting.push([name,viewport,check,true]);
        }
        await context.close();
      }
    } finally { await browser.close(); }
  };
  await Promise.all(Array.from({length:Math.min(4,availableParallelism())},lane));
  assert.deepEqual(failed,[]);
  console.log(total+' guide checks passed, with '+(third ? 'a third of the guides (part '+(day+1)+' of 3).' : 'every guide.'));
})().catch(error=>{ console.error(error); process.exitCode=1; });
