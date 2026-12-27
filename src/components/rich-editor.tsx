import { forwardRef, useImperativeHandle, useRef } from 'react';
import { View } from 'react-native';
import { WebView, WebViewMessageEvent } from 'react-native-webview';

export type RichEditorHandle={execute:(command:string)=>void;focus:()=>void};
type Props={initialHtml:string;color:string;fontSize:number;onChange:(html:string,plain:string)=>void};

export const RichEditor=forwardRef<RichEditorHandle,Props>(function RichEditor({initialHtml,color,fontSize,onChange},ref){
 const web=useRef<any>(null);
 useImperativeHandle(ref,()=>({execute:(command)=>{const parts=command.split('|');const js=parts.length>1?`document.execCommand('formatBlock',false,'${parts[1]}')`:`document.execCommand(${JSON.stringify(parts[0])},false,null)`;web.current?.injectJavaScript(`${js};document.getElementById('editor').dispatchEvent(new Event('input'));true;`)},focus:()=>web.current?.injectJavaScript("document.getElementById('editor').focus();true;")}));
 const html=`<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1"><style>html,body{margin:0;padding:0;background:transparent;color:${color};font-family:-apple-system,'Roboto','Segoe UI',sans-serif}#editor{min-height:70vh;padding:12px 16px 180px;font-size:${fontSize}px;line-height:1.45;outline:none}blockquote{border-left:3px solid #8E8E93;margin-left:0;padding-left:12px}pre{background:#1C1C1E;color:#fff;padding:12px;border-radius:8px;overflow:auto}a{color:#A66B00}</style></head><body><div id="editor" contenteditable="true">${initialHtml}</div><script>const e=document.getElementById('editor');function emit(){const selection=window.getSelection();const range=selection&&selection.rangeCount?selection.getRangeAt(0).cloneRange():null;window.ReactNativeWebView.postMessage(JSON.stringify({html:e.innerHTML,text:e.innerText||''}))}e.addEventListener('input',emit);e.addEventListener('keyup',emit);</script></body></html>`;
 const onMessage=(event:WebViewMessageEvent)=>{try{const m=JSON.parse(event.nativeEvent.data);onChange(m.html,m.text)}catch{}};
 return <View style={{flex:1}}><WebView ref={web} originWhitelist={['*']} source={{html}} onMessage={onMessage} keyboardDisplayRequiresUserAction={false} showsVerticalScrollIndicator nestedScrollEnabled style={{flex:1,backgroundColor:'transparent'}} /></View>
});
