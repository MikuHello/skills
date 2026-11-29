#!/usr/bin/env node
/**
 * Regenerate the mutation reference from a 1Panel swagger spec.
 *
 *   node generate.mjs <swagger.json> [--version=<x.y.z>] [--out=<path>] [--no-registry]
 *
 * Or let fetch.mjs do both steps — it pulls the spec for a version straight from
 * the release tag (that file is the one compiled into the panel binary) and calls
 * this script:
 *
 *   node fetch.mjs v<x.y.z>
 *
 * No dependencies. The output is derived, never hand-written: every field name,
 * required flag and enum comes from the spec.
 *
 * One index file plus one file per module. A write touches a single module, so it should
 * read a single module: `mutations-websites.md` is ~150 lines where the combined table
 * would be ~570, and the spec asks for small, focused reference files.
 *
 * versions.json records `<version>: <shapes digest>` for every version this has been
 * run for, so a later session can tell whether the shipped reference covers the panel's
 * version without downloading anything.
 *
 * Needs Node 20.11+ (`import.meta.dirname`).
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const USAGE = `usage: node generate.mjs <swagger.json> [--version=<x.y.z>] [--out=<path>] [--no-registry]

  <swagger.json>    the spec to read — core/cmd/server/docs/swagger.json from a release tag
  --version=<v>     panel version this spec belongs to; recorded in the header and versions.json
  --out=<path>      where to write the index; per-module files are written beside it
  --no-registry     do not record this version (a live session regenerating to /tmp)`;

let parsed;
try {
  parsed = parseArgs({
    args: process.argv.slice(2),
    allowPositionals: true,
    strict: true,
    options: {
      version: { type: 'string' },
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

/** `2.5.1`, `v2.5.1`, `v2.5.1-rc1` → `v`-prefixed; anything else is not a version. */
function normalizeVersion(raw) {
  const bare = raw.replace(/^v/i, '');
  return /^\d+\.\d+(\.\d+)?([-+][\w.]+)?$/.test(bare) ? `v${bare}` : null;
}

const version = values.version === undefined ? null : normalizeVersion(values.version);
if (values.version !== undefined && !version) {
  console.error(`--version=${values.version} is not a panel version (expected x.y.z)`);
  process.exit(2);
}

const spec = JSON.parse(fs.readFileSync(positionals[0], 'utf8'));
const here = import.meta.dirname;
const referenceDir = path.join(here, '..', 'references');
const out = path.resolve(values.out ?? path.join(referenceDir, 'mutations.md'));

/** Bump when ENDPOINTS or the signature code changes: the algorithm changed, so every digest must. */
const GENERATOR = 2;

/** module, method, path, reservedMutations id */
const ENDPOINTS = [
  ['monitoring', 'POST', '/hosts/monitor/setting/update', 'updateMonitorSetting'],
  ['monitoring', 'POST', '/hosts/monitor/clean', 'cleanMonitorData'],
  ['websites', 'POST', '/websites', 'createWebsite'],
  ['websites', 'POST', '/websites/update', 'updateWebsite'],
  ['websites', 'POST', '/websites/operate', 'operateWebsite'],
  ['websites', 'POST', '/websites/del', 'deleteWebsite'],
  ['websites', 'POST', '/websites/:id/https', 'updateHttpsConfig'],
  ['websites', 'POST', '/websites/ssl/update', 'updateCertificate'],
  ['apps', 'POST', '/apps/install', 'installApp'],
  ['apps', 'POST', '/apps/installed/op', 'operateInstalledApp'],
  ['apps', 'POST', '/apps/installed/params/update', 'updateAppInstallParams'],
  ['containers', 'POST', '/containers', 'createContainer'],
  ['containers', 'POST', '/containers/update', 'updateContainer'],
  ['containers', 'POST', '/containers/operate', 'operateContainer'],
  ['logs', 'POST', '/core/logs/clean', 'cleanLogs'],
  ['cronjobs', 'POST', '/cronjobs', 'createCronjob'],
  ['cronjobs', 'POST', '/cronjobs/update', 'updateCronjob'],
  ['cronjobs', 'POST', '/cronjobs/status', 'updateCronjobStatus'],
  ['cronjobs', 'POST', '/cronjobs/handle', 'handleCronjobOnce'],
  ['nodes', 'POST', '/core/licenses/bind/free', 'changeBind'],
];

const DESTRUCTIVE = /^(delete|forceDelete|deleteDB|deleteBackup|deleteImage|remove|clean)/;

function bodyRef(method, p) {
  const op = spec.paths?.[p]?.[method.toLowerCase()];
  const ref = op?.parameters?.find((x) => x.in === 'body')?.schema?.$ref;
  return { op, ref: ref?.split('/').pop() };
}

