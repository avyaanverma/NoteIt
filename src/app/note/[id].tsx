import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useColorScheme } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { ChevronLeft, Ellipsis, Bold, Italic, Underline, List, ListOrdered, Quote, Code, Undo2, Redo2, Image as ImageIcon, Paperclip, Share2 } from 'lucide-react-native';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { File, Directory, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { RichEditor, RichEditorHandle } from '@/components/rich-editor';
import { addAttachment, attachmentsFor, createNote, getNote, saveNote, setNotePinned, softDeleteNote, moveNote, allFolders, Note, duplicateNote, getPreference, permanentDeleteNote } from '@/lib/database';
import { NotesColors } from '@/constants/notes-theme';

export default function NoteEditor(){const {id,folder}=useLocalSearchParams<{id:string,folder:string}>();const dark=useColorScheme()==='dark';const c=NotesColors[dark?'dark':'light'];const [note,setNote]=useState<Note|null>(null);const [title,setTitle]=useState('');const [html,setHtml]=useState('');const [plain,setPlain]=useState('');const [attachments,setAttachments]=useState<ReturnType<typeof attachmentsFor>>([]);const editor=useRef<RichEditorHandle>(null);const timer=useRef<ReturnType<typeof setTimeout>|null>(null);const dirty=useRef(false);const currentNote=useRef<Note|null>(null);const currentContent=useRef({title:'',html:'',plain:''});
// Load route-local state once; the database is the source of truth.
// eslint-disable-next-line react-hooks/set-state-in-effect
useEffect(()=>{let n=id==='new'?createNote(folder==='all'||!folder?null:folder):getNote(id);if(n){currentNote.current=n;currentContent.current={title:n.title,html:n.content,plain:n.plain_text};dirty.current=false;setNote(n);setTitle(n.title);setHtml(n.content);setPlain(n.plain_text);setAttachments(attachmentsFor(n.id))}},[id,folder]);
const flush=useCallback(()=>{const n=currentNote.current;if(!n||!dirty.current)return true;try{const current=currentContent.current;saveNote(n.id,current.title,current.html,current.plain);dirty.current=false;return true}catch(error){Alert.alert('Could not save note',error instanceof Error?error.message:'An unexpected save error occurred.');return false}},[]);
useEffect(()=>{if(!note||!dirty.current)return;timer.current&&clearTimeout(timer.current);timer.current=setTimeout(()=>{flush()},350);return()=>{timer.current&&clearTimeout(timer.current)}},[title,html,plain,note,flush]);
useEffect(()=>{const sub=AppState.addEventListener('change',s=>{if(s==='background')flush()});return()=>sub.remove()},[flush]);
useEffect(()=>()=>{if(timer.current)clearTimeout(timer.current);flush()},[flush]);
const onTitleChange=(value:string)=>{currentContent.current={...currentContent.current,title:value};dirty.current=true;setTitle(value)};
const onChange=(h:string,t:string)=>{currentContent.current={...currentContent.current,html:h,plain:t};dirty.current=true;setHtml(h);setPlain(t)};
const persistAttachment=async(asset:{name:string;uri:string;mimeType?:string|null;size?:number|null})=>{const activeNote=currentNote.current;if(!activeNote)return;try{const dir=new Directory(Paths.document,'attachments');if(!dir.exists)dir.create();const dest=new File(dir,`${Date.now()}-${asset.name.replace(/[^a-zA-Z0-9_.-]/g,'_')}`);const src=new File(asset.uri);await src.copy(dest);addAttachment(activeNote.id,asset.name,dest.uri,asset.mimeType||'application/octet-stream',asset.size||dest.size||0);setAttachments(attachmentsFor(activeNote.id))}catch(error){Alert.alert('Attachment could not be saved',error instanceof Error?error.message:'An unexpected attachment error occurred.')}};
const addImage=async()=>{try{const r=await ImagePicker.launchImageLibraryAsync({mediaTypes:['images'],quality:0.85});if(!r.canceled&&r.assets[0])await persistAttachment({name:r.assets[0].fileName||`image-${Date.now()}.jpg`,uri:r.assets[0].uri,mimeType:r.assets[0].mimeType,size:r.assets[0].fileSize})}catch(error){Alert.alert('Could not select image',error instanceof Error?error.message:'An unexpected image picker error occurred.')}};
const addCamera=async()=>{try{const r=await ImagePicker.launchCameraAsync({mediaTypes:['images'],quality:0.85});if(!r.canceled&&r.assets[0])await persistAttachment({name:r.assets[0].fileName||`photo-${Date.now()}.jpg`,uri:r.assets[0].uri,mimeType:r.assets[0].mimeType,size:r.assets[0].fileSize})}catch(error){Alert.alert('Could not capture image',error instanceof Error?error.message:'An unexpected camera error occurred.')}};
const addDocument=async()=>{try{const r=await DocumentPicker.getDocumentAsync({copyToCacheDirectory:true});if(!r.canceled&&r.assets[0])await persistAttachment(r.assets[0])}catch(error){Alert.alert('Could not select document',error instanceof Error?error.message:'An unexpected document picker error occurred.')}};
const share=async()=>{flush();if(!note)return;const f=new File(Paths.cache,`${title||'Untitled'}.html`);f.write(`<!doctype html><html><body><h1>${title.replace(/[&<>]/g,m=>m==='&'?'&amp;':m==='<'?'&lt;':'&gt;')}</h1>${html}</body></html>`);if(await Sharing.isAvailableAsync())await Sharing.shareAsync(f.uri,{dialogTitle:'Share note',mimeType:'text/html'})};
const menu=()=>{
 if(!note)return;
 const moveMenu=()=>{const fs=allFolders();Alert.alert('Move to','',[
  ...fs.map(f=>({text:f.name,onPress:()=>moveNote(note.id,f.id==='inbox'?null:f.id)})),
  {text:'Cancel',style:'cancel' as const}
 ])};
 Alert.alert('Note Options','',[
  {text:note.pinned?'Unpin':'Pin',onPress:()=>setNotePinned(note.id,!note.pinned)},
  {text:'Duplicate',onPress:()=>duplicateNote(note.id)},
  {text:'Move',onPress:moveMenu},
  {text:'Share / Export',onPress:share},
  {text:'Delete',style:'destructive',onPress:()=>{softDeleteNote(note.id);router.back()}},
  {text:'Cancel',style:'cancel'}
 ]);
};
const format=(command:string)=>editor.current?.execute(command);
if(!note)return <SafeAreaView style={{flex:1,backgroundColor:c.background}}/>;
return <SafeAreaView edges={['top','bottom']} style={[s.container,{backgroundColor:c.background}]}><View style={s.header}><Pressable onPress={()=>{if(!flush())return;if(id==='new'&&!title.trim()&&!plain.trim()&&attachments.length===0)permanentDeleteNote(note.id);router.back()}}><ChevronLeft size={28} color={c.accent}/></Pressable><Text style={[s.time,{color:c.secondary}]}>Updated {new Date(note.modified_at).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}</Text><Pressable onPress={menu}><Ellipsis size={24} color={c.accent}/></Pressable></View>
<TextInput value={title} onChangeText={onTitleChange} placeholder="Title" placeholderTextColor={c.secondary} style={[s.title,{color:c.text,fontSize:Number(getPreference('fontSize','17'))+4}]}/>
<RichEditor ref={editor} initialHtml={html} color={c.text} fontSize={Number(getPreference('fontSize','17'))} onChange={onChange}/>
{attachments.length>0&&<ScrollView horizontal style={s.attachments}>{attachments.map(a=><Pressable key={a.id} onPress={()=>Sharing.shareAsync(a.uri,{mimeType:a.mime_type})} onLongPress={()=>Alert.alert(a.name,'Remove attachment?',[{text:'Remove',style:'destructive',onPress:()=>{import('@/lib/database').then(m=>{m.removeAttachment(a.id);setAttachments(attachmentsFor(note.id))})}},{text:'Cancel',style:'cancel'}])} style={[s.attachment,{backgroundColor:c.surface}]}><Text numberOfLines={1} style={{color:c.text,maxWidth:160}}>{a.name}</Text></Pressable>)}</ScrollView>}
<View style={[s.toolbar,{backgroundColor:c.surface,borderTopColor:c.separator}]}><ScrollView horizontal showsHorizontalScrollIndicator={false}><Pressable style={s.tool} onPress={()=>format('bold')}><Bold size={20} color={c.text}/></Pressable><Pressable style={s.tool} onPress={()=>format('italic')}><Italic size={20} color={c.text}/></Pressable><Pressable style={s.tool} onPress={()=>format('underline')}><Underline size={20} color={c.text}/></Pressable><Pressable style={s.tool} onPress={()=>format('insertUnorderedList')}><List size={20} color={c.text}/></Pressable><Pressable style={s.tool} onPress={()=>format('insertOrderedList')}><ListOrdered size={20} color={c.text}/></Pressable><Pressable style={s.tool} onPress={()=>format('formatBlock|blockquote')}><Quote size={20} color={c.text}/></Pressable><Pressable style={s.tool} onPress={()=>format('formatBlock|pre')}><Code size={20} color={c.text}/></Pressable><Pressable style={s.tool} onPress={()=>format('undo')}><Undo2 size={20} color={c.text}/></Pressable><Pressable style={s.tool} onPress={()=>format('redo')}><Redo2 size={20} color={c.text}/></Pressable><Pressable style={s.tool} onPress={addImage}><ImageIcon size={20} color={c.text}/></Pressable><Pressable style={s.tool} onPress={addCamera}><ImageIcon size={20} color={c.accent}/></Pressable><Pressable style={s.tool} onPress={addDocument}><Paperclip size={20} color={c.text}/></Pressable><Pressable style={s.tool} onPress={share}><Share2 size={20} color={c.text}/></Pressable></ScrollView></View></SafeAreaView>
}
const s=StyleSheet.create({container:{flex:1},header:{height:48,paddingHorizontal:16,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},time:{fontSize:12},title:{paddingHorizontal:16,paddingVertical:8,fontSize:22,fontWeight:'700'},toolbar:{height:52,borderTopWidth:StyleSheet.hairlineWidth},tool:{width:44,height:52,alignItems:'center',justifyContent:'center'},attachments:{maxHeight:48,paddingHorizontal:12},attachment:{height:36,borderRadius:8,justifyContent:'center',paddingHorizontal:10,marginRight:8}});
