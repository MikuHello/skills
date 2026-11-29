#!/usr/bin/env node
/**
 * Fetch one panel version's spec, then regenerate the table from it.
 *
 *   node fetch.mjs <version> [--out=<path>] [--no-registry]
 *
 * The tag is tried both with and without a leading "v": the panel reports versions
 * v-prefixed, people type them bare (`v<x.y.z>` vs `<x.y.z>`), and only one of those
 * is a real tag. Flags use the `--name=value` form and are passed straight through to
 * generate.mjs, so both scripts take the same flags.
 *
 * No dependencies. All this does is download that tag's swagger.json and hand it to
 * generate.mjs — the same two steps, done by a machine instead of by hand.
 *
 * Needs Node 20.11+ (`import.meta.dirname`, `fetch`, `AbortSignal.timeout`).
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

const USAGE = `usage: node fetch.mjs <version> [--out=<path>] [--no-registry]

  <version>         panel version, with or without the leading v
  --out=<path>      where to write; defaults to references/mutations.md
  --no-registry     do not record this version in versions.json`;

let parsed;
try {
  parsed = parseArgs({
    args: process.argv.slice(2),
    allowPositionals: true,
    strict: true,
    options: {
      out: { type: 'string' },
      'no-registry': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
} catch (err) {
  console.error(`${err.message}\n\n${USAGE}`);
  process.exit(2);
}
const { values, positionals } = parsed;
if (values.help) {
  console.log(USAGE);
  process.exit(0);
}
if (positionals.length !== 1) {
  console.error(USAGE);
  process.exit(2);
}

// The version becomes part of a filename and a URL, so it is validated rather than
// trusted: `../../etc` is not a panel version and must not be treated as one.
const version = positionals[0].replace(/^v/i, '');
if (!/^\d+\.\d+(\.\d+)?([-+][\w.]+)?$/.test(version)) {
  console.error(`"${positionals[0]}" is not a panel version (expected x.y.z)`);
  process.exit(2);
}

const here = import.meta.dirname;
const candidates = [`v${version}`, version];
// Kept after a successful run, and deliberately not deleted: it is the offline input
// when generate.mjs needs re-running. It is not a cache — every run fetches afresh, so
// a stale copy can never be silently reused.
const spec = path.join(os.tmpdir(), `sw-${version}.json`);
const part = `${spec}.part`;

let tag = null;
try {
  for (const candidate of candidates) {
    const url = `https://raw.githubusercontent.com/1Panel-dev/1Panel/${candidate}/core/cmd/server/docs/swagger.json`;
    const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    console.error(`  ${res.status} ${candidate}`);
    if (res.ok) {
      const body = await res.text();
      JSON.parse(body); // a truncated download must not reach generate.mjs
      fs.writeFileSync(part, body, 'utf8');
      fs.renameSync(part, spec);
      tag = candidate;
      break;
    }
    // Only a missing tag means "try the other spelling". A rate limit or a GitHub
    // outage is a different problem and must not be reported as a missing version.
    if (res.status !== 404) {
      console.error(`GitHub answered ${res.status} for tag ${candidate} — not a missing version.`);
      console.error('403/429 means rate limited, 5xx means their side is unhappy. Retry later.');
      process.exit(1);
    }
  }
} catch (err) {
  console.error(`Could not fetch the spec (${err.message}).`);
  console.error('It is only published on the release tag; check the network and retry.');
  process.exit(1);
}

if (!tag) {
  console.error(`No swagger.json at tag ${candidates.join(' or ')}.`);
  console.error('A version with no published tag has no spec to fetch — hand generate.mjs the file instead.');
  process.exit(1);
}
console.error(`  spec → ${spec}`);

// spawnSync, not execFileSync: the child's own exit status is what matters here, and
// execFileSync would wrap a non-zero exit in its own stack trace on top of the
// generator's already-clear error message.
const childArgs = [
  path.join(here, 'generate.mjs'),
  spec,
  `--version=${tag}`,
  ...(values.out === undefined ? [] : [`--out=${values.out}`]),
  ...(values['no-registry'] ? ['--no-registry'] : []),
];
const result = spawnSync(process.execPath, childArgs, { stdio: 'inherit' });
if (result.error) {
  console.error(`Could not run generate.mjs (${result.error.message}).`);
  process.exit(1);
}
if (result.signal) {
  console.error(`generate.mjs was killed by ${result.signal}.`);
  process.exit(1);
}
process.exitCode = result.status ?? 1;
