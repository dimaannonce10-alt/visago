import {
  SUPPORTED_LOCALES,
  LOCALE_META,
  detectInitialLocale,
  t,
  tPlural,
  formatNumber,
  formatCurrency,
  formatCivilDate,
  formatRelativeDays,
} from './i18n.js';
import { calculateMoroccoPayroll } from './calculator.js';
import { pt } from './pages-i18n.js';

const STORAGE_KEYS = {
  locale: 'visago_locale_v2',
  theme: 'visago_theme',
  saved: 'visago_saved_jobs',
  notes: 'visago_job_notes',
};

const CATEGORIES = [
  { id: 'all', labelKey: 'board.filter.all' },
  { id: 'international', labelKey: 'board.filter.international' },
  { id: 'public', labelKey: 'board.filter.public' },
  { id: 'private', labelKey: 'board.filter.private' },
  { id: 'internship', labelKey: 'board.filter.internship' },
  { id: 'banking', labelKey: 'board.filter.banking' },
  { id: 'tech', labelKey: 'board.filter.tech' },
  { id: 'healthcare', labelKey: 'board.filter.healthcare' },
];

const QUICK_SEARCH_TERMS = {
  ar: ['كندا', 'مهندس', 'الصحة', 'PFE', 'لوكسمبورغ', 'OCP'],
  en: ['Canada LMIA', 'Engineer', 'Ministry of Health', 'Stage PFE', 'Luxembourg', 'OCP'],
  fr: ['Canada EIMT', 'Ingénieur', 'Santé', 'Stage PFE', 'Luxembourg', 'OCP'],
  es: ['Canadá LMIA', 'Ingeniero', 'Salud', 'Prácticas PFE', 'Luxemburgo', 'OCP'],
};

const SECTOR_CARDS = [
  {
    id: 'international',
    img: 'assets/images/sector-international.jpg',
    titleKey: 'sectors.international.title',
    descKey: 'sectors.international.desc',
  },
  {
    id: 'public',
    img: 'assets/images/sector-public.jpg',
    titleKey: 'sectors.public.title',
    descKey: 'sectors.public.desc',
  },
  {
    id: 'tech',
    img: 'assets/images/sector-tech.jpg',
    titleKey: 'sectors.tech.title',
    descKey: 'sectors.tech.desc',
  },
  {
    id: 'healthcare',
    img: 'assets/images/sector-healthcare.jpg',
    titleKey: 'sectors.healthcare.title',
    descKey: 'sectors.healthcare.desc',
  },
];

const state = {
  locale: detectInitialLocale(),
  theme: window.localStorage.getItem(STORAGE_KEYS.theme) || 'light',
  jobs: [],
  meta: { lastSynced: '2026-11-29', source: 'Visago Career Network' },
  siteConfig: null,
  filters: {
    query: '',
    location: 'all',
    category: 'all',
    contract: 'all',
    diploma: 'all',
    visaOnly: false,
    sort: 'newest',
  },
  savedIds: loadJson(STORAGE_KEYS.saved, []),
  notes: loadJson(STORAGE_KEYS.notes, {}),
  activeJobId: null,
  savedDrawerOpen: false,
  applyModalOpen: false,
  checklistState: [false, false, false, false],
  calc: {
    grossMonthly: 12000,
    dependents: 0,
    mode: 'private',
  },
};

