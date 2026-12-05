/**
 * Visago Direct GitHub Engine (Zero-Backend Mode)
 * Runs 100% in the browser on GitHub Pages — no Cloudflare, no Vercel, no external server.
 *
 * - Reads & writes data/jobs.json, data/scholarships.json, data/site-config.json, assets/uploads/*
 *   directly through the GitHub Contents API using your personal access token (stored only in your browser).
 * - Scrapes job offer URLs using dual strategy:
 *     1) Raw HTML via public CORS proxy (extracts JSON-LD JobPosting, OpenGraph, logos & images)
 *     2) Jina Reader (r.jina.ai) for JS-rendered sites (LinkedIn, Indeed, Workday, React career pages)
 * - Auto-translates fields into AR / FR / EN / ES using CORS-enabled Google Translate + MyMemory fallback.
 */

const ALLOWED_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg', '.avif']);
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

// ============================================================================
// UTF-8 Base64 & General Helpers
// ============================================================================

function bytesToBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function utf8ToBase64(str) {
  return bytesToBase64(new TextEncoder().encode(str));
}

function base64ToUtf8(b64) {
  const clean = (b64 || '').replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes);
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

// ============================================================================
// GitHub Contents API (Browser -> api.github.com directly)
// ============================================================================

async function ghFetch(cfg, apiPath, options = {}) {
  const res = await fetch(`https://api.github.com${apiPath}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(options.headers || {}),
    },
  });
  return res;
}

export async function verifyDirectGitHub(cfg) {
  if (!cfg.owner || !cfg.repo || !cfg.token) {
    throw new Error('Please enter your GitHub repository (owner/repo) and Personal Access Token.');
  }
  const res = await ghFetch(cfg, `/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}`);
  if (res.status === 401) throw new Error('Invalid or expired GitHub Token.');
  if (res.status === 404) throw new Error(`Repository "${cfg.owner}/${cfg.repo}" not found or token lacks access.`);
  if (!res.ok) throw new Error(`GitHub check failed (HTTP ${res.status}).`);

  const repoInfo = await res.json();
  if (repoInfo.permissions && repoInfo.permissions.push === false) {
    throw new Error('This token is read-only. Enable "Contents: Read and write" on the token.');
  }
  return {
    ok: true,
    owner: repoInfo.owner?.login || cfg.owner,
    repo: repoInfo.name || cfg.repo,
    defaultBranch: repoInfo.default_branch || cfg.branch || 'main',
    liveUrl: `https://${repoInfo.owner?.login || cfg.owner}.github.io/${repoInfo.name || cfg.repo}/`,
  };
}

async function ghReadJson(cfg, repoPath, fallback) {
  const encodedPath = repoPath.split('/').map(encodeURIComponent).join('/');
  const res = await ghFetch(
    cfg,
    `/repos/${cfg.owner}/${cfg.repo}/contents/${encodedPath}?ref=${encodeURIComponent(cfg.branch)}&_t=${Date.now()}`
  );
  if (res.status === 404) return { data: fallback, sha: null };
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`GitHub read failed (${res.status}) for ${repoPath}: ${txt.slice(0, 180)}`);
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

async function ghWriteFile(cfg, repoPath, base64Content, message, sha = null) {
  const encodedPath = repoPath.split('/').map(encodeURIComponent).join('/');
  const payload = {
    message: message || `Update ${repoPath} via Visago Admin`,
    content: base64Content,
    branch: cfg.branch,
  };
  if (sha) payload.sha = sha;

  const res = await ghFetch(cfg, `/repos/${cfg.owner}/${cfg.repo}/contents/${encodedPath}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const txt = await res.text();
    const err = new Error(`GitHub write failed (${res.status}): ${txt.slice(0, 220)}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

async function ghUpdateJson(cfg, repoPath, fallback, mutateFn, commitMessage) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data, sha } = await ghReadJson(cfg, repoPath, fallback);
    const updated = await mutateFn(data);
    const jsonStr = JSON.stringify(updated, null, 2) + '\n';
    try {
      const commitRes = await ghWriteFile(cfg, repoPath, utf8ToBase64(jsonStr), commitMessage, sha);
      return { data: updated, commitSha: commitRes?.commit?.sha || '' };
    } catch (err) {
      if (err.status === 409 && attempt === 0) continue;
      throw err;
    }
  }
}

