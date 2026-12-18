import { Y, createSharedDocument, replaceText } from './collaboration';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PDFDocument, PDFName, PDFSignature, StandardFonts, rgb } from 'pdf-lib';
import mammoth from 'mammoth/mammoth.browser';
import { Document, ImageRun, Packer, Paragraph, TextRun } from 'docx';

/* global __PDF_WORKER_SOURCE__ */
pdfjs.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([__PDF_WORKER_SOURCE__], { type: 'text/javascript' }));
const $ = id => document.getElementById(id);
const emit = message => window.ReactNativeWebView?.postMessage(JSON.stringify(message));
const fail = message => { $('error').textContent = message; emit({ type: 'busy', value: false }); };
const clearError = () => { $('error').textContent = ''; };
const markDirty = () => emit({ type: 'dirty', value: true });
const bytesFromBase64 = encoded => Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
const base64FromBytes = bytes => {
  let value = '';
  for (let i = 0; i < bytes.length; i += 0x8000) value += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(value);
};
let mode = null, pdf = null, pdfSource = null, pageNumber = 1, viewport = null;
let annotations = [], tool = null, signature = [], signatureFor = null, wordSignature = null;
let shared = null, sharedUndo = null, actorId = null, sharedSignatures = null;
let composing = false, deferredUpdates = [];
let signedPdf = false, rendering = 0;
const canvas = $('page'), overlay = $('overlay'), signCanvas = $('signature');

window.setDocumentTheme = light => document.body.classList.toggle('dark', !light);
window.openEditorDocument = async ({ name, base64, kind }) => {
  clearError();
  try {
    emit({ type: 'busy', value: true });
    $('status').textContent = `Opening ${name}…`;
    const bytes = bytesFromBase64(base64);
    if (kind === 'pdf') {
      const editable = await PDFDocument.load(bytes.slice(), { updateMetadata: false });
      const hasXfa = !!editable.catalog.AcroForm()?.has(PDFName.of('XFA'));
      signedPdf = hasXfa || editable.getForm().getFields().some(field => field instanceof PDFSignature);
      const loaded = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, useWorkerFetch: false }).promise;
      if (pdf) await pdf.destroy();
      pdf = loaded; pdfSource = bytes; mode = 'pdf'; pageNumber = 1; annotations = []; tool = null;
      $('pdf-section').style.display = 'block'; $('word-section').style.display = 'none';
      $('status').textContent = signedPdf ? 'This PDF contains a signature field or an unsupported form. You can view it, but editing is disabled to protect it.' : name;
      await renderPage();
    } else if (kind === 'docx') {
      const result = await mammoth.extractRawText({ arrayBuffer: bytes.buffer });
      if (pdf) await pdf.destroy();
      pdf = null; pdfSource = null; mode = 'docx'; wordSignature = null;
      $('word').value = result.value; $('pdf-section').style.display = 'none'; $('word-section').style.display = 'block';
      $('status').textContent = name;
    } else throw new Error('Unsupported file type');
    emit({ type: 'opened', name, kind });
  } catch (error) {
    fail(`Could not open this document. It may be encrypted, damaged, or unsupported. ${error?.message || ''}`);
  } finally { emit({ type: 'busy', value: false }); }
};
window.newEditorDocument = async () => {
  if (pdf) await pdf.destroy();
  pdf = null; pdfSource = null; mode = 'docx'; wordSignature = null;
  $('word').value = ''; $('pdf-section').style.display = 'none'; $('word-section').style.display = 'block';
  $('status').textContent = 'New document.docx'; clearError();
  emit({ type: 'opened', name: 'New document.docx', kind: 'docx' });
};

