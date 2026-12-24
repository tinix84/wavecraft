import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { unpackProject } from '../src/project/index.ts';

const editor = new URL('../../prototypes/wavecraft-web-prototype.html', import.meta.url);
const diskWaveform = `schema: wavecraft/1
name: Disk waveform
signal: {dimension: current, initial: 0 A}
segments:
  - id: pulse
    kind: points
    points:
      - {id: start, time: 0 us, value: 0 A}
      - {id: peak, time: 25 us, value: 40 A}
      - {id: end, time: 100 us, value: 0 A}
`;
let browser;
before(async () => {
  const channel = process.env.PLAYWRIGHT_CHANNEL || (process.platform === 'win32' ? 'msedge' : undefined);
  browser = await chromium.launch({ channel });
});
after(async () => browser?.close());

async function openEditor(t) {
  const page = await browser.newPage({ viewport: { width: 713, height: 1052 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
  await page.goto(editor.href);
  return page;
}

async function loadDisk(page, name, buffer) {
  const chooser = page.waitForEvent('filechooser');
  await page.click('#studio-load');
  await (await chooser).setFiles({ name, mimeType: 'application/yaml', buffer });
}

async function plots(page) {
  return Promise.all(['#plot .curve', '#overview-trace', '#spectrum-plot polyline'].map(selector =>
    page.locator(selector).first().evaluate(el => el.getAttribute('d') || el.getAttribute('points'))));
}

async function downloadBytes(page, button, activate = selector => page.click(selector)) {
  const pending = page.waitForEvent('download');
  await activate(button);
  const download = await pending;
  assert.equal(await download.failure(), null);
  const chunks = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk);
  return { name: download.suggestedFilename(), bytes: Buffer.concat(chunks) };
}

for (const name of ['waveform.yaml', 'waveform.yml']) {
  test('loading ' + name + ' through the file chooser updates every plot', async t => {
    const page = await openEditor(t);
    await page.click('#studio-spectrum > summary');
    await page.click('#spectrum-analyze');
    const before = await plots(page);
    const source = name.endsWith('.yml') ? '\uFEFF' + diskWaveform.replaceAll('\n', '\r\n') : diskWaveform;
    await loadDisk(page, name, Buffer.from(source));
    await page.getByRole('heading', { name: 'Disk waveform', exact: true }).waitFor();
    // HTML textareas normalize CRLF. The portable project must retain the original bytes.
    assert.equal(await page.inputValue('#source'), source.replaceAll('\r\n', '\n'));
    const after = await plots(page);
    after.forEach((value, i) => { assert.ok(value); assert.notEqual(value, before[i]); });
    assert.match(await page.textContent('#spectrum-basis-info'), /Bin spacing 10000 Hz/);
    const saved = await downloadBytes(page, '#canvas-save');
    assert.equal(unpackProject(saved.bytes).source, source);
  });
}

test('burst spectrum reaches the pulse frequencies and its cursor follows them', async t => {
  const page = await openEditor(t);
  await page.click('.studio-samples summary');
  await page.click('#scenario-burst');
  await page.click('#studio-spectrum > summary');
  await page.click('#spectrum-analyze');
  const tick = page.locator('#spectrum-plot > text', { hasText: /^1 M$/ });
  await tick.scrollIntoViewIfNeeded();
  const target = await tick.boundingBox(), plot = await page.locator('#spectrum-plot').boundingBox();
  const handle = await page.locator('[data-fft-cursor=B] rect').first().boundingBox();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2, plot.y + plot.height / 2, { steps: 5 });
  await page.mouse.up();
  const order = Number((await page.locator('#fft-delta span').nth(1).textContent()).slice(1));
  assert.ok(Math.abs(order - 1e6) < 5e4, 'Cursor B is on harmonic ' + order);
});

test('full waveform shows the whole burst and its window explores and edits any pattern', async t => {
  const page = await openEditor(t);
  await page.click('.studio-samples summary');
  await page.click('#scenario-burst');
  const overview = page.locator('#studio-overview');
  const pulses = await page.locator('#overview-trace').evaluate(el => {
    const levels = [...el.getAttribute('d').matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map(m => Number(m[2]));
    return levels.filter((y, i) => i && y < levels[i - 1]).length;
  });
  assert.equal(pulses, 10);
  await overview.scrollIntoViewIfNeeded();
  const box = await overview.boundingBox(), lens = await page.locator('#overview-window').boundingBox();
  assert.ok(lens.width < box.width / 8, 'The window starts on the first pattern.');
  // Drag the narrow window by its middle to the seventh pattern, which starts at 6 us.
  const middle = box.y + box.height / 2;
  await page.mouse.move(lens.x + lens.width / 2, middle);
  await page.mouse.down();
  await page.mouse.move(lens.x + lens.width / 2 + 6 / 9.6 * box.width, middle, { steps: 6 });
  await page.mouse.up();
  const zoom = async () => [Number(await page.inputValue('#overview-first')), Number(await page.inputValue('#overview-last'))];
  const range = await zoom();
  assert.ok(Math.abs(range[0] - 6) < .05 && Math.abs(range[1] - range[0] - 1.06) < 1e-6, 'Window: ' + range);
  // Editing the seventh pattern changes the shared pattern and keeps the window.
  await page.getByRole('button', { name: 'Select', exact: true }).click();
  const handle = page.locator('#plot [data-point="2"][data-copy="6"]');
  await handle.scrollIntoViewIfNeeded();
  const before = JSON.parse(await page.inputValue('#source')).points, start = await handle.boundingBox();
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(start.x + start.width / 2 + 20, start.y + start.height / 2 + 40, { steps: 5 });
  await page.mouse.up();
  const after = JSON.parse(await page.inputValue('#source')).points;
  assert.ok(after[2][0] > before[2][0] && after[2][0] < before[3][0], 'Time: ' + after[2][0]);
  assert.ok(after[2][1] < before[2][1]);
  assert.deepEqual(after.filter((_, i) => i !== 2), before.filter((_, i) => i !== 2));
  assert.deepEqual(await zoom(), range);
  await page.getByRole('button', { name: 'Fit', exact: true }).first().click();
  assert.deepEqual(await zoom(), [0, 9.6]);
});

test('disk and example loaders produce identical tracking geometry and spectrum', async t => {
  const page = await openEditor(t);
  await page.click('.studio-samples summary');
  await page.selectOption('#library-profile', 'fig3_tracking.yaml');
  await page.click('#library-open');
  const expected = await plots(page);
  const expectedSource = await page.inputValue('#source');
  await loadDisk(page, 'other.yaml', Buffer.from(diskWaveform));
  const legacy = await readFile(new URL('../../examples/fig3_tracking.yaml', import.meta.url));
  await loadDisk(page, 'tracking.yml', legacy);
  await page.getByRole('heading', { name: 'fig3_tracking', exact: true }).waitFor();
  assert.equal(await page.inputValue('#source'), expectedSource);
  assert.deepEqual(await plots(page), expected);
});

test('a project ZIP preserves YAML and notes and restores plots after another waveform opens', async t => {
  const page = await openEditor(t);
  await loadDisk(page, 'waveform.yaml', Buffer.from(diskWaveform));
  await page.locator('#project-notes').fill('Measured load pulse — portable project');
  const source = await page.inputValue('#source');
  const expected = await plots(page);
  const saved = await downloadBytes(page, '#canvas-save');
  const snapshot = unpackProject(saved.bytes);
  assert.equal(snapshot.source, source);
  assert.equal(snapshot.evidence.notes, 'Measured load pulse — portable project');
  await page.click('.studio-samples summary');
  await page.selectOption('#library-profile', 'nvidia_pulse.yaml');
  await page.click('#library-open');
  await page.locator('#project-open').setInputFiles({ name: saved.name, mimeType: 'application/zip', buffer: saved.bytes });
  await page.locator('#project-accept').click();
  assert.equal(await page.inputValue('#source'), source);
  assert.equal(await page.inputValue('#project-notes'), snapshot.evidence.notes);
  assert.deepEqual(await plots(page), expected);
});

for (const format of ['SVG', 'PNG']) {
  test(format + ' figure export downloads a valid image of the plotted waveform', async t => {
    const page = await openEditor(t);
    await page.click('#studio-export');
    await page.selectOption('#studio-export-kind', 'figure');
    await page.selectOption('#studio-figure-format', format);
    const file = await downloadBytes(page, '#studio-figure-download');
    if (format === 'SVG') {
      const xml = file.bytes.toString('utf8');
      assert.match(xml, /xmlns="http:\/\/www.w3.org\/2000\/svg"/);
      assert.match(xml, /Time \(µs\)/);
      assert.match(xml, /class="curve"/);
      assert.match(xml, /id="measurement-layer"/);
      assert.doesNotMatch(xml, /class="hit"/);
    } else {
      assert.equal(file.bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
      assert.ok(file.bytes.readUInt32BE(16) > 0);
      assert.ok(file.bytes.readUInt32BE(20) > 0);
    }
    assert.ok(file.bytes.length > 1000);
  });
}

for (const [scenario, format] of [
  ['scenario-periodic', 'pwl'], ['scenario-burst', 'pwl'], ['scenario-periodic', 'pwl-file'],
]) {
  test(scenario + ' exports the selected SPICE stop time in ' + format, async t => {
    const page = await openEditor(t);
    await page.click('.studio-samples summary');
    await page.click('#' + scenario);
    await page.locator('#canvas-editing').evaluate(el => { el.open = true; });
    await page.fill('#simulation-end', '0.00001');
    await page.click('#studio-export');
    await page.selectOption('#studio-export-kind', 'simulator');
    await page.selectOption('#format', format);
    const file = await downloadBytes(page, '#download');
    let netlist = file.bytes.toString('utf8');
    if (format === 'pwl-file') {
      const { unzipSync } = await import('fflate');
      const files = unzipSync(file.bytes);
      const name = Object.keys(files).find(name => name.endsWith('.cir'));
      assert.ok(name, 'The bundle contains a SPICE netlist');
      netlist = new TextDecoder().decode(files[name]);
    }
    assert.match(netlist, /\.tran 0 0\.00001(?:\r?\n|$)/);
    assert.match(netlist, /PWL/);
  });
}

for (const [device, width, height] of [
  ['desktop', 1440, 900], ['tablet', 768, 1024], ['phone', 390, 844], ['narrow phone', 320, 640],
]) {
  test('load-step edit updates measurements and SPICE export on ' + device, async t => {
    const touch = device !== 'desktop';
    const page = await browser.newPage({
      viewport: { width, height }, hasTouch: touch, isMobile: width <= 390,
    });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
    const activate = selector => touch ? page.tap(selector) : page.click(selector);
    await page.goto(editor.href);
    if (device === 'desktop') {
      await activate('#tool-load-step');
    } else {
      await activate('.studio-samples > summary');
      await activate('#canvas-sample');
    }
    await page.getByRole('heading', { name: 'Load step characterization', exact: true }).waitFor();

    const toolbox = await page.locator('.studio-toolbox').boundingBox();
    const plot = await page.locator('.studio-plot').boundingBox();
    const inspector = await page.locator('#studio-inspector').boundingBox();
    if (device === 'desktop') {
      assert.ok(toolbox.x + toolbox.width <= plot.x && plot.x + plot.width <= inspector.x);
      assert.equal(toolbox.y, plot.y);
      assert.equal(inspector.y, plot.y);
      assert.ok((await page.locator('#plot').boundingBox()).height >= 600);
      assert.ok((await page.locator('.studio-header').boundingBox()).height <= 48);
    } else {
      assert.ok(toolbox.y + toolbox.height <= plot.y && plot.y + plot.height <= inspector.y);
      assert.equal(toolbox.x, plot.x);
      assert.equal(inspector.x, plot.x);
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

    const plotBackground = await page.locator('#plot').evaluate(el => getComputedStyle(el).backgroundColor);
    assert.equal(plotBackground, 'rgb(255, 255, 255)');
    assert.ok(await page.locator('#plot .grid-minor').count() > 0);
    const measurements = page.locator('#wave-measurements');
    assert.match(await measurements.innerText(), /DC mean\s+80\.062 A/);
    await activate('[data-tool="off"]');
    const point = page.locator('#plot [data-point="6"]');
    if (touch) {
      await point.scrollIntoViewIfNeeded();
      const hitArea = await point.boundingBox();
      await page.touchscreen.tap(hitArea.x + hitArea.width / 2, hitArea.y + hitArea.height / 2);
    } else {
      await point.click();
    }
    assert.equal(await page.inputValue('#point-time'), '48');
    assert.equal(await page.inputValue('#point-value'), '80');
    if (touch) {
      await activate('#focus-point-inspector');
      assert.ok(await page.locator('#canvas-editing > summary').evaluate(el => el === document.activeElement));
    }
    await page.fill('#point-value', '100');
    await activate('#update-point');
    assert.match(await measurements.innerText(), /DC mean\s+80\.662 A/);
    assert.match(await measurements.innerText(), /Total RMS\s+86\.65 A/);
    await activate('[data-tool="a"]');
    assert.match(await page.locator('#canvas-readout').innerText(), /ΔI -5 A/);

    await activate('#studio-export');
    await page.selectOption('#studio-export-kind', 'simulator');
    await page.selectOption('#format', 'pwl');
    const file = await downloadBytes(page, '#download', activate);
    assert.match(file.name, /\.cir$/);
    const netlist = file.bytes.toString('utf8');
    assert.match(netlist, /PWL/);
    assert.match(netlist, /^\+ 0\.000048 100\s*$/m);
  });
}
