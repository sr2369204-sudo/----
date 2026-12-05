class Directory { constructor(...parts) { this.parts = parts; this.uri = parts.map((p) => (typeof p === 'string' ? p : (p && p.uri) || '')).join('/'); } }
class File {
  constructor(...parts) { this.parts = parts; this.uri = parts.map((p) => (typeof p === 'string' ? p : (p && p.uri) || '')).join('/'); this.exists = false; }
  create() {} text() { return ''; }
}
const Paths = { cache: { uri: 'file:///cache/' }, document: { uri: 'file:///docs/' } };
module.exports = { Directory, File, Paths };
