export const DEFAULT_BASE_PATH = '/api/v2';
export const HTTP_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);

/**
 * 1Panel's OpenAPI 2.0 spec lacks `x-readonly` metadata and routes 200+ queries
 * through `POST`. Rather than guessing `read` vs `write`, `call` executes all
 * regular endpoints and `sudo` mechanically gates the narrow security redline.
 */
export const SUDO_RULES = [
  {
    pattern: /^\/core\/auth(\/|$)/,
    reason: 'Panel authentication, password, MFA, passkey, or API key mutation (/core/auth/*)',
  },
  {
    pattern: /^\/core\/settings\/update$/,
    reason: 'Panel security & core configuration mutation (securityEntrance, ipWhiteList, sessionTimeout, credentials)',
  },
  {
    pattern: /^\/core\/settings\/password\/update$/,
    reason: 'Panel login password mutation',
  },
  {
    pattern: /^\/core\/settings\/port\/update$/,
    reason: 'Panel listening port mutation (can lock out panel access)',
  },
  {
    pattern: /^\/core\/settings\/bind\/update$/,
    reason: 'Panel bind address / IPv6 mutation (can lock out panel access)',
  },
  {
    pattern: /^\/core\/settings\/ssl\/(update|reload)$/,
    reason: 'Panel HTTPS certificate or TLS reload mutation (can break panel access)',
  },
  {
    pattern: /^\/core\/settings\/(mfa|interface|entrance|api)/,
    reason: 'Panel MFA, security entrance, or API interface security mutation',
  },
];

const CASCADE_FIELD_PATTERN =
  /^(delete(App|Backup|DB|Image|File|Disk|WithFile|Volume|Data)|clean(Data|RemoteData)|removeInfected)$/;

const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;
const ENCODED_DOT_SEGMENT_PATTERN = /^(?:\.|%2e){1,2}$/i;
const ENCODED_SLASH_PATTERN = /%(?:2f|5c)/i;

function assertSafePath(rawPath, pathname) {
  if (CONTROL_CHAR_PATTERN.test(rawPath)) {
    throw new Error(`Unsafe endpoint path (contains control characters): ${JSON.stringify(rawPath)}`);
  }
  if (pathname.includes('\\')) {
    throw new Error(`Unsafe endpoint path (contains backslash): ${rawPath}`);
  }
  if (pathname.startsWith('//') || pathname.includes('://')) {
    throw new Error(`Unsafe endpoint path (authority/scheme prefix not allowed): ${rawPath}`);
  }

  for (const seg of pathname.split('/')) {
    if (!seg) continue;
    if (ENCODED_DOT_SEGMENT_PATTERN.test(seg)) {
      throw new Error(`Unsafe endpoint path (dot-segment traversal not allowed): ${rawPath}`);
    }
    if (ENCODED_SLASH_PATTERN.test(seg)) {
      throw new Error(`Unsafe endpoint path (encoded path separator not allowed): ${rawPath}`);
    }
    let decoded;
    try {
      decoded = decodeURIComponent(seg);
    } catch {
      continue;
    }
    if (decoded === '.' || decoded === '..' || decoded.includes('/') || decoded.includes('\\')) {
      throw new Error(`Unsafe endpoint path (dot-segment traversal not allowed): ${rawPath}`);
    }
  }
}

export function splitPathAndQuery(rawPath) {
  if (typeof rawPath !== 'string' || !rawPath.trim()) {
    throw new Error('Endpoint path is required.');
  }
  const trimmed = rawPath.trim();
  const withoutHash = trimmed.split('#')[0];
  const qIdx = withoutHash.indexOf('?');
  const pathname = qIdx === -1 ? withoutHash : withoutHash.slice(0, qIdx);
  const query = qIdx === -1 ? '' : withoutHash.slice(qIdx + 1);
  assertSafePath(trimmed, pathname);
  return { pathname, query };
}

function normalizeBasePath(basePath = DEFAULT_BASE_PATH) {
  const cleaned = String(basePath || DEFAULT_BASE_PATH)
    .replace(/\/{2,}/g, '/')
    .replace(/^\/+|\/+$/g, '');
  return `/${cleaned}`;
}

