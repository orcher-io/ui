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
  // The second page of executions
  await openView(page, 'Executions');
  await page.getByText(/page 1 of/).locator('..').getByRole('button').last().click();
  await page.waitForLoadState('networkidle');
  await openView(page, 'Workflows');
  for (const item of ['Overview', 'All Workflows', 'Timelines']) {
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
  const search = page.getByPlaceholder('Search workflows...');
  for (const id of ids) {
    await search.fill(id);
    await page.getByRole('cell', { name: id, exact: true }).click();
    for (const tab of ['Tasks', 'Timeline', 'Graph', 'Journal', 'Logs']) {
      await page.getByText(new RegExp(`^${tab}`)).last().click();
      await page.waitForLoadState('networkidle');
    }
  }
});