function loadJson(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function safeHref(url) {
  const s = String(url ?? '').trim();
  if (!s) return '';
  if (/^(https?:\/\/|mailto:|tel:|\/|\.\/)/i.test(s)) return s;
  return '';
}

function formatInlineRich(text) {
  let out = escapeHtml(text);
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, href) => {
    const clean = safeHref(href.replaceAll('&amp;', '&'));
    if (!clean) return label;
    return `<a href="${escapeHtml(clean)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  });
  return out;
}

function renderSafeRichText(raw) {
  if (!raw || !String(raw).trim()) return '';
  const lines = String(raw).split(/\r?\n/);
  const blocks = [];
  let listItems = [];

  const flushList = () => {
    if (listItems.length) {
      blocks.push(`<ul>${listItems.map((li) => `<li>${formatInlineRich(li)}</li>`).join('')}</ul>`);
      listItems = [];
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushList();
      continue;
    }
    if (/^[-*•]\s+/.test(line)) {
      listItems.push(line.replace(/^[-*•]\s+/, ''));
      continue;
    }
    flushList();
    if (line.startsWith('### ')) {
      blocks.push(`<h5>${formatInlineRich(line.slice(4))}</h5>`);
    } else if (line.startsWith('## ')) {
      blocks.push(`<h4>${formatInlineRich(line.slice(3))}</h4>`);
    } else if (line.startsWith('> ')) {
      blocks.push(`<blockquote>${formatInlineRich(line.slice(2))}</blockquote>`);
    } else {
      blocks.push(`<p>${formatInlineRich(line)}</p>`);
    }
  }
  flushList();
  return blocks.join('');
}

function getVisibleJobs() {
  return state.jobs.filter((job) => !job.status || job.status === 'published');
}

function resolveCoverTemplate(job) {
  const def = state.siteConfig?.defaultCoverTemplate || {
    preset: 'gradient-bottom',
    gradient: 'navy',
    showOrg: true,
    showBrandMark: true,
    align: 'start',
  };
  const tpl = job.coverTemplate;
  if (!tpl || !tpl.preset || tpl.preset === 'inherit') {
    return {
      preset: def.preset || 'none',
      gradient: tpl?.gradient || def.gradient || 'navy',
      titleOverride: tpl?.titleOverride || null,
      kicker: tpl?.kicker || null,
      showOrg: tpl?.showOrg ?? def.showOrg ?? true,
      showBrandMark: tpl?.showBrandMark ?? def.showBrandMark ?? true,
      align: tpl?.align || def.align || 'start',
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

function renderCoverMedia(job, variant = 'card') {
  if (!job.image) return '';
  const tpl = resolveCoverTemplate(job);
  const baseClass = variant === 'drawer' ? 'job-drawer-cover' : 'job-card-cover';
  const altText = loc(job.title) || job.organization || 'Visago';

  if (!tpl.preset || tpl.preset === 'none') {
    return `<div class="${baseClass}"><img src="${escapeHtml(job.image)}" alt="${escapeHtml(altText)}" loading="${variant === 'card' ? 'lazy' : 'eager'}" /></div>`;
  }

  const validPresets = new Set(['gradient-bottom', 'visago-brand', 'editorial-split', 'glass-card', 'urgent-breaking']);
  const preset = validPresets.has(tpl.preset) ? tpl.preset : 'gradient-bottom';
  const validGrads = new Set(['navy', 'cobalt', 'emerald', 'sunset', 'royal', 'obsidian']);
  const grad = validGrads.has(tpl.gradient) ? tpl.gradient : 'navy';
  const alignClass = tpl.align === 'center' ? ' cover-tpl--align-center' : '';

  const overlayTitle = loc(tpl.titleOverride) || loc(job.title);
  const kickerText = loc(tpl.kicker) || loc(job.customBadge) || loc(job.contract);
  const brandName = state.siteConfig?.brandName || 'Visago';

  return `
    <div class="${baseClass} ${baseClass}--tpl">
      <img src="${escapeHtml(job.image)}" alt="${escapeHtml(altText)}" loading="${variant === 'card' ? 'lazy' : 'eager'}" />
      <div class="cover-tpl-overlay cover-tpl--${preset} cover-tpl--grad-${grad}${alignClass}">
        <div class="cover-tpl-top">
          ${kickerText ? `<span class="cover-tpl-kicker">${escapeHtml(kickerText)}</span>` : '<span></span>'}
          ${tpl.showBrandMark ? `<span class="cover-tpl-brand">${escapeHtml(brandName)}</span>` : ''}
        </div>
        <div class="cover-tpl-bottom">
          ${overlayTitle ? `<div class="cover-tpl-title">${escapeHtml(overlayTitle)}</div>` : ''}
          ${tpl.showOrg && job.organization ? `<div class="cover-tpl-org">${escapeHtml(job.organization)}</div>` : ''}
        </div>
      </div>
    </div>
  `;
}

function loc(field) {
  if (!field) return '';
  if (typeof field === 'string') return field;
  return field[state.locale] || field.en || field.fr || '';
}

function matchesCategory(job, category) {
  if (category === 'all') return true;
  if (category === 'international') return job.visaSponsored || job.sectorGroup === 'international' || job.category === 'international';
  if (category === 'public') return job.sectorGroup === 'public' || job.category === 'public';
  if (category === 'private') return job.sectorGroup === 'private' || job.category === 'private';
  if (category === 'internship') return job.sectorGroup === 'internship' || job.category === 'internship' || job.contractKey === 'stage-pfe';
  return job.category === category;
}

function getFilteredJobs() {
  const q = state.filters.query.trim().toLowerCase();
  const filtered = getVisibleJobs().filter((job) => {
    if (!matchesCategory(job, state.filters.category)) return false;
    if (state.filters.visaOnly && !job.visaSponsored) return false;
    if (state.filters.location !== 'all' && job.locationKey !== state.filters.location) return false;
    if (state.filters.contract !== 'all' && job.contractKey !== state.filters.contract) return false;
    if (state.filters.diploma !== 'all' && job.diplomaKey !== state.filters.diploma) return false;

    if (q) {
      const haystack = [
        job.organization,
        job.organizationShort,
        job.sourceTag,
        loc(job.title),
        loc(job.summary),
        loc(job.location),
        loc(job.contract),
        loc(job.diploma),
        job.title.ar,
        job.title.en,
        job.title.fr,
        job.title.es,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  const sorted = [...filtered];
  if (state.filters.sort === 'deadline') {
    sorted.sort((a, b) => {
      if (!a.deadline && !b.deadline) return 0;
      if (!a.deadline) return 1;
      if (!b.deadline) return -1;
      return a.deadline.localeCompare(b.deadline);
    });
  } else if (state.filters.sort === 'positions') {
    sorted.sort((a, b) => (b.positions || 0) - (a.positions || 0));
  } else {
    sorted.sort((a, b) => {
      const featDiff = (b.featured ? 1 : 0) - (a.featured ? 1 : 0);
      if (featDiff !== 0) return featDiff;
      return (b.publishedAt || '').localeCompare(a.publishedAt || '');
    });
  }

  return sorted;
}

function showToast(message) {
  const toastEl = document.getElementById('toast');
  if (!toastEl) return;
  toastEl.textContent = message;
  toastEl.classList.add('is-visible');
  window.clearTimeout(showToast._timer);
  showToast._timer = window.setTimeout(() => {
    toastEl.classList.remove('is-visible');
  }, 2400);
}

function applyTheme() {
  document.documentElement.setAttribute('data-theme', state.theme);
  const icon = document.getElementById('theme-icon');
  if (icon) {
    icon.innerHTML =
      state.theme === 'dark'
        ? '<circle cx="12" cy="12" r="4"></circle><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"></path>'
        : '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"></path>';
  }
}

function applyStaticI18n() {
  const meta = LOCALE_META[state.locale] || LOCALE_META.ar;
  document.documentElement.lang = meta.code;
  document.documentElement.dir = meta.dir;
  document.title = t(state.locale, 'meta.title');
  const metaDesc = document.querySelector('meta[name="description"]');
  if (metaDesc) metaDesc.setAttribute('content', t(state.locale, 'meta.description'));

  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    el.textContent = t(state.locale, key, { year: 2026 });
  });

  document.querySelectorAll('[data-pt]').forEach((el) => {
    const key = el.getAttribute('data-pt');
    el.textContent = pt(state.locale, key);
  });

  document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    const key = el.getAttribute('data-i18n-placeholder');
    el.setAttribute('placeholder', t(state.locale, key));
  });

  document.querySelectorAll('[data-i18n-aria]').forEach((el) => {
    const key = el.getAttribute('data-i18n-aria');
    el.setAttribute('aria-label', t(state.locale, key));
  });

  document.querySelectorAll('.lang-btn').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.dataset.lang === state.locale));
  });

  applySiteConfig();
}

function applySiteConfig() {
  const cfg = state.siteConfig;
  if (!cfg) return;

  // Theme brand colors
  if (cfg.theme?.brandBlue && /^#[0-9a-fA-F]{6}$/.test(cfg.theme.brandBlue)) {
    document.documentElement.style.setProperty('--brand-blue-500', cfg.theme.brandBlue);
    document.documentElement.style.setProperty('--brand-blue-600', cfg.theme.brandBlue);
  }
  if (cfg.theme?.brandNavy && /^#[0-9a-fA-F]{6}$/.test(cfg.theme.brandNavy)) {
    document.documentElement.style.setProperty('--brand-navy-900', cfg.theme.brandNavy);
  }

  // SEO title & description overrides
  const seoTitle = loc(cfg.seo?.title);
  if (seoTitle) document.title = seoTitle;
  const seoDesc = loc(cfg.seo?.description);
  if (seoDesc) {
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) metaDesc.setAttribute('content', seoDesc);
  }

  // Announcement bar
  const existingBar = document.getElementById('site-announcement-bar');
  const annText = cfg.announcement?.enabled ? loc(cfg.announcement.text) : '';
  if (annText) {
    let bar = existingBar;
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'site-announcement-bar';
      document.body.prepend(bar);
    }
    const style = ['emerald', 'amber', 'rose'].includes(cfg.announcement.style)
      ? ` site-announcement-bar--${cfg.announcement.style}`
      : '';
    bar.className = `site-announcement-bar${style}`;
    const cleanLink = safeHref(cfg.announcement.link);
    if (cleanLink) {
      bar.innerHTML = `<a href="${escapeHtml(cleanLink)}" target="_blank" rel="noopener noreferrer">${escapeHtml(annText)}</a>`;
    } else {
      bar.textContent = annText;
    }
  } else if (existingBar) {
    existingBar.remove();
  }

  // Brand name & logos
  if (cfg.brandName) {
    document.querySelectorAll('.brand-name').forEach((el) => {
      el.textContent = cfg.brandName;
    });
  }
  if (cfg.brandLogo) {
    document.querySelectorAll('.brand-logo-wrap img, .hero-logo-badge img').forEach((img) => {
      img.src = cfg.brandLogo;
    });
  }

  // Hero visual image
  if (cfg.heroImage) {
    const heroImg = document.querySelector('.hero-visual-img');
    if (heroImg) heroImg.src = cfg.heroImage;
  }

  // Optional Hero copy overrides
  const heroMap = [
    ['[data-i18n="hero.eyebrow"]', cfg.hero?.eyebrow],
    ['[data-i18n="hero.title.start"]', cfg.hero?.titleStart],
    ['[data-i18n="hero.title.accent"]', cfg.hero?.titleAccent],
    ['[data-i18n="hero.subtitle"]', cfg.hero?.subtitle],
    ['[data-i18n="hero.visual.captionTitle"]', cfg.hero?.captionTitle],
    ['[data-i18n="hero.visual.captionSub"]', cfg.hero?.captionSub],
  ];
  heroMap.forEach(([selector, field]) => {
    const val = loc(field);
    if (val) {
      const el = document.querySelector(selector);
      if (el) el.textContent = val;
    }
  });

  // Section visibility toggles
  const sectorsSec = document.getElementById('sectors');
  if (sectorsSec && cfg.visibility && typeof cfg.visibility.showSectors === 'boolean') {
    sectorsSec.hidden = !cfg.visibility.showSectors;
  }
  const calcSec = document.getElementById('salary-simulator');
  if (calcSec && cfg.visibility && typeof cfg.visibility.showCalculator === 'boolean') {
    calcSec.hidden = !cfg.visibility.showCalculator;
  }
  const quickRow = document.getElementById('quick-tags-list')?.closest('.quick-tags-row');
  if (quickRow && cfg.visibility && typeof cfg.visibility.showQuickSearches === 'boolean') {
    quickRow.hidden = !cfg.visibility.showQuickSearches;
  }

  // Footer tagline & social links
  const footerTagline = loc(cfg.footer?.tagline);
  if (footerTagline) {
    const el = document.querySelector('[data-i18n="footer.tagline"]');
    if (el) el.textContent = footerTagline;
  }
  const footerBrandCol = document.querySelector('.footer-brand-row')?.parentElement;
  if (footerBrandCol) {
    let socialsWrap = footerBrandCol.querySelector('.footer-socials');
    const socials = cfg.footer?.socials || {};
    const socialEntries = [
      ['LinkedIn', socials.linkedin],
      ['Facebook', socials.facebook],
      ['Instagram', socials.instagram],
      ['WhatsApp', socials.whatsapp],
      ['Telegram', socials.telegram],
      ['Email', cfg.footer?.contactEmail ? `mailto:${cfg.footer.contactEmail}` : ''],
    ].filter(([, href]) => safeHref(href));

    if (socialEntries.length) {
      if (!socialsWrap) {
        socialsWrap = document.createElement('div');
        socialsWrap.className = 'footer-socials';
        footerBrandCol.appendChild(socialsWrap);
      }
      socialsWrap.innerHTML = socialEntries
        .map(
          ([label, href]) =>
            `<a class="footer-social-link" href="${escapeHtml(safeHref(href))}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`
        )
        .join('');
    } else if (socialsWrap) {
      socialsWrap.remove();
    }
  }

  // Optional Privacy-Friendly Analytics (GA4 / GoatCounter configured in /admin/)
  injectConfiguredAnalytics(cfg.analytics);
}

