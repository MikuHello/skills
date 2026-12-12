import { createHash } from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';

import { DEFAULT_BASE_PATH, splitPathAndQuery, toApiPath } from './policy.mjs';
import { normalizeVersion } from './spec.mjs';

export const DEFAULT_TIMEOUT_MS = 30_000;

const DOUBLE_QUOTE_ESCAPES = {
  n: '\n',
  r: '\r',
  t: '\t',
  '"': '"',
  '\\': '\\',
};

const HEADER_TOKEN_PATTERN =
  /((?:"|')?1Panel-Token(?:"|')?\s*[:=]\s*(?:"|')?)(?!\[REDACTED\](?:[\s,;'"}\]]|$))([^\s,;'"}\]]+)/gi;
const TEXT_CONTENT_TYPE_PATTERN =
  /^(?:text\/|application\/(?:(?:[\w.+-]+\+)?json|(?:[\w.+-]+\+)?xml|javascript|x-javascript|x-www-form-urlencoded))\b/i;
const JSON_CONTENT_TYPE_PATTERN = /^application\/(?:[\w.+-]+\+)?json\b/i;

function hasBinaryBytes(buf) {
  const len = Math.min(buf.length, 8192);
  for (let i = 0; i < len; i++) {
    if (buf[i] === 0) return true;
  }
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buf);
    return false;
  } catch {
    return true;
  }
}

export function redactSecrets(text, secrets = []) {
  let out = String(text ?? '');
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.length > 0) {
      out = out.split(secret).join('[REDACTED]');
    }
  }
  return out.replace(HEADER_TOKEN_PATTERN, '$1[REDACTED]');
}

export function redactDeep(value, secrets = []) {
  if (typeof value === 'string') return redactSecrets(value, secrets);
  if (Array.isArray(value)) return value.map((item) => redactDeep(item, secrets));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      const safeKey = redactSecrets(k, secrets);
      out[safeKey] = k.toLowerCase() === '1panel-token' ? '[REDACTED]' : redactDeep(v, secrets);
    }
    return out;
  }
  return value;
}