async function ghListMedia(cfg) {
  const dirs = ['assets/uploads', 'assets/images', 'assets'];
  const items = [];
  const seen = new Set();

  for (const dir of dirs) {
    const res = await ghFetch(
      cfg,
      `/repos/${cfg.owner}/${cfg.repo}/contents/${dir}?ref=${encodeURIComponent(cfg.branch)}`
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

async function ghDeleteFile(cfg, repoPath, message) {
  const encodedPath = repoPath.split('/').map(encodeURIComponent).join('/');
  const getRes = await ghFetch(
    cfg,
    `/repos/${cfg.owner}/${cfg.repo}/contents/${encodedPath}?ref=${encodeURIComponent(cfg.branch)}`
  );
  if (getRes.status === 404) return { ok: true };
  if (!getRes.ok) throw new Error(`File not found (${getRes.status})`);
  const meta = await getRes.json();

  const delRes = await ghFetch(cfg, `/repos/${cfg.owner}/${cfg.repo}/contents/${encodedPath}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: message || `Delete ${repoPath} via Visago Admin`,
      sha: meta.sha,
      branch: cfg.branch,
    }),
  });
  if (!delRes.ok) throw new Error(`Delete failed (${delRes.status})`);
  return { ok: true };
}

async function ghUploadImage(cfg, base64Data, filename) {
  const extMatch = String(filename || '').toLowerCase().match(/(\.[a-z0-9]+)$/);
  const ext = extMatch && ALLOWED_IMAGE_EXTS.has(extMatch[1]) ? extMatch[1] : '.jpg';
  const stem = slugify(String(filename || 'image').replace(/\.[^.]+$/, ''), 28);
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const repoPath = `assets/uploads/${stamp}-${stem}${ext}`;
  await ghWriteFile(cfg, repoPath, base64Data, `Upload ${repoPath} via Visago Admin`);
  return { ok: true, path: repoPath, name: `${stamp}-${stem}${ext}` };
}

// ============================================================================
// Client-Side Smart Job Offer Scraper (Zero Backend!)
// ============================================================================

function validatePublicUrl(rawUrl) {
  let u = String(rawUrl || '').trim();
  if (!u) throw new Error('Please paste a valid job offer URL.');
  if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
  let parsed;
  try {
    parsed = new URL(u);
  } catch {
    throw new Error('Invalid URL format.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('URL must start with http:// or https://');
  }
  return parsed.toString();
}

function decodeEntities(str) {
  if (!str) return '';
  if (typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(`<!doctype html><body>${str}`, 'text/html');
      return doc.body.textContent || '';
    } catch {}
  }
  return String(str)
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&nbsp;', ' ');
}

function cleanWs(str) {
  return decodeEntities(str).replace(/\s+/g, ' ').trim();
}

function stripHtml(raw) {
  if (!raw) return '';
  const s = String(raw)
    .replace(/<(script|style|noscript|svg|iframe|template)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/tr|\/h[1-6]|\/section|\/article)[^>]*>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<[^>]+>/g, ' ');
  return decodeEntities(s)
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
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

function detectLanguage(text) {
  const s = String(text || '');
  const arCount = (s.match(/[\u0600-\u06FF]/g) || []).length;
  if (arCount > 18) return 'ar';
  const low = s.toLowerCase();
  const frHits = (low.match(/\b(poste|missions|profil|recrutement|concours|candidature|entreprise|salaire|compétences|stage|maroc|expérience)\b/g) || []).length;
  const esHits = (low.match(/\b(puesto|requisitos|empresa|salario|candidato|experiencia|empleo|contrato|funciones|ubicación)\b/g) || []).length;
  const enHits = (low.match(/\b(responsibilities|requirements|experience|salary|apply|position|company|skills|qualifications|benefits)\b/g) || []).length;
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
  if (dmyM) return `${dmyM[3]}-${dmyM[2].padStart(2, '0')}-${dmyM[1].padStart(2, '0')}`;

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
  const namedM = s.match(/(?:deadline|date limite|clôture|avant le|آخر أجل)[^\n]{0,45}?(\d{1,2})\s+([a-zA-Zéûôîàç\u0600-\u06FF]+)\s+(20\d{2})/i);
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
  const m = String(text || '').match(/(\d{1,4})\s*(?:postes?|places?|positions?|openings?|منصب|مناصب|vacantes?)/i);
  if (m) {
    const n = parseInt(m[1], 10);
    if (n > 0 && n <= 10000) return n;
  }
  return 1;
}

function inferMetadata(fullText, url, ldEmploymentType = '') {
  const low = `${fullText} ${url} ${ldEmploymentType}`.toLowerCase();

  const visaSponsored =
    /\b(visa\s*sponsor|work\s*permit|lmia|eimt|relocation\s*package|blue\s*card|carte\s*bleue|chancenkarte|تأشيرة\s*عمل|عقد\s*عمل\s*بالخارج|parrainage\s*visa)\b/i.test(low);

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
  return { visaSponsored, contractKey, contractLabel, diplomaKey, diplomaLabel, category, sectorGroup, locationKey, locationHint };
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
    if (benRe.test(b) && benefits.length < 6) benefits.push(b);
    else if (reqRe.test(b) && requirements.length < 8) requirements.push(b);
    else if (missions.length < 8) missions.push(b);
  }
  return { missions, requirements, benefits };
}

async function fetchHtmlViaProxy(targetUrl) {
  const proxies = [
    `https://api.allorigins.win/raw?url=${encodeURIComponent(targetUrl)}`,
    `https://corsproxy.io/?url=${encodeURIComponent(targetUrl)}`,
  ];
  for (const pUrl of proxies) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 11000);
      const res = await fetch(pUrl, { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        const txt = await res.text();
        if (txt && txt.length > 250 && /<html|<head|<body|<meta/i.test(txt)) {
          return txt.slice(0, 600000);
        }
      }
    } catch {
      // try next proxy
    }
  }
  return '';
}

async function fetchViaJinaReader(targetUrl) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14000);
    const res = await fetch(`https://r.jina.ai/${targetUrl}`, {
      headers: { Accept: 'text/plain' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return '';
    const txt = await res.text();
    return txt && txt.length > 100 ? txt.slice(0, 28000) : '';
  } catch {
    return '';
  }
}

function parseHtmlDocument(html, baseUrl) {
  const meta = {};
  const ldBlocks = [];
  const images = [];
  const seenImg = new Set();

  const pushImg = (rawUrl, alt = '', role = 'content', priority = 1) => {
    const abs = resolveAbsUrl(baseUrl, rawUrl);
    if (!abs || seenImg.has(abs)) return;
    if (/\b(pixel|tracker|spacer|1x1|doubleclick|analytics|adsystem)\b/i.test(abs)) return;
    seenImg.add(abs);
    images.push({ url: abs, alt: cleanWs(alt), role, priority });
  };

  let h1 = '';
  let docTitle = '';
  const bullets = [];
  const paragraphs = [];

  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    docTitle = cleanWs(doc.title || '');
    h1 = cleanWs(doc.querySelector('h1')?.textContent || '');

    doc.querySelectorAll('meta').forEach((m) => {
      const k = (m.getAttribute('property') || m.getAttribute('name') || '').toLowerCase().trim();
      const v = cleanWs(m.getAttribute('content') || '');
      if (k && v && !meta[k]) meta[k] = v;
    });

    doc.querySelectorAll('script[type*="ld+json"]').forEach((sc) => {
      try {
        const parsed = JSON.parse(sc.textContent || '');
        const flatten = (n) => {
          if (!n) return;
          if (Array.isArray(n)) n.forEach(flatten);
          else if (typeof n === 'object') {
            ldBlocks.push(n);
            if (Array.isArray(n['@graph'])) n['@graph'].forEach(flatten);
          }
        };
        flatten(parsed);
      } catch {}
    });

    doc.querySelectorAll('link[rel*="icon"]').forEach((l) => {
      pushImg(l.getAttribute('href'), 'Icon', 'logo', 5);
    });

    doc.querySelectorAll('img').forEach((im) => {
      if (images.length >= 24) return;
      const src = im.getAttribute('data-src') || im.getAttribute('data-lazy-src') || im.getAttribute('src') || '';
      const alt = im.getAttribute('alt') || '';
      const cls = `${im.className || ''} ${im.id || ''} ${alt}`;
      const isLogo = /logo|brand|employer|company|avatar/i.test(cls);
      pushImg(src, alt, isLogo ? 'logo' : 'content', isLogo ? 6 : 3);
    });

    const mainRoot = doc.querySelector('article') || doc.querySelector('main') || doc.body;
    if (mainRoot) {
      mainRoot.querySelectorAll('li').forEach((li) => {
        if (bullets.length >= 40) return;
        const t = cleanWs(li.textContent || '');
        if (t.length >= 12 && t.length <= 280) bullets.push(t);
      });
      mainRoot.querySelectorAll('p').forEach((p) => {
        if (paragraphs.length >= 30) return;
        const t = cleanWs(p.textContent || '');
        if (t.length >= 30) paragraphs.push(t);
      });
    }
  }

  const jobLd = ldBlocks.find((b) => /JobPosting/i.test(Array.isArray(b['@type']) ? b['@type'].join(',') : String(b['@type'] || '')));
  if (jobLd?.hiringOrganization?.logo) {
    const lg = jobLd.hiringOrganization.logo;
    pushImg(typeof lg === 'string' ? lg : lg.url || lg.contentUrl, jobLd.hiringOrganization.name || 'Logo', 'logo', 10);
  }
  if (meta['og:image']) pushImg(meta['og:image'], meta['og:image:alt'] || 'Cover', 'cover', 9);
  if (meta['twitter:image']) pushImg(meta['twitter:image'], 'Cover', 'cover', 8);

  images.sort((a, b) => b.priority - a.priority);
  return { meta, jobLd, h1, docTitle, bullets, paragraphs, images: images.slice(0, 18) };
}