function injectConfiguredAnalytics(analytics) {
  if (!analytics || window.__visagoAnalyticsLoaded) return;
  const ga4 = String(analytics.ga4Id || '').trim();
  const gc = String(analytics.goatCounterCode || '').trim().replace(/[^a-zA-Z0-9-]/g, '');
  if (/^G-[A-Z0-9]{4,}$/i.test(ga4)) {
    window.__visagoAnalyticsLoaded = true;
    const s = document.createElement('script');
    s.async = true;
    s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ga4)}`;
    document.head.appendChild(s);
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('js', new Date());
    window.gtag('config', ga4);
  }
  if (gc) {
    window.__visagoAnalyticsLoaded = true;
    const g = document.createElement('script');
    g.async = true;
    g.src = '//gc.zgo.at/count.js';
    g.setAttribute('data-goatcounter', `https://${gc}.goatcounter.com/count`);
    document.head.appendChild(g);
  }
}

function renderHeroStats() {
  const visible = getVisibleJobs();
  const totalSeats = visible.reduce((acc, j) => acc + (j.positions || 1), 0);
  const totalVisa = visible.filter((j) => j.visaSponsored).length;

  const seatsEl = document.getElementById('stat-openings');
  const listingsEl = document.getElementById('stat-listings');
  const visaEl = document.getElementById('stat-visa');

  if (seatsEl) seatsEl.textContent = `${formatNumber(state.locale, totalSeats)}+`;
  if (listingsEl) listingsEl.textContent = formatNumber(state.locale, visible.length);
  if (visaEl) visaEl.textContent = formatNumber(state.locale, totalVisa);

  const syncDateEl = document.getElementById('footer-sync-date');
  if (syncDateEl) syncDateEl.textContent = formatCivilDate(state.locale, state.meta.lastSynced);
}

function renderQuickSearches() {
  const container = document.getElementById('quick-tags-list');
  if (!container) return;
  const customTerms = state.siteConfig?.quickSearches?.[state.locale];
  const terms =
    Array.isArray(customTerms) && customTerms.length
      ? customTerms
      : QUICK_SEARCH_TERMS[state.locale] || QUICK_SEARCH_TERMS.en;
  container.innerHTML = terms
    .map(
      (term) =>
        `<button type="button" class="chip-btn" data-quick-term="${escapeHtml(term)}">${escapeHtml(term)}</button>`
    )
    .join('');
}

function renderLocationOptions() {
  const select = document.getElementById('hero-location-select');
  if (!select) return;
  const current = state.filters.location;
  const unique = new Map();
  state.jobs.forEach((job) => {
    if (!unique.has(job.locationKey)) {
      unique.set(job.locationKey, loc(job.location));
    }
  });

  const optionsHtml = [
    `<option value="all">${escapeHtml(t(state.locale, 'hero.search.locationPlaceholder'))}</option>`,
    ...Array.from(unique.entries()).map(
      ([key, label]) =>
        `<option value="${escapeHtml(key)}" ${key === current ? 'selected' : ''}>${escapeHtml(label)}</option>`
    ),
  ].join('');
  select.innerHTML = optionsHtml;
}

