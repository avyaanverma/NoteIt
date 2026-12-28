export function editorDocument(initial: string, color: string, fontSize: number) {
  const encoded = JSON.stringify(initial).replace(/</g, '\\u003c');
  return {
    html: `<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-noteit'; base-uri 'none'; form-action 'none'">
<style>
body{margin:0;font-family:Roboto,sans-serif;color:${color}}
#editor{min-height:70vh;padding:12px 16px 120px;font-size:${fontSize}px;line-height:1.45;outline:none;overflow-wrap:anywhere}
blockquote{border-left:3px solid #8E8E93;margin-left:0;padding-left:12px}
pre{background:#1C1C1E;color:white;padding:12px;white-space:pre-wrap}
a{color:#B78119} input{width:18px;height:18px}
</style></head><body><div id="editor" contenteditable="true"></div>
<script nonce="noteit">
const editor = document.getElementById('editor');
const allowed = new Set('DIV P BR B STRONG I EM U S STRIKE H1 H2 H3 H4 H5 H6 UL OL LI BLOCKQUOTE PRE CODE A INPUT SPAN HR'.split(' '));
function clean(html) {
  const template = document.createElement('template');
  template.innerHTML = html;
  for (const element of template.content.querySelectorAll('*')) {
    const tag = element.tagName;
    if (!allowed.has(tag) || (tag === 'INPUT' && element.type !== 'checkbox')) {
      if (['SCRIPT','STYLE','IFRAME','OBJECT','SVG','MATH','TEMPLATE'].includes(tag.toUpperCase())) element.remove();
      else element.replaceWith(...element.childNodes);
      continue;
    }
    const href = element.getAttribute('href');
    const checked = element.hasAttribute('checked');
    const weight = element.style.fontWeight;
    const italic = element.style.fontStyle === 'italic';
    const decoration = (element.style.textDecorationLine || element.style.textDecoration).split(' ');
    for (const attribute of Array.from(element.attributes)) element.removeAttribute(attribute.name);
    // Rebuild only fixed formatting values. Never copy the original CSS.
    if (['bold', '700', '800', '900'].includes(weight)) element.style.fontWeight = 'bold';
    if (italic) element.style.fontStyle = 'italic';
    const lines = ['underline', 'line-through'].filter(line => decoration.includes(line));
    if (lines.length) element.style.textDecoration = lines.join(' ');
    if (tag === 'A' && /^https?:\\/\\//i.test(href)) element.setAttribute('href', href);
    if (tag === 'INPUT') {
      element.type = 'checkbox';
      element.checked = checked;
      element.toggleAttribute('checked', checked);
    }
  }
  return template.content;
}
editor.append(clean(${encoded}));
let timer, firstInput, composing = false, selection, previous = editor.innerHTML, revision = 0;
function send(request) {
  clearTimeout(timer);
  firstInput = undefined;
  const html = editor.innerHTML;
  if (previous === html) {
    if (!request) return;
    // Opening a note alone must not rewrite its stored HTML with the cleaned DOM.
    if (!revision) {
      window.ReactNativeWebView.postMessage(JSON.stringify({request, unchanged:true, revision:0}));
      return;
    }
  }
  previous = html;
  window.ReactNativeWebView.postMessage(JSON.stringify({html, text: editor.innerText ?? editor.textContent ?? "", request, revision: ++revision}));
}
function changed() {
  clearTimeout(timer);
  if (!composing) {
    firstInput ??= Date.now();
    timer = setTimeout(() => send(), Math.max(0, Math.min(80, 400 - (Date.now() - firstInput))));
  }
}
editor.addEventListener('input', changed);
editor.addEventListener('compositionstart', () => { composing = true; clearTimeout(timer); });
editor.addEventListener('compositionend', () => { composing = false; changed(); });
editor.addEventListener('blur', () => send());
editor.addEventListener('change', event => {
  if (event.target.type === 'checkbox') {
    event.target.toggleAttribute('checked', event.target.checked);
    changed();
  }
});
editor.addEventListener('click', event => { if (event.target.closest('a')) event.preventDefault(); });
editor.addEventListener('drop', event => event.preventDefault());
editor.addEventListener('paste', event => {
  event.preventDefault();
  document.execCommand('insertText', false, event.clipboardData.getData('text/plain'));
});
document.addEventListener('selectionchange', () => {
  const current = getSelection();
  if (current.rangeCount && editor.contains(current.anchorNode) && editor.contains(current.focusNode))
    selection = current.getRangeAt(0).cloneRange();
});
window.format = (command, value) => {
  const saved = selection;
  if (document.activeElement !== editor) editor.focus();
  if (saved && editor.contains(saved.commonAncestorContainer)) {
    const current = getSelection();
    current.removeAllRanges();
    current.addRange(saved);
  }
  if (command === 'checklist') document.execCommand('insertHTML', false, '<input type="checkbox"> ');
  else document.execCommand(command, false, value);
  changed();
};
window.snapshot = request => send(request);
</script></body></html>`,
  };
}