export async function scrapeUrlDirect(rawUrl, options = {}) {
  const url = validatePublicUrl(rawUrl);
  const parsedUrl = new URL(url);
  const hostLabel = parsedUrl.hostname.replace(/^www\./, '');
  const signals = [];

  // Run HTML proxy fetch + optional Jina Reader in parallel for speed and maximum coverage
  const useReader = options.useReaderFallback !== false;
  const [html, readerMd] = await Promise.all([
    fetchHtmlViaProxy(url),
    useReader ? fetchViaJinaReader(url) : Promise.resolve(''),
  ]);

  if (!html && !readerMd) {
    throw new Error('Could not fetch this URL from the browser (site blocked proxies). Try pasting the job details manually in Post Builder.');
  }

  const parsed = html
    ? parseHtmlDocument(html, url)
    : { meta: {}, jobLd: null, h1: '', docTitle: '', bullets: [], paragraphs: [], images: [] };

  const { meta, jobLd } = parsed;
  if (jobLd) signals.push('JSON-LD JobPosting');
  if (readerMd) signals.push('Smart Reader');

  // Parse markdown title & images from Jina Reader
  let mdTitle = '';
  let mdBody = '';
  const mdImages = [];
  if (readerMd) {
    const tMatch = readerMd.match(/^Title:\s*(.+)$/m);
    if (tMatch) mdTitle = cleanWs(tMatch[1]);
    const idx = readerMd.indexOf('Markdown Content:');
    const rawMd = idx >= 0 ? readerMd.slice(idx + 17) : readerMd;

    const imgRe = /!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g;
    let im;
    while ((im = imgRe.exec(rawMd)) && mdImages.length < 12) {
      const u = im[2];
      if (!/\b(pixel|tracker|spacer|1x1|doubleclick|analytics)\b/i.test(u)) {
        mdImages.push({ url: u, alt: cleanWs(im[1]), role: /logo/i.test(im[1] + u) ? 'logo' : 'content', priority: 4 });
      }
    }

    mdBody = rawMd
      .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  let title =
    cleanWs(jobLd?.title) ||
    cleanWs(meta['og:title']) ||
    parsed.h1 ||
    mdTitle ||
    parsed.docTitle ||
    `Opportunity at ${hostLabel}`;

  let organization =
    cleanWs(jobLd?.hiringOrganization?.name) ||
    cleanWs(meta['og:site_name']) ||
    hostLabel.split('.')[0].replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

  let ldLocation = '';
  if (jobLd?.jobLocation) {
    const jl = Array.isArray(jobLd.jobLocation) ? jobLd.jobLocation[0] : jobLd.jobLocation;
    const addr = jl?.address || jl;
    if (typeof addr === 'string') ldLocation = cleanWs(addr);
    else if (addr && typeof addr === 'object') {
      ldLocation = [addr.addressLocality, addr.addressRegion, addr.addressCountry?.name || addr.addressCountry]
        .filter(Boolean)
        .map(cleanWs)
        .join(', ');
    }
  }

  let bodyText = '';
  let bullets = [...parsed.bullets];
  if (jobLd?.description) {
    bodyText = stripHtml(jobLd.description);
    const ldBullets = bodyText.split('\n').filter((l) => /^[-•*]\s+/.test(l)).map((l) => l.replace(/^[-•*]\s+/, ''));
    if (ldBullets.length) bullets = ldBullets;
  }
  if (bodyText.length < 180 && parsed.paragraphs.length) {
    bodyText = parsed.paragraphs.slice(0, 14).join('\n\n');
  }
  if (bodyText.length < 220 && mdBody.length > bodyText.length) {
    bodyText = mdBody.slice(0, 4800);
  }
  if (!bullets.length && mdBody) {
    bullets = mdBody
      .split('\n')
      .filter((l) => /^\s*[-*•]\s+/.test(l))
      .map((l) => l.replace(/^\s*[-*•]\s+/, '').trim());
  }

  // Merge images from HTML + Jina Reader
  const mergedImages = [...parsed.images];
  const seenUrls = new Set(mergedImages.map((i) => i.url));
  for (const img of mdImages) {
    if (!seenUrls.has(img.url)) {
      seenUrls.add(img.url);
      mergedImages.push(img);
    }
  }

  const combinedText = `${title}\n${meta['og:description'] || meta.description || ''}\n${bodyText}`;
  const detectedLang = detectLanguage(combinedText);
  const salary = extractSalary(combinedText, jobLd?.baseSalary);
  const deadline = extractDeadline(combinedText, jobLd?.validThrough);
  const positions = extractPositions(combinedText);
  const inferred = inferMetadata(combinedText, url, jobLd?.employmentType || '');
  const { missions, requirements, benefits } = splitBullets(bullets);

  if (salary) signals.push('Salary Detected');
  if (deadline) signals.push('Deadline Found');
  if (inferred.visaSponsored) signals.push('Visa Sponsored');
  if (mergedImages.length) signals.push(`${mergedImages.length} Images`);

  let summary = cleanWs(meta['og:description'] || meta.description || '');
  if (!summary && bodyText) {
    summary = bodyText.split('\n').find((l) => l.length > 40) || bodyText.slice(0, 260);
  }
  if (summary.length > 320) summary = summary.slice(0, 317).trim() + '...';

  const coverCandidate = mergedImages.find((i) => i.role === 'cover') || mergedImages.find((i) => i.role === 'content') || null;
  const logoCandidate = mergedImages.find((i) => i.role === 'logo') || null;

  const orgShort =
    organization
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0])
      .join('')
      .toUpperCase() || 'VG';

  return {
    sourceUrl: url,
    host: hostLabel,
    sourceTag: `Visago · ${hostLabel}`,
    detectedLang,
    signals,
    title,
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
    images: mergedImages.slice(0, 18),
    selectedCover: coverCandidate ? coverCandidate.url : '',
    selectedLogo: logoCandidate ? logoCandidate.url : '',
  };
}

