/**
 * Visago Online Admin Panel — Application Logic
 * Connects to the Cloudflare Worker backend (live GitHub Pages) OR local studio server.
 */

import {
  directApi,
  verifyDirectGitHub,
  discoverSiteLinksDirect,
  looksLikeSiteOrListingUrl,
  aiRewriteJobWithGemini,
  extractFromRawTextDirect,
} from './direct-engine.js?v=20261231-11';
import {
  fetchGoogleSheetRows,
  parseExcelOrCsvFile,
  analyzeSpreadsheetRows,
  downloadSampleCsvTemplate,
} from './sheet-importer.js?v=20261231-11';
import {
  isLinkedInUrl,
  extractLinkedInJobId,
  isLinkedInSearchUrl,
  scrapeLinkedInJobDirect,
  searchLinkedInJobsDirect,
  buildLinkedInExtractedFromBookmarklet,
} from './linkedin-scraper.js?v=20261231-11';
import {
  isIndeedUrl,
  scrapeIndeedJobDirect,
  extractIndeedFromPastedText,
  buildIndeedExtractedFromBookmarklet,
  buildUniversalJobBookmarkletHref,
} from './indeed-scraper.js?v=20261231-11';

const LANGS = ['ar', 'fr', 'en', 'es'];
const STORAGE = {
  apiUrl: 'visago_admin_api_url',
  token: 'visago_admin_token',
  theme: 'visago_admin_theme',
  mode: 'visago_admin_mode', // 'direct' | 'worker' | 'local'
  directRepo: 'visago_direct_repo',
  directBranch: 'visago_direct_branch',
  directToken: 'visago_direct_token',
  geminiKey: 'visago_gemini_api_key',
};

const VIEW_META = {
  dashboard: ['Dashboard', 'Live site overview & quick job link scraper'],
  scraper: ['Smart Job Link Scraper', 'Paste any job offer URL to scrape, translate & publish'],
  linkedin: ['LinkedIn 6-Field Scraper', 'Exact extractor for LinkedIn offers — logo, company, title, location, apply link & full description'],
  indeed: ['Indeed.com 6-Field Scraper', 'Exact extractor for Indeed offers — logo, company, title, location, salary, apply link & full description'],
  crawler: ['Whole-Site & Sheet Importer', 'Scan a whole site, paste links, or import Google Sheets / Excel files'],
  posts: ['Posts & Jobs', 'Create custom posts, manage drafts, pin & reorder'],
  scholarships: ['Scholarships', 'Manage international & Moroccan study grants'],
  site: ['Full Site Control', 'Branding, theme colors, hero, banners, contact, legal & SEO'],
  media: ['Media Library', 'Upload, download & manage images hosted on Visago'],
  analytics: ['Analytics & Speed', 'Live PageSpeed Core Web Vitals, uptime, data health & traffic'],
};

const state = {
  mode: 'direct',
  apiBase: '',
  token: '',
  directCfg: { owner: 'dimaannonce10-alt', repo: 'visago', branch: 'main', token: '' },
  view: 'dashboard',
  jobs: [],
  jobsMeta: {},
  scholarships: [],
  siteConfig: {},
  media: [],
  repo: null,

  // Scraper state
  scraped: null,
  scrapedAi4Lang: null,
  scrapedCover: '',
  scrapedLogo: '',
  scrapePreviewMode: 'card', // 'card' | 'page'

  // Dedicated LinkedIn 6-Field Scraper state
  liScraped: null,
  liAi4Lang: null,
  liLogo: '',
  liCover: '',
  liPreviewMode: 'card', // 'card' | 'page'

  // Dedicated Indeed 6-Field Scraper state
  indScraped: null,
  indAi4Lang: null,
  indLogo: '',
  indCover: '',
  indPreviewMode: 'card', // 'card' | 'page'

  // Post Builder state
  editingJob: null,
  edLang: 'ar',
  prevLang: 'ar',

  // Scholarship Editor state
  editingSchol: null,
  schLang: 'ar',

  // Site Config state
  cfgDraft: null,
  cfgLang: 'ar',

  // Media picker callback
  mediaPickCallback: null,

  // Social Share Kit state
  shareJob: null,
  shareLang: 'ar',
  sharePlatform: 'facebook',

  // Full Post Preview Modal state
  previewJob: null,
  previewLang: 'ar',
  previewMode: 'page', // 'page' | 'card'
  previewDevice: 'desktop', // 'desktop' | 'mobile'
  previewCanEdit: false,

  // Analytics telemetry cache
  analyticsRemote: null,

  // Whole-Site Bulk Scraper state
  crawlLinks: [],
  crawlReviewCards: [],
  crawlHost: '',
  crawlRunning: false,
  crawlAbort: false,
};

// ============================================================================
// DOM & Helpers
// ============================================================================

const $ = (id) => document.getElementById(id);

