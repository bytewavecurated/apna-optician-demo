/*
 * envLite.mjs — read a dotenv-style file into process.env without needing a
 * node_modules resolution from the repo root (root has no package; the two
 * CLIs that live here run on bare VPS checkouts). Existing real env vars win;
 * the file only fills gaps, same precedence dotenv would give.
 */
import fs from 'node:fs';

export function loadEnvFile(p) {
  let text = '';
  try {
    text = fs.readFileSync(p, 'utf8');
  } catch {
    return false;
  }
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (process.env[key] !== undefined) continue;
    let val = line.slice(eq + 1).trim();
    const hash = val.indexOf(' #');
    if (hash > -1) val = val.slice(0, hash).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'")))
      val = val.slice(1, -1);
    process.env[key] = val;
  }
  return true;
}

export default { loadEnvFile };
