/**
 * Visago Admin API — Cloudflare Worker
 * Zero-dependency serverless backend for the online Visago Admin Panel (/admin/).
 *
 * Features:
 * - Password login with signed HMAC-SHA256 Bearer tokens (24h expiry)
 * - Smart Job Offer & Scholarship Link Scraper (JSON-LD JobPosting, OpenGraph, HTML, JS-SPA reader fallback)
 * - 4-Language Auto-Translator (AR / FR / EN / ES)
 * - Direct GitHub Repository CMS (reads/writes data/jobs.json, data/scholarships.json, data/site-config.json, assets/uploads/*)
 *
 * Required Secrets (set via `wrangler secret put` or Cloudflare Dashboard):
 *   ADMIN_PASSWORD  — Your chosen admin login password
 *   GITHUB_TOKEN    — Fine-grained GitHub PAT with Contents (Read & Write) on your repo
 *
 * Optional Secrets:
 *   SESSION_SECRET  — Random string to sign auth tokens (defaults to derived key from ADMIN_PASSWORD)
 *
 * Public Vars (in wrangler.toml):
 *   GITHUB_OWNER    — e.g. "dimaannonce10-alt"
 *   GITHUB_REPO     — e.g. "visago"
 *   GITHUB_BRANCH   — e.g. "main"
 *   ALLOWED_ORIGINS — Comma-separated origins or "*"
 */

const BROWSER_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const ALLOWED_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg', '.avif']);

// ============================================================================
// Utilities: UTF-8 Base64, Crypto, CORS, Responses
// ============================================================================

function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  return bytesToBase64(bytes);
}

function bytesToBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToUtf8(b64) {
  const clean = (b64 || '').replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes);
}

function base64UrlEncode(bytes) {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(str) {
  let s = str.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function slugify(text, maxLen = 40) {
  const s = String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return (s || 'item').slice(0, maxLen).replace(/-+$/g, '') || 'item';
}

function getCorsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowedRaw = (env.ALLOWED_ORIGINS || '*').trim();
  let allowOrigin = '*';
  if (allowedRaw !== '*') {
    const allowed = allowedRaw.split(',').map((s) => s.trim()).filter(Boolean);
    if (origin && (allowed.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))) {
      allowOrigin = origin;
    } else if (allowed.length) {
      allowOrigin = allowed[0];
    }
  } else if (origin) {
    allowOrigin = origin;
  }
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function jsonRes(data, status = 200, corsHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders,
    },
  });
}

// ============================================================================
// Auth: Constant-time Password Check & Signed Session Tokens
// ============================================================================

async function sha256Bytes(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return new Uint8Array(buf);
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function getSigningKey(env) {
  const secret = env.SESSION_SECRET || `visago-session-v1:${env.ADMIN_PASSWORD || ''}`;
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

async function createSessionToken(env, ttlSeconds = 86400 * 7) {
  const payload = {
    sub: 'visago-admin',
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const payloadB64 = base64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  const key = await getSigningKey(env);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payloadB64));
  return `${payloadB64}.${base64UrlEncode(new Uint8Array(sig))}`;
}

async function verifySessionToken(token, env) {
  if (!token || !token.includes('.')) return null;
  const [payloadB64, sigB64] = token.split('.');
  if (!payloadB64 || !sigB64) return null;
  try {
    const key = await getSigningKey(env);
    const ok = await crypto.subtle.verify(
      'HMAC',
      key,
      base64UrlDecode(sigB64),
      new TextEncoder().encode(payloadB64)
    );
    if (!ok) return null;
    const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(payloadB64)));
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

async function requireAuth(request, env) {
  if (!env.ADMIN_PASSWORD) {
    throw new Error('Server misconfigured: ADMIN_PASSWORD secret is not set.');
  }
  const auth = request.headers.get('Authorization') || '';
  const m = auth.match(/^Bearer\s+(.+)$/i);
  if (!m) return null;
  return verifySessionToken(m[1].trim(), env);
}

// ============================================================================
// GitHub Contents API Helpers
// ============================================================================

function ghConfig(env) {
  const owner = env.GITHUB_OWNER;
  const repo = env.GITHUB_REPO;
  const branch = env.GITHUB_BRANCH || 'main';
  const token = env.GITHUB_TOKEN;
  if (!owner || !repo || !token) {
    throw new Error('GitHub configuration incomplete (check GITHUB_OWNER, GITHUB_REPO, GITHUB_TOKEN).');
  }
  return { owner, repo, branch, token };
}

async function ghFetch(env, apiPath, options = {}) {
  const { token } = ghConfig(env);
  const res = await fetch(`https://api.github.com${apiPath}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'Visago-Admin-Worker/1.0',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(options.headers || {}),
    },
  });
  return res;
}

async function ghReadJson(env, repoPath, fallback) {
  const { owner, repo, branch } = ghConfig(env);
  const encodedPath = repoPath.split('/').map(encodeURIComponent).join('/');
  const res = await ghFetch(
    env,
    `/repos/${owner}/${repo}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`
  );
  if (res.status === 404) {
    return { data: fallback, sha: null };
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`GitHub read failed (${res.status}) for ${repoPath}: ${errText.slice(0, 200)}`);
  }
  const body = await res.json();
  let contentStr = '';
  if (body.content) {
    contentStr = base64ToUtf8(body.content);
  } else if (body.download_url) {
    const rawRes = await fetch(body.download_url);
    contentStr = await rawRes.text();
  }
  try {
    return { data: JSON.parse(contentStr), sha: body.sha };
  } catch {
    return { data: fallback, sha: body.sha };
  }
}

async function ghWriteFile(env, repoPath, base64Content, message, sha = null) {
  const { owner, repo, branch } = ghConfig(env);
  const encodedPath = repoPath.split('/').map(encodeURIComponent).join('/');
  const payload = {
    message: message || `Update ${repoPath} via Visago Admin`,
    content: base64Content,
    branch,
  };
  if (sha) payload.sha = sha;

  const res = await ghFetch(env, `/repos/${owner}/${repo}/contents/${encodedPath}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const errText = await res.text();
    const err = new Error(`GitHub write failed (${res.status}): ${errText.slice(0, 240)}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

async function ghUpdateJson(env, repoPath, fallback, mutateFn, commitMessage) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data, sha } = await ghReadJson(env, repoPath, fallback);
    const updated = await mutateFn(data);
    const jsonStr = JSON.stringify(updated, null, 2) + '\n';
    try {
      const commitRes = await ghWriteFile(env, repoPath, utf8ToBase64(jsonStr), commitMessage, sha);
      return { data: updated, commitSha: commitRes?.commit?.sha || '' };
    } catch (err) {
      if (err.status === 409 && attempt === 0) continue;
      throw err;
    }
  }
}

async function ghListMedia(env) {
  const { owner, repo, branch } = ghConfig(env);
  const dirs = ['assets/uploads', 'assets/images', 'assets'];
  const items = [];
  const seen = new Set();

  for (const dir of dirs) {
    const res = await ghFetch(
      env,
      `/repos/${owner}/${repo}/contents/${dir}?ref=${encodeURIComponent(branch)}`
    );
    if (!res.ok) continue;
    const list = await res.json();
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      if (entry.type !== 'file') continue;
      const extMatch = entry.name.toLowerCase().match(/(\.[a-z0-9]+)$/);
      if (!extMatch || !ALLOWED_IMAGE_EXTS.has(extMatch[1])) continue;
      if (seen.has(entry.path)) continue;
      seen.add(entry.path);
      items.push({
        path: entry.path,
        name: entry.name,
        folder: dir.replace(/^assets\/?/, '') || 'root',
        size: entry.size || 0,
        sha: entry.sha,
        downloadUrl: entry.download_url || '',
        isUpload: entry.path.startsWith('assets/uploads/'),
      });
    }
  }

  items.sort((a, b) => Number(b.isUpload) - Number(a.isUpload) || b.name.localeCompare(a.name));
  return items;
}

async function ghDeleteFile(env, repoPath, message) {
  const { owner, repo, branch } = ghConfig(env);
  const encodedPath = repoPath.split('/').map(encodeURIComponent).join('/');
  const getRes = await ghFetch(
    env,
    `/repos/${owner}/${repo}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`
  );
  if (getRes.status === 404) return { ok: true, missing: true };
  if (!getRes.ok) throw new Error(`Could not locate file (${getRes.status})`);
  const meta = await getRes.json();

  const delRes = await ghFetch(env, `/repos/${owner}/${repo}/contents/${encodedPath}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: message || `Delete ${repoPath} via Visago Admin`,
      sha: meta.sha,
      branch,
    }),
  });
  if (!delRes.ok) {
    const txt = await delRes.text();
    throw new Error(`GitHub delete failed (${delRes.status}): ${txt.slice(0, 200)}`);
  }
  return { ok: true };
}