function esc(v) {
  return String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function showToast(msg, duration = 3000) {
  const el = $('admin-toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('is-visible');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.remove('is-visible'), duration);
}

function setSyncStatus(text, busy = false) {
  const chip = $('sync-status-chip');
  if (!chip) return;
  chip.textContent = text;
  chip.classList.toggle('is-busy', busy);
}

function resolveImgSrc(path) {
  if (!path) return '';
  const p = String(path).trim();
  if (/^(https?:|data:|blob:)/i.test(p)) return p;
  const clean = p.replace(/^\.?\//, '');
  // Check if media list has a fresh GitHub downloadUrl (for newly uploaded images before GH Pages rebuilds)
  const mediaItem = state.media.find((m) => m.path === clean);
  if ((state.mode === 'worker' || state.mode === 'direct') && mediaItem?.downloadUrl && clean.startsWith('assets/uploads/')) {
    return mediaItem.downloadUrl;
  }
  if (state.mode === 'local') return `/${clean}`;
  return `../${clean}`;
}

function emptyLocalized(val = '') {
  return { ar: val, fr: val, en: val, es: val };
}

function ensureLocalized(obj, fallback = '') {
  if (typeof obj === 'string') return { ar: obj, fr: obj, en: obj, es: obj };
  const src = obj && typeof obj === 'object' ? obj : {};
  return {
    ar: src.ar ?? fallback,
    fr: src.fr ?? fallback,
    en: src.en ?? fallback,
    es: src.es ?? fallback,
  };
}

function ensureLocalizedList(obj) {
  const src = obj && typeof obj === 'object' ? obj : {};
  return {
    ar: Array.isArray(src.ar) ? [...src.ar] : [],
    fr: Array.isArray(src.fr) ? [...src.fr] : [],
    en: Array.isArray(src.en) ? [...src.en] : [],
    es: Array.isArray(src.es) ? [...src.es] : [],
  };
}

function loc(field, lang = 'ar') {
  if (!field) return '';
  if (typeof field === 'string') return field;
  return field[lang] || field.ar || field.en || field.fr || field.es || '';
}

function renderSafeRichPreview(raw) {
  if (!raw || !String(raw).trim()) return '';
  return String(raw)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      let html = esc(line).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
      if (line.startsWith('### ')) return `<h5>${html.slice(4)}</h5>`;
      if (line.startsWith('## ')) return `<h4>${html.slice(3)}</h4>`;
      if (line.startsWith('> ')) return `<blockquote>${html.slice(2)}</blockquote>`;
      if (/^[-*•]\s+/.test(line)) return `<p>• ${html.replace(/^[-*•]\s+/, '')}</p>`;
      return `<p>${html}</p>`;
    })
    .join('');
}

// Compress large images client-side before base64 upload
function fileToOptimizedDataUrl(file, maxDim = 1600) {
  return new Promise((resolve, reject) => {
    if (file.type === 'image/svg+xml' || file.type === 'image/gif') {
      const reader = new FileReader();
      reader.onload = () => resolve({ dataUrl: reader.result, filename: file.name });
      reader.onerror = reject;
      reader.readAsDataURL(file);
      return;
    }
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => resolve({ dataUrl: reader.result, filename: file.name });
      img.onload = () => {
        if (img.width <= maxDim && img.height <= maxDim && file.size < 900 * 1024) {
          resolve({ dataUrl: reader.result, filename: file.name });
          return;
        }
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const outMime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        const outUrl = canvas.toDataURL(outMime, 0.86);
        const outName = outMime === 'image/jpeg' ? file.name.replace(/\.[^.]+$/, '.jpg') : file.name;
        resolve({ dataUrl: outUrl, filename: outName });
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

// ============================================================================
// API Layer (Works with Cloudflare Worker & Local Server)
// ============================================================================

async function api(path, options = {}) {
  if (state.mode === 'direct') {
    return directApi(state.directCfg, path, options);
  }

  const base = state.mode === 'local' ? '' : state.apiBase.replace(/\/+$/, '');
  const headers = {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(state.mode === 'worker' && state.token ? { Authorization: `Bearer ${state.token}` } : {}),
    ...(options.headers || {}),
  };

  const res = await fetch(`${base}${path}`, {
    ...options,
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  if (res.status === 401 && state.mode === 'worker') {
    logout(true);
    throw new Error('Session expired. Please sign in again.');
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (HTTP ${res.status})`);
  }
  return data;
}

async function uploadFile(file) {
  setSyncStatus('Uploading image...', true);
  try {
    const { dataUrl, filename } = await fileToOptimizedDataUrl(file);
    const res = await api('/api/upload', { method: 'POST', body: { dataUrl, filename } });
    await refreshState(true);
    showToast(`Uploaded ${res.name}`);
    return res.path;
  } finally {
    setSyncStatus(state.mode === 'local' ? 'Local Mode' : 'Live Synced');
  }
}

async function downloadRemoteImg(url, prefix = 'post') {
  setSyncStatus('Saving image...', true);
  try {
    const res = await api('/api/download-image', { method: 'POST', body: { url, prefix } });
    await refreshState(true);
    return res.path;
  } finally {
    setSyncStatus(state.mode === 'local' ? 'Local Mode' : 'Live Synced');
  }
}

// ============================================================================
// Authentication & Boot
// ============================================================================

async function detectLocalServer() {
  if (!['localhost', '127.0.0.1'].includes(window.location.hostname)) return false;
  try {
    const res = await fetch('/api/state', { cache: 'no-store' });
    return res.ok;
  } catch {
    return false;
  }
}

async function preloadPublicApiUrl() {
  try {
    const res = await fetch('../data/site-config.json', { cache: 'no-cache' });
    if (res.ok) {
      const cfg = await res.json();
      if (cfg.adminApiUrl) return cfg.adminApiUrl.trim();
    }
  } catch {}
  return '';
}

function showAuthScreen(errorMsg = '') {
  $('auth-screen').hidden = false;
  $('admin-shell').hidden = true;
  const errEl = $('login-error');
  if (errorMsg) {
    errEl.textContent = errorMsg;
    errEl.hidden = false;
  } else {
    errEl.hidden = true;
  }
}

function showAdminShell() {
  $('auth-screen').hidden = true;
  $('admin-shell').hidden = false;
  $('sidebar-mode-label').textContent =
    state.mode === 'local'
      ? 'Local Server Mode'
      : state.mode === 'direct'
        ? 'Direct GitHub (Zero Backend)'
        : 'Cloudflare + GitHub';
  setSyncStatus(state.mode === 'local' ? 'Local Mode' : 'Live Synced');
  const openLink = $('link-open-site');
  if (openLink) {
    openLink.href = state.mode === 'local' ? '/site/index.html' : state.repo?.liveUrl || '../index.html';
  }
  // If user arrived via the 1-Click Chrome Bookmarklet (#li-import=... or #ind-import=...), load all 6 fields immediately!
  setTimeout(checkPendingLinkedInBookmarklet, 60);
  setTimeout(checkPendingIndeedBookmarklet, 80);
}

function logout(expired = false) {
  localStorage.removeItem(STORAGE.token);
  localStorage.removeItem(STORAGE.mode);
  localStorage.removeItem(STORAGE.directToken);
  sessionStorage.removeItem(STORAGE.directToken);
  state.token = '';
  state.directCfg.token = '';
  showAuthScreen(expired ? 'Your session expired. Please sign in again.' : '');
}

async function refreshState(silent = false) {
  if (!silent) setSyncStatus('Syncing...', true);
  try {
    const data = await api('/api/state');
    state.jobs = Array.isArray(data.jobs) ? data.jobs : [];
    state.jobsMeta = data.jobsMeta || {};
    state.scholarships = Array.isArray(data.scholarships) ? data.scholarships : [];
    state.siteConfig = data.siteConfig || {};
    state.media = Array.isArray(data.media) ? data.media : [];
    state.repo = data.repo || null;

    updateNavCounts();
    renderDashboard();
    renderPostsList();
    renderScholList();
    renderMediaLibrary();
    loadSiteConfigIntoForm();
    renderAnalyticsView();
    if (!silent) setSyncStatus(state.mode === 'local' ? 'Local Mode' : 'Live Synced');
  } catch (err) {
    setSyncStatus('Sync Error', true);
    showToast(`Sync failed: ${err.message}`, 4000);
  }
}

function updateNavCounts() {
  $('nav-count-posts').textContent = String(state.jobs.length);
  $('nav-count-scholarships').textContent = String(state.scholarships.length);
  $('nav-count-media').textContent = String(state.media.length);
}

// ============================================================================
// Navigation & Theme
// ============================================================================

function switchView(viewName) {
  state.view = viewName;
  document.querySelectorAll('.view').forEach((sec) => {
    sec.hidden = sec.id !== `view-${viewName}`;
  });
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.nav === viewName);
  });
  const [title, sub] = VIEW_META[viewName] || ['Visago Admin', ''];
  $('topbar-title').textContent = title;
  $('topbar-subtitle').textContent = sub;

  // Close mobile sidebar
  $('admin-sidebar').classList.remove('is-open');
  $('mobile-backdrop').hidden = true;

  if (viewName === 'analytics') {
    renderAnalyticsView();
    loadRemoteAnalytics();
    runEndpointHealthCheck();
  }
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem(STORAGE.theme, theme);
}

// ============================================================================
// VIEW 1: DASHBOARD
// ============================================================================

function renderDashboard() {
  const published = state.jobs.filter((j) => !j.status || j.status === 'published');
  const drafts = state.jobs.filter((j) => j.status === 'draft');
  const visa = published.filter((j) => j.visaSponsored);
  const featured = published.filter((j) => j.featured || j.urgent);

  $('stat-published').textContent = String(published.length);
  $('stat-drafts').textContent = `${drafts.length} draft${drafts.length === 1 ? '' : 's'}`;
  $('stat-visa').textContent = String(visa.length);
  $('stat-featured').textContent = String(featured.length);
  $('stat-scholarships').textContent = String(state.scholarships.length);
  $('stat-last-sync').textContent = `Synced: ${state.jobsMeta.lastSynced || todayIso()}`;

  const recentEl = $('dash-recent-posts');
  const recent = state.jobs.slice(0, 6);
  if (!recent.length) {
    recentEl.innerHTML = `<p class="muted">No posts yet. Paste a job link or click "+ New Post"!</p>`;
  } else {
    recentEl.innerHTML = recent
      .map((j) => {
        const status = j.status || 'published';
        const statusClass = status === 'published' ? 'badge-live' : status === 'draft' ? 'badge-draft' : 'badge-hidden';
        const thumb = j.image
          ? `<img src="${esc(resolveImgSrc(j.image))}" alt="" />`
          : j.logo
            ? `<img src="${esc(resolveImgSrc(j.logo))}" alt="" />`
            : esc(j.organizationShort || 'VG');
        return `
          <div class="item-row">
            <div class="item-row-left">
              <div class="item-thumb" style="background:${esc(j.brandHue || '#082454')}">${thumb}</div>
              <div class="item-meta">
                <div class="item-title">${esc(loc(j.title, 'ar') || loc(j.title, 'en') || 'Untitled')}</div>
                <div class="item-sub">
                  <span>${esc(j.organization)}</span>
                  <span class="badge ${statusClass}">${esc(status)}</span>
                  ${j.featured ? `<span class="badge badge-blue">★ Featured</span>` : ''}
                </div>
              </div>
            </div>
            <div class="btn-row" style="gap:6px;">
              <button type="button" class="btn btn-outline btn-xs" data-dash-preview="${esc(j.id)}">👁 Preview</button>
              <button type="button" class="btn btn-outline btn-xs" data-dash-edit="${esc(j.id)}">Edit</button>
            </div>
          </div>
        `;
      })
      .join('');
    recentEl.querySelectorAll('[data-dash-preview]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const job = state.jobs.find((x) => x.id === btn.dataset.dashPreview);
        if (job) openPostPreviewModal(job, true);
      });
    });
    recentEl.querySelectorAll('[data-dash-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const job = state.jobs.find((x) => x.id === btn.dataset.dashEdit);
        if (job) {
          switchView('posts');
          openPostBuilder(job);
        }
      });
    });
  }

  const repoBox = $('dash-repo-info');
  if (state.mode === 'local') {
    repoBox.innerHTML = `<strong>Local Mode:</strong> Edits save directly to your local <code>data/</code> files. Deploy <code>worker/</code> on Cloudflare for live mobile/web editing.`;
  } else if (state.repo) {
    repoBox.innerHTML = `<strong>Connected Repository:</strong> <code>${esc(state.repo.owner)}/${esc(state.repo.name)}</code> (branch <code>${esc(state.repo.branch)}</code>). Every save commits directly to GitHub Pages (updates live in ~30–60s).`;
  }
}

// ============================================================================
// VIEW 2: SMART JOB LINK SCRAPER
// ============================================================================

async function populateScraperReviewForm(ex) {
  state.scraped = ex;
  state.scrapedAi4Lang = null;
  state.scrapedCover = ex.selectedCover || ex.coverImage || '';
  state.scrapedLogo = ex.selectedLogo || ex.logo || '';

  const signals = Array.isArray(ex.signals) ? ex.signals : [];
  $('scrape-signals-bar').innerHTML = [
    `<span class="signal-pill">Lang: ${(ex.detectedLang || 'en').toUpperCase()}</span>`,
    ...signals.map((s) => `<span class="signal-pill">✓ ${esc(s)}</span>`),
  ].join('');

  $('scrape-source-meta').textContent = ex.sourceUrl ? `Source: ${ex.sourceUrl}` : 'Source: Pasted Text';
  $('sc-title').value = ex.title || '';
  $('sc-org').value = ex.organization || '';
  $('sc-location').value = ex.location || '';
  $('sc-compensation').value = ex.compensation || '';
  $('sc-deadline').value = ex.deadline || '';
  $('sc-category').value = ex.category || 'private';
  $('sc-contract').value = ex.contract || 'CDI / Full-Time';
  $('sc-diploma').value = ex.diploma || 'Bac+3';
  $('sc-visa').checked = Boolean(ex.visaSponsored);
  $('sc-urgent').checked = false;
  $('sc-featured').checked = false;
  $('sc-positions').value = ex.positions || 1;
  $('sc-summary').value = ex.summary || '';
  $('sc-body').value = ex.body || '';
  $('sc-missions').value = (ex.missions || []).join('\n');
  $('sc-requirements').value = (ex.requirements || []).join('\n');
  $('sc-benefits').value = (ex.benefits || []).join('\n');
  if ($('sc-raw-preview')) $('sc-raw-preview').textContent = ex.rawScrapedText || ex.body || '';

  renderScrapedImages();
  $('scrape-result-panel').hidden = false;

  const geminiKey = localStorage.getItem(STORAGE.geminiKey) || '';
  if ($('opt-ai-rewrite')?.checked && geminiKey) {
    await runAiPolishOnScraped();
  } else {
    showToast('Job extracted & cleaned into structured sections!');
  }
}

async function runScrape(url) {
  // Dedicated Indeed auto-router: ANY Indeed link uses the dedicated Indeed 6-Field Extractor!
  if (isIndeedUrl(url)) {
    switchView('indeed');
    setIndeedMode('link');
    $('ind-job-url').value = url;
    showToast('Indeed link detected — using dedicated Indeed 6-Field Extractor!');
    await runIndeedLinkScrape(url);
    return;
  }

  // Dedicated LinkedIn auto-router: ANY LinkedIn link uses the exact 6-field LinkedIn engine!
  if (isLinkedInUrl(url)) {
    if (extractLinkedInJobId(url)) {
      switchView('linkedin');
      $('li-job-url').value = url;
      showToast('LinkedIn offer detected — using dedicated 6-Field LinkedIn Extractor!');
      await runLinkedInScrape(url);
      return;
    }
    if (isLinkedInSearchUrl(url)) {
      switchView('linkedin');
      setLinkedInMode('search');
      $('li-search-keywords').value = url;
      await runLinkedInBulkSearch();
      return;
    }
  }

  // Smart auto-detection: if the user pasted a whole website or job category/listing page,
  // route straight to Whole-Site Scraper to enter the site & scrape EVERY individual job offer on it!
  if (looksLikeSiteOrListingUrl(url)) {
    switchView('crawler');
    setCrawlMode('site');
    $('crawl-site-url').value = url;
    if ($('crawl-auto-scrape')) $('crawl-auto-scrape').checked = true;
    showToast('Detected a site / job-listing page — entering it & scraping every job offer automatically!', 4000);
    await scanWholeSite(url, true);
    return;
  }

  const btn = $('scrape-submit-btn');
  btn.disabled = true;
  btn.textContent = 'Scraping...';
  setSyncStatus('Scraping job link...', true);

  try {
    const res = await api('/api/scrape', {
      method: 'POST',
      body: {
        url,
        useReaderFallback: $('opt-reader-fallback').checked,
      },
    });
    await populateScraperReviewForm(res.extracted);
  } catch (err) {
    showToast(`Scrape error: ${err.message}`, 4500);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Fetch & Scrape';
    setSyncStatus(state.mode === 'local' ? 'Local Mode' : 'Live Synced');
  }
}

function renderScrapedImages() {
  const coverBox = $('sc-cover-preview');
  const logoBox = $('sc-logo-preview');
  if ($('sc-cover-url') && $('sc-cover-url').value !== state.scrapedCover) {
    $('sc-cover-url').value = state.scrapedCover || '';
  }
  if ($('sc-logo-url') && $('sc-logo-url').value !== state.scrapedLogo) {
    $('sc-logo-url').value = state.scrapedLogo || '';
  }

  if (state.scrapedCover) {
    const defTpl = state.siteConfig?.defaultCoverTemplate || { preset: 'gradient-bottom', gradient: 'navy', showOrg: true, showBrandMark: true, align: 'start' };
    const chosenPreset = $('sc-tpl-preset')?.value || 'inherit';
    const preset = chosenPreset === 'inherit' ? (defTpl.preset || 'gradient-bottom') : chosenPreset;
    const grad = $('sc-tpl-grad')?.value || defTpl.gradient || 'navy';
    const titlePreview = $('sc-title')?.value.trim() || state.scraped?.title || 'Post Title';
    const orgPreview = $('sc-org')?.value.trim() || state.scraped?.organization || '';
    const kickerPreview = $('sc-contract')?.value.trim() || 'Visago';
    const brandName = state.siteConfig?.brandName || 'Visago';
    const isRtl = (state.scraped?.detectedLang || 'ar') === 'ar';

    coverBox.setAttribute('dir', isRtl ? 'rtl' : 'ltr');
    const imgHtml = `<img src="${esc(resolveImgSrc(state.scrapedCover))}" alt="Cover" />`;
    if (preset === 'none') {
      coverBox.innerHTML = imgHtml;
    } else {
      coverBox.innerHTML = `
        ${imgHtml}
        <div class="cover-tpl-overlay cover-tpl--${esc(preset)} cover-tpl--grad-${esc(grad)}">
          <div class="cover-tpl-top">
            <span class="cover-tpl-kicker">${esc(kickerPreview)}</span>
            <span class="cover-tpl-brand">${esc(brandName)}</span>
          </div>
          <div class="cover-tpl-bottom">
            <div class="cover-tpl-title">${esc(titlePreview)}</div>
            ${orgPreview ? `<div class="cover-tpl-org">${esc(orgPreview)}</div>` : ''}
          </div>
        </div>
      `;
    }
  } else {
    coverBox.innerHTML = `<span class="muted">No cover image selected</span>`;
  }

  logoBox.innerHTML = state.scrapedLogo
    ? `<img src="${esc(resolveImgSrc(state.scrapedLogo))}" alt="Logo" />`
    : `<span class="muted">Auto</span>`;

  const grid = $('sc-images-grid');
  const imgs = state.scraped?.images || [];
  if (!imgs.length) {
    grid.innerHTML = `<p class="muted" style="grid-column:1/-1;">No images detected on this page — use <strong>⬆ Upload Cover</strong> or <strong>Library</strong> above!</p>`;
    return;
  }
  grid.innerHTML = imgs
    .map(
      (img, i) => `
      <div class="scraped-img-card">
        <img src="${esc(img.url)}" alt="${esc(img.alt || '')}" loading="lazy" onerror="this.closest('.scraped-img-card').remove()" />
        <div class="scraped-img-actions">
          <button type="button" class="btn ${state.scrapedCover === img.url ? 'btn-primary' : 'btn-outline'}" data-pick-cover="${i}">Cover</button>
          <button type="button" class="btn ${state.scrapedLogo === img.url ? 'btn-primary' : 'btn-outline'}" data-pick-logo="${i}">Logo</button>
        </div>
      </div>
    `
    )
    .join('');

  grid.querySelectorAll('[data-pick-cover]').forEach((b) => {
    b.addEventListener('click', () => {
      const u = imgs[Number(b.dataset.pickCover)].url;
      state.scrapedCover = state.scrapedCover === u ? '' : u;
      renderScrapedImages();
    });
  });
  grid.querySelectorAll('[data-pick-logo]').forEach((b) => {
    b.addEventListener('click', () => {
      const u = imgs[Number(b.dataset.pickLogo)].url;
      state.scrapedLogo = state.scrapedLogo === u ? '' : u;
      renderScrapedImages();
    });
  });

  renderScraperLivePreview();
}

async function runAiPolishOnScraped() {
  const key = localStorage.getItem(STORAGE.geminiKey) || '';
  if (!key) {
    const entered = prompt('Paste your free Google Gemini API key (from aistudio.google.com/apikey).\nStored ONLY in this browser:');
    if (!entered || !entered.trim()) return;
    localStorage.setItem(STORAGE.geminiKey, entered.trim());
    if ($('opt-ai-rewrite')) $('opt-ai-rewrite').checked = true;
  }
  const activeKey = localStorage.getItem(STORAGE.geminiKey);
  if (!activeKey || !state.scraped) return;

  const btn = $('btn-scrape-ai-polish');
  if (btn) {
    btn.disabled = true;
    btn.textContent = '✨ Rewriting...';
  }
  setSyncStatus('AI rewriting cleanly in 4 languages...', true);
  try {
    const ai = await aiRewriteJobWithGemini(activeKey, state.scraped);
    state.scrapedAi4Lang = ai;
    const lang = state.scraped.detectedLang || 'fr';
    const pick = (f) => (f && typeof f === 'object' ? f[lang] || f.fr || f.en || f.ar || '' : f || '');
    const pickArr = (f) => (f && typeof f === 'object' ? f[lang] || f.fr || f.en || f.ar || [] : []);

    if (ai.organization) $('sc-org').value = ai.organization;
    if (ai.category) $('sc-category').value = ai.category;
    if (ai.deadline) $('sc-deadline').value = ai.deadline;
    if (ai.positions) $('sc-positions').value = ai.positions;
    if (typeof ai.visaSponsored === 'boolean') $('sc-visa').checked = ai.visaSponsored;
    $('sc-title').value = pick(ai.title) || $('sc-title').value;
    $('sc-location').value = pick(ai.location) || $('sc-location').value;
    $('sc-compensation').value = pick(ai.compensation) || $('sc-compensation').value;
    $('sc-contract').value = pick(ai.contract) || $('sc-contract').value;
    $('sc-diploma').value = pick(ai.diploma) || $('sc-diploma').value;
    $('sc-summary').value = pick(ai.summary) || $('sc-summary').value;
    $('sc-body').value = pick(ai.body) || '';
    $('sc-missions').value = pickArr(ai.missions).join('\n');
    $('sc-requirements').value = pickArr(ai.requirements).join('\n');
    $('sc-benefits').value = pickArr(ai.benefits).join('\n');
    renderScrapedImages();
    showToast('✨ AI Pro Rewrite complete in AR, FR, EN & ES!');
  } catch (err) {
    showToast(`AI Rewrite error: ${err.message}`, 4500);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = '✨ AI Pro Rewrite';
    }
    setSyncStatus(state.mode === 'local' ? 'Local Mode' : 'Live Synced');
  }
}

async function buildItemFromScrape() {
  const ex = state.scraped || {};
  const srcLang = ex.detectedLang || 'en';
  const autoTranslate = $('opt-auto-translate').checked;
  const downloadImg = $('opt-download-img').checked;
  const dest = $('opt-dest-type').value;

  let coverPath = state.scrapedCover;
  let logoPath = state.scrapedLogo;

  if (downloadImg) {
    if (coverPath && /^https?:\/\//i.test(coverPath)) {
      try {
        coverPath = await downloadRemoteImg(coverPath, 'cover');
      } catch {}
    }
    if (logoPath && /^https?:\/\//i.test(logoPath)) {
      try {
        logoPath = await downloadRemoteImg(logoPath, 'logo');
      } catch {}
    }
  }

  // If AI Pro Rewrite already generated clean 4-language structured JSON, use it directly!
  if (state.scrapedAi4Lang && dest === 'job') {
    const ai = state.scrapedAi4Lang;
    const cat = $('sc-category').value || ai.category || 'private';
    const sectorGroup =
      cat === 'public' ? 'public' : cat === 'international' ? 'international' : cat === 'internship' ? 'internship' : 'private';
    return {
      dest: 'job',
      item: {
        id: '',
        status: 'published',
        sourceUrl: ex.sourceUrl || '',
        sourceTag: ex.sourceTag || 'Visago · Verified',
        category: cat,
        sectorGroup,
        organization: $('sc-org').value.trim() || ai.organization || 'Employer',
        organizationShort: (ex.organizationShort || $('sc-org').value.trim().slice(0, 2) || 'VG').toUpperCase(),
        brandHue: '#005CE6',
        image: coverPath || '',
        logo: logoPath || '',
        locationKey: ai.locationKey || ex.locationKey || 'casablanca',
        location: ensureLocalized(ai.location),
        contractKey: ai.contractKey || ex.contractKey || 'cdi',
        contract: ensureLocalized(ai.contract),
        diplomaKey: ai.diplomaKey || ex.diplomaKey || 'bac+3',
        diploma: ensureLocalized(ai.diploma),
        positions: Math.max(1, Number($('sc-positions').value) || ai.positions || 1),
        visaSponsored: $('sc-visa').checked,
        urgent: $('sc-urgent').checked,
        featured: $('sc-featured').checked,
        publishedAt: todayIso(),
        deadline: $('sc-deadline').value.trim() || ai.deadline || '',
        compensation: ensureLocalized(ai.compensation),
        title: ensureLocalized(ai.title),
        summary: ensureLocalized(ai.summary),
        body: ensureLocalized(ai.body),
        missions: ensureLocalizedList(ai.missions),
        requirements: ensureLocalizedList(ai.requirements),
        benefits: ensureLocalizedList(ai.benefits),
        customSections: [],
        gallery: [],
        coverTemplate: {
          preset: $('sc-tpl-preset')?.value || 'inherit',
          gradient: $('sc-tpl-grad')?.value || 'navy',
          titleOverride: emptyLocalized(),
          kicker: emptyLocalized(),
          showOrg: true,
          showBrandMark: true,
          align: 'start',
        },
      },
    };
  }

  const titleText = $('sc-title').value.trim() || 'New Job Offer';
  const locationText = $('sc-location').value.trim() || 'Morocco';
  const compText = $('sc-compensation').value.trim() || 'Competitive';
  const contractText = $('sc-contract').value.trim() || 'CDI';
  const diplomaText = $('sc-diploma').value.trim() || 'Bac+3';
  const summaryText = $('sc-summary').value.trim();
  const bodyText = $('sc-body').value.trim();
  const missionsArr = $('sc-missions').value.split('\n').map((s) => s.trim()).filter(Boolean);
  const reqsArr = $('sc-requirements').value.split('\n').map((s) => s.trim()).filter(Boolean);
  const benefitsArr = ($('sc-benefits')?.value || '').split('\n').map((s) => s.trim()).filter(Boolean);

  const fields = {
    title: titleText,
    location: locationText,
    compensation: compText,
    contract: contractText,
    diploma: diplomaText,
    summary: summaryText,
    body: bodyText,
    missions: missionsArr,
    requirements: reqsArr,
    benefits: benefitsArr,
  };

  const byLang = {};
  byLang[srcLang] = fields;

  if (autoTranslate) {
    setSyncStatus('Translating AR/FR/EN/ES...', true);
    await Promise.all(
      LANGS.filter((l) => l !== srcLang).map(async (target) => {
        try {
          const r = await api('/api/translate', { method: 'POST', body: { source: srcLang, target, fields } });
          byLang[target] = r.translated || fields;
        } catch {
          byLang[target] = fields;
        }
      })
    );
  } else {
    for (const l of LANGS) byLang[l] = fields;
  }

  const pickLang = (key) => ({
    ar: byLang.ar[key],
    fr: byLang.fr[key],
    en: byLang.en[key],
    es: byLang.es[key],
  });

  if (dest === 'scholarship') {
    return {
      dest: 'scholarship',
      item: {
        id: '',
        region: 'europe',
        fullFunding: true,
        url: ex.sourceUrl || '',
        image: coverPath || '',
        title: pickLang('title'),
        country: pickLang('location'),
        funding: pickLang('compensation'),
        level: pickLang('diploma'),
        window: emptyLocalized($('sc-deadline').value.trim() || 'Open'),
        desc: pickLang('summary'),
      },
    };
  }

  const cat = $('sc-category').value;
  const sectorGroup =
    cat === 'public' ? 'public' : cat === 'international' ? 'international' : cat === 'internship' ? 'internship' : 'private';

  return {
    dest: 'job',
    item: {
      id: '',
      status: 'published',
      sourceUrl: ex.sourceUrl || '',
      sourceTag: ex.sourceTag || 'Visago · Imported',
      category: cat,
      sectorGroup,
      organization: $('sc-org').value.trim() || 'Employer',
      organizationShort: (ex.organizationShort || $('sc-org').value.trim().slice(0, 2) || 'VG').toUpperCase(),
      brandHue: '#005CE6',
      image: coverPath || '',
      logo: logoPath || '',
      locationKey: ex.locationKey || 'casablanca',
      location: pickLang('location'),
      contractKey: ex.contractKey || 'cdi',
      contract: pickLang('contract'),
      diplomaKey: ex.diplomaKey || 'bac+3',
      diploma: pickLang('diploma'),
      positions: Math.max(1, Number($('sc-positions').value) || 1),
      visaSponsored: $('sc-visa').checked,
      urgent: $('sc-urgent').checked,
      featured: $('sc-featured').checked,
      publishedAt: todayIso(),
      deadline: $('sc-deadline').value.trim(),
      compensation: pickLang('compensation'),
      title: pickLang('title'),
      summary: pickLang('summary'),
      body: pickLang('body'),
      missions: pickLang('missions'),
      requirements: pickLang('requirements'),
      benefits: pickLang('benefits'),
      customSections: [],
      gallery: [],
      coverTemplate: {
        preset: $('sc-tpl-preset')?.value || 'inherit',
        gradient: $('sc-tpl-grad')?.value || 'navy',
        titleOverride: emptyLocalized(),
        kicker: emptyLocalized(),
        showOrg: true,
        showBrandMark: true,
        align: 'start',
      },
    },
  };
}

// ============================================================================
// VIEW 3: POSTS LIST + FLEXIBLE POST BUILDER
// ============================================================================

function renderPostsList() {
  const q = ($('posts-search')?.value || '').trim().toLowerCase();
  const statusFilter = $('posts-filter-status')?.value || 'all';
  const catFilter = $('posts-filter-cat')?.value || 'all';

  const list = state.jobs.filter((j) => {
    const st = j.status || 'published';
    if (statusFilter !== 'all' && st !== statusFilter) return false;
    if (catFilter !== 'all' && j.category !== catFilter) return false;
    if (q) {
      const hay = [j.id, j.organization, loc(j.title, 'ar'), loc(j.title, 'fr'), loc(j.title, 'en')].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const container = $('posts-list-container');
  if (!list.length) {
    container.innerHTML = `<div class="card"><p class="muted">No matching posts found.</p></div>`;
    return;
  }

  container.innerHTML = list
    .map((j) => {
      const st = j.status || 'published';
      const stClass = st === 'published' ? 'badge-live' : st === 'draft' ? 'badge-draft' : 'badge-hidden';
      const thumb = j.image
        ? `<img src="${esc(resolveImgSrc(j.image))}" alt="" />`
        : j.logo
          ? `<img src="${esc(resolveImgSrc(j.logo))}" alt="" />`
          : esc(j.organizationShort || 'VG');
      return `
        <div class="item-row">
          <div class="item-row-left">
            <div class="item-thumb" style="background:${esc(j.brandHue || '#082454')}">${thumb}</div>
            <div class="item-meta">
              <div class="item-title">${esc(loc(j.title, 'ar') || loc(j.title, 'en') || 'Untitled')}</div>
              <div class="item-sub">
                <span>${esc(j.organization)}</span>
                <span class="badge ${stClass}">${esc(st)}</span>
                <span class="badge badge-blue">${esc(j.category || 'private')}</span>
                ${j.featured ? `<span class="badge badge-blue">★ Pinned</span>` : ''}
                ${j.visaSponsored ? `<span class="badge badge-live">✈️ Visa</span>` : ''}
                ${j.urgent ? `<span class="badge badge-rose">Urgent</span>` : ''}
              </div>
            </div>
          </div>
          <div class="btn-row">
            <button type="button" class="btn btn-ghost btn-xs" data-move-up="${esc(j.id)}" title="Move Up">↑</button>
            <button type="button" class="btn btn-ghost btn-xs" data-move-down="${esc(j.id)}" title="Move Down">↓</button>
            <button type="button" class="btn btn-outline btn-xs" data-toggle-pub="${esc(j.id)}">${st === 'published' ? 'Unpublish' : 'Publish'}</button>
            <button type="button" class="btn btn-outline btn-xs" data-preview-job="${esc(j.id)}" title="Preview how this post looks on the website">👁 Preview</button>
            <button type="button" class="btn btn-outline btn-xs" data-share-job="${esc(j.id)}" title="Get ready-to-post social share kit">Share</button>
            <button type="button" class="btn btn-primary btn-xs" data-edit-job="${esc(j.id)}">Edit</button>
            <button type="button" class="btn btn-danger-outline btn-xs" data-del-job="${esc(j.id)}">Delete</button>
          </div>
        </div>
      `;
    })
    .join('');

  container.querySelectorAll('[data-edit-job]').forEach((b) => {
    b.addEventListener('click', () => {
      const job = state.jobs.find((x) => x.id === b.dataset.editJob);
      if (job) openPostBuilder(job);
    });
  });

  container.querySelectorAll('[data-preview-job]').forEach((b) => {
    b.addEventListener('click', () => {
      const job = state.jobs.find((x) => x.id === b.dataset.previewJob);
      if (job) openPostPreviewModal(job, true);
    });
  });

  container.querySelectorAll('[data-share-job]').forEach((b) => {
    b.addEventListener('click', () => {
      const job = state.jobs.find((x) => x.id === b.dataset.shareJob);
      if (job) openShareKitModal(job, false);
    });
  });

  container.querySelectorAll('[data-toggle-pub]').forEach((b) => {
    b.addEventListener('click', async () => {
      const job = state.jobs.find((x) => x.id === b.dataset.togglePub);
      if (!job) return;
      const updated = { ...job, status: (job.status || 'published') === 'published' ? 'draft' : 'published' };
      setSyncStatus('Updating status...', true);
      try {
        await api(`/api/jobs/${encodeURIComponent(job.id)}`, { method: 'PUT', body: updated });
        await refreshState(true);
        showToast(updated.status === 'published' ? 'Post is now LIVE!' : 'Post moved to Drafts.');
      } catch (err) {
        showToast(err.message, 4000);
      } finally {
        setSyncStatus(state.mode === 'local' ? 'Local Mode' : 'Live Synced');
      }
    });
  });

  container.querySelectorAll('[data-del-job]').forEach((b) => {
    b.addEventListener('click', async () => {
      if (!confirm('Delete this post permanently from Visago?')) return;
      setSyncStatus('Deleting...', true);
      try {
        await api(`/api/jobs/${encodeURIComponent(b.dataset.delJob)}`, { method: 'DELETE' });
        await refreshState(true);
        showToast('Post deleted.');
      } catch (err) {
        showToast(err.message, 4000);
      } finally {
        setSyncStatus(state.mode === 'local' ? 'Local Mode' : 'Live Synced');
      }
    });
  });

  const handleMove = async (id, dir) => {
    const idx = state.jobs.findIndex((x) => x.id === id);
    const swap = idx + dir;
    if (idx < 0 || swap < 0 || swap >= state.jobs.length) return;
    const ids = state.jobs.map((x) => x.id);
    [ids[idx], ids[swap]] = [ids[swap], ids[idx]];
    setSyncStatus('Reordering...', true);
    try {
      await api('/api/jobs/reorder', { method: 'POST', body: { ids } });
      await refreshState(true);
      showToast('Post order saved.');
    } catch (err) {
      showToast(err.message, 4000);
    } finally {
      setSyncStatus(state.mode === 'local' ? 'Local Mode' : 'Live Synced');
    }
  };
  container.querySelectorAll('[data-move-up]').forEach((b) => b.addEventListener('click', () => handleMove(b.dataset.moveUp, -1)));
  container.querySelectorAll('[data-move-down]').forEach((b) => b.addEventListener('click', () => handleMove(b.dataset.moveDown, 1)));
}

function createBlankJob() {
  return {
    id: '',
    status: 'published',
    sourceUrl: '',
    applyEmail: '',
    sourceTag: 'Visago · Exclusive',
    category: 'private',
    sectorGroup: 'private',
    organization: '',
    organizationShort: 'VG',
    brandHue: '#005CE6',
    image: '',
    logo: '',
    locationKey: 'casablanca',
    location: emptyLocalized(),
    contractKey: 'cdi',
    contract: { ar: 'عقد غير محدد المدة (CDI)', fr: 'CDI Temps Plein', en: 'Full-Time (CDI)', es: 'Contrato Indefinido' },
    diplomaKey: 'bac+3',
    diploma: { ar: 'باك+3 / إجازة', fr: 'Bac+3 / Licence', en: 'Bac+3 / Bachelor', es: 'Grado / Bac+3' },
    positions: 1,
    visaSponsored: false,
    urgent: false,
    featured: false,
    publishedAt: todayIso(),
    deadline: '',
    compensation: emptyLocalized(),
    title: emptyLocalized(),
    summary: emptyLocalized(),
    body: emptyLocalized(),
    customBadge: emptyLocalized(),
    ctaLabel: emptyLocalized(),
    missions: ensureLocalizedList(),
    requirements: ensureLocalizedList(),
    benefits: ensureLocalizedList(),
    customSections: [],
    gallery: [],
    coverTemplate: {
      preset: 'inherit',
      gradient: 'navy',
      titleOverride: emptyLocalized(),
      kicker: emptyLocalized(),
      showOrg: true,
      showBrandMark: true,
      align: 'start',
    },
  };
}

function normalizeJobForEditor(raw) {
  const j = structuredClone(raw || createBlankJob());
  j.status = j.status || 'published';
  j.title = ensureLocalized(j.title);
  j.location = ensureLocalized(j.location);
  j.contract = ensureLocalized(j.contract);
  j.diploma = ensureLocalized(j.diploma);
  j.compensation = ensureLocalized(j.compensation);
  j.summary = ensureLocalized(j.summary);
  j.body = ensureLocalized(j.body);
  j.customBadge = ensureLocalized(j.customBadge);
  j.ctaLabel = ensureLocalized(j.ctaLabel);
  j.missions = ensureLocalizedList(j.missions);
  j.requirements = ensureLocalizedList(j.requirements);
  j.benefits = ensureLocalizedList(j.benefits);
  j.customSections = Array.isArray(j.customSections)
    ? j.customSections.map((s) => ({ title: ensureLocalized(s.title), content: ensureLocalized(s.content) }))
    : [];
  j.gallery = Array.isArray(j.gallery) ? [...j.gallery] : [];
  const tpl = j.coverTemplate && typeof j.coverTemplate === 'object' ? j.coverTemplate : {};
  j.coverTemplate = {
    preset: tpl.preset || 'inherit',
    gradient: tpl.gradient || 'navy',
    titleOverride: ensureLocalized(tpl.titleOverride),
    kicker: ensureLocalized(tpl.kicker),
    showOrg: tpl.showOrg !== false,
    showBrandMark: tpl.showBrandMark !== false,
    align: tpl.align || 'start',
  };
  return j;
}

function openPostBuilder(job = null) {
  state.editingJob = normalizeJobForEditor(job);
  state.edLang = 'ar';
  state.prevLang = 'ar';

  const j = state.editingJob;
  $('ed-id').value = j.id || '';
  $('ed-status').value = j.status || 'published';
  $('ed-image').value = j.image || '';
  $('ed-logo').value = j.logo || '';
  $('ed-org-short').value = j.organizationShort || 'VG';
  $('ed-brand-hue').value = /^#[0-9a-fA-F]{6}$/.test(j.brandHue || '') ? j.brandHue : '#005CE6';
  $('ed-org').value = j.organization || '';
  $('ed-source-tag').value = j.sourceTag || 'Visago · Exclusive';
  $('ed-source-url').value = j.sourceUrl || '';
  $('ed-apply-email').value = j.applyEmail || '';
  $('ed-category').value = j.category || 'private';
  $('ed-sector').value = j.sectorGroup || 'private';
  $('ed-contract-key').value = j.contractKey || 'cdi';
  $('ed-diploma-key').value = j.diplomaKey || 'bac+3';
  $('ed-location-key').value = j.locationKey || 'casablanca';
  $('ed-positions').value = j.positions || 1;
  $('ed-published').value = j.publishedAt || todayIso();
  $('ed-deadline').value = j.deadline || '';
  $('ed-featured').checked = Boolean(j.featured);
  $('ed-urgent').checked = Boolean(j.urgent);
  $('ed-visa').checked = Boolean(j.visaSponsored);

  // Cover Template controls
  $('ed-tpl-preset').value = j.coverTemplate.preset || 'inherit';
  $('ed-tpl-grad').value = j.coverTemplate.gradient || 'navy';
  $('ed-tpl-align').value = j.coverTemplate.align || 'start';
  $('ed-tpl-show-org').checked = j.coverTemplate.showOrg !== false;
  $('ed-tpl-show-brand').checked = j.coverTemplate.showBrandMark !== false;
  syncTemplatePickerUI();

  $('btn-dup-post').hidden = !j.id;
  $('btn-del-post').hidden = !j.id;

  loadPostLangFields();
  renderCustomSectionsEditor();
  renderGalleryEditor();
  updateEditorMediaPreviews();
  renderLivePreview();

  $('posts-list-panel').hidden = true;
  $('post-editor-panel').hidden = false;
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function loadPostLangFields() {
  const j = state.editingJob;
  const l = state.edLang;
  document.querySelectorAll('[data-ed-lang]').forEach((b) => b.classList.toggle('is-active', b.dataset.edLang === l));
  $('ed-lang-fields').setAttribute('dir', l === 'ar' ? 'rtl' : 'ltr');

  $('ed-title').value = j.title[l] || '';
  $('ed-loc-text').value = j.location[l] || '';
  $('ed-comp-text').value = j.compensation[l] || '';
  $('ed-contract-text').value = j.contract[l] || '';
  $('ed-diploma-text').value = j.diploma[l] || '';
  $('ed-custom-badge').value = j.customBadge[l] || '';
  $('ed-cta-label').value = j.ctaLabel[l] || '';
  $('ed-summary').value = j.summary[l] || '';
  $('ed-body').value = j.body[l] || '';
  $('ed-missions').value = (j.missions[l] || []).join('\n');
  $('ed-requirements').value = (j.requirements[l] || []).join('\n');
  $('ed-benefits').value = (j.benefits[l] || []).join('\n');
  $('ed-tpl-title').value = j.coverTemplate.titleOverride[l] || '';
  $('ed-tpl-kicker').value = j.coverTemplate.kicker[l] || '';

  renderCustomSectionsEditor();
}

function syncTemplatePickerUI() {
  const preset = $('ed-tpl-preset').value || 'inherit';
  const grad = $('ed-tpl-grad').value || 'navy';
  document.querySelectorAll('[data-tpl-preset]').forEach((b) => b.classList.toggle('is-active', b.dataset.tplPreset === preset));
  document.querySelectorAll('[data-tpl-grad]').forEach((b) => b.classList.toggle('is-active', b.dataset.tplGrad === grad));
}

function syncPostFromForm() {
  const j = state.editingJob;
  if (!j) return null;
  const l = state.edLang;

  j.id = $('ed-id').value.trim();
  j.status = $('ed-status').value;
  j.image = $('ed-image').value.trim();
  j.logo = $('ed-logo').value.trim();
  j.organizationShort = $('ed-org-short').value.trim() || 'VG';
  j.brandHue = $('ed-brand-hue').value || '#005CE6';
  j.organization = $('ed-org').value.trim();
  j.sourceTag = $('ed-source-tag').value.trim() || 'Visago';
  j.sourceUrl = $('ed-source-url').value.trim();
  j.applyEmail = $('ed-apply-email').value.trim();
  j.category = $('ed-category').value;
  j.sectorGroup = $('ed-sector').value;
  j.contractKey = $('ed-contract-key').value;
  j.diplomaKey = $('ed-diploma-key').value;
  j.locationKey = $('ed-location-key').value.trim() || 'casablanca';
  j.positions = Math.max(1, Number($('ed-positions').value) || 1);
  j.publishedAt = $('ed-published').value || todayIso();
  j.deadline = $('ed-deadline').value.trim();
  j.featured = $('ed-featured').checked;
  j.urgent = $('ed-urgent').checked;
  j.visaSponsored = $('ed-visa').checked;

  j.title[l] = $('ed-title').value.trim();
  j.location[l] = $('ed-loc-text').value.trim();
  j.compensation[l] = $('ed-comp-text').value.trim();
  j.contract[l] = $('ed-contract-text').value.trim();
  j.diploma[l] = $('ed-diploma-text').value.trim();
  j.customBadge[l] = $('ed-custom-badge').value.trim();
  j.ctaLabel[l] = $('ed-cta-label').value.trim();
  j.summary[l] = $('ed-summary').value.trim();
  j.body[l] = $('ed-body').value.trim();
  j.missions[l] = $('ed-missions').value.split('\n').map((s) => s.trim()).filter(Boolean);
  j.requirements[l] = $('ed-requirements').value.split('\n').map((s) => s.trim()).filter(Boolean);
  j.benefits[l] = $('ed-benefits').value.split('\n').map((s) => s.trim()).filter(Boolean);

  j.coverTemplate = {
    preset: $('ed-tpl-preset').value || 'inherit',
    gradient: $('ed-tpl-grad').value || 'navy',
    titleOverride: { ...(j.coverTemplate?.titleOverride || emptyLocalized()), [l]: $('ed-tpl-title').value.trim() },
    kicker: { ...(j.coverTemplate?.kicker || emptyLocalized()), [l]: $('ed-tpl-kicker').value.trim() },
    showOrg: $('ed-tpl-show-org').checked,
    showBrandMark: $('ed-tpl-show-brand').checked,
    align: $('ed-tpl-align').value || 'start',
  };

  return j;
}

function updateEditorMediaPreviews() {
  const cover = $('ed-image').value.trim();
  $('ed-cover-preview').innerHTML = cover
    ? `<img src="${esc(resolveImgSrc(cover))}" alt="Cover" />`
    : `<span class="muted">No cover image</span>`;

  const logo = $('ed-logo').value.trim();
  const logoEl = $('ed-logo-preview');
  logoEl.style.background = $('ed-brand-hue').value || '#005CE6';
  logoEl.innerHTML = logo ? `<img src="${esc(resolveImgSrc(logo))}" alt="Logo" />` : esc($('ed-org-short').value || 'VG');
}

function renderCustomSectionsEditor() {
  const j = state.editingJob;
  const l = state.edLang;
  const host = $('ed-custom-sections-list');
  if (!j.customSections.length) {
    host.innerHTML = `<p class="muted">No custom sections added yet. Click "+ Add Section" to create any custom content block.</p>`;
    return;
  }
  host.innerHTML = j.customSections
    .map(
      (sec, idx) => `
      <div class="custom-section-box" dir="${l === 'ar' ? 'rtl' : 'ltr'}">
        <div class="custom-section-head">
          <strong style="font-size:12.5px;">Section #${idx + 1} (${l.toUpperCase()})</strong>
          <button type="button" class="btn btn-danger-outline btn-xs" data-rm-sec="${idx}">Remove</button>
        </div>
        <input type="text" class="input input-sm" data-sec-title="${idx}" value="${esc(sec.title[l] || '')}" placeholder="Section Heading (e.g. Required Documents / Exam Dates)" />
        <textarea class="textarea" rows="3" data-sec-body="${idx}" placeholder="Write content, bullet points (- item), or **bold** highlights...">${esc(sec.content[l] || '')}</textarea>
      </div>
    `
    )
    .join('');

  host.querySelectorAll('[data-sec-title]').forEach((inp) => {
    inp.addEventListener('input', () => {
      j.customSections[Number(inp.dataset.secTitle)].title[state.edLang] = inp.value;
      renderLivePreview();
    });
  });
  host.querySelectorAll('[data-sec-body]').forEach((ta) => {
    ta.addEventListener('input', () => {
      j.customSections[Number(ta.dataset.secBody)].content[state.edLang] = ta.value;
      renderLivePreview();
    });
  });
  host.querySelectorAll('[data-rm-sec]').forEach((btn) => {
    btn.addEventListener('click', () => {
      j.customSections.splice(Number(btn.dataset.rmSec), 1);
      renderCustomSectionsEditor();
      renderLivePreview();
    });
  });
}

function renderGalleryEditor() {
  const j = state.editingJob;
  const host = $('ed-gallery-list');
  if (!j.gallery.length) {
    host.innerHTML = `<span class="muted">No extra gallery photos.</span>`;
    return;
  }
  host.innerHTML = j.gallery
    .map(
      (src, idx) => `
      <div class="gallery-chip">
        <img src="${esc(resolveImgSrc(src))}" alt="" />
        <button type="button" data-rm-gal="${idx}" title="Remove">✕</button>
      </div>
    `
    )
    .join('');
  host.querySelectorAll('[data-rm-gal]').forEach((b) => {
    b.addEventListener('click', () => {
      j.gallery.splice(Number(b.dataset.rmGal), 1);
      renderGalleryEditor();
      renderLivePreview();
    });
  });
}

function resolveEffectiveCoverTemplate(j) {
  const def = state.siteConfig?.defaultCoverTemplate || {
    preset: 'gradient-bottom',
    gradient: 'navy',
    showOrg: true,
    showBrandMark: true,
    align: 'start',
  };
  const tpl = j.coverTemplate || {};
  if (!tpl.preset || tpl.preset === 'inherit') {
    return {
      preset: def.preset || 'none',
      gradient: tpl.gradient || def.gradient || 'navy',
      titleOverride: tpl.titleOverride || null,
      kicker: tpl.kicker || null,
      showOrg: tpl.showOrg ?? def.showOrg ?? true,
      showBrandMark: tpl.showBrandMark ?? def.showBrandMark ?? true,
      align: tpl.align || def.align || 'start',
    };
  }
  return {
    preset: tpl.preset,
    gradient: tpl.gradient || 'navy',
    titleOverride: tpl.titleOverride || null,
    kicker: tpl.kicker || null,
    showOrg: tpl.showOrg !== false,
    showBrandMark: tpl.showBrandMark !== false,
    align: tpl.align || 'start',
  };
}

function renderLivePreview() {
  const j = syncPostFromForm();
  if (!j) return;
  const l = state.prevLang;
  const dir = l === 'ar' ? 'rtl' : 'ltr';

  document.querySelectorAll('[data-prev-lang]').forEach((b) => b.classList.toggle('is-active', b.dataset.prevLang === l));

  let coverHtml = '';
  if (j.image) {
    const tpl = resolveEffectiveCoverTemplate(j);
    const imgTag = `<img class="prev-cover" src="${esc(resolveImgSrc(j.image))}" alt="" />`;
    if (!tpl.preset || tpl.preset === 'none') {
      coverHtml = `<div class="prev-cover-wrap">${imgTag}</div>`;
    } else {
      const overlayTitle = loc(tpl.titleOverride, l) || loc(j.title, l) || 'Post Headline Preview';
      const kickerText = loc(tpl.kicker, l) || loc(j.customBadge, l) || loc(j.contract, l) || 'Visago';
      const brandName = state.siteConfig?.brandName || 'Visago';
      const alignCls = tpl.align === 'center' ? ' cover-tpl--align-center' : '';
      coverHtml = `
        <div class="prev-cover-wrap">
          ${imgTag}
          <div class="cover-tpl-overlay cover-tpl--${esc(tpl.preset)} cover-tpl--grad-${esc(tpl.gradient)}${alignCls}">
            <div class="cover-tpl-top">
              ${kickerText ? `<span class="cover-tpl-kicker">${esc(kickerText)}</span>` : '<span></span>'}
              ${tpl.showBrandMark ? `<span class="cover-tpl-brand">${esc(brandName)}</span>` : ''}
            </div>
            <div class="cover-tpl-bottom">
              <div class="cover-tpl-title">${esc(overlayTitle)}</div>
              ${tpl.showOrg && j.organization ? `<div class="cover-tpl-org">${esc(j.organization)}</div>` : ''}
            </div>
          </div>
        </div>
      `;
    }
  }
  const avatarHtml = j.logo
    ? `<div class="prev-avatar"><img src="${esc(resolveImgSrc(j.logo))}" alt="" /></div>`
    : `<div class="prev-avatar" style="background:${esc(j.brandHue || '#082454')}">${esc(j.organizationShort || 'VG')}</div>`;

  $('live-card-preview').innerHTML = `
    <div class="prev-card" dir="${dir}">
      ${coverHtml}
      <div class="prev-body">
        <div class="prev-org-row">
          ${avatarHtml}
          <div>
            <div style="font-weight:700; font-size:13px;">${esc(j.organization || 'Organization Name')}</div>
            <div class="muted" style="font-size:11.5px;">${esc(j.sourceTag || 'Visago')}</div>
          </div>
        </div>
        <div class="prev-title">${esc(loc(j.title, l) || 'Post Headline Preview')}</div>
        <p class="prev-summary">${esc(loc(j.summary, l) || 'Short summary appears here on the job board card...')}</p>
        <div class="btn-row-wrap">
          ${j.featured ? `<span class="badge badge-blue">★ Featured</span>` : ''}
          ${loc(j.customBadge, l) ? `<span class="badge" style="background:#082454;color:#FFF;">${esc(loc(j.customBadge, l))}</span>` : ''}
          <span class="badge badge-blue">${esc(loc(j.contract, l) || 'CDI')}</span>
          ${j.visaSponsored ? `<span class="badge badge-live">Visa Sponsored</span>` : ''}
          ${j.urgent ? `<span class="badge badge-rose">Urgent</span>` : ''}
        </div>
        <div class="muted" style="font-size:12px;">
          📍 ${esc(loc(j.location, l) || 'Location')} · 💼 ${esc(loc(j.compensation, l) || 'Salary')}
        </div>
      </div>
    </div>
  `;

  const bodyPreview = renderSafeRichPreview(loc(j.body, l));
  const customPreview = (j.customSections || [])
    .map((s) => {
      const h = loc(s.title, l);
      const c = loc(s.content, l);
      if (!h && !c) return '';
      return `<div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--border);">${h ? `<h4>${esc(h)}</h4>` : ''}${renderSafeRichPreview(c)}</div>`;
    })
    .join('');

  $('live-drawer-preview').innerHTML = `
    <div dir="${dir}">
      <span class="small-label">Post Detail Preview (${l.toUpperCase()})</span>
      ${bodyPreview || '<p class="muted">Full formatted post body & custom sections preview here.</p>'}
      ${customPreview}
    </div>
  `;
}

function insertMarkdownFmt(type) {
  const ta = $('ed-body');
  const start = ta.selectionStart;
  const end = ta.selectionEnd;
  const selected = ta.value.slice(start, end) || 'text';
  const templates = {
    h2: `\n## ${selected}\n`,
    h3: `\n### ${selected}\n`,
    bold: `**${selected}**`,
    bullet: `\n- ${selected}`,
    quote: `\n> ${selected}\n`,
    link: `[${selected}](https://example.com)`,
  };
  const ins = templates[type] || selected;
  ta.setRangeText(ins, start, end, 'end');
  ta.focus();
  renderLivePreview();
}

async function exportBrandedPosterPng() {
  const j = syncPostFromForm();
  if (!j?.image) {
    showToast('Upload or choose a Cover Image first to export a branded poster.');
    return;
  }
  const l = state.prevLang;
  const isRtl = l === 'ar';
  const tpl = resolveEffectiveCoverTemplate(j);
  const titleText = loc(tpl.titleOverride, l) || loc(j.title, l) || 'Visago Opportunity';
  const kickerText = loc(tpl.kicker, l) || loc(j.customBadge, l) || loc(j.contract, l) || 'Visago';
  const brandName = state.siteConfig?.brandName || 'Visago';

  const palettes = {
    navy: ['rgba(4,21,51,0.95)', 'rgba(8,36,84,0.52)', '#3395FF'],
    cobalt: ['rgba(5,34,94,0.95)', 'rgba(0,92,230,0.55)', '#60A5FA'],
    emerald: ['rgba(4,47,46,0.95)', 'rgba(5,150,105,0.52)', '#34D399'],
    sunset: ['rgba(45,16,44,0.95)', 'rgba(217,119,6,0.5)', '#FBBF24'],
    royal: ['rgba(15,23,66,0.95)', 'rgba(79,70,229,0.54)', '#A5B4FC'],
    obsidian: ['rgba(9,13,22,0.95)', 'rgba(15,23,42,0.54)', '#94A3B8'],
  };
  const [cStart, cMid, cAccent] = palettes[tpl.gradient] || palettes.navy;

  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 675;
  const ctx = canvas.getContext('2d');
  ctx.direction = isRtl ? 'rtl' : 'ltr';

  // Load image cleanly with CORS
  const img = new Image();
  img.crossOrigin = 'anonymous';
  const srcUrl = resolveImgSrc(j.image);
  try {
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = srcUrl;
    });
    const scale = Math.max(canvas.width / img.width, canvas.height / img.height);
    const dw = img.width * scale;
    const dh = img.height * scale;
    ctx.drawImage(img, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh);
  } catch {
    ctx.fillStyle = '#082454';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  // Gradient overlay
  if (tpl.preset !== 'none') {
    let g;
    if (tpl.preset === 'editorial-split') {
      g = isRtl
        ? ctx.createLinearGradient(canvas.width, 0, 0, 0)
        : ctx.createLinearGradient(0, 0, canvas.width, 0);
      g.addColorStop(0, cStart);
      g.addColorStop(0.58, cMid);
      g.addColorStop(1, 'rgba(4,21,51,0.08)');
    } else if (tpl.preset === 'urgent-breaking') {
      g = ctx.createLinearGradient(0, 0, 0, canvas.height);
      g.addColorStop(0, 'rgba(159,18,57,0.24)');
      g.addColorStop(0.48, 'rgba(159,18,57,0.56)');
      g.addColorStop(1, 'rgba(4,21,51,0.96)');
    } else {
      g = ctx.createLinearGradient(0, 0, 0, canvas.height);
      g.addColorStop(0, 'rgba(4,21,51,0.14)');
      g.addColorStop(0.48, cMid);
      g.addColorStop(1, cStart);
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const pad = 56;
    const fontFamily = isRtl ? '"Cairo", sans-serif' : '"Plus Jakarta Sans", "Inter", sans-serif';

    // Top kicker pill
    if (kickerText) {
      ctx.font = `800 22px ${fontFamily}`;
      const kw = ctx.measureText(kickerText).width + 40;
      const kx = isRtl ? canvas.width - pad - kw : pad;
      ctx.fillStyle = tpl.preset === 'urgent-breaking' ? '#E11D48' : cAccent;
      ctx.beginPath();
      ctx.roundRect(kx, pad, kw, 44, 22);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(kickerText, kx + kw / 2, pad + 22);
    }

    // Top Visago brand watermark
    if (tpl.showBrandMark) {
      ctx.font = `800 22px "Plus Jakarta Sans", sans-serif`;
      const bw = ctx.measureText(brandName).width + 36;
      const bx = isRtl ? pad : canvas.width - pad - bw;
      ctx.fillStyle = 'rgba(4,21,51,0.72)';
      ctx.beginPath();
      ctx.roundRect(bx, pad, bw, 44, 22);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.3)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(brandName, bx + bw / 2, pad + 22);
    }

    // Word-wrap title (up to 3 lines)
    ctx.font = `800 50px ${fontFamily}`;
    const maxW = tpl.preset === 'editorial-split' ? canvas.width * 0.68 : canvas.width - pad * 2 - 24;
    const words = titleText.split(/\s+/);
    const lines = [];
    let cur = '';
    for (const w of words) {
      const test = cur ? `${cur} ${w}` : w;
      if (ctx.measureText(test).width > maxW && cur) {
        lines.push(cur);
        cur = w;
        if (lines.length === 2) break;
      } else {
        cur = test;
      }
    }
    if (cur && lines.length < 3) lines.push(cur);

    const lineH = 64;
    const orgSpace = tpl.showOrg && j.organization ? 42 : 0;
    const blockH = lines.length * lineH + orgSpace;
    const baseY = canvas.height - pad - blockH;

    // Optional glass box
    if (tpl.preset === 'glass-card') {
      ctx.fillStyle = 'rgba(8,22,49,0.68)';
      ctx.beginPath();
      ctx.roundRect(pad - 18, baseY - 22, canvas.width - (pad - 18) * 2, blockH + 44, 24);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Optional brand accent bar
    const hasStripe = tpl.preset === 'visago-brand' || tpl.preset === 'urgent-breaking';
    if (hasStripe && tpl.align !== 'center') {
      ctx.fillStyle = tpl.preset === 'urgent-breaking' ? '#FB7185' : cAccent;
      const sx = isRtl ? canvas.width - pad - 8 : pad;
      ctx.fillRect(sx, baseY + 6, 8, blockH - 6);
    }

    const textX =
      tpl.align === 'center'
        ? canvas.width / 2
        : isRtl
          ? canvas.width - pad - (hasStripe ? 26 : 0)
          : pad + (hasStripe ? 26 : 0);
    ctx.textAlign = tpl.align === 'center' ? 'center' : isRtl ? 'right' : 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#FFFFFF';
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 14;
    lines.forEach((ln, idx) => {
      ctx.fillText(ln, textX, baseY + idx * lineH);
    });

    if (tpl.showOrg && j.organization) {
      ctx.font = `600 26px ${fontFamily}`;
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fillText(j.organization, textX, baseY + lines.length * lineH + 8);
    }
    ctx.shadowBlur = 0;
  }

  try {
    const dataUrl = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `visago-poster-${l}-${Date.now().toString().slice(-5)}.png`;
    a.click();
    showToast('Branded HD Poster PNG downloaded!');
  } catch {
    showToast('External image blocked canvas export — click "Save Local" next to Cover Image first, then export.', 4500);
  }
}

async function autoTranslatePostBuilder() {
  const j = syncPostFromForm();
  const src = state.edLang;
  const btn = $('btn-translate-all-post');
  btn.disabled = true;
  btn.textContent = 'Translating...';
  setSyncStatus('Translating 4 languages...', true);

  try {
    const fields = {
      title: j.title[src],
      location: j.location[src],
      compensation: j.compensation[src],
      contract: j.contract[src],
      diploma: j.diploma[src],
      customBadge: j.customBadge[src],
      ctaLabel: j.ctaLabel[src],
      summary: j.summary[src],
      body: j.body[src],
      missions: j.missions[src],
      requirements: j.requirements[src],
      benefits: j.benefits[src],
      tplTitle: j.coverTemplate?.titleOverride?.[src] || '',
      tplKicker: j.coverTemplate?.kicker?.[src] || '',
    };

    await Promise.all(
      LANGS.filter((l) => l !== src).map(async (target) => {
        const res = await api('/api/translate', { method: 'POST', body: { source: src, target, fields } });
        const tr = res.translated || {};
        for (const k of Object.keys(fields)) {
          if (k === 'tplTitle') {
            if (tr[k] !== undefined) j.coverTemplate.titleOverride[target] = tr[k];
          } else if (k === 'tplKicker') {
            if (tr[k] !== undefined) j.coverTemplate.kicker[target] = tr[k];
          } else if (tr[k] !== undefined) {
            j[k][target] = tr[k];
          }
        }
        // Also translate custom sections
        for (const sec of j.customSections) {
          if (sec.title[src] || sec.content[src]) {
            const sRes = await api('/api/translate', {
              method: 'POST',
              body: { source: src, target, fields: { t: sec.title[src], c: sec.content[src] } },
            });
            sec.title[target] = sRes.translated?.t ?? sec.title[src];
            sec.content[target] = sRes.translated?.c ?? sec.content[src];
          }
        }
      })
    );
    showToast('Translated into AR, FR, EN & ES!');
    renderLivePreview();
  } catch (err) {
    showToast(`Translation warning: ${err.message}`, 4000);
  } finally {
    btn.disabled = false;
    btn.textContent = '✨ Auto-Translate All 4 Languages';
    setSyncStatus(state.mode === 'local' ? 'Local Mode' : 'Live Synced');
  }
}

async function savePostBuilder() {
  const j = syncPostFromForm();
  if (!j.organization) {
    showToast('Please enter an Organization / Employer name.');
    $('ed-org').focus();
    return;
  }
  if (!LANGS.some((l) => j.title[l])) {
    showToast('Please enter a Post Title in at least one language.');
    $('ed-title').focus();
    return;
  }
  // Fill any empty languages with first non-empty fallback so cards never show blank
  for (const field of ['title', 'location', 'compensation', 'contract', 'diploma', 'summary']) {
    const fallback = LANGS.map((l) => j[field][l]).find(Boolean) || '';
    for (const l of LANGS) {
      if (!j[field][l]) j[field][l] = fallback;
    }
  }

  const btn = $('btn-save-post');
  btn.disabled = true;
  btn.textContent = 'Saving...';
  setSyncStatus('Committing post...', true);
  try {
    const endpoint = j.id ? `/api/jobs/${encodeURIComponent(j.id)}` : '/api/jobs';
    const method = j.id ? 'PUT' : 'POST';
    const res = await api(endpoint, { method, body: j });
    const savedJob = res.job || j;
    await refreshState(true);
    $('post-editor-panel').hidden = true;
    $('posts-list-panel').hidden = false;
    showToast('Post saved & committed to Visago!');
    if ((savedJob.status || 'published') === 'published') {
      openShareKitModal(savedJob, true);
    }
  } catch (err) {
    showToast(`Save failed: ${err.message}`, 4500);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Save & Publish';
    setSyncStatus(state.mode === 'local' ? 'Local Mode' : 'Live Synced');
  }
}

// ============================================================================
// VIEW 4: SCHOLARSHIPS
// ============================================================================

function renderScholList() {
  const host = $('schol-list-container');
  if (!state.scholarships.length) {
    host.innerHTML = `<div class="card"><p class="muted">No scholarships yet.</p></div>`;
    return;
  }
  host.innerHTML = state.scholarships
    .map(
      (s) => `
      <div class="item-row">
        <div class="item-row-left">
          <div class="item-thumb">${s.image ? `<img src="${esc(resolveImgSrc(s.image))}" alt="" />` : '🎓'}</div>
          <div class="item-meta">
            <div class="item-title">${esc(loc(s.title, 'ar') || loc(s.title, 'en'))}</div>
            <div class="item-sub">
              <span>${esc(loc(s.country, 'en'))}</span>
              <span class="badge badge-live">${esc(loc(s.funding, 'en') || s.region)}</span>
            </div>
          </div>
        </div>
        <div class="btn-row">
          <button type="button" class="btn btn-primary btn-xs" data-edit-schol="${esc(s.id)}">Edit</button>
          <button type="button" class="btn btn-danger-outline btn-xs" data-del-schol="${esc(s.id)}">Delete</button>
        </div>
      </div>
    `
    )
    .join('');

  host.querySelectorAll('[data-edit-schol]').forEach((b) => {
    b.addEventListener('click', () => {
      const s = state.scholarships.find((x) => x.id === b.dataset.editSchol);
      if (s) openScholEditor(s);
    });
  });
  host.querySelectorAll('[data-del-schol]').forEach((b) => {
    b.addEventListener('click', async () => {
      if (!confirm('Delete this scholarship?')) return;
      setSyncStatus('Deleting...', true);
      try {
        await api(`/api/scholarships/${encodeURIComponent(b.dataset.delSchol)}`, { method: 'DELETE' });
        await refreshState(true);
        showToast('Scholarship deleted.');
      } catch (err) {
        showToast(err.message, 4000);
      } finally {
        setSyncStatus(state.mode === 'local' ? 'Local Mode' : 'Live Synced');
      }
    });
  });
}

function openScholEditor(item = null) {
  const s = structuredClone(
    item || {
      id: '',
      region: 'europe',
      fullFunding: true,
      url: '',
      image: '',
      title: emptyLocalized(),
      country: emptyLocalized(),
      funding: emptyLocalized(),
      level: emptyLocalized(),
      window: emptyLocalized(),
      desc: emptyLocalized(),
    }
  );
  s.title = ensureLocalized(s.title);
  s.country = ensureLocalized(s.country);
  s.funding = ensureLocalized(s.funding);
  s.level = ensureLocalized(s.level);
  s.window = ensureLocalized(s.window);
  s.desc = ensureLocalized(s.desc);

  state.editingSchol = s;
  state.schLang = 'ar';
  $('sch-id').value = s.id || '';
  $('sch-region').value = s.region || 'europe';
  $('sch-url').value = s.url || '';
  $('sch-image').value = s.image || '';
  $('sch-full').checked = Boolean(s.fullFunding);
  $('btn-del-schol').hidden = !s.id;

  loadScholLangFields();
  $('schol-list-panel').hidden = true;
  $('schol-editor-panel').hidden = false;
}

function loadScholLangFields() {
  const s = state.editingSchol;
  const l = state.schLang;
  document.querySelectorAll('[data-sch-lang]').forEach((b) => b.classList.toggle('is-active', b.dataset.schLang === l));
  $('sch-lang-fields').setAttribute('dir', l === 'ar' ? 'rtl' : 'ltr');
  $('sch-title').value = s.title[l] || '';
  $('sch-country').value = s.country[l] || '';
  $('sch-funding').value = s.funding[l] || '';
  $('sch-level').value = s.level[l] || '';
  $('sch-window').value = s.window[l] || '';
  $('sch-desc').value = s.desc[l] || '';
}

function syncScholFromForm() {
  const s = state.editingSchol;
  const l = state.schLang;
  s.id = $('sch-id').value.trim();
  s.region = $('sch-region').value;
  s.url = $('sch-url').value.trim();
  s.image = $('sch-image').value.trim();
  s.fullFunding = $('sch-full').checked;
  s.title[l] = $('sch-title').value.trim();
  s.country[l] = $('sch-country').value.trim();
  s.funding[l] = $('sch-funding').value.trim();
  s.level[l] = $('sch-level').value.trim();
  s.window[l] = $('sch-window').value.trim();
  s.desc[l] = $('sch-desc').value.trim();
  return s;
}

// ============================================================================
// VIEW 5: FULL SITE CONTROL
// ============================================================================

function normalizeSiteConfig(raw) {
  const c = structuredClone(raw || {});
  c.brandName = c.brandName || 'Visago';
  c.brandLogo = c.brandLogo || 'assets/visago-logo.png';
  c.heroImage = c.heroImage || 'assets/images/hero-careers.jpg';
  c.adminApiUrl = c.adminApiUrl || '';
  c.theme = { brandBlue: '#007BFF', brandNavy: '#082454', defaultMode: 'light', defaultLocale: 'ar', ...(c.theme || {}) };
  c.announcement = { enabled: false, style: 'brand', link: '', text: emptyLocalized(), ...(c.announcement || {}) };
  c.announcement.text = ensureLocalized(c.announcement.text);
  c.hero = c.hero || {};
  for (const k of ['eyebrow', 'titleStart', 'titleAccent', 'subtitle', 'captionTitle', 'captionSub']) {
    c.hero[k] = ensureLocalized(c.hero[k]);
  }
  c.seo = { title: ensureLocalized(c.seo?.title), description: ensureLocalized(c.seo?.description) };
  c.sectors = {
    international: 'assets/images/sector-international.jpg',
    public: 'assets/images/sector-public.jpg',
    tech: 'assets/images/sector-tech.jpg',
    healthcare: 'assets/images/sector-healthcare.jpg',
    ...(c.sectors || {}),
  };
  c.quickSearches = {
    ar: c.quickSearches?.ar || [],
    fr: c.quickSearches?.fr || [],
    en: c.quickSearches?.en || [],
    es: c.quickSearches?.es || [],
  };
  c.visibility = { showSectors: true, showCalculator: true, showQuickSearches: true, ...(c.visibility || {}) };
  c.defaultCoverTemplate = {
    preset: 'gradient-bottom',
    gradient: 'navy',
    showOrg: true,
    showBrandMark: true,
    align: 'start',
    ...(c.defaultCoverTemplate || {}),
  };
  c.footer = {
    tagline: ensureLocalized(c.footer?.tagline),
    contactEmail: c.footer?.contactEmail || 'dimaannonce10@gmail.com',
    socials: { linkedin: '', facebook: '', instagram: '', whatsapp: '', telegram: '', ...(c.footer?.socials || {}) },
  };
  c.contact = {
    email: c.contact?.email || c.footer.contactEmail || 'dimaannonce10@gmail.com',
    location: c.contact?.location || 'Casablanca & Rabat, Morocco',
    formEndpoint: c.contact?.formEndpoint || '',
    responseTime: c.contact?.responseTime || '24–48 hours',
  };
  c.legal = {
    lastUpdated: c.legal?.lastUpdated || todayIso(),
    privacyExtra: ensureLocalized(c.legal?.privacyExtra),
    termsExtra: ensureLocalized(c.legal?.termsExtra),
  };
  c.analytics = {
    ga4Id: c.analytics?.ga4Id || '',
    goatCounterCode: c.analytics?.goatCounterCode || '',
  };
  return c;
}

function loadSiteConfigIntoForm() {
  state.cfgDraft = normalizeSiteConfig(state.siteConfig);
  const c = state.cfgDraft;

  $('cfg-brand-name').value = c.brandName;
  $('cfg-brand-logo').value = c.brandLogo;
  $('cfg-hero-image').value = c.heroImage;
  $('cfg-color-blue').value = c.theme.brandBlue;
  $('cfg-color-blue-hex').value = c.theme.brandBlue;
  $('cfg-color-navy').value = c.theme.brandNavy;
  $('cfg-color-navy-hex').value = c.theme.brandNavy;

  $('cfg-ann-enabled').checked = Boolean(c.announcement.enabled);
  $('cfg-ann-style').value = c.announcement.style || 'brand';
  $('cfg-ann-link').value = c.announcement.link || '';
  $('cfg-ann-ar').value = c.announcement.text.ar || '';
  $('cfg-ann-fr').value = c.announcement.text.fr || '';
  $('cfg-ann-en').value = c.announcement.text.en || '';
  $('cfg-ann-es').value = c.announcement.text.es || '';

  $('cfg-vis-sectors').checked = c.visibility.showSectors !== false;
  $('cfg-vis-calc').checked = c.visibility.showCalculator !== false;
  $('cfg-vis-quick').checked = c.visibility.showQuickSearches !== false;

  $('cfg-tpl-preset').value = c.defaultCoverTemplate.preset || 'gradient-bottom';
  $('cfg-tpl-grad').value = c.defaultCoverTemplate.gradient || 'navy';
  $('cfg-tpl-align').value = c.defaultCoverTemplate.align || 'start';
  $('cfg-tpl-org').checked = c.defaultCoverTemplate.showOrg !== false;
  $('cfg-tpl-brand').checked = c.defaultCoverTemplate.showBrandMark !== false;

  $('cfg-sec-international').value = c.sectors.international;
  $('cfg-sec-public').value = c.sectors.public;
  $('cfg-sec-tech').value = c.sectors.tech;
  $('cfg-sec-healthcare').value = c.sectors.healthcare;

  $('cfg-email').value = c.footer.contactEmail || '';
  $('cfg-soc-linkedin').value = c.footer.socials.linkedin || '';
  $('cfg-soc-facebook').value = c.footer.socials.facebook || '';
  $('cfg-soc-instagram').value = c.footer.socials.instagram || '';
  $('cfg-soc-whatsapp').value = c.footer.socials.whatsapp || '';
  $('cfg-soc-telegram').value = c.footer.socials.telegram || '';
  $('cfg-contact-location').value = c.contact.location || '';
  $('cfg-contact-response').value = c.contact.responseTime || '';
  $('cfg-contact-endpoint').value = c.contact.formEndpoint || '';
  $('cfg-legal-updated').value = c.legal.lastUpdated || todayIso();
  $('cfg-admin-api-url').value = c.adminApiUrl || state.apiBase || '';
  if ($('an-ga4-id')) $('an-ga4-id').value = c.analytics.ga4Id || '';
  if ($('an-gc-code')) $('an-gc-code').value = c.analytics.goatCounterCode || '';

  loadSiteLangFields();
  refreshSiteMediaPreviews();
}

function loadSiteLangFields() {
  const c = state.cfgDraft;
  const l = state.cfgLang;
  document.querySelectorAll('[data-cfg-lang]').forEach((b) => b.classList.toggle('is-active', b.dataset.cfgLang === l));
  $('cfg-lang-fields').setAttribute('dir', l === 'ar' ? 'rtl' : 'ltr');

  $('cfg-h-eyebrow').value = c.hero.eyebrow[l] || '';
  $('cfg-h-titleStart').value = c.hero.titleStart[l] || '';
  $('cfg-h-titleAccent').value = c.hero.titleAccent[l] || '';
  $('cfg-h-captionTitle').value = c.hero.captionTitle[l] || '';
  $('cfg-h-subtitle').value = c.hero.subtitle[l] || '';
  $('cfg-seo-title').value = c.seo.title[l] || '';
  $('cfg-seo-desc').value = c.seo.description[l] || '';
  $('cfg-footer-tagline').value = c.footer.tagline[l] || '';
  $('cfg-quick-chips').value = (c.quickSearches[l] || []).join(', ');
}

function syncSiteConfigFromForm() {
  const c = state.cfgDraft;
  const l = state.cfgLang;

  c.brandName = $('cfg-brand-name').value.trim() || 'Visago';
  c.brandLogo = $('cfg-brand-logo').value.trim();
  c.heroImage = $('cfg-hero-image').value.trim();
  c.adminApiUrl = $('cfg-admin-api-url').value.trim();

  c.theme.brandBlue = $('cfg-color-blue-hex').value.trim() || '#007BFF';
  c.theme.brandNavy = $('cfg-color-navy-hex').value.trim() || '#082454';

  c.announcement.enabled = $('cfg-ann-enabled').checked;
  c.announcement.style = $('cfg-ann-style').value;
  c.announcement.link = $('cfg-ann-link').value.trim();
  c.announcement.text = {
    ar: $('cfg-ann-ar').value.trim(),
    fr: $('cfg-ann-fr').value.trim(),
    en: $('cfg-ann-en').value.trim(),
    es: $('cfg-ann-es').value.trim(),
  };

  c.visibility = {
    showSectors: $('cfg-vis-sectors').checked,
    showCalculator: $('cfg-vis-calc').checked,
    showQuickSearches: $('cfg-vis-quick').checked,
  };

  c.defaultCoverTemplate = {
    preset: $('cfg-tpl-preset').value || 'gradient-bottom',
    gradient: $('cfg-tpl-grad').value || 'navy',
    align: $('cfg-tpl-align').value || 'start',
    showOrg: $('cfg-tpl-org').checked,
    showBrandMark: $('cfg-tpl-brand').checked,
  };

  c.hero.eyebrow[l] = $('cfg-h-eyebrow').value.trim();
  c.hero.titleStart[l] = $('cfg-h-titleStart').value.trim();
  c.hero.titleAccent[l] = $('cfg-h-titleAccent').value.trim();
  c.hero.captionTitle[l] = $('cfg-h-captionTitle').value.trim();
  c.hero.subtitle[l] = $('cfg-h-subtitle').value.trim();
  c.seo.title[l] = $('cfg-seo-title').value.trim();
  c.seo.description[l] = $('cfg-seo-desc').value.trim();
  c.footer.tagline[l] = $('cfg-footer-tagline').value.trim();
  c.quickSearches[l] = $('cfg-quick-chips').value.split(',').map((s) => s.trim()).filter(Boolean);

  c.sectors = {
    international: $('cfg-sec-international').value.trim(),
    public: $('cfg-sec-public').value.trim(),
    tech: $('cfg-sec-tech').value.trim(),
    healthcare: $('cfg-sec-healthcare').value.trim(),
  };

  c.footer.contactEmail = $('cfg-email').value.trim();
  c.footer.socials = {
    linkedin: $('cfg-soc-linkedin').value.trim(),
    facebook: $('cfg-soc-facebook').value.trim(),
    instagram: $('cfg-soc-instagram').value.trim(),
    whatsapp: $('cfg-soc-whatsapp').value.trim(),
    telegram: $('cfg-soc-telegram').value.trim(),
  };
  c.contact = {
    email: c.footer.contactEmail || 'dimaannonce10@gmail.com',
    location: $('cfg-contact-location').value.trim() || 'Casablanca & Rabat, Morocco',
    formEndpoint: $('cfg-contact-endpoint').value.trim(),
    responseTime: $('cfg-contact-response').value.trim() || '24–48 hours',
  };
  c.legal = {
    ...(c.legal || {}),
    lastUpdated: $('cfg-legal-updated').value || todayIso(),
  };
  return c;
}

function refreshSiteMediaPreviews() {
  const setPrev = (elId, path) => {
    const el = $(elId);
    if (!el) return;
    el.innerHTML = path ? `<img src="${esc(resolveImgSrc(path))}" alt="" />` : `<span class="muted">None</span>`;
  };
  setPrev('cfg-logo-preview', $('cfg-brand-logo').value);
  setPrev('cfg-hero-preview', $('cfg-hero-image').value);
  setPrev('cfg-sec-international-prev', $('cfg-sec-international').value);
  setPrev('cfg-sec-public-prev', $('cfg-sec-public').value);
  setPrev('cfg-sec-tech-prev', $('cfg-sec-tech').value);
  setPrev('cfg-sec-healthcare-prev', $('cfg-sec-healthcare').value);
}

// ============================================================================
// VIEW 6: MEDIA LIBRARY & MODAL PICKER
// ============================================================================

function renderMediaLibrary() {
  const grid = $('media-grid');
  if (!state.media.length) {
    grid.innerHTML = `<div class="card" style="grid-column:1/-1;"><p class="muted">No images found yet. Upload or download your first image above.</p></div>`;
    return;
  }
  grid.innerHTML = state.media
    .map(
      (m) => `
      <div class="media-card">
        <div class="media-card-img"><img src="${esc(resolveImgSrc(m.path))}" alt="${esc(m.name)}" loading="lazy" /></div>
        <div class="media-card-info">
          <div class="media-card-name" title="${esc(m.path)}">${esc(m.name)}</div>
          <div class="btn-row">
            <button type="button" class="btn btn-outline btn-xs" style="flex:1;" data-copy-media="${esc(m.path)}">Copy Path</button>
            ${m.isUpload ? `<button type="button" class="btn btn-danger-outline btn-xs" data-del-media="${esc(m.path)}">Del</button>` : ''}
          </div>
        </div>
      </div>
    `
    )
    .join('');

  grid.querySelectorAll('[data-copy-media]').forEach((b) => {
    b.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(b.dataset.copyMedia);
        showToast(`Copied: ${b.dataset.copyMedia}`);
      } catch {
        showToast(b.dataset.copyMedia);
      }
    });
  });

  grid.querySelectorAll('[data-del-media]').forEach((b) => {
    b.addEventListener('click', async () => {
      if (!confirm(`Delete ${b.dataset.delMedia}?`)) return;
      setSyncStatus('Deleting image...', true);
      try {
        await api(`/api/media?path=${encodeURIComponent(b.dataset.delMedia)}`, { method: 'DELETE' });
        await refreshState(true);
        showToast('Image deleted.');
      } catch (err) {
        showToast(err.message, 4000);
      } finally {
        setSyncStatus(state.mode === 'local' ? 'Local Mode' : 'Live Synced');
      }
    });
  });
}

function openMediaPicker(onSelect) {
  state.mediaPickCallback = onSelect;
  const grid = $('media-modal-grid');
  grid.innerHTML = state.media
    .map(
      (m) => `
      <button type="button" class="media-card" style="cursor:pointer;text-align:left;padding:0;" data-modal-pick="${esc(m.path)}">
        <div class="media-card-img"><img src="${esc(resolveImgSrc(m.path))}" alt="${esc(m.name)}" loading="lazy" /></div>
        <div class="media-card-info"><div class="media-card-name">${esc(m.name)}</div></div>
      </button>
    `
    )
    .join('');
  grid.querySelectorAll('[data-modal-pick]').forEach((b) => {
    b.addEventListener('click', () => {
      const cb = state.mediaPickCallback;
      $('media-modal').hidden = true;
      cb?.(b.dataset.modalPick);
    });
  });
  $('media-modal').hidden = false;
}

// ============================================================================
// Event Bindings & Init
// ============================================================================

function bindEvents() {
  // Auth mode tabs (Direct GitHub vs Cloudflare Worker)
  document.querySelectorAll('[data-auth-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      const target = tab.dataset.authTab;
      document.querySelectorAll('[data-auth-tab]').forEach((t) => {
        const active = t.dataset.authTab === target;
        t.classList.toggle('is-active', active);
        t.setAttribute('aria-selected', String(active));
      });
      $('direct-login-form').hidden = target !== 'direct';
      $('login-form').hidden = target !== 'worker';
    });
  });

  // Direct GitHub login form (Zero-Backend Mode)
  $('direct-login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const repoStr = $('direct-repo').value.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/^\/+|\/+$/g, '');
    const branch = $('direct-branch').value.trim() || 'main';
    const token = $('direct-token').value.trim();
    const remember = $('direct-remember').checked;
    const errEl = $('direct-login-error');
    const btn = $('btn-direct-submit');

    errEl.hidden = true;
    const parts = repoStr.split('/');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      errEl.textContent = 'Repository must be in the format "owner/repo" (e.g. dimaannonce10-alt/visago).';
      errEl.hidden = false;
      return;
    }

    btn.disabled = true;
    btn.textContent = 'Verifying GitHub Token...';
    try {
      const cfg = { owner: parts[0], repo: parts[1], branch, token };
      await verifyDirectGitHub(cfg);
      state.mode = 'direct';
      state.directCfg = cfg;
      localStorage.setItem(STORAGE.mode, 'direct');
      localStorage.setItem(STORAGE.directRepo, `${cfg.owner}/${cfg.repo}`);
      localStorage.setItem(STORAGE.directBranch, cfg.branch);
      if (remember) {
        localStorage.setItem(STORAGE.directToken, token);
      } else {
        localStorage.removeItem(STORAGE.directToken);
        sessionStorage.setItem(STORAGE.directToken, token);
      }
      showAdminShell();
      await refreshState();
      showToast('Connected directly to GitHub! Zero backend needed.');
    } catch (err) {
      errEl.textContent = err.message || 'Could not verify GitHub token.';
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = 'Sign In with GitHub Token';
    }
  });

  // Worker Login form
  $('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const apiUrl = $('login-api-url').value.trim().replace(/\/+$/, '');
    const password = $('login-password').value;
    const btn = $('btn-login-submit');
    $('login-error').hidden = true;
    btn.disabled = true;
    btn.textContent = 'Signing in...';

    try {
      const res = await fetch(`${apiUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.token) {
        throw new Error(data.error || `Login failed (HTTP ${res.status})`);
      }
      state.mode = 'worker';
      state.apiBase = apiUrl;
      state.token = data.token;
      localStorage.setItem(STORAGE.mode, 'worker');
      localStorage.setItem(STORAGE.apiUrl, apiUrl);
      localStorage.setItem(STORAGE.token, data.token);
      showAdminShell();
      await refreshState();
      showToast('Welcome to Visago Admin!');
    } catch (err) {
      $('login-error').textContent = err.message || 'Could not reach Worker API URL.';
      $('login-error').hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = 'Sign In to Visago Admin';
    }
  });

  // Local dev connect
  $('btn-local-connect').addEventListener('click', async () => {
    state.mode = 'local';
    localStorage.setItem(STORAGE.mode, 'local');
    showAdminShell();
    await refreshState();
    showToast('Connected to Local Visago Server!');
  });

  $('btn-logout').addEventListener('click', () => logout(false));

  // Sidebar & mobile menu
  document.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.nav));
  });
  $('btn-open-sidebar').addEventListener('click', () => {
    $('admin-sidebar').classList.add('is-open');
    $('mobile-backdrop').hidden = false;
  });
  const closeSide = () => {
    $('admin-sidebar').classList.remove('is-open');
    $('mobile-backdrop').hidden = true;
  };
  $('btn-close-sidebar').addEventListener('click', closeSide);
  $('mobile-backdrop').addEventListener('click', closeSide);

  // Topbar actions
  $('btn-refresh-state').addEventListener('click', () => refreshState());
  $('btn-theme-toggle').addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme') || 'light';
    applyTheme(cur === 'dark' ? 'light' : 'dark');
  });
  const goNewPost = () => {
    switchView('posts');
    openPostBuilder(null);
  };
  $('topbar-new-post-btn').addEventListener('click', goNewPost);
  $('qa-new-post').addEventListener('click', goNewPost);

  const openSheetImporter = () => {
    switchView('crawler');
    setCrawlMode('sheet');
  };
  $('qa-import-sheet')?.addEventListener('click', openSheetImporter);
  $('btn-posts-import-sheet')?.addEventListener('click', openSheetImporter);

  // Dashboard quick scrape -> switches to scraper & runs immediately
  $('dash-quick-scrape-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const u = $('dash-quick-url').value.trim();
    if (!u) return;
    $('scrape-url-input').value = u;
    switchView('scraper');
    runScrape(u);
  });

  // Scraper view: URL vs Paste Raw Text tabs
  document.querySelectorAll('[data-scrape-input]').forEach((tab) => {
    tab.addEventListener('click', () => {
      const m = tab.dataset.scrapeInput;
      document.querySelectorAll('[data-scrape-input]').forEach((t) => t.classList.toggle('is-active', t.dataset.scrapeInput === m));
      $('scrape-form').hidden = m !== 'url';
      $('scrape-paste-form').hidden = m !== 'text';
    });
  });

  $('scrape-paste-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const rawText = $('paste-raw-text').value.trim();
    const srcUrl = $('paste-source-url').value.trim();
    const orgHint = $('paste-org-hint').value.trim();
    if (!rawText) return;
    try {
      const ex = extractFromRawTextDirect(rawText, srcUrl, orgHint);
      await populateScraperReviewForm(ex);
    } catch (err) {
      showToast(err.message, 4500);
    }
  });

  $('scrape-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const u = $('scrape-url-input').value.trim();
    if (u) runScrape(u);
  });
  $('btn-scrape-ai-polish').addEventListener('click', runAiPolishOnScraped);
  $('btn-scrape-preview').addEventListener('click', () => {
    const ex = state.scraped || {};
    const draft = buildPreviewSnapshotFromScraper(ex);
    openPostPreviewModal(draft, false);
  });
  $('btn-builder-full-preview').addEventListener('click', () => {
    const j = syncPostFromForm();
    if (j) openPostPreviewModal(structuredClone(j), false);
  });
  $('btn-set-gemini-key').addEventListener('click', () => {
    const current = localStorage.getItem(STORAGE.geminiKey) || '';
    const entered = prompt(
      'Optional: Paste a free Google Gemini API key (aistudio.google.com/apikey) for 1-click AI Pro Rewriting.\nLeave blank to remove saved key:',
      current
    );
    if (entered === null) return;
    if (entered.trim()) {
      localStorage.setItem(STORAGE.geminiKey, entered.trim());
      if ($('opt-ai-rewrite')) $('opt-ai-rewrite').checked = true;
      showToast('Gemini API key saved in this browser!');
    } else {
      localStorage.removeItem(STORAGE.geminiKey);
      if ($('opt-ai-rewrite')) $('opt-ai-rewrite').checked = false;
      showToast('Gemini API key removed.');
    }
  });
  if (localStorage.getItem(STORAGE.geminiKey) && $('opt-ai-rewrite')) {
    $('opt-ai-rewrite').checked = true;
  }

  // Scraper custom Cover / Logo upload, Library picker, manual URL & live template preview
  $('sc-cover-file').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      state.scrapedCover = await uploadFile(f);
      renderScrapedImages();
    } catch (err) {
      showToast(err.message, 4000);
    }
    e.target.value = '';
  });
  $('sc-cover-lib').addEventListener('click', () =>
    openMediaPicker((p) => {
      state.scrapedCover = p;
      renderScrapedImages();
    })
  );
  $('sc-cover-url').addEventListener('input', (e) => {
    state.scrapedCover = e.target.value.trim();
    renderScrapedImages();
  });
  $('sc-cover-clear').addEventListener('click', () => {
    state.scrapedCover = '';
    renderScrapedImages();
  });

  $('sc-logo-file').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      state.scrapedLogo = await uploadFile(f);
      renderScrapedImages();
    } catch (err) {
      showToast(err.message, 4000);
    }
    e.target.value = '';
  });
  $('sc-logo-lib').addEventListener('click', () =>
    openMediaPicker((p) => {
      state.scrapedLogo = p;
      renderScrapedImages();
    })
  );
  $('sc-logo-url').addEventListener('input', (e) => {
    state.scrapedLogo = e.target.value.trim();
    renderScrapedImages();
  });
  $('sc-logo-clear').addEventListener('click', () => {
    state.scrapedLogo = '';
    renderScrapedImages();
  });

  ['sc-title', 'sc-org', 'sc-contract', 'sc-tpl-preset', 'sc-tpl-grad'].forEach((id) => {
    $(id)?.addEventListener('input', renderScrapedImages);
    $(id)?.addEventListener('change', renderScrapedImages);
  });
  [
    'sc-location',
    'sc-compensation',
    'sc-deadline',
    'sc-category',
    'sc-diploma',
    'sc-positions',
    'sc-visa',
    'sc-urgent',
    'sc-featured',
    'sc-summary',
    'sc-body',
    'sc-missions',
    'sc-requirements',
    'sc-benefits',
  ].forEach((id) => {
    $(id)?.addEventListener('input', renderScraperLivePreview);
    $(id)?.addEventListener('change', renderScraperLivePreview);
  });
  document.querySelectorAll('[data-sc-prev-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.scrapePreviewMode = btn.dataset.scPrevMode;
      renderScraperLivePreview();
    });
  });
  $('btn-sc-live-fullscreen')?.addEventListener('click', () => {
    const draft = buildPreviewSnapshotFromScraper(state.scraped || {});
    openPostPreviewModal(draft, false);
  });

  $('btn-scrape-publish').addEventListener('click', async () => {
    const btn = $('btn-scrape-publish');
    btn.disabled = true;
    btn.textContent = 'Publishing...';
    try {
      const built = await buildItemFromScrape();
      setSyncStatus('Publishing to website...', true);
      if (built.dest === 'scholarship') {
        await api('/api/scholarships', { method: 'POST', body: built.item });
        await refreshState(true);
        showToast('Scholarship scraped & published live!');
        switchView('scholarships');
      } else {
        const res = await api('/api/jobs', { method: 'POST', body: built.item });
        const savedJob = res.job || built.item;
        await refreshState(true);
        showToast('Job offer scraped, translated & published live!');
        switchView('posts');
        openShareKitModal(savedJob, true);
      }
      $('scrape-result-panel').hidden = true;
      $('scrape-url-input').value = '';
    } catch (err) {
      showToast(`Publish failed: ${err.message}`, 4500);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Publish Live to Site';
      setSyncStatus(state.mode === 'local' ? 'Local Mode' : 'Live Synced');
    }
  });

  $('btn-scrape-to-builder').addEventListener('click', async () => {
    const btn = $('btn-scrape-to-builder');
    btn.disabled = true;
    btn.textContent = 'Preparing...';
    try {
      const built = await buildItemFromScrape();
      if (built.dest === 'scholarship') {
        switchView('scholarships');
        openScholEditor(built.item);
      } else {
        switchView('posts');
        openPostBuilder(built.item);
      }
    } catch (err) {
      showToast(err.message, 4000);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Customize in Post Builder';
      setSyncStatus(state.mode === 'local' ? 'Local Mode' : 'Live Synced');
    }
  });

  // Posts list filters
  ['posts-search', 'posts-filter-status', 'posts-filter-cat'].forEach((id) => {
    $(id).addEventListener('input', renderPostsList);
    $(id).addEventListener('change', renderPostsList);
  });
  $('btn-create-post').addEventListener('click', () => openPostBuilder(null));
  $('btn-back-posts').addEventListener('click', () => {
    $('post-editor-panel').hidden = true;
    $('posts-list-panel').hidden = false;
  });

  // Post builder form bindings
  $('post-editor-form').addEventListener('input', () => {
    updateEditorMediaPreviews();
    renderLivePreview();
  });
  $('post-editor-form').addEventListener('change', () => {
    updateEditorMediaPreviews();
    renderLivePreview();
  });

  document.querySelectorAll('[data-ed-lang]').forEach((b) => {
    b.addEventListener('click', () => {
      syncPostFromForm();
      state.edLang = b.dataset.edLang;
      state.prevLang = b.dataset.edLang;
      loadPostLangFields();
      renderLivePreview();
    });
  });

  document.querySelectorAll('[data-prev-lang]').forEach((b) => {
    b.addEventListener('click', () => {
      state.prevLang = b.dataset.prevLang;
      renderLivePreview();
    });
  });

  document.querySelectorAll('[data-fmt]').forEach((b) => {
    b.addEventListener('click', () => insertMarkdownFmt(b.dataset.fmt));
  });

  // Cover Image Template Picker & Gradient Swatches
  document.querySelectorAll('[data-tpl-preset]').forEach((b) => {
    b.addEventListener('click', () => {
      $('ed-tpl-preset').value = b.dataset.tplPreset;
      syncTemplatePickerUI();
      renderLivePreview();
    });
  });
  document.querySelectorAll('[data-tpl-grad]').forEach((b) => {
    b.addEventListener('click', () => {
      $('ed-tpl-grad').value = b.dataset.tplGrad;
      syncTemplatePickerUI();
      renderLivePreview();
    });
  });
  $('btn-export-poster').addEventListener('click', exportBrandedPosterPng);

  $('btn-add-custom-section').addEventListener('click', () => {
    state.editingJob.customSections.push({ title: emptyLocalized(), content: emptyLocalized() });
    renderCustomSectionsEditor();
    renderLivePreview();
  });

  $('ed-cover-file').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      $('ed-image').value = await uploadFile(f);
      updateEditorMediaPreviews();
      renderLivePreview();
    } catch (err) {
      showToast(err.message, 4000);
    }
    e.target.value = '';
  });
  $('ed-cover-lib').addEventListener('click', () =>
    openMediaPicker((p) => {
      $('ed-image').value = p;
      updateEditorMediaPreviews();
      renderLivePreview();
    })
  );
  $('ed-cover-dl').addEventListener('click', async () => {
    const u = $('ed-image').value.trim();
    if (!/^https?:\/\//i.test(u)) return showToast('Enter an external https:// image URL first.');
    try {
      $('ed-image').value = await downloadRemoteImg(u, 'cover');
      updateEditorMediaPreviews();
      renderLivePreview();
      showToast('Cover saved locally to assets/uploads/!');
    } catch (err) {
      showToast(err.message, 4000);
    }
  });
  $('ed-cover-clear').addEventListener('click', () => {
    $('ed-image').value = '';
    updateEditorMediaPreviews();
    renderLivePreview();
  });

  $('ed-logo-file').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      $('ed-logo').value = await uploadFile(f);
      updateEditorMediaPreviews();
      renderLivePreview();
    } catch (err) {
      showToast(err.message, 4000);
    }
    e.target.value = '';
  });
  $('ed-logo-lib').addEventListener('click', () =>
    openMediaPicker((p) => {
      $('ed-logo').value = p;
      updateEditorMediaPreviews();
      renderLivePreview();
    })
  );
  $('ed-logo-clear').addEventListener('click', () => {
    $('ed-logo').value = '';
    updateEditorMediaPreviews();
    renderLivePreview();
  });

  $('ed-gallery-file').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const p = await uploadFile(f);
      state.editingJob.gallery.push(p);
      renderGalleryEditor();
      renderLivePreview();
    } catch (err) {
      showToast(err.message, 4000);
    }
    e.target.value = '';
  });
  $('ed-gallery-lib').addEventListener('click', () =>
    openMediaPicker((p) => {
      state.editingJob.gallery.push(p);
      renderGalleryEditor();
      renderLivePreview();
    })
  );

  $('btn-translate-all-post').addEventListener('click', autoTranslatePostBuilder);
  $('btn-save-post').addEventListener('click', savePostBuilder);
  $('btn-dup-post').addEventListener('click', () => {
    const copy = structuredClone(syncPostFromForm());
    copy.id = '';
    copy.publishedAt = todayIso();
    openPostBuilder(copy);
    showToast('Duplicated as a new post — click Save to publish.');
  });
  $('btn-del-post').addEventListener('click', async () => {
    const id = $('ed-id').value;
    if (!id || !confirm('Delete this post permanently?')) return;
    setSyncStatus('Deleting...', true);
    try {
      await api(`/api/jobs/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await refreshState(true);
      $('post-editor-panel').hidden = true;
      $('posts-list-panel').hidden = false;
      showToast('Post deleted.');
    } catch (err) {
      showToast(err.message, 4000);
    } finally {
      setSyncStatus(state.mode === 'local' ? 'Local Mode' : 'Live Synced');
    }
  });

  // Scholarships editor bindings
  $('btn-new-schol').addEventListener('click', () => openScholEditor(null));
  $('btn-back-schol').addEventListener('click', () => {
    $('schol-editor-panel').hidden = true;
    $('schol-list-panel').hidden = false;
  });
  document.querySelectorAll('[data-sch-lang]').forEach((b) => {
    b.addEventListener('click', () => {
      syncScholFromForm();
      state.schLang = b.dataset.schLang;
      loadScholLangFields();
    });
  });
  $('sch-img-file').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      $('sch-image').value = await uploadFile(f);
    } catch (err) {
      showToast(err.message, 4000);
    }
    e.target.value = '';
  });
  $('sch-img-lib').addEventListener('click', () => openMediaPicker((p) => ($('sch-image').value = p)));
  $('btn-translate-schol').addEventListener('click', async () => {
    const s = syncScholFromForm();
    const src = state.schLang;
    const fields = {
      title: s.title[src],
      country: s.country[src],
      funding: s.funding[src],
      level: s.level[src],
      window: s.window[src],
      desc: s.desc[src],
    };
    setSyncStatus('Translating...', true);
    try {
      await Promise.all(
        LANGS.filter((l) => l !== src).map(async (target) => {
          const r = await api('/api/translate', { method: 'POST', body: { source: src, target, fields } });
          for (const k of Object.keys(fields)) s[k][target] = r.translated?.[k] ?? fields[k];
        })
      );
      showToast('Scholarship translated into all 4 languages!');
    } catch (err) {
      showToast(err.message, 4000);
    } finally {
      setSyncStatus(state.mode === 'local' ? 'Local Mode' : 'Live Synced');
    }
  });
  $('btn-save-schol').addEventListener('click', async () => {
    const s = syncScholFromForm();
    if (!s.url) return showToast('Please enter the scholarship portal URL.');
    setSyncStatus('Saving scholarship...', true);
    try {
      const ep = s.id ? `/api/scholarships/${encodeURIComponent(s.id)}` : '/api/scholarships';
      await api(ep, { method: s.id ? 'PUT' : 'POST', body: s });
      await refreshState(true);
      $('schol-editor-panel').hidden = true;
      $('schol-list-panel').hidden = false;
      showToast('Scholarship saved!');
    } catch (err) {
      showToast(err.message, 4000);
    } finally {
      setSyncStatus(state.mode === 'local' ? 'Local Mode' : 'Live Synced');
    }
  });
  $('btn-del-schol').addEventListener('click', async () => {
    const id = $('sch-id').value;
    if (!id || !confirm('Delete this scholarship?')) return;
    await api(`/api/scholarships/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await refreshState(true);
    $('schol-editor-panel').hidden = true;
    $('schol-list-panel').hidden = false;
    showToast('Scholarship deleted.');
  });

  // Full Site Control bindings
  $('cfg-color-blue').addEventListener('input', (e) => ($('cfg-color-blue-hex').value = e.target.value));
  $('cfg-color-blue-hex').addEventListener('input', (e) => {
    if (/^#[0-9a-fA-F]{6}$/.test(e.target.value)) $('cfg-color-blue').value = e.target.value;
  });
  $('cfg-color-navy').addEventListener('input', (e) => ($('cfg-color-navy-hex').value = e.target.value));
  $('cfg-color-navy-hex').addEventListener('input', (e) => {
    if (/^#[0-9a-fA-F]{6}$/.test(e.target.value)) $('cfg-color-navy').value = e.target.value;
  });

  document.querySelectorAll('[data-cfg-lang]').forEach((b) => {
    b.addEventListener('click', () => {
      syncSiteConfigFromForm();
      state.cfgLang = b.dataset.cfgLang;
      loadSiteLangFields();
    });
  });

  ['cfg-brand-logo', 'cfg-hero-image', 'cfg-sec-international', 'cfg-sec-public', 'cfg-sec-tech', 'cfg-sec-healthcare'].forEach((id) => {
    $(id).addEventListener('input', refreshSiteMediaPreviews);
  });

  $('cfg-logo-file').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    $('cfg-brand-logo').value = await uploadFile(f);
    refreshSiteMediaPreviews();
    e.target.value = '';
  });
  $('cfg-hero-file').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    $('cfg-hero-image').value = await uploadFile(f);
    refreshSiteMediaPreviews();
    e.target.value = '';
  });
  document.querySelectorAll('[data-sec-up]').forEach((inp) => {
    inp.addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      $(`cfg-sec-${inp.dataset.secUp}`).value = await uploadFile(f);
      refreshSiteMediaPreviews();
      e.target.value = '';
    });
  });
  document.querySelectorAll('[data-pick-input]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openMediaPicker((p) => {
        $(btn.dataset.pickInput).value = p;
        refreshSiteMediaPreviews();
      });
    });
  });

  $('btn-save-site-config').addEventListener('click', async () => {
    const cfg = syncSiteConfigFromForm();
    const btn = $('btn-save-site-config');
    btn.disabled = true;
    btn.textContent = 'Saving...';
    setSyncStatus('Saving site config...', true);
    try {
      await api('/api/site-config', { method: 'PUT', body: cfg });
      await refreshState(true);
      showToast('Full site configuration saved & live!');
    } catch (err) {
      showToast(`Save failed: ${err.message}`, 4500);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Save All Site Changes';
      setSyncStatus(state.mode === 'local' ? 'Local Mode' : 'Live Synced');
    }
  });

  // Media Library
  $('media-upload-input').addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    for (const f of files) {
      try {
        await uploadFile(f);
      } catch (err) {
        showToast(err.message, 4000);
      }
    }
    e.target.value = '';
  });

  const dz = $('media-drop-zone');
  dz.addEventListener('dragover', (e) => {
    e.preventDefault();
    dz.classList.add('is-over');
  });
  dz.addEventListener('dragleave', () => dz.classList.remove('is-over'));
  dz.addEventListener('drop', async (e) => {
    e.preventDefault();
    dz.classList.remove('is-over');
    for (const f of Array.from(e.dataTransfer.files || [])) {
      if (f.type.startsWith('image/')) await uploadFile(f);
    }
  });

  $('media-url-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const u = $('media-url-input').value.trim();
    if (!u) return;
    try {
      await downloadRemoteImg(u, 'media');
      $('media-url-input').value = '';
      showToast('Image downloaded into assets/uploads/!');
    } catch (err) {
      showToast(err.message, 4000);
    }
  });

  $('btn-close-media-modal').addEventListener('click', () => ($('media-modal').hidden = true));
  $('media-modal').addEventListener('click', (e) => {
    if (e.target.id === 'media-modal') $('media-modal').hidden = true;
  });

  // Post Preview Modal bindings
  $('btn-close-preview-modal').addEventListener('click', () => ($('post-preview-modal').hidden = true));
  $('post-preview-modal').addEventListener('click', (e) => {
    if (e.target.id === 'post-preview-modal') $('post-preview-modal').hidden = true;
  });
  document.querySelectorAll('[data-pm-mode]').forEach((b) => {
    b.addEventListener('click', () => {
      state.previewMode = b.dataset.pmMode;
      renderPostPreviewModal();
    });
  });
  document.querySelectorAll('[data-pm-device]').forEach((b) => {
    b.addEventListener('click', () => {
      state.previewDevice = b.dataset.pmDevice;
      renderPostPreviewModal();
    });
  });
  document.querySelectorAll('[data-pm-lang]').forEach((b) => {
    b.addEventListener('click', () => {
      state.previewLang = b.dataset.pmLang;
      renderPostPreviewModal();
    });
  });
  $('pm-edit-btn').addEventListener('click', () => {
    const job = state.previewJob;
    $('post-preview-modal').hidden = true;
    if (job) {
      switchView('posts');
      openPostBuilder(job);
    }
  });

  // Social Share Kit Modal bindings
  $('btn-close-share-modal').addEventListener('click', () => ($('share-modal').hidden = true));
  $('share-modal').addEventListener('click', (e) => {
    if (e.target.id === 'share-modal') $('share-modal').hidden = true;
  });
  document.querySelectorAll('[data-share-lang]').forEach((b) => {
    b.addEventListener('click', () => {
      state.shareLang = b.dataset.shareLang;
      renderShareKitModal();
    });
  });
  document.querySelectorAll('[data-share-platform]').forEach((b) => {
    b.addEventListener('click', () => {
      state.sharePlatform = b.dataset.sharePlatform;
      renderShareKitModal();
    });
  });
  $('btn-copy-share-url').addEventListener('click', async () => {
    const u = $('share-direct-url').value;
    try {
      await navigator.clipboard.writeText(u);
      showToast('Direct post link copied!');
    } catch {
      $('share-direct-url').select();
      showToast('Press Cmd/Ctrl+C to copy link.');
    }
  });
  $('btn-copy-share-caption').addEventListener('click', async () => {
    const txt = $('share-caption-box').value;
    try {
      await navigator.clipboard.writeText(txt);
      showToast('Ready-to-post caption + link copied!');
    } catch {
      $('share-caption-box').select();
      showToast('Press Cmd/Ctrl+C to copy post.');
    }
  });
  $('share-caption-box').addEventListener('input', updateShareLaunchLinks);
  $('btn-share-download-poster').addEventListener('click', () => {
    if (!state.shareJob) return;
    const prevEditing = state.editingJob;
    const prevLang = state.prevLang;
    state.editingJob = normalizeJobForEditor(state.shareJob);
    state.prevLang = state.shareLang;
    exportBrandedPosterPngFromJob(state.editingJob, state.shareLang).finally(() => {
      state.editingJob = prevEditing;
      state.prevLang = prevLang;
    });
  });

  // Analytics & Performance bindings
  $('btn-run-perf-audit').addEventListener('click', runLivePageSpeedAudit);
  $('btn-ping-endpoints').addEventListener('click', runEndpointHealthCheck);

  // Dedicated LinkedIn 6-Field Scraper bindings (uses Universal Bookmarklet for LinkedIn + Indeed!)
  const universalBmHref = buildUniversalJobBookmarkletHref(window.location.href);
  const liBm = $('li-bookmarklet-link');
  if (liBm) {
    liBm.href = universalBmHref;
    liBm.addEventListener('click', (e) => {
      e.preventDefault();
      showToast('Drag this button up to your Chrome Bookmarks Bar! Works on LinkedIn, Indeed & any job site.', 5000);
    });
  }
  const indBm = $('ind-bookmarklet-link');
  if (indBm) {
    indBm.href = universalBmHref;
    indBm.addEventListener('click', (e) => {
      e.preventDefault();
      showToast('Drag this button up to your Chrome Bookmarks Bar! Works on Indeed, LinkedIn & any job site.', 5000);
    });
  }
  document.querySelectorAll('[data-li-mode]').forEach((tab) => {
    tab.addEventListener('click', () => setLinkedInMode(tab.dataset.liMode));
  });
  $('li-single-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const u = $('li-job-url').value.trim();
    if (!u) return;
    if (isLinkedInSearchUrl(u)) {
      setLinkedInMode('search');
      $('li-search-keywords').value = u;
      await runLinkedInBulkSearch();
      return;
    }
    await runLinkedInScrape(u);
  });
  $('li-search-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    await runLinkedInBulkSearch();
  });

  $('li-logo-file').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      state.liLogo = await uploadFile(f);
      renderLinkedInMediaAndPreview();
    } catch (err) {
      showToast(err.message, 4000);
    }
    e.target.value = '';
  });
  $('li-logo-url').addEventListener('input', (e) => {
    state.liLogo = e.target.value.trim();
    renderLinkedInMediaAndPreview();
  });
  $('li-logo-clear').addEventListener('click', () => {
    state.liLogo = '';
    renderLinkedInMediaAndPreview();
  });

  $('li-cover-file').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      state.liCover = await uploadFile(f);
      renderLinkedInMediaAndPreview();
    } catch (err) {
      showToast(err.message, 4000);
    }
    e.target.value = '';
  });
  $('li-cover-lib').addEventListener('click', () =>
    openMediaPicker((p) => {
      state.liCover = p;
      renderLinkedInMediaAndPreview();
    })
  );
  $('li-cover-url').addEventListener('input', (e) => {
    state.liCover = e.target.value.trim();
    renderLinkedInMediaAndPreview();
  });
  $('li-cover-clear').addEventListener('click', () => {
    state.liCover = '';
    renderLinkedInMediaAndPreview();
  });

  $('li-apply-url').addEventListener('input', updateLinkedInApplyBadge);
  [
    'li-org',
    'li-title',
    'li-location',
    'li-category',
    'li-contract',
    'li-diploma',
    'li-compensation',
    'li-deadline',
    'li-positions',
    'li-visa',
    'li-urgent',
    'li-featured',
    'li-description',
    'li-summary',
    'li-missions',
    'li-requirements',
    'li-tpl-preset',
    'li-tpl-grad',
  ].forEach((id) => {
    $(id)?.addEventListener('input', renderLinkedInMediaAndPreview);
    $(id)?.addEventListener('change', renderLinkedInMediaAndPreview);
  });

  document.querySelectorAll('[data-li-prev-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.liPreviewMode = btn.dataset.liPrevMode;
      renderLinkedInLivePreview();
    });
  });

  const openLiFullscreen = () => {
    const draft = buildPreviewSnapshotFromLinkedIn();
    openPostPreviewModal(draft, false);
  };
  $('btn-li-preview').addEventListener('click', openLiFullscreen);
  $('btn-li-fullscreen').addEventListener('click', openLiFullscreen);
  $('btn-li-ai').addEventListener('click', runLinkedInAiPolish);
  $('btn-li-to-builder').addEventListener('click', async () => {
    const btn = $('btn-li-to-builder');
    btn.disabled = true;
    btn.textContent = 'Preparing...';
    try {
      const job = await buildJobFromLinkedIn();
      switchView('posts');
      openPostBuilder(job);
    } catch (err) {
      showToast(err.message, 4500);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Full Builder';
    }
  });
  $('btn-li-publish').addEventListener('click', async () => {
    const btn = $('btn-li-publish');
    btn.disabled = true;
    btn.textContent = 'Publishing...';
    setSyncStatus('Publishing LinkedIn offer live...', true);
    try {
      const job = await buildJobFromLinkedIn();
      const res = await api('/api/jobs', { method: 'POST', body: job });
      const savedJob = res.job || job;
      await refreshState(true);
      showToast('💼 LinkedIn job published live to Visago!');
      $('li-result-panel').hidden = true;
      $('li-job-url').value = '';
      switchView('posts');
      openShareKitModal(savedJob, true);
    } catch (err) {
      showToast(`Publish failed: ${err.message}`, 4500);
    } finally {
      btn.disabled = false;
      btn.textContent = '🚀 Publish Live';
      setSyncStatus(state.mode === 'local' ? 'Local Mode' : 'Live Synced');
    }
  });

  if (localStorage.getItem(STORAGE.geminiKey) && $('li-opt-ai')) {
    $('li-opt-ai').checked = true;
  }
  if (localStorage.getItem(STORAGE.geminiKey) && $('ind-opt-ai')) {
    $('ind-opt-ai').checked = true;
  }

  // Dedicated Indeed.com 6-Field Scraper bindings
  document.querySelectorAll('[data-ind-mode]').forEach((tab) => {
    tab.addEventListener('click', () => setIndeedMode(tab.dataset.indMode));
  });
  $('ind-link-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const u = $('ind-job-url').value.trim();
    if (u) await runIndeedLinkScrape(u);
  });
  $('ind-text-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const rawText = $('ind-paste-text').value.trim();
    const rawUrl = $('ind-paste-url').value.trim();
    const compHint = $('ind-paste-company').value.trim();
    if (!rawText) return;
    try {
      const ex = extractIndeedFromPastedText(rawText, rawUrl, compHint);
      populateIndeedForm(ex);
      const geminiKey = localStorage.getItem(STORAGE.geminiKey) || '';
      if ($('ind-opt-ai')?.checked && geminiKey) {
        await runIndeedAiPolish();
      } else {
        showToast('🟦 Indeed job extracted cleanly (all 6 fields ready)!');
      }
    } catch (err) {
      showToast(err.message, 4500);
    }
  });

  $('ind-logo-file').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      state.indLogo = await uploadFile(f);
      renderIndeedMediaAndPreview();
    } catch (err) {
      showToast(err.message, 4000);
    }
    e.target.value = '';
  });
  $('ind-logo-url').addEventListener('input', (e) => {
    state.indLogo = e.target.value.trim();
    renderIndeedMediaAndPreview();
  });
  $('ind-logo-clear').addEventListener('click', () => {
    state.indLogo = '';
    renderIndeedMediaAndPreview();
  });

  $('ind-cover-file').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      state.indCover = await uploadFile(f);
      renderIndeedMediaAndPreview();
    } catch (err) {
      showToast(err.message, 4000);
    }
    e.target.value = '';
  });
  $('ind-cover-lib').addEventListener('click', () =>
    openMediaPicker((p) => {
      state.indCover = p;
      renderIndeedMediaAndPreview();
    })
  );
  $('ind-cover-url').addEventListener('input', (e) => {
    state.indCover = e.target.value.trim();
    renderIndeedMediaAndPreview();
  });
  $('ind-cover-clear').addEventListener('click', () => {
    state.indCover = '';
    renderIndeedMediaAndPreview();
  });

  $('ind-apply-url').addEventListener('input', updateIndeedApplyBadge);
  [
    'ind-org',
    'ind-title',
    'ind-location',
    'ind-category',
    'ind-contract',
    'ind-diploma',
    'ind-compensation',
    'ind-deadline',
    'ind-positions',
    'ind-visa',
    'ind-urgent',
    'ind-featured',
    'ind-description',
    'ind-summary',
    'ind-missions',
    'ind-requirements',
    'ind-tpl-preset',
    'ind-tpl-grad',
  ].forEach((id) => {
    $(id)?.addEventListener('input', renderIndeedMediaAndPreview);
    $(id)?.addEventListener('change', renderIndeedMediaAndPreview);
  });

  document.querySelectorAll('[data-ind-prev-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.indPreviewMode = btn.dataset.indPrevMode;
      renderIndeedLivePreview();
    });
  });

  const openIndFullscreen = () => {
    const draft = buildPreviewSnapshotFromIndeed();
    openPostPreviewModal(draft, false);
  };
  $('btn-ind-preview').addEventListener('click', openIndFullscreen);
  $('btn-ind-fullscreen').addEventListener('click', openIndFullscreen);
  $('btn-ind-ai').addEventListener('click', runIndeedAiPolish);
  $('btn-ind-to-builder').addEventListener('click', async () => {
    const btn = $('btn-ind-to-builder');
    btn.disabled = true;
    btn.textContent = 'Preparing...';
    try {
      const job = await buildJobFromIndeed();
      switchView('posts');
      openPostBuilder(job);
    } catch (err) {
      showToast(err.message, 4500);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Full Builder';
    }
  });
  $('btn-ind-publish').addEventListener('click', async () => {
    const btn = $('btn-ind-publish');
    btn.disabled = true;
    btn.textContent = 'Publishing...';
    setSyncStatus('Publishing Indeed offer live...', true);
    try {
      const job = await buildJobFromIndeed();
      const res = await api('/api/jobs', { method: 'POST', body: job });
      const savedJob = res.job || job;
      await refreshState(true);
      showToast('🟦 Indeed job published live to Visago!');
      $('ind-result-panel').hidden = true;
      $('ind-job-url').value = '';
      $('ind-paste-text').value = '';
      switchView('posts');
      openShareKitModal(savedJob, true);
    } catch (err) {
      showToast(`Publish failed: ${err.message}`, 4500);
    } finally {
      btn.disabled = false;
      btn.textContent = '🚀 Publish Live';
      setSyncStatus(state.mode === 'local' ? 'Local Mode' : 'Live Synced');
    }
  });

  // Whole-Site Bulk Scraper & Google Sheet / Excel Importer bindings
  document.querySelectorAll('[data-crawl-mode]').forEach((btn) => {
    btn.addEventListener('click', () => setCrawlMode(btn.dataset.crawlMode));
  });

  $('crawl-gsheet-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const u = $('crawl-gsheet-url').value.trim();
    if (!u) return;
    const btn = $('btn-crawl-gsheet');
    btn.disabled = true;
    btn.textContent = 'Loading Sheet...';
    setSyncStatus('Reading Google Sheet...', true);
    try {
      const { sourceLabel, rows } = await fetchGoogleSheetRows(u);
      loadSpreadsheetRowsIntoQueue(rows, sourceLabel);
    } catch (err) {
      showToast(err.message, 5500);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Load Sheet';
      setSyncStatus(state.mode === 'local' ? 'Local Mode' : 'Live Synced');
    }
  });

  const handleSpreadsheetFile = async (file) => {
    if (!file) return;
    setSyncStatus(`Reading ${file.name}...`, true);
    try {
      const { sourceLabel, rows } = await parseExcelOrCsvFile(file);
      loadSpreadsheetRowsIntoQueue(rows, sourceLabel);
    } catch (err) {
      showToast(`Spreadsheet error: ${err.message}`, 5500);
    } finally {
      setSyncStatus(state.mode === 'local' ? 'Local Mode' : 'Live Synced');
    }
  };

  $('crawl-excel-file').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (f) await handleSpreadsheetFile(f);
    e.target.value = '';
  });

  const excelDrop = $('crawl-excel-drop');
  excelDrop.addEventListener('dragover', (e) => {
    e.preventDefault();
    excelDrop.classList.add('is-dragover');
  });
  excelDrop.addEventListener('dragleave', () => excelDrop.classList.remove('is-dragover'));
  excelDrop.addEventListener('drop', async (e) => {
    e.preventDefault();
    excelDrop.classList.remove('is-dragover');
    const f = e.dataTransfer?.files?.[0];
    if (f) await handleSpreadsheetFile(f);
  });

  $('btn-download-sheet-sample').addEventListener('click', () => {
    downloadSampleCsvTemplate();
    showToast('Sample CSV template downloaded! Open it in Excel or Google Sheets.');
  });

  $('crawl-site-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const u = $('crawl-site-url').value.trim();
    if (u) await scanWholeSite(u);
  });

  $('crawl-list-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const lines = $('crawl-urls-textarea')
      .value.split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => /^https?:\/\//i.test(l));
    if (!lines.length) {
      showToast('Paste at least one valid http:// or https:// URL.');
      return;
    }
    const existingUrls = buildExistingUrlSet();
    const seen = new Set();
    state.crawlHost = 'manual-batch';
    state.crawlLinks = [];
    for (const url of lines) {
      const key = normLink(url);
      if (seen.has(key)) continue;
      seen.add(key);
      const already = existingUrls.has(key);
      state.crawlLinks.push({
        url,
        title: url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 90),
        source: 'manual',
        alreadyImported: already,
        selected: !already,
        status: 'idle',
        statusNote: '',
      });
    }
    $('crawl-results-card').hidden = false;
    $('crawl-created-card').hidden = true;
    renderCrawlLinks();
    showToast(`Loaded ${state.crawlLinks.length} links into import queue.`);
  });

  $('crawl-filter-input').addEventListener('input', renderCrawlLinks);
  $('btn-crawl-select-top10').addEventListener('click', () => {
    let picked = 0;
    state.crawlLinks.forEach((item) => {
      if (!item.alreadyImported && picked < 10) {
        item.selected = true;
        picked++;
      } else {
        item.selected = false;
      }
    });
    renderCrawlLinks();
  });
  $('btn-crawl-select-all').addEventListener('click', () => {
    const skipDups = $('crawl-opt-skip-dups').checked;
    state.crawlLinks.forEach((item) => {
      item.selected = skipDups ? !item.alreadyImported : true;
    });
    renderCrawlLinks();
  });
  $('btn-crawl-select-none').addEventListener('click', () => {
    state.crawlLinks.forEach((item) => (item.selected = false));
    renderCrawlLinks();
  });

  $('crawl-fallback-file').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      $('crawl-fallback-cover').value = await uploadFile(f);
    } catch (err) {
      showToast(err.message, 4000);
    }
    e.target.value = '';
  });
  $('crawl-fallback-lib').addEventListener('click', () => openMediaPicker((p) => ($('crawl-fallback-cover').value = p)));
  $('crawl-fallback-clear').addEventListener('click', () => ($('crawl-fallback-cover').value = ''));

  $('btn-crawl-run').addEventListener('click', runBulkCrawlImport);
  $('btn-crawl-approve-all').addEventListener('click', approveAllReadyCrawlCards);
  $('btn-crawl-clear-cards').addEventListener('click', () => {
    state.crawlReviewCards = [];
    renderCrawlReviewCards();
  });
  $('btn-crawl-stop').addEventListener('click', () => {
    state.crawlAbort = true;
    showToast('Stopping after current link...');
  });
  $('btn-refresh-analytics').addEventListener('click', () => {
    renderAnalyticsView();
    loadRemoteAnalytics();
    runEndpointHealthCheck();
  });
  $('btn-save-analytics').addEventListener('click', async () => {
    const cfg = syncSiteConfigFromForm();
    cfg.analytics = {
      ga4Id: $('an-ga4-id').value.trim(),
      goatCounterCode: $('an-gc-code').value.trim().replace(/[^a-zA-Z0-9-]/g, ''),
    };
    const btn = $('btn-save-analytics');
    btn.disabled = true;
    btn.textContent = 'Saving...';
    setSyncStatus('Saving analytics IDs...', true);
    try {
      await api('/api/site-config', { method: 'PUT', body: cfg });
      await refreshState(true);
      showToast('Live visitor tracking saved across all 10 pages!');
    } catch (err) {
      showToast(err.message, 4000);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Save Tracking IDs to Site';
      setSyncStatus(state.mode === 'local' ? 'Local Mode' : 'Live Synced');
    }
  });
}

// ============================================================================
// READY-TO-POST SOCIAL SHARE KIT (Auto-opened after Publishing)
// ============================================================================

function getLiveSiteBaseUrl() {
  if (state.repo?.liveUrl) return state.repo.liveUrl.replace(/\/+$/, '') + '/';
  if (typeof window !== 'undefined' && window.location?.hostname && !/github\.io|localhost|127\.0\.0\.1/i.test(window.location.hostname)) {
    return `${window.location.origin}/`;
  }
  if (state.directCfg?.owner && state.directCfg?.repo) {
    return `https://${state.directCfg.owner}.github.io/${state.directCfg.repo}/`;
  }
  return 'https://visago.ma/';
}

function getPostShareUrl(job, lang = 'ar') {
  const base = getLiveSiteBaseUrl();
  return `${base}job.html?id=${encodeURIComponent(job.id)}&lang=${encodeURIComponent(lang)}`;
}

// ============================================================================
// FULL WEBSITE POST PREVIEW MODAL (Full Job Page + Board Card + Desktop/Mobile)
// ============================================================================

function buildPreviewSnapshotFromScraper(ex) {
  const lang = ex.detectedLang || 'fr';
  const ai = state.scrapedAi4Lang;
  const wrap = (val, aiField) => {
    if (ai && ai[aiField]) {
      const locObj = ensureLocalized(ai[aiField]);
      if (val) locObj[lang] = val;
      return locObj;
    }
    return { ar: val, fr: val, en: val, es: val };
  };
  const wrapArr = (arr, aiField) => {
    if (ai && ai[aiField]) {
      const locObj = ensureLocalizedList(ai[aiField]);
      if (arr.length) locObj[lang] = arr;
      return locObj;
    }
    return { ar: arr, fr: arr, en: arr, es: arr };
  };
  return {
    id: '',
    status: 'published',
    organization: $('sc-org').value.trim() || ex.organization || 'Employer',
    organizationShort: (ex.organizationShort || ($('sc-org').value.trim() || 'VG').replace(/[^A-Za-z0-9]/g, '').slice(0, 2) || 'VG').slice(0, 4).toUpperCase(),
    brandHue: '#005CE6',
    sourceTag: ex.sourceTag || 'Visago',
    sourceUrl: ex.sourceUrl || '#',
    image: state.scrapedCover || '',
    logo: state.scrapedLogo || '',
    category: $('sc-category').value || 'private',
    positions: Number($('sc-positions').value) || 1,
    visaSponsored: $('sc-visa').checked,
    urgent: $('sc-urgent').checked,
    featured: $('sc-featured').checked,
    publishedAt: todayIso(),
    deadline: $('sc-deadline').value.trim(),
    title: wrap($('sc-title').value.trim() || 'Post Title', 'title'),
    location: wrap($('sc-location').value.trim() || 'Morocco', 'location'),
    compensation: wrap($('sc-compensation').value.trim() || 'Competitive', 'compensation'),
    contract: wrap($('sc-contract').value.trim() || 'CDI', 'contract'),
    diploma: wrap($('sc-diploma').value.trim() || 'Bac+3', 'diploma'),
    summary: wrap($('sc-summary').value.trim(), 'summary'),
    body: wrap($('sc-body').value.trim(), 'body'),
    missions: wrapArr($('sc-missions').value.split('\n').map((s) => s.trim()).filter(Boolean), 'missions'),
    requirements: wrapArr($('sc-requirements').value.split('\n').map((s) => s.trim()).filter(Boolean), 'requirements'),
    benefits: wrapArr(($('sc-benefits')?.value || '').split('\n').map((s) => s.trim()).filter(Boolean), 'benefits'),
    customSections: [],
    gallery: [],
    coverTemplate: {
      preset: $('sc-tpl-preset')?.value || 'inherit',
      gradient: $('sc-tpl-grad')?.value || 'navy',
      titleOverride: emptyLocalized(),
      kicker: emptyLocalized(),
      showOrg: true,
      showBrandMark: true,
      align: 'start',
    },
    _defaultLang: lang,
  };
}

function renderScraperLivePreview() {
  const host = $('sc-live-preview-body');
  if (!host) return;
  const mode = state.scrapePreviewMode || 'card';
  document.querySelectorAll('[data-sc-prev-mode]').forEach((b) => b.classList.toggle('is-active', b.dataset.scPrevMode === mode));

  const j = buildPreviewSnapshotFromScraper(state.scraped || {});
  const l = j._defaultLang || 'fr';
  const dir = l === 'ar' ? 'rtl' : 'ltr';
  host.setAttribute('dir', dir);

  const buildCover = (wrapClass) => {
    if (!j.image) return '';
    const tpl = resolveEffectiveCoverTemplate(j);
    const imgTag = `<img src="${esc(resolveImgSrc(j.image))}" alt="" />`;
    if (!tpl.preset || tpl.preset === 'none') return `<div class="${wrapClass}">${imgTag}</div>`;
    const overlayTitle = loc(tpl.titleOverride, l) || loc(j.title, l) || 'Post Title';
    const kickerText = loc(tpl.kicker, l) || loc(j.contract, l) || 'Visago';
    const brandName = state.siteConfig?.brandName || 'Visago';
    const alignCls = tpl.align === 'center' ? ' cover-tpl--align-center' : '';
    return `
      <div class="${wrapClass}">
        ${imgTag}
        <div class="cover-tpl-overlay cover-tpl--${esc(tpl.preset)} cover-tpl--grad-${esc(tpl.gradient)}${alignCls}">
          <div class="cover-tpl-top">
            ${kickerText ? `<span class="cover-tpl-kicker">${esc(kickerText)}</span>` : '<span></span>'}
            ${tpl.showBrandMark ? `<span class="cover-tpl-brand">${esc(brandName)}</span>` : ''}
          </div>
          <div class="cover-tpl-bottom">
            <div class="cover-tpl-title">${esc(overlayTitle)}</div>
            ${tpl.showOrg && j.organization ? `<div class="cover-tpl-org">${esc(j.organization)}</div>` : ''}
          </div>
        </div>
      </div>
    `;
  };

  const avatarHtml = j.logo
    ? `<div class="prev-avatar"><img src="${esc(resolveImgSrc(j.logo))}" alt="" /></div>`
    : `<div class="prev-avatar" style="background:${esc(j.brandHue || '#082454')}">${esc(j.organizationShort || 'VG')}</div>`;

  if (mode === 'card') {
    host.innerHTML = `
      <div class="prev-card">
        ${buildCover('prev-cover-wrap')}
        <div class="prev-body">
          <div class="prev-org-row">
            ${avatarHtml}
            <div>
              <div style="font-weight:700;font-size:13.5px;">${esc(j.organization || 'Organization')}</div>
              <div class="muted" style="font-size:11.5px;">${esc(j.sourceTag || 'Visago')} · ${esc(j.publishedAt || todayIso())}</div>
            </div>
          </div>
          <div class="prev-title">${esc(loc(j.title, l) || 'Post Headline')}</div>
          <p class="prev-summary">${esc(loc(j.summary, l) || 'Scraped summary will appear here...')}</p>
          <div class="btn-row-wrap">
            ${j.featured ? `<span class="badge badge-blue">★ Featured</span>` : ''}
            <span class="badge badge-blue">${esc(loc(j.contract, l) || 'CDI')}</span>
            ${j.visaSponsored ? `<span class="badge badge-live">Visa Sponsored</span>` : ''}
            ${j.urgent ? `<span class="badge badge-rose">Urgent</span>` : ''}
          </div>
          <div class="muted" style="font-size:12px;">📍 ${esc(loc(j.location, l))} · 🎓 ${esc(loc(j.diploma, l))} · 💼 ${esc(loc(j.compensation, l))}</div>
          <div style="display:flex;justify-content:space-between;align-items:center;padding-top:8px;border-top:1px solid var(--border);margin-top:4px;">
            <span class="muted" style="font-size:12px;">Deadline: <strong>${esc(j.deadline || 'Rolling')}</strong></span>
            <span class="btn btn-primary btn-xs">View Full Page →</span>
          </div>
        </div>
      </div>
    `;
    return;
  }

  const missions = (j.missions && j.missions[l]) || [];
  const reqs = (j.requirements && j.requirements[l]) || [];
  const bens = (j.benefits && j.benefits[l]) || [];
  const bodyHtml = renderSafeRichPreview(loc(j.body, l));

  host.innerHTML = `
    <div class="prev-card" style="max-height:540px;overflow-y:auto;">
      ${buildCover('prev-cover-wrap')}
      <div class="prev-body" style="gap:10px;">
        <div class="prev-org-row">
          ${avatarHtml}
          <div>
            <div style="font-weight:700;font-size:13.5px;">${esc(j.organization || 'Organization')}</div>
            <div class="muted" style="font-size:11.5px;">${esc(j.sourceTag || 'Visago')} · ${esc(j.publishedAt || todayIso())}</div>
          </div>
        </div>
        <div class="prev-title" style="font-size:1.1rem;">${esc(loc(j.title, l) || 'Post Headline')}</div>
        <div class="pm-facts" style="margin-bottom:4px;">
          <div class="pm-fact"><span>Location</span><strong>${esc(loc(j.location, l) || '—')}</strong></div>
          <div class="pm-fact"><span>Salary</span><strong>${esc(loc(j.compensation, l) || '—')}</strong></div>
          <div class="pm-fact"><span>Diploma</span><strong>${esc(loc(j.diploma, l) || '—')}</strong></div>
          <div class="pm-fact"><span>Deadline</span><strong>${esc(j.deadline || 'Rolling')}</strong></div>
        </div>
        ${loc(j.summary, l) ? `<p class="prev-summary" style="-webkit-line-clamp:unset;">${esc(loc(j.summary, l))}</p>` : ''}
        ${bodyHtml ? `<div class="drawer-preview-box" style="max-height:160px;overflow-y:auto;">${bodyHtml}</div>` : ''}
        ${missions.length ? `<div class="pm-sec-h" style="margin:6px 0 2px;">Key Missions</div><ul class="pm-list">${missions.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>` : ''}
        ${reqs.length ? `<div class="pm-sec-h" style="margin:6px 0 2px;">Requirements</div><ul class="pm-list">${reqs.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}
        ${bens.length ? `<div class="pm-sec-h" style="margin:6px 0 2px;">Benefits</div><div class="btn-row-wrap">${bens.map((b) => `<span class="badge badge-live">${esc(b)}</span>`).join('')}</div>` : ''}
        <div class="btn btn-primary btn-full btn-sm" style="margin-top:4px;">Apply on Official Portal ↗</div>
      </div>
    </div>
  `;
}

function openPostPreviewModal(job, canEdit = true) {
  state.previewJob = job;
  state.previewLang = job._defaultLang || state.prevLang || 'ar';
  state.previewMode = 'page';
  state.previewDevice = 'desktop';
  state.previewCanEdit = canEdit && Boolean(job.id);
  renderPostPreviewModal();
  $('post-preview-modal').hidden = false;
}

function renderPostPreviewModal() {
  const j = state.previewJob;
  if (!j) return;
  const l = state.previewLang;
  const dir = l === 'ar' ? 'rtl' : 'ltr';
  const mode = state.previewMode;
  const device = state.previewDevice;

  document.querySelectorAll('[data-pm-mode]').forEach((b) => b.classList.toggle('is-active', b.dataset.pmMode === mode));
  document.querySelectorAll('[data-pm-device]').forEach((b) => b.classList.toggle('is-active', b.dataset.pmDevice === device));
  document.querySelectorAll('[data-pm-lang]').forEach((b) => b.classList.toggle('is-active', b.dataset.pmLang === l));

  $('pm-heading').textContent = loc(j.title, l) || 'Post Preview';
  const liveBtn = $('pm-open-live');
  if (j.id) {
    liveBtn.hidden = false;
    liveBtn.href = state.mode === 'local' ? `/site/job.html?id=${encodeURIComponent(j.id)}&lang=${l}` : getPostShareUrl(j, l);
  } else {
    liveBtn.hidden = true;
  }
  $('pm-edit-btn').hidden = !state.previewCanEdit;

  const canvas = $('pm-canvas');
  canvas.classList.toggle('is-mobile', device === 'mobile');
  canvas.setAttribute('dir', dir);

  // Build cover hero HTML using exact template rules
  const buildCover = (wrapClass) => {
    if (!j.image) return '';
    const tpl = resolveEffectiveCoverTemplate(j);
    const imgTag = `<img src="${esc(resolveImgSrc(j.image))}" alt="" />`;
    if (!tpl.preset || tpl.preset === 'none') return `<div class="${wrapClass}">${imgTag}</div>`;
    const overlayTitle = loc(tpl.titleOverride, l) || loc(j.title, l) || 'Post Title';
    const kickerText = loc(tpl.kicker, l) || loc(j.customBadge, l) || loc(j.contract, l) || 'Visago';
    const brandName = state.siteConfig?.brandName || 'Visago';
    const alignCls = tpl.align === 'center' ? ' cover-tpl--align-center' : '';
    return `
      <div class="${wrapClass}">
        ${imgTag}
        <div class="cover-tpl-overlay cover-tpl--${esc(tpl.preset)} cover-tpl--grad-${esc(tpl.gradient)}${alignCls}">
          <div class="cover-tpl-top">
            ${kickerText ? `<span class="cover-tpl-kicker">${esc(kickerText)}</span>` : '<span></span>'}
            ${tpl.showBrandMark ? `<span class="cover-tpl-brand">${esc(brandName)}</span>` : ''}
          </div>
          <div class="cover-tpl-bottom">
            <div class="cover-tpl-title">${esc(overlayTitle)}</div>
            ${tpl.showOrg && j.organization ? `<div class="cover-tpl-org">${esc(j.organization)}</div>` : ''}
          </div>
        </div>
      </div>
    `;
  };

  const avatarHtml = j.logo
    ? `<div class="prev-avatar"><img src="${esc(resolveImgSrc(j.logo))}" alt="" /></div>`
    : `<div class="prev-avatar" style="background:${esc(j.brandHue || '#082454')}">${esc(j.organizationShort || 'VG')}</div>`;

  if (mode === 'card') {
    canvas.innerHTML = `
      <div style="max-width:420px; margin:0 auto;">
        <div class="prev-card">
          ${buildCover('prev-cover-wrap')}
          <div class="prev-body">
            <div class="prev-org-row">
              ${avatarHtml}
              <div>
                <div style="font-weight:700;font-size:13.5px;">${esc(j.organization || 'Organization')}</div>
                <div class="muted" style="font-size:11.5px;">${esc(j.sourceTag || 'Visago')} · ${esc(j.publishedAt || todayIso())}</div>
              </div>
            </div>
            <div class="prev-title">${esc(loc(j.title, l) || 'Post Headline')}</div>
            <p class="prev-summary">${esc(loc(j.summary, l) || 'No summary yet')}</p>
            <div class="btn-row-wrap">
              ${j.featured ? `<span class="badge badge-blue">★ Featured</span>` : ''}
              ${loc(j.customBadge, l) ? `<span class="badge" style="background:#082454;color:#FFF;">${esc(loc(j.customBadge, l))}</span>` : ''}
              <span class="badge badge-blue">${esc(loc(j.contract, l) || 'CDI')}</span>
              ${j.visaSponsored ? `<span class="badge badge-live">Visa Sponsored</span>` : ''}
              ${j.urgent ? `<span class="badge badge-rose">Urgent</span>` : ''}
            </div>
            <div class="muted" style="font-size:12px;">📍 ${esc(loc(j.location, l))} · 🎓 ${esc(loc(j.diploma, l))} · 💼 ${esc(loc(j.compensation, l))}</div>
            <div style="display:flex;justify-content:space-between;align-items:center;padding-top:8px;border-top:1px solid var(--border);margin-top:4px;">
              <span class="muted" style="font-size:12px;">Deadline: <strong>${esc(j.deadline || 'Rolling')}</strong></span>
              <span class="btn btn-primary btn-xs">View Full Page →</span>
            </div>
          </div>
        </div>
      </div>
    `;
    return;
  }

  const missions = (j.missions && j.missions[l]) || [];
  const reqs = (j.requirements && j.requirements[l]) || [];
  const bens = (j.benefits && j.benefits[l]) || [];
  const bodyHtml = renderSafeRichPreview(loc(j.body, l));
  const customHtml = (j.customSections || [])
    .map((sec) => {
      const h = loc(sec.title, l);
      const c = loc(sec.content, l);
      if (!h && !c) return '';
      return `<div class="pm-sec-h">${esc(h)}</div><div class="muted">${renderSafeRichPreview(c)}</div>`;
    })
    .join('');

  canvas.innerHTML = `
    ${buildCover('pm-page-cover')}
    <div class="pm-page-grid">
      <div class="pm-box">
        <div class="prev-org-row" style="margin-bottom:12px;">
          ${avatarHtml}
          <div>
            <div style="font-weight:700;font-size:14px;">${esc(j.organization || 'Organization')}</div>
            <div class="muted" style="font-size:12px;">${esc(j.sourceTag || 'Visago')} · ${esc(j.publishedAt || todayIso())}</div>
          </div>
        </div>
        <h2 class="pm-title">${esc(loc(j.title, l) || 'Post Headline')}</h2>
        <div class="btn-row-wrap" style="margin-bottom:14px;">
          ${j.featured ? `<span class="badge badge-blue">★ Featured</span>` : ''}
          ${loc(j.customBadge, l) ? `<span class="badge" style="background:#082454;color:#FFF;">${esc(loc(j.customBadge, l))}</span>` : ''}
          <span class="badge badge-blue">${esc(loc(j.contract, l) || 'CDI')}</span>
          ${j.visaSponsored ? `<span class="badge badge-live">Visa Sponsored</span>` : ''}
          ${j.urgent ? `<span class="badge badge-rose">Urgent</span>` : ''}
        </div>
        <div class="pm-sec-h" style="margin-top:0;">Overview</div>
        <p style="margin:0 0 10px; font-size:13.5px; line-height:1.65; color:var(--ink-muted);">${esc(loc(j.summary, l))}</p>
        ${bodyHtml ? `<div class="drawer-preview-box" style="max-height:none;background:transparent;padding:0;margin-top:6px;">${bodyHtml}</div>` : ''}
        ${missions.length ? `<div class="pm-sec-h">Key Missions</div><ul class="pm-list">${missions.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>` : ''}
        ${reqs.length ? `<div class="pm-sec-h">Requirements</div><ul class="pm-list">${reqs.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}
        ${bens.length ? `<div class="pm-sec-h">Benefits</div><div class="btn-row-wrap">${bens.map((b) => `<span class="badge badge-live">${esc(b)}</span>`).join('')}</div>` : ''}
        ${customHtml}
      </div>

      <div class="pm-box">
        <div class="pm-sec-h" style="margin-top:0;">Key Offer Details</div>
        <div class="pm-facts">
          <div class="pm-fact"><span>Location</span><strong>${esc(loc(j.location, l) || '—')}</strong></div>
          <div class="pm-fact"><span>Positions</span><strong>${esc(j.positions || 1)}</strong></div>
          <div class="pm-fact"><span>Diploma</span><strong>${esc(loc(j.diploma, l) || '—')}</strong></div>
          <div class="pm-fact"><span>Compensation</span><strong>${esc(loc(j.compensation, l) || '—')}</strong></div>
          <div class="pm-fact"><span>Published</span><strong>${esc(j.publishedAt || todayIso())}</strong></div>
          <div class="pm-fact"><span>Deadline</span><strong>${esc(j.deadline || 'Rolling')}</strong></div>
        </div>
        <div class="btn btn-primary btn-full">${esc(loc(j.ctaLabel, l) || 'Apply on Official Portal')} ↗</div>
      </div>
    </div>
  `;
}

function buildSocialPostText(job, platform, lang) {
  const url = getPostShareUrl(job, lang);
  const title = loc(job.title, lang) || job.organization || 'New Opportunity';
  const org = job.organization || '';
  const location = loc(job.location, lang) || '';
  const comp = loc(job.compensation, lang) || '';
  const contract = loc(job.contract, lang) || '';
  const summary = loc(job.summary, lang) || '';
  const deadline = job.deadline || '';
  const brand = state.siteConfig?.brandName || 'Visago';

  const copy = {
    ar: {
      badge: job.visaSponsored ? '✈️ فرصة عمل بالخارج (فيزا)' : job.category === 'public' ? '🏛️ مباراة الوظيفة العمومية' : '💼 عرض عمل جديد',
      org: 'المؤسسة',
      loc: 'المكان',
      sal: 'الراتب/التعويض',
      dl: 'آخر أجل',
      cta: '👇 التفاصيل الكاملة وطريقة التقديم عبر الرابط:',
      tags: job.visaSponsored ? '#وظائف #عمل_بالخارج #فيزا #فرص_عمل #المغرب #Visago' : '#وظائف #المغرب #مباريات #الوظيفة_العمومية #توظيف #Visago',
    },
    fr: {
      badge: job.visaSponsored ? '✈️ Offre Internationale (Visa)' : job.category === 'public' ? '🏛️ Concours Public (Wadifa)' : '💼 Nouvelle Offre d’Emploi',
      org: 'Employeur',
      loc: 'Lieu',
      sal: 'Rémunération',
      dl: 'Date limite',
      cta: '👇 Tous les détails et lien officiel pour postuler :',
      tags: job.visaSponsored ? '#Emploi #Visa #Recrutement #Canada #Europe #Maroc #Visago' : '#EmploiMaroc #Recrutement #Wadifa #Concours #Carrière #Visago',
    },
    en: {
      badge: job.visaSponsored ? '✈️ Visa-Sponsored Opportunity' : '💼 New Career Opportunity',
      org: 'Employer',
      loc: 'Location',
      sal: 'Compensation',
      dl: 'Deadline',
      cta: '👇 Full details & official application link:',
      tags: job.visaSponsored ? '#Hiring #VisaSponsorship #Relocation #JobsAbroad #Careers #Visago' : '#Hiring #Jobs #MoroccoJobs #Careers #Opportunities #Visago',
    },
    es: {
      badge: job.visaSponsored ? '✈️ Oferta Internacional (Visa)' : '💼 Nueva Oferta de Empleo',
      org: 'Empresa',
      loc: 'Ubicación',
      sal: 'Salario',
      dl: 'Fecha límite',
      cta: '👇 Todos los detalles y enlace oficial para postular:',
      tags: '#Empleo #Trabajo #Oportunidades #Carreras #Visago',
    },
  }[lang] || {};

  if (platform === 'whatsapp') {
    const lines = [
      `${copy.badge}`,
      `*${title}*`,
      org ? `🏢 ${copy.org}: ${org}` : '',
      location ? `📍 ${copy.loc}: ${location}` : '',
      comp ? `💰 ${copy.sal}: ${comp}` : '',
      deadline ? `📅 ${copy.dl}: ${deadline}` : '',
      '',
      copy.cta,
      url,
    ].filter((x) => x !== '');
    return lines.join('\n');
  }

  if (platform === 'twitter') {
    const shortTitle = title.length > 95 ? title.slice(0, 92) + '...' : title;
    const meta = [org, location].filter(Boolean).join(' · ');
    return `${copy.badge}\n${shortTitle}${meta ? `\n${meta}` : ''}\n\n🔗 ${url}\n\n${copy.tags.split(' ').slice(0, 4).join(' ')}`;
  }

  if (platform === 'instagram') {
    const lines = [
      `${copy.badge} 🔥`,
      `${title}`,
      '',
      org ? `🏢 ${copy.org}: ${org}` : '',
      location ? `📍 ${copy.loc}: ${location}` : '',
      contract ? `📄 ${contract}` : '',
      comp ? `💰 ${copy.sal}: ${comp}` : '',
      deadline ? `⏰ ${copy.dl}: ${deadline}` : '',
      '',
      summary ? `${summary.slice(0, 220)}` : '',
      '',
      `${copy.cta}`,
      `🔗 ${url}`,
      `(${brand})`,
      '',
      copy.tags,
    ].filter((x) => x !== '');
    return lines.join('\n');
  }

  // Default: Facebook / LinkedIn
  const lines = [
    `${copy.badge}`,
    `${title}`,
    '',
    summary ? summary : '',
    '',
    org ? `🏢 ${copy.org}: ${org}` : '',
    location ? `📍 ${copy.loc}: ${location}` : '',
    contract ? `📄 ${contract}` : '',
    comp ? `💰 ${copy.sal}: ${comp}` : '',
    deadline ? `📅 ${copy.dl}: ${deadline}` : '',
    '',
    copy.cta,
    url,
    '',
    copy.tags,
  ].filter((x) => x !== '');
  return lines.join('\n');
}

function updateShareLaunchLinks() {
  const url = $('share-direct-url').value;
  const text = $('share-caption-box').value;
  $('launch-whatsapp').href = `https://wa.me/?text=${encodeURIComponent(text)}`;
  $('launch-telegram').href = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
  $('launch-facebook').href = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}&quote=${encodeURIComponent(text)}`;
  $('launch-linkedin').href = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`;
  $('launch-twitter').href = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`;
}

function renderShareKitModal() {
  const j = state.shareJob;
  if (!j) return;
  const l = state.shareLang;
  const p = state.sharePlatform;

  document.querySelectorAll('[data-share-lang]').forEach((b) => b.classList.toggle('is-active', b.dataset.shareLang === l));
  document.querySelectorAll('[data-share-platform]').forEach((b) => b.classList.toggle('is-active', b.dataset.sharePlatform === p));

  const url = getPostShareUrl(j, l);
  $('share-direct-url').value = url;
  $('btn-open-share-url').href = url;

  const box = $('share-caption-box');
  box.setAttribute('dir', l === 'ar' ? 'rtl' : 'ltr');
  box.value = buildSocialPostText(j, p, l);
  $('btn-share-download-poster').hidden = !j.image;
  updateShareLaunchLinks();
}

function openShareKitModal(job, justPublished = false) {
  state.shareJob = job;
  state.shareLang = 'ar';
  state.sharePlatform = 'facebook';
  $('share-modal-badge').textContent = justPublished ? '🎉 Published Live to Visago' : 'Social Share Kit';
  $('share-modal-heading').textContent = justPublished
    ? 'Post Published! Ready to Share Everywhere'
    : 'Share Post on Other Platforms';
  renderShareKitModal();
  $('share-modal').hidden = false;
}

async function exportBrandedPosterPngFromJob(job, lang) {
  // Reuse exportBrandedPosterPng by temporarily setting preview language & job
  const prevId = $('ed-id').value;
  if (!prevId && state.editingJob === job) {
    return exportBrandedPosterPng();
  }
  const orig = state.editingJob;
  state.editingJob = job;
  state.prevLang = lang;
  // Build poster directly from job object without reading form inputs
  const isRtl = lang === 'ar';
  const tpl = resolveEffectiveCoverTemplate(job);
  const titleText = loc(tpl.titleOverride, lang) || loc(job.title, lang) || 'Visago Opportunity';
  const kickerText = loc(tpl.kicker, lang) || loc(job.customBadge, lang) || loc(job.contract, lang) || 'Visago';
  const brandName = state.siteConfig?.brandName || 'Visago';
  const palettes = {
    navy: ['rgba(4,21,51,0.95)', 'rgba(8,36,84,0.52)', '#3395FF'],
    cobalt: ['rgba(5,34,94,0.95)', 'rgba(0,92,230,0.55)', '#60A5FA'],
    emerald: ['rgba(4,47,46,0.95)', 'rgba(5,150,105,0.52)', '#34D399'],
    sunset: ['rgba(45,16,44,0.95)', 'rgba(217,119,6,0.5)', '#FBBF24'],
    royal: ['rgba(15,23,66,0.95)', 'rgba(79,70,229,0.54)', '#A5B4FC'],
    obsidian: ['rgba(9,13,22,0.95)', 'rgba(15,23,42,0.54)', '#94A3B8'],
  };
  const [cStart, cMid, cAccent] = palettes[tpl.gradient] || palettes.navy;
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 675;
  const ctx = canvas.getContext('2d');
  ctx.direction = isRtl ? 'rtl' : 'ltr';
  const img = new Image();
  img.crossOrigin = 'anonymous';
  try {
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = resolveImgSrc(job.image);
    });
    const scale = Math.max(canvas.width / img.width, canvas.height / img.height);
    ctx.drawImage(img, (canvas.width - img.width * scale) / 2, (canvas.height - img.height * scale) / 2, img.width * scale, img.height * scale);
  } catch {
    ctx.fillStyle = '#082454';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
  g.addColorStop(0, 'rgba(4,21,51,0.16)');
  g.addColorStop(0.5, cMid);
  g.addColorStop(1, cStart);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const pad = 56;
  const ff = isRtl ? '"Cairo", sans-serif' : '"Plus Jakarta Sans", "Inter", sans-serif';
  if (kickerText) {
    ctx.font = `800 22px ${ff}`;
    const kw = ctx.measureText(kickerText).width + 40;
    const kx = isRtl ? canvas.width - pad - kw : pad;
    ctx.fillStyle = cAccent;
    ctx.beginPath();
    ctx.roundRect(kx, pad, kw, 44, 22);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(kickerText, kx + kw / 2, pad + 22);
  }
  ctx.font = `800 22px "Plus Jakarta Sans", sans-serif`;
  const bw = ctx.measureText(brandName).width + 36;
  const bx = isRtl ? pad : canvas.width - pad - bw;
  ctx.fillStyle = 'rgba(4,21,51,0.75)';
  ctx.beginPath();
  ctx.roundRect(bx, pad, bw, 44, 22);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(brandName, bx + bw / 2, pad + 22);

  ctx.font = `800 48px ${ff}`;
  ctx.textAlign = isRtl ? 'right' : 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#FFFFFF';
  const words = titleText.split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(t).width > canvas.width - pad * 2 && cur) {
      lines.push(cur);
      cur = w;
      if (lines.length === 2) break;
    } else cur = t;
  }
  if (cur && lines.length < 3) lines.push(cur);
  const baseY = canvas.height - pad - lines.length * 62 - 38;
  const tx = isRtl ? canvas.width - pad : pad;
  lines.forEach((ln, i) => ctx.fillText(ln, tx, baseY + i * 62));
  if (job.organization) {
    ctx.font = `600 26px ${ff}`;
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.fillText(job.organization, tx, baseY + lines.length * 62 + 8);
  }
  state.editingJob = orig;
  try {
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `visago-share-${lang}-${Date.now().toString().slice(-5)}.png`;
    a.click();
    showToast('Branded Poster PNG downloaded!');
  } catch {
    showToast('External image blocked PNG export — upload or save it locally first.', 4000);
  }
}

// ============================================================================
// VIEW 7: ANALYTICS & PERFORMANCE MONITOR
// ============================================================================

function renderAnalyticsView() {
  if (!$('an-total-seats')) return;
  const all = state.jobs;
  const published = all.filter((j) => !j.status || j.status === 'published');
  const totalSeats = published.reduce((sum, j) => sum + (Number(j.positions) || 1), 0);
  $('an-total-seats').textContent = `${totalSeats.toLocaleString()}+`;
  $('an-active-posts').textContent = `${published.length} live · ${all.length - published.length} draft/hidden`;

  // Completeness metrics
  const with4Langs = all.filter((j) => LANGS.every((l) => j.title?.[l])).length;
  const withImages = all.filter((j) => Boolean(j.image)).length;
  const withLinks = all.filter((j) => Boolean(j.sourceUrl || j.applyEmail)).length;
  const withDeadlines = all.filter((j) => Boolean(j.deadline)).length;
  const qualityPct = all.length
    ? Math.round(((with4Langs + withLinks + withDeadlines) / (all.length * 3)) * 100)
    : 100;
  $('an-quality-score').textContent = `${qualityPct}%`;
  $('an-quality-meta').textContent = `${withImages}/${all.length} with cover photos`;

  // Expiring / Expired watchlist
  const today = todayIso();
  const soonDate = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const watchlist = published
    .filter((j) => j.deadline && j.deadline <= soonDate)
    .sort((a, b) => a.deadline.localeCompare(b.deadline));
  $('an-expiring-count').textContent = String(watchlist.length);

  const dlHost = $('an-deadline-list');
  if (!watchlist.length) {
    dlHost.innerHTML = `<div class="endpoint-row"><span>✅ All published posts have healthy upcoming or rolling deadlines.</span></div>`;
  } else {
    dlHost.innerHTML = watchlist
      .slice(0, 8)
      .map((j) => {
        const expired = j.deadline < today;
        return `
          <div class="endpoint-row">
            <div style="min-width:0;flex:1;">
              <div style="font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(loc(j.title, 'ar') || loc(j.title, 'en'))}</div>
              <span class="badge ${expired ? 'badge-rose' : 'badge-draft'}">${expired ? 'Expired' : 'Closing Soon'} · ${esc(j.deadline)}</span>
            </div>
            <button type="button" class="btn btn-outline btn-xs" data-an-edit="${esc(j.id)}">Edit</button>
          </div>
        `;
      })
      .join('');
    dlHost.querySelectorAll('[data-an-edit]').forEach((b) => {
      b.addEventListener('click', () => {
        const job = state.jobs.find((x) => x.id === b.dataset.anEdit);
        if (job) {
          switchView('posts');
          openPostBuilder(job);
        }
      });
    });
  }

  // Category distribution bars
  const cats = [
    ['international', 'International / Visa'],
    ['public', 'Public / Wadifa'],
    ['tech', 'Tech & IT'],
    ['healthcare', 'Healthcare'],
    ['banking', 'Banking & Finance'],
    ['private', 'Private Sector'],
    ['internship', 'Internship / PFE'],
  ];
  const maxCat = Math.max(1, ...cats.map(([k]) => published.filter((j) => j.category === k).length));
  $('an-category-bars').innerHTML = cats
    .map(([k, label]) => {
      const n = published.filter((j) => j.category === k).length;
      const pct = Math.round((n / maxCat) * 100);
      return `
        <div class="bar-row">
          <div class="bar-row-head"><span>${esc(label)}</span><span>${n}</span></div>
          <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
        </div>
      `;
    })
    .join('');

  // Data completeness bars
  const checks = [
    ['4-Language Titles (AR/FR/EN/ES)', with4Langs, all.length],
    ['Valid Apply Links / Emails', withLinks, all.length],
    ['Structured Deadlines Set', withDeadlines, all.length],
    ['Custom Cover Images Uploaded', withImages, all.length],
  ];
  $('an-completeness-bars').innerHTML = checks
    .map(([label, n, tot]) => {
      const pct = tot ? Math.round((n / tot) * 100) : 0;
      return `
        <div class="bar-row">
          <div class="bar-row-head"><span>${esc(label)}</span><span>${n}/${tot} (${pct}%)</span></div>
          <div class="bar-track"><div class="bar-fill bar-fill--emerald" style="width:${pct}%"></div></div>
        </div>
      `;
    })
    .join('');

  // Live Visitor Tracking status badge + GoatCounter live traffic panel
  const ga4Id = (state.siteConfig?.analytics?.ga4Id || '').trim();
  const gcCode = (state.siteConfig?.analytics?.goatCounterCode || '').trim();
  if ($('an-gc-dash-link')) {
    $('an-gc-dash-link').href = gcCode ? `https://${gcCode}.goatcounter.com/` : 'https://www.goatcounter.com/';
  }
  const trackBadge = $('an-tracking-badge');
  if (trackBadge) {
    if (ga4Id && gcCode) {
      trackBadge.textContent = '🟢 GA4 + GoatCounter Active';
      trackBadge.className = 'badge badge-live';
    } else if (ga4Id) {
      trackBadge.textContent = `🟢 GA4 Active (${ga4Id})`;
      trackBadge.className = 'badge badge-live';
    } else if (gcCode) {
      trackBadge.textContent = `🟢 GoatCounter Active (${gcCode})`;
      trackBadge.className = 'badge badge-live';
    } else {
      trackBadge.textContent = '⚪ Not Connected Yet';
      trackBadge.className = 'badge badge-hidden';
    }
  }
  loadLiveTrafficCounts(gcCode, ga4Id);
}

async function loadLiveTrafficCounts(gcCode, ga4Id) {
  const box = $('an-live-traffic-box');
  if (!box) return;
  if (!gcCode) {
    box.innerHTML = ga4Id
      ? `<div class="endpoint-row"><span>🟢 <strong>Google Analytics 4</strong> is actively tracking pageviews, job views, Apply clicks &amp; searches across all 11 Visago pages.</span></div>`
      : `<div class="endpoint-row"><span>Paste a free <strong>GA4 ID</strong> or <strong>GoatCounter code</strong> above and click <strong>Save &amp; Activate Tracking</strong> to start watching live traffic.</span></div>`;
    return;
  }
  box.innerHTML = `<p class="muted">Fetching live visitor counts from ${esc(gcCode)}.goatcounter.com...</p>`;
  const basePath = state.repo?.name ? `/${state.repo.name}` : '/visago';
  const paths = [
    ['Homepage Total Views', `${basePath}/`],
    ['Index Page Views', `${basePath}/index.html`],
    ['Job Detail Page Views', `${basePath}/job.html`],
    ['Contact Page Views', `${basePath}/contact.html`],
  ];
  const rows = await Promise.all(
    paths.map(async ([label, p]) => {
      try {
        const res = await fetch(`https://${encodeURIComponent(gcCode)}.goatcounter.com/counter/${encodeURIComponent(p)}.json`);
        if (!res.ok) return { label, count: '—' };
        const d = await res.json();
        return { label, count: d.count || '0' };
      } catch {
        return { label, count: '—' };
      }
    })
  );
  box.innerHTML = rows
    .map(
      (r) => `
      <div class="endpoint-row">
        <span>📊 ${esc(r.label)}</span>
        <span class="badge badge-blue">${esc(r.count)} views</span>
      </div>
    `
    )
    .join('');
}

async function loadRemoteAnalytics() {
  const feedEl = $('an-activity-feed');
  if (!feedEl) return;
  if (state.mode !== 'direct') {
    $('an-deploy-status').textContent = state.mode === 'local' ? 'Local Dev' : 'Worker Live';
    feedEl.innerHTML = `<p class="muted">GitHub deploy feed is available in Direct GitHub Mode.</p>`;
    return;
  }
  feedEl.innerHTML = `<p class="muted">Loading live GitHub Pages status &amp; commits...</p>`;
  try {
    const data = await api('/api/analytics');
    state.analyticsRemote = data;
    const latestBuild = data.pagesBuilds?.[0];
    $('an-deploy-status').textContent = latestBuild ? `${latestBuild.status.toUpperCase()}` : 'ACTIVE';
    $('an-repo-size').textContent = `Repo: ${(data.repoSizeKb / 1024).toFixed(2)} MB · ${data.defaultBranch}`;

    const rows = (data.commits || []).slice(0, 8);
    if (!rows.length) {
      feedEl.innerHTML = `<p class="muted">No recent commits found.</p>`;
      return;
    }
    feedEl.innerHTML = rows
      .map(
        (c) => `
        <div class="activity-row">
          <div style="min-width:0;flex:1;">
            <div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(c.message)}</div>
            <span class="muted" style="font-size:11.5px;"><code>${esc(c.sha)}</code> · ${esc(c.date ? c.date.slice(0, 16).replace('T', ' ') : '')}</span>
          </div>
        </div>
      `
      )
      .join('');
  } catch (err) {
    feedEl.innerHTML = `<p class="muted">Could not load GitHub activity: ${esc(err.message)}</p>`;
  }
}

async function runEndpointHealthCheck() {
  const host = $('an-endpoints-list');
  if (!host) return;
  const base = getLiveSiteBaseUrl();
  const targets = [
    ['Homepage (index.html)', `${base}index.html`],
    ['Jobs Feed (data/jobs.json)', `${base}data/jobs.json`],
    ['Site Config (site-config.json)', `${base}data/site-config.json`],
    ['Monetag Service Worker (sw.js)', `${base}sw.js`],
    ['Privacy Policy (privacy.html)', `${base}privacy.html`],
    ['Terms of Use (terms.html)', `${base}terms.html`],
    ['Contact Us (contact.html)', `${base}contact.html`],
  ];
  host.innerHTML = `<p class="muted">Pinging live site endpoints...</p>`;

  const results = await Promise.all(
    targets.map(async ([label, url]) => {
      const t0 = performance.now();
      try {
        const res = await fetch(`${url}?_ping=${Date.now()}`, { cache: 'no-store' });
        const ms = Math.round(performance.now() - t0);
        const bytes = Number(res.headers.get('content-length') || 0);
        return { label, ok: res.ok, status: res.status, ms, bytes };
      } catch {
        return { label, ok: false, status: 'ERR', ms: Math.round(performance.now() - t0), bytes: 0 };
      }
    })
  );

  host.innerHTML = results
    .map(
      (r) => `
      <div class="endpoint-row">
        <span>${esc(r.label)}</span>
        <div class="btn-row" style="gap:6px;">
          <span class="muted" style="font-family:var(--font-mono);font-size:11.5px;">${r.ms}ms</span>
          <span class="badge ${r.ok ? 'badge-live' : 'badge-rose'}">${r.ok ? `OK ${r.status}` : r.status}</span>
        </div>
      </div>
    `
    )
    .join('');
}

async function runLivePageSpeedAudit() {
  const btn = $('btn-run-perf-audit');
  const strategy = $('perf-strategy').value || 'mobile';
  const targetUrl = getLiveSiteBaseUrl();
  btn.disabled = true;
  btn.textContent = 'Auditing (15–25s)...';
  $('perf-audit-meta').textContent = `Running live Google Lighthouse (${strategy}) on ${targetUrl}...`;

  try {
    const apiUrl = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent(targetUrl)}&strategy=${strategy}&category=performance&category=seo&category=accessibility&category=best-practices`;
    const res = await fetch(apiUrl);
    if (!res.ok) throw new Error(`PageSpeed API returned HTTP ${res.status}`);
    const data = await res.json();
    const cats = data.lighthouseResult?.categories || {};
    const audits = data.lighthouseResult?.audits || {};

    const scoreRing = (catObj, label) => {
      const s = typeof catObj?.score === 'number' ? Math.round(catObj.score * 100) : null;
      const cls = s === null ? '' : s >= 90 ? 'gauge-ring--good' : s >= 50 ? 'gauge-ring--mid' : 'gauge-ring--bad';
      return `<div class="gauge-card"><div class="gauge-ring ${cls}">${s ?? '—'}</div><span>${label}</span></div>`;
    };

    $('perf-gauges').innerHTML = [
      scoreRing(cats.performance, 'Performance'),
      scoreRing(cats.seo, 'SEO'),
      scoreRing(cats.accessibility, 'Accessibility'),
      scoreRing(cats['best-practices'], 'Best Practices'),
    ].join('');

    const vitals = [
      ['LCP (Largest Paint)', audits['largest-contentful-paint']?.displayValue || '—'],
      ['FCP (First Paint)', audits['first-contentful-paint']?.displayValue || '—'],
      ['CLS (Layout Shift)', audits['cumulative-layout-shift']?.displayValue || '—'],
      ['Speed Index', audits['speed-index']?.displayValue || '—'],
      ['Blocking Time', audits['total-blocking-time']?.displayValue || '—'],
    ];
    $('perf-vitals').innerHTML = vitals
      .map(([k, v]) => `<div class="vital-pill"><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`)
      .join('');

    $('perf-audit-meta').textContent = `Audited ${targetUrl} (${strategy}) at ${new Date().toLocaleTimeString()}`;
    showToast('Live PageSpeed & SEO Audit complete!');
  } catch (err) {
    $('perf-audit-meta').textContent = `Audit note: ${err.message} (Google rate-limits anonymous audits occasionally — try again in a minute).`;
    showToast(`PageSpeed audit failed: ${err.message}`, 4500);
  } finally {
    btn.disabled = false;
    btn.textContent = '⚡ Run Live Speed & SEO Audit';
  }
}

// ============================================================================
// VIEW 8: WHOLE-SITE BULK SCRAPER & AUTO-POST CREATOR
// ============================================================================

function setCrawlMode(mode) {
  const m = mode || 'site';
  document.querySelectorAll('[data-crawl-mode]').forEach((b) => b.classList.toggle('is-active', b.dataset.crawlMode === m));
  if ($('crawl-site-form')) $('crawl-site-form').hidden = m !== 'site';
  if ($('crawl-list-form')) $('crawl-list-form').hidden = m !== 'list';
  if ($('crawl-sheet-panel')) $('crawl-sheet-panel').hidden = m !== 'sheet';
}

function loadSpreadsheetRowsIntoQueue(rows, sourceLabel) {
  const items = analyzeSpreadsheetRows(rows);
  if (!items.length) {
    showToast('No valid links or text job rows found in that spreadsheet.', 4500);
    return;
  }

  const existingUrls = buildExistingUrlSet();
  const existingTitles = new Set(
    state.jobs
      .map((j) => `${(j.title?.en || j.title?.fr || j.title?.ar || '').trim().toLowerCase()}|${(j.organization || '').trim().toLowerCase()}`)
      .filter((k) => k.length > 3)
  );
  const seenUrl = new Set();

  state.crawlHost = sourceLabel || 'sheet-import';
  state.crawlLinks = [];
  let linkCount = 0;
  let textCount = 0;

  for (const item of items) {
    const key = item.sourceUrl ? normLink(item.sourceUrl) : '';
    if (key && item.mode === 'scrape_link') {
      if (seenUrl.has(key)) continue;
      seenUrl.add(key);
    }
    const titleKey = `${item.title.trim().toLowerCase()}|${(item.organization || '').trim().toLowerCase()}`;
    const already = Boolean((key && existingUrls.has(key)) || (item.organization && existingTitles.has(titleKey)));

    if (item.mode === 'scrape_link') linkCount++;
    else textCount++;

    state.crawlLinks.push({
      url: item.sourceUrl || '',
      title: item.title,
      source: item.mode === 'scrape_link' ? '🔗 Sheet Link' : '📝 Sheet Text',
      mode: item.mode,
      sheetItem: item,
      alreadyImported: already,
      selected: !already,
      status: 'idle',
      statusNote: '',
    });
  }

  $('crawl-results-card').hidden = false;
  $('crawl-created-card').hidden = true;
  $('crawl-progress-wrap').hidden = true;
  renderCrawlLinks();

  const breakdown = [linkCount ? `${linkCount} link${linkCount === 1 ? '' : 's'}` : '', textCount ? `${textCount} text row${textCount === 1 ? '' : 's'}` : '']
    .filter(Boolean)
    .join(' + ');
  showToast(`Loaded ${state.crawlLinks.length} rows from ${sourceLabel} (${breakdown})! Click "Extract Posts for Review".`, 4500);
  $('crawl-results-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function splitSheetList(val) {
  if (Array.isArray(val)) return val.map((s) => String(s || '').trim()).filter(Boolean);
  return String(val || '')
    .split(/\r?\n|;|•|\|/)
    .map((s) => s.replace(/^[\s\-–—*·✓✔👉🔹]+/, '').trim())
    .filter((s) => s.length >= 3);
}

function normalizeSheetCategory(raw, fallback = 'private') {
  const s = String(raw || '').toLowerCase();
  if (!s) return fallback;
  if (/(international|visa|abroad|europe|canada|germany|gulf|étranger|خارج|دولي)/i.test(s)) return 'international';
  if (/(public|wadifa|alwadifa|concours|minist[eè]re|state|gov|عمومي|وظيفة)/i.test(s)) return 'public';
  if (/(tech|it\b|software|dev|engineer|data|informatique|تقنية|برمجة)/i.test(s)) return 'tech';
  if (/(health|medical|nurse|doctor|pharma|sant[eé]|صحة|طب)/i.test(s)) return 'healthcare';
  if (/(bank|finance|account|audit|banque|مالية|بنك)/i.test(s)) return 'banking';
  if (/(intern|stage|pfe|trainee|تدريب)/i.test(s)) return 'internship';
  if (/(private|priv[eé]|خاص)/i.test(s)) return 'private';
  return fallback;
}

function normLink(u) {
  try {
    const p = new URL(u);
    p.hash = '';
    return `${p.origin.toLowerCase()}${p.pathname.replace(/\/+$/, '') || '/'}${p.search}`;
  } catch {
    return String(u || '').trim().toLowerCase();
  }
}

function buildExistingUrlSet() {
  return new Set(state.jobs.map((j) => normLink(j.sourceUrl || '')).filter(Boolean));
}

async function scanWholeSite(siteUrl, forceAutoScrape = false) {
  const btn = $('btn-crawl-scan');
  btn.disabled = true;
  btn.textContent = 'Entering site...';
  setSyncStatus('Entering site & finding job offers...', true);

  let foundCount = 0;
  try {
    const maxCap = Number($('crawl-max-links').value) || 25;
    const payload = {
      url: siteUrl,
      sameDomainOnly: $('crawl-same-domain').checked,
      maxLinks: maxCap,
    };
    const res =
      state.mode === 'direct'
        ? await api('/api/discover', { method: 'POST', body: payload })
        : await discoverSiteLinksDirect(payload.url, payload);

    const existingUrls = buildExistingUrlSet();
    state.crawlHost = res.host || 'site-import';
    let autoSelected = 0;
    state.crawlLinks = (res.links || []).map((item) => {
      const already = existingUrls.has(normLink(item.url));
      const selectNow = !already && autoSelected < maxCap;
      if (selectNow) autoSelected++;
      return {
        url: item.url,
        title: item.title || item.url,
        source: item.source || 'html',
        alreadyImported: already,
        selected: selectNow,
        status: 'idle',
        statusNote: '',
      };
    });

    foundCount = autoSelected;
    $('crawl-results-card').hidden = false;
    $('crawl-created-card').hidden = true;
    $('crawl-progress-wrap').hidden = true;
    renderCrawlLinks();

    if (!state.crawlLinks.length) {
      showToast('No individual job offer links found on that page — try a category/offers listing page or RSS feed URL.', 4500);
    } else if (forceAutoScrape || $('crawl-auto-scrape')?.checked) {
      showToast(`Found ${state.crawlLinks.length} job offers on ${state.crawlHost}! Entering each offer & scraping data now...`, 4000);
    } else {
      showToast(`Found ${state.crawlLinks.length} job offers on ${state.crawlHost}! Click "Extract Posts for Review" to scrape them.`);
    }
  } catch (err) {
    showToast(`Site scan failed: ${err.message}`, 4500);
  } finally {
    btn.disabled = false;
    btn.textContent = '🚀 Enter Site & Scrape Offers';
    setSyncStatus(state.mode === 'local' ? 'Local Mode' : 'Live Synced');
  }

  // Automatically enter EVERY discovered job offer and scrape its full data into separated editable cards!
  if (foundCount > 0 && (forceAutoScrape || $('crawl-auto-scrape')?.checked)) {
    await runBulkCrawlImport();
  }
}

function renderCrawlLinks() {
  const q = ($('crawl-filter-input')?.value || '').trim().toLowerCase();
  const listEl = $('crawl-links-list');
  const selectedCount = state.crawlLinks.filter((i) => i.selected).length;
  const newCount = state.crawlLinks.filter((i) => !i.alreadyImported).length;

  $('crawl-results-title').textContent = `Queue Items (${state.crawlLinks.length}) · ${selectedCount} Selected`;
  $('crawl-results-meta').textContent = `${newCount} new offers · ${state.crawlLinks.length - newCount} already on Visago`;
  $('btn-crawl-run').textContent = `📥 Extract ${selectedCount} Post${selectedCount === 1 ? '' : 's'} for Review`;
  $('btn-crawl-run').disabled = state.crawlRunning || selectedCount === 0;

  const visible = state.crawlLinks
    .map((item, idx) => ({ item, idx }))
    .filter(
      ({ item }) =>
        !q ||
        item.title.toLowerCase().includes(q) ||
        (item.url || '').toLowerCase().includes(q) ||
        (item.sheetItem?.organization || '').toLowerCase().includes(q) ||
        (item.source || '').toLowerCase().includes(q)
    );

  if (!visible.length) {
    listEl.innerHTML = `<p class="muted">No items match your filter.</p>`;
    return;
  }

  listEl.innerHTML = visible
    .map(({ item, idx }) => {
      const rowCls = item.status === 'done' ? ' is-done' : item.status === 'error' ? ' is-err' : '';
      const statusBadge =
        item.status === 'working'
          ? `<span class="badge badge-draft">⏳ ${esc(item.statusNote || 'Extracting...')}</span>`
          : item.status === 'done'
            ? `<span class="badge badge-live">✓ Ready</span>`
            : item.status === 'error'
              ? `<span class="badge badge-rose">✗ ${esc(item.statusNote || 'Failed')}</span>`
              : item.alreadyImported
                ? `<span class="badge badge-hidden">Already on Visago</span>`
                : `<span class="badge badge-blue">${esc(item.source)}</span>`;
      const subLine =
        item.url ||
        (item.sheetItem
          ? `Row #${item.sheetItem.rowNumber}${item.sheetItem.organization ? ` · ${item.sheetItem.organization}` : ''} · Text / Structured Row`
          : '');
      return `
        <label class="crawl-link-row${rowCls}" style="cursor:pointer;">
          <input type="checkbox" data-crawl-chk="${idx}" ${item.selected ? 'checked' : ''} ${state.crawlRunning ? 'disabled' : ''} />
          <div class="crawl-link-main">
            <div class="crawl-link-title">${esc(item.title)}</div>
            <div class="crawl-link-url">${esc(subLine)}</div>
          </div>
          ${statusBadge}
        </label>
      `;
    })
    .join('');

  listEl.querySelectorAll('[data-crawl-chk]').forEach((cb) => {
    cb.addEventListener('change', () => {
      state.crawlLinks[Number(cb.dataset.crawlChk)].selected = cb.checked;
      renderCrawlLinks();
    });
  });
}