async function renderPage() {
  const request = ++rendering;
  const page = await pdf.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  const width = Math.min(window.innerWidth - 16, 850);
  const nextViewport = page.getViewport({ scale: width / base.width });
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const buffer = document.createElement('canvas');
  buffer.width = Math.ceil(nextViewport.width * ratio); buffer.height = Math.ceil(nextViewport.height * ratio);
  await page.render({ canvasContext: buffer.getContext('2d'), viewport: nextViewport, transform: [ratio, 0, 0, ratio, 0, 0] }).promise;
  if (request !== rendering) return;
  viewport = nextViewport;
  for (const element of [canvas, overlay]) {
    element.width = buffer.width; element.height = buffer.height;
    element.style.width = `${viewport.width}px`; element.style.height = `${viewport.height}px`;
  }
  canvas.getContext('2d').drawImage(buffer, 0, 0);
  $('page-count').textContent = `${pageNumber} / ${pdf.numPages}`;
  $('previous').disabled = pageNumber <= 1; $('next').disabled = pageNumber >= pdf.numPages;
  drawOverlay();
}
function drawOverlay() {
  if (!viewport) return;
  const ctx = overlay.getContext('2d');
  ctx.clearRect(0, 0, overlay.width, overlay.height);
  ctx.setTransform(overlay.width, 0, 0, overlay.height, 0, 0);
  for (const annotation of annotations.filter(item => item.page === pageNumber)) {
    if (annotation.type === 'text') {
      ctx.save(); ctx.setTransform(overlay.width / viewport.width, 0, 0, overlay.height / viewport.height, 0, 0);
      ctx.fillStyle = '#111'; ctx.font = '16px Arial'; ctx.fillText(annotation.text, annotation.x * viewport.width, annotation.y * viewport.height); ctx.restore();
    } else {
      ctx.strokeStyle = '#111'; ctx.lineWidth = 2.5 / viewport.width; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (const stroke of annotation.strokes) {
        if (stroke.length < 2) continue;
        ctx.beginPath(); stroke.forEach((point, index) => index ? ctx.lineTo(point[0], point[1]) : ctx.moveTo(point[0], point[1])); ctx.stroke();
      }
    }
  }
}
function editablePage() {
  if (signedPdf) { fail('This PDF contains a signature field or unsupported form and cannot be edited safely.'); return false; }
  if (viewport?.rotation) { fail('Adding marks to rotated pages is not supported.'); return false; }
  return true;
}
$('previous').onclick = async () => { if (pageNumber > 1) { pageNumber--; tool = null; await renderPage(); } };
$('next').onclick = async () => { if (pageNumber < pdf.numPages) { pageNumber++; tool = null; await renderPage(); } };
$('add-text').onclick = () => {
  clearError(); if (!editablePage()) return;
  if (!$('text').value.trim()) return fail('Enter the text you want to add.');
  tool = 'text'; $('pdf-hint').textContent = 'Tap the page where the text should appear.';
};
$('undo').onclick = () => {
  if (shared) { sharedUndo.undo(); return; }
  if (annotations.length) { annotations.pop(); markDirty(); drawOverlay(); }
};
overlay.addEventListener('pointerup', event => {
  if (!tool || !viewport || !editablePage()) return;
  const rect = overlay.getBoundingClientRect();
  const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
  const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
  const add = annotation => shared ? shared.getArray('annotations').push([annotation]) : annotations.push(annotation);
  if (tool === 'text') add({ type: 'text', page: pageNumber, x, y, text: $('text').value.trim(), fontRatio: 16 / viewport.width });
  if (tool === 'signature') {
    const w = .38, h = w * viewport.width / viewport.height / 3;
    const left = Math.min(x, 1 - w), top = Math.min(y, 1 - h);
    add({ type: 'signature', page: pageNumber,
      strokes: signature.map(stroke => stroke.map(point => [left + point[0] * w, top + point[1] * h])) });
  }
  tool = null; $('pdf-hint').textContent = 'Added. Use Undo to remove the last mark, or export a copy.'; markDirty(); drawOverlay();
});