export function parseEnvFile(content) {
  const result = {};
  const lines = String(content || '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/);

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const line = trimmed.replace(/^export\s+/, '');
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;

    const key = line.slice(0, eqIndex).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

    let val = line.slice(eqIndex + 1).trim();
    if (val.startsWith('"')) {
      const endQuote = findClosingDoubleQuote(val);
      const inner = endQuote === -1 ? val.slice(1) : val.slice(1, endQuote);
      val = inner.replace(/\\([ntr"\\])/g, (_, ch) => DOUBLE_QUOTE_ESCAPES[ch]);
    } else if (val.startsWith("'")) {
      const endQuote = val.indexOf("'", 1);
      val = endQuote === -1 ? val.slice(1) : val.slice(1, endQuote);
    } else {
      const commentIdx = val.search(/\s+#/);
      if (commentIdx !== -1) val = val.slice(0, commentIdx).trim();
    }

    result[key] = val;
  }
  return result;
}

function findClosingDoubleQuote(str) {
  for (let i = 1; i < str.length; i++) {
    if (str[i] === '\\') {
      i += 1;
      continue;
    }
    if (str[i] === '"') return i;
  }
  return -1;
}

function loadEnvFileStrict(filePath, label) {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`${label} does not exist: ${resolved}`);
  }
  return parseEnvFile(fs.readFileSync(resolved, 'utf8'));
}

function loadConfigSource({ envFile, env = process.env } = {}) {
  const procEnv = env && typeof env === 'object' ? env : {};
  if (envFile !== undefined) {
    const trimmed = String(envFile).trim();
    if (!trimmed) {
      throw new Error('--env-file requires a non-empty file path.');
    }
    return loadEnvFileStrict(trimmed, '--env-file');
  }
  if (
    Object.prototype.hasOwnProperty.call(procEnv, 'ONEPANEL_ENV_FILE') &&
    procEnv.ONEPANEL_ENV_FILE !== undefined
  ) {
    const trimmed = String(procEnv.ONEPANEL_ENV_FILE).trim();
    if (!trimmed) {
      throw new Error('ONEPANEL_ENV_FILE is set but empty. Provide a valid .env file path or unset it.');
    }
    return loadEnvFileStrict(trimmed, 'ONEPANEL_ENV_FILE');
  }
  return procEnv;
}

export function readSecretFromSource({ envFile, env = process.env } = {}) {
  try {
    const source = loadConfigSource({ envFile, env });
    const val = source?.ONEPANEL_API_KEY;
    const trimmed = typeof val === 'string' ? val.trim() : '';
    return trimmed || null;
  } catch {
    return null;
  }
}

export function resolveConfig({ envFile, env = process.env, onSecret } = {}) {
  const source = loadConfigSource({ envFile, env });

  const pick = (key) => {
    const val = source[key];
    return val !== undefined && val !== '' ? val : undefined;
  };

  const rawBaseUrl = (pick('ONEPANEL_BASE_URL') ?? '').trim();
  const apiKey = (pick('ONEPANEL_API_KEY') ?? '').trim();
  if (onSecret) onSecret(apiKey || null);

  const missing = [];
  if (!rawBaseUrl) missing.push('ONEPANEL_BASE_URL');
  if (!apiKey) missing.push('ONEPANEL_API_KEY');
  if (missing.length) {
    throw new Error(
      `Missing credentials (${missing.join(', ')}). Pass --env-file <path>, set ONEPANEL_ENV_FILE, or set ONEPANEL_BASE_URL and ONEPANEL_API_KEY.`,
    );
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(rawBaseUrl);
  } catch {
    throw new Error(`Invalid ONEPANEL_BASE_URL: "${rawBaseUrl}" (expected http:// or https:// URL).`);
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error(`Invalid ONEPANEL_BASE_URL protocol "${parsedUrl.protocol}" (expected http: or https:).`);
  }
  const baseUrl = rawBaseUrl.replace(/\/+$/, '');

  const rawTimeout = pick('ONEPANEL_TIMEOUT_MS');
  const parsedTimeout = rawTimeout !== undefined ? Number(rawTimeout) : DEFAULT_TIMEOUT_MS;
  const timeoutMs = Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? parsedTimeout : DEFAULT_TIMEOUT_MS;

  const rawSkipTls = String(pick('ONEPANEL_SKIP_TLS_VERIFY') ?? '').trim().toLowerCase();
  const skipTlsVerify = rawSkipTls === 'true' || rawSkipTls === '1';

  return { baseUrl, apiKey, timeoutMs, skipTlsVerify };
}

export function signRequest(apiKey, timestampSeconds) {
  const ts = String(timestampSeconds ?? Math.floor(Date.now() / 1000));
  const token = createHash('md5').update(`1panel${apiKey}${ts}`).digest('hex');
  return {
    '1Panel-Timestamp': ts,
    '1Panel-Token': token,
  };
}

export function buildRequestUrl(baseUrl, rawPath, { node, basePath = DEFAULT_BASE_PATH } = {}) {
  const cleanBase = String(baseUrl || '').replace(/\/+$/, '');
  const baseObj = new URL(cleanBase);
  const { pathname, query } = splitPathAndQuery(rawPath);
  const apiPath = toApiPath(pathname, basePath);
  const basePrefix = baseObj.pathname === '/' ? '' : baseObj.pathname.replace(/\/+$/, '');
  const expectedPathname = `${basePrefix}${apiPath}`;

  const url = new URL(`${baseObj.origin}${expectedPathname}`);
  if (url.origin !== baseObj.origin || url.pathname !== expectedPathname) {
    throw new Error(`Refused request URL: path normalization altered origin or pathname (${rawPath}).`);
  }

  if (query) {
    const incoming = new URLSearchParams(query);
    for (const [k, v] of incoming.entries()) {
      url.searchParams.append(k, v);
    }
  }
  if (node !== undefined && node !== null && String(node).trim() !== '') {
    url.searchParams.set('operateNode', String(node).trim());
  }

  if (url.origin !== baseObj.origin || url.pathname !== expectedPathname) {
    throw new Error(`Refused request URL: query assembly altered origin or pathname (${rawPath}).`);
  }
  return url.toString();
}

function sendScopedInsecureHttps({ url, method, headers, body, timeoutMs, httpsRequestImpl }) {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(url);
    const reqHeaders = { ...headers };
    if (body !== undefined && reqHeaders['Content-Length'] === undefined) {
      reqHeaders['Content-Length'] = Buffer.isBuffer(body) ? body.length : Buffer.byteLength(body, 'utf8');
    }

    const req = httpsRequestImpl(
      urlObj,
      {
        method,
        headers: reqHeaders,
        rejectUnauthorized: false,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        res.on('end', () => {
          const status = res.statusCode ?? 0;
          const loc = res.headers?.location;
          const ct = res.headers?.['content-type'];
          const cd = res.headers?.['content-disposition'];
          resolve({
            ok: status >= 200 && status < 300,
            status,
            statusText: res.statusMessage || '',
            buffer: Buffer.concat(chunks),
            contentType: Array.isArray(ct) ? ct[0] : String(ct || ''),
            contentDisposition: Array.isArray(cd) ? cd[0] : String(cd || ''),
            location: Array.isArray(loc) ? loc[0] : String(loc || ''),
          });
        });
        res.on('error', reject);
      },
    );

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`Request timed out after ${timeoutMs}ms`));
    });
    req.on('error', reject);
    if (body !== undefined) {
      if (Buffer.isBuffer(body)) {
        req.write(body);
      } else {
        req.write(body, 'utf8');
      }
    }
    req.end();
  });
}

