const React = require('react');
const { createRoot } = require('react-dom/client');
const { JSDOM } = require('jsdom');
const { act } = React;
const Note = require('../app/note/[id]').default;
const db = require('../lib/database');
const mockPop = jest.fn();
const mockSnapshot = jest.fn();
let mockBack;
let mockDuringRelease;
let mockChange;
let mockId;
let mockState;
let mockTitleChange;
let mockDelete;
let mockAttach;
let mockMenu;
const mockCopy = jest.fn();

jest.mock('lucide-react-native', () => ({}));
jest.mock('lucide-react-native/icons/chevron-left', () => () => null);
jest.mock('lucide-react-native/icons/ellipsis', () => () => null);
jest.mock('lucide-react-native/icons/bold', () => () => null);
jest.mock('lucide-react-native/icons/italic', () => () => null);
jest.mock('lucide-react-native/icons/underline', () => () => null);
jest.mock('lucide-react-native/icons/list', () => () => null);
jest.mock('lucide-react-native/icons/list-ordered', () => () => null);
jest.mock('lucide-react-native/icons/quote', () => () => null);
jest.mock('lucide-react-native/icons/code', () => () => null);
jest.mock('lucide-react-native/icons/undo-2', () => () => null);
jest.mock('lucide-react-native/icons/redo-2', () => () => null);
jest.mock('lucide-react-native/icons/image', () => () => null);
jest.mock('lucide-react-native/icons/paperclip', () => () => null);
jest.mock('lucide-react-native/icons/share-2', () => () => null);

jest.mock('expo-router', () => ({
  useFocusEffect: effect => require('react').useEffect(effect, [effect]),
  useLocalSearchParams: () => ({ id: mockId, folder: 'inbox' }),
  router: { back: () => mockBack() },
  usePreventRemove: (enabled, callback) => {
    require('react').useLayoutEffect(() => {
      mockBack = enabled ? () => callback({ repeat: mockPop }) : mockPop;
      if (!enabled && mockDuringRelease && !mockPop.mock.calls.length) mockBack();
    });
  },
}));
jest.mock('react-native', () => ({
  StyleSheet: { create: styles => styles },
  Alert: { alert: jest.fn() },
  Keyboard: { dismiss: jest.fn() },
  AppState: {
    addEventListener: (_, callback) => {
      mockState = callback;
      return { remove() {} };
    },
  },
  ActivityIndicator: 'div', View: 'div', Text: 'span',
  Pressable: ({onPress}) => {
    if (onPress?.name === 'addDocument') mockAttach = onPress;
    if (onPress?.name === 'menu') mockMenu = onPress;
    return null;
  },
  TextInput: ({onChangeText}) => {
    mockTitleChange = onChangeText;
    return null;
  },
  ScrollView: ({children}) => children,
}));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }) => children }));
jest.mock('expo-image-picker', () => ({}));
jest.mock('expo-document-picker', () => ({
  getDocumentAsync: async () => ({ canceled: false, assets: [{ name: 'file', uri: 'file' }] }),
}));
jest.mock('expo-file-system', () => ({}));
jest.mock('expo-sharing', () => ({}));
jest.mock('../lib/attachments', () => ({ storeAttachment: (...args) => mockCopy(...args) }));
jest.mock('./dialog', () => ({
  useDialog: () => ({
    open: ({choices}) => { mockDelete = choices.find(item => item.label === 'Delete').run; },
  }),
}));
jest.mock('./rich-editor', () => ({
  RichEditor: require('react').forwardRef(({ onChange }, ref) => {
    mockChange = onChange;
    require('react').useImperativeHandle(ref, () => ({ snapshot: mockSnapshot }));
    return null;
  }),
}));
jest.mock('../lib/database', () => ({
  getPreference: () => '17', attachmentsFor: () => [], noteTags: () => [],
  createNote: () => ({ id: 'created', title: '', content: '', plain_text: '', deleted_at: null }),
  getNote: () => ({ id: 'existing', title: '', content: '', plain_text: '', deleted_at: null }),
  saveNote: jest.fn(), softDeleteNote: jest.fn(), discardEmptyDraft: jest.fn(),
}));
global.IS_REACT_ACT_ENVIRONMENT = true;
let root;
beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockSnapshot.mockResolvedValue(undefined);
  mockDuringRelease = false;
  mockId = 'existing';
  root = createRoot(new JSDOM().window.document.createElement('div'));
});
afterEach(() => {
  act(() => root.unmount());
  jest.useRealTimers();
});
function mount() {
  act(() => root.render(React.createElement(Note)));
  act(() => jest.advanceTimersByTime(0));
}