// ============================================================================
// Client-Side 4-Language Auto-Translator
// ============================================================================

async function translateSingle(text, target, source = 'auto') {
  const clean = String(text || '').trim();
  if (!clean || source === target) return clean;
  if (clean.length > 1600) {
    const parts = clean.split(/\n{2,}/);
    const out = [];
    for (const part of parts) {
      if (part.trim()) out.push(await translateSingle(part, target, source));
    }
    return out.join('\n\n');
  }
  try {
    const params = new URLSearchParams({ client: 'gtx', sl: source || 'auto', tl: target, dt: 't', q: clean });
    const res = await fetch(`https://translate.googleapis.com/translate_a/single?${params.toString()}`);
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.[0])) {
        const joined = data[0].map((seg) => (Array.isArray(seg) ? seg[0] || '' : '')).join('');
        if (joined.trim()) return joined.trim();
      }
    }
  } catch {}
  try {
    const sl = source === 'auto' ? 'en' : source;
    const mmRes = await fetch(
      `https://api.mymemory.translated.net/get?q=${encodeURIComponent(clean.slice(0, 480))}&langpair=${sl}|${target}`
    );
    if (mmRes.ok) {
      const mm = await mmRes.json();
      if (mm?.responseData?.translatedText) return mm.responseData.translatedText;
    }
  } catch {}
  return clean;
}

