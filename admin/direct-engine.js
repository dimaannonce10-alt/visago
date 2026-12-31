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

async function resolvePagesLiveUrl(cfg, owner, repo) {
  try {
    const res = await ghFetch(
      cfg,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pages`
    );
    if (res.ok) {
      const info = await res.json();
      if (info.cname) return `https://${String(info.cname).trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '')}/`;
      if (info.html_url) return String(info.html_url).replace(/\/+$/, '') + '/';
    }
  } catch {}
  try {
    const cnameRes = await ghFetch(
      cfg,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/CNAME?ref=${encodeURIComponent(cfg.branch)}`
    );
    if (cnameRes.ok) {
      const meta = await cnameRes.json();
      if (meta.content) {
        const domain = atob(meta.content.replace(/\s+/g, '')).trim().split(/\r?\n/)[0].trim();
        if (domain) return `https://${domain.replace(/^https?:\/\//i, '').replace(/\/+$/, '')}/`;
      }
    }
  } catch {}
  return `https://${owner}.github.io/${repo}/`;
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
  const owner = repoInfo.owner?.login || cfg.owner;
  const repo = repoInfo.name || cfg.repo;
  const liveUrl = await resolvePagesLiveUrl(cfg, owner, repo);
  return {
    ok: true,
    owner,
    repo,
    defaultBranch: repoInfo.default_branch || cfg.branch || 'main',
    liveUrl,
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

function cleanJobTitle(rawTitle, organization = '') {
  let t = cleanWs(rawTitle || '');
  // Strip common site suffixes & job ref IDs
  t = t
    .replace(/\s*[|\-–—]\s*(linkedin|indeed|rekrute|emploi\.ma|dreamjob|alwadifa|glassdoor|workday|careers?|jobs?|apply).*$/i, '')
    .replace(/\s*\((?:h\/f|f\/h|m\/f|f\/m|m\/w\/d|all genders?)\)/gi, '')
    .replace(/\s*[-–_]\s*(?:ref\.?\s*)?#?\d{4,}\b.*$/i, '')
    .replace(/\s+#?\d{5,}$/g, '')
    .trim();
  if (organization) {
    const orgEsc = organization.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    t = t.replace(new RegExp(`\\s*[|\\-–—]\\s*${orgEsc}\\s*$`, 'i'), '').trim();
  }
  // Convert ALL CAPS titles (e.g. "SUPERVISEUR SERVICE") into clean Title Case
  const letters = t.replace(/[^a-zA-ZÀ-ÿ]/g, '');
  if (letters.length >= 6 && letters === letters.toUpperCase()) {
    t = t
      .toLowerCase()
      .replace(/(^|[\s\-\/(])([a-zà-ÿ])/g, (_, sep, ch) => sep + ch.toUpperCase());
  }
  return t || 'Career Opportunity';
}

function cleanLocationLabel(rawLoc, fallbackHint = '') {
  let s = cleanWs(rawLoc || '');
  if (!s) return fallbackHint || 'Morocco';
  // Collapse verbose Moroccan administrative regions into clean City, Morocco
  const citySimplify = [
    [/\b(?:mechouar\s+fes\s+jdid|f[eè]s[-\s]mekn[eè]s)\b/i, 'Fès, Morocco'],
    [/\btangier[\s,]+tanger[-\s]tetouan.*$/i, 'Tangier, Morocco'],
    [/\bmarrake[cs]h[\s,]+marrake[cs]h[-\s]safi.*$/i, 'Marrakech, Morocco'],
    [/\bkenitra[\s,]+rabat[-\s]sal[eé].*$/i, 'Kénitra, Morocco'],
    [/\brabat[\s,]+rabat[-\s]sal[eé].*$/i, 'Rabat, Morocco'],
    [/\bcasablanca[\s,]+casablanca[-\s]settat.*$/i, 'Casablanca, Morocco'],
    [/\bagadir[\s,]+souss[-\s]massa.*$/i, 'Agadir, Morocco'],
  ];
  for (const [re, clean] of citySimplify) {
    if (re.test(s)) return clean;
  }
  return s.replace(/\s*,\s*,+/g, ', ').replace(/^,|,$/g, '').trim();
}

function trimSentenceClean(text, maxLen = 240) {
  const s = cleanWs(text || '');
  if (s.length <= maxLen) return s;
  const slice = s.slice(0, maxLen);
  const lastEnd = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '), slice.lastIndexOf('؛ '));
  if (lastEnd >= Math.floor(maxLen * 0.55)) return slice.slice(0, lastEnd + 1).trim();
  const lastSpace = slice.lastIndexOf(' ');
  return (lastSpace > 40 ? slice.slice(0, lastSpace) : slice).replace(/[,;:\-–]+$/, '').trim() + '…';
}

function isNoiseLine(line) {
  const s = line.trim();
  if (!s || s.length < 3) return true;
  if (/^(https?:\/\/|www\.|#li-)/i.test(s)) return true;
  if (/\[[^\]]+\]\(https?:\/\/[^)]+\)/.test(s) && s.replace(/\[[^\]]+\]\(https?:\/\/[^)]+\)/g, '').trim().length < 20) {
    return true;
  }
  if (/^(date posted|country\/region|country|region|location|city|job id|requisition id|req id|work type|employment type|category|department|apply now|apply|save job|share this job|share|sign in|log in|register|back to|skip to|menu|home|search jobs|posted on|time type|full time|part time|mes favoris|connexion|inscription|se connecter|s'inscrire|faq|contact|contactez[- ]nous|accueil|déposer une annonce|publier une annonce|immobilier|multi[- ]?services|ventes diverses|auto[- ]?moto|boutiques|mon compte|rechercher|offres d'emploi|demandes d'emploi|maroc\s*annonces\.?com)\s*:?$/i.test(s)) {
    return true;
  }
  if (/^(date posted|country\/region|job id|requisition id|req\.?\s*id|posting date|reference)\s*:\s*\S+/i.test(s) && s.length < 65) {
    return true;
  }
  if (/^(20\d{2}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/20\d{2})$/.test(s)) return true;
  if (/\b(cookie policy|privacy policy|terms of use|all rights reserved|accept cookies|manage cookies|javascript is required|browser does not support|powered by workday|powered by oracle|powered by greenhouse|powered by lever)\b/i.test(s)) {
    return true;
  }
  return false;
}

function isCorporateFluff(text) {
  const low = text.toLowerCase();
  return (
    /\b(equal opportunity employer|affirmative action|without regard to race|protected veteran|disability status|reasonable accommodation|e-verify|drug[- ]free workplace|politique d'égalité des chances|non[- ]discrimination)\b/i.test(low) ||
    /\b(most admired companies|world's most|billions? of people|more than \d[\d,\s]+ employees|plus de \d[\d\s]+ collaborateurs|une aventure humaine|a human adventure|more than a story|lear for you|apprenez pour vous|danoners|one planet\.?\s*one health|ready for a better career|perfect time to join|we invite you to experience|passionate about what we do|we work hard for the people)\b/i.test(low)
  );
}

function detectSectionHeading(line) {
  const s = line.replace(/^[#*\-•\s]+/, '').replace(/[:\s]+$/, '').trim();
  if (!s || s.length > 72 || /[.!?]\s+\S/.test(s)) return null;
  if (/^(equal opportunity|diversity|inclusion|eeo|legal notice|disclaimer|mentions légales|how to apply|about the company|about us|qui sommes[- ]nous|à propos de l'entreprise|company overview)/i.test(s)) {
    return 'skip';
  }
  if (/^(roles?\s+and\s+responsibilities|responsibilities|key responsibilities|main responsibilities|daily missions?|what you(?:'ll| will) do|job duties|duties|missions?|vos missions?|missions? principales?|missions? quotidiennes?|activités principales?|tâches|attributions|a ce titre|à ce titre|المهام|المهام الرئيسية|responsabilidades|funciones)/i.test(s)) {
    return 'missions';
  }
  if (/^(requirements?|qualifications?|what you(?:'ll)? bring|your profile|who you are|skills|required skills|education|experience|profil|profil recherché|votre profil|compétences|prérequis|formation|الشروط|المؤهلات|المتطلبات|requisitos|perfil)/i.test(s)) {
    return 'requirements';
  }
  if (/^(benefits?|perks?|what we offer|why join us|compensation|avantages|ce que nous offrons|pourquoi nous rejoindre|المزايا|beneficios|qué ofrecemos)/i.test(s)) {
    return 'benefits';
  }
  if (/^(job description|description de l'emploi|description du poste|about the role|your role|the role|role overview|overview|contexte|le poste|présentation du poste|about you|نبذة عن الوظيفة|descripción del puesto)/i.test(s)) {
    return 'overview';
  }
  return null;
}

function cleanBulletItem(raw) {
  const trimmedRaw = String(raw || '').trim();
  if (/:$/.test(trimmedRaw) && trimmedRaw.length < 60) return '';
  let b = cleanWs(trimmedRaw.replace(/^[\s\-•*▪◦‣✓✔➢➤→\d.)]+/, ''));
  b = b.replace(/[;,\s]+$/, '').trim();
  if (!b || b.length < 12) return '';
  if (isNoiseLine(b) || isCorporateFluff(b)) return '';
  if (b.length > 210) b = trimSentenceClean(b, 200);
  // Capitalize first Latin letter cleanly
  b = b.replace(/^[a-zà-ÿ]/, (c) => c.toUpperCase());
  return b;
}

function structureJobContent(rawText, htmlBullets, metaDesc, context) {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  let section = 'intro';
  const buckets = { intro: [], overview: [], missions: [], requirements: [], benefits: [] };

  for (const rawLine of lines) {
    if (isNoiseLine(rawLine)) continue;
    const heading = detectSectionHeading(rawLine);
    if (heading) {
      section = heading;
      continue;
    }
    if (section === 'skip') continue;
    if (isCorporateFluff(rawLine)) continue;

    // Split inline semicolon-delimited responsibility lists common on French/Moroccan sites
    const subParts =
      rawLine.includes(' ; ') && rawLine.length > 140
        ? rawLine.split(/\s*;\s+/).map((x) => x.trim()).filter(Boolean)
        : [rawLine];

    for (const part of subParts) {
      if (isNoiseLine(part) || isCorporateFluff(part)) continue;
      if (section === 'missions' || section === 'requirements' || section === 'benefits') {
        buckets[section].push(part);
      } else {
        buckets[section].push(part);
      }
    }
  }

  const reqCueRe = /\b(bac\s*\+|dipl[oô]me|degree|master|licence|bachelor|ing[eé]nieur|engineer|experience|exp[eé]rience|\d+\s*(?:years?|ans?)|ma[iî]trise|skills?|knowledge|connaissance|langue|fluent|bilingual|english|fran[cç]ais|arabic|certification|خبرة|شهادة|إتقان|دبلوم|requisitos)\b/i;
  const benCueRe = /\b(salary|salaire|mutuelle|cnss|bonus|prime|remote|hybrid|t[eé]l[eé]travail|ticket|visa|relocation|housing|transport|assurance|health\s*insurance|benefits|avantages|career\s*growth|formation\s*continue|تأمين|سكن|منحة)\b/i;
  const missionVerbRe = /^(manage|lead|oversee|develop|design|maintain|ensure|support|coordinate|monitor|analyze|build|implement|prepare|conduct|diagnose|collaborate|assurer|gérer|piloter|élaborer|participer|développer|maintenir|diagnostiquer|garantir|coordonner|suivre|réaliser|contribuer|optimiser|définir|planifier|superviser|إدارة|تطوير|ضمان|متابعة|تنسيق|الإشراف)/i;

  const dedupPush = (arr, raw, limit) => {
    const clean = cleanBulletItem(raw);
    if (!clean || arr.length >= limit) return;
    const key = clean.toLowerCase().slice(0, 48);
    if (!arr.some((x) => x.toLowerCase().slice(0, 48) === key)) {
      arr.push(clean);
    }
  };

  const missions = [];
  const requirements = [];
  const benefits = [];

  buckets.missions.forEach((x) => dedupPush(missions, x, 6));
  buckets.requirements.forEach((x) => dedupPush(requirements, x, 6));
  buckets.benefits.forEach((x) => dedupPush(benefits, x, 5));

  // Classify any remaining HTML/markdown bullets or verb-led lines from overview/intro
  const extraBullets = [
    ...(htmlBullets || []),
    ...buckets.overview.filter((l) => /^[-•*]\s+/.test(l) || missionVerbRe.test(l)),
    ...buckets.intro.filter((l) => /^[-•*]\s+/.test(l) || missionVerbRe.test(l)),
  ];
  for (const raw of extraBullets) {
    const c = cleanBulletItem(raw);
    if (!c) continue;
    if (benCueRe.test(c) && benefits.length < 5) dedupPush(benefits, c, 5);
    else if (reqCueRe.test(c) && requirements.length < 6) dedupPush(requirements, c, 6);
    else if (missions.length < 6) dedupPush(missions, c, 6);
  }

  // Build crisp Role Overview paragraphs (excluding fluff & bullets already captured!)
  const usedKeys = new Set([...missions, ...requirements, ...benefits].map((x) => x.toLowerCase().slice(0, 44)));
  const overviewCandidates = [...buckets.overview, ...buckets.intro]
    .map((p) => cleanWs(p.replace(/^[-•*]\s+/, '')))
    .filter((p) => p.length >= 65 && !isCorporateFluff(p) && !isNoiseLine(p) && !usedKeys.has(p.toLowerCase().slice(0, 44)));

  // Pick a clean 1–2 sentence executive summary (NEVER empty, NEVER sloppy!)
  let summary = '';
  const cleanMeta = cleanWs(metaDesc || '');
  if (cleanMeta.length >= 55 && cleanMeta.length <= 320 && !isCorporateFluff(cleanMeta) && !cleanMeta.includes(' ; ')) {
    summary = trimSentenceClean(cleanMeta, 240);
  }
  if (!summary && overviewCandidates.length) {
    summary = trimSentenceClean(overviewCandidates[0], 240);
  }
  if (!summary) {
    const lang = context.lang || 'en';
    const templates = {
      ar: `تعلن ${context.org} عن فتح باب الترشيح لمنصب ${context.title} (${context.location}). فرصة مهنية مميزة للانضمام إلى فريق العمل والمساهمة في مشاريع المؤسسة.`,
      fr: `${context.org} recrute un(e) ${context.title} basé(e) à ${context.location}. Rejoignez une équipe dynamique pour piloter les missions clés du poste.`,
      es: `${context.org} busca incorporar un/a ${context.title} en ${context.location}. Oportunidad profesional para liderar proyectos clave en la organización.`,
      en: `${context.org} is hiring a ${context.title} based in ${context.location}. Join the team to drive key operational and technical deliverables.`,
    };
    summary = templates[lang] || templates.en;
  }

  // Concise formatted Role Overview (max 2 short paragraphs, <= 650 chars — NEVER a 5000-char raw page dump!)
  const overviewParas = [];
  let charBudget = 650;
  for (const para of overviewCandidates) {
    if (para.toLowerCase().slice(0, 44) === summary.toLowerCase().slice(0, 44)) continue;
    const trimmed = trimSentenceClean(para, Math.min(340, charBudget));
    if (trimmed.length >= 45) {
      overviewParas.push(trimmed);
      charBudget -= trimmed.length;
    }
    if (overviewParas.length >= 2 || charBudget < 120) break;
  }

  return {
    summary,
    body: overviewParas.join('\n\n'),
    missions,
    requirements,
    benefits,
  };
}

export async function aiRewriteJobWithGemini(apiKey, scraped) {
  const key = String(apiKey || '').trim();
  if (!key) throw new Error('Gemini API key is missing.');

  const prompt = `You are a senior career-portal editor for Visago (a clean, professional 4-language job portal in Arabic, French, English, and Spanish).
Turn the raw scraped job posting below into a crisp, executive, zero-fluff structured listing.

RULES:
- NEVER include webpage noise, navigation text, cookie notices, "Date Posted", "Apply Now", EEO legal footers, or generic corporate PR essays.
- Write a punchy, professional 1-2 sentence "summary" (120-230 chars) in all 4 languages (ar, fr, en, es).
- Write a concise, well-formatted 1-paragraph "body" role overview (max 380 chars) in all 4 languages — DO NOT dump long raw text and DO NOT repeat the bullet lists.
- Extract 4-5 sharp, action-oriented "missions" bullets in all 4 languages.
- Extract 3-5 clear "requirements" bullets (education, experience, skills, languages) in all 4 languages.
- Extract 2-4 concise "benefits" pills in all 4 languages (or reasonable role highlights if benefits aren't listed).
- Clean the title (no job IDs, no ALL CAPS shouting, no "(H/F)" clutter).
- Simplify location to "City, Country" (e.g. "Tangier, Morocco").
- Return ONLY valid JSON matching this exact schema:
{
  "organization": "string",
  "category": "international|public|private|tech|healthcare|banking|internship",
  "contractKey": "cdi|concours|stage-pfe|cdd|freelance",
  "diplomaKey": "bac|bac+2|bac+3|bac+5",
  "locationKey": "casablanca|rabat|tangier|marrakech|fes|agadir|morocco-national|canada|europe|remote",
  "visaSponsored": boolean,
  "positions": number,
  "deadline": "YYYY-MM-DD or empty string",
  "title": {"ar":"","fr":"","en":"","es":""},
  "location": {"ar":"","fr":"","en":"","es":""},
  "contract": {"ar":"","fr":"","en":"","es":""},
  "diploma": {"ar":"","fr":"","en":"","es":""},
  "compensation": {"ar":"","fr":"","en":"","es":""},
  "summary": {"ar":"","fr":"","en":"","es":""},
  "body": {"ar":"","fr":"","en":"","es":""},
  "missions": {"ar":[],"fr":[],"en":[],"es":[]},
  "requirements": {"ar":[],"fr":[],"en":[],"es":[]},
  "benefits": {"ar":[],"fr":[],"en":[],"es":[]}
}

RAW SCRAPED DATA:
URL: ${scraped.sourceUrl || ''}
RAW TITLE: ${scraped.title || ''}
ORGANIZATION: ${scraped.organization || ''}
LOCATION: ${scraped.location || ''}
SALARY: ${scraped.compensation || ''}
DEADLINE: ${scraped.deadline || ''}
RAW PAGE CONTENT:
${String(scraped.rawScrapedText || scraped.body || scraped.summary || '').slice(0, 7500)}`;

  const candidateModels = ['gemini-flash-latest', 'gemini-2.5-flash', 'gemini-flash-lite-latest', 'gemini-2.5-flash-lite'];
  let lastErr = '';

  for (const model of candidateModels) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              responseMimeType: 'application/json',
              temperature: 0.25,
            },
          }),
        }
      );
      if (!res.ok) {
        const errTxt = await res.text();
        lastErr = `${model} (HTTP ${res.status}): ${errTxt.slice(0, 140)}`;
        if (res.status === 400 || res.status === 401 || res.status === 403) {
          throw new Error(lastErr);
        }
        continue;
      }
      const data = await res.json();
      const rawJson = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const cleaned = rawJson.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
      const parsed = JSON.parse(cleaned);
      parsed._modelUsed = model;
      return parsed;
    } catch (err) {
      lastErr = err?.message || String(err);
      if (/HTTP (400|401|403)/.test(lastErr)) throw err;
    }
  }
  throw new Error(`Gemini AI failed: ${lastErr}`);
}

async function fetchHtmlViaProxy(targetUrl) {
  const proxies = [
    `https://api.allorigins.win/raw?url=${encodeURIComponent(targetUrl)}`,
    `https://corsproxy.io/?url=${encodeURIComponent(targetUrl)}`,
    `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(targetUrl)}`,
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

function isBlockedOrLoginPage(title, text) {
  const head = `${title || ''}\n${String(text || '').slice(0, 600)}`.toLowerCase();
  const blockCues =
    /\b(just a moment|attention required|access denied|403 forbidden|verify you are human|are you a robot|captcha|cloudflare ray id|sign in to view|log in to continue|please enable javascript and cookies|security check to access|join linkedin to view)\b/i;
  if (blockCues.test(head) && String(text || '').length < 1800) {
    return true;
  }
  return false;
}

export function extractFromRawTextDirect(rawText, sourceUrl = '', orgHint = '') {
  const text = String(rawText || '').trim();
  if (text.length < 30) {
    throw new Error('Please paste the job offer text (at least a few lines).');
  }
  let hostLabel = 'Direct Paste';
  let cleanUrl = '';
  if (sourceUrl && String(sourceUrl).trim()) {
    try {
      cleanUrl = validatePublicUrl(sourceUrl);
      hostLabel = new URL(cleanUrl).hostname.replace(/^www\./, '');
    } catch {
      cleanUrl = String(sourceUrl).trim();
    }
  }

  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !isNoiseLine(l));
  const rawTitle = lines.find((l) => l.length >= 6 && l.length <= 130 && !isCorporateFluff(l)) || 'Career Opportunity';
  const organization =
    cleanWs(orgHint) ||
    (hostLabel !== 'Direct Paste'
      ? hostLabel.split('.')[0].replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
      : 'Employer');
  const title = cleanJobTitle(rawTitle, organization);
  const detectedLang = detectLanguage(text);
  const salary = extractSalary(text, null);
  const deadline = extractDeadline(text, null);
  const positions = extractPositions(text);
  const inferred = inferMetadata(text, cleanUrl, '');
  const cleanLoc = cleanLocationLabel('', inferred.locationHint);

  const structured = structureJobContent(text, [], '', {
    title,
    org: organization,
    location: cleanLoc,
    lang: detectedLang,
  });

  const signals = ['Pasted Text Extracted', 'Editorial Clean'];
  if (salary) signals.push('Salary Detected');
  if (deadline) signals.push('Deadline Found');
  if (inferred.visaSponsored) signals.push('Visa Sponsored');
  if (structured.missions.length) signals.push(`${structured.missions.length} Missions`);
  if (structured.requirements.length) signals.push(`${structured.requirements.length} Requirements`);

  const defaultCompByLang = {
    ar: inferred.visaSponsored ? 'راتب تنافسي + مرافقة الفيزا' : 'راتب تنافسي حسب الخبرة',
    fr: inferred.visaSponsored ? 'Package compétitif + Relocation Visa' : 'Salaire compétitif selon profil',
    es: inferred.visaSponsored ? 'Salario competitivo + Reubicación Visa' : 'Salario competitivo según perfil',
    en: inferred.visaSponsored ? 'Competitive + Visa Relocation' : 'Competitive (According to profile)',
  };

  const orgShort =
    organization
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0])
      .join('')
      .toUpperCase() || 'VG';

  return {
    sourceUrl: cleanUrl,
    host: hostLabel,
    sourceTag: `Visago · ${hostLabel}`,
    detectedLang,
    signals,
    title,
    organization,
    organizationShort: orgShort.slice(0, 4),
    location: cleanLoc,
    locationKey: inferred.locationKey,
    contractKey: inferred.contractKey,
    contract: inferred.contractLabel,
    diplomaKey: inferred.diplomaKey,
    diploma: inferred.diplomaLabel,
    category: inferred.category,
    sectorGroup: inferred.sectorGroup,
    visaSponsored: inferred.visaSponsored,
    positions,
    compensation: salary || defaultCompByLang[detectedLang] || defaultCompByLang.en,
    deadline,
    publishedAt: todayIso(),
    summary: structured.summary,
    body: structured.body,
    missions: structured.missions,
    requirements: structured.requirements,
    benefits: structured.benefits,
    rawScrapedText: text.slice(0, 8000),
    images: [],
    selectedCover: '',
    selectedLogo: '',
  };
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
  let effectiveBase = baseUrl;

  const pushImg = (rawUrl, alt = '', role = 'content', priority = 1) => {
    const abs = resolveAbsUrl(effectiveBase, rawUrl);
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
    const baseTagHref = doc.querySelector('base[href]')?.getAttribute('href');
    if (baseTagHref) {
      const resolvedBase = resolveAbsUrl(baseUrl, baseTagHref);
      if (resolvedBase) effectiveBase = resolvedBase;
    }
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

    // Remove navigation chrome before reading main offer content
    doc.querySelectorAll('nav, footer, header, aside, script, style, noscript').forEach((el) => el.remove());

    const mainRoot =
      doc.querySelector('.desccatemploi, .description, [class*="job-desc"], [class*="job_desc"], [class*="offer-desc"], [class*="offre-desc"], article, main') ||
      doc.body;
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
      // For sites where the job description is inside plain <div>/<br> blocks instead of <p>
      if (paragraphs.length < 2) {
        const blockText = String(mainRoot.innerText || mainRoot.textContent || '')
          .split(/\n+/)
          .map((l) => cleanWs(l))
          .filter((l) => l.length >= 30 && !isNoiseLine(l));
        blockText.slice(0, 20).forEach((t) => paragraphs.push(t));
      }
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
    throw new Error('This site blocked automated scraping or requires sign-in. Switch to the "Paste Job Text" tab, copy the page text (Cmd+A, Cmd+C), and extract it cleanly in 1 click.');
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

  let organization =
    cleanWs(jobLd?.hiringOrganization?.name) ||
    cleanWs(meta['og:site_name']) ||
    hostLabel.split('.')[0].replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

  let rawTitle =
    cleanWs(jobLd?.title) ||
    cleanWs(meta['og:title']) ||
    parsed.h1 ||
    mdTitle ||
    parsed.docTitle ||
    `Opportunity at ${organization}`;
  let title = cleanJobTitle(rawTitle, organization);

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

  // Collect best raw source text (JSON-LD description > HTML main paragraphs > Jina Reader markdown)
  let rawPageText = '';
  let htmlBullets = [...parsed.bullets];
  if (jobLd?.description) {
    rawPageText = stripHtml(jobLd.description);
    const ldBullets = rawPageText.split('\n').filter((l) => /^[-•*]\s+/.test(l)).map((l) => l.replace(/^[-•*]\s+/, ''));
    if (ldBullets.length) htmlBullets = ldBullets;
  }
  if (rawPageText.length < 180 && parsed.paragraphs.length) {
    rawPageText = parsed.paragraphs.slice(0, 22).join('\n');
  }
  if (rawPageText.length < 220 && mdBody.length > rawPageText.length) {
    rawPageText = mdBody.slice(0, 8000);
  }
  if (!htmlBullets.length && mdBody) {
    htmlBullets = mdBody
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

  if (isBlockedOrLoginPage(title, rawPageText)) {
    throw new Error('This site requires sign-in or blocked automated access (detected login/protection wall). Switch to the "Paste Job Text" tab, copy the offer text from your browser, and extract it cleanly in 1 click.');
  }

  const combinedText = `${title}\n${meta['og:description'] || meta.description || ''}\n${rawPageText}`;
  const detectedLang = detectLanguage(combinedText);
  const salary = extractSalary(combinedText, jobLd?.baseSalary);
  const deadline = extractDeadline(combinedText, jobLd?.validThrough);
  const positions = extractPositions(combinedText);
  const inferred = inferMetadata(combinedText, url, jobLd?.employmentType || '');
  const cleanLoc = cleanLocationLabel(ldLocation, inferred.locationHint);

  // Editorial cleanup & section extraction (NEVER dumps messy raw page text!)
  const structured = structureJobContent(rawPageText, htmlBullets, meta['og:description'] || meta.description || '', {
    title,
    org: organization,
    location: cleanLoc,
    lang: detectedLang,
  });

  if (salary) signals.push('Salary Detected');
  if (deadline) signals.push('Deadline Found');
  if (inferred.visaSponsored) signals.push('Visa Sponsored');
  if (structured.missions.length) signals.push(`${structured.missions.length} Missions`);
  if (structured.requirements.length) signals.push(`${structured.requirements.length} Requirements`);
  if (mergedImages.length) signals.push(`${mergedImages.length} Images`);
  signals.push('Editorial Clean');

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

  const defaultCompByLang = {
    ar: inferred.visaSponsored ? 'راتب تنافسي + مرافقة الفيزا' : 'راتب تنافسي حسب الخبرة',
    fr: inferred.visaSponsored ? 'Package compétitif + Relocation Visa' : 'Salaire compétitif selon profil',
    es: inferred.visaSponsored ? 'Salario competitivo + Reubicación Visa' : 'Salario competitivo según perfil',
    en: inferred.visaSponsored ? 'Competitive + Visa Relocation' : 'Competitive (According to profile)',
  };

  return {
    sourceUrl: url,
    host: hostLabel,
    sourceTag: `Visago · ${hostLabel}`,
    detectedLang,
    signals,
    title,
    organization,
    organizationShort: orgShort.slice(0, 4),
    location: cleanLoc,
    locationKey: inferred.locationKey,
    contractKey: inferred.contractKey,
    contract: inferred.contractLabel,
    diplomaKey: inferred.diplomaKey,
    diploma: inferred.diplomaLabel,
    category: inferred.category,
    sectorGroup: inferred.sectorGroup,
    visaSponsored: inferred.visaSponsored,
    positions,
    compensation: salary || defaultCompByLang[detectedLang] || defaultCompByLang.en,
    deadline,
    publishedAt: todayIso(),
    summary: structured.summary,
    body: structured.body,
    missions: structured.missions,
    requirements: structured.requirements,
    benefits: structured.benefits,
    rawScrapedText: rawPageText.slice(0, 8000),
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
    `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(targetUrl)}`,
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

export function looksLikeSiteOrListingUrl(rawUrl) {
  let u = String(rawUrl || '').trim();
  if (!u) return false;
  if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
  let parsed;
  try {
    parsed = new URL(u);
  } catch {
    return false;
  }
  const path = parsed.pathname.toLowerCase().replace(/\/+$/, '') || '/';
  // Clearly an individual job offer URL -> NOT a listing page
  if (/(\/annonce\/\d+|\/offre[-_]?emploi[-_/]|\/job\/\d+|\/jobs\/\d+|\/offer\/\d+|\/vacancy\/\d+|-\d{5,}(\.html)?$)/i.test(path)) {
    return false;
  }
  // Homepage / root domain
  if (path === '/' || /^\/(fr|en|ar|es)$/.test(path)) return true;
  // Category / search / directory / listing pages
  if (
    /^\/categorie\/\d+\//i.test(path) ||
    /^\/(category|categories|offres(\.html)?|offres-emploi|offres-d-emploi|emploi|emplois|jobs|careers|vacancies|concours|wadifa|recherche-jobs[^/]*|search|listings?)(\/[^/]+)?(\.html)?$/i.test(
      path
    )
  ) {
    return true;
  }
  return false;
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

  let effectiveBase = baseUrl;
  const candidates = new Map(); // normalizedUrl -> { url, title, score, source }
  const noisePathRe =
    /\/(login|signin|sign-in|signup|sign-up|register|logout|account|mon-compte|profile|favoris|connexion|inscription|deposer|publier|boutique|boutiques|cart|checkout|privacy|terms|cookie|contact|about|faq|help|wp-login|wp-admin|feed|rss|tag|tags|author|category|categories|page\/\d+|search|sitemap|share|sharer|immobilier|auto-moto|ventes-diverses|demandes-demploi|demandes-de-stage|formations)(\/|$|\?|\.)/i;
  const noiseExtRe = /\.(jpg|jpeg|png|gif|webp|svg|ico|pdf|zip|rar|mp4|mp3|css|js|xml|json)(\?|$)/i;
  const socialHostRe = /(facebook\.com|twitter\.com|x\.com|instagram\.com|youtube\.com|tiktok\.com|wa\.me|whatsapp\.com|t\.me|telegram\.me|pinterest\.com|mailto:|javascript:)/i;
  const strongOfferUrlRe = /(\/annonce\/\d+\/|\/offre[-_]?emploi|\/job\/|\/jobs\/\d+|\/offer\/|\/concours\/|\/vacancy\/|\/position\/|\/post\/|-\d{4,}(\.html)?$)/i;
  const jobUrlRe = /(job|offre|offer|emploi|concours|wadifa|recrut|stage|pfe|career|vacanc|opportunit|bourse|scholarship|annonce|post|position|hiring|apply|202\d)/i;
  const jobTitleRe = /(recrut|concours|emploi|offre|stage|pfe|job|hiring|engineer|ing[eé]nieur|d[eé]veloppeur|infirmier|technicien|comptable|commercial|manager|assistant|directeur|serveur|caissier|cuisinier|acheteur|merchandiser|op[eé]rateur|h[oô]tesse|responsable|chauffeur|bourse|scholarship|مباراة|توظيف|وظيفة|عرض عمل|تدريب|مهندس|تقني|ممرض|موظف|منحة)/i;

  const baseNorm = normalizeUrlKey(baseUrl);

  const addCandidate = (candidateUrl, title = '', bonus = 0, source = 'html') => {
    const abs = resolveAbsUrl(effectiveBase, candidateUrl);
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
    // Skip classified-site category directory links (e.g. /categorie/309/Emploi/Offres-emploi.html without /annonce/)
    if (/\/categorie\/\d+\//i.test(parsed.pathname) && !/\/annonce\/\d+/i.test(parsed.pathname)) return;
    if (parsed.pathname === '/' && !parsed.search) return;

    const cleanTitle = cleanWs(title).slice(0, 180);
    let score = bonus;
    const segs = parsed.pathname.split('/').filter(Boolean);
    if (segs.length >= 2) score += 2;
    if (strongOfferUrlRe.test(parsed.pathname + parsed.search)) score += 10;
    else if (jobUrlRe.test(parsed.pathname + parsed.search)) score += 4;
    if (/\d{3,}/.test(parsed.pathname + parsed.search)) score += 2;
    if (cleanTitle.length >= 14 && cleanTitle.length <= 150) score += 3;
    if (jobTitleRe.test(cleanTitle)) score += 4;
    if (cleanTitle.length > 0 && cleanTitle.length < 8) score -= 3;
    if (/^(next|prev|previous|suivant|précédent|lire la suite|read more|voir plus|المزيد|التالي|السابق|accueil|home|mes favoris|connexion|inscription|faq|contact|\d+)$/i.test(cleanTitle)) {
      score -= 8;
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

  // 2. Parse HTML DOM (respects <base href>, JSON-LD ItemList, articles, headings, cards, links)
  if (rawText && typeof DOMParser !== 'undefined' && /<html|<body|<a\s/i.test(rawText)) {
    const doc = new DOMParser().parseFromString(rawText, 'text/html');
    const baseTagHref = doc.querySelector('base[href]')?.getAttribute('href');
    if (baseTagHref) {
      const resolvedBase = resolveAbsUrl(baseUrl, baseTagHref);
      if (resolvedBase) effectiveBase = resolvedBase;
    }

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
    const [{ data: jobsPayload }, { data: scholPayload }, { data: siteConfig }, media, liveUrl] = await Promise.all([
      ghReadJson(cfg, 'data/jobs.json', {
        meta: { source: 'Visago Career Network', lastSynced: todayIso(), languages: ['ar', 'fr', 'en', 'es'], totalListings: 0 },
        jobs: [],
      }),
      ghReadJson(cfg, 'data/scholarships.json', { scholarships: [] }),
      ghReadJson(cfg, 'data/site-config.json', {}),
      ghListMedia(cfg).catch(() => []),
      resolvePagesLiveUrl(cfg, cfg.owner, cfg.repo),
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
        liveUrl,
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
