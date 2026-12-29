import { mkdtempSync, rmdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer, resolveConfig } from 'vite';

// Exercise the actual build hook without loading any developer env file.
const envDir = mkdtempSync(join(tmpdir(), 'synthamint-vite-'));
const saved = { ...process.env };
try {
  for (const key of Object.keys(saved)) if (key.startsWith('VITE_')) delete process.env[key];
  for (const name of ['VITE_OPENAI_API_KEY', 'VITE_STABILITY_AI_API_KEY', 'VITE_PINATA_SECRET_KEY', 'VITE_CF_AI_TOKEN', 'VITE_SYNTHA_GATEWAY_TOKEN']) {
    process.env[name] = 'fixture';
    const config = await resolveConfig({ envDir, logLevel: 'silent' }, 'build');
    assert.equal(name in config.env, false);
    delete process.env[name];
  }
  process.env.VITE_RUST_STORAGE = 'true';
  process.env.VITE_APP_PRIVATE_KEY = 'fixture';
  await assert.rejects(resolveConfig({ envDir, logLevel: 'silent' }, 'build'), /VITE_APP_PRIVATE_KEY/);
} finally {
  for (const key of Object.keys(process.env)) if (key.startsWith('VITE_')) delete process.env[key];
  Object.assign(process.env, saved);
  rmdirSync(envDir);
}

const origin = 'http://127.0.0.1:5191';
const vite = await createServer({
  mode: 'test',
  envFile: false,
  logLevel: 'error',
  define: Object.fromEntries(
    ['INDEX', 'BLEND', 'AI', 'STORAGE', 'FUJI', 'COLLAB'].map((flag) => [
      'import.meta.env.VITE_RUST_' + flag,
      JSON.stringify('true'),
    ]),
  ),
  server: { host: '127.0.0.1', port: 5191, strictPort: true, hmr: false },
});
const cid = 'QmVXKaMESWeiNNVZnY5Z2bmQTuUtsMqhab7bmZkEp4kYmr';
const blocked = [];
const calls = [];
const pixel =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
let browser;
try {
  await vite.listen();
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage();
  page.setDefaultTimeout(45000);
  const errors = [];
  page.on('pageerror', (e) => {
    console.error(e.message);
    errors.push(e.message);
  });
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/v1/ai') {
      const { kind } = route.request().postDataJSON();
      calls.push([kind, route.request().headers()['x-result-key']]);
      const result =
        kind === 'story'
          ? { story: 'Three small waves.', metadata: { model: 'fixture' } }
          : { url: pixel };
      return route.fulfill({ json: { id: crypto.randomUUID(), result } });
    }
    if (url.pathname === '/api/v1/media/compose') {
      calls.push([route.request().postDataJSON().images.length]);
      return route.fulfill({ json: { comicUrl: pixel } });
    }
    if (url.pathname === '/api/v1/fuji/gallery') {
      return route.fulfill({
        json: [
          { tokenId: '2', uri: 'ipfs://' + cid },
          { tokenId: '1', uri: 'https://invalid.example/test' },
          { tokenId: '3', uri: 'https://gateway.pinata.cloud/ipfs/' + cid },
        ],
      });
    }
    if (url.href === 'https://ipfs.io/ipfs/' + cid || url.href === 'https://gateway.pinata.cloud/ipfs/' + cid)
      return route.fulfill({
        headers: { 'Access-Control-Allow-Origin': '*' },
        json: {
          tokenId: '99',
          name: 'Moonrise',
          type: 'ComicNFT',
          image: 'ipfs://' + cid,
          story: 'One night',
        },
      });
    if (url.origin === origin) return route.continue();
    if (url.hostname === 'invalid.example') blocked.push(url.href);
    return route.abort();
  });
  await page.goto(origin + '/gallery', { waitUntil: 'domcontentloaded' });
  await page.getByText('Moonrise', { exact: true }).first().waitFor();
  await page.getByText('Token #2', { exact: true }).waitFor();
  await page.getByText('Token #3', { exact: true }).waitFor();
  await page.getByRole('searchbox').fill('no matching story');
  await page.getByRole('button', { name: 'Clear search' }).click();
  await page.getByText('Moonrise', { exact: true }).first().waitFor();
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole('link', { name: 'SynthaMint' }).click();
  await page.getByRole('link', { name: /Above the sea/ }).click();
  const prompt = page.getByLabel('What do you imagine?');
  assert.match(await prompt.inputValue(), /humpback whale/);
  await page.getByRole('button', { name: 'Generate art' }).click();
  await page.getByText('Your illustration', { exact: true }).waitFor();
  assert.equal(calls.pop()[0], 'image');
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByRole('navigation').getByRole('link', { name: 'Gallery' }).click();
  await page.getByText('Moonrise', { exact: true }).first().waitFor();
  for (const [path, heading] of [
    ['/', 'Give your'],
    ['/solo-create', 'Solo Create'],
    ['/collab-create', 'Collab Create'],
    ['/missing', 'Page Not Found'],
    ['/storymint', 'Story Mint Studio'],
  ]) {
    await page.goto(origin + path, { waitUntil: 'domcontentloaded' });
    await page.locator('h1').filter({ hasText: heading }).first().waitFor();
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      path,
    );
  }
  await page.getByRole('button', { name: /Add panel/ }).click();
  await page.getByRole('button', { name: 'Remove panel 4' }).click();
  for (let i = 1; i <= 3; i++) await page.getByPlaceholder('Panel ' + i + ':').fill('Wave ' + i);
  await page.getByRole('button', { name: 'Generate comic story' }).click();
  await page.getByText('Three small waves.', { exact: true }).waitFor();
  await page.getByAltText('Comic Preview').evaluate((img) => img.decode());
  assert.deepEqual(
    calls.map((c) => c[0]),
    ['image', 'image', 'image', 'story', 3],
  );
  const keys = calls.slice(0, 4).map((c) => c[1]);
  assert.equal(new Set(keys).size, 4);
  assert.ok(keys.every((k) => k?.length === 36));
  assert.deepEqual(blocked, []);
  assert.deepEqual(errors, []);
  console.log('All React routes, StoryMint API fixtures and gallery identity/URL guards passed');
} finally {
  await browser?.close();
  await vite.close();
}
