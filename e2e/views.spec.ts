import { test, expect, openDashboard, openView, openSettingsItem } from './fixtures';

// Each view opens on the seeded engine (e2e/seed/seed.py) and shows what it holds.

test.beforeEach(async ({ page }) => {
  await openDashboard(page);
});

test('namespaces lists the default namespace', async ({ page }) => {
  await openView(page, 'Namespaces');
  await expect(page.getByRole('cell', { name: 'default', exact: true })).toBeVisible();
});

test('workflows lists every run, and its search asks the engine', async ({ page }) => {
  await openView(page, 'Workflows');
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

test('a worker shows what it runs, how each type is doing, and its runs', async ({ page }) => {
  await openView(page, 'Workers');
  // By its queue: its health can still read "unknown" while the list was
  // loaded before its first heartbeats were counted
  await page.getByRole('row').filter({ has: page.getByRole('cell', { name: 'e2e', exact: true }) }).click();
  await expect(page.getByText('python', { exact: false }).first()).toBeVisible();
  // An SDK worker reports no host or resources, so none are shown
  await expect(page.getByText('Resources', { exact: true })).toHaveCount(0);

  // Its types first: one worker polls e2e, and each workflow type has its counts
  await expect(page.getByRole('tab', { name: /Workflow and task types/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText(/This is the only worker polling/)).toBeVisible();
  const types = page.getByRole('region', { name: 'Workflow types' });
  // Busiest first: order ran 25 times
  await expect(types.getByRole('row').nth(1)).toContainText('order');
  await expect(types.getByRole('row').filter({ hasText: 'waiting' })).toContainText('4');
  await expect(page.getByRole('list', { name: 'Task types' }).getByText('charge', { exact: true })).toBeVisible();
  // The SDK's own tasks are not the user's
  await expect(page.getByText('__orcher_create_session')).toHaveCount(0);

  // A type's failed count opens its failed runs
  await page.getByRole('button', { name: 'Show the failed runs of refund' }).click();
  await expect(page.getByRole('tab', { name: /Runs/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('5 runs')).toBeVisible();
  const runs = page.getByRole('region', { name: 'Runs on the queue' });
  await expect(runs.getByRole('cell', { name: 'refund-0', exact: true })).toBeVisible();

  // Every seeded run but stuck-0, which waits on a queue no worker polls
  await page.getByRole('button', { name: 'refund ✕' }).click();
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(page.getByText('37 runs')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'stuck-0' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Running', exact: true }).click();
  await expect(page.getByText('4 runs')).toBeVisible();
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

test('the left bar starts with Home, and Executions is now part of Workflows', async ({ page }) => {
  const bar = page.getByRole('navigation', { name: 'Activity bar' });
  await expect(bar.getByRole('button').first()).toHaveAccessibleName('Home');
  await expect(bar.getByRole('button', { name: 'Executions', exact: true })).toHaveCount(0);
  await openView(page, 'Home');
  await expect(page.getByRole('heading', { name: 'Workflow overview' })).toBeVisible();
});

test('the timeline choice is kept, and an old Executions link opens Workflows', async ({ page }) => {
  await openView(page, 'Workflows');
  await page.getByRole('radio', { name: 'Timeline' }).click();
  await expect(page.getByRole('radio', { name: 'Timeline' })).toBeChecked();
  await page.goto('/orcher/executions');
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Workflows' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Timeline' })).toBeChecked();
});

test('the setup guide is in the gear menu', async ({ page }) => {
  await openSettingsItem(page, 'Setup guide');
  await expect(page.getByRole('heading', { name: 'Welcome to Orcher' })).toBeVisible();
});

test('Home shows the setup guide while the engine holds no run', async ({ browser }) => {
  // A fresh visit, to an engine that answers as an empty one
  const page = await browser.newPage();
  await page.route('**/api/v1/executions/counts**', (route) => route.fulfill({ json: { total: 0, byStatus: {} } }));
  await openDashboard(page);
  await expect(page.getByRole('heading', { name: 'Welcome to Orcher' })).toBeVisible();
  await page.close();
});
