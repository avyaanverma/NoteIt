import { useCallback, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import FolderIcon from 'lucide-react-native/icons/folder';
import Plus from 'lucide-react-native/icons/plus';
import Search from 'lucide-react-native/icons/search';
import Settings from 'lucide-react-native/icons/settings';
import Trash2 from 'lucide-react-native/icons/trash-2';
import { moveFolder, createFolder, deleteFolder, renameFolder, Folder } from '@/lib/database';
import { folderCounts } from '@/lib/previews';
import { useDialog } from '@/components/dialog';
import { useAppearance } from '@/hooks/appearance';

export default function FoldersScreen() {
  const { colors: c } = useAppearance();
  const { open, modal } = useDialog();
  const [counts, setCounts] = useState<ReturnType<typeof folderCounts>>({
    folders: [],
    active: 0,
    deleted: 0,
  });
  const [query, setQuery] = useState('');
  const refresh = useCallback(() => setCounts(folderCounts()), []);
  useFocusEffect(useCallback(() => {
    if (__DEV__) console.debug('[NoteIt] folders focused');
    refresh();
    return () => {
      if (__DEV__) console.debug('[NoteIt] folders blurred');
    };
  }, [refresh]));
  const folders = counts.folders.filter((f) => f.id !== 'inbox');
  const parentNames = new Map(folders.map((f) => [f.id, f.name]));
  const filtered = folders.filter((f) => f.name.toLowerCase().includes(query.toLowerCase()));
  const add = (parent: string | null = null) =>
    open({
      title: 'New Folder',
      submit: (name) => {
        createFolder(name, parent);
        refresh();
      },
    });
  const menu = (folder: Folder) =>
    open({
      title: folder.name,
      choices: [
        {
          label: 'Rename',
          run: () =>
            open({
              title: 'Rename Folder',
              initial: folder.name,
              submit: (name) => {
                renameFolder(folder.id, name);
                refresh();
              },
            }),
        },
        { label: 'New subfolder', run: () => add(folder.id) },
        {
          label: 'Move',
          run: () =>
            open({
              title: 'Move folder',
              choices: [
                {
                  label: 'Top level',
                  run: () => {
                    moveFolder(folder.id, null);
                    refresh();
                  },
                },
                ...folders
                  .filter((f) => f.id !== folder.id)
                  .map((f) => ({
                    label: f.name,
                    run: () => {
                      moveFolder(folder.id, f.id);
                      refresh();
                    },
                  })),
              ],
            }),
        },
        {
          label: 'Delete',
          run: () =>
            Alert.alert('Delete Folder?', 'Notes move to All Notes. Subfolders become top level.', [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Delete',
                style: 'destructive',
                onPress: () => {
                  deleteFolder(folder.id);
                  refresh();
                },
              },
            ]),
        },
      ],
    });
  const smart = (title: string, folderId: string | null, deleted = false) => (
    <Pressable
      onPress={() =>
        router.push(
          deleted
            ? '/deleted'
            : { pathname: '/notes/[folder]', params: { folder: folderId ?? 'all', title } },
        )
      }
      style={[s.row, { borderBottomColor: c.separator }]}
    >
      <View style={[s.folderIcon, { backgroundColor: c.surface }]}>
        {deleted ? <Trash2 size={20} color={c.accent} /> : <FolderIcon size={20} color={c.accent} />}
      </View>
      <Text style={[s.rowTitle, { color: c.text }]}>{title}</Text>
      <Text style={[s.count, { color: c.secondary }]}>{deleted ? counts.deleted : counts.active}</Text>
      <ChevronRight size={18} color={c.secondary} />
    </Pressable>
  );
  return (
    <SafeAreaView edges={['top', 'bottom']} style={[s.container, { backgroundColor: c.background }]}>
      <View style={s.header}>
        <Text style={[s.heading, { color: c.text }]}>Folders</Text>
        <Pressable accessibilityLabel="Settings" onPress={() => router.push('/settings')}>
          <Settings size={25} color={c.accent} />
        </Pressable>
      </View>
      <View style={[s.search, { backgroundColor: c.surface }]}>
        <Search size={18} color={c.secondary} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search"
          placeholderTextColor={c.secondary}
          style={[s.searchInput, { color: c.text }]}
        />
      </View>
      <FlatList
        data={[
          {
            key: 'all',
            title: 'All Notes',
            action: () =>
              router.push({
                pathname: '/notes/[folder]',
                params: { folder: 'all', title: 'All Notes' },
              }),
          },
          { key: 'deleted', title: 'Recently Deleted', action: () => router.push('/deleted') },
          ...filtered.map((f) => ({
            key: f.id,
            title: (f.parent_id ? (parentNames.get(f.parent_id) ?? '') + ' / ' : '') + f.name,
            action: () =>
              router.push({ pathname: '/notes/[folder]', params: { folder: f.id, title: f.name } }),
            folder: f,
          })),
        ]}
        keyExtractor={(i) => i.key}
        renderItem={({ item }) => {
          if (item.key === 'all') return smart('All Notes', null);
          if (item.key === 'deleted') return smart('Recently Deleted', null, true);
          if (!('folder' in item)) return null;
          return (
            <Pressable
              onLongPress={() => menu(item.folder)}
              onPress={item.action}
              style={[s.row, { borderBottomColor: c.separator }]}
            >
              <View style={[s.folderIcon, { backgroundColor: c.surface }]}>
                <FolderIcon size={20} color={c.accent} />
              </View>
              <Text style={[s.rowTitle, { color: c.text }]}>{item.title}</Text>
              <Text style={[s.count, { color: c.secondary }]}>{item.folder.count}</Text>
              <ChevronRight size={18} color={c.secondary} />
            </Pressable>
          );
        }}
      />
      {modal}
      <View style={s.bottom}>
        <Pressable onPress={() => router.push('/tags')}>
          <Text style={{ color: c.accent }}>Tags</Text>
        </Pressable>
        <Pressable accessibilityLabel="New folder" onPress={() => add()}>
          <FolderIcon size={24} color={c.accent} />
        </Pressable>
        <Pressable
          accessibilityLabel="New note"
          onPress={() => router.push({ pathname: '/note/[id]', params: { id: 'new', folder: 'inbox' } })}
        >
          <Plus size={32} color={c.accent} />
        </Pressable>
      </View>
    </SafeAreaView>
  );
}
const s = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 16 },
  header: { height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heading: { fontSize: 34, fontWeight: '700' },
  search: {
    height: 38,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    marginBottom: 12,
  },
  searchInput: { flex: 1, fontSize: 17, marginLeft: 8 },
  row: {
    height: 64,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  folderIcon: {
    width: 38,
    height: 38,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  rowTitle: { flex: 1, fontSize: 17 },
  count: { fontSize: 15, marginRight: 8 },
  bottom: { height: 64, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
