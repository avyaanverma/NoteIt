import { useCallback, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import { permanentDeleteNote, restoreNote, clearDeleted } from '@/lib/database';
import { collectOrphans } from '@/lib/attachments';
import { deletedPreviews, type Preview } from '@/lib/previews';
import { useAppearance } from '@/hooks/appearance';

export default function DeletedScreen() {
  const { colors: c } = useAppearance();
  const [notes, setNotes] = useState<Preview[]>([]);
  useFocusEffect(useCallback(() => setNotes(deletedPreviews()), []));
  const menu = (n: Preview) =>
    Alert.alert(n.title || 'Untitled', '', [
      {
        text: 'Recover',
        onPress: () => {
          restoreNote(n.id);
          setNotes(deletedPreviews());
        },
      },
      {
        text: 'Delete Forever',
        style: 'destructive',
        onPress: () => {
          Alert.alert('Delete forever?', 'This cannot be undone.', [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Delete',
              style: 'destructive',
              onPress: () => {
                permanentDeleteNote(n.id);
                setNotes(deletedPreviews());
                collectOrphans();
              },
            },
          ]);
        },
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  return (
    <SafeAreaView style={[s.container, { backgroundColor: c.background }]}>
      <View style={s.header}>
        <Pressable onPress={() => router.back()}>
          <ChevronLeft size={28} color={c.accent} />
        </Pressable>
        <Text style={[s.title, { color: c.text }]}>Recently Deleted</Text>
        <Pressable
          onPress={() =>
            Alert.alert('Recently Deleted', 'Choose an action', [
              { text: 'Cancel' },
              {
                text: 'Recover all',
                onPress: () => {
                  clearDeleted(true);
                  setNotes(deletedPreviews());
                },
              },
              {
                text: 'Delete all',
                onPress: () =>
                  Alert.alert('Delete all forever?', 'This cannot be undone.', [
                    { text: 'Cancel' },
                    {
                      text: 'Delete',
                      onPress: () => {
                        clearDeleted(false);
                        setNotes(deletedPreviews());
                        collectOrphans();
                      },
                    },
                  ]),
              },
            ])
          }
        >
          <Text style={{ color: c.accent }}>Edit</Text>
        </Pressable>
      </View>
      <FlatList
        data={notes}
        keyExtractor={(n) => n.id}
        renderItem={({ item: n }) => (
          <Pressable onPress={() => menu(n)} style={[s.row, { borderBottomColor: c.separator }]}>
            <Text numberOfLines={1} style={[s.name, { color: c.text }]}>
              {n.title || 'Untitled'}
            </Text>
            <Text numberOfLines={1} style={{ color: c.secondary }}>
              {n.plain_text}
            </Text>
          </Pressable>
        )}
        ListEmptyComponent={
          <View style={s.empty}>
            <Text style={[s.name, { color: c.text }]}>No Deleted Notes</Text>
          </View>
        }
      />
    </SafeAreaView>
  );
}
const s = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 16 },
  header: { height: 50, flexDirection: 'row', alignItems: 'center' },
  title: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '600' },
  row: { paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  name: { fontSize: 17, fontWeight: '600' },
  empty: { alignItems: 'center', marginTop: 120 },
});