function renderFilterOptions() {
  const contractSelect = document.getElementById('filter-contract');
  const diplomaSelect = document.getElementById('filter-diploma');

  if (contractSelect) {
    const contracts = new Map();
    state.jobs.forEach((j) => {
      if (!contracts.has(j.contractKey)) contracts.set(j.contractKey, loc(j.contract));
    });
    contractSelect.innerHTML = [
      `<option value="all">${escapeHtml(t(state.locale, 'board.controls.contractAll'))}</option>`,
      ...Array.from(contracts.entries()).map(
        ([k, v]) =>
          `<option value="${escapeHtml(k)}" ${state.filters.contract === k ? 'selected' : ''}>${escapeHtml(v)}</option>`
      ),
    ].join('');
  }

  if (diplomaSelect) {
    const diplomas = [
      { key: 'bac', label: 'Bac' },
      { key: 'bac+2', label: 'Bac+2 / OFPPT / DUT' },
      { key: 'bac+3', label: 'Bac+3 / Licence' },
      { key: 'bac+5', label: 'Bac+5 / Master / Ingénieur' },
    ];
    diplomaSelect.innerHTML = [
      `<option value="all">${escapeHtml(t(state.locale, 'board.controls.diplomaAll'))}</option>`,
      ...diplomas.map(
        (d) =>
          `<option value="${d.key}" ${state.filters.diploma === d.key ? 'selected' : ''}>${escapeHtml(d.label)}</option>`
      ),
    ].join('');
  }
}

function renderSectors() {
  const grid = document.getElementById('sectors-grid');
  if (!grid) return;

  const visible = getVisibleJobs();
  grid.innerHTML = SECTOR_CARDS.map((card) => {
    const count = visible.filter((j) => matchesCategory(j, card.id)).length;
    const imgSrc = state.siteConfig?.sectors?.[card.id] || card.img;
    return `
      <button type="button" class="sector-card" data-sector-pick="${card.id}">
        <div class="sector-card-media">
          <img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(t(state.locale, card.titleKey))}" loading="lazy" />
          <span class="sector-count-pill">${formatNumber(state.locale, count)}</span>
        </div>
        <div class="sector-card-body">
          <h3 class="sector-card-title">${escapeHtml(t(state.locale, card.titleKey))}</h3>
          <p class="sector-card-desc">${escapeHtml(t(state.locale, card.descKey))}</p>
          <span class="sector-card-cta">
            ${escapeHtml(t(state.locale, 'sectors.cardCta'))}
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>
          </span>
        </div>
      </button>
    `;
  }).join('');
}

function renderCategoryTabs() {
  const tabsEl = document.getElementById('category-tabs');
  if (!tabsEl) return;

  const visible = getVisibleJobs();
  tabsEl.innerHTML = CATEGORIES.map((cat) => {
    const count = visible.filter((j) => matchesCategory(j, cat.id)).length;
    const isSelected = state.filters.category === cat.id;
    return `
      <button
        type="button"
        role="tab"
        class="cat-tab"
        aria-selected="${isSelected}"
        data-category="${cat.id}"
      >
        <span>${escapeHtml(t(state.locale, cat.labelKey))}</span>
        <span class="cat-tab-count">${formatNumber(state.locale, count)}</span>
      </button>
    `;
  }).join('');
}

function renderJobs() {
  const grid = document.getElementById('jobs-grid');
  const countEl = document.getElementById('results-count');
  const resetBtn = document.getElementById('reset-filters-btn');
  if (!grid || !countEl) return;

  const jobs = getFilteredJobs();
  countEl.textContent = tPlural(state.locale, 'board.results', jobs.length);

  const hasFilters =
    state.filters.query !== '' ||
    state.filters.location !== 'all' ||
    state.filters.category !== 'all' ||
    state.filters.contract !== 'all' ||
    state.filters.diploma !== 'all' ||
    state.filters.visaOnly;

  if (resetBtn) {
    resetBtn.hidden = !hasFilters;
  }

  if (jobs.length === 0) {
    grid.innerHTML = `
      <div class="empty-state" style="grid-column: 1 / -1;">
        <h3>${escapeHtml(t(state.locale, 'board.empty.title'))}</h3>
        <p>${escapeHtml(t(state.locale, 'board.empty.desc'))}</p>
        <button type="button" class="btn btn-primary" id="empty-reset-btn">
          ${escapeHtml(t(state.locale, 'board.empty.cta'))}
        </button>
      </div>
    `;
    const emptyBtn = document.getElementById('empty-reset-btn');
    if (emptyBtn) emptyBtn.addEventListener('click', resetFilters);
    return;
  }

  grid.innerHTML = jobs
    .map((job) => {
      const isSaved = state.savedIds.includes(job.id);
      const deadlineLabel = job.deadline
        ? formatCivilDate(state.locale, job.deadline)
        : t(state.locale, 'card.rolling');

      const avatarHtml = job.logo
        ? `<div class="org-avatar org-avatar--logo"><img src="${escapeHtml(job.logo)}" alt="${escapeHtml(job.organization)}" loading="lazy" /></div>`
        : `<div class="org-avatar" style="background: ${escapeHtml(job.brandHue || '#082454')};" aria-hidden="true">${escapeHtml(job.organizationShort)}</div>`;

      const coverHtml = renderCoverMedia(job, 'card');
      const jobHref = `./job.html?id=${encodeURIComponent(job.id)}&lang=${encodeURIComponent(state.locale)}`;

      const featuredLabel = state.locale === 'ar' ? 'مميز' : state.locale === 'fr' ? 'À la une' : state.locale === 'es' ? 'Destacado' : 'Featured';

      return `
        <article class="job-card" data-job-card="${escapeHtml(job.id)}">
          ${coverHtml ? `<a href="${escapeHtml(jobHref)}" style="display:block;">${coverHtml}</a>` : ''}
          <div class="job-card-top">
            <div class="org-lockup">
              ${avatarHtml}
              <div class="org-info">
                <div class="org-name" title="${escapeHtml(job.organization)}">${escapeHtml(job.organization)}</div>
                <div class="job-source-tag">${escapeHtml(job.sourceTag)} · ${escapeHtml(formatRelativeDays(state.locale, job.publishedAt))}</div>
              </div>
            </div>
            <button
              type="button"
              class="bookmark-btn"
              data-bookmark-id="${escapeHtml(job.id)}"
              aria-pressed="${isSaved}"
              aria-label="${escapeHtml(t(state.locale, isSaved ? 'card.saved' : 'card.save'))}"
              title="${escapeHtml(t(state.locale, isSaved ? 'card.saved' : 'card.save'))}"
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="${isSaved ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>
              </svg>
            </button>
          </div>

          <a class="job-title-btn" href="${escapeHtml(jobHref)}">
            ${escapeHtml(loc(job.title))}
          </a>

          <p class="job-summary">${escapeHtml(loc(job.summary))}</p>

          <div class="badge-row">
            ${job.featured ? `<span class="badge badge-featured">★ ${escapeHtml(featuredLabel)}</span>` : ''}
            ${loc(job.customBadge) ? `<span class="badge badge-custom">${escapeHtml(loc(job.customBadge))}</span>` : ''}
            <span class="badge badge-blue">${escapeHtml(loc(job.contract))}</span>
            ${job.visaSponsored
          ? `<span class="badge badge-emerald">${escapeHtml(t(state.locale, 'card.visaSponsored'))}</span>`
          : ''
        }
            ${job.urgent
          ? `<span class="badge badge-amber">${escapeHtml(t(state.locale, 'card.urgent'))}</span>`
          : ''
        }
            <span class="badge badge-neutral">${escapeHtml(tPlural(state.locale, 'card.positions', job.positions))}</span>
          </div>

          <ul class="job-meta-list">
            <li class="job-meta-item">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>
              <span>${escapeHtml(loc(job.location))}</span>
            </li>
            <li class="job-meta-item">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/></svg>
              <span>${escapeHtml(loc(job.diploma))}</span>
            </li>
            <li class="job-meta-item">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="20" height="14" x="2" y="5" rx="2"/><line x1="2" x2="22" y1="10" y2="10"/></svg>
              <span>${escapeHtml(loc(job.compensation))}</span>
            </li>
          </ul>

          <div class="job-card-footer">
            <div class="deadline-text">
              <span>${escapeHtml(t(state.locale, 'card.deadline'))}</span>
              <span class="deadline-date ${job.urgent ? 'is-urgent' : ''}">${escapeHtml(deadlineLabel)}</span>
            </div>
            <a href="${escapeHtml(jobHref)}" class="btn btn-navy">
              ${escapeHtml(t(state.locale, 'card.viewDetails'))}
            </a>
          </div>
        </article>
      `;
    })
    .join('');
}

