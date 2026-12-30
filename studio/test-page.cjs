// The guide page: paper, keyboard focus, set filter, short notes, picture boxes and the explanation of the mark.
const assert=require('node:assert/strict');

module.exports=async book=>{
  // Start from a clean catalogue, whatever ran before.
  await book.reload();
  const size=book.viewportSize();
  const list=async()=>{ if (await book.locator('#list').isVisible()) await book.locator('#list').click(); };
  const card=id=>book.locator('#cards [data-id="'+id+'"]');
  const open=async id=>{ await list(); await card(id).dispatchEvent('click'); };
  const lastStep=()=>book.locator('#stepNumber').evaluate(steps=>{ steps.selectedIndex=steps.dataset.built-1; steps.onchange(); });
  await book.setViewportSize({width:1280,height:800});
  await book.locator('#lang').selectOption('en');

  // Paper carries the mark, and the warning of a guide that is not checked.
  const checked=await book.evaluate(()=>{ const before=status.nxtbot; status.nxtbot='review-pending'; drawCards(); return before; });
  for (const [id,mark,warns] of [['nxtbot','Not checked yet',true],['bobb3e','Built with real bricks',false]]) {
    await open(id);
    await book.evaluate(()=>dispatchEvent(new Event('beforeprint')));
    const sheet=book.locator('#printSheet');
    assert.deepEqual(await sheet.locator('.mark').allTextContents(),[mark],id);
    assert.deepEqual(await sheet.locator('.warning').allTextContents(),
      warns ? ['This guide is not checked yet. Some steps may not fit.'] : [],id);
    await book.evaluate(()=>dispatchEvent(new Event('afterprint')));
    // A printed step has the mark in its head, and the same warning. It stays on one sheet.
    await book.locator('#startBuild').click();
    const printed=await book.pdf({format:'A4'});
    assert.equal(printed.toString('latin1').match(/\/Type \/Page\b/g).length,1,id+' step sheets');
    await book.evaluate(()=>dispatchEvent(new Event('beforeprint')));
    assert.deepEqual(await sheet.locator('.printHead .mark').allTextContents(),[mark],id);
    assert.deepEqual(await sheet.locator('.mark').allTextContents(),[mark],id);
    assert.deepEqual(await sheet.locator('.warning').allTextContents(),
      warns ? ['This guide is not checked yet. Some steps may not fit.'] : [],id);
    await book.evaluate(()=>dispatchEvent(new Event('afterprint')));
  }
  await book.evaluate(before=>{ status.nxtbot=before; drawCards(); },checked);

  // A4 export uses the selected guide and language without advancing the reader.
  await open('bobb3e');
  await book.locator('#lang').selectOption('de');
  const print=book.locator('#printGuide'), from=book.locator('#printFrom'), to=book.locator('#printTo');
  const prepare=book.locator('#preparePrint'), sheets=book.locator('#printSheet .printLeaf');
  const position=()=>book.evaluate(()=>[el('startBuild').textContent,el('stepNumber').selectedIndex,el('about').hidden]);
  const before=await position();
  await book.evaluate(()=>{ window.printed=0; window.print=()=>window.printed++; });
  await print.click();
  assert.equal(await book.locator('#printTitle').textContent(),'Anleitung drucken · A4');
  assert.equal(await from.inputValue(),'0');
  assert.equal(Number(await to.inputValue()),await book.locator('#stepNumber option').count());
  await prepare.click();
  await book.locator('#cancelPrint').click();
  assert.deepEqual(await position(),before);
  await print.click();
  await to.selectOption('2');
  assert.equal(await book.locator('#printStatus').textContent(),'A4-Blätter · 3');
  // A missing drawing leaves the selection available to try again.
  await book.evaluate(()=>{
    const decode=HTMLImageElement.prototype.decode;
    HTMLImageElement.prototype.decode=function(){
      HTMLImageElement.prototype.decode=decode;
      return Promise.reject(new Error('Missing picture'));
    };
  });
  await prepare.click();
  await book.waitForFunction(()=>!el('preparePrint').disabled);
  assert.match(await book.locator('#printStatus').textContent(),/Ein Bild fehlt/);
  assert.equal(await book.evaluate(()=>window.printed),0);
  assert.equal(await sheets.count(),0);
  await prepare.click();
  await book.waitForFunction(()=>window.printed===1);
  assert.deepEqual(await sheets.locator('.printHead b').allTextContents(),
    await from.locator('option').evaluateAll(rows=>rows.slice(0,3).map(row=>row.text)));
  assert.equal(await sheets.locator('button,select,input,[id]').count(),0);
  assert.equal(await sheets.locator('.printPicture img').count(),3);
  const pdf=(await book.pdf({preferCSSPageSize:true})).toString('latin1');
  assert.equal(pdf.match(/\/Type \/Page\b/g).length,3);
  const [,width,height]=pdf.match(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/);
  assert.ok(Math.abs(width-595)<1 && Math.abs(height-842)<1,'A4 portrait');
  assert.equal(await sheets.count(),0);
  assert.deepEqual(await position(),before);
  // The last assembly sheet carries the port list, the battery sheet does not.
  await print.click();
  const last=Number(await book.locator('#stepNumber').getAttribute('data-built'));
  await from.selectOption(String(last));
  await to.selectOption(String(last+1));
  await prepare.click();
  await book.waitForFunction(()=>window.printed===2);
  assert.deepEqual(await sheets.evaluateAll(rows=>rows.map(row=>!!row.querySelector('.printPorts'))),[true,false]);
  await book.evaluate(()=>{ dispatchEvent(new Event('afterprint')); delete window.print; delete window.printed; });
  await book.locator('#lang').selectOption('en');

  // The question moves to the last building step and back, and the keyboard focus goes with it.
  await open('nxtbot');
  await book.locator('#startBuild').click();
  const built=Number(await book.locator('#stepNumber').getAttribute('data-built'));
  const where=()=>book.evaluate(()=>[document.activeElement.id,!!document.querySelector('#workshop #feedback.done'),
    el('stepNumber').selectedIndex]);
  for (const id of ['problem','builtIt']) {
    await lastStep();
    await book.locator('#'+id).focus();
    for (const [key,done,at] of [['ArrowLeft',false,built-2],['ArrowLeft',false,built-3],
      ['ArrowRight',false,built-2],['ArrowRight',true,built-1]]) {
      await book.keyboard.press(key);
      assert.deepEqual(await where(),[id,done,at],id+' '+key);
    }
  }

  // The set filter finds every guide by the set number that its card shows.
  await list();
  const numbered=await book.locator('#cards .grid>button').evaluateAll(cards=>cards.flatMap(card=>{
    const number=card.querySelector('small').textContent.match(/LEGO (\d+)$/)?.[1];
    return number ? [[card.dataset.id,number]] : [];
  }));
  assert.ok(numbered.some(([id])=>id==='egg-decorator'));
  for (const [set,number] of [['home','31313'],['core','45544']]) {
    await book.locator('#kit').selectOption(set);
    for (const [id,shown] of numbered) assert.equal(await card(id).count(),shown===number ? 1 : 0,id+' '+set);
  }
  await book.locator('#kit').selectOption('');

  // With only short notes of ours, the original guide is the first and main button of the overview.
  const original=book.locator('#originalGuide'), start=book.locator('#startBuild');
  const fill=locator=>locator.evaluate(node=>getComputedStyle(node).backgroundColor);
  await open('bobb3e');
  const mint=await fill(start);
  assert.equal(await original.isVisible(),false);
  for (const id of ['explor3r','egg-decorator','balanc3r']) {
    for (const [width,height] of [[1280,800],[390,844],[844,390]]) {
      await book.setViewportSize({width,height});
      await open(id);
      for (const [lang,words,notes] of [['nb',/Originalveiledning/,/korte notater/],['ru',/Оригинальная инструкция/,/подсказ/],
        ['de',/Originalanleitung/,/Hinweise/],['en',/Original guide/,/short notes/]]) {
        await book.locator('#lang').selectOption(lang);
        assert.match(await original.textContent(),words,id);
        assert.match(await book.locator('#facts').textContent(),notes,id);
        assert.match(await book.locator('#shortNotes').innerText(),notes,id);
        assert.ok(await book.locator('#about .stepBar').evaluate(bar=>{
          const [first,second]=[...bar.children].map(node=>node.getBoundingClientRect());
          return bar.firstElementChild.id==='originalGuide' && first.right<=second.left &&
            Math.abs(first.top-second.top)<1 && second.right<=innerWidth && first.bottom<=innerHeight &&
            [...bar.children].every(node=>node.scrollWidth<=node.clientWidth+1);
        }),id+' '+width+' '+lang);
      }
      assert.equal(await original.getAttribute('href'),
        await book.locator('#link').evaluate(link=>link.href.replace(/#.*/,'')),id);
      assert.equal(await original.getAttribute('target'),'_blank');
      assert.equal(await fill(original),mint,id);
      assert.notEqual(await fill(start),mint,id);
      assert.equal(await start.textContent(),'Our short notes',id);
    }
    await start.click();
    assert.match(await book.locator('#stepNumber').evaluate(steps=>steps.selectedOptions[0].text),/^Note 1 \/ \d+$/,id);
    await book.locator('#stepNext').click();
    const spoken=()=>Promise.all(['#stepNumber','#stepPrev','#stepNext'].map(part=>book.locator(part).getAttribute('aria-label')));
    for (const [lang,names,button,again] of [
      ['nb',['Notat','Forrige notat','Neste notat'],'Skriv ut notatet',/^Fortsett · Notat 2 \//],
      ['ru',['Подсказка','Предыдущая подсказка','Следующая подсказка'],'Напечатать эту подсказку',/^Продолжить · Подсказка 2 \//],
      ['de',['Hinweis','Vorheriger Hinweis','Nächster Hinweis'],'Hinweis drucken',/^Weiterlesen · Hinweis 2 \//],
      ['en',['Note','Previous note','Next note'],'Print this note',/^Continue · Note 2 \//]]) {
      await book.locator('#lang').selectOption(lang);
      assert.deepEqual(await spoken(),names,id+' '+lang);
      assert.equal(await book.locator('#printStep').textContent(),button,id);
      await book.locator('#chapters button').first().click();
      assert.match(await start.textContent(),again,id+' '+lang);
      await start.click();
    }
    await book.locator('#problem').click();
    assert.match(new URL(await book.locator('#reportOpen').getAttribute('href')).searchParams.get('title'),/ · note 2$/,id);
    await book.locator('#closeReport').click();
  }
  // Every other guide still counts steps.
  await open('bobb3e');
  await book.locator('#startBuild').click();
  assert.equal(await book.locator('#stepNext').getAttribute('aria-label'),'Next step');
  assert.equal(await book.locator('#printStep').textContent(),'Print this step');

  // A guide keeps one box for its main picture on every building step. Where the guide is made of the author's slides,
  // no picture is higher than a slide at its width, so no empty height pushes the words down.
  const slides=['nxt-rov3r','droidbot-2','simple-sugo'];
  const boxes=async id=>{
    await open(id);
    // The card of Simple SuGo opens its other version. The one with the slides is asked for by name.
    if (id==='simple-sugo') await book.locator('#versions [data-version="simple-sugo"]').dispatchEvent('click');
    await book.locator('#startBuild').click();
    const found=await book.evaluate(async()=>{
      const steps=el('stepNumber'), found={}, high=[];
      for (let i=0;i<steps.dataset.built;i++) {
        steps.selectedIndex=i;
        steps.onchange();
        const lead=el('drawings').querySelector('.lead');
        await lead.querySelector('img').decode();
        const {x,width,height}=lead.getBoundingClientRect();
        (found[[x,width,height].map(Math.round)]??=[]).push(i+1);
        const picture=lead.querySelector(':scope>img')?.getBoundingClientRect();
        if (picture && picture.height>.75*picture.width+1) high.push(i+1);
      }
      return {found,high};
    });
    const where=id+' '+book.viewportSize().width+' ';
    assert.equal(Object.keys(found.found).length,1,where+JSON.stringify(found.found));
    if (slides.includes(id)) assert.deepEqual(found.high,[],where+'higher than a slide');
  };
  await book.setViewportSize({width:768,height:1024});
  for (const id of ['driving-bas3','nxt-rov3r']) await boxes(id);
  await book.setViewportSize({width:1024,height:768});
  for (const id of ['nxt-rov3r','droidbot-2']) await boxes(id);
  // Pages cut to their drawings, on upright tablets.
  for (const viewport of [{width:768,height:1024},{width:810,height:1010}]) {
    await book.setViewportSize(viewport);
    for (const id of ['homi3','porter','simple-sugo','droidbot-2']) await boxes(id);
  }
  // A zoomed computer window.
  await book.setViewportSize({width:1280,height:900});
  for (const zoomed of [150,300]) {
    await book.evaluate(value=>zoom(value),zoomed);
    for (const id of ['nxt-rov3r','droidbot-2']) await boxes(id);
  }
  await book.evaluate(()=>zoom(100));
  // A phone shows the pages of a photo guide without the label line, as before. DroidBot 2.0 has drawings of ours on most
  // steps, and its pages keep the line.
  await book.setViewportSize({width:390,height:844});
  for (const [id,shown] of [['nxt-rov3r',false],['droidbot-2',true]]) {
    await open(id);
    await book.locator('#startBuild').click();
    await book.locator('#stepNumber').evaluate(steps=>{ steps.selectedIndex=0; steps.onchange(); });
    assert.equal(await book.locator('#drawings .lead.sheetPreview>b').isVisible(),shown,id);
  }

  // Very many kinds of parts: the same box on an upright tablet, the parts above Back and Next, and one sheet of paper.
  await book.setViewportSize({width:768,height:1024});
  for (const viewport of [{width:768,height:1024},{width:810,height:1010}]) {
    await book.setViewportSize(viewport);
    await boxes('seesaw');
    const many=await book.evaluate(()=>{
      const steps=el('stepNumber');
      const at=[...courses.get('seesaw').querySelectorAll('.step')]
        .findIndex(step=>step.dataset.tray?.split(' ').length>9);
      steps.selectedIndex=at;
      steps.onchange();
      return at;
    });
    assert.ok(many>=0);
    assert.ok(await book.locator('#drawings [data-kind=parts]').evaluate(async tray=>{
      await Promise.all([...tray.querySelectorAll('img')].map(img=>img.decode()));
      el('place').scrollIntoView();
      return tray.getBoundingClientRect().bottom<=el('stepNext').parentElement.getBoundingClientRect().top+1;
    }),'seesaw parts '+viewport.width);
  }
  for (const landscape of [false,true]) {
    const paper=await book.pdf({format:'A4',landscape});
    assert.equal(paper.toString('latin1').match(/\/Type \/Page\b/g).length,1,'seesaw sheets, landscape '+landscape);
  }

  // The explanation of the mark keeps a width for whole words, under a short name too.
  for (const [width,id,lang] of [[390,'homi3','ru'],[360,'nxtbot','nb'],[320,'homi3','de'],
    [768,'puppy','de'],[1280,'puppy','de'],[1920,'homi3','ru']]) {
    await book.setViewportSize({width,height:740});
    await open(id);
    await book.locator('#lang').selectOption(lang);
    await book.locator('#sure summary').click();
    const why=await book.locator('#why').boundingBox();
    assert.ok(why.width>=Math.min(.9*width,320)-1 && why.x>=0 && why.x+why.width<=width,id+' '+width+' '+why.width);
    await book.locator('#sure summary').click();
  }
  await book.locator('#lang').selectOption('en');
  await list();
  await book.setViewportSize(size);
};
