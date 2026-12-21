import { test, expect, openDashboard, openView, type View } from './fixtures';

// Walks every page and every run so that a preview build has an answer for
// each request a reviewer's clicks make. Runs only while recording:
//   ORCHER_RECORD=preview/recording.json pnpm exec playwright test
test.skip(!process.env.ORCHER_RECORD, 'only while recording a preview');
test.setTimeout(15 * 60_000);

const VIEWS: View[] = ['Namespaces', 'Executions', 'Schedules', 'Workers', 'Releases', 'Batch Operations'];

test('every view', async ({ page }) => {
  await openDashboard(page);
  for (const view of VIEWS) {
    await openView(page, view);
    await page.waitForLoadState('networkidle');
  }
  // A worker, its runs and their second page, and its types
  await openView(page, 'Workers');
  // By its queue: its health can still read "unknown" while the list was
  // loaded before its first heartbeats were counted
  await page.getByRole('row').filter({ has: page.getByRole('cell', { name: 'e2e', exact: true }) }).click();
  await page.waitForLoadState('networkidle');
  await page.getByRole('tab', { name: /Runs/ }).click();
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Next', exact: true }).last().click();
  await page.waitForLoadState('networkidle');
  // The second page of executions
  await openView(page, 'Executions');
  // Views stay open behind one another, so look only in this one
  await page.getByRole('region', { name: 'Executions' }).getByRole('button', { name: 'Next' }).click();
  await page.waitForLoadState('networkidle');
  await openView(page, 'Workflows');
  // The overview opened on its own when the dashboard loaded
  for (const item of ['All Workflows', 'Timelines']) {
    await page.getByText(item, { exact: true }).click();
    await page.waitForLoadState('networkidle');
  }
});

test('every run, and every tab of it', async ({ page }) => {
  await openDashboard(page);
  await openView(page, 'Workflows');
  await page.getByText('All Workflows', { exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Workflows' })).toBeVisible();
  // Every run the engine has, not only the first page the list shows
  const listed = await page.request.get('/api/v1/executions?limit=1000');
  const ids: string[] = (await listed.json()).executions.map((e: { workflowId: string }) => e.workflowId);
  expect(ids.length).toBeGreaterThan(0);
  const search = page.getByRole('textbox', { name: 'Search runs' });
  for (const id of ids) {
    await search.fill(id);
    await page.getByRole('cell', { name: id, exact: true }).click();
    for (const tab of ['Tasks', 'Timeline', 'Graph', 'Journal', 'Logs']) {
      await page.getByText(new RegExp(`^${tab}`)).last().click();
      await page.waitForLoadState('networkidle');
    }
  }
});
