import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const origin = 'http://127.0.0.1:5191';
const vite = await createServer({
  mode:'test', envFile:false, logLevel:'error',
  define:{'import.meta.env.VITE_RUST_INDEX': JSON.stringify('true')},
  server:{host:'127.0.0.1', port:5191, strictPort:true, hmr:false},
});
const cid = 'QmVXKaMESWeiNNVZnY5Z2bmQTuUtsMqhab7bmZkEp4kYmr';
const blocked = [];
let browser;
try {
  await vite.listen();
  browser = await chromium.launch({channel:'chrome', headless:true});
  const page = await browser.newPage();
  page.setDefaultTimeout(45000);
  const errors = [];
  page.on('pageerror', e => { console.error(e.message); errors.push(e.message); });
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/v1/fuji/gallery') {
      return route.fulfill({json:[
        {tokenId:'2',uri:'ipfs://' + cid}, {tokenId:'1',uri:'https://invalid.example/test'},
      ]});
    }
    if (url.href === 'https://ipfs.io/ipfs/' + cid) return route.fulfill({
      headers:{'Access-Control-Allow-Origin':'*'},
      json:{tokenId:'99',name:'Moonrise',type:'ComicNFT',image:'ipfs://' + cid,story:'One night'},
    });
    if (url.origin === origin) return route.continue();
    if (url.hostname === 'invalid.example') blocked.push(url.href);
    return route.abort();
  });
  await page.goto(origin + '/gallery',{waitUntil:'domcontentloaded'});
  await page.getByText('Moonrise',{exact:true}).waitFor();
  await page.getByText('Token #2',{exact:true}).waitFor();
  assert.deepEqual(blocked, []);
  assert.deepEqual(errors, []);
  console.log('Gallery preserved event identity and blocked external metadata URLs');
} finally {
  await browser?.close();
  await vite.close();
}