/**
 * Canonical text form of a schema node. Referenced definitions are expanded in place, so
 * a field added three structs deep moves the digest exactly like one added to the body —
 * otherwise the gate would call two different shapes "identical". `seen` stops the
 * self-referencing trees that real specs contain.
 */
function canonical(v, seen = new Set()) {
  if (!v) return '?';
  if (v.$ref) {
    const name = v.$ref.split('/').pop();
    const def = spec.definitions?.[name];
    if (!def) return `${name}()`;
    if (seen.has(name)) return `${name}(cycle)`;
    return `${name}${canonicalBody(def, new Set(seen).add(name))}`;
  }
  if (v.type === 'array') return `array<${canonical(v.items, seen)}>`;
  return `${v.type ?? '?'}${v.enum ? `=${JSON.stringify([...v.enum].sort())}` : ''}`;
}

function canonicalBody(def, seen = new Set()) {
  const fields = Object.entries(def.properties ?? {})
    .map(([k, v]) => `${k}:${canonical(v, seen)}`)
    .sort();
  return `[req=${[...(def.required ?? [])].sort().join('|')}]{${fields.join(',')}}`;
}

/** Stable text signature of one endpoint's request shape, for drift detection. */
function signature(method, p) {
  const { op, ref } = bodyRef(method, p);
  if (!op) return 'MISSING';
  if (!ref) return 'no-body';
  const def = spec.definitions?.[ref];
  if (!def) return `ref-without-def(${ref})`;
  return `${method} ${ref}${canonicalBody(def)}`;
}

const fingerprint = `sha256:${createHash('sha256')
  .update(`generator ${GENERATOR}\n`)
  .update(ENDPOINTS.map(([, method, p]) => signature(method, p)).join('\n'))
  .digest('hex')}`;

/** Display form of a schema node; registers every definition it names into `nested`. */
function makeTypeOf(nested) {
  return function typeOf(v) {
    if (!v) return '?';
    if (v.$ref) {
      const name = v.$ref.split('/').pop();
      if (!nested.has(name)) nested.set(name, spec.definitions?.[name]);
      return name;
    }
    if (v.type === 'array') return `array<${typeOf(v.items)}>`;
    return v.type ?? '?';
  };
}

const LEGEND = [
  '`*` required · `enum=[...]` only accepted values · **cascade** destroys something else',
  'as a side effect and must be decided by the user, never defaulted.',
];

const MODULES = [...new Set(ENDPOINTS.map(([module]) => module))];
const dir = path.dirname(out);
const base = path.basename(out, '.md');
const baseFile = `${base}.md`;
const moduleFile = (module) => `${base}-${module}.md`;

function moduleSection(module) {
  const nested = new Map();
  const bodyRefs = new Set();
  const typeOf = makeTypeOf(nested);
  const lines = [];

  lines.push(`# ${module} — 1Panel mutation shapes`);
  lines.push('');
  lines.push(`> panel ${version ?? '(version not recorded)'} · shapes digest \`${fingerprint}\``);
  lines.push(`> Gate and other modules: [${baseFile}](${baseFile}) — read that before writing.`);
  lines.push('');
  lines.push(...LEGEND);
  lines.push('');

  for (const [moduleName, method, p, id] of ENDPOINTS) {
    if (moduleName !== module) continue;
    const { op, ref } = bodyRef(method, p);
    lines.push(`## ${id}`);
    lines.push('');
    lines.push(`### \`${method} ${spec.basePath ?? '/api/v2'}${p}\``);
    lines.push('');
    if (!op) {
      lines.push('**NOT IN THE SPEC for this version.** Declared by `reservedMutations` but absent, so');
      lines.push('it is not callable here (most likely XPack/Pro only). Do not attempt it and do not');
      lines.push('guess a body.');
      lines.push('');
      continue;
    }
    lines.push(`*${op.summary ?? id}*`);
    lines.push('');
    if (!ref) {
      lines.push('Body: **none**. Send the request without `--body-json`.');
      lines.push('');
      continue;
    }
    const def = spec.definitions?.[ref] ?? {};
    const props = def.properties ?? {};
    const required = def.required ?? [];
    bodyRefs.add(ref);
    lines.push(`Body \`${ref}\`: ${required.length} required of ${Object.keys(props).length} fields.`);
    lines.push('');
    lines.push('| field | type | |');
    lines.push('| --- | --- | --- |');
    for (const [key, value] of Object.entries(props)) {
      const notes = [];
      if (required.includes(key)) notes.push('**required**');
      if (value.enum) notes.push(`enum=\`${JSON.stringify(value.enum)}\``);
      if (DESTRUCTIVE.test(key) && value.type === 'boolean') notes.push('**cascade**');
      lines.push(`| \`${key}\` | \`${typeOf(value)}\` | ${notes.join(' ')} |`);
    }
    lines.push('');
    if (p.includes('/:id/')) {
      lines.push(`> The path uses \`:id\` but the body field is named \`${required[0] ?? '(see table)'}\` —`);
      lines.push('> do not assume they match.');
      lines.push('');
    }
  }

  if (nested.size) {
    lines.push('## Nested structures');
    lines.push('');
    lines.push('Referenced by the bodies above, and by each other.');
    lines.push('');
  }

  // Wave by wave, because rendering one definition can register the next one down. A
  // single pass over a snapshot drops everything past one level of nesting.
  const emitted = new Set();
  for (;;) {
    const wave = [...nested.keys()].filter((name) => !emitted.has(name)).sort((a, b) => a.localeCompare(b));
    if (!wave.length) break;
    for (const name of wave) {
      emitted.add(name);
      const def = nested.get(name);
      if (bodyRefs.has(name) || !def) continue;
      const required = def.required ?? [];
      lines.push(`### ${name}`);
      lines.push('');
      lines.push(
        Object.entries(def.properties ?? {})
          .map(
            ([k, v]) =>
              `\`${k}\`${required.includes(k) ? '*' : ''}: \`${typeOf(v)}\`${v.enum ? ` enum=${JSON.stringify(v.enum)}` : ''}`,
          )
          .join(', '),
      );
      lines.push('');
    }
  }

  return lines;
}

