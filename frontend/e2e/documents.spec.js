import { test, expect } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import mammoth from 'mammoth';
import fs from 'node:fs/promises';
import { Buffer } from 'node:buffer';
import { Document, Packer, Paragraph } from 'docx';

test('paid buyer and seller edit the same document live and changes survive reopening', async ({ context, page }) => {
  const file = await Packer.toBase64String(new Document({ sections: [{ children: [new Paragraph('Original contract')] }] }));
  const updates = [];
  await context.route('**/api/v1/**', route => route.fulfill({ json: [] }));
  await context.route('**/api/v1/bookings/order-one/document**', async route => {
    const url = new URL(route.request().url());
    if (!url.pathname.endsWith('/updates')) return route.fulfill({ json: { name: 'contract.docx', base64: file, actorId: 'participant', url: 'https://example.test/original.docx' } });
    if (route.request().method() === 'POST') {
      for (const update of route.request().postDataJSON().updates) {
        if (!updates.some(item => item.updateId === update.updateId)) updates.push({ ...update, sequence: updates.length + 1 });
      }
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ json: updates.filter(item => item.sequence > Number(url.searchParams.get('after') || 0)) });
  });
  await context.route('**/api/v1/bookings/order-two/document**', route => route.fulfill({ json: route.request().url().includes('/updates') ? [] : { name: 'another-purchase.docx', base64: file, actorId: 'participant', url: 'https://example.test/another.docx' } }));
  // The per-page default mock must not shadow the shared collaboration transport.
  await page.unroute('**/api/v1/**');
  const seller = await context.newPage();
  await Promise.all([page.goto('/documents?bookingId=order-one'), seller.goto('/documents?bookingId=order-one')]);
  const buyerText = page.frameLocator('iframe').locator('#word');
  const sellerText = seller.frameLocator('iframe').locator('#word');
  await expect(buyerText).toHaveValue(/Original contract/);
  await expect(sellerText).toHaveValue(/Original contract/);
  await expect(page.getByText('Live · All changes saved', { exact: true })).toBeVisible();
  await expect(seller.getByText('Live · All changes saved', { exact: true })).toBeVisible();
  await Promise.all([buyerText.fill('Buyer: Original contract\n\n'), sellerText.fill('Original contract\n\nSeller details')]);
  await expect(buyerText).toHaveValue('Buyer: Original contract\n\nSeller details', { timeout: 15000 });
  await expect(sellerText).toHaveValue('Buyer: Original contract\n\nSeller details');
  await expect(page.getByText('Live · All changes saved', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.frameLocator('iframe').locator('#word')).toHaveValue('Buyer: Original contract\n\nSeller details', { timeout: 15000 });
  await page.evaluate(() => {
    window.history.pushState({}, '', '/documents?bookingId=order-two');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.frameLocator('iframe').locator('#word')).toHaveValue('Original contract\n\n');
  await expect(sellerText).toHaveValue('Buyer: Original contract\n\nSeller details');
  await seller.close();
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('hustlespace_privacy_v1', JSON.stringify({ version: 1, support: false, diagnostics: false })));
  await page.route('**/api/v1/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
});

test('publishes the selected private document as a listing rather than public media', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('hustleup_user', JSON.stringify({ id: 'seller', username: 'seller' })));
  let submission;
  await page.route('**/api/v1/listings', async route => {
    if (route.request().method() !== 'POST') return route.fulfill({ json: [] });
    submission = route.request().postDataBuffer().toString();
    await route.fulfill({ json: { id: 'document-listing' } });
  });
  const pdf = await PDFDocument.create(); pdf.addPage();
  await page.goto('/create');
  await page.getByRole('button', { name: 'Choose Documents & files', exact: true }).click();
  await expect(page.getByRole('radio', { name: 'Documents & files' })).toBeChecked();
  await page.locator('#listing-title').fill('Business document');
  await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled();
  await page.locator('#listing-document').setInputFiles({ name: 'private.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) });
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByPlaceholder('0.00', { exact: true }).fill('25');
  await expect(page.getByText('Price Negotiable', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Publish listing' }).click();
  await expect.poll(() => submission).toContain('name="documentFile"; filename="private.pdf"');
  expect(submission).toContain('DOCUMENT');
  expect(submission).not.toContain('name="images"; filename="private.pdf"');
});

test('creates and downloads an edited Word document in the browser', async ({ page }) => {
  await page.goto('/documents');
  await page.getByRole('button', { name: 'New document' }).click();
  const editor = page.frameLocator('iframe[title="Document editor"]');
  await editor.getByRole('textbox', { name: 'Document text' }).fill('Browser document test');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download copy' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.docx$/);
  const text = await mammoth.extractRawText({ buffer: await fs.readFile(await download.path()) });
  expect(text.value).toContain('Browser document test');
});

test('opens a PDF, adds text and downloads a new copy', async ({ page }) => {
  const pdf = await PDFDocument.create();
  pdf.addPage([612, 792]).drawText('Original', { x: 30, y: 700 });
  await page.goto('/documents');
  await expect(page.getByRole('button', { name: 'Open file' })).toBeEnabled();
  await page.locator('input[type=file]').setInputFiles({ name: 'original.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) });
  const editor = page.frameLocator('iframe[title="Document editor"]');
  await expect(editor.locator('#page-count')).toHaveText('1 / 1');
  await editor.locator('#text').fill('Added in browser');
  await editor.locator('#add-text').click();
  await editor.locator('#overlay').click({ position: { x: 40, y: 60 } });
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download copy' }).click();
  const download = await downloadPromise;
  const result = await PDFDocument.load(await fs.readFile(await download.path()));
  expect(download.suggestedFilename()).toBe('original-edited.pdf');
  expect(result.getPageCount()).toBe(1);
});