async function dispatchHttpRequest({
  url,
  method,
  headers,
  body,
  timeoutMs,
  skipTlsVerify,
  fetchImpl,
  httpsRequestImpl,
}) {
  if (skipTlsVerify && url.startsWith('https:')) {
    return sendScopedInsecureHttps({ url, method, headers, body, timeoutMs, httpsRequestImpl });
  }
  const res = await fetchImpl(url, {
    method,
    headers,
    body,
    redirect: 'manual',
    signal: AbortSignal.timeout(timeoutMs),
  });
  const buffer =
    typeof res.arrayBuffer === 'function'
      ? Buffer.from(await res.arrayBuffer())
      : Buffer.from(await res.text(), 'utf8');
  return {
    ok: res.ok,
    status: res.status,
    statusText: res.statusText || '',
    buffer,
    contentType: res.headers?.get?.('content-type') ?? '',
    contentDisposition: res.headers?.get?.('content-disposition') ?? '',
    location: res.headers?.get?.('location') ?? '',
  };
}

export async function callPanel({
  config,
  method,
  path: rawPath,
  body,
  rawBody,
  form,
  node,
  basePath = DEFAULT_BASE_PATH,
  fetchImpl = globalThis.fetch,
  httpsRequestImpl = https.request,
}) {
  const hasForm = Array.isArray(form) && form.length > 0;
  const hasBody = body !== undefined;
  const hasRawBody = rawBody !== undefined;
  if (Number(hasForm) + Number(hasBody) + Number(hasRawBody) > 1) {
    throw new Error('Cannot combine body, rawBody, and multipart form fields in the same request.');
  }
  if (hasRawBody && typeof rawBody !== 'string') {
    throw new Error('rawBody must be a JSON string.');
  }

  const methodUpper = String(method || 'GET').trim().toUpperCase();
  const url = buildRequestUrl(config.baseUrl, rawPath, { node, basePath });
  const authHeaders = signRequest(config.apiKey);
  const secrets = [config.apiKey, authHeaders['1Panel-Token']];
  const headers = {
    Accept: 'application/json',
    ...authHeaders,
  };

  let requestBody;
  if (hasForm) {
    const formData = new FormData();
    for (const entry of form) {
      if (entry.filePath !== undefined) {
        formData.append(
          entry.name,
          new Blob([fs.readFileSync(entry.filePath)]),
          path.basename(entry.filePath),
        );
      } else {
        formData.append(entry.name, String(entry.value ?? ''));
      }
    }
    const formRes = new Response(formData);
    headers['Content-Type'] = formRes.headers.get('content-type');
    requestBody = Buffer.from(await formRes.arrayBuffer());
  } else if (hasRawBody) {
    headers['Content-Type'] = 'application/json';
    requestBody = rawBody;
  } else if (hasBody) {
    headers['Content-Type'] = 'application/json';
    requestBody = JSON.stringify(body);
  }

  const displayPath = toApiPath(rawPath, basePath);
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  let response;
  try {
    response = await dispatchHttpRequest({
      url,
      method: methodUpper,
      headers,
      body: requestBody,
      timeoutMs,
      skipTlsVerify: Boolean(config.skipTlsVerify),
      fetchImpl,
      httpsRequestImpl,
    });
  } catch (err) {
    const safeMsg = redactSecrets(err.message, secrets);
    throw new Error(`Request failed (${methodUpper} ${displayPath}): ${safeMsg}`);
  }

  if (response.status >= 300 && response.status < 400) {
    const locNote = response.location ? ` -> ${redactSecrets(response.location, secrets)}` : '';
    throw new Error(
      `Blocked HTTP redirect (${response.status}${locNote}) on ${methodUpper} ${displayPath}. ` +
        'Automatic redirects are disabled to prevent forwarding signed credentials; check ONEPANEL_BASE_URL.',
    );
  }

  const ct = String(response.contentType || '').split(';')[0].trim().toLowerCase();
  const isAttachment = /^\s*attachment(?:\s*;|\s*$)/i.test(String(response.contentDisposition || ''));
  const isTextCt = TEXT_CONTENT_TYPE_PATTERN.test(ct);
  const isJsonCt = JSON_CONTENT_TYPE_PATTERN.test(ct);
  const maybeBinary = hasBinaryBytes(response.buffer);
  const shouldParseJson =
    !response.ok || (!isAttachment && (isJsonCt || isTextCt || (!ct && !maybeBinary)));

  let decodedText = null;
  let parsed = null;
  if (shouldParseJson) {
    decodedText = response.buffer.toString('utf8');
    if (decodedText.trim()) {
      try {
        parsed = JSON.parse(decodedText);
      } catch {
        parsed = null;
      }
    }
  }

  if (!response.ok) {
    const errText = decodedText ?? response.buffer.toString('utf8');
    const redactedParsed = parsed !== null ? redactDeep(parsed, secrets) : null;
    const parsedMsg =
      redactedParsed && typeof redactedParsed === 'object'
        ? redactedParsed.message || redactedParsed.msg || redactedParsed.err
        : null;
    const safeMsg = parsedMsg
      ? typeof parsedMsg === 'string'
        ? parsedMsg
        : JSON.stringify(parsedMsg).slice(0, 300)
      : redactedParsed !== null
        ? JSON.stringify(redactedParsed).slice(0, 300)
        : redactSecrets(errText.trim(), secrets).slice(0, 300) || redactSecrets(response.statusText, secrets);
    throw new Error(`HTTP ${response.status} on ${methodUpper} ${displayPath}: ${safeMsg}`);
  }

  if (!isAttachment && parsed && typeof parsed === 'object' && typeof parsed.code === 'number' && parsed.code !== 200) {
    const redactedParsed = redactDeep(parsed, secrets);
    const rawMsg = redactedParsed.message || redactedParsed.msg || 'Unknown 1Panel API error';
    const safeMsg = typeof rawMsg === 'string' ? rawMsg : JSON.stringify(rawMsg).slice(0, 300);
    throw new Error(`1Panel API error (code ${parsed.code}) on ${methodUpper} ${displayPath}: ${safeMsg}`);
  }

  const isBinary = isAttachment || (ct !== '' && !isTextCt) || (ct === '' && maybeBinary);

  return {
    status: response.status,
    url: redactSecrets(url, secrets),
    contentType: response.contentType,
    isBinary,
    buffer: response.buffer,
    data: isBinary
      ? response.buffer
      : parsed !== null
        ? redactDeep(parsed, secrets)
        : redactSecrets(decodedText ?? response.buffer.toString('utf8'), secrets),
  };
}

export async function fetchPanelVersion(
  config,
  { fetchImpl = globalThis.fetch, httpsRequestImpl = https.request } = {},
) {
  const res = await callPanel({
    config,
    method: 'POST',
    path: '/core/settings/search/base',
    fetchImpl,
    httpsRequestImpl,
  });
  const raw = res.data?.data?.systemVersion ?? res.data?.systemVersion;
  const normalized = normalizeVersion(raw);
  if (!normalized) {
    throw new Error(
      `Could not determine panel systemVersion from /api/v2/core/settings/search/base (got: ${JSON.stringify(raw)}).`,
    );
  }
  return normalized;
}
