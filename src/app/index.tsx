import { useCallback, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, TextInput, View, useColorScheme } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { ChevronRight, Folder as FolderIcon, Plus, Search, Settings, Trash2 } from 'lucide-react-native';
import { allFolders, allNotes, createFolder, deleteFolder, renameFolder, Folder } from '@/lib/database';
import { NotesColors } from '@/constants/notes-theme';

export default function FoldersScreen(){
  const system=useColorScheme(); const dark=system==='dark';
  const [folders,setFolders]=useState<Folder[]>([]); const [query,setQuery]=useState('');
  useFocusEffect(useCallback(()=>{setFolders(allFolders().filter(f=>f.id!=='inbox'))},[]));
  const c=NotesColors[dark?'dark':'light'];
  const filtered=folders.filter(f=>f.name.toLowerCase().includes(query.toLowerCase()));
  const add=()=>Alert.prompt?.('New Folder','Enter a folder name',(name)=>{if(name?.trim()){createFolder(name);setFolders(allFolders().filter(f=>f.id!=='inbox'))}});
  const menu=(folder:Folder)=>Alert.alert(folder.name,'Choose an action',[{text:'Rename',onPress:()=>Alert.prompt?.('Rename Folder','',name=>{if(name?.trim()){renameFolder(folder.id,name);setFolders(allFolders().filter(f=>f.id!=='inbox'))}})},{text:'Delete',style:'destructive',onPress:()=>Alert.alert('Delete Folder?', 'Notes will move out of this folder.', [{text:'Cancel',style:'cancel'},{text:'Delete',style:'destructive',onPress:()=>{deleteFolder(folder.id);setFolders(allFolders().filter(f=>f.id!=='inbox'))}}])},{text:'Cancel',style:'cancel'}]);
  const smart=(title:string,folderId:string|null,deleted=false)=>(
    <Pressable onPress={()=>router.push(deleted?'/deleted':{pathname:'/notes/[folder]',params:{folder:folderId??'all',title}})} style={[s.row,{borderBottomColor:c.separator}]}>
      <View style={[s.folderIcon,{backgroundColor:c.surface}]}>{deleted?<Trash2 size={20} color={c.accent}/>:<FolderIcon size={20} color={c.accent}/>}</View>
      <Text style={[s.rowTitle,{color:c.text}]}>{title}</Text><Text style={[s.count,{color:c.secondary}]}>{deleted?allNotes(undefined,true).length:allNotes(folderId??undefined).length}</Text><ChevronRight size={18} color={c.secondary}/>
    </Pressable>);
  return <SafeAreaView edges={['top','bottom']} style={[s.container,{backgroundColor:c.background}]}>
    <View style={s.header}><Text style={[s.heading,{color:c.text}]}>Folders</Text><Pressable accessibilityLabel="Settings" onPress={()=>router.push('/settings')}><Settings size={25} color={c.accent}/></Pressable></View>
    <View style={[s.search,{backgroundColor:c.surface}]}><Search size={18} color={c.secondary}/><TextInput value={query} onChangeText={setQuery} placeholder="Search" placeholderTextColor={c.secondary} style={[s.searchInput,{color:c.text}]}/></View>
    <FlatList data={[{key:'all',title:'All Notes',action:()=>router.push({pathname:'/notes/[folder]',params:{folder:'all',title:'All Notes'}})},{key:'deleted',title:'Recently Deleted',action:()=>router.push('/deleted')},...filtered.map(f=>({key:f.id,title:f.name,action:()=>router.push({pathname:'/notes/[folder]',params:{folder:f.id,title:f.name}}),folder:f}))]} keyExtractor={i=>i.key} ListHeaderComponent={<></>} renderItem={({item})=>{
      if(item.key==='all')return smart('All Notes',null);
      if(item.key==='deleted')return smart('Recently Deleted',null,true);
      if(!('folder' in item))return null;
      return <Pressable onLongPress={()=>menu(item.folder)} onPress={item.action} style={[s.row,{borderBottomColor:c.separator}]}><View style={[s.folderIcon,{backgroundColor:c.surface}]}><FolderIcon size={20} color={c.accent}/></View><Text style={[s.rowTitle,{color:c.text}]}>{item.title}</Text><Text style={[s.count,{color:c.secondary}]}>{allNotes(item.folder.id).length}</Text><ChevronRight size={18} color={c.secondary}/></Pressable>;
    }} />
    <View style={s.bottom}><Pressable accessibilityLabel="New folder" onPress={add}><FolderIcon size={24} color={c.accent}/></Pressable><Pressable accessibilityLabel="New note" onPress={()=>router.push({pathname:'/note/[id]',params:{id:'new',folder:'inbox'}})}><Plus size={32} color={c.accent}/></Pressable></View>
  </SafeAreaView>
}
const s=StyleSheet.create({container:{flex:1,paddingHorizontal:16},header:{height:56,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},heading:{fontSize:34,fontWeight:'700'},search:{height:38,borderRadius:10,flexDirection:'row',alignItems:'center',paddingHorizontal:10,marginBottom:12},searchInput:{flex:1,fontSize:17,marginLeft:8},row:{height:64,flexDirection:'row',alignItems:'center',borderBottomWidth:StyleSheet.hairlineWidth},folderIcon:{width:38,height:38,borderRadius:8,alignItems:'center',justifyContent:'center',marginRight:12},rowTitle:{flex:1,fontSize:17},count:{fontSize:15,marginRight:8},bottom:{height:64,flexDirection:'row',alignItems:'center',justifyContent:'space-between'}});