async function buildBulkJobFromExtracted(ex, fallbackUrl, opts) {
  const srcLang = ex.detectedLang || 'en';

  let coverPath = ex.selectedCover || ex.coverImage || '';
  let logoPath = ex.selectedLogo || ex.logo || '';

  if (opts.downloadImg) {
    if (coverPath && /^https?:\/\//i.test(coverPath)) {
      try {
        const r = await api('/api/download-image', { method: 'POST', body: { url: coverPath, prefix: 'bulk' } });
        coverPath = r.path || coverPath;
      } catch {}
    }
    if (logoPath && /^https?:\/\//i.test(logoPath)) {
      try {
        const r = await api('/api/download-image', { method: 'POST', body: { url: logoPath, prefix: 'logo' } });
        logoPath = r.path || logoPath;
      } catch {}
    }
  }
  if (!coverPath && opts.fallbackCover) {
    coverPath = opts.fallbackCover;
  }

  // If user configured a Gemini API key & AI Pro Rewrite is enabled, rewrite cleanly in all 4 languages!
  const geminiKey = localStorage.getItem(STORAGE.geminiKey) || '';
  if (geminiKey && $('opt-ai-rewrite')?.checked) {
    try {
      const ai = await aiRewriteJobWithGemini(geminiKey, ex);
      const cat = opts.category === 'auto' ? (ai.category || ex.category || 'private') : opts.category;
      const sectorGroup =
        cat === 'public' ? 'public' : cat === 'international' ? 'international' : cat === 'internship' ? 'internship' : 'private';
      return {
        id: '',
        status: opts.status,
        sourceUrl: ex.sourceUrl || fallbackUrl || '',
        sourceTag: ex.sourceTag || `Visago · ${ex.host || state.crawlHost}`,
        category: cat,
        sectorGroup,
        organization: ai.organization || ex.organization || state.crawlHost || 'Employer',
        organizationShort: (ex.organizationShort || 'VG').slice(0, 4).toUpperCase(),
        brandHue: '#005CE6',
        image: coverPath,
        logo: logoPath,
        locationKey: ai.locationKey || ex.locationKey || 'casablanca',
        location: ensureLocalized(ai.location),
        contractKey: ai.contractKey || ex.contractKey || 'cdi',
        contract: ensureLocalized(ai.contract),
        diplomaKey: ai.diplomaKey || ex.diplomaKey || 'bac+3',
        diploma: ensureLocalized(ai.diploma),
        positions: Math.max(1, Number(ai.positions || ex.positions) || 1),
        visaSponsored: Boolean(ai.visaSponsored ?? ex.visaSponsored),
        urgent: false,
        featured: false,
        publishedAt: todayIso(),
        deadline: ai.deadline || ex.deadline || '',
        compensation: ensureLocalized(ai.compensation),
        title: ensureLocalized(ai.title),
        summary: ensureLocalized(ai.summary),
        body: ensureLocalized(ai.body),
        missions: ensureLocalizedList(ai.missions),
        requirements: ensureLocalizedList(ai.requirements),
        benefits: ensureLocalizedList(ai.benefits),
        customSections: [],
        gallery: [],
        coverTemplate: {
          preset: opts.tplPreset,
          gradient: opts.tplGrad,
          titleOverride: emptyLocalized(),
          kicker: emptyLocalized(),
          showOrg: true,
          showBrandMark: true,
          align: 'start',
        },
      };
    } catch {
      // fall through gracefully to clean built-in editorial parser
    }
  }

  const fields = {
    title: ex.title || 'New Opportunity',
    location: ex.location || 'Morocco',
    compensation: ex.compensation || 'Competitive',
    contract: ex.contract || 'CDI / Full-Time',
    diploma: ex.diploma || 'Bac+3',
    summary: ex.summary || '',
    body: ex.body || '',
    missions: Array.isArray(ex.missions) ? ex.missions : [],
    requirements: Array.isArray(ex.requirements) ? ex.requirements : [],
    benefits: Array.isArray(ex.benefits) ? ex.benefits : [],
  };

  const byLang = { [srcLang]: fields };
  if (opts.autoTranslate) {
    await Promise.all(
      LANGS.filter((l) => l !== srcLang).map(async (target) => {
        try {
          const tr = await api('/api/translate', { method: 'POST', body: { source: srcLang, target, fields } });
          byLang[target] = tr.translated || fields;
        } catch {
          byLang[target] = fields;
        }
      })
    );
  } else {
    for (const l of LANGS) byLang[l] = fields;
  }

  const pickLang = (k) => ({ ar: byLang.ar[k], fr: byLang.fr[k], en: byLang.en[k], es: byLang.es[k] });
  const cat = opts.category === 'auto' ? (ex.category || 'private') : opts.category;
  const sectorGroup =
    cat === 'public' ? 'public' : cat === 'international' ? 'international' : cat === 'internship' ? 'internship' : 'private';

  return {
    id: '',
    status: opts.status,
    sourceUrl: ex.sourceUrl || fallbackUrl || '',
    sourceTag: ex.sourceTag || `Visago · ${ex.host || state.crawlHost}`,
    category: cat,
    sectorGroup,
    organization: ex.organization || state.crawlHost || 'Employer',
    organizationShort: (ex.organizationShort || 'VG').slice(0, 4).toUpperCase(),
    brandHue: '#005CE6',
    image: coverPath,
    logo: logoPath,
    locationKey: ex.locationKey || 'casablanca',
    location: pickLang('location'),
    contractKey: ex.contractKey || 'cdi',
    contract: pickLang('contract'),
    diplomaKey: ex.diplomaKey || 'bac+3',
    diploma: pickLang('diploma'),
    positions: Math.max(1, Number(ex.positions) || 1),
    visaSponsored: Boolean(ex.visaSponsored),
    urgent: false,
    featured: false,
    publishedAt: todayIso(),
    deadline: ex.deadline || '',
    compensation: pickLang('compensation'),
    title: pickLang('title'),
    summary: pickLang('summary'),
    body: pickLang('body'),
    missions: pickLang('missions'),
    requirements: pickLang('requirements'),
    benefits: pickLang('benefits'),
    customSections: [],
    gallery: [],
    coverTemplate: {
      preset: opts.tplPreset,
      gradient: opts.tplGrad,
      titleOverride: emptyLocalized(),
      kicker: emptyLocalized(),
      showOrg: true,
      showBrandMark: true,
      align: 'start',
    },
  };
}

