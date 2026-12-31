import { useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, usePreventRemove } from 'expo-router';
import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import Constants from 'expo-constants';
import { getPreference, setPreference } from '@/lib/database';
import { exportBackup, restoreFile } from '@/lib/backup';
import { useDialog } from '@/components/dialog';
import { useAppearance } from '@/hooks/appearance';

export default function SettingsScreen() {
  const { colors: c, theme, setTheme } = useAppearance();
  const { modal, open } = useDialog();
  const [font, setFont] = useState(() => getPreference('fontSize', '17'));
  const [retention, setRetention] = useState(() => getPreference('retention', '30'));
  const [sort, setSort] = useState(() => getPreference('sort', 'modified'));
  const save = (key: string, value: string) => {
    if (key === 'fontSize' || key === 'retention') {
      if (
        Number(value) < (key === 'fontSize' ? 10 : 1) ||
        Number(value) > (key === 'fontSize' ? 48 : 36500)
      ) {
        Alert.alert('Invalid value', key === 'fontSize' ? 'Use 10–48 points.' : 'Use 1–36500 days.');
        if (key === 'fontSize') setFont(getPreference(key, '17'));
        else setRetention(getPreference(key, '30'));
        return;
      }
    }
    setPreference(key, value);
    if (key === 'theme') setTheme(value);
    if (key === 'sort') setSort(value);
  };
  const [importing, setImporting] = useState(false);
  const importPending = useRef(false);
  usePreventRemove(importing, () => Alert.alert('Import in progress', 'Wait for the import to finish.'));
  const importFile = async () => {
    if (importPending.current) return;
    importPending.current = true;
    const release = () => {
      importPending.current = false;
    };
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
      if (result.canceled) return release();
      const file = new File(result.assets[0].uri);
      const restore = async (merge: boolean) => {
        setImporting(true);
        try {
          await restoreFile(file, merge);
          setTheme(getPreference('theme', 'system'));
          setSort(getPreference('sort', 'modified'));
          Alert.alert('Import complete');
        } catch (error) {
          Alert.alert('Import failed', String(error));
        } finally {
          release();
          setImporting(false);
        }
      };
      Alert.alert('Import backup', 'Merge or replace existing data?', [
        { text: 'Cancel', style: 'cancel', onPress: release },
        { text: 'Merge', onPress: () => restore(true) },
        {
          text: 'Replace',
          style: 'destructive',
          onPress: () =>
            Alert.alert(
              'Replace all notes?',
              'Existing notes, folders, tags and attachments will be removed.',
              [
                { text: 'Cancel', onPress: release },
                { text: 'Replace all', style: 'destructive', onPress: () => restore(false) },
              ],
            ),
        },
      ]);
    } catch (error) {
      release();
      Alert.alert('Import failed', String(error));
    }
  };
  const row = (label: string, right: string, onPress: () => void) => {
    return (
      <Pressable onPress={onPress} style={[s.row, { borderBottomColor: c.separator }]}>
        <Text style={[s.label, { color: c.text }]}>{label}</Text>
        <Text style={{ color: c.secondary, marginRight: 6 }}>{right}</Text>
        <ChevronRight size={17} color={c.secondary} />
      </Pressable>
    );
  };
  const appearance = () =>
    open({
      title: 'Appearance',
      choices: ['system', 'light', 'dark'].map((value) => ({
        label: value,
        selected: value === theme,
        run: () => save('theme', value),
      })),
    });
  return (
    <SafeAreaView style={[s.container, { backgroundColor: c.background }]}>
      {modal}
      <View style={s.header}>
        <Pressable onPress={() => router.back()}>
          <ChevronLeft size={28} color={c.accent} />
        </Pressable>
        <Text style={[s.title, { color: c.text }]}>Settings</Text>
        <View style={{ width: 28 }} />
      </View>
      <ScrollView keyboardShouldPersistTaps="handled">
        <View style={[s.section, { backgroundColor: c.surface }]}>
          {row('Appearance', theme, appearance)}
          {row('Sort notes', sort, () =>
            Alert.alert(
              'Sort notes',
              '',
              ['modified', 'created', 'title'].map((value) => ({
                text: value,
                onPress: () => save('sort', value),
              })),
            ),
          )}
        </View>
        <View style={[s.section, { backgroundColor: c.surface }]}>
          <Text style={[s.sectionLabel, { color: c.secondary }]}>EDITOR</Text>
          <View style={s.inputRow}>
            <Text style={[s.label, { color: c.text }]}>Font size</Text>
            <TextInput
              value={font}
              onChangeText={(v) => setFont(v.replace(/[^0-9]/g, ''))}
              onEndEditing={() => save('fontSize', font)}
              keyboardType="number-pad"
              style={[s.input, { color: c.text, borderColor: c.separator }]}
            />
          </View>
        </View>
        <View style={[s.section, { backgroundColor: c.surface }]}>
          <Text style={[s.sectionLabel, { color: c.secondary }]}>DATA</Text>
          <View style={s.inputRow}>
            <Text style={[s.label, { color: c.text }]}>Recently Deleted days</Text>
            <TextInput
              value={retention}
              onChangeText={(v) => setRetention(v.replace(/[^0-9]/g, ''))}
              onEndEditing={() => save('retention', retention)}
              keyboardType="number-pad"
              style={[s.input, { color: c.text, borderColor: c.separator }]}
            />
          </View>
          {row('Free storage', Math.floor(Paths.availableDiskSpace / 1048576) + ' MB', () =>
            Alert.alert('Storage', 'Available device space'),
          )}
          {row('Export all notes', 'Backup', () =>
            exportBackup().catch((e) => Alert.alert('Export failed', String(e))),
          )}
          <Pressable onPress={importFile} style={[s.row, { borderBottomColor: c.separator }]}>
            <Text style={[s.label, { color: c.text }]}>Import backup</Text>
            <Text style={{ color: c.secondary, marginRight: 6 }}>
              {importing ? 'Restoring…' : 'Restore'}
            </Text>
            <ChevronRight size={17} color={c.secondary} />
          </Pressable>
        </View>
        <View style={[s.section, { backgroundColor: c.surface }]}>
          <Text style={[s.sectionLabel, { color: c.secondary }]}>ABOUT</Text>
          {row('Application version', Constants.expoConfig?.version || '1.0.0', () => {})}
          {row('Privacy', 'Local only', () =>
            Alert.alert(
              'Privacy',
              'Your notes remain on this device. NoteIt does not collect analytics or transmit note contents.',
            ),
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
const s = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 16 },
  header: { height: 50, flexDirection: 'row', alignItems: 'center' },
  title: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '600' },
  section: { borderRadius: 12, marginBottom: 16, overflow: 'hidden' },
  sectionLabel: { fontSize: 12, fontWeight: '700', paddingHorizontal: 12, paddingTop: 10 },
  row: {
    height: 52,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  label: { flex: 1, fontSize: 17 },
  inputRow: { height: 52, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center' },
  input: { width: 64, height: 36, borderWidth: 1, borderRadius: 8, textAlign: 'center' },
});