// ============================================================================
// Smart Job Offer & Scholarship Link Scraper
// ============================================================================

function validatePublicUrl(rawUrl) {
  let u = String(rawUrl || '').trim();
  if (!u) throw new Error('Please paste a valid URL.');
  if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
  let parsed;
  try {
    parsed = new URL(u);
  } catch {
    throw new Error('Invalid URL format.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are allowed.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    throw new Error('Private or local URLs cannot be scraped.');
  }
  return parsed.toString();
}

function decodeEntities(str) {
  if (!str) return '';
  const named = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
    rsquo: '’',
    lsquo: '‘',
    rdquo: '”',
    ldquo: '“',
    ndash: '–',
    mdash: '—',
    bull: '•',
    euro: '€',
  };
  return String(str)
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      try {
        return String.fromCodePoint(parseInt(hex, 16));
      } catch {
        return '';
      }
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      try {
        return String.fromCodePoint(parseInt(dec, 10));
      } catch {
        return '';
      }
    })
    .replace(/&([a-z]+);/gi, (m, name) => named[name.toLowerCase()] ?? m);
}

function cleanWs(str) {
  return decodeEntities(str).replace(/\s+/g, ' ').trim();
}

function stripHtml(raw) {
  if (!raw) return '';
  let s = String(raw)
    .replace(/<(script|style|noscript|svg|iframe|template)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/tr|\/h[1-6]|\/section|\/article)[^>]*>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<[^>]+>/g, ' ');
  s = decodeEntities(s);
  return s
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

function resolveAbsUrl(baseUrl, candidate) {
  if (!candidate) return '';
  const c = String(candidate).trim();
  if (!c || c.startsWith('data:') || c.startsWith('javascript:') || c.startsWith('#')) return '';
  try {
    return new URL(c, baseUrl).toString();
  } catch {
    return '';
  }
}

function parseMetaTags(html) {
  const meta = {};
  const tagRe = /<meta\b[^>]*>/gi;
  let m;
  while ((m = tagRe.exec(html))) {
    const tag = m[0];
    const nameMatch = tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i);
    const contentMatch = tag.match(/\bcontent\s*=\s*["']([^"']*)["']/i);
    if (nameMatch && contentMatch) {
      const k = nameMatch[1].toLowerCase().trim();
      const v = cleanWs(contentMatch[1]);
      if (v && !meta[k]) meta[k] = v;
    }
  }
  return meta;
}

function parseJsonLd(html) {
  const results = [];
  const re = /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    const raw = m[1].trim();
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw);
      const flatten = (node) => {
        if (!node) return;
        if (Array.isArray(node)) {
          node.forEach(flatten);
        } else if (typeof node === 'object') {
          results.push(node);
          if (Array.isArray(node['@graph'])) node['@graph'].forEach(flatten);
        }
      };
      flatten(parsed);
    } catch {
      // ignore malformed ld+json block
    }
  }
  return results;
}