function mergeSheetOverridesIntoExtracted(ex, sheetItem) {
  if (!sheetItem?.fields) return ex;
  const f = sheetItem.fields;
  const out = { ...ex };
  if (f.title) out.title = f.title;
  if (f.organization) {
    out.organization = f.organization;
    out.organizationShort = f.organization.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase() || out.organizationShort;
  }
  if (f.location) out.location = f.location;
  if (f.compensation) out.compensation = f.compensation;
  if (f.deadline) {
    const isoMatch = String(f.deadline).match(/\d{4}-\d{2}-\d{2}/);
    out.deadline = isoMatch ? isoMatch[0] : f.deadline;
  }
  if (f.contract) out.contract = f.contract;
  if (f.diploma) out.diploma = f.diploma;
  if (f.category) out.category = normalizeSheetCategory(f.category, out.category || 'private');
  if (f.summary) out.summary = f.summary;
  if (f.body && (!out.body || out.body.length < f.body.length)) out.body = f.body;
  if (f.missions) {
    const list = splitSheetList(f.missions);
    if (list.length) out.missions = list;
  }
  if (f.requirements) {
    const list = splitSheetList(f.requirements);
    if (list.length) out.requirements = list;
  }
  if (f.benefits) {
    const list = splitSheetList(f.benefits);
    if (list.length) out.benefits = list;
  }
  if (f.image) {
    out.selectedCover = f.image;
    out.coverImage = f.image;
  }
  if (f.positions) {
    const n = parseInt(String(f.positions).replace(/[^\d]/g, ''), 10);
    if (n > 0) out.positions = n;
  }
  if (f.visa && /^(yes|true|1|oui|نعم|si|sí|sponsored)/i.test(String(f.visa).trim())) {
    out.visaSponsored = true;
  }
  return out;
}

