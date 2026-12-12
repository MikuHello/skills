import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  DEFAULT_BASE_PATH,
  HTTP_METHODS,
  assessEndpoint,
  isCascadeField,
  matchSpecEndpoint,
} from './policy.mjs';

export const DEFAULT_SPEC_BASE_URL = 'https://raw.githubusercontent.com/1Panel-dev/1Panel';

const VERSION_PATTERN = /^\d+\.\d+(\.\d+)?([-+][\w.]+)?$/;
const PATH_ID_SEGMENT_PATTERN = /(?:^|\/)(:id|\{id\})(?:\/|$)/;

export function writeFileAtomic(targetPath, data) {
  const dir = path.dirname(targetPath);
  const partPath = `${targetPath}.${randomUUID()}.part`;
  try {
    fs.mkdirSync(dir, { recursive: true });
    if (typeof data === 'string') {
      fs.writeFileSync(partPath, data, 'utf8');
    } else {
      fs.writeFileSync(partPath, data);
    }
    fs.renameSync(partPath, targetPath);
  } catch (err) {
    try {
      fs.unlinkSync(partPath);
    } catch {
    }
    throw err;
  }
}

export function normalizeVersion(raw) {
  if (typeof raw !== 'string') return null;
  const bare = raw.trim().replace(/^v/i, '');
  return VERSION_PATTERN.test(bare) ? `v${bare}` : null;
}

export function getSpecCacheDir(overrideDir) {
  return overrideDir || os.tmpdir();
}

export function getSpecCachePath(version, cacheDir) {
  const normalized = normalizeVersion(version);
  if (!normalized) {
    throw new Error(`Invalid panel version "${version}" (expected x.y.z or vx.y.z).`);
  }
  return path.join(getSpecCacheDir(cacheDir), `1panel-spec-${normalized}.json`);
}

function validateSpecObject(spec, label) {
  if (!spec || typeof spec !== 'object' || !spec.paths || typeof spec.paths !== 'object') {
    throw new Error(`Invalid Swagger spec (${label}): missing "paths" object.`);
  }
  return spec;
}

function decodeJsonPointerRef(ref, prefix) {
  if (typeof ref !== 'string' || !ref.startsWith(prefix)) return null;
  const rawToken = ref.slice(prefix.length);
  if (!rawToken) return null;
  let decoded = rawToken;
  try {
    decoded = decodeURIComponent(rawToken);
  } catch {
  }
  return decoded.replace(/~1/g, '/').replace(/~0/g, '~');
}

function derefParameter(spec, param) {
  if (!param || typeof param !== 'object') return null;
  if (typeof param.$ref === 'string') {
    const name = decodeJsonPointerRef(param.$ref, '#/parameters/');
    if (!name) return param;
    const target = spec?.parameters?.[name];
    return target && typeof target === 'object' ? target : null;
  }
  return param;
}

function resolveSchemaObject(spec, schema, seen = new Set()) {
  if (!schema || typeof schema !== 'object') return null;

  if (typeof schema.$ref === 'string') {
    const name = decodeJsonPointerRef(schema.$ref, '#/definitions/');
    if (!name) return schema;
    if (seen.has(name)) return { properties: {}, required: [] };
    const target = spec?.definitions?.[name];
    if (!target || typeof target !== 'object') return null;
    const nextSeen = new Set(seen);
    nextSeen.add(name);
    return resolveSchemaObject(spec, target, nextSeen);
  }

  if (Array.isArray(schema.allOf)) {
    const properties = {};
    const requiredSet = new Set();
    let type = schema.type;
    let enumValues = schema.enum;

    for (const sub of schema.allOf) {
      const resolved = resolveSchemaObject(spec, sub, seen);
      if (!resolved) continue;
      if (resolved.properties && typeof resolved.properties === 'object') {
        Object.assign(properties, resolved.properties);
      }
      if (Array.isArray(resolved.required)) {
        for (const r of resolved.required) requiredSet.add(r);
      }
      if (!type && resolved.type) type = resolved.type;
      if (!enumValues && resolved.enum) enumValues = resolved.enum;
    }

    if (schema.properties && typeof schema.properties === 'object') {
      Object.assign(properties, schema.properties);
    }
    if (Array.isArray(schema.required)) {
      for (const r of schema.required) requiredSet.add(r);
    }

    return {
      ...schema,
      type,
      ...(enumValues ? { enum: enumValues } : {}),
      properties,
      required: [...requiredSet],
    };
  }

  return {
    ...schema,
    properties: schema.properties && typeof schema.properties === 'object' ? schema.properties : {},
    required: Array.isArray(schema.required) ? [...new Set(schema.required)] : [],
  };
}

