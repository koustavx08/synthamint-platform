// Prepare a standalone Vercel upload without frontend assets or local configuration.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const out = join(tmpdir(), 'synthamint-ai-vercel');
mkdirSync(join(out,'public'), { recursive: true });
writeFileSync(join(out,'public','index.html'), 'SynthaMint AI');
cpSync('deploy/ai/Cargo.lock', join(out,'Cargo.lock'));
cpSync('deploy/ai/api', join(out, 'api'), { recursive: true });
for (const name of ['ai','media','domain']) {
  const crate = 'crates/' + name;
  cpSync(crate + '/src', join(out, crate, 'src'), { recursive: true });
  cpSync(crate + '/Cargo.toml', join(out, crate, 'Cargo.toml'));
}
writeFileSync(join(out,'Cargo.toml'), readFileSync('deploy/ai/Cargo.toml','utf8') + '\n' + readFileSync('Cargo.toml','utf8').replace('rust-version = "1.95"', 'rust-version = "1.92"'));
console.log(out);