async function scrapeAndBuildBulkJob(url, opts, sheetItem = null) {
  let rawEx;
  if (isLinkedInUrl(url) && extractLinkedInJobId(url)) {
    rawEx = await scrapeLinkedInJobDirect(url);
  } else if (isIndeedUrl(url)) {
    rawEx = await scrapeIndeedJobDirect(url);
  } else {
    const res = await api('/api/scrape', { method: 'POST', body: { url, useReaderFallback: true } });
    rawEx = res.extracted;
  }
  const ex = mergeSheetOverridesIntoExtracted(rawEx, sheetItem);
  return buildBulkJobFromExtracted(ex, url, opts);
}

async function buildBulkJobFromSheetText(sheetItem, opts) {
  const baseEx = extractFromRawTextDirect(sheetItem.rawText, sheetItem.sourceUrl || '', sheetItem.organization || '');
  baseEx.sourceTag = `Visago · ${state.crawlHost || 'Sheet Import'}`;
  const ex = mergeSheetOverridesIntoExtracted(baseEx, sheetItem);
  return buildBulkJobFromExtracted(ex, sheetItem.sourceUrl || '', opts);
}

async function runBulkCrawlImport() {
  const queue = state.crawlLinks.filter((i) => i.selected);
  if (!queue.length || state.crawlRunning) return;

  const opts = {
    status: $('crawl-opt-status').value || 'published',
    category: $('crawl-opt-category').value || 'auto',
    tplPreset: $('crawl-opt-tpl').value || 'inherit',
    tplGrad: $('crawl-opt-grad').value || 'navy',
    autoTranslate: $('crawl-opt-translate').checked,
    downloadImg: $('crawl-opt-dl-img').checked,
    fallbackCover: $('crawl-fallback-cover').value.trim(),
  };

  state.crawlRunning = true;
  state.crawlAbort = false;
  $('btn-crawl-stop').hidden = false;
  $('crawl-progress-wrap').hidden = false;
  $('crawl-created-card').hidden = true;
  renderCrawlLinks();

  let doneCount = 0;
  let addedCards = 0;

  for (const item of queue) {
    if (state.crawlAbort) break;
    item.status = 'working';
    item.statusNote = item.mode === 'text_post' ? 'Structuring sheet text...' : 'Extracting clean post...';
    const pct = Math.round((doneCount / queue.length) * 100);
    $('crawl-progress-label').textContent = `Extracting ${doneCount + 1} / ${queue.length}: ${item.title.slice(0, 60)}`;
    $('crawl-progress-pct').textContent = `${pct}%`;
    $('crawl-progress-bar').style.width = `${pct}%`;
    setSyncStatus(`Extracting ${doneCount + 1}/${queue.length}...`, true);
    renderCrawlLinks();

    try {
      let job;
      if (item.mode === 'text_post' && item.sheetItem) {
        job = await buildBulkJobFromSheetText(item.sheetItem, opts);
      } else {
        try {
          job = await scrapeAndBuildBulkJob(item.url, opts, item.sheetItem || null);
        } catch (scrapeErr) {
          // If link scraping was blocked AND spreadsheet row also has text, fall back cleanly!
          if (item.sheetItem && (item.sheetItem.rawText || '').replace(/https?:\/\/\S+/gi, '').trim().length >= 20) {
            job = await buildBulkJobFromSheetText(item.sheetItem, opts);
          } else {
            throw scrapeErr;
          }
        }
      }
      state.crawlReviewCards.push({
        uid: `rc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        job,
        editLang: 'ar',
        approved: false,
        approving: false,
      });
      item.status = 'done';
      item.selected = false;
      addedCards++;
      renderCrawlReviewCards();
    } catch (err) {
      item.status = 'error';
      item.statusNote = (err.message || 'Blocked / error').slice(0, 52);
    }
    doneCount++;
    renderCrawlLinks();
  }

  $('crawl-progress-label').textContent = addedCards
    ? `Extracted ${addedCards} separated post${addedCards === 1 ? '' : 's'} below — edit anything & click "Approve & Post Live"!`
    : 'No posts could be extracted (some sites block automated scraping — use Paste Job Text for blocked sites).';
  $('crawl-progress-pct').textContent = '100%';
  $('crawl-progress-bar').style.width = '100%';
  state.crawlRunning = false;
  $('btn-crawl-stop').hidden = true;
  setSyncStatus(state.mode === 'local' ? 'Local Mode' : 'Live Synced');
  renderCrawlLinks();
  if (addedCards) {
    showToast(`${addedCards} posts ready for review below!`);
    $('crawl-review-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function syncReviewCardFromDom(cardObj, cardEl) {
  const j = cardObj.job;
  const l = cardObj.editLang || 'ar';
  const val = (sel) => cardEl.querySelector(sel)?.value?.trim() ?? '';
  const chk = (sel) => Boolean(cardEl.querySelector(sel)?.checked);

  j.organization = val('[data-rc="org"]') || j.organization;
  j.category = val('[data-rc="category"]') || j.category;
  j.sectorGroup =
    j.category === 'public' ? 'public' : j.category === 'international' ? 'international' : j.category === 'internship' ? 'internship' : 'private';
  j.deadline = val('[data-rc="deadline"]');
  j.image = val('[data-rc="image"]');
  j.visaSponsored = chk('[data-rc="visa"]');
  j.urgent = chk('[data-rc="urgent"]');
  j.featured = chk('[data-rc="featured"]');
  j.coverTemplate = {
    ...(j.coverTemplate || {}),
    preset: val('[data-rc="tpl"]') || 'inherit',
    gradient: val('[data-rc="grad"]') || 'navy',
  };

  j.title[l] = val('[data-rc="title"]');
  j.location[l] = val('[data-rc="location"]');
  j.compensation[l] = val('[data-rc="comp"]');
  j.contract[l] = val('[data-rc="contract"]');
  j.summary[l] = val('[data-rc="summary"]');
  j.missions[l] = val('[data-rc="missions"]').split('\n').map((s) => s.trim()).filter(Boolean);
  j.requirements[l] = val('[data-rc="requirements"]').split('\n').map((s) => s.trim()).filter(Boolean);
  j.benefits[l] = val('[data-rc="benefits"]').split('\n').map((s) => s.trim()).filter(Boolean);
  return j;
}

function renderCrawlReviewCards() {
  const sec = $('crawl-review-section');
  const host = $('crawl-review-cards');
  const cards = state.crawlReviewCards;
  if (!cards.length) {
    sec.hidden = true;
    host.innerHTML = '';
    return;
  }
  sec.hidden = false;
  const pendingCount = cards.filter((c) => !c.approved).length;
  $('crawl-review-title').textContent = `Review & Approve Separated Posts (${cards.length} total · ${pendingCount} waiting for approval)`;
  $('btn-crawl-approve-all').hidden = pendingCount === 0;
  $('btn-crawl-approve-all').textContent = `✅ Approve & Post All Ready (${pendingCount})`;

  host.innerHTML = cards
    .map((c, idx) => {
      const j = c.job;
      const l = c.editLang || 'ar';
      const dir = l === 'ar' ? 'rtl' : 'ltr';
      const coverSrc = j.image ? resolveImgSrc(j.image) : '';
      return `
        <article class="review-post-card ${c.approved ? 'is-approved' : ''}" data-rc-card="${esc(c.uid)}">
          <div class="review-card-top">
            <div style="min-width:0;flex:1;">
              <div class="btn-row-wrap" style="margin-bottom:4px;">
                <span class="badge ${c.approved ? 'badge-live' : 'badge-draft'}">${c.approved ? '✓ Approved & Live' : `Post #${idx + 1} · Ready to Review`}</span>
                <div class="lang-mini-tabs">
                  ${LANGS.map((code) => `<button type="button" class="mini-tab ${code === l ? 'is-active' : ''}" data-rc-lang="${code}">${code.toUpperCase()}</button>`).join('')}
                </div>
              </div>
              <div class="crawl-link-url">${esc(j.sourceUrl || '')}</div>
            </div>

            <div class="btn-row-wrap">
              <button type="button" class="btn btn-outline btn-xs" data-rc-preview>👁 Preview</button>
              <button type="button" class="btn btn-outline btn-xs" data-rc-full-edit>✏️ Full Editor</button>
              ${
                c.approved
                  ? `<button type="button" class="btn btn-primary btn-xs" data-rc-share>📋 Share Post + Link</button>`
                  : `<button type="button" class="btn btn-primary btn-sm" data-rc-approve ${c.approving ? 'disabled' : ''}>${c.approving ? 'Publishing...' : '✅ Approve & Post Live'}</button>`
              }
              <button type="button" class="btn btn-ghost btn-xs" data-rc-dismiss title="Remove from queue">✕</button>
            </div>
          </div>

          <div class="review-card-grid" dir="${dir}">
            <div class="stack-xs">
              <div class="form-grid-2">
                <label class="field"><span>Title (${l.toUpperCase()})</span><input type="text" class="input input-sm" data-rc="title" value="${esc(j.title?.[l] || '')}" /></label>
                <label class="field"><span>Organization</span><input type="text" class="input input-sm" data-rc="org" value="${esc(j.organization || '')}" /></label>
                <label class="field"><span>Location (${l.toUpperCase()})</span><input type="text" class="input input-sm" data-rc="location" value="${esc(j.location?.[l] || '')}" /></label>
                <label class="field"><span>Compensation (${l.toUpperCase()})</span><input type="text" class="input input-sm" data-rc="comp" value="${esc(j.compensation?.[l] || '')}" /></label>
                <label class="field"><span>Contract (${l.toUpperCase()})</span><input type="text" class="input input-sm" data-rc="contract" value="${esc(j.contract?.[l] || '')}" /></label>
                <label class="field"><span>Deadline (YYYY-MM-DD)</span><input type="text" class="input input-sm" data-rc="deadline" value="${esc(j.deadline || '')}" placeholder="Rolling" /></label>
              </div>
              <div class="options-row" style="margin-top:2px;">
                <label class="inline-select">
                  <span class="muted">Category:</span>
                  <select class="select select-sm" data-rc="category">
                    ${['international', 'public', 'private', 'tech', 'healthcare', 'banking', 'internship']
                      .map((cat) => `<option value="${cat}" ${j.category === cat ? 'selected' : ''}>${cat}</option>`)
                      .join('')}
                  </select>
                </label>
                <label class="check-chip"><input type="checkbox" data-rc="visa" ${j.visaSponsored ? 'checked' : ''} /> <span>✈️ Visa</span></label>
                <label class="check-chip"><input type="checkbox" data-rc="urgent" ${j.urgent ? 'checked' : ''} /> <span>🔥 Urgent</span></label>
                <label class="check-chip"><input type="checkbox" data-rc="featured" ${j.featured ? 'checked' : ''} /> <span>★ Pin</span></label>
              </div>
              <label class="field">
                <span>Executive Summary (${l.toUpperCase()})</span>
                <textarea class="textarea" rows="2" data-rc="summary">${esc(j.summary?.[l] || '')}</textarea>
              </label>
              <div class="form-grid-3">
                <label class="field"><span>Missions (1/line)</span><textarea class="textarea" rows="3" data-rc="missions">${esc((j.missions?.[l] || []).join('\n'))}</textarea></label>
                <label class="field"><span>Requirements (1/line)</span><textarea class="textarea" rows="3" data-rc="requirements">${esc((j.requirements?.[l] || []).join('\n'))}</textarea></label>
                <label class="field"><span>Benefits (1/line)</span><textarea class="textarea" rows="3" data-rc="benefits">${esc((j.benefits?.[l] || []).join('\n'))}</textarea></label>
              </div>
            </div>

            <!-- Per-Post Cover Image & Template -->
            <div class="stack-xs" dir="ltr">
              <span class="small-label" style="margin:0;">Cover Image &amp; Template</span>
              <div class="review-cover-box">
                ${coverSrc ? `<img src="${esc(coverSrc)}" alt="" />` : `<span class="muted">No cover image</span>`}
              </div>
              <input type="text" class="input input-sm" data-rc="image" value="${esc(j.image || '')}" placeholder="assets/uploads/... or URL" />
              <div class="btn-row-wrap">
                <label class="btn btn-outline btn-xs">⬆ Upload <input type="file" accept="image/*" data-rc-upload hidden /></label>
                <button type="button" class="btn btn-outline btn-xs" data-rc-lib>Library</button>
                <button type="button" class="btn btn-ghost btn-xs" data-rc-clear-img>Clear</button>
              </div>
              <div class="inline-pair" style="gap:6px;flex-wrap:nowrap;">
                <select class="select select-sm" data-rc="tpl">
                  ${[
                    ['inherit', 'Site Default'],
                    ['gradient-bottom', 'Gradient + Title'],
                    ['visago-brand', 'Visago Brand'],
                    ['editorial-split', 'Editorial Split'],
                    ['glass-card', 'Frosted Glass'],
                    ['urgent-breaking', 'Urgent Breaking'],
                    ['none', 'Clean Photo'],
                  ]
                    .map(([v, lbl]) => `<option value="${v}" ${(j.coverTemplate?.preset || 'inherit') === v ? 'selected' : ''}>${lbl}</option>`)
                    .join('')}
                </select>
                <select class="select select-sm" data-rc="grad">
                  ${['navy', 'cobalt', 'emerald', 'sunset', 'royal', 'obsidian']
                    .map((g) => `<option value="${g}" ${(j.coverTemplate?.gradient || 'navy') === g ? 'selected' : ''}>${g}</option>`)
                    .join('')}
                </select>
              </div>
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  host.querySelectorAll('[data-rc-card]').forEach((cardEl) => {
    const uid = cardEl.dataset.rcCard;
    const cardObj = state.crawlReviewCards.find((x) => x.uid === uid);
    if (!cardObj) return;

    cardEl.querySelectorAll('[data-rc-lang]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncReviewCardFromDom(cardObj, cardEl);
        cardObj.editLang = btn.dataset.rcLang;
        renderCrawlReviewCards();
      });
    });

    cardEl.querySelector('[data-rc-upload]')?.addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      syncReviewCardFromDom(cardObj, cardEl);
      try {
        cardObj.job.image = await uploadFile(f);
        renderCrawlReviewCards();
      } catch (err) {
        showToast(err.message, 4000);
      }
    });

    cardEl.querySelector('[data-rc-lib]')?.addEventListener('click', () => {
      syncReviewCardFromDom(cardObj, cardEl);
      openMediaPicker((p) => {
        cardObj.job.image = p;
        renderCrawlReviewCards();
      });
    });

    cardEl.querySelector('[data-rc-clear-img]')?.addEventListener('click', () => {
      syncReviewCardFromDom(cardObj, cardEl);
      cardObj.job.image = '';
      renderCrawlReviewCards();
    });

    cardEl.querySelector('[data-rc-preview]')?.addEventListener('click', () => {
      syncReviewCardFromDom(cardObj, cardEl);
      openPostPreviewModal(cardObj.job, false);
    });

    cardEl.querySelector('[data-rc-full-edit]')?.addEventListener('click', () => {
      syncReviewCardFromDom(cardObj, cardEl);
      switchView('posts');
      openPostBuilder(cardObj.job);
    });

    cardEl.querySelector('[data-rc-share]')?.addEventListener('click', () => {
      openShareKitModal(cardObj.job, true);
    });

    cardEl.querySelector('[data-rc-dismiss]')?.addEventListener('click', () => {
      state.crawlReviewCards = state.crawlReviewCards.filter((x) => x.uid !== uid);
      renderCrawlReviewCards();
    });

    cardEl.querySelector('[data-rc-approve]')?.addEventListener('click', async () => {
      syncReviewCardFromDom(cardObj, cardEl);
      cardObj.approving = true;
      renderCrawlReviewCards();
      setSyncStatus('Publishing approved post...', true);
      try {
        cardObj.job.status = $('crawl-opt-status').value || 'published';
        const res = await api('/api/jobs', { method: 'POST', body: cardObj.job });
        cardObj.job = res.job || cardObj.job;
        cardObj.approved = true;
        await refreshState(true);
        showToast('Post approved & published live!');
      } catch (err) {
        showToast(`Approve failed: ${err.message}`, 4500);
      } finally {
        cardObj.approving = false;
        setSyncStatus(state.mode === 'local' ? 'Local Mode' : 'Live Synced');
        renderCrawlReviewCards();
      }
    });
  });
}

