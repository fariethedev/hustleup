import { test, expect } from '@playwright/test';
import { Buffer } from 'node:buffer';

async function setup(page, role = 'ADMIN') {
  await page.addInitScript(() => {
    localStorage.setItem('hustleup_user', JSON.stringify({ id: 'me', username: 'owner', role: 'ADMIN' }));
    localStorage.setItem('hustlespace_privacy_v1', JSON.stringify({ version: 1, support: false, diagnostics: false }));
  });
  const state = { members: [{ id: 'me', name: 'Owner', role }, { id: 'worker', name: 'Alex', role: 'EMPLOYEE' }], tasks: [], messages: [], files: [], invitations: [] };
  await page.route('**/api/v1/**', route => route.fulfill({ json: [] }));
  await page.route('**/api/v1/staff/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname.split('/staff/')[1];
    if (path === 'me') return route.fulfill({ json: { id: 'me', role, filesEnabled: true } });
    if (request.method() === 'GET') return route.fulfill({ json: state[path] || [] });
    if (path === 'tasks') state.tasks.push({ ...request.postDataJSON(), id: 'task-1', status: 'TODO', version: 0 });
    if (path.startsWith('tasks/')) Object.assign(state.tasks.find(item => path.endsWith(item.id)), request.postDataJSON());
    if (path === 'messages') state.messages.push({ ...request.postDataJSON(), id: 1, authorId: 'me', author: 'Owner', createdAt: '2026-12-18T10:00:00Z' });
    if (path === 'files') {
      expect(request.postDataBuffer().toString()).toContain('brief.txt');
      state.files.push({ id: 'file-1', filename: 'brief.txt', sizeBytes: 12, uploadedBy: 'me', author: 'Owner' });
    }
    if (path === 'invitations') { state.invitations.push({ id: 'invite-1', ...request.postDataJSON(), expiresAt: '2026-12-25T10:00:00Z' }); return route.fulfill({ json: { url: 'https://www.hustlespace.space/team/invite#token=' + 'a'.repeat(43) } }); }
    if (path === 'members') state.members.push({ id: 'new-worker', name: request.postDataJSON().username, role: request.postDataJSON().role });
    return route.fulfill({ status: 204 });
  });
  return state;
}

test('admin assigns work, tracks progress, chats and shares searchable files', async ({ page }, testInfo) => {
  await setup(page);
  await page.goto('/team');
  await page.getByRole('button', { name: 'New task' }).click();
  await page.getByLabel('Task title').fill('Review new listings');
  await page.getByLabel('Details', { exact: true }).fill('Check the document category.');
  await page.getByRole('combobox', { name: 'Assign to', exact: true }).selectOption('worker');
  await page.getByRole('button', { name: 'Create task' }).click();
  await expect(page.getByRole('heading', { name: 'Review new listings' })).toBeVisible();
  await page.getByLabel('Status for Review new listings').selectOption('IN_PROGRESS');
  await expect(page.locator('.staff-in_progress .staff-task')).toContainText('Review new listings');
  await page.screenshot({ path: testInfo.outputPath('team.png'), fullPage: true });
  await page.reload();
  await expect(page.locator('.staff-in_progress .staff-task')).toContainText('Review new listings');
  await page.getByRole('button', { name: 'Team chat', exact: true }).click();
  await page.getByLabel('Message the team').fill('The new document category is ready.');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByRole('log')).toContainText('The new document category is ready.');
  await page.getByRole('button', { name: 'Shared files', exact: true }).click();
  await page.getByLabel('Upload a file', { exact: true }).setInputFiles({ name: 'brief.txt', mimeType: 'text/plain', buffer: Buffer.from('Project brief') });
  await expect(page.getByRole('heading', { name: 'brief.txt' })).toBeVisible();
  await page.getByLabel('Search shared files').fill('missing');
  await expect(page.getByText('No files match your search.')).toBeVisible();
  await page.getByRole('button', { name: 'People', exact: true }).click();
  await page.getByLabel('Employee email', { exact: true }).fill('jamie@example.com');
  await page.getByRole('button', { name: 'Send invitation', exact: true }).click();
  await expect(page.getByLabel('Invitation link', { exact: true })).toHaveValue(/team\/invite#token=/);
  await expect(page.getByText('jamie@example.com', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('employees only see controls for their assigned tasks', async ({ page }) => {
  const state = await setup(page, 'EMPLOYEE');
  state.tasks.push({ id: 'one', title: 'My task', assigneeId: 'me', status: 'TODO', priority: 'NORMAL', version: 0 }, { id: 'two', title: 'Other task', assigneeId: 'worker', status: 'TODO', priority: 'NORMAL', version: 0 });
  await page.goto('/team');
  await expect(page.getByRole('heading', { name: 'My task' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New task' })).toHaveCount(0);
  await expect(page.getByLabel('Status for My task')).toBeVisible();
  await expect(page.getByLabel('Status for Other task')).toHaveCount(0);
  await page.getByLabel('My tasks only').check();
  await expect(page.getByRole('heading', { name: 'Other task' })).toHaveCount(0);
  await page.getByRole('button', { name: 'People', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Save staff access' })).toHaveCount(0);
});

test('nonstaff accounts see an access explanation without workspace data', async ({ page }) => {
  await setup(page);
  await page.route('**/api/v1/staff/me', route => route.fulfill({ status: 403, json: { error: 'Ask your administrator for access.' } }));
  await page.goto('/team');
  await expect(page.getByRole('heading', { name: 'Staff access required' })).toBeVisible();
  await expect(page.getByText('Ask your administrator for access.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'New task' })).toHaveCount(0);
});

test('staff deep link takes signed-out employees to login', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('hustlespace_privacy_v1', JSON.stringify({ version: 1, support: false, diagnostics: false })));
  await page.route('**/api/v1/**', route => route.fulfill({ json: [] }));
  await page.goto('/team');
  await expect(page).toHaveURL(/\/login$/);
});


test('invite survives login and acceptance opens workspace', async ({ page }) => {
  await setup(page);
  await page.goto('/team/invite#token=' + 'a'.repeat(43));
  await page.getByRole('button', { name: 'Accept invitation', exact: true }).click();
  await expect(page).toHaveURL(/\/team$/);
  await expect(page.getByRole('button', { name: 'New task', exact: true })).toBeVisible();
});

test('ordinary accounts do not see staff workspace navigation', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('hustleup_user', JSON.stringify({ id: 'buyer', role: 'BUYER' })));
  await page.route('**/api/v1/**', route => route.fulfill({ json: [] }));
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Staff workspace', exact: true })).toHaveCount(0);
});
