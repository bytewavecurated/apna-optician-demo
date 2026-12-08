#!/usr/bin/env node
/*
 * Browser-layer render contracts. The CRA jest suite for the home carousel is
 * the ONLY defence against component-shape crashes (the undefined-linkUrl
 * incident: API tests passed while the home page died for real visitors).
 * This shim runs that suite as a harness group: PASS iff jest is green.
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const child = spawn('npx', ['react-scripts', 'test', '--watchAll=false', '--testPathPattern', 'HeroCarousel'], {
  cwd: path.join(ROOT, 'client'),
  env: { ...process.env, CI: 'true' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let out = '';
child.stdout.on('data', (c) => (out += c));
child.stderr.on('data', (c) => (out += c));
child.on('exit', (code) => {
  const tally = (String(out).match(/Tests:\s+(\d+) passed, (\d+) total/) || [])[1];
  const results = [];
  const check = (name, ok, detail = '') => {
    results.push(ok);
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` :: ${String(detail).slice(0, 140)}` : ''}`);
  };
  check('hero-carousel render suite ran and the runner exited clean', code === 0, `exit=${code}`);
  check(
    'all three render contracts passed (samples, junk payloads, live campaigns)',
    tally === '3',
    `jest reported ${tally ?? 'nothing'} passing`
  );
  console.log(`${results.filter(Boolean).length}/${results.length} checks passed render-contract layer`);
  if (results.some((r) => !r)) console.log(out.slice(-1500));
  process.exit(results.every(Boolean) ? 0 : 1);
});
