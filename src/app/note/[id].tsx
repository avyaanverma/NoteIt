import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  Keyboard,
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect, useLocalSearchParams, usePreventRemove } from 'expo-router';
import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import Ellipsis from 'lucide-react-native/icons/ellipsis';
import Bold from 'lucide-react-native/icons/bold';
import Italic from 'lucide-react-native/icons/italic';
import Underline from 'lucide-react-native/icons/underline';
import List from 'lucide-react-native/icons/list';
import ListOrdered from 'lucide-react-native/icons/list-ordered';
import Quote from 'lucide-react-native/icons/quote';
import Code from 'lucide-react-native/icons/code';
import Undo2 from 'lucide-react-native/icons/undo-2';
import Redo2 from 'lucide-react-native/icons/redo-2';
import ImageIcon from 'lucide-react-native/icons/image';
import Paperclip from 'lucide-react-native/icons/paperclip';
import Share2 from 'lucide-react-native/icons/share-2';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { RichEditor, RichEditorHandle } from '@/components/rich-editor';
import {
  attachmentsFor,
  createNote,
  getNote,
  saveNote,
  setNotePinned,
  softDeleteNote,
  moveNote,
  allFolders,
  Note,
  duplicateNote,
  getPreference,
  discardEmptyDraft,
  noteTags,
  allTags,
  setNoteTags,
  removeAttachment,
  id as makeId,
} from '@/lib/database';
import { useDialog } from '@/components/dialog';
import { autosave } from '@/lib/autosave';
import { storeAttachment, shareAttachment, removeFile } from '@/lib/attachments';
import { useAppearance } from '@/hooks/appearance';

