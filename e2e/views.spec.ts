import { test, expect, openDashboard, openView } from './fixtures';

// Each view opens on the seeded engine (e2e/seed/seed.py) and shows what it holds.

test.beforeEach(async ({ page }) => {
  await openDashboard(page);
});

test('namespaces lists the default namespace', async ({ page }) => {
  await openView(page, 'Namespaces');
  await expect(page.getByRole('cell', { name: 'default', exact: true })).toBeVisible();
});

test('executions lists every run, five of them running', async ({ page }) => {
  await openView(page, 'Executions');
  await expect(page.getByText('5 running')).toBeVisible();
  await expect(page.getByText(/38 executions/)).toBeVisible();
});

test('workers shows the seed worker as healthy', async ({ page }) => {
  await openView(page, 'Workers');
  await expect(page.getByText('healthy', { exact: true })).toBeVisible();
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