function extractImagesFromHtml(html, baseUrl, meta, jobLd) {
  const seen = new Set();
  const images = [];

  const pushImg = (rawUrl, alt = '', role = 'content', priority = 1) => {
    const abs = resolveAbsUrl(baseUrl, rawUrl);
    if (!abs || seen.has(abs)) return;
    if (/\b(pixel|tracker|spacer|1x1|doubleclick|analytics|adsystem)\b/i.test(abs)) return;
    seen.add(abs);
    images.push({ url: abs, alt: cleanWs(alt), role, priority });
  };

  if (jobLd?.hiringOrganization?.logo) {
    const lg = jobLd.hiringOrganization.logo;
    pushImg(typeof lg === 'string' ? lg : lg.url || lg.contentUrl, jobLd.hiringOrganization.name || 'Logo', 'logo', 10);
  }
  if (meta['og:image']) pushImg(meta['og:image'], meta['og:image:alt'] || 'Cover', 'cover', 9);
  if (meta['twitter:image']) pushImg(meta['twitter:image'], 'Cover', 'cover', 8);

  const linkRe = /<link\b[^>]*rel\s*=\s*["'][^"']*(?:apple-touch-icon|icon)[^"']*["'][^>]*>/gi;
  let lm;
  while ((lm = linkRe.exec(html))) {
    const href = lm[0].match(/\bhref\s*=\s*["']([^"']+)["']/i);
    if (href) pushImg(href[1], 'Site Icon', 'logo', 5);
  }

  const imgRe = /<img\b[^>]*>/gi;
  let im;
  while ((im = imgRe.exec(html)) && images.length < 24) {
    const tag = im[0];
    const src =
      (tag.match(/\b(?:data-src|data-lazy-src|data-original|src)\s*=\s*["']([^"']+)["']/i) || [])[1] || '';
    if (!src) continue;
    const alt = (tag.match(/\balt\s*=\s*["']([^"']*)["']/i) || [])[1] || '';
    const isLogoHint = /logo|brand|employer|company|avatar/i.test(tag);
    pushImg(src, alt, isLogoHint ? 'logo' : 'content', isLogoHint ? 6 : 3);
  }

  images.sort((a, b) => b.priority - a.priority);
  return images.slice(0, 18);
}

function detectLanguage(text) {
  const s = String(text || '');
  const arCount = (s.match(/[\u0600-\u06FF]/g) || []).length;
  if (arCount > 18) return 'ar';
  const lower = s.toLowerCase();
  const frHits = (lower.match(/\b(poste|missions|profil|recrutement|concours|candidature|entreprise|salaire|compétences|stage|maroc|expérience)\b/g) || []).length;
  const esHits = (lower.match(/\b(puesto|requisitos|empresa|salario|candidato|experiencia|empleo|contrato|funciones|ubicación)\b/g) || []).length;
  const enHits = (lower.match(/\b(responsibilities|requirements|experience|salary|apply|position|company|skills|qualifications|benefits)\b/g) || []).length;
  if (frHits >= enHits && frHits >= esHits && frHits > 0) return 'fr';
  if (esHits > enHits && esHits > frHits) return 'es';
  return 'en';
}

function extractDeadline(text, ldValidThrough) {
  if (ldValidThrough) {
    const iso = String(ldValidThrough).match(/\b(20\d{2}-\d{2}-\d{2})\b/);
    if (iso) return iso[1];
  }
  const s = String(text || '');
  const isoM = s.match(/(?:deadline|date limite|clôture|expiration|آخر أجل|fecha límite)[^\n]{0,40}?(20\d{2}[-/]\d{2}[-/]\d{2})/i);
  if (isoM) return isoM[1].replace(/\//g, '-');

  const dmyM = s.match(/(?:deadline|date limite|clôture|avant le|jusqu'au|آخر أجل|fecha límite)[^\n]{0,40}?(\d{1,2})[/-](\d{1,2})[/-](20\d{2})/i);
  if (dmyM) {
    return `${dmyM[3]}-${dmyM[2].padStart(2, '0')}-${dmyM[1].padStart(2, '0')}`;
  }

  const months = {
    janvier: '01', january: '01', enero: '01', يناير: '01',
    fevrier: '02', février: '02', february: '02', febrero: '02', فبراير: '02',
    mars: '03', march: '03', marzo: '03', مارس: '03',
    avril: '04', april: '04', abril: '04', أبريل: '04',
    mai: '05', may: '05', mayo: '05', ماي: '05', مايو: '05',
    juin: '06', june: '06', junio: '06', يونيو: '06',
    juillet: '07', july: '07', julio: '07', يوليوز: '07', يوليو: '07',
    aout: '08', août: '08', august: '08', agosto: '08', غشت: '08', أغسطس: '08',
    septembre: '09', september: '09', septiembre: '09', شتنبر: '09', سبتمبر: '09',
    octobre: '10', october: '10', octubre: '10', أكتوبر: '10',
    novembre: '11', november: '11', noviembre: '11', نونبر: '11', نوفمبر: '11',
    decembre: '12', décembre: '12', december: '12', diciembre: '12', دجنبر: '12', ديسمبر: '12',
  };
  const namedM = s.match(
    /(?:deadline|date limite|clôture|avant le|آخر أجل)[^\n]{0,45}?(\d{1,2})\s+([a-zA-Zéûôîàç\u0600-\u06FF]+)\s+(20\d{2})/i
  );
  if (namedM) {
    const mm = months[namedM[2].toLowerCase()];
    if (mm) return `${namedM[3]}-${mm}-${namedM[1].padStart(2, '0')}`;
  }
  return '';
}

function extractSalary(text, ldSalary) {
  if (ldSalary) {
    const cur = ldSalary.currency || '';
    const val = ldSalary.value || ldSalary;
    const minV = val.minValue ?? val.value;
    const maxV = val.maxValue;
    const unit = val.unitText ? `/${val.unitText.toLowerCase()}` : '';
    if (minV && maxV) return `${minV}–${maxV} ${cur}${unit}`.trim();
    if (minV) return `${minV} ${cur}${unit}`.trim();
  }
  const patterns = [
    /(\d[\d\s.,]{2,12}\s*(?:[-–àto]+\s*\d[\d\s.,]{2,12}\s*)?(?:MAD|DH|DHS|EUR|€|USD|\$|CAD|GBP|£)(?:\s*\/\s*(?:mois|mo|month|an|year|yr|h|heure))?)/i,
    /((?:€|\$|£|CAD|EUR|USD)\s*\d[\d\s.,]{2,12}(?:\s*[-–]\s*(?:€|\$|£)?\d[\d\s.,]{2,12})?(?:\s*\/\s*(?:mo|month|year|yr|an|mois))?)/i,
    /(?:Échelle|Echelle|السلم)\s*\d+(?:\s*[-–]\s*\d+)?/i,
  ];
  for (const re of patterns) {
    const m = String(text || '').match(re);
    if (m) return cleanWs(m[1] || m[0]);
  }
  return '';
}

function extractPositions(text) {
  const m = String(text || '').match(
    /(\d{1,4})\s*(?:postes?|places?|positions?|openings?|منصب|مناصب|vacantes?)/i
  );
  if (m) {
    const n = parseInt(m[1], 10);
    if (n > 0 && n <= 10000) return n;
  }
  return 1;
}

function inferMetadata(fullText, url, ldEmploymentType = '') {
  const low = `${fullText} ${url} ${ldEmploymentType}`.toLowerCase();

  const visaSponsored =
    /\b(visa\s*sponsor|work\s*permit|lmia|eimt|relocation\s*package|blue\s*card|carte\s*bleue|chancenkarte|تأشيرة\s*عمل|عقد\s*عمل\s*بالخارج|parrainage\s*visa)\b/i.test(
      low
    );

  // Contract
  let contractKey = 'cdi';
  let contractLabel = 'CDI / Full-Time';
  if (/\b(concours|wadifa|fonction\s*publique|minist[eè]re|مباراة|توظيف\s*عمومي|oposici[oó]n)\b/i.test(low)) {
    contractKey = 'concours';
    contractLabel = 'Concours Public (Wadifa)';
  } else if (/\b(stage|pfe|intern|internship|pr[aá]cticas|تدريب)\b/i.test(low)) {
    contractKey = 'stage-pfe';
    contractLabel = 'Stage PFE / Internship';
  } else if (/\b(cdd|temporary|contract|fixed[- ]term|محدد\s*المدة)\b/i.test(low)) {
    contractKey = 'cdd';
    contractLabel = 'CDD / Fixed-Term';
  } else if (/\b(freelance|consultant|ind[eé]pendant)\b/i.test(low)) {
    contractKey = 'freelance';
    contractLabel = 'Freelance / Mission';
  }

  // Diploma
  let diplomaKey = 'bac+3';
  let diplomaLabel = 'Bac+3 / Licence / Bachelor';
  if (/\b(bac\s*\+\s*5|master|ing[eé]nieur|engineer|phd|doctorat|mba|ماستر|مهندس)\b/i.test(low)) {
    diplomaKey = 'bac+5';
    diplomaLabel = 'Bac+5 / Master / Ingénieur';
  } else if (/\b(bac\s*\+\s*2|ofppt|bts|dut|dts|technicien\s*sp[eé]cialis[eé]|تقني\s*متخصص)\b/i.test(low)) {
    diplomaKey = 'bac+2';
    diplomaLabel = 'Bac+2 / OFPPT / DUT';
  } else if (/\b(baccalaur[eé]at|niveau\s*bac|باكالوريا)\b/i.test(low) && !/bac\s*\+\s*[2345]/i.test(low)) {
    diplomaKey = 'bac';
    diplomaLabel = 'Baccalauréat';
  }

  // Category & Sector
  let category = 'private';
  let sectorGroup = 'private';
  if (contractKey === 'concours') {
    category = 'public';
    sectorGroup = 'public';
  } else if (contractKey === 'stage-pfe') {
    category = 'internship';
    sectorGroup = 'internship';
  } else if (visaSponsored || /\b(canada|qu[eé]bec|montr[eé]al|luxembourg|germany|allemagne|france|paris|spain|espagne|belgium|belgique|dubai|qatar|saudi)\b/i.test(low)) {
    category = 'international';
    sectorGroup = 'international';
  } else if (/\b(infirmier|m[eé]decin|sant[eé]|hospital|chu|nurse|healthcare|pharma|ممرض|صحة)\b/i.test(low)) {
    category = 'healthcare';
    sectorGroup = 'private';
  } else if (/\b(banque|bank|finance|audit|comptab|assur|attijari|bmce|cih|cdg|مالية|بنك)\b/i.test(low)) {
    category = 'banking';
    sectorGroup = 'private';
  } else if (/\b(developer|d[eé]veloppeur|software|devops|cloud|data|ai|full[- ]?stack|react|python|java|cybers[eé]curit|it\b|informatique|برمجيات)\b/i.test(low)) {
    category = 'tech';
    sectorGroup = 'private';
  }

  // Location key heuristic
  let locationKey = 'casablanca';
  let locationHint = '';
  const locPatterns = [
    ['casablanca', 'Casablanca, Morocco', /\bcasablanca|الدار البيضاء\b/i],
    ['rabat', 'Rabat, Morocco', /\brabat|الرباط|sal[eé]\b/i],
    ['tangier', 'Tangier, Morocco', /\btanger|tangier|طنجة\b/i],
    ['marrakech', 'Marrakech, Morocco', /\bmarrakech|مراكش\b/i],
    ['fes', 'Fès, Morocco', /\bf[eè]s|فاس|mekn[eè]s\b/i],
    ['agadir', 'Agadir, Morocco', /\bagadir|أكادير\b/i],
    ['morocco-national', 'Nationwide, Morocco', /\btout le maroc|nationwide|جميع جهات|المغرب\b/i],
    ['canada', 'Canada', /\bcanada|qu[eé]bec|montr[eé]al|toronto|كندا\b/i],
    ['europe', 'Europe', /\bfrance|paris|germany|allemagne|berlin|luxembourg|spain|madrid|barcelona|belgium|netherlands|europe\b/i],
    ['remote', 'Remote / International', /\bremote|t[eé]l[eé]travail|عن بعد\b/i],
  ];
  for (const [key, label, re] of locPatterns) {
    if (re.test(low)) {
      locationKey = key;
      locationHint = label;
      break;
    }
  }

  return {
    visaSponsored,
    contractKey,
    contractLabel,
    diplomaKey,
    diplomaLabel,
    category,
    sectorGroup,
    locationKey,
    locationHint,
  };
}

function splitBullets(bullets) {
  const missions = [];
  const requirements = [];
  const benefits = [];
  const reqRe = /\b(bac\+|dipl[oô]me|degree|master|licence|experience|exp[eé]rience|years|ans|ma[iî]trise|skills?|knowledge|connaissance|langue|fluent|english|fran[cç]ais|خبرة|شهادة|إتقان|requisitos)\b/i;
  const benRe = /\b(salary|salaire|mutuelle|cnss|bonus|prime|remote|t[eé]l[eé]travail|ticket|visa|relocation|housing|transport|assurance|benefits|avantages|تأمين|سكن|منحة)\b/i;

  for (const raw of bullets) {
    const b = cleanWs(raw);
    if (b.length < 10 || b.length > 260) continue;
    if (benRe.test(b) && benefits.length < 6) {
      benefits.push(b);
    } else if (reqRe.test(b) && requirements.length < 8) {
      requirements.push(b);
    } else if (missions.length < 8) {
      missions.push(b);
    }
  }
  return { missions, requirements, benefits };
}

function extractBulletsAndParagraphsFromHtml(html) {
  // Remove nav/header/footer/script/style for cleaner main text
  let mainHtml = html;
  const articleMatch =
    html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i) ||
    html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  if (articleMatch && articleMatch[1].length > 300) {
    mainHtml = articleMatch[1];
  } else {
    mainHtml = html
      .replace(/<(header|nav|footer|aside|script|style|noscript|svg)[^>]*>[\s\S]*?<\/\1>/gi, ' ');
  }

  const bullets = [];
  const liRe = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
  let m;
  while ((m = liRe.exec(mainHtml)) && bullets.length < 40) {
    const txt = cleanWs(m[1].replace(/<[^>]+>/g, ' '));
    if (txt.length >= 12 && txt.length <= 280) bullets.push(txt);
  }

  const paragraphs = [];
  const pRe = /<p\b[^>]*>([\s\S]*?)<\/p>/gi;
  while ((m = pRe.exec(mainHtml)) && paragraphs.length < 30) {
    const txt = cleanWs(m[1].replace(/<[^>]+>/g, ' '));
    if (txt.length >= 30) paragraphs.push(txt);
  }

  return { bullets, paragraphs };
}

async function fetchViaJinaReader(targetUrl) {
  try {
    const res = await fetch(`https://r.jina.ai/${targetUrl}`, {
      headers: {
        Accept: 'text/plain',
        'User-Agent': BROWSER_UA,
      },
    });
    if (!res.ok) return null;
    const text = await res.text();
    if (!text || text.length < 120) return null;
    return text.slice(0, 28000);
  } catch {
    return null;
  }
}

async function scrapeUrl(rawUrl, options = {}) {
  const url = validatePublicUrl(rawUrl);
  const parsedUrl = new URL(url);
  const hostLabel = parsedUrl.hostname.replace(/^www\./, '');
  const signals = [];

  let html = '';
  let finalUrl = url;
  let fetchError = '';

  try {
    const res = await fetch(url, {
      redirect: 'follow',
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'fr-FR,fr;q=0.9,ar;q=0.8,en-US;q=0.7,en;q=0.6',
      },
    });
    finalUrl = res.url || url;
    if (res.ok) {
      html = (await res.text()).slice(0, 600000);
    } else {
      fetchError = `HTTP ${res.status}`;
    }
  } catch (err) {
    fetchError = err.message || 'Network fetch error';
  }

  const meta = html ? parseMetaTags(html) : {};
  const ldBlocks = html ? parseJsonLd(html) : [];
  const jobLd = ldBlocks.find((b) => {
    const t = Array.isArray(b['@type']) ? b['@type'].join(',') : String(b['@type'] || '');
    return /JobPosting/i.test(t);
  });
  if (jobLd) signals.push('JSON-LD JobPosting');

  const h1Match = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);

  let title =
    cleanWs(jobLd?.title) ||
    cleanWs(meta['og:title']) ||
    cleanWs(h1Match ? h1Match[1].replace(/<[^>]+>/g, ' ') : '') ||
    cleanWs(titleMatch ? titleMatch[1].replace(/<[^>]+>/g, ' ') : '');

  let organization =
    cleanWs(jobLd?.hiringOrganization?.name) ||
    cleanWs(meta['og:site_name']) ||
    hostLabel.split('.')[0].replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

  let ldLocation = '';
  if (jobLd?.jobLocation) {
    const jl = Array.isArray(jobLd.jobLocation) ? jobLd.jobLocation[0] : jobLd.jobLocation;
    const addr = jl?.address || jl;
    if (typeof addr === 'string') {
      ldLocation = cleanWs(addr);
    } else if (addr && typeof addr === 'object') {
      ldLocation = [addr.addressLocality, addr.addressRegion, addr.addressCountry?.name || addr.addressCountry]
        .filter(Boolean)
        .map(cleanWs)
        .join(', ');
    }
  }
  if (!ldLocation && jobLd?.jobLocationType === 'TELECOMMUTE') {
    ldLocation = 'Remote';
  }

  let bodyText = '';
  let bullets = [];
  let paragraphs = [];

  if (jobLd?.description) {
    bodyText = stripHtml(jobLd.description);
    bullets = bodyText
      .split('\n')
      .filter((l) => /^[-•*]\s+/.test(l))
      .map((l) => l.replace(/^[-•*]\s+/, ''));
  }

  if (html) {
    const parsedContent = extractBulletsAndParagraphsFromHtml(html);
    if (!bullets.length) bullets = parsedContent.bullets;
    paragraphs = parsedContent.paragraphs;
    if (!bodyText || bodyText.length < 180) {
      bodyText = paragraphs.slice(0, 14).join('\n\n');
    }
  }

  // Automatic fallback for JS-rendered SPAs or blocked sites (e.g. LinkedIn / Workday / React boards)
  if ((!title || bodyText.length < 160) && options.useReaderFallback !== false) {
    const readerMd = await fetchViaJinaReader(finalUrl);
    if (readerMd) {
      signals.push('JS Reader Fallback');
      const titleLine = readerMd.match(/^Title:\s*(.+)$/m);
      if (titleLine && !title) title = cleanWs(titleLine[1]);
      const mdContentIdx = readerMd.indexOf('Markdown Content:');
      const cleanMd = (mdContentIdx >= 0 ? readerMd.slice(mdContentIdx + 17) : readerMd)
        .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .trim();
      if (cleanMd.length > bodyText.length) {
        bodyText = cleanMd.slice(0, 4500);
      }
      if (!bullets.length) {
        bullets = cleanMd
          .split('\n')
          .filter((l) => /^\s*[-*•]\s+/.test(l))
          .map((l) => l.replace(/^\s*[-*•]\s+/, '').trim());
      }
    }
  }

  if (!title && fetchError) {
    throw new Error(`Could not scrape this page (${fetchError}). The site may block bots — try copying the text into the Post Builder instead.`);
  }

  const combinedText = `${title}\n${meta.description || meta['og:description'] || ''}\n${bodyText}`;
  const detectedLang = detectLanguage(combinedText);
  const salary = extractSalary(combinedText, jobLd?.baseSalary);
  const deadline = extractDeadline(combinedText, jobLd?.validThrough);
  const positions = extractPositions(combinedText);
  const inferred = inferMetadata(combinedText, finalUrl, jobLd?.employmentType || '');
  const { missions, requirements, benefits } = splitBullets(bullets);
  const images = html ? extractImagesFromHtml(html, finalUrl, meta, jobLd) : [];

  if (salary) signals.push('Salary Detected');
  if (deadline) signals.push('Deadline Found');
  if (inferred.visaSponsored) signals.push('Visa Sponsored');
  if (images.length) signals.push(`${images.length} Images`);

  let summary = cleanWs(meta['og:description'] || meta.description || '');
  if (!summary && bodyText) {
    summary = bodyText.split('\n').find((l) => l.length > 40) || bodyText.slice(0, 260);
  }
  if (summary.length > 320) summary = summary.slice(0, 317).trim() + '...';

  const coverCandidate = images.find((i) => i.role === 'cover') || images.find((i) => i.role === 'content') || null;
  const logoCandidate = images.find((i) => i.role === 'logo') || null;

  const orgShort = organization
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase() || 'VG';

  return {
    sourceUrl: finalUrl,
    host: hostLabel,
    sourceTag: `Visago · ${hostLabel}`,
    detectedLang,
    signals,
    title: title || `Opportunity at ${organization}`,
    organization,
    organizationShort: orgShort.slice(0, 4),
    location: ldLocation || inferred.locationHint || 'Morocco',
    locationKey: inferred.locationKey,
    contractKey: inferred.contractKey,
    contract: inferred.contractLabel,
    diplomaKey: inferred.diplomaKey,
    diploma: inferred.diplomaLabel,
    category: inferred.category,
    sectorGroup: inferred.sectorGroup,
    visaSponsored: inferred.visaSponsored,
    positions,
    compensation: salary || (inferred.visaSponsored ? 'Competitive + Relocation' : 'Competitive / According to profile'),
    deadline,
    publishedAt: todayIso(),
    summary,
    body: bodyText.slice(0, 5000),
    missions,
    requirements,
    benefits,
    images,
    selectedCover: coverCandidate ? coverCandidate.url : '',
    selectedLogo: logoCandidate ? logoCandidate.url : '',
  };
}

// ============================================================================
// 4-Language Auto-Translator (AR / FR / EN / ES)
// ============================================================================

async function translateSingle(text, target, source = 'auto') {
  const clean = String(text || '').trim();
  if (!clean || source === target) return clean;

  // Split long text into ~1800 char chunks so Google Translate doesn't truncate
  if (clean.length > 1800) {
    const parts = clean.split(/\n{2,}/);
    const out = [];
    for (const part of parts) {
      if (part.trim()) out.push(await translateSingle(part, target, source));
    }
    return out.join('\n\n');
  }

  try {
    const params = new URLSearchParams({
      client: 'gtx',
      sl: source || 'auto',
      tl: target,
      dt: 't',
      q: clean,
    });
    const res = await fetch(`https://translate.googleapis.com/translate_a/single?${params.toString()}`, {
      headers: { 'User-Agent': BROWSER_UA },
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data) && Array.isArray(data[0])) {
        const joined = data[0].map((seg) => (Array.isArray(seg) ? seg[0] || '' : '')).join('');
        if (joined.trim()) return joined.trim();
      }
    }
  } catch {
    // fallback below
  }

  try {
    const sl = source === 'auto' ? 'en' : source;
    const mmRes = await fetch(
      `https://api.mymemory.translated.net/get?q=${encodeURIComponent(clean.slice(0, 480))}&langpair=${sl}|${target}`
    );
    if (mmRes.ok) {
      const mmData = await mmRes.json();
      if (mmData?.responseData?.translatedText) return mmData.responseData.translatedText;
    }
  } catch {
    // keep original
  }
  return clean;
}

