import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useColorScheme } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import Constants from 'expo-constants';
import { getPreference, setPreference } from '@/lib/database';
import { exportBackup, importBackup } from '@/lib/backup';
import { NotesColors } from '@/constants/notes-theme';

export default function SettingsScreen(){const system=useColorScheme();const [theme,setTheme]=useState(getPreference('theme','system'));const [font,setFont]=useState(getPreference('fontSize','17'));const [retention,setRetention]=useState(getPreference('retention','30'));const dark=theme==='dark'||(theme==='system'&&system==='dark');const c=NotesColors[dark?'dark':'light'];
const save=(key:string,value:string)=>{setPreference(key,value);if(key==='theme')setTheme(value);if(key==='fontSize')setFont(value);if(key==='retention')setRetention(value)};
const importFile=async()=>{try{const r=await DocumentPicker.getDocumentAsync({type:'application/json',copyToCacheDirectory:true});if(r.canceled)return;const text=await new File(r.assets[0].uri).text();Alert.alert('Import backup','Merge or replace existing data?',[{text:'Cancel',style:'cancel'},{text:'Merge',onPress:()=>{try{importBackup(text,true);Alert.alert('Import complete')}catch(e){Alert.alert('Import failed',String(e))}}},{text:'Replace',style:'destructive',onPress:()=>{try{importBackup(text,false);Alert.alert('Import complete')}catch(e){Alert.alert('Import failed',String(e))}}}])}catch(e){Alert.alert('Import failed',String(e))}};
const row=(label:string,right:string,onPress:()=>void)=>{return <Pressable onPress={onPress} style={[s.row,{borderBottomColor:c.separator}]}><Text style={[s.label,{color:c.text}]}>{label}</Text><Text style={{color:c.secondary,marginRight:6}}>{right}</Text><ChevronRight size={17} color={c.secondary}/></Pressable>};
const appearance=()=>Alert.alert('Appearance','Choose theme',[
 {text:'System',onPress:()=>save('theme','system')},
 {text:'Light',onPress:()=>save('theme','light')},
 {text:'Dark',onPress:()=>save('theme','dark')},
 {text:'Cancel',style:'cancel'}
]);
return <SafeAreaView style={[s.container,{backgroundColor:c.background}]}><View style={s.header}><Pressable onPress={()=>router.back()}><ChevronLeft size={28} color={c.accent}/></Pressable><Text style={[s.title,{color:c.text}]}>Settings</Text><View style={{width:28}}/></View><ScrollView>
<View style={[s.section,{backgroundColor:c.surface}]}>{row('Appearance',theme,appearance)}</View>
<View style={[s.section,{backgroundColor:c.surface}]}><Text style={[s.sectionLabel,{color:c.secondary}]}>EDITOR</Text><View style={s.inputRow}><Text style={[s.label,{color:c.text}]}>Font size</Text><TextInput value={font} onChangeText={v=>save('fontSize',v.replace(/[^0-9]/g,''))} keyboardType="number-pad" style={[s.input,{color:c.text,borderColor:c.separator}]}/></View></View>
<View style={[s.section,{backgroundColor:c.surface}]}><Text style={[s.sectionLabel,{color:c.secondary}]}>DATA</Text><View style={s.inputRow}><Text style={[s.label,{color:c.text}]}>Recently Deleted days</Text><TextInput value={retention} onChangeText={v=>save('retention',v.replace(/[^0-9]/g,''))} keyboardType="number-pad" style={[s.input,{color:c.text,borderColor:c.separator}]}/></View>{row('Export all notes','Backup',()=>exportBackup().catch(e=>Alert.alert('Export failed',String(e))))}{row('Import backup','Restore',importFile)}</View>
<View style={[s.section,{backgroundColor:c.surface}]}><Text style={[s.sectionLabel,{color:c.secondary}]}>ABOUT</Text>{row('Application version',Constants.expoConfig?.version||'1.0.0',()=>{})}{row('Privacy','Local only',()=>Alert.alert('Privacy','Your notes remain on this device. NoteIt does not collect analytics or transmit note contents.'))}</View>
</ScrollView></SafeAreaView>
}
const s=StyleSheet.create({container:{flex:1,paddingHorizontal:16},header:{height:50,flexDirection:'row',alignItems:'center'},title:{flex:1,textAlign:'center',fontSize:17,fontWeight:'600'},section:{borderRadius:12,marginBottom:16,overflow:'hidden'},sectionLabel:{fontSize:12,fontWeight:'700',paddingHorizontal:12,paddingTop:10},row:{height:52,paddingHorizontal:12,flexDirection:'row',alignItems:'center',borderBottomWidth:StyleSheet.hairlineWidth},label:{flex:1,fontSize:17},inputRow:{height:52,paddingHorizontal:12,flexDirection:'row',alignItems:'center'},input:{width:64,height:36,borderWidth:1,borderRadius:8,textAlign:'center'}});