function resolveOperationParameters(spec, specPath, operation) {
  const pathParams = Array.isArray(spec?.paths?.[specPath]?.parameters)
    ? spec.paths[specPath].parameters
    : [];
  const opParams = Array.isArray(operation?.parameters) ? operation.parameters : [];
  const merged = new Map();
  let anonymousIndex = 0;

  for (const raw of [...pathParams, ...opParams]) {
    const param = derefParameter(spec, raw);
    if (!param) continue;
    const key =
      param.in !== undefined && param.name !== undefined
        ? `${param.in}\0${param.name}`
        : `__anon_${anonymousIndex++}`;
    merged.set(key, param);
  }

  return [...merged.values()];
}

function resolveBodySchema(spec, params) {
  const bodyParam = params.findLast((p) => p.in === 'body');
  if (!bodyParam) return null;
  const ref = decodeJsonPointerRef(bodyParam.schema?.$ref, '#/definitions/');
  const def = resolveSchemaObject(spec, bodyParam.schema);
  const props = def?.properties ?? {};
  const cascadeFields = Object.entries(props)
    .filter(([key, value]) => isCascadeField(key, value))
    .map(([key]) => key);
  return {
    bodyParam,
    ref,
    def,
    props,
    required: def?.required ?? [],
    cascadeFields,
  };
}

export async function loadSpec({
  version,
  specFile,
  cacheDir,
  specBaseUrl = DEFAULT_SPEC_BASE_URL,
  fetchImpl = globalThis.fetch,
  timeoutMs = 30_000,
} = {}) {
  if (specFile) {
    const resolved = path.resolve(specFile);
    if (!fs.existsSync(resolved)) {
      throw new Error(`Spec file not found: ${resolved}`);
    }
    let spec;
    try {
      spec = JSON.parse(fs.readFileSync(resolved, 'utf8'));
    } catch (err) {
      throw new Error(`Could not parse spec file ${resolved}: ${err.message}`);
    }
    validateSpecObject(spec, resolved);
    const normalized = version ? normalizeVersion(version) : null;
    if (version && !normalized) {
      throw new Error(`Invalid panel version "${version}" (expected x.y.z or vx.y.z).`);
    }
    return {
      spec,
      source: 'local file',
      version: normalized ?? (spec.info?.version || 'local'),
      specPath: resolved,
    };
  }

  const normalized = normalizeVersion(version);
  if (!normalized) {
    throw new Error(
      `Invalid or missing panel version "${version ?? ''}" (expected x.y.z, or pass --spec-file <path>).`,
    );
  }

  const dir = getSpecCacheDir(cacheDir);
  const cachePath = getSpecCachePath(normalized, dir);

  if (fs.existsSync(cachePath)) {
    try {
      const cached = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
      validateSpecObject(cached, cachePath);
      return {
        spec: cached,
        source: 'cached',
        version: normalized,
        specPath: cachePath,
      };
    } catch {
    }
  }

  const bare = normalized.slice(1);
  const candidates = [normalized, bare];
  const base = specBaseUrl.replace(/\/+$/, '');

  for (const candidate of candidates) {
    const url = `${base}/${candidate}/core/cmd/server/docs/swagger.json`;
    let res;
    try {
      res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      throw new Error(
        `Network error fetching 1Panel ${normalized} spec from ${url}: ${err.message}. ` +
          'Check connectivity or pass --spec-file <local-swagger.json>.',
      );
    }

    if (res.ok) {
      const text = await res.text();
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch (err) {
        throw new Error(`Downloaded spec for ${candidate} is not valid JSON: ${err.message}`);
      }
      validateSpecObject(parsed, url);
      writeFileAtomic(cachePath, text);
      return {
        spec: parsed,
        source: 'downloaded',
        version: normalized,
        specPath: cachePath,
      };
    }

    if (res.status !== 404) {
      const hint =
        res.status === 403 || res.status === 429
          ? 'Rate limited by GitHub (403/429); retry later or pass --spec-file <path>.'
          : `Upstream server error (${res.status}); retry later or pass --spec-file <path>.`;
      throw new Error(`Failed to download spec for ${candidate} (HTTP ${res.status}). ${hint}`);
    }
  }

  throw new Error(
    `No swagger.json found on GitHub for tag ${candidates.join(' or ')} (HTTP 404). ` +
      'Provide a local spec with --spec-file <swagger.json>.',
  );
}