function renderSavedBadge() {
  const badge = document.getElementById('saved-count-badge');
  if (badge) {
    badge.textContent = formatNumber(state.locale, state.savedIds.length);
  }
}

function renderJobDetailDrawer() {
  const drawer = document.getElementById('job-drawer');
  const content = document.getElementById('job-drawer-content');
  const footer = document.getElementById('job-drawer-footer');
  const backdrop = document.getElementById('global-backdrop');
  if (!drawer || !content || !footer) return;

  const job = state.jobs.find((j) => j.id === state.activeJobId);
  if (!job) {
    drawer.classList.remove('is-open');
    drawer.setAttribute('aria-hidden', 'true');
    if (!state.savedDrawerOpen && !state.applyModalOpen && backdrop) {
      backdrop.classList.remove('is-open');
    }
    return;
  }

  const isSaved = state.savedIds.includes(job.id);
  const deadlineText = job.deadline
    ? formatCivilDate(state.locale, job.deadline)
    : t(state.locale, 'card.rolling');

  const drawerAvatarHtml = job.logo
    ? `<div class="org-avatar org-avatar--logo" style="width: 52px; height: 52px;"><img src="${escapeHtml(job.logo)}" alt="${escapeHtml(job.organization)}" /></div>`
    : `<div class="org-avatar" style="background: ${escapeHtml(job.brandHue || '#082454')}; width: 52px; height: 52px; font-size: 0.95rem;">${escapeHtml(job.organizationShort)}</div>`;

  const drawerCoverHtml = renderCoverMedia(job, 'drawer');

  const bodyText = loc(job.body);
  const bodyHtml = bodyText ? `<div class="job-body-text">${renderSafeRichText(bodyText)}</div>` : '';

  const customSectionsHtml = Array.isArray(job.customSections)
    ? job.customSections
        .map((sec) => {
          const heading = loc(sec.title);
          const contentText = loc(sec.content);
          if (!heading && !contentText) return '';
          return `
            <div class="job-custom-section">
              ${heading ? `<h3 class="detail-section-title">${escapeHtml(heading)}</h3>` : ''}
              ${contentText ? `<div class="job-body-text">${renderSafeRichText(contentText)}</div>` : ''}
            </div>
          `;
        })
        .join('')
    : '';

  const galleryHtml =
    Array.isArray(job.gallery) && job.gallery.length
      ? `<div class="job-gallery">${job.gallery
          .filter(Boolean)
          .map((src) => `<img src="${escapeHtml(src)}" alt="${escapeHtml(loc(job.title))}" loading="lazy" />`)
          .join('')}</div>`
      : '';

  const missionsArr = loc(job.missions) || [];
  const requirementsArr = loc(job.requirements) || [];
  const benefitsArr = loc(job.benefits) || [];

  content.innerHTML = `
    ${drawerCoverHtml}
    <div class="org-lockup" style="margin-block-end: var(--space-4);">
      ${drawerAvatarHtml}
      <div class="org-info">
        <div class="org-name" style="font-size: var(--text-sm);">${escapeHtml(job.organization)}</div>
        <div class="job-source-tag">${escapeHtml(job.sourceTag)}</div>
      </div>
    </div>

    <h2 style="margin: 0 0 var(--space-3); font-family: var(--font-display); font-size: 1.45rem; line-height: 1.25;">
      ${escapeHtml(loc(job.title))}
    </h2>

    <div class="badge-row">
      <span class="badge badge-blue">${escapeHtml(loc(job.contract))}</span>
      ${job.visaSponsored ? `<span class="badge badge-emerald">${escapeHtml(t(state.locale, 'card.visaSponsored'))}</span>` : ''}
      ${job.urgent ? `<span class="badge badge-amber">${escapeHtml(t(state.locale, 'card.urgent'))}</span>` : ''}
    </div>

    <div class="detail-meta-grid">
      <div class="detail-meta-cell">
        <span class="detail-meta-label">${escapeHtml(t(state.locale, 'detail.meta.location'))}</span>
        <span class="detail-meta-val">${escapeHtml(loc(job.location))}</span>
      </div>
      <div class="detail-meta-cell">
        <span class="detail-meta-label">${escapeHtml(t(state.locale, 'detail.meta.positions'))}</span>
        <span class="detail-meta-val">${escapeHtml(tPlural(state.locale, 'card.positions', job.positions))}</span>
      </div>
      <div class="detail-meta-cell">
        <span class="detail-meta-label">${escapeHtml(t(state.locale, 'detail.meta.diploma'))}</span>
        <span class="detail-meta-val">${escapeHtml(loc(job.diploma))}</span>
      </div>
      <div class="detail-meta-cell">
        <span class="detail-meta-label">${escapeHtml(t(state.locale, 'detail.meta.compensation'))}</span>
        <span class="detail-meta-val">${escapeHtml(loc(job.compensation))}</span>
      </div>
      <div class="detail-meta-cell">
        <span class="detail-meta-label">${escapeHtml(t(state.locale, 'detail.meta.published'))}</span>
        <span class="detail-meta-val">${escapeHtml(formatCivilDate(state.locale, job.publishedAt))}</span>
      </div>
      <div class="detail-meta-cell">
        <span class="detail-meta-label">${escapeHtml(t(state.locale, 'detail.meta.deadline'))}</span>
        <span class="detail-meta-val">${escapeHtml(deadlineText)}</span>
      </div>
    </div>

    <h3 class="detail-section-title">${escapeHtml(t(state.locale, 'detail.overview'))}</h3>
    <p style="margin: 0; font-size: var(--text-sm); color: var(--ink-secondary);">${escapeHtml(loc(job.summary))}</p>
    ${bodyHtml}
    ${galleryHtml}
    ${customSectionsHtml}

    ${
      missionsArr.length
        ? `<h3 class="detail-section-title">${escapeHtml(t(state.locale, 'detail.missions'))}</h3>
           <ul class="detail-list">${missionsArr.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`
        : ''
    }

    ${
      requirementsArr.length
        ? `<h3 class="detail-section-title">${escapeHtml(t(state.locale, 'detail.requirements'))}</h3>
           <ul class="detail-list">${requirementsArr.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`
        : ''
    }

    ${
      benefitsArr.length
        ? `<h3 class="detail-section-title">${escapeHtml(t(state.locale, 'detail.benefits'))}</h3>
           <div class="perk-pills">${benefitsArr.map((b) => `<span class="badge badge-neutral">${escapeHtml(b)}</span>`).join('')}</div>`
        : ''
    }

    <p style="margin-block-start: var(--space-6); font-size: 0.78rem; color: var(--ink-muted);">
      ${escapeHtml(t(state.locale, 'detail.sourceNote'))}
    </p>
  `;

  const applyHref = safeHref(job.sourceUrl) || (job.applyEmail ? `mailto:${job.applyEmail}` : '#');
  const applyLabel = loc(job.ctaLabel) || t(state.locale, 'detail.cta.apply');

  footer.innerHTML = `
    <button type="button" class="btn btn-primary" style="flex: 1;" id="open-checklist-btn">
      ${escapeHtml(t(state.locale, 'detail.cta.quickPrep'))}
    </button>
    <a href="${escapeHtml(applyHref)}" target="_blank" rel="noopener noreferrer" class="btn btn-navy" style="flex: 1;">
      ${escapeHtml(applyLabel)}
    </a>
    <button type="button" class="btn btn-outline" id="detail-bookmark-btn">
      ${escapeHtml(t(state.locale, isSaved ? 'card.saved' : 'card.save'))}
    </button>
    <button type="button" class="btn btn-outline" id="detail-share-btn">
      ${escapeHtml(t(state.locale, 'detail.cta.share'))}
    </button>
  `;

  document.getElementById('open-checklist-btn')?.addEventListener('click', () => {
    state.applyModalOpen = true;
    state.checklistState = [false, false, false, false];
    renderApplyModal();
  });

  document.getElementById('detail-bookmark-btn')?.addEventListener('click', () => {
    toggleBookmark(job.id);
    renderJobDetailDrawer();
  });

  document.getElementById('detail-share-btn')?.addEventListener('click', async () => {
    const shareUrl = `${window.location.origin}${window.location.pathname}?lang=${state.locale}&job=${encodeURIComponent(job.id)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast(t(state.locale, 'toast.copied'));
    } catch {
      showToast(shareUrl);
    }
  });

  drawer.classList.add('is-open');
  drawer.setAttribute('aria-hidden', 'false');
  backdrop?.classList.add('is-open');
}

function renderSavedDrawer() {
  const drawer = document.getElementById('saved-drawer');
  const body = document.getElementById('saved-drawer-body');
  const clearBtn = document.getElementById('clear-saved-btn');
  const backdrop = document.getElementById('global-backdrop');
  if (!drawer || !body) return;

  if (!state.savedDrawerOpen) {
    drawer.classList.remove('is-open');
    drawer.setAttribute('aria-hidden', 'true');
    if (!state.activeJobId && !state.applyModalOpen && backdrop) {
      backdrop.classList.remove('is-open');
    }
    return;
  }

  const savedJobs = state.jobs.filter((j) => state.savedIds.includes(j.id));
  if (clearBtn) clearBtn.hidden = savedJobs.length === 0;

  if (savedJobs.length === 0) {
    body.innerHTML = `<p style="color: var(--ink-secondary); font-size: var(--text-sm);">${escapeHtml(t(state.locale, 'saved.empty'))}</p>`;
  } else {
    body.innerHTML = savedJobs
      .map(
        (job) => `
        <div class="job-card" style="margin-block-end: var(--space-3); padding: var(--space-4);">
          <div style="font-size: var(--text-xs); font-weight: 700; color: var(--brand-blue-600);">${escapeHtml(job.organization)}</div>
          <div style="font-family: var(--font-display); font-weight: 700; margin: 4px 0 8px;">${escapeHtml(loc(job.title))}</div>
          <div style="font-size: var(--text-xs); color: var(--ink-muted); margin-block-end: var(--space-3);">${escapeHtml(loc(job.location))}</div>
          <div style="display: flex; gap: var(--space-2);">
            <button type="button" class="btn btn-navy" style="min-height: 36px; padding-inline: 12px;" data-saved-open="${escapeHtml(job.id)}">
              ${escapeHtml(t(state.locale, 'card.viewDetails'))}
            </button>
            <button type="button" class="btn btn-outline" style="min-height: 36px; padding-inline: 12px;" data-saved-remove="${escapeHtml(job.id)}">
              ${escapeHtml(t(state.locale, 'saved.remove'))}
            </button>
          </div>
        </div>
      `
      )
      .join('');
  }

  drawer.classList.add('is-open');
  drawer.setAttribute('aria-hidden', 'false');
  backdrop?.classList.add('is-open');
}

function renderApplyModal() {
  const modal = document.getElementById('apply-modal');
  const listEl = document.getElementById('checklist-items');
  const progressText = document.getElementById('checklist-progress-text');
  const progressBar = document.getElementById('checklist-progress-bar');
  const proceedLink = document.getElementById('checklist-proceed-link');
  const noteInput = document.getElementById('checklist-note-input');
  const backdrop = document.getElementById('global-backdrop');

  if (!modal) return;
  const job = state.jobs.find((j) => j.id === state.activeJobId);

  if (!state.applyModalOpen || !job) {
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
    if (!state.activeJobId && !state.savedDrawerOpen && backdrop) {
      backdrop.classList.remove('is-open');
    }
    return;
  }

  const steps = ['apply.step1', 'apply.step2', 'apply.step3', 'apply.step4'];
  const doneCount = state.checklistState.filter(Boolean).length;
  const pct = (doneCount / steps.length) * 100;

  if (progressText) {
    progressText.textContent = t(state.locale, 'apply.progress', { done: doneCount, total: steps.length });
  }
  if (progressBar) {
    progressBar.style.width = `${pct}%`;
  }
  if (proceedLink) {
    proceedLink.href = job.sourceUrl;
  }
  if (noteInput) {
    noteInput.value = state.notes[job.id] || '';
  }

  if (listEl) {
    listEl.innerHTML = steps
      .map(
        (key, idx) => `
        <label class="checklist-item">
          <input type="checkbox" data-check-idx="${idx}" ${state.checklistState[idx] ? 'checked' : ''} />
          <span>${escapeHtml(t(state.locale, key))}</span>
        </label>
      `
      )
      .join('');
  }

  modal.classList.add('is-open');
  modal.setAttribute('aria-hidden', 'false');
  backdrop?.classList.add('is-open');
}

function renderCalculator() {
  const res = calculateMoroccoPayroll(state.calc);

  const grossDisplay = document.getElementById('calc-gross-display');
  const netMonthlyEl = document.getElementById('calc-net-monthly');
  const netAnnualEl = document.getElementById('calc-net-annual');
  const cnssEl = document.getElementById('calc-cnss');
  const amoEl = document.getElementById('calc-amo');
  const irEl = document.getElementById('calc-ir');
  const rateEl = document.getElementById('calc-rate');
  const eurEl = document.getElementById('calc-eur-equiv');
  const cadEl = document.getElementById('calc-cad-equiv');

  if (grossDisplay) grossDisplay.textContent = formatCurrency(state.locale, res.gross, 'MAD');
  if (netMonthlyEl) netMonthlyEl.textContent = formatCurrency(state.locale, res.netMonthly, 'MAD');
  if (netAnnualEl) netAnnualEl.textContent = formatCurrency(state.locale, res.netAnnual, 'MAD');
  if (cnssEl) cnssEl.textContent = `-${formatCurrency(state.locale, res.cnss, 'MAD')}`;
  if (amoEl) amoEl.textContent = `-${formatCurrency(state.locale, res.amo, 'MAD')}`;
  if (irEl) irEl.textContent = `-${formatCurrency(state.locale, res.ir, 'MAD')}`;
  if (rateEl) rateEl.textContent = `${formatNumber(state.locale, res.retentionRate, { maximumFractionDigits: 1 })}%`;
  if (eurEl) eurEl.textContent = `🇪🇺 ~${formatCurrency(state.locale, res.eurMonthlyEquiv, 'EUR')}/mo`;
  if (cadEl) cadEl.textContent = `🇨🇦 ~${formatCurrency(state.locale, res.cadAnnualEquiv, 'CAD')}/yr`;

  document.querySelectorAll('[data-calc-mode]').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.dataset.calcMode === state.calc.mode));
  });
}

function toggleBookmark(jobId) {
  const idx = state.savedIds.indexOf(jobId);
  if (idx >= 0) {
    state.savedIds.splice(idx, 1);
    showToast(t(state.locale, 'toast.removed'));
  } else {
    state.savedIds.push(jobId);
    showToast(t(state.locale, 'toast.saved'));
  }
  window.localStorage.setItem(STORAGE_KEYS.saved, JSON.stringify(state.savedIds));
  renderSavedBadge();
  renderJobs();
  if (state.savedDrawerOpen) renderSavedDrawer();
}

function resetFilters() {
  state.filters = {
    query: '',
    location: 'all',
    category: 'all',
    contract: 'all',
    diploma: 'all',
    visaOnly: false,
    sort: 'newest',
  };
  const searchInput = document.getElementById('hero-search-input');
  const visaCheck = document.getElementById('filter-visa-only');
  const sortSelect = document.getElementById('filter-sort');
  if (searchInput) searchInput.value = '';
  if (visaCheck) visaCheck.checked = false;
  if (sortSelect) sortSelect.value = 'newest';

  renderLocationOptions();
  renderFilterOptions();
  renderCategoryTabs();
  renderJobs();
}

function setLocale(nextLocale) {
  if (!SUPPORTED_LOCALES.includes(nextLocale)) return;
  state.locale = nextLocale;
  window.localStorage.setItem(STORAGE_KEYS.locale, nextLocale);

  const url = new URL(window.location.href);
  url.searchParams.set('lang', nextLocale);
  window.history.replaceState({}, '', url.toString());

  renderAll();
}

function renderAll() {
  applyTheme();
  applyStaticI18n();
  renderHeroStats();
  renderQuickSearches();
  renderLocationOptions();
  renderFilterOptions();
  renderSectors();
  renderCategoryTabs();
  renderJobs();
  renderSavedBadge();
  renderCalculator();
  if (state.activeJobId) renderJobDetailDrawer();
  if (state.savedDrawerOpen) renderSavedDrawer();
  if (state.applyModalOpen) renderApplyModal();
}

function bindEvents() {
  // Language switcher
  document.querySelectorAll('.lang-btn').forEach((btn) => {
    btn.addEventListener('click', () => setLocale(btn.dataset.lang));
  });

  // Theme toggle
  document.getElementById('theme-toggle-btn')?.addEventListener('click', () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    window.localStorage.setItem(STORAGE_KEYS.theme, state.theme);
    applyTheme();
  });

  // Mobile nav toggle on Home
  const homeMenuBtn = document.getElementById('home-menu-btn');
  const homeMobileNav = document.getElementById('home-mobile-nav');
  const closeHomeMobileNav = () => {
    if (homeMobileNav && !homeMobileNav.hidden) {
      homeMobileNav.hidden = true;
      homeMenuBtn?.setAttribute('aria-expanded', 'false');
    }
  };
  homeMenuBtn?.addEventListener('click', () => {
    const isHidden = homeMobileNav.hidden;
    homeMobileNav.hidden = !isHidden;
    homeMenuBtn.setAttribute('aria-expanded', String(isHidden));
  });
  homeMobileNav?.addEventListener('click', (e) => {
    if (e.target.closest('a')) closeHomeMobileNav();
  });
  window.addEventListener('resize', () => {
    if (window.innerWidth >= 1180) closeHomeMobileNav();
  });

  // Hero search form
  const searchForm = document.getElementById('hero-search-form');
  const searchInput = document.getElementById('hero-search-input');
  const locationSelect = document.getElementById('hero-location-select');

  searchForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    state.filters.query = searchInput?.value || '';
    state.filters.location = locationSelect?.value || 'all';
    if (state.filters.query.trim() && typeof window.gtag === 'function') {
      window.gtag('event', 'job_search', { search_term: state.filters.query.trim(), locale: state.locale });
    }
    renderJobs();
    document.getElementById('jobs-board')?.scrollIntoView({ behavior: 'smooth' });
  });

  searchInput?.addEventListener('input', (e) => {
    state.filters.query = e.target.value;
    renderJobs();
  });

  locationSelect?.addEventListener('change', (e) => {
    state.filters.location = e.target.value;
    renderJobs();
  });

  // Quick search chips
  document.getElementById('quick-tags-list')?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-quick-term]');
    if (!chip) return;
    const term = chip.dataset.quickTerm;
    state.filters.query = term;
    if (searchInput) searchInput.value = term;
    renderJobs();
    document.getElementById('jobs-board')?.scrollIntoView({ behavior: 'smooth' });
  });

  // Sector visual cards & footer shortcuts
  document.addEventListener('click', (e) => {
    const sectorBtn = e.target.closest('[data-sector-pick]');
    if (sectorBtn) {
      state.filters.category = sectorBtn.dataset.sectorPick;
      renderCategoryTabs();
      renderJobs();
      document.getElementById('jobs-board')?.scrollIntoView({ behavior: 'smooth' });
      return;
    }

    const catTab = e.target.closest('[data-category]');
    if (catTab) {
      state.filters.category = catTab.dataset.category;
      renderCategoryTabs();
      renderJobs();
      return;
    }

    const bookmarkBtn = e.target.closest('[data-bookmark-id]');
    if (bookmarkBtn) {
      toggleBookmark(bookmarkBtn.dataset.bookmarkId);
      return;
    }

    const openBtn = e.target.closest('[data-open-job]');
    if (openBtn) {
      const id = openBtn.dataset.openJob;
      window.location.href = `./job.html?id=${encodeURIComponent(id)}&lang=${encodeURIComponent(state.locale)}`;
      return;
    }

    const savedOpen = e.target.closest('[data-saved-open]');
    if (savedOpen) {
      const id = savedOpen.dataset.savedOpen;
      window.location.href = `./job.html?id=${encodeURIComponent(id)}&lang=${encodeURIComponent(state.locale)}`;
      return;
    }

    const savedRemove = e.target.closest('[data-saved-remove]');
    if (savedRemove) {
      toggleBookmark(savedRemove.dataset.savedRemove);
    }
  });

  // Board filter controls
  document.getElementById('filter-contract')?.addEventListener('change', (e) => {
    state.filters.contract = e.target.value;
    renderJobs();
  });

  document.getElementById('filter-diploma')?.addEventListener('change', (e) => {
    state.filters.diploma = e.target.value;
    renderJobs();
  });

  document.getElementById('filter-visa-only')?.addEventListener('change', (e) => {
    state.filters.visaOnly = e.target.checked;
    renderJobs();
  });

  document.getElementById('filter-sort')?.addEventListener('change', (e) => {
    state.filters.sort = e.target.value;
    renderJobs();
  });

  document.getElementById('reset-filters-btn')?.addEventListener('click', resetFilters);

  // Drawers & Modals
  document.getElementById('open-saved-btn')?.addEventListener('click', () => {
    state.activeJobId = null;
    renderJobDetailDrawer();
    state.savedDrawerOpen = true;
    renderSavedDrawer();
  });

  document.getElementById('close-job-drawer')?.addEventListener('click', () => {
    state.activeJobId = null;
    renderJobDetailDrawer();
  });

  document.getElementById('close-saved-drawer')?.addEventListener('click', () => {
    state.savedDrawerOpen = false;
    renderSavedDrawer();
  });

  document.getElementById('clear-saved-btn')?.addEventListener('click', () => {
    state.savedIds = [];
    window.localStorage.setItem(STORAGE_KEYS.saved, '[]');
    renderSavedBadge();
    renderSavedDrawer();
    renderJobs();
  });

  document.getElementById('close-apply-modal')?.addEventListener('click', () => {
    state.applyModalOpen = false;
    renderApplyModal();
  });

  document.getElementById('checklist-items')?.addEventListener('change', (e) => {
    const idx = Number(e.target.dataset.checkIdx);
    if (!Number.isNaN(idx)) {
      state.checklistState[idx] = e.target.checked;
      renderApplyModal();
    }
  });

  document.getElementById('checklist-note-input')?.addEventListener('input', (e) => {
    if (!state.activeJobId) return;
    state.notes[state.activeJobId] = e.target.value;
    window.localStorage.setItem(STORAGE_KEYS.notes, JSON.stringify(state.notes));
  });

  document.getElementById('global-backdrop')?.addEventListener('click', () => {
    state.applyModalOpen = false;
    state.activeJobId = null;
    state.savedDrawerOpen = false;
    renderApplyModal();
    renderJobDetailDrawer();
    renderSavedDrawer();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (state.applyModalOpen) {
        state.applyModalOpen = false;
        renderApplyModal();
      } else if (state.activeJobId) {
        state.activeJobId = null;
        renderJobDetailDrawer();
      } else if (state.savedDrawerOpen) {
        state.savedDrawerOpen = false;
        renderSavedDrawer();
      }
    }
  });

  // Salary Calculator events
  const grossRange = document.getElementById('calc-gross-range');
  const grossNum = document.getElementById('calc-gross-number');
  const depsSelect = document.getElementById('calc-dependents');

  grossRange?.addEventListener('input', (e) => {
    state.calc.grossMonthly = Number(e.target.value);
    if (grossNum) grossNum.value = state.calc.grossMonthly;
    renderCalculator();
  });

  grossNum?.addEventListener('input', (e) => {
    state.calc.grossMonthly = Math.max(0, Number(e.target.value) || 0);
    if (grossRange) grossRange.value = Math.min(45000, state.calc.grossMonthly);
    renderCalculator();
  });

  depsSelect?.addEventListener('change', (e) => {
    state.calc.dependents = Number(e.target.value);
    renderCalculator();
  });

  document.querySelectorAll('[data-calc-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.calc.mode = btn.dataset.calcMode;
      renderCalculator();
    });
  });
}

async function init() {
  bindEvents();
  try {
    const [jobsRes, cfgRes] = await Promise.all([
      fetch('./data/jobs.json', { cache: 'no-cache' }),
      fetch('./data/site-config.json', { cache: 'no-cache' }).catch(() => null),
    ]);
    if (jobsRes && jobsRes.ok) {
      const payload = await jobsRes.json();
      state.jobs = payload.jobs || [];
      state.meta = payload.meta || state.meta;
    }
    if (cfgRes && cfgRes.ok) {
      state.siteConfig = await cfgRes.json();
    }
  } catch (err) {
    console.error('Failed to load site data:', err);
  }

  // Deep-link redirect (?job=... -> dedicated full page job.html)
  const params = new URLSearchParams(window.location.search);
  const deepJobId = params.get('job');
  if (deepJobId && state.jobs.some((j) => j.id === deepJobId)) {
    window.location.replace(`./job.html?id=${encodeURIComponent(deepJobId)}&lang=${encodeURIComponent(state.locale)}`);
    return;
  }

  renderAll();
}

init();
