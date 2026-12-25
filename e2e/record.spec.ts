import { test, expect, openDashboard, openView, type View } from './fixtures';

// Walks every page and every run so that a preview build has an answer for
// each request a reviewer's clicks make. Runs only while recording:
//   ORCHER_RECORD=preview/recording.json pnpm exec playwright test
test.skip(!process.env.ORCHER_RECORD, 'only while recording a preview');
test.setTimeout(Number(process.env.RECORD_TIMEOUT ?? 15 * 60_000));

const VIEWS: View[] = ['Home', 'Namespaces', 'Workflows', 'Schedules', 'Workers', 'Releases', 'Batch Operations'];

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
  // The second page of runs, then the same runs on a timeline
  await openView(page, 'Workflows');
  // Views stay open behind one another, so look only in this one
  await page.getByRole('region', { name: 'Workflows' }).getByRole('button', { name: 'Next' }).click();
  await page.waitForLoadState('networkidle');
  await page.getByRole('radio', { name: 'Timeline' }).click();
  await page.waitForLoadState('networkidle');
  await page.getByRole('radio', { name: 'List' }).click();
});

test('every run, and every tab of it', async ({ page }) => {
  await openDashboard(page);
  await openView(page, 'Workflows');
  await expect(page.getByRole('heading', { name: 'Workflows' })).toBeVisible();
  // Before any run is open: a running run's panel follows its log, a request
  // that stays open, and the waits below only pass once the page was idle
  await page.waitForLoadState('networkidle');
  // Every run the engine has, not only the first page the list shows
  const listed = await page.request.get('/api/v1/executions?limit=1000');
  const ids: string[] = (await listed.json()).executions.map((e: { workflowId: string }) => e.workflowId);
  expect(ids.length).toBeGreaterThan(0);
  const search = page.getByRole('textbox', { name: 'Search runs' });
  for (const id of ids) {
    await search.fill(id);
    await page.getByRole('cell', { name: id, exact: true }).click();
    for (const tab of ['Tasks', 'Timeline', 'Graph', 'Journal', 'Logs']) {
      // The run's tabs, not the List and Timeline switch of the Workflows page
      await page.getByText(new RegExp(`^${tab}`)).and(page.locator(':not([role="radio"] *)')).last().click();
      await page.waitForLoadState('networkidle');
    }
  }
});
