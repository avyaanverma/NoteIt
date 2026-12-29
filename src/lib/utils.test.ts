import { htmlToPlainText,isSafeFolderNesting,validateBackupShape } from './utils';

describe('NoteIt utilities',()=>{
 test('converts HTML to searchable plain text',()=>{expect(htmlToPlainText('<h1>Hello</h1><p>World &amp; More</p>')).toBe('Hello World & More')});
 test('rejects self and circular folder nesting',()=>{const folders=[{id:'a',parent_id:'b'},{id:'b',parent_id:'a'}];expect(isSafeFolderNesting(folders,'a','a')).toBe(false);expect(isSafeFolderNesting(folders,'b','a')).toBe(false);expect(isSafeFolderNesting(folders,'a','b')).toBe(false)});
 test('validates backup shape',()=>{expect(validateBackupShape({manifest:{format:'noteit-backup',version:1},folders:[],notes:[],tags:[]})).toBe(true);expect(validateBackupShape({manifest:{format:'other',version:1},folders:[],notes:[],tags:[]})).toBe(false)});
 test('rejects excessive backup note count',()=>{expect(validateBackupShape({manifest:{format:'noteit-backup',version:1},folders:[],notes:new Array(100001).fill({}),tags:[]})).toBe(false)});
});
