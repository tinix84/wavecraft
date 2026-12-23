import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';

let browser;
before(async () => {
  browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || (process.platform === 'win32' ? 'msedge' : undefined),
  });
});
after(async () => browser?.close());
const editor = new URL('../../prototypes/wavecraft-web-prototype.html', import.meta.url);

async function withinViewport(page, selector) {
  const element = page.locator(selector);
  await element.scrollIntoViewIfNeeded();
  const box = await element.boundingBox();
  const viewport = page.viewportSize();
  assert.ok(box && box.width > 0 && box.height > 0, selector + ' has visible bounds');
  assert.ok(box.x >= -1 && box.x + box.width <= viewport.width + 1,
    selector + ' fits horizontally ' + JSON.stringify(box));
  assert.ok(box.y >= -1 && box.y + box.height <= viewport.height + 1,
    selector + ' fits vertically ' + JSON.stringify(box));
  assert.ok(await element.evaluate(el => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return hit === el || el.contains(hit);
  }), selector + ' is reachable and unobscured');
}

for (const [width, height] of [[350, 1052], [375, 480], [713, 1052], [793, 1052], [1440, 900]]) {
  test('menus and dialogs remain reachable at ' + width + '×' + height, async t => {
    const page = await browser.newPage({ viewport: { width, height } });
    t.after(() => page.close());
    await page.goto(editor.href);
    for (const id of ['#studio-load', '#studio-export', '#canvas-save']) await withinViewport(page, id);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      'The page fits the viewport without horizontal scrolling');
    await page.locator('#canvas-workspace > summary').click();
    for (const id of ['#studio-project', '#edit-tab', '#trace-tab']) await withinViewport(page, id);
    await page.locator('#canvas-workspace > summary').click();
    await page.locator('#semantic-new-form > summary').click();
    for (const id of ['#semantic-new-name', '#semantic-new']) await withinViewport(page, id);
    await page.locator('#semantic-new-form > summary').click();
    await page.locator('.studio-samples > summary').click();
    for (const id of ['#library-profile', '#library-open', '#semantic-load-sample']) await withinViewport(page, id);
    await page.locator('.studio-samples > summary').click();
    await page.locator('.insert-menu > summary').click();
    await withinViewport(page, '#insert-relative-open');
    await page.click('#insert-relative-open');
    for (const id of ['#insert-method', '#insert-confirm', '#insert-cancel']) await withinViewport(page, id);
    await page.click('#insert-cancel');
    await page.click('#studio-export');
    for (const id of ['#studio-export-kind', '#studio-figure-download']) await withinViewport(page, id);
  });
}
