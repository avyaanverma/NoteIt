import { useCallback, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View, useColorScheme } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { allNotes, permanentDeleteNote, restoreNote, Note } from '@/lib/database';
import { NotesColors } from '@/constants/notes-theme';

export default function DeletedScreen(){const dark=useColorScheme()==='dark';const c=NotesColors[dark?'dark':'light'];const [notes,setNotes]=useState<Note[]>([]);useFocusEffect(useCallback(()=>setNotes(allNotes(undefined,true)),[]));
const menu=(n:Note)=>Alert.alert(n.title||'Untitled','',[{text:'Recover',onPress:()=>{restoreNote(n.id);setNotes(allNotes(undefined,true))}},{text:'Delete Forever',style:'destructive',onPress:()=>{Alert.alert('Delete forever?','This cannot be undone.',[{text:'Cancel',style:'cancel'},{text:'Delete',style:'destructive',onPress:()=>{permanentDeleteNote(n.id);setNotes(allNotes(undefined,true))}}])}},{text:'Cancel',style:'cancel'}]);
return <SafeAreaView style={[s.container,{backgroundColor:c.background}]}><View style={s.header}><Pressable onPress={()=>router.back()}><ChevronLeft size={28} color={c.accent}/></Pressable><Text style={[s.title,{color:c.text}]}>Recently Deleted</Text><View style={{width:28}}/></View><FlatList data={notes} keyExtractor={n=>n.id} renderItem={({item:n})=><Pressable onPress={()=>menu(n)} style={[s.row,{borderBottomColor:c.separator}]}><Text numberOfLines={1} style={[s.name,{color:c.text}]}>{n.title||'Untitled'}</Text><Text numberOfLines={1} style={{color:c.secondary}}>{n.plain_text}</Text></Pressable>} ListEmptyComponent={<View style={s.empty}><Text style={[s.name,{color:c.text}]}>No Deleted Notes</Text></View>}/></SafeAreaView>
}
const s=StyleSheet.create({container:{flex:1,paddingHorizontal:16},header:{height:50,flexDirection:'row',alignItems:'center'},title:{flex:1,textAlign:'center',fontSize:17,fontWeight:'600'},row:{paddingVertical:12,borderBottomWidth:StyleSheet.hairlineWidth},name:{fontSize:17,fontWeight:'600'},empty:{alignItems:'center',marginTop:120}});
