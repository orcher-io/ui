import { test, expect, openDashboard, openView } from './fixtures';
import type { Page } from '@playwright/test';

/**
 * Editing a namespace's retention in its table cell. The engine's answers are
 * served here, as an engine that knows `retentionDays` gives them: the e2e
 * engine image is older than the field.
 */

type Ns = { name: string; status: string; description: string; ownerEmail: string; retentionPeriodDays: number; retentionDays?: number; createdAt: string; updatedAt: string };

async function serveNamespaces(page: Page) {
  const at = new Date().toISOString();
  const list: Ns[] = [
    { name: 'default', status: 'active', description: 'Default namespace', ownerEmail: '', retentionPeriodDays: 7, createdAt: at, updatedAt: at },
    { name: 'production', status: 'active', description: 'Live traffic', ownerEmail: '', retentionPeriodDays: 30, retentionDays: 30, createdAt: at, updatedAt: at },
  ];
  const sent: unknown[] = [];
  await page.route('**/api/v1/namespaces**', async (route) => {
    const req = route.request();
    if (req.method() === 'GET') {
      return route.fulfill({ json: { namespaces: list, total: list.length } });
    }
    if (req.method() === 'PUT') {
      const name = decodeURIComponent(new URL(req.url()).pathname.split('/').pop()!);
      const body = req.postDataJSON() as { retentionDays?: number };
      sent.push(body);
      const ns = list.find((n) => n.name === name)!;
      if (body.retentionDays === 0) delete ns.retentionDays;
      else if (body.retentionDays) ns.retentionDays = ns.retentionPeriodDays = body.retentionDays;
      return route.fulfill({ json: ns });
    }
    return route.fallback();
  });
  return sent;
}

test.beforeEach(async ({ page }) => {
  await openDashboard(page);
});

test('a longer retention period saves at once', async ({ page }) => {
  const sent = await serveNamespaces(page);
  await openView(page, 'Namespaces');
  await page.getByRole('button', { name: 'Edit retention of production' }).click();
  await page.getByRole('spinbutton', { name: 'Days' }).fill('90');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Edit retention of production' })).toHaveText('90d');
  expect(sent).toEqual([{ retentionDays: 90 }]);
});

test('a shorter period asks first, and Keep sends nothing', async ({ page }) => {
  const sent = await serveNamespaces(page);
  await openView(page, 'Namespaces');
  await page.getByRole('button', { name: 'Edit retention of production' }).click();
  await page.getByRole('spinbutton', { name: 'Days' }).fill('7');
  await expect(page.getByText('This may delete runs')).toBeVisible();
  await page.getByRole('button', { name: 'Save', exact: true }).click();

  const dialog = page.getByRole('dialog', { name: 'Delete older runs in production?' });
  await expect(dialog).toContainText('ended more than 7 days ago');
  await dialog.getByRole('button', { name: 'Keep 30 days' }).click();
  await expect(dialog).toBeHidden();
  expect(sent).toEqual([]);
});

test('going back to the engine default asks first, then sends 0', async ({ page }) => {
  const sent = await serveNamespaces(page);
  await openView(page, 'Namespaces');
  await page.getByRole('button', { name: 'Edit retention of production' }).click();
  await page.getByRole('radio', { name: 'Engine default' }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('dialog', { name: 'Delete older runs in production?' }).getByRole('button', { name: 'Save and delete older runs' }).click();
  await expect(page.getByRole('button', { name: 'Edit retention of production' })).toHaveText('Engine default');
  expect(sent).toEqual([{ retentionDays: 0 }]);
});

test('a period over 36,500 days is refused before it is sent', async ({ page }) => {
  const sent = await serveNamespaces(page);
  await openView(page, 'Namespaces');
  await page.getByRole('button', { name: 'Edit retention of default' }).click();
  await page.getByRole('radio', { name: 'Its own period' }).click();
  await page.getByRole('spinbutton', { name: 'Days' }).fill('40000');
  await expect(page.getByText('Enter at most 36,500 days.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  expect(sent).toEqual([]);
});
