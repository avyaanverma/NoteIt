import { useCallback, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View, useColorScheme } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { ChevronLeft, Plus, ChevronRight } from 'lucide-react-native';
import { allTags, createTag, deleteTag, renameTag, Tag, notesByTag } from '@/lib/database';
import { NotesColors } from '@/constants/notes-theme';

export default function TagsScreen(){const dark=useColorScheme()==='dark';const c=NotesColors[dark?'dark':'light'];const [tags,setTags]=useState<Tag[]>([]);const refresh=()=>setTags(allTags());useFocusEffect(useCallback(()=>{refresh()},[]));
const add=()=>Alert.prompt?.('New Tag','',n=>{if(n?.trim()){createTag(n);refresh()}});
const menu=(t:Tag)=>Alert.alert(t.name,'',[{text:'Rename',onPress:()=>Alert.prompt?.('Rename Tag','',n=>{if(n?.trim()){renameTag(t.id,n);refresh()}})},{text:'Delete',style:'destructive',onPress:()=>{deleteTag(t.id);refresh()}},{text:'Cancel',style:'cancel'}]);
return <SafeAreaView style={[s.container,{backgroundColor:c.background}]}><View style={s.header}><Pressable onPress={()=>router.back()}><ChevronLeft size={28} color={c.accent}/></Pressable><Text style={[s.title,{color:c.text}]}>Tags</Text><Pressable onPress={add}><Plus size={26} color={c.accent}/></Pressable></View><FlatList data={tags} keyExtractor={t=>t.id} renderItem={({item:t})=><Pressable onLongPress={()=>menu(t)} onPress={()=>Alert.alert(t.name,`${notesByTag(t.id).length} notes`)} style={[s.row,{borderBottomColor:c.separator}]}><Text style={[s.name,{color:c.text}]}>#{t.name}</Text><Text style={{color:c.secondary,marginRight:8}}>{notesByTag(t.id).length}</Text><ChevronRight size={18} color={c.secondary}/></Pressable>} ListEmptyComponent={<View style={s.empty}><Text style={{color:c.secondary}}>No tags yet</Text></View>}/></SafeAreaView>
}
const s=StyleSheet.create({container:{flex:1,paddingHorizontal:16},header:{height:50,flexDirection:'row',alignItems:'center'},title:{flex:1,textAlign:'center',fontSize:17,fontWeight:'600'},row:{height:56,flexDirection:'row',alignItems:'center',borderBottomWidth:StyleSheet.hairlineWidth},name:{flex:1,fontSize:17},empty:{alignItems:'center',marginTop:120}});
