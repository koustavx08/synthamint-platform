// Run against disposable Postgres. Optional --docker uses Linux host networking in CI.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { join } from 'node:path';

const url = process.env.SYNTHA_TEST_DATABASE_URL;
if (!url) throw new Error('Set SYNTHA_TEST_DATABASE_URL to an isolated test DB');
const docker = process.argv.includes('--docker');
const image = 'synthamint:ci';
const bind = '127.0.0.1:31497';
const origin = 'http://' + bind;
const clean = Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('SYNTHA_')));
const enabled = {
  SYNTHA_BIND:bind, SYNTHA_COLLAB_DATABASE_URL:url, SYNTHA_COLLAB_AUDIENCE:bind,
  SYNTHA_OPENAI_KEY:randomUUID(), SYNTHA_PINATA_JWT:randomUUID(),
  SYNTHA_GATEWAY_TOKEN:randomUUID(), SYNTHA_FUJI:'true',
};
const binary = name => join(process.env.CARGO_TARGET_DIR || 'target','debug',
  process.platform === 'win32' ? name + '.exe' : name);
const run = (name, env, ...args) => execFileSync(name, args, {
  env:{...clean,...env}, windowsHide:true, encoding:'utf8',
}).trim();
function launch(name,env,background) {
  if (docker) {
    const id=run('docker',env,'run','--rm','--network','host','--read-only','--cap-drop=ALL',
      ...(background ? ['-d'] : []),...Object.keys(env).flatMap(k=>['-e',k]),image,name);
    if (background) return () => run('docker',{},'stop','--time','8',id);
  } else if (background) {
    const child=spawn(binary(name),[],{env:{...clean,...env},windowsHide:true,stdio:'inherit'});
    return () => new Promise(resolve => {
      if (child.exitCode !== null) return resolve();
      child.once('exit',resolve);
      child.kill();
    });
  } else run(binary(name),env);
}

async function smoke(full) {
  const stop=launch('synthamint-api',full ? enabled : {SYNTHA_BIND:bind},true);
  try {
    for(let i=0; i<50; ++i) {
      if (await fetch(origin+'/ready',{signal:AbortSignal.timeout(1000)}).then(r=>r.ok).catch(()=>false)) break;
      await sleep(200);
    }
    assert.equal((await fetch(origin+'/ready')).status,200);
    assert.equal((await (await fetch(origin+'/health')).json()).status,'ok');
    assert.equal((await fetch(origin+'/api/v1/openapi.json')).status,200);
    const post=(path,body)=>fetch(origin+'/api/v1/'+path,{method:'POST',
      headers:{'content-type':'application/json'},body:JSON.stringify(body)});
    const blend=await post('blend',{prompts:['ocean','ink'],strategy:'weighted',weights:[0.8,0.2]});
    assert.equal((await blend.json()).prompt,'((ocean)) [ink]');
    const challenge=await post('collaboration/challenges',{wallet:'0x'+'12'.repeat(20)});
    assert.equal(challenge.status,full?200:404);
    if(full) assert.ok((await challenge.json()).message.includes(bind));
    assert.equal((await post('storage/pin',{})).status,full?403:404);
    assert.equal((await post('ai',{kind:'image',prompt:'blocked'})).status,full?403:404);
    const id=randomUUID();
    assert.equal((await post('collaboration/sessions/'+id+'/pin',{name:'x',description:'x'})).status,full?403:404);
    assert.equal((await fetch(origin+'/api/v1/fuji/transactions/bad')).status,full?400:404);
  } finally {
    await stop();
  }
}

for(let i=0;i<2;i++) launch('migrate-collaboration',{SYNTHA_COLLAB_DATABASE_URL:url},false);
await smoke(true);
await smoke(false);
await smoke(true);
console.log('Migrations, readiness, protected routes, rollback and re-enable passed');
