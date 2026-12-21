import { test, expect, openDashboard, openView, openSettingsItem } from './fixtures';

// What needs a live engine, which a preview build has not: these run only
// against the seeded engine (e2e/seed/seed.py).

async function openRun(page: import('@playwright/test').Page, workflowId: string): Promise<void> {
  await openDashboard(page);
  await openView(page, 'Executions');
  await page.getByRole('textbox', { name: 'Search runs' }).fill(workflowId);
  await page.getByRole('cell', { name: workflowId, exact: true }).click();
  await page.getByText(/^Logs/).last().click();
}

test("a running run's log is live, and shows what it wrote so far", async ({ page }) => {
  await openRun(page, 'waiting-0');
  await expect(page.getByText(/^Live: new lines appear/)).toBeVisible();
  await expect(page.getByRole('log', { name: 'Run log' })).toContainText("Workflow 'waiting' execution started");
});

test("a finished run's log is not live", async ({ page }) => {
  await openRun(page, 'order-0');
  await expect(page.getByRole('log', { name: 'Run log' })).toContainText("Workflow 'order' execution started");
  await expect(page.getByText(/^Live: new lines appear/)).toHaveCount(0);
});

test('the engine page shows its version and health', async ({ page }) => {
  await openDashboard(page);
  await openSettingsItem(page, 'Engine');
  await expect(page.getByRole('heading', { name: 'Engine', exact: true })).toBeVisible();
  const parts = page.getByRole('list', { name: 'Engine components' });
  await expect(parts.getByRole('listitem').filter({ hasText: 'database' })).toContainText('healthy');
});

test('an API key is shown once when created, and can be revoked', async ({ page }) => {
  await openDashboard(page);
  await openSettingsItem(page, 'API keys');
  await expect(page.getByRole('heading', { name: 'API keys', exact: true })).toBeVisible();
  const name = `e2e-${Date.now()}`;
  await page.getByRole('button', { name: 'New key' }).click();
  await page.getByPlaceholder('e.g. ci-deploy').fill(name);
  await page.getByRole('button', { name: 'Create key' }).click();
  await expect(page.getByLabel('The new key')).toHaveText(/^orch_/);
  await page.getByRole('button', { name: 'Done' }).click();

  const row = page.getByRole('region', { name: 'API keys' }).getByRole('row').filter({ hasText: name });
  await expect(row).toContainText('active');
  await expect(row).toContainText('workflows:read');
  await row.getByRole('button', { name: 'Revoke' }).click();
  await page.getByRole('button', { name: 'Revoke', exact: true }).last().click();
  await expect(row).toContainText('revoked');
});