export function listAllEndpoints(spec) {
  const items = [];
  for (const [specPath, methodsObj] of Object.entries(spec?.paths ?? {})) {
    if (!methodsObj || typeof methodsObj !== 'object') continue;
    for (const [method, operation] of Object.entries(methodsObj)) {
      if (!operation || typeof operation !== 'object' || Array.isArray(operation)) continue;
      const m = method.toUpperCase();
      if (!HTTP_METHODS.has(m)) continue;
      items.push({
        method: m,
        specPath,
        operation,
        risk: assessEndpoint(m, specPath).risk,
        tags: Array.isArray(operation.tags) && operation.tags.length ? operation.tags : ['(untagged)'],
        summary: operation.summary || operation.description || '',
        xpack: specPath.includes('/xpack/'),
      });
    }
  }
  items.sort((a, b) => a.specPath.localeCompare(b.specPath) || a.method.localeCompare(b.method));
  return items;
}

function buildTagCounts(items) {
  const counts = new Map();
  for (const item of items) {
    for (const tag of item.tags) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export function getTagDirectory(spec) {
  const items = listAllEndpoints(spec);
  return { totalEndpoints: items.length, tags: buildTagCounts(items) };
}

export function formatSyncSummary({ spec, version, source, specPath }) {
  const { totalEndpoints, tags } = getTagDirectory(spec);
  const tagLine = tags.map(([name, count]) => `${name}(${count})`).join(', ');
  return [
    `Panel version : ${version}`,
    `Spec status   : ${source} (${totalEndpoints} endpoints)`,
    `Spec path     : ${specPath}`,
    `Tags (${tags.length})     : ${tagLine}`,
  ].join('\n');
}

function formatEndpointLine(item, { includeTags = false } = {}) {
  const riskPrefix = item.risk === 'sudo' ? '[sudo] ' : '';
  const summaryPart = item.summary ? ` — ${item.summary}` : '';
  const tagsPart = includeTags ? ` [${item.tags.join(', ')}]` : '';
  const xpackSuffix = item.xpack ? ' [xpack]' : '';
  return `${riskPrefix}${item.method} ${item.specPath}${summaryPart}${tagsPart}${xpackSuffix}`;
}

export function formatTagList(spec, requestedTag) {
  const query = String(requestedTag || '').trim();
  if (!query) {
    throw new Error('Tag name is required (e.g. docs list --tag Website).');
  }
  const allItems = listAllEndpoints(spec);
  const tags = buildTagCounts(allItems);
  const exact = tags.find(([name]) => name.toLowerCase() === query.toLowerCase());
  if (!exact) {
    const available = tags.map(([name, count]) => `${name}(${count})`).join(', ');
    throw new Error(`Tag "${query}" not found in spec.\nAvailable tags: ${available}`);
  }
  const [matchedTag] = exact;
  const items = allItems.filter((item) =>
    item.tags.some((t) => t.toLowerCase() === matchedTag.toLowerCase()),
  );
  const lines = [`Tag: ${matchedTag} (${items.length} endpoints)`];
  for (const item of items) {
    lines.push(formatEndpointLine(item));
  }
  return lines.join('\n');
}

export function formatSearch(spec, keyword, { limit = 25 } = {}) {
  const q = String(keyword || '').trim().toLowerCase();
  if (!q) {
    throw new Error('Search keyword is required (e.g. docs search website).');
  }
  const maxItems = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 25;
  const matches = listAllEndpoints(spec).filter((item) => {
    const haystack = `${item.specPath} ${item.summary} ${item.tags.join(' ')}`.toLowerCase();
    return haystack.includes(q);
  });
  const shown = matches.slice(0, maxItems);
  const lines = [`Search "${keyword}": showing ${shown.length} of ${matches.length} matches`];
  for (const item of shown) {
    lines.push(formatEndpointLine(item, { includeTags: true }));
  }
  return lines.join('\n');
}

function makeTypeOf(spec, nested) {
  return function typeOf(v) {
    if (!v) return '?';
    if (v.$ref) {
      const name = decodeJsonPointerRef(v.$ref, '#/definitions/');
      if (!name) return v.$ref;
      if (!nested.has(name)) nested.set(name, spec.definitions?.[name]);
      return name;
    }
    if (Array.isArray(v.allOf) && v.allOf.length) {
      const parts = v.allOf.map((sub) => typeOf(sub)).filter((t) => t && t !== '?');
      return parts.length ? parts.join(' & ') : 'object';
    }
    if (v.type === 'array') return `array<${typeOf(v.items)}>`;
    if (v.type === 'object' && v.additionalProperties) {
      return `map<string,${typeOf(v.additionalProperties)}>`;
    }
    return v.type ?? '?';
  };
}

export function extractCascadeFields(spec, match) {
  if (!match) return [];
  const params = resolveOperationParameters(spec, match.specPath, match.operation);
  return resolveBodySchema(spec, params)?.cascadeFields ?? [];
}

export function formatEndpointDoc(spec, method, rawPath) {
  const match = matchSpecEndpoint(spec, method, rawPath);
  if (!match) {
    throw new Error(`Endpoint not found in spec: ${String(method).toUpperCase()} ${rawPath}`);
  }

  const basePath = spec.basePath || DEFAULT_BASE_PATH;
  const fullPath = `${basePath.replace(/\/+$/, '')}${match.specPath}`;
  const op = match.operation;
  const { risk, sudoReason } = assessEndpoint(match.method, match.specPath, match.concretePath);
  const tags = Array.isArray(op.tags) && op.tags.length ? op.tags.join(', ') : '(untagged)';

  const lines = [
    `# ${match.method} ${fullPath}`,
    '',
    `- Tier    : ${risk}${match.specPath.includes('/xpack/') ? ' [xpack]' : ''}`,
    `- Tags    : ${tags}`,
  ];
  if (op.summary) lines.push(`- Summary : ${op.summary}`);
  if (op.description && op.description !== op.summary) lines.push(`- Details : ${op.description}`);

  if (sudoReason) {
    lines.push('');
    lines.push(`> [!WARNING] Security redline (\`sudo\`): ${sudoReason}.`);
    lines.push('> `call` refuses this endpoint. Explain impact to the user and obtain explicit confirmation before running `sudo`.');
  }

  const params = resolveOperationParameters(spec, match.specPath, op);
  const nonBodyParams = params.filter((p) => p.in !== 'body');
  const hasFormData = nonBodyParams.some((p) => p.in === 'formData');
  if (nonBodyParams.length) {
    lines.push('');
    lines.push('## Parameters');
    lines.push('');
    lines.push('| name | in | type | notes |');
    lines.push('| --- | --- | --- | --- |');
    for (const p of nonBodyParams) {
      const notes = [];
      if (p.required) notes.push('**required**');
      if (p.enum) notes.push(`enum=${JSON.stringify(p.enum)}`);
      if (p.description) notes.push(p.description.replace(/\r?\n/g, ' '));
      lines.push(`| \`${p.name}\` | \`${p.in}\` | \`${p.type ?? '?'}\` | ${notes.join(' ')} |`);
    }
  }

  const body = resolveBodySchema(spec, params);
  const nested = new Map();
  const bodyRefs = new Set();
  const typeOf = makeTypeOf(spec, nested);

  lines.push('');
  if (!body) {
    if (hasFormData) {
      const consumes = Array.isArray(op.consumes) && op.consumes.length ? op.consumes.join(', ') : 'multipart/form-data';
      lines.push(`Body: \`${consumes}\` (see \`formData\` parameters above).`);
    } else {
      lines.push('Body: **none**.');
    }
  } else {
    const { bodyParam, ref, def, props, required, cascadeFields } = body;
    if (ref) bodyRefs.add(ref);

    const bodyRequirement = bodyParam.required ? 'required' : 'optional';
    const fieldCount = Object.keys(props).length;
    if (ref && !def) {
      lines.push(`Body \`${ref}\` (${bodyRequirement}): definition not found in spec.`);
    } else if (fieldCount === 0) {
      const schemaType = typeOf(def ?? bodyParam.schema);
      const label =
        ref && schemaType !== 'object' && schemaType !== '?' ? `${ref} (${schemaType})` : (ref ?? schemaType);
      lines.push(`Body \`${label}\` (${bodyRequirement}): no properties listed.`);
    } else {
      const cascadeSet = new Set(cascadeFields);
      lines.push(
        `Body \`${ref ?? 'inline'}\` (${bodyRequirement}): ${required.length} required of ${fieldCount} fields.`,
      );
      lines.push('');
      lines.push('| field | type | notes |');
      lines.push('| --- | --- | --- |');
      for (const [key, value] of Object.entries(props)) {
        const notes = [];
        if (required.includes(key)) notes.push('**required**');
        if (value.enum) notes.push(`enum=${JSON.stringify(value.enum)}`);
        if (cascadeSet.has(key)) notes.push('**cascade**');
        lines.push(`| \`${key}\` | \`${typeOf(value)}\` | ${notes.join(' ')} |`);
      }
    }

    const idMatch = match.specPath.match(PATH_ID_SEGMENT_PATTERN);
    if (idMatch && fieldCount > 0 && !Object.prototype.hasOwnProperty.call(props, 'id')) {
      const hintField = required[0] ?? Object.keys(props)[0];
      lines.push('');
      lines.push(
        `> Note: path uses \`${idMatch[1]}\` while body has no \`id\` field (uses \`${hintField}\` — verify exact body field name).`,
      );
    }

    if (cascadeFields.length) {
      lines.push('');
      lines.push(
        `> Cascade cleanup flags: ${cascadeFields.map((f) => `\`${f}\``).join(', ')} — destroys associated resources when true. Confirm each with the user if not already specified.`,
      );
    }
  }

  const emitted = new Set();
  const nestedLines = [];
  for (;;) {
    const wave = [...nested.keys()].filter((name) => !emitted.has(name)).sort((a, b) => a.localeCompare(b));
    if (!wave.length) break;
    for (const name of wave) {
      emitted.add(name);
      const rawDef = nested.get(name);
      if (bodyRefs.has(name) || !rawDef) continue;
      const def = resolveSchemaObject(spec, rawDef, new Set([name]));
      if (!def) continue;
      const req = def.required ?? [];
      const entries = Object.entries(def.properties ?? {});
      nestedLines.push(`### ${name}`);
      nestedLines.push('');
      if (entries.length) {
        nestedLines.push(
          entries
            .map(
              ([k, v]) =>
                `\`${k}\`${req.includes(k) ? '*' : ''}: \`${typeOf(v)}\`${v.enum ? ` enum=${JSON.stringify(v.enum)}` : ''}`,
            )
            .join(', '),
        );
      } else {
        const resolvedType = typeOf(def);
        const enumSuffix = def.enum ? ` enum=${JSON.stringify(def.enum)}` : '';
        nestedLines.push(`\`${resolvedType === '?' ? 'object' : resolvedType}\`${enumSuffix}`);
      }
      nestedLines.push('');
    }
  }

  if (nestedLines.length) {
    lines.push('');
    lines.push('## Nested definitions');
    lines.push('');
    lines.push(...nestedLines);
  }

  return lines.join('\n').trimEnd();
}
