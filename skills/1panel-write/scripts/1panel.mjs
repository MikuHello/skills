#!/usr/bin/env node
/**
 * The one command this skill runs: the official read-only CLI, with the panel's
 * credentials loaded first.
 *
 *   node 1panel.mjs run containers listContainers
 *   node 1panel.mjs request POST /api/v2/containers/operate --body-json '{"names":["web"],"operation":"restart"}'
 *
 * Arguments are passed through verbatim — every `run`, `actions`, `modules` and
 * `request` form works exactly as it does on the official CLI.
 *
 * Why this exists: the official skill reads `ONEPANEL_BASE_URL` and `ONEPANEL_API_KEY`
 * from the process environment and nothing else, so a key kept in a file had no way in
 * (its own `.gitignore` already excludes `.env`, but no code loads it). Rather than
 * patch that skill — it is not a git checkout, so edits are lost on upgrade — this
 * loader hands the file to Node's own `--env-file` and execs the untouched CLI.
 *
 * Credentials resolve in this order:
 *   1. the environment you already exported (Node's --env-file never overrides it)
 *   2. `$ONEPANEL_ENV_FILE`                    if set — and then it must exist
 *   3. `$ONEPANEL_SKILL_DIR/.env`              if ONEPANEL_SKILL_DIR is set
 *   4. `~/.agents/skills/1panel-skills/.env`
 *   5. `../../1panel-skills/.env` — `../..` from this file is the skills root, so this
 *      finds a sibling checkout as well as the installed copy
 *
 * File format is whatever `--env-file` accepts: `KEY=value`, optional `export`, quotes,
 * `#` comments.
 *
 * Needs Node 20.11+ (`import.meta.dirname`) and Node 20.6+ for `--env-file`.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = import.meta.dirname;
const cli = path.join('dist', 'scripts', 'cli.js');

/** First directory that actually contains the official CLI. */
const skillDir = [
  process.env.ONEPANEL_SKILL_DIR,
  path.join(os.homedir(), '.agents', 'skills', '1panel-skills'),
  path.join(here, '..', '..', '1panel-skills'),
]
  .filter(Boolean)
  .find((dir) => fs.existsSync(path.join(dir, cli)));

if (!skillDir) {
  console.error('Cannot find the official 1panel-skills skill (dist/scripts/cli.js).');
  console.error('Install it first, or point ONEPANEL_SKILL_DIR at its directory.');
  process.exit(1);
}

const explicitEnvFile = process.env.ONEPANEL_ENV_FILE;
if (explicitEnvFile && !fs.existsSync(explicitEnvFile)) {
  console.error(`ONEPANEL_ENV_FILE points at ${explicitEnvFile}, which does not exist.`);
  process.exit(1);
}

// Default location, loaded only when present: a missing .env is not an error, and Node
// would otherwise print a "not found, continuing without it" line on every call.
const envFile = explicitEnvFile ?? path.join(skillDir, '.env');
const envArgs = fs.existsSync(envFile) ? [`--env-file=${envFile}`] : [];

const result = spawnSync(process.execPath, [...envArgs, path.join(skillDir, cli), ...process.argv.slice(2)], {
  stdio: 'inherit',
});
if (result.error) {
  console.error(`Could not run the 1panel CLI (${result.error.message}).`);
  process.exit(1);
}
if (result.signal) {
  console.error(`The 1panel CLI was killed by ${result.signal}.`);
  process.exit(1);
}
process.exitCode = result.status ?? 1;
