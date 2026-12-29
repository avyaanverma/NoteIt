const { Buffer } = require('node:buffer');
const { createHash } = require('node:crypto');
const files = new Map();
class Directory {
  constructor(parent, name) {
    this.uri = parent + '/' + name;
  }
  get exists() {
    return true;
  }
  list() {
    return [...files.keys()].filter((uri) => uri.startsWith(this.uri + '/')).map((uri) => new File(uri));
  }
}
class File {
  constructor(parent, name) {
    this.uri = name ? (parent.uri ?? parent) + '/' + name : parent;
  }
  get name() {
    return this.uri.split('/').pop();
  }
  get parentDirectory() {
    return { uri: this.uri.slice(0, this.uri.lastIndexOf('/')) };
  }
  get exists() {
    return files.has(this.uri);
  }
  get size() {
    return files.get(this.uri)?.length ?? 0;
  }
  get md5() {
    return createHash('md5').update(files.get(this.uri)).digest('hex');
  }
  async digest() {
    return this.md5;
  }
  create() {
    if (this.exists) throw new Error('collision');
    this.write('');
  }
  write(bytes) {
    files.set(this.uri, Buffer.from(bytes));
  }
  delete() {
    files.delete(this.uri);
  }
  async text() {
    return files.get(this.uri).toString();
  }
  async copy(destination) {
    destination.write(files.get(this.uri));
  }
  open() {
    let position = 0;
    return {
      readBytes: async (length) => {
        const bytes = files.get(this.uri).subarray(position, position + length);
        position += bytes.length;
        return bytes;
      },
      writeBytes: async (bytes) => this.write(Buffer.concat([files.get(this.uri), bytes])),
      close() {},
    };
  }
}
module.exports = {
  File,
  Directory,
  Paths: { document: 'doc', cache: 'cache' },
  FileMode: { ReadOnly: 'r' },
  files,
};