async function translateFieldsDirect(fields, target, source = 'auto') {
  const out = {};
  await Promise.all(
    Object.entries(fields || {}).map(async ([k, v]) => {
      if (Array.isArray(v)) {
        out[k] = await Promise.all(v.map((x) => (String(x || '').trim() ? translateSingle(String(x), target, source) : '')));
      } else if (typeof v === 'string') {
        out[k] = v.trim() ? await translateSingle(v, target, source) : '';
      } else {
        out[k] = v;
      }
    })
  );
  return out;
}

async function downloadRemoteImageDirect(cfg, rawUrl, prefix = 'imported') {
  const imgUrl = validatePublicUrl(rawUrl);
  const candidates = [
    imgUrl,
    `https://api.allorigins.win/raw?url=${encodeURIComponent(imgUrl)}`,
    `https://corsproxy.io/?url=${encodeURIComponent(imgUrl)}`,
  ];
  for (const u of candidates) {
    try {
      const res = await fetch(u);
      if (!res.ok) continue;
      const mime = (res.headers.get('Content-Type') || '').toLowerCase();
      if (mime && !mime.startsWith('image/') && !mime.includes('octet-stream')) continue;
      const buf = new Uint8Array(await res.arrayBuffer());
      if (!buf.byteLength || buf.byteLength > MAX_UPLOAD_BYTES) continue;
      const ext = guessExtFromMime(mime || 'image/jpeg');
      return await ghUploadImage(cfg, bytesToBase64(buf), `${prefix}${ext}`);
    } catch {}
  }
  throw new Error('Remote host blocked direct image copy; you can keep the external image URL or upload manually.');
}

// ============================================================================
// Unified Router matching the Worker & Local API Surface
// ============================================================================

async function fetchRawViaProxy(targetUrl) {
  const proxies = [
    `https://api.allorigins.win/raw?url=${encodeURIComponent(targetUrl)}`,
    `https://corsproxy.io/?url=${encodeURIComponent(targetUrl)}`,
  ];
  for (const pUrl of proxies) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      const res = await fetch(pUrl, { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        const txt = await res.text();
        if (txt && txt.length > 120) return txt.slice(0, 750000);
      }
    } catch {
      // try next proxy
    }
  }
  return '';
}

function normalizeUrlKey(u) {
  try {
    const p = new URL(u);
    p.hash = '';
    const cleanPath = p.pathname.replace(/\/+$/, '') || '/';
    return `${p.origin.toLowerCase()}${cleanPath}${p.search}`;
  } catch {
    return String(u || '').trim();
  }
}