export default function NoteEditor() {
  const { id, folder } = useLocalSearchParams<{ id: string; folder: string }>();
  return <LoadNote key={JSON.stringify([id, folder])} routeId={id} folder={folder} />;
}
function LoadNote({ routeId, folder }: { routeId: string; folder: string }) {
  const { colors: c } = useAppearance();
  const [note, setNote] = useState<Note | null>();

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const loaded =
          routeId === 'new' ? createNote(folder === 'all' || !folder ? null : folder) : getNote(routeId);
        setNote(loaded?.deleted_at === null ? loaded : null);
      } catch (error) {
        setNote(null);
        Alert.alert('Cannot open note', String(error));
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [routeId, folder]);
  if (note) return <Session note={note} fresh={routeId === 'new'} />;
  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: c.background, alignItems: 'center', justifyContent: 'center' }}
    >
      {note === undefined ? (
        <ActivityIndicator color={c.accent} />
      ) : (
        <Pressable onPress={() => router.back()}>
          <Text style={{ color: c.text }}>Note unavailable. Go back</Text>
        </Pressable>
      )}
    </SafeAreaView>
  );
}
function Session({ note, fresh }: { note: Note; fresh: boolean }) {
  const { colors: c } = useAppearance();
  const { open, modal } = useDialog();
  const [title, setTitle] = useState(note.title);
  const [pinned, setPinned] = useState(Boolean(note.pinned));
  const [font] = useState(() =>
    Math.min(48, Math.max(10, Number(getPreference('fontSize', '17')) || 17)),
  );
  const [attachments, setAttachments] = useState(() => attachmentsFor(note.id));
  const [draft] = useState(() =>
    autosave(
      { title: note.title, html: note.content, plain: note.plain_text },
      (value) => saveNote(note.id, value.title, value.html, value.plain),
      (error) => Alert.alert('Could not save note', String(error)),
    ),
  );
  const editor = useRef<RichEditorHandle>(null);
  const busy = useRef(false);
  const attaching = useRef(false);
  const [leaving, setLeaving] = useState(false);
  const mounted = useRef(false);
  const deleting = useRef(false);
  const onTitleChange = (value: string) => {
    draft.update({ title: value });
    setTitle(value);
  };
  useFocusEffect(useCallback(() => {
    if (__DEV__) console.debug('[NoteIt] note focused');
    return () => {
      if (__DEV__) console.debug('[NoteIt] note blurred');
    };
  }, []));
  useEffect(() => {
    mounted.current = true;
    if (__DEV__) console.debug('[NoteIt] session mounted');
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        draft.flush();
        editor.current
          ?.snapshot()
          .then(() => draft.flush())
          .catch((error) => console.warn('Snapshot failed', error));
      }
    });
    return () => {
      mounted.current = false;
      sub.remove();
      if (__DEV__) console.debug('[NoteIt] session unmounted');
      draft.dispose();
    };
  }, [draft]);
  async function sync() {
    if (__DEV__) console.debug('[NoteIt] snapshot requested');
    if (!editor.current) throw new Error('Editor unavailable.');
    await editor.current.snapshot();
    if (!mounted.current) return false;
    const saved = draft.flush();
    if (__DEV__) console.debug('[NoteIt] snapshot complete, flush', saved);
    return saved;
  }
  usePreventRemove(!leaving, ({ repeat }) => {
    if (__DEV__) console.debug('[NoteIt] prevented, busy', busy.current);
    if (busy.current) return;
    const shouldDelete = deleting.current;
    deleting.current = false;
    if (attaching.current) {
      Alert.alert('Saving attachment', 'Wait for the file to finish copying.');
      return;
    }
    busy.current = true;
    Keyboard.dismiss();
    let continued = false;
    sync()
      .then((saved) => {
        if (!saved) return;
        const current = draft.current();
        if (shouldDelete) softDeleteNote(note.id);
        else if (
          fresh &&
          !current.title.trim() &&
          !current.plain.trim() &&
          !current.html.includes('checkbox') &&
          !attachmentsFor(note.id).length &&
          !noteTags(note.id).length
        ) {
          discardEmptyDraft(note.id);
        }
        // SDK 58 releases prevention and dispatches the blocked action inside repeat().
        // Keep both operations together, without an intervening effect.
        setLeaving(true);
        if (__DEV__) console.debug('[NoteIt] repeat');
        repeat();
        continued = true;
      })
      .catch((error) => Alert.alert('Cannot leave note', String(error)))
      .finally(() => {
        if (!continued) {
          busy.current = false;
          setLeaving(false);
        }
      });
  });
  const persistAttachment = async (asset: {
    name: string;
    uri: string;
    mimeType?: string | null;
    size?: number | null;
  }) => {
    if (attaching.current || busy.current) return;
    attaching.current = true;
    try {
      await storeAttachment(note.id, asset);
      setAttachments(attachmentsFor(note.id));
    } catch (error) {
      Alert.alert('Attachment could not be saved', String(error));
    } finally {
      attaching.current = false;
    }
  };
  const addImage = async () => {
    try {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85 });
      if (!r.canceled && r.assets[0])
        await persistAttachment({
          name: r.assets[0].fileName || `image-${Date.now()}.jpg`,
          uri: r.assets[0].uri,
          mimeType: r.assets[0].mimeType,
          size: r.assets[0].fileSize,
        });
    } catch (error) {
      Alert.alert(
        'Could not select image',
        error instanceof Error ? error.message : 'An unexpected image picker error occurred.',
      );
    }
  };
  const addCamera = async () => {
    try {
      if (!(await ImagePicker.requestCameraPermissionsAsync()).granted) {
        Alert.alert('Camera permission required');
        return;
      }
      const r = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.85 });
      if (!r.canceled && r.assets[0])
        await persistAttachment({
          name: r.assets[0].fileName || `photo-${Date.now()}.jpg`,
          uri: r.assets[0].uri,
          mimeType: r.assets[0].mimeType,
          size: r.assets[0].fileSize,
        });
    } catch (error) {
      Alert.alert(
        'Could not capture image',
        error instanceof Error ? error.message : 'An unexpected camera error occurred.',
      );
    }
  };
  const addDocument = async () => {
    try {
      const r = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
      if (!r.canceled && r.assets[0]) await persistAttachment(r.assets[0]);
    } catch (error) {
      Alert.alert(
        'Could not select document',
        error instanceof Error ? error.message : 'An unexpected document picker error occurred.',
      );
    }
  };

  const share = async () => {
    try {
      if (!(await sync())) return;
      const { html, title } = draft.current();
      const file = new File(Paths.cache, makeId('export') + '.html');
      const heading = title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      file.write(
        '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\';base-uri \'none\';form-action \'none\'"><h1>' +
          heading +
          '</h1>' +
          html,
      );
      if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing unavailable');
      await Sharing.shareAsync(file.uri, { dialogTitle: 'Share note', mimeType: 'text/html' });
    } catch (error) {
      Alert.alert('Cannot export note', String(error));
    }
  };
  const tags = () => {
    const current = noteTags(note.id).map((t) => t.name);
    open({
      title: 'Tags',
      choices: allTags().map((t) => ({
        label: t.name,
        selected: current.includes(t.name),
        run: () => {
          setNoteTags(
            note.id,
            current.includes(t.name) ? current.filter((name) => name !== t.name) : [...current, t.name],
          );
          tags();
        },
      })),
    });
  };
  const menu = () =>
    open({
      title: 'Note Options',
      choices: [
        {
          label: pinned ? 'Unpin' : 'Pin',
          run: () => {
            setNotePinned(note.id, !pinned);
            setPinned(!pinned);
          },
        },
        {
          label: 'Duplicate',
          run: () => {
            sync()
              .then((saved) => {
                if (saved) duplicateNote(note.id);
              })
              .catch((error) => Alert.alert('Cannot duplicate', String(error)));
          },
        },
        {
          label: 'Move',
          run: () =>
            open({
              title: 'Move to',
              choices: allFolders().map((f) => ({
                label: f.name,
                run: () => moveNote(note.id, f.id === 'inbox' ? null : f.id),
              })),
            }),
        },
        { label: 'Tags', run: tags },
        { label: 'Share / Export', run: share },
        {
          label: 'Delete',
          run: () => {
            if (busy.current || deleting.current) return;
            deleting.current = true;
            router.back();
          },
        },
      ],
    });
  const format = (command: string) => editor.current?.execute(command);
  return (
    <SafeAreaView edges={['top', 'bottom']} style={[s.container, { backgroundColor: c.background }]}>
      <View style={s.header}>
        <Pressable onPress={() => {
          if (busy.current) return;
          if (__DEV__) console.debug('[NoteIt] header back');
          router.back();
        }}>
          <ChevronLeft size={28} color={c.accent} />
        </Pressable>
        <Text style={[s.time, { color: c.secondary }]}>
          Updated{' '}
          {new Date(note.modified_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </Text>
        <Pressable onPress={menu}>
          <Ellipsis size={24} color={c.accent} />
        </Pressable>
      </View>
      <TextInput
        value={title}
        onChangeText={onTitleChange}
        placeholder="Title"
        placeholderTextColor={c.secondary}
        style={[s.title, { color: c.text, fontSize: font + 4 }]}
      />
      <RichEditor
        ref={editor}
        initialHtml={note.content}
        color={c.text}
        fontSize={font}
        onChange={(html, plain) => draft.update({ html, plain })}
      />
      {attachments.length > 0 && (
        <ScrollView horizontal style={s.attachments}>
          {attachments.map((a) => (
            <Pressable
              key={a.id}
              onPress={() =>
                shareAttachment(a).catch((error) => Alert.alert('Cannot share', String(error)))
              }
              onLongPress={() =>
                Alert.alert(a.name, 'Remove attachment?', [
                  {
                    text: 'Remove',
                    style: 'destructive',
                    onPress: () => {
                      removeAttachment(a.id);
                      removeFile(a.uri);
                      setAttachments(attachmentsFor(note.id));
                    },
                  },
                  { text: 'Cancel', style: 'cancel' },
                ])
              }
              style={[s.attachment, { backgroundColor: c.surface }]}
            >
              <Text numberOfLines={1} style={{ color: c.text, maxWidth: 160 }}>
                {a.name}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
      {modal}
      <View style={[s.toolbar, { backgroundColor: c.surface, borderTopColor: c.separator }]}>
        <ScrollView horizontal keyboardShouldPersistTaps="always" showsHorizontalScrollIndicator={false}>
          <Pressable style={s.tool} onPress={() => format('formatBlock|h2')}>
            <Text style={{ color: c.text }}>H2</Text>
          </Pressable>
          <Pressable style={s.tool} onPress={() => format('strikeThrough')}>
            <Text style={{ color: c.text, textDecorationLine: 'line-through' }}>S</Text>
          </Pressable>
          <Pressable style={s.tool} onPress={() => format('checklist')}>
            <Text style={{ color: c.text }}>☑</Text>
          </Pressable>
          <Pressable
            style={s.tool}
            onPress={() =>
              open({
                title: 'Link selected text',
                submit: (url) => {
                  if (!/^https?:\/\/[^\s|]+$/i.test(url)) throw new Error('Enter an HTTP or HTTPS URL');
                  format('createLink|' + url);
                },
              })
            }
          >
            <Text style={{ color: c.text }}>Link</Text>
          </Pressable>
          <Pressable style={s.tool} onPress={() => format('bold')}>
            <Bold size={20} color={c.text} />
          </Pressable>
          <Pressable style={s.tool} onPress={() => format('italic')}>
            <Italic size={20} color={c.text} />
          </Pressable>
          <Pressable style={s.tool} onPress={() => format('underline')}>
            <Underline size={20} color={c.text} />
          </Pressable>
          <Pressable style={s.tool} onPress={() => format('insertUnorderedList')}>
            <List size={20} color={c.text} />
          </Pressable>
          <Pressable style={s.tool} onPress={() => format('insertOrderedList')}>
            <ListOrdered size={20} color={c.text} />
          </Pressable>
          <Pressable style={s.tool} onPress={() => format('formatBlock|blockquote')}>
            <Quote size={20} color={c.text} />
          </Pressable>
          <Pressable style={s.tool} onPress={() => format('formatBlock|pre')}>
            <Code size={20} color={c.text} />
          </Pressable>
          <Pressable style={s.tool} onPress={() => format('undo')}>
            <Undo2 size={20} color={c.text} />
          </Pressable>
          <Pressable style={s.tool} onPress={() => format('redo')}>
            <Redo2 size={20} color={c.text} />
          </Pressable>
          <Pressable style={s.tool} onPress={addImage}>
            <ImageIcon size={20} color={c.text} />
          </Pressable>
          <Pressable style={s.tool} onPress={addCamera}>
            <ImageIcon size={20} color={c.accent} />
          </Pressable>
          <Pressable style={s.tool} onPress={addDocument}>
            <Paperclip size={20} color={c.text} />
          </Pressable>
          <Pressable style={s.tool} onPress={share}>
            <Share2 size={20} color={c.text} />
          </Pressable>
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}
const s = StyleSheet.create({
  container: { flex: 1 },
  header: {
    height: 48,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  time: { fontSize: 12 },
  title: { paddingHorizontal: 16, paddingVertical: 8, fontSize: 22, fontWeight: '700' },
  toolbar: { height: 52, borderTopWidth: StyleSheet.hairlineWidth },
  tool: { width: 44, height: 52, alignItems: 'center', justifyContent: 'center' },
  attachments: { maxHeight: 48, paddingHorizontal: 12 },
  attachment: {
    height: 36,
    borderRadius: 8,
    justifyContent: 'center',
    paddingHorizontal: 10,
    marginRight: 8,
  },
});
