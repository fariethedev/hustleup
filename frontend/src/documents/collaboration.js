import * as Y from 'yjs';

export function createSharedDocument(initialText = '') {
  const doc = new Y.Doc();
  // Both participants start from exactly the same immutable purchased file.
  // A reserved seed identity avoids inserting its text twice on first connection.
  const client = doc.clientID;
  doc.clientID = 1;
  doc.getText('text').insert(0, initialText);
  doc.clientID = client === 1 ? 2 : client;
  return doc;
}

export function replaceText(text, next) {
  const old = text.toString();
  let start = 0, end = 0;
  while (start < old.length && start < next.length && old[start] === next[start]) start++;
  while (end < old.length - start && end < next.length - start && old[old.length - end - 1] === next[next.length - end - 1]) end++;
  text.doc.transact(() => {
    if (old.length - start - end) text.delete(start, old.length - start - end);
    if (next.length - start - end) text.insert(start, next.slice(start, next.length - end));
  });
}

export { Y };
