import { test, expect, openDashboard, openView } from './fixtures';

// What needs a live engine, which a preview build has not: an address the
// preview can't serve, and engine answers replaced per test. These run only
// against the seeded engine (e2e/seed/seed.py).

test.beforeEach(async ({ page }) => {
  await openDashboard(page);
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

test('Home shows the setup guide while the engine holds no run', async ({ browser }) => {
  // A fresh visit, to an engine that answers as an empty one
  const page = await browser.newPage();
  await page.route('**/api/v1/executions/counts**', (route) => route.fulfill({ json: { total: 0, byStatus: {} } }));
  await openDashboard(page);
  await expect(page.getByRole('heading', { name: 'Welcome to Orcher' })).toBeVisible();
  await page.close();
});
