import { useCallback, useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, TextInput, View, useColorScheme } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ChevronLeft, Ellipsis, Plus, Search, Pin } from 'lucide-react-native';
import { allNotes, duplicateNote, moveNote, searchNotes, setNotePinned, softDeleteNote, allFolders, Note } from '@/lib/database';
import { NotesColors } from '@/constants/notes-theme';

function groupName(n:number){const d=new Date(n),now=new Date(),day=(x:Date)=>new Date(x.getFullYear(),x.getMonth(),x.getDate()).getTime();const diff=Math.round((day(now)-day(d))/86400000);if(diff<=0)return 'Today';if(diff===1)return 'Yesterday';if(diff<7)return 'Previous 7 Days';if(diff<30)return 'Previous 30 Days';return d.toLocaleDateString(undefined,{month:'long',year:'numeric'})}
export default function NotesScreen(){const {folder,title}=useLocalSearchParams<{folder:string,title:string}>();const dark=useColorScheme()==='dark';const c=NotesColors[dark?'dark':'light'];const [notes,setNotes]=useState<Note[]>([]);const [query,setQuery]=useState('');
useFocusEffect(useCallback(()=>{setNotes(folder==='all'?allNotes():allNotes(folder))},[folder]));
const shown=useMemo(()=>query.trim()?searchNotes(query).filter(n=>folder==='all'||n.folder_id===folder):notes,[query,notes,folder]);
const menu=(n:Note)=>{
 const moveMenu=()=>{const fs=allFolders();Alert.alert('Move to','',[...fs.map(f=>({text:f.name,onPress:()=>{moveNote(n.id,f.id==='inbox'?null:f.id);setNotes(folder==='all'?allNotes():allNotes(folder))}})),{text:'Cancel',style:'cancel' as const}])};
 Alert.alert(n.title||'Untitled','Note actions',[
  {text:n.pinned?'Unpin':'Pin',onPress:()=>{setNotePinned(n.id,!n.pinned);setNotes(folder==='all'?allNotes():allNotes(folder))}},
  {text:'Duplicate',onPress:()=>{duplicateNote(n.id);setNotes(folder==='all'?allNotes():allNotes(folder))}},
  {text:'Move',onPress:moveMenu},
  {text:'Delete',style:'destructive',onPress:()=>{softDeleteNote(n.id);setNotes(folder==='all'?allNotes():allNotes(folder))}},
  {text:'Cancel',style:'cancel'}
 ]);
};
const grouped=useMemo(()=>{const g=new Map<string,Note[]>;for(const n of shown){const k=n.pinned?'Pinned':groupName(n.modified_at);if(!g.has(k))g.set(k,[]);g.get(k)!.push(n)}return [...g.entries()]},[shown]);
return <SafeAreaView edges={['top','bottom']} style={[s.container,{backgroundColor:c.background}]}><View style={s.header}><Pressable onPress={()=>router.back()} style={s.back}><ChevronLeft size={28} color={c.accent}/></Pressable><Text numberOfLines={1} style={[s.title,{color:c.text}]}>{title||'Notes'}</Text><Pressable onPress={()=>Alert.alert('Sort','Notes are sorted by modification date')}><Ellipsis size={24} color={c.accent}/></Pressable></View>
<View style={[s.search,{backgroundColor:c.surface}]}><Search size={18} color={c.secondary}/><TextInput value={query} onChangeText={setQuery} placeholder="Search" placeholderTextColor={c.secondary} style={[s.input,{color:c.text}]}/></View>
<FlatList data={grouped} keyExtractor={([k])=>k} renderItem={({item:[group,items]})=><View><Text style={[s.group,{color:c.secondary}]}>{group}</Text>{items.map(n=><Pressable key={n.id} onLongPress={()=>menu(n)} onPress={()=>router.push({pathname:'/note/[id]',params:{id:n.id,folder:n.folder_id??'inbox'}})} style={[s.note,{borderBottomColor:c.separator}]}><View style={s.noteRow}><Text numberOfLines={1} style={[s.noteTitle,{color:c.text}]}>{n.title||'New Note'}</Text>{n.pinned?<Pin size={14} color={c.accent}/>:null}</View><Text numberOfLines={2} style={[s.preview,{color:c.secondary}]}>{n.plain_text||'No additional text'}</Text><Text style={[s.time,{color:c.secondary}]}>{new Date(n.modified_at).toLocaleDateString()}</Text></Pressable>)}</View>} ListEmptyComponent={<View style={s.empty}><Text style={[s.emptyTitle,{color:c.text}]}>No Notes</Text><Text style={{color:c.secondary}}>Create a note to get started.</Text></View>}/><View style={s.bottom}><Pressable accessibilityLabel="New note" onPress={()=>router.push({pathname:'/note/[id]',params:{id:'new',folder:folder==='all'?'inbox':folder}})}><Plus size={32} color={c.accent}/></Pressable></View></SafeAreaView>
}
const s=StyleSheet.create({container:{flex:1,paddingHorizontal:16},header:{height:50,flexDirection:'row',alignItems:'center'},back:{width:48},title:{flex:1,textAlign:'center',fontSize:17,fontWeight:'600'},search:{height:38,borderRadius:10,flexDirection:'row',alignItems:'center',paddingHorizontal:10,marginBottom:8},input:{flex:1,fontSize:17,marginLeft:8},group:{fontSize:14,fontWeight:'700',marginTop:14,marginBottom:6},note:{paddingVertical:10,borderBottomWidth:StyleSheet.hairlineWidth},noteRow:{flexDirection:'row',alignItems:'center'},noteTitle:{fontSize:17,fontWeight:'600',flex:1},preview:{fontSize:15,lineHeight:20,marginTop:2},time:{fontSize:12,marginTop:4},empty:{alignItems:'center',marginTop:120},emptyTitle:{fontSize:21,fontWeight:'700',marginBottom:6},bottom:{height:64,alignItems:'flex-end',justifyContent:'center'}});
