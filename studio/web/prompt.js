// Blockly asks for typed values through the browser's own prompt on tablets and phones.
// Inside an app that prompt has a file address for a title and the wrong language.
// The tap that opens a panel ends in a click at the same place. It must not press what has just appeared there.
function letTapPass(panel) {
  panel.style.pointerEvents = 'none';
  const free = () => {
    clearTimeout(timer);
    window.removeEventListener('click',free,true);
    panel.style.pointerEvents = '';
  };
  const timer = setTimeout(free,400);
  window.addEventListener('click',free,true);
}
let askedField = null;
function askingFor(field,show) {
  askedField = field;
  try { show(); } finally { askedField = null; }
}
Blockly.dialog.setPrompt((message,value,answer) => {
  const dialog = $('value'), text = $('valueText'), sign = $('valueSign'), field = askedField;
  const number = field instanceof Blockly.FieldNumber && Number.isFinite(Number(value));
  $('valueTitle').textContent = message;
  $('valueCancel').textContent = t('cancel');
  $('valueDone').textContent = t('ownDone');
  text.value = value;
  text.inputMode = number ? 'decimal' : 'text';
  // Some number keyboards have no minus.
  sign.hidden = !number;
  sign.onclick = () => {
    text.value = /^\s*[-−]/.test(text.value) ? text.value.replace(/^\s*[-−]/,'') : '-'+text.value;
    text.focus();
    check();
  };
  function check() {
    const wrong = field instanceof Blockly.FieldNumber &&
      (!text.value.trim() || !Number.isFinite(Number(field.getValueFromEditorText_(text.value))));
    text.setAttribute('aria-invalid',String(wrong));
    $('valueDone').disabled = wrong;
  }
  text.oninput = check;
  check();
  $('valueCancel').onclick = () => dialog.close('cancel');
  dialog.returnValue = 'cancel';
  dialog.onclose = () => answer(dialog.returnValue === 'done' ? text.value : null);
  dialog.showModal();
  letTapPass(dialog);
  text.focus();
  text.select();
});
