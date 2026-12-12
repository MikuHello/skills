#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import {
  buildRequestUrl,
  callPanel,
  fetchPanelVersion,
  readSecretFromSource,
  redactDeep,
  redactSecrets,
  resolveConfig,
} from './lib/client.mjs';
import {
  DEFAULT_BASE_PATH,
  assessEndpoint,
  findTemplateSegments,
  matchSpecEndpoint,
} from './lib/policy.mjs';
import {
  DEFAULT_SPEC_BASE_URL,
  extractCascadeFields,
  formatEndpointDoc,
  formatSearch,
  formatSyncSummary,
  formatTagList,
  loadSpec,
  writeFileAtomic,
} from './lib/spec.mjs';

const USAGE = `Usage: node 1panel.mjs <command> [args] [options]

Commands:
  docs sync                                   Sync panel version & warm os.tmpdir() spec cache + Tag map
  docs list --tag <Tag>                       List endpoints under a Tag (marks [sudo] redline endpoints)
  docs search <keyword> [--limit <n>]         Search endpoints by path, summary, or tag
  docs show <METHOD> <PATH>                   Show exact request schema, enums, cascade flags & nested types
  call <METHOD> <PATH> [options]              Execute a spec-verified regular endpoint (blocks sudo redline)
  sudo <METHOD> <PATH> [options]              Execute a spec-verified security-redline (sudo) endpoint

Options:
  --env-file <path>       Explicit server .env file (isolated from process env)
  --version <v>           Panel version (e.g. v2.6.0); skips live version query
  --spec-file <path>      Local swagger.json file (offline mode)
  --node <id>             Target slave node (?operateNode=<id>)
  --body-json <json>      JSON request body string
  --form <key=val|@file>  Repeatable multipart/form-data field. Small files only (buffered in memory).
  --out <filePath>        Write raw response bytes verbatim to a file (lossless binary downloads)
  --tag <Tag>             Tag filter for \`docs list\`
  --limit <n>             Max results for \`docs search\` (default: 25)
  --dry-run               Preview request, form metadata, and cascade flags without sending HTTP
  -h, --help              Show this help`;