export async function discoverSiteLinksDirect(rawUrl, options = {}) {
  const baseUrl = validatePublicUrl(rawUrl);
  const parsedBase = new URL(baseUrl);
  const baseHost = parsedBase.hostname.replace(/^www\./, '').toLowerCase();
  const sameDomainOnly = options.sameDomainOnly !== false;
  const maxLinks = Math.min(100, Math.max(5, Number(options.maxLinks) || 60));

  const [rawText, readerMd] = await Promise.all([
    fetchRawViaProxy(baseUrl),
    fetchViaJinaReader(baseUrl),
  ]);

  if (!rawText && !readerMd) {
    throw new Error('Could not reach this site to scan its links. Try a category/RSS page or paste individual links.');
  }

  const candidates = new Map(); // normalizedUrl -> { url, title, score, source }
  const noisePathRe = /\/(login|signin|sign-in|signup|sign-up|register|logout|account|profile|cart|checkout|privacy|terms|cookie|contact|about|faq|help|wp-login|wp-admin|feed|rss|tag|tags|author|category|categories|page\/\d+|search|sitemap|share|sharer)(\/|$|\?)/i;
  const noiseExtRe = /\.(jpg|jpeg|png|gif|webp|svg|ico|pdf|zip|rar|mp4|mp3|css|js|xml|json)(\?|$)/i;
  const socialHostRe = /(facebook\.com|twitter\.com|x\.com|instagram\.com|youtube\.com|tiktok\.com|wa\.me|whatsapp\.com|t\.me|telegram\.me|pinterest\.com|mailto:|javascript:)/i;
  const jobUrlRe = /(job|offre|offer|emploi|concours|wadifa|recrut|stage|pfe|career|vacanc|opportunit|bourse|scholarship|annonce|post|position|hiring|apply|202\d)/i;
  const jobTitleRe = /(recrut|concours|emploi|offre|stage|pfe|job|hiring|engineer|ing[eé]nieur|d[eé]veloppeur|infirmier|technicien|comptable|commercial|manager|assistant|directeur|bourse|scholarship|مباراة|توظيف|وظيفة|عرض عمل|تدريب|مهندس|تقني|ممرض|منحة)/i;

  const baseNorm = normalizeUrlKey(baseUrl);

  const addCandidate = (candidateUrl, title = '', bonus = 0, source = 'html') => {
    const abs = resolveAbsUrl(baseUrl, candidateUrl);
    if (!abs) return;
    if (socialHostRe.test(abs) || noiseExtRe.test(abs)) return;
    let parsed;
    try {
      parsed = new URL(abs);
    } catch {
      return;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return;
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (sameDomainOnly && host !== baseHost && !host.endsWith(`.${baseHost}`)) return;

    const norm = normalizeUrlKey(abs);
    if (norm === baseNorm) return;
    if (noisePathRe.test(parsed.pathname)) return;
    if (parsed.pathname === '/' && !parsed.search) return;

    const cleanTitle = cleanWs(title).slice(0, 180);
    let score = bonus;
    const segs = parsed.pathname.split('/').filter(Boolean);
    if (segs.length >= 2) score += 2;
    if (jobUrlRe.test(parsed.pathname + parsed.search)) score += 4;
    if (/\d{3,}/.test(parsed.pathname + parsed.search)) score += 2;
    if (cleanTitle.length >= 16 && cleanTitle.length <= 150) score += 3;
    if (jobTitleRe.test(cleanTitle)) score += 4;
    if (cleanTitle.length > 0 && cleanTitle.length < 8) score -= 3;
    if (/^(next|prev|previous|suivant|précédent|lire la suite|read more|voir plus|المزيد|التالي|السابق|accueil|home|\d+)$/i.test(cleanTitle)) {
      score -= 5;
    }

    const existing = candidates.get(norm);
    if (!existing) {
      candidates.set(norm, { url: abs, title: cleanTitle || parsed.pathname, score, source });
    } else {
      if (score > existing.score) existing.score = score;
      if (cleanTitle.length > existing.title.length && cleanTitle.length <= 150) {
        existing.title = cleanTitle;
      }
    }
  };

  // 1. Parse RSS / Atom / Sitemap XML directly if present
  if (rawText && /<(rss|feed|urlset)\b/i.test(rawText.slice(0, 1200))) {
    const itemRe = /<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi;
    let m;
    while ((m = itemRe.exec(rawText))) {
      const block = m[2];
      const t = (block.match(/<title[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i) || [])[1] || '';
      const l =
        (block.match(/<link[^>]*href=["']([^"']+)["']/i) || [])[1] ||
        (block.match(/<link[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/link>/i) || [])[1] ||
        '';
      if (l) addCandidate(l.trim(), t, 8, 'rss');
    }
    const locRe = /<loc[^>]*>([\s\S]*?)<\/loc>/gi;
    while ((m = locRe.exec(rawText))) {
      addCandidate(m[1].trim(), '', 5, 'sitemap');
    }
  }

  // 2. Parse HTML DOM (JSON-LD ItemList, articles, headings, cards, links)
  if (rawText && typeof DOMParser !== 'undefined' && /<html|<body|<a\s/i.test(rawText)) {
    const doc = new DOMParser().parseFromString(rawText, 'text/html');

    // JSON-LD ItemList / JobPosting
    doc.querySelectorAll('script[type*="ld+json"]').forEach((sc) => {
      try {
        const parsed = JSON.parse(sc.textContent || '');
        const walk = (n) => {
          if (!n) return;
          if (Array.isArray(n)) return n.forEach(walk);
          if (typeof n !== 'object') return;
          if (n.url && (n.name || n.title || /JobPosting|ListItem|Article/i.test(String(n['@type'] || '')))) {
            addCandidate(n.url, n.title || n.name || '', 8, 'json-ld');
          }
          if (n.item && typeof n.item === 'object') walk(n.item);
          if (Array.isArray(n.itemListElement)) n.itemListElement.forEach(walk);
          if (Array.isArray(n['@graph'])) n['@graph'].forEach(walk);
        };
        walk(parsed);
      } catch {}
    });

    // Remove nav / footer / header chrome before scanning main anchors
    doc.querySelectorAll('nav, footer, header, script, style').forEach((el) => el.remove());

    doc.querySelectorAll('a[href]').forEach((a) => {
      const href = a.getAttribute('href') || '';
      if (!href || href.startsWith('#')) return;
      const inArticle = Boolean(a.closest('article, .job, .offer, .post, .card, .listing, [class*="job"], [class*="offre"], [class*="post"], [class*="item"]'));
      const inHeading = Boolean(a.closest('h1, h2, h3, h4') || a.querySelector('h1, h2, h3, h4'));
      const headingText = a.querySelector('h1, h2, h3, h4')?.textContent || a.getAttribute('title') || a.textContent || '';
      const bonus = (inArticle ? 3 : 0) + (inHeading ? 4 : 0);
      addCandidate(href, headingText, bonus, inArticle || inHeading ? 'card' : 'html');
    });
  }

  // 3. Parse Jina Reader Markdown links (catches JS-rendered SPA job boards!)
  if (readerMd) {
    const mdIdx = readerMd.indexOf('Markdown Content:');
    const mdBody = mdIdx >= 0 ? readerMd.slice(mdIdx + 17) : readerMd;
    const linkRe = /\[([^\]]{4,180})\]\((https?:\/\/[^)\s]+)\)/g;
    let m;
    while ((m = linkRe.exec(mdBody))) {
      const txt = m[1].replace(/[*_#`]/g, '').trim();
      if (txt.startsWith('!')) continue;
      addCandidate(m[2], txt, 3, 'reader');
    }
  }

  const list = Array.from(candidates.values())
    .filter((item) => item.score >= 1)
    .sort((a, b) => b.score - a.score)
    .slice(0, maxLinks);

  return {
    siteUrl: baseUrl,
    host: baseHost,
    totalFound: list.length,
    links: list,
  };
}

export async function directApi(cfg, path, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const body = options.body || {};

  if (method === 'GET' && path === '/api/state') {
    const [{ data: jobsPayload }, { data: scholPayload }, { data: siteConfig }, media] = await Promise.all([
      ghReadJson(cfg, 'data/jobs.json', {
        meta: { source: 'Visago Career Network', lastSynced: todayIso(), languages: ['ar', 'fr', 'en', 'es'], totalListings: 0 },
        jobs: [],
      }),
      ghReadJson(cfg, 'data/scholarships.json', { scholarships: [] }),
      ghReadJson(cfg, 'data/site-config.json', {}),
      ghListMedia(cfg).catch(() => []),
    ]);
    return {
      jobs: jobsPayload.jobs || [],
      jobsMeta: jobsPayload.meta || {},
      scholarships: scholPayload.scholarships || [],
      siteConfig: siteConfig || {},
      media,
      repo: {
        owner: cfg.owner,
        name: cfg.repo,
        branch: cfg.branch,
        liveUrl: `https://${cfg.owner}.github.io/${cfg.repo}/`,
      },
    };
  }

  if (method === 'POST' && path === '/api/scrape') {
    const extracted = await scrapeUrlDirect(body.url, { useReaderFallback: body.useReaderFallback !== false });
    return { ok: true, extracted };
  }

  if (method === 'POST' && path === '/api/discover') {
    const discovered = await discoverSiteLinksDirect(body.url, {
      sameDomainOnly: body.sameDomainOnly !== false,
      maxLinks: body.maxLinks || 60,
    });
    return { ok: true, ...discovered };
  }

  if (method === 'POST' && path === '/api/jobs/batch') {
    const incoming = Array.isArray(body.jobs) ? body.jobs : [];
    if (!incoming.length) throw new Error('No posts provided in batch.');
    const prepared = incoming.map((raw, i) => {
      const job = { ...raw };
      if (!job.id) {
        const base = job.title?.en || job.title?.fr || job.title?.ar || job.organization || 'post';
        job.id = `visago-${slugify(base, 28)}-${Date.now().toString().slice(-5)}${i}`;
      }
      if (!job.publishedAt) job.publishedAt = todayIso();
      if (!job.status) job.status = 'published';
      return job;
    });

    const sourceHost = body.sourceHost || 'bulk-import';
    const { data: updated } = await ghUpdateJson(
      cfg,
      'data/jobs.json',
      { meta: { source: 'Visago Career Network', languages: ['ar', 'fr', 'en', 'es'] }, jobs: [] },
      (payload) => {
        const existing = Array.isArray(payload.jobs) ? payload.jobs : [];
        const existingUrls = new Set(existing.map((j) => normalizeUrlKey(j.sourceUrl || '')));
        const existingIds = new Set(existing.map((j) => j.id));
        const toInsert = prepared.filter((j) => {
          if (existingIds.has(j.id)) return false;
          if (j.sourceUrl && existingUrls.has(normalizeUrlKey(j.sourceUrl))) return false;
          return true;
        });
        const jobs = [...toInsert, ...existing];
        return {
          meta: { ...(payload.meta || {}), lastSynced: todayIso(), languages: ['ar', 'fr', 'en', 'es'], totalListings: jobs.length },
          jobs,
        };
      },
      `Admin: bulk import ${prepared.length} posts from ${sourceHost}`
    );
    return { ok: true, jobs: prepared, totalListings: updated.jobs.length };
  }

  if (method === 'POST' && path === '/api/translate') {
    const translated = await translateFieldsDirect(body.fields || {}, body.target || 'en', body.source || 'auto');
    return { ok: true, translated };
  }

  if (method === 'POST' && path === '/api/jobs') {
    const job = { ...body };
    if (!job.id) {
      const base = job.title?.en || job.title?.fr || job.title?.ar || job.organization || 'post';
      job.id = `visago-${slugify(base, 30)}-${Date.now().toString().slice(-6)}`;
    }
    if (!job.publishedAt) job.publishedAt = todayIso();
    if (!job.status) job.status = 'published';

    const { data: updated } = await ghUpdateJson(
      cfg,
      'data/jobs.json',
      { meta: { source: 'Visago Career Network', languages: ['ar', 'fr', 'en', 'es'] }, jobs: [] },
      (payload) => {
        const jobs = Array.isArray(payload.jobs) ? payload.jobs : [];
        const idx = jobs.findIndex((j) => j.id === job.id);
        if (idx >= 0) jobs[idx] = job;
        else jobs.unshift(job);
        return {
          meta: { ...(payload.meta || {}), lastSynced: todayIso(), languages: ['ar', 'fr', 'en', 'es'], totalListings: jobs.length },
          jobs,
        };
      },
      `Admin: save post ${job.id}`
    );
    return { ok: true, job, totalListings: updated.jobs.length };
  }

  if (method === 'PUT' && path.startsWith('/api/jobs/')) {
    const jobId = decodeURIComponent(path.slice('/api/jobs/'.length));
    const job = { ...body, id: jobId };
    if (!job.publishedAt) job.publishedAt = todayIso();
    if (!job.status) job.status = 'published';

    const { data: updated } = await ghUpdateJson(
      cfg,
      'data/jobs.json',
      { meta: {}, jobs: [] },
      (payload) => {
        const jobs = Array.isArray(payload.jobs) ? payload.jobs : [];
        const idx = jobs.findIndex((j) => j.id === jobId);
        if (idx >= 0) jobs[idx] = job;
        else jobs.unshift(job);
        return { meta: { ...(payload.meta || {}), lastSynced: todayIso(), totalListings: jobs.length }, jobs };
      },
      `Admin: update post ${jobId}`
    );
    return { ok: true, job, totalListings: updated.jobs.length };
  }

  if (method === 'DELETE' && path.startsWith('/api/jobs/')) {
    const jobId = decodeURIComponent(path.slice('/api/jobs/'.length));
    const { data: updated } = await ghUpdateJson(
      cfg,
      'data/jobs.json',
      { meta: {}, jobs: [] },
      (payload) => {
        const jobs = (payload.jobs || []).filter((j) => j.id !== jobId);
        return { meta: { ...(payload.meta || {}), lastSynced: todayIso(), totalListings: jobs.length }, jobs };
      },
      `Admin: delete post ${jobId}`
    );
    return { ok: true, totalListings: updated.jobs.length };
  }

  if (method === 'POST' && path === '/api/jobs/reorder') {
    const ids = Array.isArray(body.ids) ? body.ids : [];
    await ghUpdateJson(
      cfg,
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
        return { meta: { ...(payload.meta || {}), lastSynced: todayIso(), totalListings: reordered.length }, jobs: reordered };
      },
      'Admin: reorder posts'
    );
    return { ok: true };
  }

  if (method === 'POST' && path === '/api/scholarships') {
    const item = { ...body };
    if (!item.id) {
      const base = item.title?.en || item.title?.fr || item.title?.ar || 'scholarship';
      item.id = `schol-${slugify(base, 26)}-${Date.now().toString().slice(-5)}`;
    }
    await ghUpdateJson(
      cfg,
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
    return { ok: true, scholarship: item };
  }

  if (method === 'PUT' && path.startsWith('/api/scholarships/')) {
    const sid = decodeURIComponent(path.slice('/api/scholarships/'.length));
    const item = { ...body, id: sid };
    await ghUpdateJson(
      cfg,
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
    return { ok: true, scholarship: item };
  }

  if (method === 'DELETE' && path.startsWith('/api/scholarships/')) {
    const sid = decodeURIComponent(path.slice('/api/scholarships/'.length));
    await ghUpdateJson(
      cfg,
      'data/scholarships.json',
      { scholarships: [] },
      (payload) => ({ scholarships: (payload.scholarships || []).filter((s) => s.id !== sid) }),
      `Admin: delete scholarship ${sid}`
    );
    return { ok: true };
  }

  if (method === 'PUT' && path === '/api/site-config') {
    await ghUpdateJson(cfg, 'data/site-config.json', {}, () => body, 'Admin: update site configuration');
    return { ok: true, siteConfig: body };
  }

  if (method === 'POST' && path === '/api/upload') {
    const m = String(body.dataUrl || '').match(/^data:([^;]+);base64,(.+)$/s);
    if (!m) throw new Error('Invalid image data URL.');
    const b64 = m[2].replace(/\s+/g, '');
    if ((b64.length * 3) / 4 > MAX_UPLOAD_BYTES) throw new Error('Image exceeds 10 MB limit.');
    return ghUploadImage(cfg, b64, body.filename || `upload${guessExtFromMime(m[1])}`);
  }

  if (method === 'POST' && path === '/api/download-image') {
    return downloadRemoteImageDirect(cfg, body.url, body.prefix || 'imported');
  }

  if (method === 'DELETE' && path.startsWith('/api/media')) {
    const qs = path.includes('?') ? new URLSearchParams(path.split('?')[1]) : new URLSearchParams();
    const rel = qs.get('path') || '';
    if (!rel.startsWith('assets/uploads/') || rel.includes('..')) {
      throw new Error('Only files inside assets/uploads/ can be deleted.');
    }
    return ghDeleteFile(cfg, rel, `Admin: delete ${rel}`);
  }

  if (method === 'GET' && path === '/api/analytics') {
    const [repoRes, commitsRes, buildsRes] = await Promise.all([
      ghFetch(cfg, `/repos/${cfg.owner}/${cfg.repo}`).catch(() => null),
      ghFetch(cfg, `/repos/${cfg.owner}/${cfg.repo}/commits?sha=${encodeURIComponent(cfg.branch)}&per_page=12`).catch(() => null),
      ghFetch(cfg, `/repos/${cfg.owner}/${cfg.repo}/pages/builds?per_page=5`).catch(() => null),
    ]);
    const repoInfo = repoRes && repoRes.ok ? await repoRes.json() : {};
    const commitsRaw = commitsRes && commitsRes.ok ? await commitsRes.json() : [];
    const buildsRaw = buildsRes && buildsRes.ok ? await buildsRes.json() : [];
    return {
      ok: true,
      repoSizeKb: repoInfo.size || 0,
      defaultBranch: repoInfo.default_branch || cfg.branch,
      pushedAt: repoInfo.pushed_at || '',
      commits: Array.isArray(commitsRaw)
        ? commitsRaw.map((c) => ({
            sha: (c.sha || '').slice(0, 7),
            message: (c.commit?.message || '').split('\n')[0],
            date: c.commit?.author?.date || '',
            author: c.commit?.author?.name || c.author?.login || 'Admin',
          }))
        : [],
      pagesBuilds: Array.isArray(buildsRaw)
        ? buildsRaw.map((b) => ({
            status: b.status || 'unknown',
            createdAt: b.created_at || '',
            durationMs: b.duration || 0,
            error: b.error?.message || '',
          }))
        : [],
    };
  }

  throw new Error(`Unsupported direct API route: ${method} ${path}`);
}
