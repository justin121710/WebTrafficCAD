import { test as base, expect, type Page, type Locator } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import type { CadElement } from '../../src/types';

class Cad {
  constructor(readonly page: Page) {}
  get dialog() { return this.page.locator('dialog[open]'); }
  get status() { return this.page.locator('#save-status'); }
  button(name: string) { return this.page.getByRole('button', { name, exact: true }); }
  field(name: string) { return this.dialog.getByLabel(name, { exact: true }); }
  async designer() {
    await this.page.locator('#menu-file-btn').click();
    await this.page.locator('#menu-template-btn').click();
    await expect(this.dialog).toBeVisible();
  }
  async create() {
    await this.designer();
    await this.button('建立路口').click();
  }
  async transform() {
    await this.page.locator('#menu-edit-btn').click();
    await this.page.locator('#menu-transform-btn').click();
  }
  async download(action: Locator) {
    const pending = this.page.waitForEvent('download');
    await action.click();
    return readFile(await (await pending).path(), 'utf8');
  }
  async project() {
    await this.page.locator('#menu-file-btn').click();
    return JSON.parse(await this.download(this.page.locator('#save-project-btn')));
  }
  async elements(): Promise<CadElement[]> {
    return (await this.project()).cad.elements;
  }
  async load(data: unknown) {
    await this.page.locator('input[accept=".json"]').setInputFiles({
      name: 'project.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)),
    });
    await expect(this.page.locator('#app-toast')).toHaveText(/已開啟專案/);
  }
}

export const test = base.extend<{ cad: Cad }>({
  cad: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('./');
    await use(new Cad(page));
    expect(errors).toEqual([]);
  },
});
export { expect };
