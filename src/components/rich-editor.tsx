import { useCallback, forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import { editorDocument } from './editor-document';

export type RichEditorHandle = { execute: (command: string) => void; snapshot: () => Promise<void> };
type Props = {
  initialHtml: string;
  color: string;
  fontSize: number;
  onChange: (html: string, plain: string) => void;
};

export const RichEditor = forwardRef<RichEditorHandle, Props>(function RichEditor(
  { initialHtml, color, fontSize, onChange },
  ref,
) {
  const web = useRef<WebView<object>>(null);
  const [source] = useState(() => editorDocument(initialHtml, color, fontSize));
  const sequence = useRef(0);
  const pending = useRef(new Map<number, (error?: Error) => void>());
  const latest = useRef(0);
  const ready = useRef(false);
  const unavailable = useRef(false);
  const cancelSnapshots = useCallback(() => {
    ready.current = false;
    for (const finish of pending.current.values()) finish(new Error('Editor unavailable.'));
  }, []);
  useEffect(() => cancelSnapshots, [cancelSnapshots]);
  const inject = (script: string) => web.current?.injectJavaScript(script + ';true;');
  const appearance = useCallback(() => {
    web.current?.injectJavaScript(
      `document.body.style.color=${JSON.stringify(color)};document.getElementById('editor').style.fontSize='${fontSize}px';true;`,
    );
  }, [color, fontSize]);
  useEffect(() => {
    if (ready.current) appearance();
  }, [appearance]);
  useImperativeHandle(ref, () => ({
    execute(command) {
      const [action, value] = command.split('|');
      inject(`window.format(${JSON.stringify(action)},${JSON.stringify(value ?? null)})`);
    },
    snapshot() {
      if (unavailable.current) return Promise.reject(new Error('Editor unavailable.'));
      if (!ready.current) return Promise.resolve();
      return new Promise<void>((resolve, reject) => {
        const request = ++sequence.current;
        const timeout = setTimeout(() => {
          pending.current.delete(request);
          reject(new Error('The editor did not respond. Try again.'));
        }, 2000);
        pending.current.set(request, (error) => {
          clearTimeout(timeout);
          pending.current.delete(request);
          if (error) reject(error);
          else resolve();
        });
        inject(`window.snapshot(${request})`);
      });
    },
  }));
  function onMessage(event: WebViewMessageEvent) {
    try {
      const message = JSON.parse(event.nativeEvent.data);
      if (message?.request !== undefined && !pending.current.has(message.request)) return;
      if (!Number.isSafeInteger(message?.revision) || message.revision < 0) return;
      if (message.revision === 0 && message.unchanged !== true) return;
      if (message.revision > 0 && (typeof message.html !== 'string' || typeof message.text !== 'string')) return;
      if (message.revision > latest.current) {
        onChange(message.html, message.text);
        latest.current = message.revision;
      }
      pending.current.get(message.request)?.();
    } catch {
      Alert.alert('Editor error', 'The change could not be read. Try saving again.');
    }
  }
  return (
    <WebView<object>
      ref={web}
      source={source}
      onMessage={onMessage}
      onLoadStart={() => {
        if (__DEV__) console.debug('[NoteIt] WebView load start');
        if (ready.current) unavailable.current = true;
        latest.current = 0;
        cancelSnapshots();
      }}
      onLoad={() => {
        if (__DEV__) console.debug('[NoteIt] WebView loaded');
        unavailable.current = false;
        ready.current = true;
        appearance();
      }}
      onError={() => {
        unavailable.current = true;
        cancelSnapshots();
        Alert.alert('Editor unavailable', 'Reopen the note to try again.');
      }}
      onShouldStartLoadWithRequest={({ url }) => url === 'about:blank'}
      originWhitelist={['*']}
      setSupportMultipleWindows={false}
      allowFileAccess={false}
      mixedContentMode="never"
      nestedScrollEnabled
      style={{ flex: 1, backgroundColor: 'transparent' }}
    />
  );
});