async function approveAllReadyCrawlCards() {
  // Sync all open review cards from DOM first
  document.querySelectorAll('[data-rc-card]').forEach((cardEl) => {
    const c = state.crawlReviewCards.find((x) => x.uid === cardEl.dataset.rcCard);
    if (c && !c.approved) syncReviewCardFromDom(c, cardEl);
  });
  const ready = state.crawlReviewCards.filter((c) => !c.approved);
  if (!ready.length) return;

  const btn = $('btn-crawl-approve-all');
  btn.disabled = true;
  btn.textContent = `Publishing ${ready.length} posts...`;
  setSyncStatus(`Approving ${ready.length} posts...`, true);

  try {
    const jobsToSave = ready.map((c) => ({ ...c.job, status: $('crawl-opt-status').value || 'published' }));
    let saved = [];
    if (state.mode === 'direct') {
      const r = await api('/api/jobs/batch', { method: 'POST', body: { jobs: jobsToSave, sourceHost: state.crawlHost } });
      saved = r.jobs || jobsToSave;
    } else {
      for (const j of jobsToSave) {
        const r = await api('/api/jobs', { method: 'POST', body: j });
        saved.push(r.job || j);
      }
    }
    ready.forEach((c, i) => {
      c.job = saved[i] || c.job;
      c.approved = true;
    });
    await refreshState(true);
    renderCrawlReviewCards();
    showToast(`Approved & published ${saved.length} posts live!`);
  } catch (err) {
    showToast(`Batch approve failed: ${err.message}`, 4500);
  } finally {
    btn.disabled = false;
    setSyncStatus(state.mode === 'local' ? 'Local Mode' : 'Live Synced');
    renderCrawlReviewCards();
  }
}

