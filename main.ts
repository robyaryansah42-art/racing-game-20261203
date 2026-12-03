// Sunset Ridge Grand Prix — entry program (Node 22, standard library only).
// Copies this repository's game/ and screenshots/ to /output (or to
// MAKEFUN_OUTPUT_DIR when set, for local runs) and writes
// /output/dossier.json with the vendored make.fun library, so the sealed
// scorer can gate the entry and the judge can read it.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';
import type { DossierCaps } from './vendor/makefun-game.ts';
import { DossierError } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Fresh output directory: copy the game, then the screenshots.
mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// The scorer's own caps (from the kit's RULES.txt): the dossier text is
// capped at 160 KiB, at most 4 screenshots of 256 KiB each, game/ at most
// 993 files/dirs and 48 MiB in all, paths at most 1000 bytes.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  const dossier = buildDossier(out, caps);
  writeFileSync(join(out, 'dossier.json'), dossier);
  console.log(`wrote ${join(out, 'dossier.json')} (${dossier.byteLength} bytes)`);
} catch (err) {
  if (err instanceof DossierError) {
    console.error(reportDossierFailure(out, err));
    process.exitCode = 1;
  } else {
    throw err;
  }
}

// ---- dossier failure report ---------------------------------------------
// When buildDossier refuses, list every problem a local walk can see, so
// the maker reads the fix here instead of only the first refusal.

import { lstatSync, readdirSync } from 'node:fs';

/** Plain-English lines describing what is wrong with the output tree. */
function reportDossierFailure(dir: string, err: Error): string {
  const problems: string[] = [];
  const gameDir = join(dir, 'game');
  try {
    const entries = readdirSync(gameDir, { withFileTypes: true, recursive: true });
    const files = entries.filter((e) => e.isFile());
    const totalBytes = files.reduce((sum, e) => sum + lstatSync(join(e.parentPath, e.name)).size, 0);
    if (entries.length > 993) problems.push(`game/ has ${entries.length} files and directories (max 993)`);
    if (totalBytes > 50331648) problems.push(`game/ totals ${totalBytes} bytes (max 48 MiB)`);
    const index = files.find((e) => e.name === 'index.html' && e.parentPath === gameDir);
    if (!index) problems.push('game/index.html is missing');
    for (const e of entries) {
      if (!e.isFile() && !e.isDirectory()) problems.push(`game/${e.name} is a symlink or special file`);
    }
  } catch {
    problems.push('game/ cannot be read');
  }
  const shotsDir = join(dir, 'screenshots');
  try {
    const shots = readdirSync(shotsDir, { withFileTypes: true })
      .filter((e) => e.isFile() && !e.name.startsWith('.'));
    if (shots.length < 3) problems.push(`screenshots/ holds ${shots.length} images (need 3 or 4)`);
    if (shots.length > 4) problems.push(`screenshots/ holds ${shots.length} images (max 4)`);
    for (const s of shots) {
      const size = lstatSync(join(shotsDir, s.name)).size;
      if (size > 262144) problems.push(`screenshots/${s.name} is ${size} bytes (max 256 KiB)`);
    }
  } catch {
    problems.push('screenshots/ cannot be read');
  }
  const lines = ['main.ts: no dossier.json written: buildDossier refuses this entry'];
  for (const p of problems) lines.push(`  ${p}`);
  lines.push(`(buildDossier stopped at: ${err.message})`);
  return lines.join('\n');
}