export function normalizeSpecPath(rawPath, basePath = DEFAULT_BASE_PATH) {
  const { pathname } = splitPathAndQuery(rawPath);
  if (!pathname) {
    throw new Error('Endpoint path is required.');
  }
  const cleanBase = normalizeBasePath(basePath);
  let p = pathname;
  if (!p.startsWith('/')) p = `/${p}`;
  p = p.replace(/\/{2,}/g, '/');
  if (cleanBase !== '/' && (p === cleanBase || p.startsWith(`${cleanBase}/`))) {
    p = p.slice(cleanBase.length) || '/';
  }
  if (p.length > 1 && p.endsWith('/')) {
    p = p.slice(0, -1);
  }
  return p;
}

export function toApiPath(rawPath, basePath = DEFAULT_BASE_PATH) {
  const cleanBase = normalizeBasePath(basePath);
  const specPath = normalizeSpecPath(rawPath, cleanBase);
  return cleanBase === '/' ? specPath : `${cleanBase}${specPath}`;
}

function paramNameOf(seg) {
  if (seg.startsWith(':') && seg.length > 1) return seg.slice(1);
  if (seg.startsWith('{') && seg.endsWith('}') && seg.length > 2) return seg.slice(1, -1);
  return null;
}

function isParamSegment(seg) {
  return paramNameOf(seg) !== null;
}

export function findTemplateSegments(rawPath) {
  const { pathname } = splitPathAndQuery(rawPath);
  return pathname.split('/').filter((seg) => isParamSegment(seg));
}

function isOperationObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function matchSpecEndpoint(spec, method, rawPath) {
  if (!spec?.paths || typeof method !== 'string') return null;
  const methodUpper = method.trim().toUpperCase();
  if (!HTTP_METHODS.has(methodUpper)) return null;
  const methodLower = methodUpper.toLowerCase();
  const basePath = spec.basePath || DEFAULT_BASE_PATH;
  const { pathname, query } = splitPathAndQuery(rawPath);
  const concretePath = normalizeSpecPath(pathname, basePath);

  const exactOp = spec.paths[concretePath]?.[methodLower];
  if (isOperationObject(exactOp)) {
    return {
      method: methodUpper,
      specPath: concretePath,
      concretePath,
      query,
      operation: exactOp,
      pathParams: {},
    };
  }

  const inputSegs = concretePath.split('/');
  let best = null;

  for (const [templatePath, methodsObj] of Object.entries(spec.paths)) {
    const op = methodsObj?.[methodLower];
    if (!isOperationObject(op)) continue;
    if (!templatePath.includes(':') && !templatePath.includes('{')) continue;

    const tmplSegs = templatePath.split('/');
    if (tmplSegs.length !== inputSegs.length) continue;

    const params = {};
    let staticMatches = 0;
    let matched = true;

    for (let i = 0; i < tmplSegs.length; i++) {
      const tSeg = tmplSegs[i];
      const iSeg = inputSegs[i];
      const paramName = paramNameOf(tSeg);
      if (paramName !== null) {
        if (!iSeg) {
          matched = false;
          break;
        }
        params[paramName] = iSeg;
      } else if (tSeg === iSeg) {
        staticMatches += 1;
      } else {
        matched = false;
        break;
      }
    }

    if (matched && (!best || staticMatches > best.staticMatches)) {
      best = {
        staticMatches,
        result: {
          method: methodUpper,
          specPath: templatePath,
          concretePath,
          query,
          operation: op,
          pathParams: params,
        },
      };
    }
  }

  return best ? best.result : null;
}

function findSudoReason(normalizedPath) {
  for (const rule of SUDO_RULES) {
    if (rule.pattern.test(normalizedPath)) return rule.reason;
  }
  return null;
}

export function assessEndpoint(method, specPath, concretePath) {
  const m = String(method || '').trim().toUpperCase();
  const p = normalizeSpecPath(specPath);
  const cp = concretePath ? normalizeSpecPath(concretePath) : null;

  if (m === 'GET' || m === 'HEAD') return { risk: 'call', sudoReason: null };
  const sudoReason = findSudoReason(p) ?? (cp && cp !== p ? findSudoReason(cp) : null);
  if (sudoReason) return { risk: 'sudo', sudoReason };

  return { risk: 'call', sudoReason: null };
}

export function isCascadeField(fieldName, propSchema) {
  if (!propSchema || propSchema.type !== 'boolean') return false;
  return CASCADE_FIELD_PATTERN.test(String(fieldName || ''));
}