function renderCrawlCreatedList(createdJobs) {
  const card = $('crawl-created-card');
  const listEl = $('crawl-created-list');
  $('crawl-created-title').textContent = `🎉 Created ${createdJobs.length} New Post${createdJobs.length === 1 ? '' : 's'}`;
  listEl.innerHTML = createdJobs
    .map(
      (j) => `
      <div class="item-row">
        <div class="item-row-left">
          <div class="item-thumb">${j.image ? `<img src="${esc(resolveImgSrc(j.image))}" alt="" />` : esc(j.organizationShort || 'VG')}</div>
          <div class="item-meta">
            <div class="item-title">${esc(loc(j.title, 'ar') || loc(j.title, 'en'))}</div>
            <div class="item-sub">
              <span>${esc(j.organization)}</span>
              <span class="badge ${j.status === 'published' ? 'badge-live' : 'badge-draft'}">${esc(j.status || 'published')}</span>
              <span class="badge badge-blue">${esc(j.category)}</span>
            </div>
          </div>
        </div>
        <div class="btn-row">
          <button type="button" class="btn btn-outline btn-xs" data-bulk-preview="${esc(j.id)}">👁 Preview</button>
          <button type="button" class="btn btn-primary btn-xs" data-bulk-share="${esc(j.id)}">Share Post + Link</button>
          <button type="button" class="btn btn-outline btn-xs" data-bulk-edit="${esc(j.id)}">Edit</button>
        </div>
      </div>
    `
    )
    .join('');

  listEl.querySelectorAll('[data-bulk-preview]').forEach((b) => {
    b.addEventListener('click', () => {
      const found = state.jobs.find((x) => x.id === b.dataset.bulkPreview) || createdJobs.find((x) => x.id === b.dataset.bulkPreview);
      if (found) openPostPreviewModal(found, true);
    });
  });

  listEl.querySelectorAll('[data-bulk-share]').forEach((b) => {
    b.addEventListener('click', () => {
      const found = state.jobs.find((x) => x.id === b.dataset.bulkShare) || createdJobs.find((x) => x.id === b.dataset.bulkShare);
      if (found) openShareKitModal(found, true);
    });
  });
  listEl.querySelectorAll('[data-bulk-edit]').forEach((b) => {
    b.addEventListener('click', () => {
      const found = state.jobs.find((x) => x.id === b.dataset.bulkEdit);
      if (found) {
        switchView('posts');
        openPostBuilder(found);
      }
    });
  });
  card.hidden = false;
}

// ============================================================================
// VIEW 2B: DEDICATED LINKEDIN 6-FIELD SCRAPER
// ============================================================================

function setLinkedInMode(mode) {
  const m = mode || 'single';
  document.querySelectorAll('[data-li-mode]').forEach((b) => b.classList.toggle('is-active', b.dataset.liMode === m));
  if ($('li-single-form')) $('li-single-form').hidden = m !== 'single';
  if ($('li-search-form')) $('li-search-form').hidden = m !== 'search';
}

function updateLinkedInApplyBadge() {
  const u = ($('li-apply-url')?.value || '').trim();
  const badge = $('li-apply-badge');
  const testLink = $('li-apply-test');
  if (testLink) testLink.href = u || '#';
  if (!badge) return;
  if (u && !/linkedin\.com\//i.test(u)) {
    badge.className = 'badge badge-live';
    badge.textContent = '🌐 External Site Apply Link';
  } else {
    badge.className = 'badge badge-blue';
    badge.textContent = '💼 LinkedIn Link (paste external URL if off-LinkedIn)';
  }
}