let strokes = [], drawing = false;
function redrawSignature() {
  const ctx = signCanvas.getContext('2d'); ctx.clearRect(0, 0, signCanvas.width, signCanvas.height);
  ctx.strokeStyle = '#111'; ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const stroke of strokes) { ctx.beginPath(); stroke.forEach((p, i) => i ? ctx.lineTo(p[0] * 600, p[1] * 200) : ctx.moveTo(p[0] * 600, p[1] * 200)); ctx.stroke(); }
}
const signPoint = event => { const r = signCanvas.getBoundingClientRect(); return [Math.max(0, Math.min(1, (event.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (event.clientY - r.top) / r.height))]; };
signCanvas.addEventListener('pointerdown', event => { drawing = true; signCanvas.setPointerCapture(event.pointerId); strokes.push([signPoint(event)]); });
signCanvas.addEventListener('pointermove', event => { if (drawing) { strokes[strokes.length - 1].push(signPoint(event)); redrawSignature(); } });
signCanvas.addEventListener('pointerup', () => { drawing = false; });
signCanvas.addEventListener('pointercancel', () => { drawing = false; });
const openSign = target => { clearError(); if (target === 'pdf' && !editablePage()) return; signatureFor = target; strokes = []; redrawSignature(); $('sign-dialog').style.display = 'flex'; };
$('sign').onclick = () => openSign('pdf'); $('word-sign').onclick = () => openSign('docx');
$('clear-sign').onclick = () => { strokes = []; redrawSignature(); };
$('cancel-sign').onclick = () => { $('sign-dialog').style.display = 'none'; };
$('use-sign').onclick = () => {
  if (!strokes.some(stroke => stroke.length > 1)) return fail('Draw your signature first.');
  $('sign-dialog').style.display = 'none';
  if (signatureFor === 'pdf') { signature = strokes.map(stroke => stroke.slice()); tool = 'signature'; $('pdf-hint').textContent = 'Tap the page to place your signature.'; }
  else { wordSignature = signCanvas.toDataURL('image/png').split(',')[1]; if (shared) sharedSignatures.set(actorId, wordSignature); markDirty(); $('status').textContent = 'Signature will be added at the end of the exported document.'; }
};
$('clear-word-sign').onclick = () => { if (wordSignature) { wordSignature = null; if (shared) sharedSignatures.delete(actorId); markDirty(); $('status').textContent = 'Signature removed.'; } };
$('word').addEventListener('compositionstart', () => { composing = true; });
$('word').addEventListener('compositionend', () => { composing = false; if (shared) replaceText(shared.getText('text'), $('word').value); const updates = deferredUpdates; deferredUpdates = []; window.applyDocumentUpdates(updates); });
$('word').addEventListener('input', () => { if (shared && !composing) replaceText(shared.getText('text'), $('word').value); markDirty(); });

window.startDocumentCollaboration = actor => {
  if (shared || !mode) return;
  actorId = actor;
  shared = createSharedDocument(mode === 'docx' ? $('word').value : '');
  sharedSignatures = shared.getMap('signatures');
  sharedSignatures.observe(() => { wordSignature = sharedSignatures.get(actorId) || null; });
  sharedUndo = new Y.UndoManager(shared.getArray('annotations'), { captureTimeout: 0 });
  shared.on('update', (update, origin) => {
    if (origin !== 'remote') emit({ type: 'collaboration-update', data: base64FromBytes(update), updateId: (crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16))) });
  });
  shared.getArray('annotations').observe(() => { annotations = shared.getArray('annotations').toArray(); drawOverlay(); });
  shared.getText('text').observe(event => {
    if (event.transaction.local || composing) return;
    $('word').value = shared.getText('text').toString();
  });
  emit({ type: 'collaboration-ready' });
};
window.applyDocumentUpdates = updates => {
  if (!shared) return;
  if (composing) { deferredUpdates.push(...updates); return; }
  const text = shared.getText('text'), field = $('word');
  const start = Y.createRelativePositionFromTypeIndex(text, Math.min(field.selectionStart, text.length));
  const end = Y.createRelativePositionFromTypeIndex(text, Math.min(field.selectionEnd, text.length));
  try {
    for (const update of updates) Y.applyUpdate(shared, bytesFromBase64(update.data), 'remote');
    const a = Y.createAbsolutePositionFromRelativePosition(start, shared), b = Y.createAbsolutePositionFromRelativePosition(end, shared);
    if (mode === 'docx' && a && b) field.setSelectionRange(a.index, b.index);
  }
  catch { fail('A shared update could not be read. Download your copy and contact support.'); }
};

window.exportEditorDocument = async () => {
  clearError(); emit({ type: 'busy', value: true });
  try {
    if (mode === 'pdf') {
      if (signedPdf) throw new Error('This PDF contains a signature field or unsupported form and cannot be edited safely.');
      const result = await PDFDocument.load(pdfSource.slice(), { updateMetadata: false });
      const font = await result.embedFont(StandardFonts.Helvetica);
      for (const annotation of annotations) {
        const page = result.getPage(annotation.page - 1);
        const view = (await pdf.getPage(annotation.page)).getViewport({ scale: 1 });
        const at = point => view.convertToPdfPoint(point[0] * view.width, point[1] * view.height);
        if (annotation.type === 'text') {
          const [x, y] = at([annotation.x, annotation.y]);
          page.drawText(annotation.text, { x, y, size: annotation.fontRatio * view.width, font, color: rgb(0, 0, 0) });
        } else {
          for (const stroke of annotation.strokes) for (let i = 1; i < stroke.length; i++) {
            const [x1, y1] = at(stroke[i - 1]), [x2, y2] = at(stroke[i]);
            page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 2.5 / viewport.width * view.width, color: rgb(0, 0, 0) });
          }
        }
      }
      emit({ type: 'export', kind: 'pdf', base64: base64FromBytes(await result.save({ updateFieldAppearances: false })) });
    } else if (mode === 'docx') {
      const children = $('word').value.split(/\r?\n/).map(line => new Paragraph({ children: [new TextRun(line)] }));
      const signatures = shared ? Array.from(sharedSignatures.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([, image]) => image) : wordSignature ? [wordSignature] : [];
      for (const signatureImage of signatures) children.push(new Paragraph({ children: [new ImageRun({ data: bytesFromBase64(signatureImage), transformation: { width: 240, height: 80 }, type: 'png' })] }));
      emit({ type: 'export', kind: 'docx', base64: await Packer.toBase64String(new Document({ sections: [{ children }] })) });
    } else throw new Error('Open a document first.');
  } catch (error) { fail(`Could not export this document: ${error?.message || 'Please try again.'}`); }
  finally { emit({ type: 'busy', value: false }); }
};
window.addEventListener('resize', () => { if (mode === 'pdf') renderPage().catch(() => fail('Could not render this page.')); });
emit({ type: 'ready' });
