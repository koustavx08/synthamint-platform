// Exercise the real React route through Vite, with two isolated browser contexts.
// The only mock is an EIP-1193 wallet backed by a throwaway Viem account per tab.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { createServer } from 'vite';

const database = process.env.SYNTHA_TEST_DATABASE_URL;
if (!database) throw new Error('Set SYNTHA_TEST_DATABASE_URL to a disposable database');
const host = '127.0.0.1';
const port = 5189;
const origin = 'http://' + host + ':' + port;
const env = {
  ...process.env, SYNTHA_BIND: host + ':0', SYNTHA_COLLAB_DATABASE_URL: database,
  SYNTHA_COLLAB_AUDIENCE: host + ':' + port, SYNTHA_COLLAB_PREVIEW: 'true',
};
function binary(name) {
  return join(process.env.CARGO_TARGET_DIR || 'target', 'debug',
    process.platform === 'win32' ? name + '.exe' : name);
}
execFileSync(binary('migrate-collaboration'), [], { env, stdio: 'inherit' });
const api = spawn(binary('synthamint-api'), [], { env, stdio: ['ignore', 'pipe', 'inherit'] });
let browser, vite;
const button = (page, name) => page.getByRole('button', {name, exact: true}).click();
const visible = (page, text) => page.getByText(text, {exact: true}).first().waitFor();
const preview = page => page.getByRole('img', {name: 'Shared preview'});

async function participant(url) {
  const account = privateKeyToAccount(generatePrivateKey());
  const page = await browser.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', e => console.error(e.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.continue() : route.abort());
  await page.exposeFunction('signTestMessage', raw => account.signMessage({message: {raw}}));
  await page.addInitScript(address => {
    window.ethereum = {
      on() {}, removeListener() {},
      async request({method, params}) {
        switch (method) {
          case 'eth_accounts':
          case 'eth_requestAccounts': return [address];
          case 'eth_chainId': return '0xa869';
          case 'wallet_requestPermissions': return [{parentCapability:'eth_accounts'}];
          case 'personal_sign': return window.signTestMessage(params[0]);
          default: throw new Error('Unsupported test wallet method ' + method);
        }
      },
    };
    const NativeSocket = window.WebSocket;
    window.WebSocket = class extends NativeSocket {
      constructor(url, protocols) {
        super(url, protocols);
        if (url.endsWith('/stream')) window.sessionSocket = this;
      }
    };
  }, account.address);
  await page.goto(url, {waitUntil: 'domcontentloaded'});
  await button(page, 'Connect Wallet');
  await button(page, 'Injected');
  await visible(page, 'Start New Collaboration');
  return page;
}

try {
  const target = await new Promise((resolve, reject) => {
    setTimeout(() => reject(new Error('API startup timeout')), 15000).unref();
    api.once('error', reject);
    api.once('exit', code => reject(new Error('API exited with code ' + code)));
    let log = '';
    api.stdout.on('data', data => {
      log += data;
      const match = /address=(127\.0\.0\.1:\d+)\s/.exec(log);
      if (match) resolve('http://' + match[1]);
    });
  });
  vite = await createServer({
    mode: 'test', envFile: false, logLevel: 'error',
    define: { 'import.meta.env.VITE_RUST_COLLAB': JSON.stringify('true') },
    server: { host, port, strictPort:true, hmr:false, proxy:{'/api/v1': {target,ws:true}} },
  });
  await vite.listen();
  browser = await chromium.launch({channel:'chrome', headless:true});
  const a = await participant(origin + '/collab-create');
  await button(a, 'Start New Collaboration');
  await visible(a, 'Hosting Collaboration');
  const invitation = await a.locator('input[readonly]').inputValue();
  assert.match(invitation, /\/collab-create#collab=[0-9a-f-]{36}$/);
  const b = await participant(invitation);
  await button(b, 'Join Collaboration');
  await visible(b, 'Joined Collaboration');
  await visible(a, '2/2 Joined');
  console.log('Both signed participants joined through the app');

  await Promise.all([a.locator('textarea').fill('moon'), b.locator('textarea').fill('ocean')]);
  await visible(a, 'ocean');
  await visible(b, 'moon');
  await a.getByRole('combobox').click();
  await a.getByRole('option', {name:/Merge/}).click();
  await b.getByRole('combobox').filter({hasText:'Merge'}).waitFor();
  await b.evaluate(() => window.sessionSocket.close());
  await b.getByText(/Reconnecting/).waitFor();
  await b.getByText(/Live session/).waitFor();
  console.log('Concurrent prompts, blend sync and reconnect passed');

  await button(a, 'Generate shared preview');
  await Promise.all([preview(a).waitFor(),preview(b).waitFor()]);
  const first = await preview(a).getAttribute('src');
  assert.equal(first, await preview(b).getAttribute('src'));
  await preview(a).evaluate(image => image.decode());
  await button(a, 'Approve Artwork');
  await visible(b, 'Approved');
  await button(b, 'Reject Artwork');
  await a.locator('textarea').waitFor();
  await b.locator('textarea').waitFor();
  await button(b, 'Generate shared preview');
  assert.notEqual(first, await preview(a).getAttribute('src'));
  await button(b, 'Approve Artwork');
  await visible(a, 'Approved');
  await button(a, 'Approve Artwork');
  for (const page of [a,b]) {
    await visible(page, 'Both participants approved the preview. No transaction was sent.');
    assert.equal(await page.getByRole('button',{name:/mint/i}).count(),0);
  }
  console.log('Shared image, rejection, retry and two-party approval passed');
} catch (error) {
  for (const context of browser?.contexts() ?? []) {
    for (const page of context.pages()) {
      console.error(await page.locator('body').innerText({timeout:2000}).catch(()=>'No page'));
    }
  }
  throw error;
} finally {
  await browser?.close();
  await vite?.close();
  api.kill();
}
