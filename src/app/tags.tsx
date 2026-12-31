import { useCallback, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import Plus from 'lucide-react-native/icons/plus';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import { createTag, deleteTag, renameTag, Tag } from '@/lib/database';
import { tagCounts } from '@/lib/previews';
import { useDialog } from '@/components/dialog';
import { useAppearance } from '@/hooks/appearance';

export default function TagsScreen() {
  const { colors: c } = useAppearance();
  const { open, modal } = useDialog();
  const [tags, setTags] = useState<ReturnType<typeof tagCounts>>([]);
  const refresh = useCallback(() => setTags(tagCounts()), []);
  useFocusEffect(refresh);
  const add = () =>
    open({
      title: 'New Tag',
      submit: (name) => {
        createTag(name);
        refresh();
      },
    });
  const menu = (t: Tag) =>
    open({
      title: t.name,
      choices: [
        {
          label: 'Rename',
          run: () =>
            open({
              title: 'Rename Tag',
              initial: t.name,
              submit: (name) => {
                renameTag(t.id, name);
                refresh();
              },
            }),
        },
        {
          label: 'Delete',
          run: () =>
            Alert.alert('Delete tag?', t.name, [
              { text: 'Cancel' },
              {
                text: 'Delete',
                onPress: () => {
                  deleteTag(t.id);
                  refresh();
                },
              },
            ]),
        },
      ],
    });
  return (
    <SafeAreaView style={[s.container, { backgroundColor: c.background }]}>
      {modal}
      <View style={s.header}>
        <Pressable onPress={() => router.back()}>
          <ChevronLeft size={28} color={c.accent} />
        </Pressable>
        <Text style={[s.title, { color: c.text }]}>Tags</Text>
        <Pressable onPress={add}>
          <Plus size={26} color={c.accent} />
        </Pressable>
      </View>
      <FlatList
        data={tags}
        keyExtractor={(t) => t.id}
        renderItem={({ item: t }) => (
          <Pressable
            onLongPress={() => menu(t)}
            onPress={() =>
              router.push({
                pathname: '/notes/[folder]',
                params: { folder: 'all', tag: t.id, title: '#' + t.name },
              })
            }
            style={[s.row, { borderBottomColor: c.separator }]}
          >
            <Text style={[s.name, { color: c.text }]}>#{t.name}</Text>
            <Text style={{ color: c.secondary, marginRight: 8 }}>{t.count}</Text>
            <ChevronRight size={18} color={c.secondary} />
          </Pressable>
        )}
        ListEmptyComponent={
          <View style={s.empty}>
            <Text style={{ color: c.secondary }}>No tags yet</Text>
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
  row: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  name: { flex: 1, fontSize: 17 },
  empty: { alignItems: 'center', marginTop: 120 },
});
