import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

const key = randomUUID();
const binary = join(process.env.CARGO_TARGET_DIR || 'target', 'debug',
  process.platform === 'win32' ? 'synthamint-api.exe' : 'synthamint-api');
const api = spawn(binary, [], {
  env: {...process.env, SYNTHA_BIND: '127.0.0.1:0', SYNTHA_GATEWAY_TOKEN:key,
    SYNTHA_PINATA_JWT:randomUUID()},
  stdio:['ignore','pipe','inherit'],
});
try {
  const origin = await new Promise((resolve,reject) => {
    setTimeout(()=>reject(new Error('Server startup timeout')),10000).unref();
    api.once('error',reject);
    api.once('exit',()=>reject(new Error('Server stopped')));
    let log = '';
    api.stdout.on('data',data => {
      log += data;
      const match = /address=(127\.0\.0\.1:\d+)\s/.exec(log);
      if (match) resolve('http://' + match[1] + '/api/v1/');
    });
  });
  const send = (path, body, token=key) => fetch(origin+path,{
    method:'POST',body:JSON.stringify(body),
    headers:{'x-syntha-gateway':token,'content-type':'application/json'},
  });
  const pixel='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const panels={layout:'horizontal',width:3,height:2,images:[pixel,pixel]};
  assert.equal((await send('media/compose',panels,'wrong')).status,403);
  const res=await send('media/compose',panels);
  assert.equal(res.status,200);
  const bytes=Buffer.from((await res.json()).comicUrl.split(',')[1],'base64');
  assert.equal(bytes.readUInt32BE(16),6);
  assert.equal(bytes.readUInt32BE(20),2);
  const metadata={name:'Test',description:'Test'};
  assert.equal((await send('storage/pin',{image:'http://127.0.0.1',metadata})).status,422);
  assert.equal((await send('storage/pin',{image:pixel,metadata:{...metadata,image:'redirect'}})).status,422);
  console.log('Gateway checks, PNG composition and invalid upload rejection passed');
} finally { api.kill(); }
