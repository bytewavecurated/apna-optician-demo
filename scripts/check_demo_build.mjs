/* The demo serves the committed client/build. A file its page points at but git
   does not hold means a blank site, so that fails here. */
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const tracked = new Set(execSync('git ls-files client/build', { encoding: 'utf8' }).split('\n'));
const html = readFileSync('client/build/index.html', 'utf8');
const wanted = [...html.matchAll(/(?:src|href)="(\/[^"]+\.[a-z0-9]+)"/g)].map((m) => m[1]);
const missing = wanted.filter((file) => !tracked.has(`client/build${file}`));
if (!wanted.length || missing.length) {
  console.error('Files the demo page needs but git does not hold:', missing);
  process.exit(1);
}
console.log(`All ${wanted.length} files referenced by the demo page are committed.`);
