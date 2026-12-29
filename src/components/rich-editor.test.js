const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!doctype html>', { runScripts: 'outside-only' });
const { document, DOMParser, Event } = dom.window;
const React = require('react');
const { createRoot } = require('react-dom/client');
const { act } = React;
const { RichEditor } = require('./rich-editor');
const { editorDocument } = require('./editor-document');
let mockProps;
const mockInject = jest.fn();
jest.mock('react-native', () => ({ Alert: { alert: jest.fn() } }));
jest.mock('react-native-webview', () => ({
  WebView: require('react').forwardRef((props, ref) => {
    mockProps = props;
    require('react').useImperativeHandle(ref, () => ({ injectJavaScript: mockInject }));
    return null;
  }),
}));
global.IS_REACT_ACT_ENVIRONMENT = true;

test('keeps the source across edits and appearance changes, resets on a new key', () => {
  const root = createRoot(document.createElement('div'));
  const onChange = jest.fn();
  const render = (key, initialHtml, color) =>
    act(() =>
      root.render(React.createElement(RichEditor, { key, initialHtml, color, fontSize: 17, onChange })),
    );
  render('one', 'first', '#000');
  const first = mockProps.source;
  mockProps.onLoad();
  mockProps.onMessage({ nativeEvent: { data: '{"revision":1,"html":"changed","text":"changed"}' } });
  mockProps.onMessage({ nativeEvent: { data: '{"revision":2,"html":false,"text":"invalid"}' } });
  expect(onChange).toHaveBeenCalledTimes(1);
  render('one', 'changed', '#fff');
  expect(mockProps.source).toBe(first);
  expect(mockInject).toHaveBeenLastCalledWith(expect.stringContaining('#fff'));
  render('two', 'second', '#fff');
  expect(mockProps.source.html).toContain('second');
  expect(mockProps.source).not.toBe(first);
  act(() => root.unmount());
});

test('the document strips active markup and coalesces IME input', () => {
  jest.useFakeTimers();
  const postMessage = jest.fn();
  dom.window.ReactNativeWebView = { postMessage };
  const source = editorDocument(
    '<a href="javascript:bad()" onclick="bad()">link</a><img src=x><script>bad()</script>',
    '#000',
    17,
  );
  const page = new DOMParser().parseFromString(source.html, 'text/html');
  document.body.innerHTML = page.body.innerHTML;
  dom.window.eval(page.querySelector('script').textContent);
  const editor = document.getElementById('editor');
  expect(editor.innerHTML).toBe('<a>link</a>');
  editor.dispatchEvent(new Event('compositionstart'));
  editor.textContent = '入力';
  editor.dispatchEvent(new Event('input'));
  jest.runAllTimers();
  expect(postMessage).not.toHaveBeenCalled();
  editor.dispatchEvent(new Event('compositionend'));
  editor.dispatchEvent(new Event('keyup'));
  jest.runAllTimers();
  expect(postMessage).toHaveBeenCalledTimes(1);
  expect(JSON.parse(postMessage.mock.calls[0][0]).text).toBe('入力');
  editor.textContent = 'latest';
  editor.dispatchEvent(new Event('input'));
  dom.window.snapshot(7);
  jest.runAllTimers();
  expect(JSON.parse(postMessage.mock.calls[1][0])).toMatchObject({ html: 'latest', request: 7 });
  expect(postMessage).toHaveBeenCalledTimes(2);
  jest.useRealTimers();
});

test('snapshot resolves only when the matching bridge message arrives', async () => {
  const root = createRoot(document.createElement('div'));
  const ref = React.createRef();
  const onChange = jest.fn();
  act(() =>
    root.render(
      React.createElement(RichEditor, { ref, initialHtml: '', color: '#000', fontSize: 17, onChange }),
    ),
  );
  mockProps.onLoad();
  const save = ref.current.snapshot();
  mockProps.onMessage({ nativeEvent: { data: '{"revision":9,"request":9,"html":"wrong","text":"wrong"}' } });
  expect(onChange).not.toHaveBeenCalled();
  mockProps.onMessage({ nativeEvent: { data: '{"revision":2,"request":1,"html":"final","text":"final"}' } });
  await save;
  mockProps.onMessage({ nativeEvent: { data: '{"revision":1,"html":"stale","text":"stale"}' } });
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(onChange).toHaveBeenCalledWith('final', 'final');
  act(() => root.unmount());
});

test('reopening preserves semantic and browser-generated formatting safely', () => {
  const html = '<h2>Title</h2><b>B</b><i>I</i><u>U</u><s>S</s><ol><li>one</li></ol>' +
    '<ul><li><input type="checkbox" checked>two</li></ul>' +
    '<span style="font-weight:bold;font-style:italic;text-decoration:underline line-through;background:url(https://bad)" onclick="bad()">styled</span>';
  const page = new DOMParser().parseFromString(editorDocument(html, '#000', 17).html, 'text/html');
  document.body.innerHTML = page.body.innerHTML;
  dom.window.eval(page.querySelector('script').textContent);
  const editor = document.getElementById('editor');
  expect(editor.innerHTML).toContain('<h2>Title</h2><b>B</b><i>I</i><u>U</u><s>S</s>');
  expect(editor.querySelector('ol li').textContent).toBe('one');
  expect(editor.querySelector('ul li').textContent).toBe('two');
  expect(editor.querySelector('input').checked).toBe(true);
  expect(editor.querySelector('span').style.fontWeight).toBe('bold');
  expect(editor.querySelector('span').style.fontStyle).toBe('italic');
  expect(editor.querySelector('span').style.textDecoration).toContain('line-through');
  expect(editor.querySelector('span').style.textDecoration).toContain('underline');
  expect(editor.querySelector('[onclick]')).toBeNull();
  expect(editor.innerHTML).not.toContain('url(');
  const postMessage = jest.fn();
  dom.window.ReactNativeWebView = { postMessage };
  dom.window.snapshot(1);
  expect(JSON.parse(postMessage.mock.calls[0][0])).toEqual({ request: 1, revision: 0, unchanged: true });
});

test('a snapshot carries the latest body even if the preceding input message was lost', () => {
  const postMessage = jest.fn();
  dom.window.ReactNativeWebView = { postMessage };
  const page = new DOMParser().parseFromString(editorDocument('', '#000', 17).html, 'text/html');
  document.body.innerHTML = page.body.innerHTML;
  dom.window.eval(page.querySelector('script').textContent);
  const editor = document.getElementById('editor');
  editor.innerHTML = '<b>latest</b>';
  editor.dispatchEvent(new Event('blur'));
  dom.window.snapshot(8);
  expect(JSON.parse(postMessage.mock.calls[1][0])).toMatchObject({ request: 8, html: '<b>latest</b>' });
});


test('timed out replies are ignored and unmount rejects outstanding snapshots', async () => {
  jest.useFakeTimers();
  const root = createRoot(document.createElement('div'));
  const ref = React.createRef();
  const onChange = jest.fn();
  act(() => root.render(React.createElement(RichEditor, {
    ref, initialHtml: '', color: '#000', fontSize: 17, onChange,
  })));
  mockProps.onLoad();
  const timeout = expect(ref.current.snapshot()).rejects.toThrow('did not respond');
  jest.advanceTimersByTime(2000);
  await timeout;
  mockProps.onMessage({ nativeEvent: { data: '{"request":1,"revision":1,"html":"late","text":"late"}' } });
  expect(onChange).not.toHaveBeenCalled();
  const cancelled = expect(ref.current.snapshot()).rejects.toThrow('unavailable');
  act(() => root.unmount());
  await cancelled;
  jest.useRealTimers();
});