function populateLinkedInForm(ex) {
  state.liScraped = ex;
  state.liAi4Lang = null;
  state.liLogo = ex.selectedLogo || ex.logo || '';
  state.liCover = ex.selectedCover || '';

  $('li-signals-bar').innerHTML = (ex.signals || []).map((s) => `<span class="badge badge-live">${esc(s)}</span>`).join('');
  $('li-source-meta').textContent = ex.linkedInUrl ? `LinkedIn Job: ${ex.linkedInUrl}` : 'Captured from LinkedIn';

  $('li-org').value = ex.organization || '';
  $('li-title').value = ex.title || '';
  $('li-location').value = ex.location || '';
  $('li-apply-url').value = ex.sourceUrl || ex.linkedInUrl || '';
  $('li-category').value = ex.category || 'private';
  $('li-contract').value = ex.contract || 'Full-time / CDI';
  $('li-diploma').value = ex.diploma || 'Bac+3';
  $('li-compensation').value = ex.compensation || '';
  $('li-deadline').value = ex.deadline || '';
  $('li-positions').value = ex.positions || 1;
  $('li-visa').checked = Boolean(ex.visaSponsored);
  $('li-urgent').checked = false;
  $('li-featured').checked = false;
  // Field (6): Complete expanded "About the job" description in ONE clean box!
  $('li-description').value = ex.fullDescription || ex.body || '';
  $('li-summary').value = ex.summary || '';
  $('li-missions').value = (ex.missions || []).join('\n');
  $('li-requirements').value = (ex.requirements || []).join('\n');

  updateLinkedInApplyBadge();
  renderLinkedInMediaAndPreview();
  $('li-result-panel').hidden = false;
  $('li-result-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function runLinkedInScrape(rawUrl) {
  const btn = $('btn-li-fetch');
  btn.disabled = true;
  btn.textContent = 'Extracting 6 fields...';
  setSyncStatus('Extracting LinkedIn job offer...', true);
  try {
    const ex = await scrapeLinkedInJobDirect(rawUrl);
    populateLinkedInForm(ex);
    const geminiKey = localStorage.getItem(STORAGE.geminiKey) || '';
    if ($('li-opt-ai')?.checked && geminiKey) {
      await runLinkedInAiPolish();
    } else {
      showToast('💼 LinkedIn offer extracted (all 6 fields ready)!');
    }
  } catch (err) {
    showToast(err.message, 5500);
  } finally {
    btn.disabled = false;
    btn.textContent = '💼 Extract 6 Fields →';
    setSyncStatus(state.mode === 'local' ? 'Local Mode' : 'Live Synced');
  }
}

async function runLinkedInBulkSearch() {
  const kwOrUrl = $('li-search-keywords').value.trim();
  const locVal = $('li-search-location').value.trim() || 'Morocco';
  const maxJobs = Number($('li-search-max').value) || 10;
  if (!kwOrUrl) return;

  const btn = $('btn-li-search');
  btn.disabled = true;
  btn.textContent = 'Searching LinkedIn...';
  setSyncStatus('Searching LinkedIn jobs...', true);

  try {
    const isUrl = /^https?:\/\//i.test(kwOrUrl);
    const jobs = await searchLinkedInJobsDirect({
      searchUrl: isUrl ? kwOrUrl : '',
      keywords: isUrl ? '' : kwOrUrl,
      location: locVal,
      maxJobs,
    });
    if (!jobs.length) {
      showToast('No LinkedIn jobs matched that search right now — try broader keywords or city name.', 4500);
      return;
    }

    const existingUrls = buildExistingUrlSet();
    state.crawlHost = `LinkedIn (${isUrl ? 'Search' : kwOrUrl})`;
    state.crawlLinks = jobs.map((item) => {
      const already = existingUrls.has(normLink(item.url));
      return {
        url: item.url,
        title: item.title,
        source: '💼 LinkedIn',
        alreadyImported: already,
        selected: !already,
        status: 'idle',
        statusNote: '',
      };
    });

    switchView('crawler');
    setCrawlMode('site');
    $('crawl-results-card').hidden = false;
    $('crawl-created-card').hidden = true;
    $('crawl-progress-wrap').hidden = true;
    renderCrawlLinks();
    showToast(`Found ${jobs.length} LinkedIn offers! Extracting each one into separated review cards...`, 4000);
    await runBulkCrawlImport();
  } catch (err) {
    showToast(`LinkedIn search failed: ${err.message}`, 5000);
  } finally {
    btn.disabled = false;
    btn.textContent = '🔍 Fetch & Extract LinkedIn Jobs into Review Cards';
    setSyncStatus(state.mode === 'local' ? 'Local Mode' : 'Live Synced');
  }
}

function checkPendingLinkedInBookmarklet() {
  const hash = window.location.hash || '';
  if (!hash.startsWith('#li-import=')) return;
  try {
    const encoded = decodeURIComponent(hash.slice('#li-import='.length));
    const jsonStr = decodeURIComponent(escape(atob(encoded)));
    const payload = JSON.parse(jsonStr);
    history.replaceState(null, '', window.location.pathname + window.location.search);
    const ex = buildLinkedInExtractedFromBookmarklet(payload);
    switchView('linkedin');
    setLinkedInMode('single');
    $('li-job-url').value = ex.linkedInUrl || ex.sourceUrl || '';
    populateLinkedInForm(ex);
    showToast('📌 Captured all 6 fields directly from your LinkedIn tab!', 4500);
  } catch (err) {
    showToast(`Could not read LinkedIn bookmarklet payload: ${err.message}`, 4500);
  }
}

function buildPreviewSnapshotFromLinkedIn() {
  const ex = state.liScraped || {};
  const lang = ex.detectedLang || 'fr';
  const ai = state.liAi4Lang;
  const wrap = (val, aiField) => {
    if (ai && ai[aiField]) {
      const locObj = ensureLocalized(ai[aiField]);
      if (val) locObj[lang] = val;
      return locObj;
    }
    return { ar: val, fr: val, en: val, es: val };
  };
  const wrapArr = (arr, aiField) => {
    if (ai && ai[aiField]) {
      const locObj = ensureLocalizedList(ai[aiField]);
      if (arr.length) locObj[lang] = arr;
      return locObj;
    }
    return { ar: arr, fr: arr, en: arr, es: arr };
  };
  const org = $('li-org').value.trim() || ex.organization || 'Company';
  return {
    id: '',
    status: 'published',
    organization: org,
    organizationShort: (ex.organizationShort || org.replace(/[^A-Za-z0-9]/g, '').slice(0, 2) || 'LI').slice(0, 4).toUpperCase(),
    brandHue: '#0A66C2',
    sourceTag: 'Visago · LinkedIn',
    sourceUrl: $('li-apply-url').value.trim() || ex.sourceUrl || '#',
    image: state.liCover || '',
    logo: state.liLogo || '',
    category: $('li-category').value || 'private',
    positions: Number($('li-positions').value) || 1,
    visaSponsored: $('li-visa').checked,
    urgent: $('li-urgent').checked,
    featured: $('li-featured').checked,
    publishedAt: todayIso(),
    deadline: $('li-deadline').value.trim(),
    title: wrap($('li-title').value.trim() || 'LinkedIn Job Offer', 'title'),
    location: wrap($('li-location').value.trim() || 'Morocco', 'location'),
    compensation: wrap($('li-compensation').value.trim() || 'Competitive', 'compensation'),
    contract: wrap($('li-contract').value.trim() || 'Full-time / CDI', 'contract'),
    diploma: wrap($('li-diploma').value.trim() || 'Bac+3', 'diploma'),
    summary: wrap($('li-summary').value.trim(), 'summary'),
    body: wrap($('li-description').value.trim(), 'body'),
    missions: wrapArr($('li-missions').value.split('\n').map((s) => s.trim()).filter(Boolean), 'missions'),
    requirements: wrapArr($('li-requirements').value.split('\n').map((s) => s.trim()).filter(Boolean), 'requirements'),
    benefits: { ar: [], fr: [], en: [], es: [] },
    customSections: [],
    gallery: [],
    coverTemplate: {
      preset: $('li-tpl-preset')?.value || 'inherit',
      gradient: $('li-tpl-grad')?.value || 'navy',
      titleOverride: emptyLocalized(),
      kicker: emptyLocalized(),
      showOrg: true,
      showBrandMark: true,
      align: 'start',
    },
    _defaultLang: lang,
  };
}

function renderLinkedInMediaAndPreview() {
  if ($('li-logo-url') && $('li-logo-url').value !== state.liLogo) $('li-logo-url').value = state.liLogo || '';
  if ($('li-cover-url') && $('li-cover-url').value !== state.liCover) $('li-cover-url').value = state.liCover || '';

  const logoBox = $('li-logo-preview');
  if (logoBox) {
    logoBox.innerHTML = state.liLogo
      ? `<img src="${esc(resolveImgSrc(state.liLogo))}" alt="Company Logo" />`
      : `<span class="muted">Logo</span>`;
  }
  const coverBox = $('li-cover-preview');
  if (coverBox) {
    coverBox.innerHTML = state.liCover
      ? `<img src="${esc(resolveImgSrc(state.liCover))}" alt="Cover" />`
      : `<span class="muted">Optional cover photo (company logo shows automatically)</span>`;
  }
  renderLinkedInLivePreview();
}

function renderLinkedInLivePreview() {
  const host = $('li-live-preview-body');
  if (!host) return;
  const mode = state.liPreviewMode || 'card';
  document.querySelectorAll('[data-li-prev-mode]').forEach((b) => b.classList.toggle('is-active', b.dataset.liPrevMode === mode));

  const j = buildPreviewSnapshotFromLinkedIn();
  const l = j._defaultLang || 'fr';
  host.setAttribute('dir', l === 'ar' ? 'rtl' : 'ltr');

  const avatarHtml = j.logo
    ? `<div class="prev-avatar"><img src="${esc(resolveImgSrc(j.logo))}" alt="" /></div>`
    : `<div class="prev-avatar" style="background:#0A66C2">${esc(j.organizationShort || 'LI')}</div>`;

  const coverHtml = j.image
    ? `<div class="prev-cover-wrap"><img src="${esc(resolveImgSrc(j.image))}" alt="" /></div>`
    : '';

  if (mode === 'card') {
    host.innerHTML = `
      <div class="prev-card">
        ${coverHtml}
        <div class="prev-body">
          <div class="prev-org-row">
            ${avatarHtml}
            <div>
              <div style="font-weight:700;font-size:13.5px;">${esc(j.organization)}</div>
              <div class="muted" style="font-size:11.5px;">Visago · LinkedIn · ${esc(j.publishedAt)}</div>
            </div>
          </div>
          <div class="prev-title">${esc(loc(j.title, l))}</div>
          <p class="prev-summary">${esc(loc(j.summary, l) || loc(j.body, l).slice(0, 180))}</p>
          <div class="btn-row-wrap">
            <span class="badge badge-blue">${esc(loc(j.contract, l))}</span>
            ${j.visaSponsored ? `<span class="badge badge-live">Visa Sponsored</span>` : ''}
            ${j.urgent ? `<span class="badge badge-rose">Urgent</span>` : ''}
          </div>
          <div class="muted" style="font-size:12px;">📍 ${esc(loc(j.location, l))} · 💼 ${esc(loc(j.compensation, l))}</div>
          <div style="display:flex;justify-content:space-between;align-items:center;padding-top:8px;border-top:1px solid var(--border);margin-top:4px;">
            <span class="muted" style="font-size:11.5px;">${/linkedin\.com\//i.test(j.sourceUrl) ? '💼 LinkedIn Apply' : '🌐 Direct External Apply'}</span>
            <span class="btn btn-primary btn-xs">View Full Page →</span>
          </div>
        </div>
      </div>
    `;
    return;
  }

  const bodyHtml = renderSafeRichPreview(loc(j.body, l));
  host.innerHTML = `
    <div class="prev-card" style="max-height:540px;overflow-y:auto;">
      ${coverHtml}
      <div class="prev-body" style="gap:10px;">
        <div class="prev-org-row">
          ${avatarHtml}
          <div>
            <div style="font-weight:700;font-size:13.5px;">${esc(j.organization)}</div>
            <div class="muted" style="font-size:11.5px;">📍 ${esc(loc(j.location, l))} · ${esc(loc(j.contract, l))}</div>
          </div>
        </div>
        <div class="prev-title" style="font-size:1.1rem;">${esc(loc(j.title, l))}</div>
        <div class="drawer-preview-box" style="max-height:290px;overflow-y:auto;">${bodyHtml}</div>
        <div class="btn btn-primary btn-full btn-sm">Apply Now ↗</div>
      </div>
    </div>
  `;
}

async function runLinkedInAiPolish() {
  const key = localStorage.getItem(STORAGE.geminiKey) || '';
  if (!key) {
    const entered = prompt('Paste your free Google Gemini API key (stored ONLY in this browser):');
    if (!entered || !entered.trim()) return;
    localStorage.setItem(STORAGE.geminiKey, entered.trim());
    if ($('li-opt-ai')) $('li-opt-ai').checked = true;
  }
  const activeKey = localStorage.getItem(STORAGE.geminiKey);
  if (!activeKey || !state.liScraped) return;

  const btn = $('btn-li-ai');
  btn.disabled = true;
  btn.textContent = '✨ Rewriting...';
  setSyncStatus('AI polishing LinkedIn post in 4 languages...', true);
  try {
    const ai = await aiRewriteJobWithGemini(activeKey, {
      ...state.liScraped,
      title: $('li-title').value.trim(),
      organization: $('li-org').value.trim(),
      location: $('li-location').value.trim(),
      rawScrapedText: $('li-description').value.trim(),
    });
    state.liAi4Lang = ai;
    const l = state.liScraped.detectedLang || 'fr';
    const pick = (f) => (f && typeof f === 'object' ? f[l] || f.fr || f.en || f.ar || '' : f || '');
    const pickArr = (f) => (f && typeof f === 'object' ? f[l] || f.fr || f.en || f.ar || [] : []);
    if (ai.category) $('li-category').value = ai.category;
    if (pick(ai.title)) $('li-title').value = pick(ai.title);
    if (pick(ai.summary)) $('li-summary').value = pick(ai.summary);
    if (pickArr(ai.missions).length) $('li-missions').value = pickArr(ai.missions).join('\n');
    if (pickArr(ai.requirements).length) $('li-requirements').value = pickArr(ai.requirements).join('\n');
    renderLinkedInMediaAndPreview();
    showToast('✨ AI Pro Polish complete in AR, FR, EN & ES!');
  } catch (err) {
    showToast(`AI Polish error: ${err.message}`, 4500);
  } finally {
    btn.disabled = false;
    btn.textContent = '✨ AI Rewrite';
    setSyncStatus(state.mode === 'local' ? 'Local Mode' : 'Live Synced');
  }
}

async function buildJobFromLinkedIn() {
  const ex = state.liScraped || {};
  const srcLang = ex.detectedLang || 'fr';
  const autoTranslate = $('li-opt-translate').checked;
  const saveLogo = $('li-opt-save-logo').checked;

  let logoPath = state.liLogo;
  let coverPath = state.liCover;
  if (saveLogo) {
    if (logoPath && /^https?:\/\//i.test(logoPath)) {
      try {
        logoPath = await downloadRemoteImg(logoPath, 'li-logo');
      } catch {}
    }
    if (coverPath && /^https?:\/\//i.test(coverPath)) {
      try {
        coverPath = await downloadRemoteImg(coverPath, 'li-cover');
      } catch {}
    }
  }

  const org = $('li-org').value.trim() || ex.organization || 'Company';
  const cat = $('li-category').value || ex.category || 'private';
  const sectorGroup =
    cat === 'public' ? 'public' : cat === 'international' ? 'international' : cat === 'internship' ? 'internship' : 'private';

  const fields = {
    title: $('li-title').value.trim() || 'LinkedIn Job Offer',
    location: $('li-location').value.trim() || 'Morocco',
    compensation: $('li-compensation').value.trim() || 'Competitive',
    contract: $('li-contract').value.trim() || 'Full-time / CDI',
    diploma: $('li-diploma').value.trim() || 'Bac+3',
    summary: $('li-summary').value.trim() || $('li-description').value.trim().slice(0, 220),
    body: $('li-description').value.trim(),
    missions: $('li-missions').value.split('\n').map((s) => s.trim()).filter(Boolean),
    requirements: $('li-requirements').value.split('\n').map((s) => s.trim()).filter(Boolean),
    benefits: [],
  };

  const byLang = { [srcLang]: fields };
  if (autoTranslate) {
    setSyncStatus('Translating LinkedIn offer to AR / FR / EN / ES...', true);
    await Promise.all(
      LANGS.filter((l) => l !== srcLang).map(async (target) => {
        try {
          const tr = await api('/api/translate', { method: 'POST', body: { source: srcLang, target, fields } });
          byLang[target] = tr.translated || fields;
        } catch {
          byLang[target] = fields;
        }
      })
    );
  } else {
    for (const l of LANGS) byLang[l] = fields;
  }

  const pickLang = (k) => ({ ar: byLang.ar[k], fr: byLang.fr[k], en: byLang.en[k], es: byLang.es[k] });
  const applyUrl = $('li-apply-url').value.trim() || ex.sourceUrl || ex.linkedInUrl || '';

  return {
    id: '',
    status: 'published',
    sourceUrl: applyUrl,
    sourceTag: 'Visago · LinkedIn',
    category: cat,
    sectorGroup,
    organization: org,
    organizationShort: (ex.organizationShort || org.replace(/[^A-Za-z0-9]/g, '').slice(0, 2) || 'LI').slice(0, 4).toUpperCase(),
    brandHue: '#0A66C2',
    image: coverPath || '',
    logo: logoPath || '',
    locationKey: ex.locationKey || 'casablanca',
    location: pickLang('location'),
    contractKey: ex.contractKey || 'cdi',
    contract: pickLang('contract'),
    diplomaKey: ex.diplomaKey || 'bac+3',
    diploma: pickLang('diploma'),
    positions: Math.max(1, Number($('li-positions').value) || 1),
    visaSponsored: $('li-visa').checked,
    urgent: $('li-urgent').checked,
    featured: $('li-featured').checked,
    publishedAt: todayIso(),
    deadline: $('li-deadline').value.trim(),
    compensation: pickLang('compensation'),
    title: pickLang('title'),
    summary: pickLang('summary'),
    body: pickLang('body'),
    missions: pickLang('missions'),
    requirements: pickLang('requirements'),
    benefits: pickLang('benefits'),
    customSections: [],
    gallery: [],
    coverTemplate: {
      preset: $('li-tpl-preset')?.value || 'inherit',
      gradient: $('li-tpl-grad')?.value || 'navy',
      titleOverride: emptyLocalized(),
      kicker: emptyLocalized(),
      showOrg: true,
      showBrandMark: true,
      align: 'start',
    },
  };
}

// ============================================================================
// VIEW 2C: DEDICATED INDEED.COM 6-FIELD SCRAPER
// ============================================================================

function setIndeedMode(mode) {
  const m = mode || 'link';
  document.querySelectorAll('[data-ind-mode]').forEach((b) => b.classList.toggle('is-active', b.dataset.indMode === m));
  if ($('ind-link-form')) $('ind-link-form').hidden = m !== 'link';
  if ($('ind-text-form')) $('ind-text-form').hidden = m !== 'text';
}

function updateIndeedApplyBadge() {
  const u = ($('ind-apply-url')?.value || '').trim();
  const badge = $('ind-apply-badge');
  const testLink = $('ind-apply-test');
  if (testLink) testLink.href = u || '#';
  if (!badge) return;
  if (u && !isIndeedUrl(u)) {
    badge.className = 'badge badge-live';
    badge.textContent = '🌐 External Employer Apply Link';
  } else {
    badge.className = 'badge badge-blue';
    badge.textContent = '🟦 Indeed Link (or paste external URL)';
  }
}

function populateIndeedForm(ex) {
  state.indScraped = ex;
  state.indAi4Lang = null;
  state.indLogo = ex.selectedLogo || ex.logo || '';
  state.indCover = ex.selectedCover || '';

  $('ind-signals-bar').innerHTML = (ex.signals || []).map((s) => `<span class="badge badge-live">${esc(s)}</span>`).join('');
  $('ind-source-meta').textContent = ex.indeedUrl ? `Indeed Job: ${ex.indeedUrl}` : 'Captured from Indeed';

  $('ind-org').value = ex.organization || '';
  $('ind-title').value = ex.title || '';
  $('ind-location').value = ex.location || '';
  $('ind-apply-url').value = ex.sourceUrl || ex.indeedUrl || '';
  $('ind-category').value = ex.category || 'private';
  $('ind-contract').value = ex.contract || 'CDI / Full-Time';
  $('ind-diploma').value = ex.diploma || 'Bac+3';
  $('ind-compensation').value = ex.compensation || '';
  $('ind-deadline').value = ex.deadline || '';
  $('ind-positions').value = ex.positions || 1;
  $('ind-visa').checked = Boolean(ex.visaSponsored);
  $('ind-urgent').checked = false;
  $('ind-featured').checked = false;
  $('ind-description').value = ex.fullDescription || ex.body || '';
  $('ind-summary').value = ex.summary || '';
  $('ind-missions').value = (ex.missions || []).join('\n');
  $('ind-requirements').value = (ex.requirements || []).join('\n');

  updateIndeedApplyBadge();
  renderIndeedMediaAndPreview();
  $('ind-result-panel').hidden = false;
  $('ind-result-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function runIndeedLinkScrape(rawUrl) {
  const btn = $('btn-ind-fetch');
  btn.disabled = true;
  btn.textContent = 'Extracting 6 fields...';
  setSyncStatus('Extracting Indeed job offer...', true);
  try {
    const ex = await scrapeIndeedJobDirect(rawUrl);
    populateIndeedForm(ex);
    const geminiKey = localStorage.getItem(STORAGE.geminiKey) || '';
    if ($('ind-opt-ai')?.checked && geminiKey) {
      await runIndeedAiPolish();
    } else {
      showToast('🟦 Indeed offer extracted (all 6 fields ready)!');
    }
  } catch (err) {
    // If Indeed showed Cloudflare verification, pre-fill the URL in Paste Indeed Text tab for instant fallback!
    if ($('ind-paste-url')) $('ind-paste-url').value = rawUrl;
    showToast(err.message, 6500);
  } finally {
    btn.disabled = false;
    btn.textContent = '🟦 Extract 6 Fields →';
    setSyncStatus(state.mode === 'local' ? 'Local Mode' : 'Live Synced');
  }
}

function checkPendingIndeedBookmarklet() {
  const hash = window.location.hash || '';
  if (!hash.startsWith('#ind-import=')) return;
  try {
    const encoded = decodeURIComponent(hash.slice('#ind-import='.length));
    const jsonStr = decodeURIComponent(escape(atob(encoded)));
    const payload = JSON.parse(jsonStr);
    history.replaceState(null, '', window.location.pathname + window.location.search);
    const ex = buildIndeedExtractedFromBookmarklet(payload);
    switchView('indeed');
    setIndeedMode('link');
    $('ind-job-url').value = ex.indeedUrl || ex.sourceUrl || '';
    populateIndeedForm(ex);
    showToast('📌 Captured all 6 fields directly from your Chrome tab!', 4500);
  } catch (err) {
    showToast(`Could not read Chrome bookmarklet payload: ${err.message}`, 4500);
  }
}

function buildPreviewSnapshotFromIndeed() {
  const ex = state.indScraped || {};
  const lang = ex.detectedLang || 'fr';
  const ai = state.indAi4Lang;
  const wrap = (val, aiField) => {
    if (ai && ai[aiField]) {
      const locObj = ensureLocalized(ai[aiField]);
      if (val) locObj[lang] = val;
      return locObj;
    }
    return { ar: val, fr: val, en: val, es: val };
  };
  const wrapArr = (arr, aiField) => {
    if (ai && ai[aiField]) {
      const locObj = ensureLocalizedList(ai[aiField]);
      if (arr.length) locObj[lang] = arr;
      return locObj;
    }
    return { ar: arr, fr: arr, en: arr, es: arr };
  };
  const org = $('ind-org').value.trim() || ex.organization || 'Employer';
  return {
    id: '',
    status: 'published',
    organization: org,
    organizationShort: (ex.organizationShort || org.replace(/[^A-Za-z0-9]/g, '').slice(0, 2) || 'IN').slice(0, 4).toUpperCase(),
    brandHue: '#2164F3',
    sourceTag: 'Visago · Indeed',
    sourceUrl: $('ind-apply-url').value.trim() || ex.sourceUrl || '#',
    image: state.indCover || '',
    logo: state.indLogo || '',
    category: $('ind-category').value || 'private',
    positions: Number($('ind-positions').value) || 1,
    visaSponsored: $('ind-visa').checked,
    urgent: $('ind-urgent').checked,
    featured: $('ind-featured').checked,
    publishedAt: todayIso(),
    deadline: $('ind-deadline').value.trim(),
    title: wrap($('ind-title').value.trim() || 'Indeed Job Offer', 'title'),
    location: wrap($('ind-location').value.trim() || 'Morocco', 'location'),
    compensation: wrap($('ind-compensation').value.trim() || 'Competitive', 'compensation'),
    contract: wrap($('ind-contract').value.trim() || 'CDI / Full-Time', 'contract'),
    diploma: wrap($('ind-diploma').value.trim() || 'Bac+3', 'diploma'),
    summary: wrap($('ind-summary').value.trim(), 'summary'),
    body: wrap($('ind-description').value.trim(), 'body'),
    missions: wrapArr($('ind-missions').value.split('\n').map((s) => s.trim()).filter(Boolean), 'missions'),
    requirements: wrapArr($('ind-requirements').value.split('\n').map((s) => s.trim()).filter(Boolean), 'requirements'),
    benefits: { ar: [], fr: [], en: [], es: [] },
    customSections: [],
    gallery: [],
    coverTemplate: {
      preset: $('ind-tpl-preset')?.value || 'inherit',
      gradient: $('ind-tpl-grad')?.value || 'navy',
      titleOverride: emptyLocalized(),
      kicker: emptyLocalized(),
      showOrg: true,
      showBrandMark: true,
      align: 'start',
    },
    _defaultLang: lang,
  };
}

function renderIndeedMediaAndPreview() {
  if ($('ind-logo-url') && $('ind-logo-url').value !== state.indLogo) $('ind-logo-url').value = state.indLogo || '';
  if ($('ind-cover-url') && $('ind-cover-url').value !== state.indCover) $('ind-cover-url').value = state.indCover || '';

  const logoBox = $('ind-logo-preview');
  if (logoBox) {
    logoBox.innerHTML = state.indLogo
      ? `<img src="${esc(resolveImgSrc(state.indLogo))}" alt="Company Logo" />`
      : `<span class="muted">Logo</span>`;
  }
  const coverBox = $('ind-cover-preview');
  if (coverBox) {
    coverBox.innerHTML = state.indCover
      ? `<img src="${esc(resolveImgSrc(state.indCover))}" alt="Cover" />`
      : `<span class="muted">Optional cover photo (company logo shows automatically)</span>`;
  }
  renderIndeedLivePreview();
}

function renderIndeedLivePreview() {
  const host = $('ind-live-preview-body');
  if (!host) return;
  const mode = state.indPreviewMode || 'card';
  document.querySelectorAll('[data-ind-prev-mode]').forEach((b) => b.classList.toggle('is-active', b.dataset.indPrevMode === mode));

  const j = buildPreviewSnapshotFromIndeed();
  const l = j._defaultLang || 'fr';
  host.setAttribute('dir', l === 'ar' ? 'rtl' : 'ltr');

  const avatarHtml = j.logo
    ? `<div class="prev-avatar"><img src="${esc(resolveImgSrc(j.logo))}" alt="" /></div>`
    : `<div class="prev-avatar" style="background:#2164F3">${esc(j.organizationShort || 'IN')}</div>`;

  const coverHtml = j.image
    ? `<div class="prev-cover-wrap"><img src="${esc(resolveImgSrc(j.image))}" alt="" /></div>`
    : '';

  if (mode === 'card') {
    host.innerHTML = `
      <div class="prev-card">
        ${coverHtml}
        <div class="prev-body">
          <div class="prev-org-row">
            ${avatarHtml}
            <div>
              <div style="font-weight:700;font-size:13.5px;">${esc(j.organization)}</div>
              <div class="muted" style="font-size:11.5px;">Visago · Indeed · ${esc(j.publishedAt)}</div>
            </div>
          </div>
          <div class="prev-title">${esc(loc(j.title, l))}</div>
          <p class="prev-summary">${esc(loc(j.summary, l) || loc(j.body, l).slice(0, 180))}</p>
          <div class="btn-row-wrap">
            <span class="badge badge-blue">${esc(loc(j.contract, l))}</span>
            ${j.visaSponsored ? `<span class="badge badge-live">Visa Sponsored</span>` : ''}
            ${j.urgent ? `<span class="badge badge-rose">Urgent</span>` : ''}
          </div>
          <div class="muted" style="font-size:12px;">📍 ${esc(loc(j.location, l))} · 💼 ${esc(loc(j.compensation, l))}</div>
          <div style="display:flex;justify-content:space-between;align-items:center;padding-top:8px;border-top:1px solid var(--border);margin-top:4px;">
            <span class="muted" style="font-size:11.5px;">${isIndeedUrl(j.sourceUrl) ? '🟦 Indeed Apply' : '🌐 Direct External Apply'}</span>
            <span class="btn btn-primary btn-xs">View Full Page →</span>
          </div>
        </div>
      </div>
    `;
    return;
  }

  const bodyHtml = renderSafeRichPreview(loc(j.body, l));
  host.innerHTML = `
    <div class="prev-card" style="max-height:540px;overflow-y:auto;">
      ${coverHtml}
      <div class="prev-body" style="gap:10px;">
        <div class="prev-org-row">
          ${avatarHtml}
          <div>
            <div style="font-weight:700;font-size:13.5px;">${esc(j.organization)}</div>
            <div class="muted" style="font-size:11.5px;">📍 ${esc(loc(j.location, l))} · ${esc(loc(j.contract, l))}</div>
          </div>
        </div>
        <div class="prev-title" style="font-size:1.1rem;">${esc(loc(j.title, l))}</div>
        <div class="drawer-preview-box" style="max-height:290px;overflow-y:auto;">${bodyHtml}</div>
        <div class="btn btn-primary btn-full btn-sm">Apply Now ↗</div>
      </div>
    </div>
  `;
}

async function runIndeedAiPolish() {
  const key = localStorage.getItem(STORAGE.geminiKey) || '';
  if (!key) {
    const entered = prompt('Paste your free Google Gemini API key (stored ONLY in this browser):');
    if (!entered || !entered.trim()) return;
    localStorage.setItem(STORAGE.geminiKey, entered.trim());
    if ($('ind-opt-ai')) $('ind-opt-ai').checked = true;
  }
  const activeKey = localStorage.getItem(STORAGE.geminiKey);
  if (!activeKey || !state.indScraped) return;

  const btn = $('btn-ind-ai');
  btn.disabled = true;
  btn.textContent = '✨ Rewriting...';
  setSyncStatus('AI polishing Indeed post in 4 languages...', true);
  try {
    const ai = await aiRewriteJobWithGemini(activeKey, {
      ...state.indScraped,
      title: $('ind-title').value.trim(),
      organization: $('ind-org').value.trim(),
      location: $('ind-location').value.trim(),
      rawScrapedText: $('ind-description').value.trim(),
    });
    state.indAi4Lang = ai;
    const l = state.indScraped.detectedLang || 'fr';
    const pick = (f) => (f && typeof f === 'object' ? f[l] || f.fr || f.en || f.ar || '' : f || '');
    const pickArr = (f) => (f && typeof f === 'object' ? f[l] || f.fr || f.en || f.ar || [] : []);
    if (ai.category) $('ind-category').value = ai.category;
    if (pick(ai.title)) $('ind-title').value = pick(ai.title);
    if (pick(ai.summary)) $('ind-summary').value = pick(ai.summary);
    if (pickArr(ai.missions).length) $('ind-missions').value = pickArr(ai.missions).join('\n');
    if (pickArr(ai.requirements).length) $('ind-requirements').value = pickArr(ai.requirements).join('\n');
    renderIndeedMediaAndPreview();
    showToast('✨ AI Pro Polish complete in AR, FR, EN & ES!');
  } catch (err) {
    showToast(`AI Polish error: ${err.message}`, 4500);
  } finally {
    btn.disabled = false;
    btn.textContent = '✨ AI Rewrite';
    setSyncStatus(state.mode === 'local' ? 'Local Mode' : 'Live Synced');
  }
}

async function buildJobFromIndeed() {
  const ex = state.indScraped || {};
  const srcLang = ex.detectedLang || 'fr';
  const autoTranslate = $('ind-opt-translate').checked;
  const saveLogo = $('ind-opt-save-logo').checked;

  let logoPath = state.indLogo;
  let coverPath = state.indCover;
  if (saveLogo) {
    if (logoPath && /^https?:\/\//i.test(logoPath)) {
      try {
        logoPath = await downloadRemoteImg(logoPath, 'ind-logo');
      } catch {}
    }
    if (coverPath && /^https?:\/\//i.test(coverPath)) {
      try {
        coverPath = await downloadRemoteImg(coverPath, 'ind-cover');
      } catch {}
    }
  }

  const org = $('ind-org').value.trim() || ex.organization || 'Employer';
  const cat = $('ind-category').value || ex.category || 'private';
  const sectorGroup =
    cat === 'public' ? 'public' : cat === 'international' ? 'international' : cat === 'internship' ? 'internship' : 'private';

  const fields = {
    title: $('ind-title').value.trim() || 'Indeed Job Offer',
    location: $('ind-location').value.trim() || 'Morocco',
    compensation: $('ind-compensation').value.trim() || 'Competitive',
    contract: $('ind-contract').value.trim() || 'CDI / Full-Time',
    diploma: $('ind-diploma').value.trim() || 'Bac+3',
    summary: $('ind-summary').value.trim() || $('ind-description').value.trim().slice(0, 220),
    body: $('ind-description').value.trim(),
    missions: $('ind-missions').value.split('\n').map((s) => s.trim()).filter(Boolean),
    requirements: $('ind-requirements').value.split('\n').map((s) => s.trim()).filter(Boolean),
    benefits: [],
  };

  const byLang = { [srcLang]: fields };
  if (autoTranslate) {
    setSyncStatus('Translating Indeed offer to AR / FR / EN / ES...', true);
    await Promise.all(
      LANGS.filter((l) => l !== srcLang).map(async (target) => {
        try {
          const tr = await api('/api/translate', { method: 'POST', body: { source: srcLang, target, fields } });
          byLang[target] = tr.translated || fields;
        } catch {
          byLang[target] = fields;
        }
      })
    );
  } else {
    for (const l of LANGS) byLang[l] = fields;
  }

  const pickLang = (k) => ({ ar: byLang.ar[k], fr: byLang.fr[k], en: byLang.en[k], es: byLang.es[k] });
  const applyUrl = $('ind-apply-url').value.trim() || ex.sourceUrl || ex.indeedUrl || '';

  return {
    id: '',
    status: 'published',
    sourceUrl: applyUrl,
    sourceTag: 'Visago · Indeed',
    category: cat,
    sectorGroup,
    organization: org,
    organizationShort: (ex.organizationShort || org.replace(/[^A-Za-z0-9]/g, '').slice(0, 2) || 'IN').slice(0, 4).toUpperCase(),
    brandHue: '#2164F3',
    image: coverPath || '',
    logo: logoPath || '',
    locationKey: ex.locationKey || 'casablanca',
    location: pickLang('location'),
    contractKey: ex.contractKey || 'cdi',
    contract: pickLang('contract'),
    diplomaKey: ex.diplomaKey || 'bac+3',
    diploma: pickLang('diploma'),
    positions: Math.max(1, Number($('ind-positions').value) || 1),
    visaSponsored: $('ind-visa').checked,
    urgent: $('ind-urgent').checked,
    featured: $('ind-featured').checked,
    publishedAt: todayIso(),
    deadline: $('ind-deadline').value.trim(),
    compensation: pickLang('compensation'),
    title: pickLang('title'),
    summary: pickLang('summary'),
    body: pickLang('body'),
    missions: pickLang('missions'),
    requirements: pickLang('requirements'),
    benefits: pickLang('benefits'),
    customSections: [],
    gallery: [],
    coverTemplate: {
      preset: $('ind-tpl-preset')?.value || 'inherit',
      gradient: $('ind-tpl-grad')?.value || 'navy',
      titleOverride: emptyLocalized(),
      kicker: emptyLocalized(),
      showOrg: true,
      showBrandMark: true,
      align: 'start',
    },
  };
}

async function init() {
  applyTheme(localStorage.getItem(STORAGE.theme) || 'light');
  bindEvents();

  const savedApiUrl = localStorage.getItem(STORAGE.apiUrl) || (await preloadPublicApiUrl());
  if (savedApiUrl) $('login-api-url').value = savedApiUrl;

  const isLocal = await detectLocalServer();
  if (isLocal) {
    $('auth-local-banner').hidden = false;
  }

  const savedDirectRepo = localStorage.getItem(STORAGE.directRepo);
  const savedDirectBranch = localStorage.getItem(STORAGE.directBranch);
  const savedDirectToken = localStorage.getItem(STORAGE.directToken) || sessionStorage.getItem(STORAGE.directToken);
  if (savedDirectRepo) $('direct-repo').value = savedDirectRepo;
  if (savedDirectBranch) $('direct-branch').value = savedDirectBranch;

  const savedMode = localStorage.getItem(STORAGE.mode);
  const savedToken = localStorage.getItem(STORAGE.token);

  if (savedMode === 'direct' && savedDirectToken && (savedDirectRepo || 'dimaannonce10-alt/visago').includes('/')) {
    const [owner, repo] = (savedDirectRepo || 'dimaannonce10-alt/visago').split('/');
    state.mode = 'direct';
    state.directCfg = { owner, repo, branch: savedDirectBranch || 'main', token: savedDirectToken };
    try {
      await verifyDirectGitHub(state.directCfg);
      showAdminShell();
      await refreshState();
      return;
    } catch {
      localStorage.removeItem(STORAGE.directToken);
      sessionStorage.removeItem(STORAGE.directToken);
    }
  }

  if (savedMode === 'local' && isLocal) {
    state.mode = 'local';
    showAdminShell();
    await refreshState();
    return;
  }

  if (savedMode === 'worker' && savedApiUrl && savedToken) {
    state.mode = 'worker';
    state.apiBase = savedApiUrl;
    state.token = savedToken;
    try {
      await api('/api/auth/verify');
      showAdminShell();
      await refreshState();
      return;
    } catch {
      localStorage.removeItem(STORAGE.token);
    }
  }

  showAuthScreen();
}

init();