async function translateFields(fields, target, source = 'auto') {
  const entries = Object.entries(fields || {});
  const translated = {};
  await Promise.all(
    entries.map(async ([key, val]) => {
      if (Array.isArray(val)) {
        translated[key] = await Promise.all(
          val.map((item) => (String(item || '').trim() ? translateSingle(String(item), target, source) : ''))
        );
      } else if (typeof val === 'string') {
        translated[key] = val.trim() ? await translateSingle(val, target, source) : '';
      } else {
        translated[key] = val;
      }
    })
  );
  return translated;
}

// ============================================================================
// Image Upload / Remote Download -> GitHub assets/uploads/
// ============================================================================

function guessExtFromMime(mime) {
  const map = {
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/gif': '.gif',
    'image/svg+xml': '.svg',
    'image/avif': '.avif',
  };
  return map[String(mime || '').toLowerCase().split(';')[0].trim()] || '.jpg';
}

async function uploadImageToGitHub(env, base64Data, filename) {
  const extMatch = String(filename || '').toLowerCase().match(/(\.[a-z0-9]+)$/);
  const ext = extMatch && ALLOWED_IMAGE_EXTS.has(extMatch[1]) ? extMatch[1] : '.jpg';
  const stem = slugify(String(filename || 'image').replace(/\.[^.]+$/, ''), 28);
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const repoPath = `assets/uploads/${stamp}-${stem}${ext}`;

  await ghWriteFile(env, repoPath, base64Data, `Upload ${repoPath} via Visago Admin`);
  return { ok: true, path: repoPath, name: `${stamp}-${stem}${ext}` };
}

