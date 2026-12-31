import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, SectionList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import Ellipsis from 'lucide-react-native/icons/ellipsis';
import Plus from 'lucide-react-native/icons/plus';
import Search from 'lucide-react-native/icons/search';
import Pin from 'lucide-react-native/icons/pin';
import {
  rememberSearch,
  duplicateNote,
  moveNote,
  searchHistory,
  setNotePinned,
  softDeleteNote,
  allFolders,
  getPreference,
  setPreference,
} from '@/lib/database';
import { useDialog } from '@/components/dialog';
import { previews, Preview, Sort } from '@/lib/previews';
import { useAppearance } from '@/hooks/appearance';

function groupName(n: number) {
  const d = new Date(n),
    now = new Date(),
    day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  if (diff <= 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  if (diff < 7) return 'Previous 7 Days';
  if (diff < 30) return 'Previous 30 Days';
  return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}
export default function NotesScreen() {
  const { folder, title, tag } = useLocalSearchParams<{ folder: string; title: string; tag?: string }>();
  const { colors: c } = useAppearance();
  const { open, modal } = useDialog();
  const [notes, setNotes] = useState<Preview[]>([]);
  const [query, setQuery] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [sort, setSort] = useState<Sort>('modified');
  const [revision, refresh] = useState(0);
  const [focused, setFocused] = useState(false);
  const [loading, setLoading] = useState(true);
  useFocusEffect(
    useCallback(() => {
      if (__DEV__) console.debug('[NoteIt] notes focused');
      setSort(getPreference('sort', 'modified') as Sort);
      setFocused(true);
      return () => {
        if (__DEV__) console.debug('[NoteIt] notes blurred');
        setFocused(false);
      };
    }, []),
  );
  useEffect(() => {
    if (!focused) return;
    let cancelled = false;
    const timer = setTimeout(
      async () => {
        try {
          const result = await previews(folder, tag, query, sort);
          if (cancelled) return;
          setNotes(result);
          if (query.trim()) rememberSearch(query.trim());
          setHistory(searchHistory());
        } catch (error) {
          if (!cancelled) Alert.alert('Could not load notes', String(error));
        } finally {
          if (!cancelled) setLoading(false);
        }
      },
      query.trim() ? 250 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [folder, tag, query, sort, revision, focused]);
  const menu = (n: Preview) => {
    const action = (run: () => void) => () => {
      run();
      refresh((value) => value + 1);
    };
    open({
      title: n.title || 'Untitled',
      choices: [
        { label: n.pinned ? 'Unpin' : 'Pin', run: action(() => setNotePinned(n.id, !n.pinned)) },
        { label: 'Duplicate', run: action(() => duplicateNote(n.id)) },
        {
          label: 'Move',
          run: () =>
            open({
              title: 'Move to',
              choices: allFolders().map((f) => ({
                label: f.name,
                run: action(() => moveNote(n.id, f.id === 'inbox' ? null : f.id)),
              })),
            }),
        },
        { label: 'Delete', run: action(() => softDeleteNote(n.id)) },
      ],
    });
  };
  const grouped = useMemo(() => {
    const groups = new Map<string, Preview[]>();
    for (const note of notes) {
      const key = note.pinned ? 'Pinned' : sort === 'modified' ? groupName(note.modified_at) : 'Notes';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(note);
    }
    return Array.from(groups, ([title, data]) => ({ title, data }));
  }, [notes, sort]);
  return (
    <SafeAreaView edges={['top', 'bottom']} style={[s.container, { backgroundColor: c.background }]}>
      <View style={s.header}>
        <Pressable onPress={() => router.back()} style={s.back}>
          <ChevronLeft size={28} color={c.accent} />
        </Pressable>
        <Text numberOfLines={1} style={[s.title, { color: c.text }]}>
          {title || 'Notes'}
        </Text>
        <Pressable
          onPress={() =>
            open({
              title: 'Sort',
              choices: (['modified', 'created', 'title'] as const).map((value) => ({
                label: value,
                selected: sort === value,
                run: () => {
                  setPreference('sort', value);
                  setSort(value);
                },
              })),
            })
          }
        >
          <Ellipsis size={24} color={c.accent} />
        </Pressable>
      </View>
      <View style={[s.search, { backgroundColor: c.surface }]}>
        <Search size={18} color={c.secondary} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search"
          placeholderTextColor={c.secondary}
          style={[s.input, { color: c.text }]}
        />
        {!query && history.length > 0 && (
          <Pressable
            onPress={() =>
              open({
                title: 'Recent searches',
                choices: history.map((label) => ({ label, run: () => setQuery(label) })),
              })
            }
          >
            <Text style={{ color: c.accent }}>Recent</Text>
          </Pressable>
        )}
      </View>
      {modal}
      <SectionList
        sections={grouped}
        keyExtractor={(n) => n.id}
        renderSectionHeader={({ section }) => (
          <Text style={[s.group, { color: c.secondary }]}>{section.title}</Text>
        )}
        renderItem={({ item: n }) => (
          <Pressable
            key={n.id}
            onLongPress={() => menu(n)}
            onPress={() =>
              router.push({
                pathname: '/note/[id]',
                params: { id: n.id, folder: n.folder_id ?? 'inbox' },
              })
            }
            style={[s.note, { borderBottomColor: c.separator }]}
          >
            <View style={s.noteRow}>
              <Text numberOfLines={1} style={[s.noteTitle, { color: c.text }]}>
                {n.title || 'New Note'}
              </Text>
              {n.pinned ? <Pin size={14} color={c.accent} /> : null}
            </View>
            <Text numberOfLines={2} style={[s.preview, { color: c.secondary }]}>
              {n.plain_text || 'No additional text'}
            </Text>
            <Text style={[s.time, { color: c.secondary }]}>
              {new Date(n.modified_at).toLocaleDateString()}
            </Text>
          </Pressable>
        )}
        ListEmptyComponent={
          <View style={s.empty}>
            <Text style={[s.emptyTitle, { color: c.text }]}>
              {loading ? 'Loading…' : query ? 'No results' : 'No Notes'}
            </Text>
            <Text style={{ color: c.secondary }}>
              {query || loading ? '' : 'Create a note to get started.'}
            </Text>
          </View>
        }
      />
      {!tag && (
        <View style={s.bottom}>
          <Pressable
            accessibilityLabel="New note"
            onPress={() =>
              router.push({
                pathname: '/note/[id]',
                params: { id: 'new', folder: folder === 'all' ? 'inbox' : folder },
              })
            }
          >
            <Plus size={32} color={c.accent} />
          </Pressable>
        </View>
      )}
    </SafeAreaView>
  );
}
const s = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 16 },
  header: { height: 50, flexDirection: 'row', alignItems: 'center' },
  back: { width: 48 },
  title: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '600' },
  search: {
    height: 38,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    marginBottom: 8,
  },
  input: { flex: 1, fontSize: 17, marginLeft: 8 },
  group: { fontSize: 14, fontWeight: '700', marginTop: 14, marginBottom: 6 },
  note: { paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  noteRow: { flexDirection: 'row', alignItems: 'center' },
  noteTitle: { fontSize: 17, fontWeight: '600', flex: 1 },
  preview: { fontSize: 15, lineHeight: 20, marginTop: 2 },
  time: { fontSize: 12, marginTop: 4 },
  empty: { alignItems: 'center', marginTop: 120 },
  emptyTitle: { fontSize: 21, fontWeight: '700', marginBottom: 6 },
  bottom: { height: 64, alignItems: 'flex-end', justifyContent: 'center' },
});
