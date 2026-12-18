import test from 'node:test';
import assert from 'node:assert/strict';
import { createSharedDocument, replaceText, Y } from './collaboration.js';

test('simultaneous buyer and seller edits merge without duplicating the purchased text', () => {
  const buyer = createSharedDocument('Original contract');
  const seller = createSharedDocument('Original contract');
  replaceText(buyer.getText('text'), 'Buyer: Original contract');
  replaceText(seller.getText('text'), 'Original contract signed');
  const a = Y.encodeStateAsUpdate(buyer), b = Y.encodeStateAsUpdate(seller);
  Y.applyUpdate(buyer, b, 'remote'); Y.applyUpdate(seller, a, 'remote');
  assert.equal(buyer.getText('text').toString(), 'Buyer: Original contract signed');
  assert.equal(seller.getText('text').toString(), buyer.getText('text').toString());
  Y.applyUpdate(seller, a, 'remote');
  assert.equal(seller.getText('text').toString(), 'Buyer: Original contract signed');
  const reopened = createSharedDocument('Original contract');
  Y.applyUpdate(reopened, Y.encodeStateAsUpdate(buyer), 'remote');
  assert.equal(reopened.getText('text').toString(), 'Buyer: Original contract signed');
});

test('undo removes only local PDF marks and preserves the other participant signature', () => {
  const a = createSharedDocument(), b = createSharedDocument();
  const undo = new Y.UndoManager(a.getArray('annotations'));
  a.getArray('annotations').push([{ text: 'Buyer name' }]);
  b.getArray('annotations').push([{ signature: 'Seller signature' }]);
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b), 'remote');
  undo.undo();
  assert.deepEqual(a.getArray('annotations').toArray(), [{ signature: 'Seller signature' }]);
});
