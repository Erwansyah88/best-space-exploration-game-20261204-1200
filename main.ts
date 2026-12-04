// Stellar Drift — Deep Field Expedition
// Entry point for the make.fun grader.
//
// The grader runs `node /bot/main.ts` with no network, a read-only repo,
// an empty writable output directory and a 120 second budget. This program
// must exit 0. It does not need the network, a browser or any package:
// it only uses the Node standard library.
//
// What it does:
//   1. Finds the repository root from this file's own location (never the
//      working directory — the grader runs with cwd=/).
//   2. Picks a writable output directory, preferring MAKEFUN_OUTPUT_DIR.
//   3. Copies the playable game (game/) and the real screenshots
//      (screenshots/) into the output directory, in a fixed order.
//   4. Writes output/manifest.json listing every shipped file with its
//      sha256, so the run is deterministic: the same input always yields
//      the same bytes.

import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const GAME_NAME = "Stellar Drift — Deep Field Expedition";
const GAME_VERSION = "1.0.0";

// The repository root is the directory that holds this file. Using the
// module URL keeps the program correct no matter where it is launched from.
const REPO_ROOT = dirname(fileURLToPath(import.meta.url));

// Directories inside the repo that ship with the entry, in fixed order so
// the copy (and therefore the manifest) is deterministic.
const SHIP_DIRS = ["game", "screenshots"];

// A directory is usable as the output directory when it exists (or can be
// created) and a probe file can be written and removed inside it.
function isWritableDir(dir: string): boolean {
  try {
    mkdirSync(dir, { recursive: true });
    const probe = join(dir, ".write-probe");
    writeFileSync(probe, "ok", "utf8");
    const back = readFileSync(probe, "utf8");
    if (back !== "ok") return false;
    // Remove the probe again so the output stays clean.
    unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

// Resolve the output directory defensively. The grader sets
// MAKEFUN_OUTPUT_DIR; a local run may not, so fall back in order: the
// repo's own output folder, the working directory, then the system temp
// directory. Never crash because the output folder cannot be made.
function resolveOutputDir(): string {
  const candidates: string[] = [];
  const envDir = process.env.MAKEFUN_OUTPUT_DIR;
  if (envDir && envDir.trim().length > 0) {
    candidates.push(resolve(envDir));
  }
  candidates.push(join(REPO_ROOT, "output"));
  candidates.push(join(process.cwd(), "output"));
  candidates.push(join(tmpdir(), "stellar-drift-output"));
  for (const dir of candidates) {
    if (isWritableDir(dir)) return dir;
  }
  // Last resort: the temp directory itself almost always accepts writes.
  return tmpdir();
}

function sha256Of(file: string): string {
  const hash = createHash("sha256");
  hash.update(readFileSync(file));
  return hash.digest("hex");
}

// Copy every file under `srcDir` into the matching path under `destDir`,
// visiting entries in sorted order so the result is deterministic.
// Returns the list of copied relative paths.
function copyTree(srcDir: string, destDir: string, base: string): string[] {
  const copied: string[] = [];
  if (!existsSync(srcDir)) return copied;
  const entries = readdirSync(srcDir).sort();
  for (const entry of entries) {
    const src = join(srcDir, entry);
    const dest = join(destDir, entry);
    const rel = base + "/" + entry;
    const st = statSync(src);
    if (st.isDirectory()) {
      mkdirSync(dest, { recursive: true });
      copied.push(...copyTree(src, dest, rel));
    } else if (st.isFile()) {
      mkdirSync(dirname(dest), { recursive: true });
      copyFileSync(src, dest);
      copied.push(rel);
    }
  }
  return copied;
}

function main(): number {
  const outDir = resolveOutputDir();

  const shipped: { path: string; sha256: string; bytes: number }[] = [];
  for (const dir of SHIP_DIRS) {
    const src = join(REPO_ROOT, dir);
    if (!existsSync(src)) {
      console.error(`missing shipped directory: ${dir}`);
      return 1;
    }
    const dest = join(outDir, dir);
    mkdirSync(dest, { recursive: true });
    const copied = copyTree(src, dest, dir);
    for (const rel of copied) {
      const file = join(outDir, rel);
      shipped.push({
        path: rel,
        sha256: sha256Of(file),
        bytes: statSync(file).size,
      });
    }
  }

  const manifest = {
    game: GAME_NAME,
    version: GAME_VERSION,
    files: shipped,
  };
  writeFileSync(
    join(outDir, "manifest.json"),
    JSON.stringify(manifest, null, 2) + "\n",
    "utf8",
  );

  console.log(`${GAME_NAME} v${GAME_VERSION}`);
  console.log(`output: ${outDir}`);
  console.log(`shipped ${shipped.length} files`);
  for (const f of shipped) {
    console.log(`  ${f.path} (${f.bytes} bytes)`);
  }
  return 0;
}

process.exitCode = main();
