import { cpSync, copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Stage only runtime files into `site/`. Shared by local smoke tests and CI.
 * Run `npm run build` first (creates demo/game.js).
 */
const root = process.cwd();
const site = join(root, 'site');

rmSync(site, { recursive: true, force: true });
mkdirSync(site, { recursive: true });

copyFileSync(join(root, 'game.html'), join(site, 'game.html'));
copyFileSync(join(site, 'game.html'), join(site, 'index.html'));
cpSync(join(root, 'ui'), join(site, 'ui'), { recursive: true });
cpSync(join(root, 'demo'), join(site, 'demo'), { recursive: true });

for (const dir of ['assets/models/generated', 'assets/models/icons']) {
  mkdirSync(join(site, dir), { recursive: true });
}
for (const file of readdirSync(join(root, 'assets/models/generated'))) {
  if (file.endsWith('.glb')) copyFileSync(join(root, 'assets/models/generated', file), join(site, 'assets/models/generated', file));
}
for (const file of readdirSync(join(root, 'assets/models/icons'))) {
  if (file.endsWith('.png')) copyFileSync(join(root, 'assets/models/icons', file), join(site, 'assets/models/icons', file));
}

writeFileSync(join(site, '.nojekyll'), '');

const required = ['game.html', 'demo/game.js', 'ui/game.css', 'assets/models/icons/unit_knight.png'];
for (const file of required) {
  if (!existsSync(join(site, file))) throw new Error(`staged site missing ${file}`);
}
const glbs = readdirSync(join(site, 'assets/models/generated')).filter((f) => f.endsWith('.glb')).length;
const icons = readdirSync(join(site, 'assets/models/icons')).filter((f) => f.endsWith('.png')).length;
if (glbs !== 26) throw new Error(`expected 26 GLBs, staged ${glbs}`);
if (icons !== 26) throw new Error(`expected 26 card icons, staged ${icons}`);

let bytes = 0;
const walk = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) walk(p);
    else bytes += statSync(p).size;
  }
};
walk(site);
console.log(`site staged: ${(bytes / 1024 / 1024).toFixed(2)} MB (${glbs} models, ${icons} icons)`);
if (bytes > 25 * 1024 * 1024) throw new Error('staged site exceeds 25 MB');