const written = [];
for (const module of MODULES) {
  const lines = moduleSection(module);
  const file = moduleFile(module);
  fs.writeFileSync(path.join(dir, file), lines.join('\n'), 'utf8');
  written.push([file, lines.length]);
}

const index = [];
index.push('# 1Panel mutation request shapes');
index.push('');
index.push('```');
index.push(`panel version : ${version ?? '(not given — pass --version=<x.y.z>)'}`);
index.push(`spec source   : core/cmd/server/docs/swagger.json${version ? ` @ tag ${version}` : ' (local file)'}`);
index.push(`swagger       : ${spec.swagger ?? '?'}   basePath ${spec.basePath ?? '/api/v2'}`);
index.push(`generator     : ${GENERATOR}`);
index.push(`shapes digest : ${fingerprint}`);
index.push('```');
index.push('');
index.push('Generated by `scripts/generate.mjs` from the spec that ships inside the panel. Field');
index.push('names, required flags and enums are read out of that file — never written from memory.');
index.push('Do not hand-edit.');
index.push('');
index.push('Each module below is a separate file carrying this same digest. Read the one for the');
index.push('resource you are about to change, not all of them.');
index.push('');
index.push('## Scope');
index.push('');
index.push('Valid only for the panel version above: it is the request shapes of that specific');
index.push('version. SKILL.md owns the gate that decides when these files may be used; never');
index.push('write from them for a panel reporting a different version, and never from memory.');
index.push('');
index.push('```bash');
index.push('node fetch.mjs <version>                              # fetch that tag + regenerate');
index.push('node generate.mjs <swagger.json> --version=<version>  # from a spec you already have');
index.push('```');
index.push('');
index.push(...LEGEND);
index.push('');
index.push('## Modules');
index.push('');
for (const module of MODULES) {
  const ids = ENDPOINTS.filter(([name]) => name === module).map(([, , , id]) => id);
  index.push(`- [\`${module}\`](${moduleFile(module)}) — ${ids.join(' · ')}`);
}
index.push('');
fs.writeFileSync(out, index.join('\n'), 'utf8');

// Record this version's digest. A version absent here is an unknown shape; one whose
// digest matches the index's is covered by it. --no-registry is for a live session that
// regenerates to a temp path and should not dirty the checkout.
if (!values['no-registry'] && version) {
  const registryPath = path.join(referenceDir, 'versions.json');
  const registry = fs.existsSync(registryPath) ? JSON.parse(fs.readFileSync(registryPath, 'utf8')) : {};
  if (registry[version] !== fingerprint) {
    registry[version] = fingerprint;
    fs.writeFileSync(registryPath, `${JSON.stringify(Object.fromEntries(Object.entries(registry).sort()), null, 2)}\n`, 'utf8');
    console.log(`  registry: versions.json ${version} → ${fingerprint}`);
  }
}

console.log(`wrote ${out}`);
for (const [file, n] of written) console.log(`  + ${file} (${n} lines)`);
console.log(`  version ${version ?? '(none)'} | digest ${fingerprint}`);
