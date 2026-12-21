import { test, expect, openDashboard, openView, type View } from './fixtures';

// It changes a run on the engine, which a preview build has not: this runs only
// against the seeded engine (e2e/seed/seed.py), and puts the run back as it was.

test('a running run can be moved to another release, and unbound again', async ({ page }) => {
  await openDashboard(page);
  await openView(page, 'Workflows' as View);
  await page.getByText('All Workflows', { exact: true }).click();
  await page.getByRole('cell', { name: 'stuck-0', exact: true }).click();

  // No worker has taken it, so no release holds it
  const details = page.getByText('Release', { exact: true }).locator('xpath=following-sibling::*[1]');
  await expect(details).toHaveText('any (not bound)');

  const move = async (pick: () => Promise<void>) => {
    await page.getByRole('button', { name: 'Actions' }).click();
    await page.getByText('Move to release…', { exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Move to another release' });
    await pick();
    await dialog.getByRole('button', { name: 'Move run' }).click();
    await expect(dialog).toBeHidden();
  };

  await move(async () => {
    await page.getByRole('radio', { name: 'Another release' }).click();
    await page.getByRole('textbox', { name: 'Release name' }).fill('build-e2e');
  });
  await expect(details).toHaveText('build-e2e');

  await move(async () => {
    await page.getByRole('radio', { name: 'Any release (unbind)' }).click();
  });
  await expect(details).toHaveText('any (not bound)');
});
