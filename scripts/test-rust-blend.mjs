// Exercise the compiled server and the same TS adapter used by CollabMode.
// Run from the workspace root after cargo build and npm install.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { createServer } from 'vite';

const binary = join(process.env.CARGO_TARGET_DIR || 'target', 'debug',
  process.platform === 'win32' ? 'synthamint-api.exe' : 'synthamint-api');
const api = spawn(binary, [], {
  env: { ...process.env, SYNTHA_BIND: '127.0.0.1:0' },
  stdio: ['ignore', 'pipe', 'inherit'],
});
const request = globalThis.fetch;
let vite;
try {
  const origin = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('API startup timed out')), 10000);
    timer.unref();
    api.once('error', reject);
    api.once('exit', code => reject(new Error('API exited with code ' + code)));
    let log = '';
    api.stdout.on('data', data => {
      log += data;
      const match = /address=(127\.0\.0\.1:\d+)\s/.exec(log);
      if (match) resolve('http://' + match[1]);
    });
  });
  assert.deepEqual(await (await request(origin + '/health')).json(), {status: 'ok'});
  const schema = await (await request(origin + '/api/v1/openapi.json')).json();
  assert.ok(schema.paths['/api/v1/blend'].post);

  let calls = 0;
  globalThis.fetch = (path, options) => {
    assert.equal(path, '/api/v1/blend');
    calls++;
    return request(origin + path, options);
  };
  for (const enabled of [false, true]) {
    vite = await createServer({
      configFile: false, envFile: false, appType: 'custom',
      server: {middlewareMode: true, hmr: false, watch: null},
      define: {'import.meta.env.VITE_RUST_BLEND': JSON.stringify(String(enabled))},
    });
    const { aiImageService: service } = await vite.ssrLoadModule('/src/services/aiImageService.ts');
    // Capture the provider input without sending prompts or spending credits.
    service.generateImage = async ({prompt}) => ({url: 'fixture', revisedPrompt: prompt});
    const prompts = ['夜空 🌙', 'ink and rain'];
    for (const blendingStrategy of ['merge', 'fusion', 'style-transfer', 'weighted']) {
      for (const weights of [[0.3,0.7], [0.5,0.5], [0.87,0.13]]) {
        const result = await service.generateCollaborativeImage(...prompts, {blendingStrategy, weights});
        assert.equal(result.revisedPrompt, service.blendPrompts(prompts, blendingStrategy, weights));
      }
    }
    assert.equal(calls, enabled ? 12 : 0);
    if (enabled) {
      await assert.rejects(service.generateCollaborativeImage(' ', 'b'), /422/);
    }
    await vite.close();
    vite = undefined;
  }

  for (const [body, status] of [
    [{prompts: ['a']}, 422],
    [{prompts: ['a', 'b'], weights: [1.5, -0.5]}, 422],
    [{prompts: ['a', 'b'], extra: 'ignored?'}, 422],
    [{prompts: ['a'.repeat(4097), 'b']}, 422],
    [{prompts: ['a'.repeat(17000), 'b']}, 413],
  ]) {
    const res = await request(origin + '/api/v1/blend', {
      method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(body),
    });
    assert.equal(res.status, status);
  }
  console.log('Health, schema, 24 parity cases, flag isolation and invalid inputs passed');
} finally {
  globalThis.fetch = request;
  api.kill();
  await vite?.close();
}
