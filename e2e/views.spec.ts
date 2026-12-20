import { test, expect, openDashboard, openView } from './fixtures';

// Each view opens on the seeded engine (e2e/seed/seed.py) and shows what it holds.

test.beforeEach(async ({ page }) => {
  await openDashboard(page);
});

test('namespaces lists the default namespace', async ({ page }) => {
  await openView(page, 'Namespaces');
  await expect(page.getByRole('cell', { name: 'default', exact: true })).toBeVisible();
});

test('executions lists every run, and its search asks the engine', async ({ page }) => {
  await openView(page, 'Executions');
  await expect(page.getByText(/of 38 runs/)).toBeVisible();
  await page.getByRole('textbox', { name: 'Search runs' }).fill('stuck');
  await expect(page.getByRole('cell', { name: 'stuck-0', exact: true })).toBeVisible();
  await expect(page.getByText('1–1 of 1 runs')).toBeVisible();
});

test('workers shows the seed worker as healthy, with its queue and types', async ({ page }) => {
  await openView(page, 'Workers');
  const row = page.getByRole('row').filter({ hasText: 'healthy' });
  await expect(row).toBeVisible();
  await expect(row.getByRole('cell', { name: 'e2e', exact: true })).toBeVisible();
  await expect(row).toContainText('4 workflows · 3 tasks');
});

test('a worker lists the runs on its task queue, and what it runs', async ({ page }) => {
  await openView(page, 'Workers');
  // By its queue: its health can still read "unknown" while the list was
  // loaded before its first heartbeats were counted
  await page.getByRole('row').filter({ has: page.getByRole('cell', { name: 'e2e', exact: true }) }).click();
  await expect(page.getByText('python', { exact: false }).first()).toBeVisible();
  // Every seeded run but stuck-0, which waits on a queue no worker polls
  await expect(page.getByText('37 runs')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'stuck-0' })).toHaveCount(0);
  // An SDK worker reports no host or resources, so none are shown
  await expect(page.getByText('Resources', { exact: true })).toHaveCount(0);
  await page.getByText('Workflow and task types').click();
  await expect(page.getByText('charge', { exact: true })).toBeVisible();
  // The SDK's own tasks are not the user's
  await expect(page.getByText('__orcher_create_session')).toHaveCount(0);
});

test('schedules says there are none yet', async ({ page }) => {
  await openView(page, 'Schedules');
  await expect(page.getByText('No schedules found')).toBeVisible();
});

test('releases asks for a task queue', async ({ page }) => {
  await openView(page, 'Releases');
  await expect(page.getByText(/Name a task queue/)).toBeVisible();
});

test('batch operations says there are none yet', async ({ page }) => {
  await openView(page, 'Batch Operations');
  await expect(page.getByText('No batch operations')).toBeVisible();
});
