// Check the sound controls in the same real editor as the rest of the palette.
const assert = require('node:assert/strict');
module.exports = async function checkMusic({page,click,language,asPython}) {
  await language('en');
  const named = [{op:'start',args:[],body:[{op:'note',args:[60,.75]}]}];
  const before = await page.evaluate(program=>{
    editor.load(program);
    const saved=editor.snapshot();
    saved.blocks.blocks[0].next.block.inputs.A0.shadow.type='lit_number';
    editor.restore(saved);
    return editor.outline()[1].words;
  },named);
  assert.equal(before,'play note C4 for 0.75 s');
  const edit = async (type,slot,value,invalid=false) => {
    await page.evaluate(([type,slot])=>{
      const b=editor.workspace.getBlocksByType(type)[0].getInputTargetBlock(slot);
      b.getSvgRoot().setAttribute('data-edit','sound');
    },[type,slot]);
    const target=page.locator('[data-edit=sound]');
    await target.click();
    const input=page.locator('.blocklyHtmlInput:visible');
    await input.fill(value);
    if (invalid) await page.waitForSelector('.blocklyHtmlInput[aria-invalid=true]:visible');
    await input.press('Enter');
    await target.evaluate(el=>el.removeAttribute('data-edit'));
  };
  const pitch=()=>page.evaluate(async ()=>{
    const program=editor.read(), note=editor.workspace.getBlocksByType('ev_note')[0];
    const {events}=await send('simulate',{program});
    return [note.getInputTargetBlock('A0').getField('VALUE').getText(),program[0].body[0].args,
      events[0][2],(await send('compile',{program})).digest];
  });
  const initial=await pitch();
  assert.deepEqual(initial.slice(0,3),['C4',['C4',.75],262]);
  let sharp;
  for (const value of ['80','g#5','G♯5','Ab5','A♭5']) {
    await edit('ev_note','A0',value);
    const result=await pitch();
    assert.deepEqual(result.slice(0,3),['G♯5',['G#5',.75],831]);
    sharp ??= result;
    assert.deepEqual(result,sharp);
  }
  await edit('ev_note','A0','H?',true);
  assert.deepEqual(await pitch(),sharp);
  await edit('ev_note','A0','C4');
  assert.deepEqual(await pitch(),initial);
  await click('python');
  assert.match(await asPython(),/robot\.note\('C4', 0\.75\)/);
  await require('./type-python.cjs')(page,
    'tempo_bpm = 120\nnote_pitch = 60\nrobot.note(note_pitch, 60 / tempo_bpm)\nrobot.wait(30 / tempo_bpm)');
  await click('blocks');
  const check = () => page.evaluate(async ()=>{
    const program=editor.read();
    const {events,seconds}=await send('simulate',{program,seconds:30});
    const {digest}=await send('compile',{program});
    const types=editor.workspace.getAllBlocks(false).filter(b=>!b.isShadow()).map(b=>b.type).sort();
    return {types,tone:events[0].slice(2,4),seconds,digest};
  });
  const quarter=await check();
  assert.deepEqual(quarter.types,['ev_pitch','ev_rest','ev_rhythm','ev_set_pitch','ev_start','ev_tempo']);
  assert.deepEqual(quarter.tone,[262,.5]);
  assert.equal(quarter.seconds,.75);
  assert.ok(quarter.digest);
  for (const lang of ['nb','ru','de','en']) {
    await language(lang);
    assert.deepEqual(await check(),quarter);
    const options=await page.evaluate(()=>{
      const note=editor.workspace.getBlocksByType('ev_rhythm')[0];
      const field=note.getField('A1');
      field.getSvgRoot().setAttribute('data-test','length');
      return field.getOptions().map(option=>option[0]);
    });
    await page.locator('[data-test=length]').click();
    const menu=page.locator('.blocklyDropDownDiv:visible .blocklyMenuItem');
    assert.deepEqual((await menu.allTextContents()).map(word=>word.trim()),options);
    await menu.filter({hasText:/^⅛ /}).click();
    assert.deepEqual((await check()).tone,[262,.25]);
    await page.evaluate(()=>editor.workspace.getBlocksByType('ev_rhythm')[0].setFieldValue('quarter','A1'));
  }
  await edit('ev_tempo','A0','0');
  await click('compile');
  assert.ok(await page.evaluate(()=>$('warning').textContent.includes(t('tempoTip'))));
  await edit('ev_tempo','A0','60');
  await edit('ev_set_pitch','A0','A4');
  for (const [i,beats] of [16,8,6,4,2,1,.5,.25,.125,3,1.5,.75].entries()) {
    await page.evaluate(i=>{
      const b=editor.workspace.getBlocksByType('ev_rhythm')[0];
      b.setFieldValue(b.getField('A1').getOptions()[i][1],'A1');
    },i);
    const result=await check();
    assert.deepEqual(result.tone,[440,beats]);
    assert.equal(result.seconds,beats+.5);
    assert.ok(result.digest);
  }
  await click('python');
  assert.match(await asPython(),/robot\.note\(note_pitch, \(?45 \/ tempo_bpm\)?\)/);
  await require('./type-python.cjs')(page,
    'import math\nrobot.beep(round(442 * math.exp((69 - 69) * math.log(2) / 12)), 0.25)');
  await click('blocks');
  assert.ok((await check()).types.includes('ev_frequency'));
  assert.deepEqual((await check()).tone,[442,.25]);
  await edit('ev_frequency','A0','C4');
  assert.deepEqual((await check()).tone,[263,.25]);
  await click('python');
  assert.match(await asPython(),/60 - 69/);
  await require('./type-python.cjs')(page,
    'import math\nrobot.beep(round(442 * math.exp((note_pitch - 69) * math.log(2) / 12)), 0.25)');
  await click('blocks');
  for (const button of ['compile','simulate']) {
    await click(button);
    assert.ok(await page.evaluate(()=>$('warning').textContent.includes(t('pitchTip'))));
  }
};