// ============================================================================
// Main Router
// ============================================================================

export default {
  async fetch(request, env) {
    const cors = getCorsHeaders(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    try {
      // Public health check
      if (request.method === 'GET' && (path === '/' || path === '/api/health')) {
        return jsonRes(
          {
            ok: true,
            service: 'Visago Admin API',
            configured: {
              password: Boolean(env.ADMIN_PASSWORD),
              githubToken: Boolean(env.GITHUB_TOKEN),
              repo: env.GITHUB_OWNER && env.GITHUB_REPO ? `${env.GITHUB_OWNER}/${env.GITHUB_REPO}` : null,
              branch: env.GITHUB_BRANCH || 'main',
            },
          },
          200,
          cors
        );
      }

      // Login
      if (request.method === 'POST' && path === '/api/auth/login') {
        if (!env.ADMIN_PASSWORD) {
          return jsonRes({ error: 'ADMIN_PASSWORD secret is not configured on this Worker.' }, 500, cors);
        }
        const body = await request.json().catch(() => ({}));
        const inputPass = String(body.password || '');
        const [h1, h2] = await Promise.all([sha256Bytes(inputPass), sha256Bytes(String(env.ADMIN_PASSWORD))]);
        if (!timingSafeEqual(h1, h2)) {
          return jsonRes({ error: 'Incorrect admin password.' }, 401, cors);
        }
        const token = await createSessionToken(env);
        return jsonRes({ ok: true, token }, 200, cors);
      }

      // All other /api/* routes require valid Bearer token
      const session = await requireAuth(request, env);
      if (!session) {
        return jsonRes({ error: 'Unauthorized. Please log in.' }, 401, cors);
      }

      if (request.method === 'GET' && path === '/api/auth/verify') {
        return jsonRes({ ok: true, exp: session.exp }, 200, cors);
      }

      // Full CMS state from GitHub
      if (request.method === 'GET' && path === '/api/state') {
        const [{ data: jobsPayload }, { data: scholPayload }, { data: siteConfig }, media] = await Promise.all([
          ghReadJson(env, 'data/jobs.json', {
            meta: { source: 'Visago Career Network', lastSynced: todayIso(), languages: ['ar', 'fr', 'en', 'es'], totalListings: 0 },
            jobs: [],
          }),
          ghReadJson(env, 'data/scholarships.json', { scholarships: [] }),
          ghReadJson(env, 'data/site-config.json', {}),
          ghListMedia(env).catch(() => []),
        ]);

        const { owner, repo, branch } = ghConfig(env);
        return jsonRes(
          {
            jobs: jobsPayload.jobs || [],
            jobsMeta: jobsPayload.meta || {},
            scholarships: scholPayload.scholarships || [],
            siteConfig: siteConfig || {},
            media,
            repo: {
              owner,
              name: repo,
              branch,
              liveUrl: `https://${owner}.github.io/${repo}/`,
            },
          },
          200,
          cors
        );
      }

      // Scrape job offer URL
      if (request.method === 'POST' && path === '/api/scrape') {
        const body = await request.json().catch(() => ({}));
        const extracted = await scrapeUrl(body.url, { useReaderFallback: body.useReaderFallback !== false });
        return jsonRes({ ok: true, extracted }, 200, cors);
      }

      // Translate fields
      if (request.method === 'POST' && path === '/api/translate') {
        const body = await request.json().catch(() => ({}));
        const translated = await translateFields(body.fields || {}, body.target || 'en', body.source || 'auto');
        return jsonRes({ ok: true, translated }, 200, cors);
      }

      // Jobs CRUD
      if (request.method === 'POST' && path === '/api/jobs') {
        const job = await request.json();
        if (!job.id) {
          const base = job.title?.en || job.title?.fr || job.title?.ar || job.organization || 'post';
          job.id = `visago-${slugify(base, 30)}-${Date.now().toString().slice(-6)}`;
        }
        if (!job.publishedAt) job.publishedAt = todayIso();
        if (!job.status) job.status = 'published';

        const { data: updated, commitSha } = await ghUpdateJson(
          env,
          'data/jobs.json',
          { meta: { source: 'Visago Career Network', languages: ['ar', 'fr', 'en', 'es'] }, jobs: [] },
          (payload) => {
            const jobs = Array.isArray(payload.jobs) ? payload.jobs : [];
            const idx = jobs.findIndex((j) => j.id === job.id);
            if (idx >= 0) jobs[idx] = job;
            else jobs.unshift(job);
            return {
              meta: {
                ...(payload.meta || {}),
                source: payload.meta?.source || 'Visago Career Network',
                lastSynced: todayIso(),
                languages: ['ar', 'fr', 'en', 'es'],
                totalListings: jobs.length,
              },
              jobs,
            };
          },
          `Admin: save post ${job.id}`
        );
        return jsonRes({ ok: true, job, totalListings: updated.jobs.length, commitSha }, 200, cors);
      }

      if (request.method === 'PUT' && path.startsWith('/api/jobs/')) {
        const jobId = decodeURIComponent(path.slice('/api/jobs/'.length));
        const job = await request.json();
        job.id = jobId;
        if (!job.publishedAt) job.publishedAt = todayIso();
        if (!job.status) job.status = 'published';

        const { data: updated, commitSha } = await ghUpdateJson(
          env,
          'data/jobs.json',
          { meta: {}, jobs: [] },
          (payload) => {
            const jobs = Array.isArray(payload.jobs) ? payload.jobs : [];
            const idx = jobs.findIndex((j) => j.id === jobId);
            if (idx >= 0) jobs[idx] = job;
            else jobs.unshift(job);
            return {
              meta: { ...(payload.meta || {}), lastSynced: todayIso(), totalListings: jobs.length },
              jobs,
            };
          },
          `Admin: update post ${jobId}`
        );
        return jsonRes({ ok: true, job, totalListings: updated.jobs.length, commitSha }, 200, cors);
      }

      if (request.method === 'DELETE' && path.startsWith('/api/jobs/')) {
        const jobId = decodeURIComponent(path.slice('/api/jobs/'.length));
        const { data: updated, commitSha } = await ghUpdateJson(
          env,
          'data/jobs.json',
          { meta: {}, jobs: [] },
          (payload) => {
            const jobs = (payload.jobs || []).filter((j) => j.id !== jobId);
            return {
              meta: { ...(payload.meta || {}), lastSynced: todayIso(), totalListings: jobs.length },
              jobs,
            };
          },
          `Admin: delete post ${jobId}`
        );
        return jsonRes({ ok: true, totalListings: updated.jobs.length, commitSha }, 200, cors);
      }

      if (request.method === 'POST' && path === '/api/jobs/reorder') {
        const body = await request.json();
        const ids = Array.isArray(body.ids) ? body.ids : [];
        const { commitSha } = await ghUpdateJson(
          env,
          'data/jobs.json',
          { meta: {}, jobs: [] },
          (payload) => {
            const byId = new Map((payload.jobs || []).map((j) => [j.id, j]));
            const reordered = [];
            const seen = new Set();
            for (const id of ids) {
              if (byId.has(id) && !seen.has(id)) {
                reordered.push(byId.get(id));
                seen.add(id);
              }
            }
            for (const j of payload.jobs || []) {
              if (!seen.has(j.id)) reordered.push(j);
            }
            return {
              meta: { ...(payload.meta || {}), lastSynced: todayIso(), totalListings: reordered.length },
              jobs: reordered,
            };
          },
          'Admin: reorder posts'
        );
        return jsonRes({ ok: true, commitSha }, 200, cors);
      }

      // Scholarships CRUD
      if (request.method === 'POST' && path === '/api/scholarships') {
        const item = await request.json();
        if (!item.id) {
          const base = item.title?.en || item.title?.fr || item.title?.ar || 'scholarship';
          item.id = `schol-${slugify(base, 26)}-${Date.now().toString().slice(-5)}`;
        }
        const { commitSha } = await ghUpdateJson(
          env,
          'data/scholarships.json',
          { scholarships: [] },
          (payload) => {
            const list = Array.isArray(payload.scholarships) ? payload.scholarships : [];
            const idx = list.findIndex((s) => s.id === item.id);
            if (idx >= 0) list[idx] = item;
            else list.unshift(item);
            return { scholarships: list };
          },
          `Admin: save scholarship ${item.id}`
        );
        return jsonRes({ ok: true, scholarship: item, commitSha }, 200, cors);
      }

      if (request.method === 'PUT' && path.startsWith('/api/scholarships/')) {
        const sid = decodeURIComponent(path.slice('/api/scholarships/'.length));
        const item = await request.json();
        item.id = sid;
        const { commitSha } = await ghUpdateJson(
          env,
          'data/scholarships.json',
          { scholarships: [] },
          (payload) => {
            const list = Array.isArray(payload.scholarships) ? payload.scholarships : [];
            const idx = list.findIndex((s) => s.id === sid);
            if (idx >= 0) list[idx] = item;
            else list.unshift(item);
            return { scholarships: list };
          },
          `Admin: update scholarship ${sid}`
        );
        return jsonRes({ ok: true, scholarship: item, commitSha }, 200, cors);
      }

      if (request.method === 'DELETE' && path.startsWith('/api/scholarships/')) {
        const sid = decodeURIComponent(path.slice('/api/scholarships/'.length));
        const { commitSha } = await ghUpdateJson(
          env,
          'data/scholarships.json',
          { scholarships: [] },
          (payload) => ({
            scholarships: (payload.scholarships || []).filter((s) => s.id !== sid),
          }),
          `Admin: delete scholarship ${sid}`
        );
        return jsonRes({ ok: true, commitSha }, 200, cors);
      }

      // Site Config
      if (request.method === 'PUT' && path === '/api/site-config') {
        const cfg = await request.json();
        const { commitSha } = await ghUpdateJson(
          env,
          'data/site-config.json',
          {},
          () => cfg,
          'Admin: update site configuration'
        );
        return jsonRes({ ok: true, siteConfig: cfg, commitSha }, 200, cors);
      }

      // Upload local image (data URL) -> GitHub assets/uploads/
      if (request.method === 'POST' && path === '/api/upload') {
        const body = await request.json();
        const dataUrl = String(body.dataUrl || '');
        const m = dataUrl.match(/^data:([^;]+);base64,(.+)$/s);
        if (!m) return jsonRes({ error: 'Invalid image data URL.' }, 400, cors);
        const mime = m[1].toLowerCase();
        const b64 = m[2].replace(/\s+/g, '');
        if ((b64.length * 3) / 4 > MAX_UPLOAD_BYTES) {
          return jsonRes({ error: 'Image too large (max 10 MB).' }, 400, cors);
        }
        const filename = body.filename || `upload${guessExtFromMime(mime)}`;
        const result = await uploadImageToGitHub(env, b64, filename);
        return jsonRes(result, 200, cors);
      }

      // Download remote scraped image -> GitHub assets/uploads/
      if (request.method === 'POST' && path === '/api/download-image') {
        const body = await request.json();
        const imgUrl = validatePublicUrl(body.url);
        const imgRes = await fetch(imgUrl, {
          redirect: 'follow',
          headers: { 'User-Agent': BROWSER_UA, Accept: 'image/*,*/*;q=0.8' },
        });
        if (!imgRes.ok) return jsonRes({ error: `Image download failed (HTTP ${imgRes.status})` }, 400, cors);
        const buf = new Uint8Array(await imgRes.arrayBuffer());
        if (buf.byteLength > MAX_UPLOAD_BYTES) return jsonRes({ error: 'Image exceeds 10 MB limit.' }, 400, cors);
        const mime = imgRes.headers.get('Content-Type') || 'image/jpeg';
        const ext = guessExtFromMime(mime);
        const prefix = body.prefix || 'imported';
        const result = await uploadImageToGitHub(env, bytesToBase64(buf), `${prefix}${ext}`);
        return jsonRes(result, 200, cors);
      }

      // Delete uploaded media
      if (request.method === 'DELETE' && path === '/api/media') {
        const rel = url.searchParams.get('path') || '';
        if (!rel.startsWith('assets/uploads/') || rel.includes('..')) {
          return jsonRes({ error: 'Only files inside assets/uploads/ can be deleted.' }, 400, cors);
        }
        await ghDeleteFile(env, rel, `Admin: delete ${rel}`);
        return jsonRes({ ok: true }, 200, cors);
      }

      return jsonRes({ error: 'Not found' }, 404, cors);
    } catch (err) {
      return jsonRes({ error: err?.message || 'Internal server error' }, 500, cors);
    }
  },
};