test('a second back during release must not pop the parent', async () => {
  mount();
  mockDuringRelease = true;
  await act(async () => mockBack());
  expect(mockPop).toHaveBeenCalledTimes(1);
});

test('editing the title saves before a single back', async () => {
  mount();
  act(() => mockTitleChange('Updated'));
  await act(async () => mockBack());
  expect(db.saveNote).toHaveBeenCalledWith('existing', 'Updated', '', '');
  expect(mockPop).toHaveBeenCalledTimes(1);
});

test('background then active then back', async () => {
  mount();
  await act(async () => mockState('background'));
  mockState('active');
  mockChange('draft', 'draft');
  await act(async () => mockBack());
  expect(db.saveNote).toHaveBeenCalledWith('existing', '', 'draft', 'draft');
  expect(mockPop).toHaveBeenCalledTimes(1);
});

test('snapshot rejection then retry back, assert one pop', async () => {
  mount();
  mockSnapshot.mockRejectedValueOnce(new Error('timeout'));
  mockMenu();
  await act(async () => mockDelete());
  expect(mockPop).not.toHaveBeenCalled();
  await act(async () => mockBack());
  expect(db.softDeleteNote).not.toHaveBeenCalled();
  expect(mockPop).toHaveBeenCalledTimes(1);
});

test('blocked deletion during copying cannot delete on the next back', async () => {
  mount();
  let finish;
  mockCopy.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await act(async () => { mockAttach(); });
  expect(mockCopy).toHaveBeenCalledTimes(1);
  mockMenu();
  act(() => mockDelete());
  expect(mockSnapshot).not.toHaveBeenCalled();
  expect(mockPop).not.toHaveBeenCalled();
  await act(async () => finish());
  await act(async () => mockBack());
  expect(db.softDeleteNote).not.toHaveBeenCalled();
  expect(mockPop).toHaveBeenCalledTimes(1);
});


test('rapid back while a new note is saving flushes once before continuing', async () => {
  mockId = 'new';
  mount();
  let finish;
  mockSnapshot.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  act(() => {
    mockBack();
    mockBack();
  });
  expect(mockSnapshot).toHaveBeenCalledTimes(1);
  expect(mockPop).not.toHaveBeenCalled();
  await act(async () => {
    mockChange('<b>new</b>', 'new');
    finish();
  });
  expect(db.saveNote).toHaveBeenCalledWith('created', '', '<b>new</b>', 'new');
  expect(db.saveNote.mock.invocationCallOrder[0]).toBeLessThan(mockPop.mock.invocationCallOrder[0]);
  expect(db.softDeleteNote).not.toHaveBeenCalled();
  expect(mockPop).toHaveBeenCalledTimes(1);
  expect(require('react-native').Keyboard.dismiss).toHaveBeenCalledTimes(1);
});

test('a failed flush blocks removal and allows retry', async () => {
  mount();
  mockChange('draft', 'draft');
  db.saveNote.mockImplementationOnce(() => { throw Error('disk full'); });
  await act(async () => mockBack());
  expect(mockPop).not.toHaveBeenCalled();
  await act(async () => mockBack());
  expect(mockPop).toHaveBeenCalledTimes(1);
  expect(db.saveNote).toHaveBeenCalledTimes(2);
});
test('background flushes the current draft and then the WebView snapshot', async () => {
  mount();
  mockChange('first', 'first');
  mockSnapshot.mockImplementationOnce(async () => mockChange('final', 'final'));
  await act(async () => mockState('background'));
  expect(db.saveNote.mock.calls).toEqual([
    ['existing', '', 'first', 'first'],
    ['existing', '', 'final', 'final'],
  ]);
  mockState('active');
  expect(mockSnapshot).toHaveBeenCalledTimes(1);
});

test('unmount flushes the known draft and cancels a pending continuation', async () => {
  mount();
  mockChange('draft', 'draft');
  let finish;
  mockSnapshot.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  act(() => mockBack());
  act(() => root.render(null));
  await act(async () => finish());
  expect(db.saveNote).toHaveBeenCalledWith('existing', '', 'draft', 'draft');
  expect(mockPop).not.toHaveBeenCalled();
});

test('single back from a blank new note cleans up once', async () => {
  mockId = 'new';
  mount();
  await act(async () => mockBack());
  expect(db.discardEmptyDraft).toHaveBeenCalledWith('created');
  expect(mockPop).toHaveBeenCalledTimes(1);
});