function parseCliArgs(argv) {
  return parseArgs({
    args: argv,
    allowPositionals: true,
    strict: true,
    options: {
      'env-file': { type: 'string' },
      version: { type: 'string' },
      'spec-file': { type: 'string' },
      node: { type: 'string' },
      'body-json': { type: 'string' },
      form: { type: 'string', multiple: true },
      out: { type: 'string' },
      tag: { type: 'string' },
      limit: { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
}

function extractEnvFileArg(argv) {
  let envFile;
  if (!Array.isArray(argv)) return undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (typeof arg !== 'string') continue;
    if (arg === '--') break;
    if (arg === '--env-file') {
      envFile = typeof argv[i + 1] === 'string' ? argv[i + 1] : '';
      i += 1;
    } else if (arg.startsWith('--env-file=')) {
      envFile = arg.slice('--env-file='.length);
    }
  }
  return envFile;
}

function validateBodyJson(raw) {
  if (raw === undefined) return undefined;
  try {
    JSON.parse(raw);
    return raw;
  } catch (err) {
    throw new Error(`Invalid --body-json: malformed JSON (${err.message})`);
  }
}

function parseFormEntries(rawEntries) {
  if (!rawEntries?.length) return undefined;
  const entries = [];
  for (const raw of rawEntries) {
    const eqIdx = raw.indexOf('=');
    const name = eqIdx > 0 ? raw.slice(0, eqIdx) : '';
    if (eqIdx <= 0 || !name.trim()) {
      throw new Error('Invalid --form entry (expected key=value or key=@<filePath> with a non-empty key).');
    }
    const val = raw.slice(eqIdx + 1);
    if (val.startsWith('@')) {
      const rawFilePath = val.slice(1);
      if (!rawFilePath) {
        throw new Error(`Invalid --form file entry for key "${name}" (missing file path after @).`);
      }
      const resolved = path.resolve(rawFilePath);
      let stat;
      try {
        stat = fs.statSync(resolved);
      } catch {
        throw new Error(`Form file not found: ${resolved}`);
      }
      if (!stat.isFile()) {
        throw new Error(`Form file path is not a regular file: ${resolved}`);
      }
      entries.push({ name, filePath: resolved, bytes: stat.size });
    } else {
      entries.push({ name, value: val });
    }
  }
  return entries;
}

function createSpecLoader(values, { resolveActiveConfig, fetchImpl, specBaseUrl, cacheDir }) {
  return async function loadActiveSpec(config) {
    if (values['spec-file']) {
      return loadSpec({
        specFile: values['spec-file'],
        version: values.version,
        cacheDir,
        specBaseUrl,
        fetchImpl,
      });
    }

    let version = values.version;
    if (!version) {
      const activeConfig = config ?? resolveActiveConfig(values['env-file']);
      version = await fetchPanelVersion(activeConfig, { fetchImpl });
    }

    return loadSpec({
      version,
      cacheDir,
      specBaseUrl,
      fetchImpl,
    });
  };
}

export async function runCli(
  argv,
  {
    env = process.env,
    fetchImpl = globalThis.fetch,
    specBaseUrl = DEFAULT_SPEC_BASE_URL,
    cacheDir,
    stdout = (s) => process.stdout.write(s),
    stdoutBytes = stdout,
    stderr = (s) => process.stderr.write(s),
  } = {},
) {
  const activeSecrets = [];
  let secretsResolved = false;
  let parsed;

  const recordSecret = (secret) => {
    if (typeof secret === 'string' && secret.length > 0 && !activeSecrets.includes(secret)) {
      activeSecrets.push(secret);
    }
  };

  const getActiveSecrets = () => {
    if (!secretsResolved) {
      secretsResolved = true;
      const envFile = parsed ? parsed.values['env-file'] : extractEnvFileArg(argv);
      recordSecret(readSecretFromSource({ envFile, env }));
    }
    return activeSecrets;
  };

  const resolveActiveConfig = (envFile) => {
    try {
      return resolveConfig({
        envFile,
        env,
        onSecret: (secret) => {
          recordSecret(secret);
        },
      });
    } finally {
      secretsResolved = true;
    }
  };

  const writeText = (text) => stdout(redactSecrets(text, getActiveSecrets()));
  try {
    parsed = parseCliArgs(argv);
  } catch (err) {
    stderr(`${redactSecrets(err.message, getActiveSecrets())}\n\n${USAGE}\n`);
    return 2;
  }

  const { values, positionals } = parsed;
  if (values.help || positionals.length === 0) {
    stdout(`${USAGE}\n`);
    return 0;
  }

  const [cmd, ...rest] = positionals;
  const loadActiveSpec = createSpecLoader(values, { resolveActiveConfig, fetchImpl, specBaseUrl, cacheDir });

  try {
    if (cmd === 'docs') {
      const [sub, ...subArgs] = rest;
      if (!sub) {
        stderr(`Missing docs subcommand (sync | list | search | show).\n\n${USAGE}\n`);
        return 2;
      }

      if (sub === 'sync') {
        const loaded = await loadActiveSpec();
        writeText(`${formatSyncSummary(loaded)}\n`);
        return 0;
      }

      if (sub === 'list') {
        const tag = values.tag ?? subArgs[0];
        const loaded = await loadActiveSpec();
        writeText(`${formatTagList(loaded.spec, tag)}\n`);
        return 0;
      }

      if (sub === 'search') {
        const keyword = subArgs.join(' ').trim();
        const limit = values.limit !== undefined ? Number(values.limit) : 25;
        if (values.limit !== undefined && (!Number.isSafeInteger(limit) || limit <= 0)) {
          throw new Error(`Invalid --limit "${values.limit}" (expected positive integer).`);
        }
        const loaded = await loadActiveSpec();
        writeText(`${formatSearch(loaded.spec, keyword, { limit })}\n`);
        return 0;
      }

      if (sub === 'show') {
        if (subArgs.length < 2) {
          stderr('Usage: node 1panel.mjs docs show <METHOD> <PATH>\n');
          return 2;
        }
        const [method, rawPath] = subArgs;
        const loaded = await loadActiveSpec();
        writeText(`${formatEndpointDoc(loaded.spec, method, rawPath)}\n`);
        return 0;
      }

      stderr(`${redactSecrets(`Unknown docs subcommand "${sub}".`, getActiveSecrets())} Expected: sync, list, search, show.\n`);
      return 2;
    }

    if (cmd === 'call' || cmd === 'sudo') {
      if (rest.length < 2) {
        stderr(`Usage: node 1panel.mjs ${cmd} <METHOD> <PATH> [--body-json '<JSON>' | --form key=val] [--node <id>]\n`);
        return 2;
      }

      const [method, rawPath] = rest;
      const rawBody = validateBodyJson(values['body-json']);
      const form = parseFormEntries(values.form);
      if (rawBody !== undefined && form) {
        throw new Error('Cannot combine --body-json and --form in the same request.');
      }
      const outPath = values.out !== undefined ? values.out.trim() : undefined;
      if (values.out !== undefined && !outPath) {
        throw new Error('--out requires a non-empty file path.');
      }
      const resolvedOutPath = outPath ? path.resolve(outPath) : undefined;

      const templateSegs = findTemplateSegments(rawPath);
      if (templateSegs.length) {
        throw new Error(
          `Path "${rawPath}" contains unsubstituted template segment(s) (${templateSegs.join(', ')}). ` +
            'Substitute concrete values before executing.',
        );
      }

      const config = resolveActiveConfig(values['env-file']);
      const loaded = await loadActiveSpec(config);
      const match = matchSpecEndpoint(loaded.spec, method, rawPath);
      if (!match) {
        throw new Error(
          `Endpoint not found in 1Panel ${loaded.version} spec: ${String(method).toUpperCase()} ${rawPath}. ` +
            'Run `docs search` or `docs list --tag <Tag>` to verify the exact path.',
        );
      }

      const { risk, sudoReason } = assessEndpoint(match.method, match.specPath, match.concretePath);

      if (cmd === 'call' && risk === 'sudo') {
        throw new Error(
          `Blocked by security redline: ${match.method} ${match.specPath} is classified as 'sudo' (${sudoReason}). ` +
            'Explain the impact to the user, obtain explicit confirmation, and re-run with `sudo`.',
        );
      }

      if (cmd === 'sudo' && risk !== 'sudo') {
        throw new Error(
          `Refused: ${match.method} ${match.specPath} is classified as '${risk}', not 'sudo'. ` +
            'Use `call` instead.',
        );
      }

      const basePath = loaded.spec.basePath || DEFAULT_BASE_PATH;
      const runtimePath = match.query ? `${match.concretePath}?${match.query}` : match.concretePath;

      if (values['dry-run']) {
        const resolvedUrl = buildRequestUrl(config.baseUrl, runtimePath, {
          node: values.node,
          basePath,
        });
        const formPreview = form?.map((entry) =>
          entry.filePath !== undefined
            ? { name: entry.name, file: entry.filePath, bytes: entry.bytes }
            : { name: entry.name, value: entry.value },
        );
        const preview = {
          dryRun: true,
          command: cmd,
          method: match.method,
          url: resolvedUrl,
          specPath: match.specPath,
          specVersion: loaded.version,
          tier: risk,
          ...(sudoReason ? { sudoReason } : {}),
          ...(values.node ? { node: values.node } : {}),
          ...(Object.keys(match.pathParams).length ? { pathParams: match.pathParams } : {}),
          ...(rawBody !== undefined ? { body: JSON.parse(rawBody) } : {}),
          ...(formPreview ? { form: formPreview } : {}),
          ...(resolvedOutPath ? { out: resolvedOutPath } : {}),
          cascadeFields: extractCascadeFields(loaded.spec, match),
        };
        const redactedPreview = redactDeep(preview, getActiveSecrets());
        writeText(`${JSON.stringify(redactedPreview, null, 2)}\n`);
        return 0;
      }

      const response = await callPanel({
        config,
        method: match.method,
        path: runtimePath,
        rawBody,
        form,
        node: values.node,
        basePath,
        fetchImpl,
      });

      if (resolvedOutPath) {
        writeFileAtomic(resolvedOutPath, response.buffer);
        writeText(`Saved ${response.buffer.length} bytes to ${resolvedOutPath}\n`);
        return 0;
      }

      if (response.isBinary) {
        stdoutBytes(response.buffer);
        return 0;
      }

      const outputText =
        typeof response.data === 'string'
          ? `${response.data}${response.data.endsWith('\n') ? '' : '\n'}`
          : `${JSON.stringify(response.data, null, 2)}\n`;
      writeText(outputText);
      return 0;
    }

    stderr(`${redactSecrets(`Unknown command "${cmd}".`, getActiveSecrets())}\n\n${USAGE}\n`);
    return 2;
  } catch (err) {
    stderr(`Error: ${redactSecrets(err.message, getActiveSecrets())}\n`);
    return 1;
  }
}

function isDirectInvocation() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isDirectInvocation()) {
  const code = await runCli(process.argv.slice(2));
  process.exitCode = code;
}
