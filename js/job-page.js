/**
 * Visago Dedicated Full-Page Job Detail Renderer (job.html?id=...&lang=...)
 */

import { initSharedShell } from './layout.js';
import { t, tPlural, formatCivilDate, formatRelativeDays } from './i18n.js';

const STORAGE_SAVED = 'visago_saved_jobs';
const STORAGE_NOTES = 'visago_job_notes';

let locale = 'ar';
let shell = null;
let allJobs = [];
let siteConfig = null;
let currentJob = null;
let savedIds = loadJson(STORAGE_SAVED, []);
let notes = loadJson(STORAGE_NOTES, {});
let checklist = [false, false, false, false];

const UI_COPY = {
  ar: {
    backToJobs: '← العودة إلى جميع العروض',
    home: 'الرئيسية',
    relatedTitle: 'عروض مشابهة قد تهمك',
    browseAll: 'تصفح كل الوظائف',
    notFoundTitle: 'لم يتم العثور على هذا العرض',
    notFoundDesc: 'قد يكون العرض قد انتهت صلاحيته أو تم تعديل رابطه. تصفح أحدث الفرص المتاحة على فيزاغو.',
    keyDetails: 'معلومات العرض الأساسية',
    shareTitle: 'شارك هذا العرض',
    checklistTitle: 'جاهزية ملف الترشيح',
    notePlaceholder: 'ملاحظاتك الشخصية لهذا العرض (تُحفظ محلياً)...',
    featured: 'مميز',
  },
  fr: {
    backToJobs: '← Retour aux offres',
    home: 'Accueil',
    relatedTitle: 'Offres similaires',
    browseAll: 'Voir toutes les offres',
    notFoundTitle: 'Offre introuvable',
    notFoundDesc: 'Cette annonce a peut-être expiré ou été déplacée. Parcourez les dernières offres disponibles sur Visago.',
    keyDetails: 'Informations clés',
    shareTitle: 'Partager cette offre',
    checklistTitle: 'Checklist de candidature',
    notePlaceholder: 'Vos notes personnelles pour ce poste (stockées localement)...',
    featured: 'À la une',
  },
  en: {
    backToJobs: '← Back to All Jobs',
    home: 'Home',
    relatedTitle: 'Similar Opportunities',
    browseAll: 'Browse All Jobs',
    notFoundTitle: 'Job Listing Not Found',
    notFoundDesc: 'This opportunity may have expired or been removed. Explore the latest active openings on Visago.',
    keyDetails: 'Key Offer Details',
    shareTitle: 'Share This Opportunity',
    checklistTitle: 'Application Readiness',
    notePlaceholder: 'Your private notes for this role (saved locally)...',
    featured: 'Featured',
  },
  es: {
    backToJobs: '← Volver a todas las ofertas',
    home: 'Inicio',
    relatedTitle: 'Ofertas similares',
    browseAll: 'Ver todas las ofertas',
    notFoundTitle: 'Oferta no encontrada',
    notFoundDesc: 'Es posible que esta vacante haya finalizado. Explora las últimas oportunidades en Visago.',
    keyDetails: 'Detalles clave',
    shareTitle: 'Compartir esta oferta',
    checklistTitle: 'Preparación de candidatura',
    notePlaceholder: 'Tus notas personales para este puesto (guardadas localmente)...',
    featured: 'Destacado',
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
  return /^(https?:\/\/|mailto:|tel:|\/|\.\/)/i.test(s) ? s : '';
}

function loc(field) {
  if (!field) return '';
  if (typeof field === 'string') return field;
  return field[locale] || field.ar || field.fr || field.en || field.es || '';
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
    if (line.startsWith('### ')) blocks.push(`<h5>${formatInlineRich(line.slice(4))}</h5>`);
    else if (line.startsWith('## ')) blocks.push(`<h4>${formatInlineRich(line.slice(3))}</h4>`);
    else if (line.startsWith('> ')) blocks.push(`<blockquote>${formatInlineRich(line.slice(2))}</blockquote>`);
    else blocks.push(`<p>${formatInlineRich(line)}</p>`);
  }
  flushList();
  return blocks.join('');
}

function resolveCoverTemplate(job) {
  const def = siteConfig?.defaultCoverTemplate || {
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

function renderHeroCover(job) {
  if (!job.image) return '';
  const tpl = resolveCoverTemplate(job);
  const alt = loc(job.title) || job.organization || 'Visago';
  if (!tpl.preset || tpl.preset === 'none') {
    return `<div class="job-page-cover"><img src="${escapeHtml(job.image)}" alt="${escapeHtml(alt)}" /></div>`;
  }
  const validPresets = new Set(['gradient-bottom', 'visago-brand', 'editorial-split', 'glass-card', 'urgent-breaking']);
  const preset = validPresets.has(tpl.preset) ? tpl.preset : 'gradient-bottom';
  const validGrads = new Set(['navy', 'cobalt', 'emerald', 'sunset', 'royal', 'obsidian']);
  const grad = validGrads.has(tpl.gradient) ? tpl.gradient : 'navy';
  const alignClass = tpl.align === 'center' ? ' cover-tpl--align-center' : '';
  const overlayTitle = loc(tpl.titleOverride) || loc(job.title);
  const kickerText = loc(tpl.kicker) || loc(job.customBadge) || loc(job.contract);
  const brandName = siteConfig?.brandName || 'Visago';

  return `
    <div class="job-page-cover job-page-cover--tpl">
      <img src="${escapeHtml(job.image)}" alt="${escapeHtml(alt)}" />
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

function trackEvent(name, params = {}) {
  try {
    if (typeof window.gtag === 'function') window.gtag('event', name, params);
    if (window.goatcounter && typeof window.goatcounter.count === 'function') {
      window.goatcounter.count({ path: `event/${name}/${params.job_id || ''}`, title: name, event: true });
    }
  } catch {}
}

function toggleBookmark(jobId) {
  const exists = savedIds.includes(jobId);
  savedIds = exists ? savedIds.filter((id) => id !== jobId) : [...savedIds, jobId];
  window.localStorage.setItem(STORAGE_SAVED, JSON.stringify(savedIds));
  shell?.toast(t(locale, exists ? 'toast.removed' : 'toast.saved'));
  renderPage();
}

function renderRelatedJobs(job) {
  const sec = document.getElementById('job-related-section');
  const grid = document.getElementById('job-related-grid');
  const heading = document.getElementById('job-related-heading');
  const allBtn = document.getElementById('job-all-btn');
  if (!sec || !grid) return;

  const ui = UI_COPY[locale] || UI_COPY.ar;
  const visible = allJobs.filter((j) => (!j.status || j.status === 'published') && j.id !== job.id);
  const scored = visible
    .map((j) => ({
      job: j,
      score: (j.category === job.category ? 3 : 0) + (j.locationKey === job.locationKey ? 2 : 0) + (j.visaSponsored === job.visaSponsored ? 1 : 0),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((x) => x.job);

  if (!scored.length) {
    sec.hidden = true;
    return;
  }

  if (heading) heading.textContent = ui.relatedTitle;
  if (allBtn) allBtn.textContent = ui.browseAll;

  grid.innerHTML = scored
    .map((rel) => {
      const href = `./job.html?id=${encodeURIComponent(rel.id)}&lang=${encodeURIComponent(locale)}`;
      const avatar = rel.logo
        ? `<div class="org-avatar org-avatar--logo"><img src="${escapeHtml(rel.logo)}" alt="${escapeHtml(rel.organization)}" loading="lazy" /></div>`
        : `<div class="org-avatar" style="background:${escapeHtml(rel.brandHue || '#082454')};">${escapeHtml(rel.organizationShort || 'VG')}</div>`;
      return `
        <article class="job-card">
          <div class="job-card-top">
            <div class="org-lockup">
              ${avatar}
              <div class="org-info">
                <div class="org-name">${escapeHtml(rel.organization)}</div>
                <div class="job-source-tag">${escapeHtml(formatRelativeDays(locale, rel.publishedAt))}</div>
              </div>
            </div>
          </div>
          <a class="job-title-btn" href="${escapeHtml(href)}">${escapeHtml(loc(rel.title))}</a>
          <p class="job-summary">${escapeHtml(loc(rel.summary))}</p>
          <div class="badge-row">
            <span class="badge badge-blue">${escapeHtml(loc(rel.contract))}</span>
            ${rel.visaSponsored ? `<span class="badge badge-emerald">${escapeHtml(t(locale, 'card.visaSponsored'))}</span>` : ''}
          </div>
          <div class="job-card-footer">
            <span class="deadline-text">${escapeHtml(loc(rel.location))}</span>
            <a href="${escapeHtml(href)}" class="btn btn-navy">${escapeHtml(t(locale, 'card.viewDetails'))}</a>
          </div>
        </article>
      `;
    })
    .join('');

  sec.hidden = false;
}

function renderPage() {
  const ui = UI_COPY[locale] || UI_COPY.ar;
  const breadcrumb = document.getElementById('job-breadcrumb');
  const mount = document.getElementById('job-page-mount');
  if (!mount) return;

  if (!currentJob) {
    if (breadcrumb) {
      breadcrumb.innerHTML = `<a href="./index.html" class="btn btn-outline">${escapeHtml(ui.backToJobs)}</a>`;
    }
    mount.innerHTML = `
      <div class="content-card" style="text-align:center; padding: 56px 24px;">
        <h1 style="margin:0 0 10px; font-family:var(--font-display);">${escapeHtml(ui.notFoundTitle)}</h1>
        <p style="margin:0 auto 24px; max-width:52ch; color:var(--ink-secondary);">${escapeHtml(ui.notFoundDesc)}</p>
        <a href="./index.html#jobs-board" class="btn btn-primary">${escapeHtml(ui.browseAll)}</a>
      </div>
    `;
    const relSec = document.getElementById('job-related-section');
    if (relSec) relSec.hidden = true;
    return;
  }

  const job = currentJob;
  const titleText = loc(job.title);
  const summaryText = loc(job.summary);
  const brandName = siteConfig?.brandName || 'Visago';
  document.title = `${titleText} — ${job.organization} | ${brandName}`;
  const metaDesc = document.querySelector('meta[name="description"]');
  if (metaDesc && summaryText) metaDesc.setAttribute('content', summaryText);

  if (breadcrumb) {
    breadcrumb.innerHTML = `
      <a href="./index.html#jobs-board" class="btn btn-outline" style="min-height:38px; padding-inline:14px; font-size:var(--text-sm);">${escapeHtml(ui.backToJobs)}</a>
      <div class="job-breadcrumb-trail">
        <a href="./index.html">${escapeHtml(ui.home)}</a>
        <span>/</span>
        <span>${escapeHtml(job.organization)}</span>
      </div>
    `;
  }

  const isSaved = savedIds.includes(job.id);
  const deadlineText = job.deadline ? formatCivilDate(locale, job.deadline) : t(locale, 'card.rolling');
  const avatarHtml = job.logo
    ? `<div class="org-avatar org-avatar--logo" style="width:56px;height:56px;"><img src="${escapeHtml(job.logo)}" alt="${escapeHtml(job.organization)}" /></div>`
    : `<div class="org-avatar" style="background:${escapeHtml(job.brandHue || '#082454')}; width:56px; height:56px; font-size:1rem;">${escapeHtml(job.organizationShort || 'VG')}</div>`;

  const bodyText = loc(job.body);
  const bodyHtml = bodyText ? `<div class="job-body-text">${renderSafeRichText(bodyText)}</div>` : '';

  const customSectionsHtml = Array.isArray(job.customSections)
    ? job.customSections
        .map((sec) => {
          const h = loc(sec.title);
          const c = loc(sec.content);
          if (!h && !c) return '';
          return `
            <div class="job-custom-section">
              ${h ? `<h3 class="detail-section-title">${escapeHtml(h)}</h3>` : ''}
              ${c ? `<div class="job-body-text">${renderSafeRichText(c)}</div>` : ''}
            </div>
          `;
        })
        .join('')
    : '';

  const galleryHtml =
    Array.isArray(job.gallery) && job.gallery.length
      ? `<div class="job-gallery">${job.gallery.filter(Boolean).map((src) => `<img src="${escapeHtml(src)}" alt="${escapeHtml(titleText)}" loading="lazy" />`).join('')}</div>`
      : '';

  const missionsArr = loc(job.missions) || [];
  const requirementsArr = loc(job.requirements) || [];
  const benefitsArr = loc(job.benefits) || [];

  const applyHref = safeHref(job.sourceUrl) || (job.applyEmail ? `mailto:${job.applyEmail}` : '#');
  const applyLabel = loc(job.ctaLabel) || t(locale, 'detail.cta.apply');
  const shareUrl = `${window.location.origin}${window.location.pathname}?id=${encodeURIComponent(job.id)}&lang=${encodeURIComponent(locale)}`;
  const shareText = `${titleText} — ${job.organization}\n${shareUrl}`;

  const checklistLabels = [
    t(locale, 'checklist.item1'),
    t(locale, 'checklist.item2'),
    t(locale, 'checklist.item3'),
    t(locale, 'checklist.item4'),
  ];
  const checkedCount = checklist.filter(Boolean).length;

  mount.innerHTML = `
    ${renderHeroCover(job)}
    <div class="job-page-layout">
      <!-- Main Editorial Article -->
      <article class="content-card job-page-article">
        <div class="org-lockup" style="margin-block-end: var(--space-4);">
          ${avatarHtml}
          <div class="org-info">
            <div class="org-name" style="font-size: var(--text-base);">${escapeHtml(job.organization)}</div>
            <div class="job-source-tag">${escapeHtml(job.sourceTag || brandName)} · ${escapeHtml(formatRelativeDays(locale, job.publishedAt))}</div>
          </div>
        </div>

        <h1 class="job-page-title">${escapeHtml(titleText)}</h1>

        <div class="badge-row" style="margin-block-end: var(--space-5);">
          ${job.featured ? `<span class="badge badge-featured">★ ${escapeHtml(ui.featured)}</span>` : ''}
          ${loc(job.customBadge) ? `<span class="badge badge-custom">${escapeHtml(loc(job.customBadge))}</span>` : ''}
          <span class="badge badge-blue">${escapeHtml(loc(job.contract))}</span>
          ${job.visaSponsored ? `<span class="badge badge-emerald">${escapeHtml(t(locale, 'card.visaSponsored'))}</span>` : ''}
          ${job.urgent ? `<span class="badge badge-amber">${escapeHtml(t(locale, 'card.urgent'))}</span>` : ''}
          <span class="badge badge-neutral">${escapeHtml(tPlural(locale, 'card.positions', job.positions || 1))}</span>
        </div>

        <section class="job-article-section">
          <h2 class="detail-section-title" style="margin-top:0;">${escapeHtml(t(locale, 'detail.overview'))}</h2>
          <p class="job-page-lead">${escapeHtml(summaryText)}</p>
          ${bodyHtml}
          ${galleryHtml}
        </section>

        ${
          missionsArr.length
            ? `<section class="job-article-section">
                 <h2 class="detail-section-title">${escapeHtml(t(locale, 'detail.missions'))}</h2>
                 <ul class="detail-list">${missionsArr.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>
               </section>`
            : ''
        }

        ${
          requirementsArr.length
            ? `<section class="job-article-section">
                 <h2 class="detail-section-title">${escapeHtml(t(locale, 'detail.requirements'))}</h2>
                 <ul class="detail-list">${requirementsArr.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>
               </section>`
            : ''
        }

        ${
          benefitsArr.length
            ? `<section class="job-article-section">
                 <h2 class="detail-section-title">${escapeHtml(t(locale, 'detail.benefits'))}</h2>
                 <div class="perk-pills">${benefitsArr.map((b) => `<span class="badge badge-emerald">${escapeHtml(b)}</span>`).join('')}</div>
               </section>`
            : ''
        }

        ${customSectionsHtml}

        <p style="margin-block-start: var(--space-6); padding-top: var(--space-4); border-top: 1px solid var(--border-subtle); font-size: 0.8rem; color: var(--ink-muted);">
          ${escapeHtml(t(locale, 'detail.sourceNote'))}
        </p>
      </article>

      <!-- Sticky Sidebar -->
      <aside class="job-page-sidebar">
        <div class="content-card job-sidebar-card">
          <h2 class="job-sidebar-heading">${escapeHtml(ui.keyDetails)}</h2>
          <div class="detail-meta-grid" style="margin: 0 0 var(--space-5);">
            <div class="detail-meta-cell">
              <span class="detail-meta-label">${escapeHtml(t(locale, 'detail.meta.location'))}</span>
              <span class="detail-meta-val">${escapeHtml(loc(job.location))}</span>
            </div>
            <div class="detail-meta-cell">
              <span class="detail-meta-label">${escapeHtml(t(locale, 'detail.meta.positions'))}</span>
              <span class="detail-meta-val">${escapeHtml(tPlural(locale, 'card.positions', job.positions || 1))}</span>
            </div>
            <div class="detail-meta-cell">
              <span class="detail-meta-label">${escapeHtml(t(locale, 'detail.meta.diploma'))}</span>
              <span class="detail-meta-val">${escapeHtml(loc(job.diploma))}</span>
            </div>
            <div class="detail-meta-cell">
              <span class="detail-meta-label">${escapeHtml(t(locale, 'detail.meta.compensation'))}</span>
              <span class="detail-meta-val">${escapeHtml(loc(job.compensation))}</span>
            </div>
            <div class="detail-meta-cell">
              <span class="detail-meta-label">${escapeHtml(t(locale, 'detail.meta.published'))}</span>
              <span class="detail-meta-val">${escapeHtml(formatCivilDate(locale, job.publishedAt))}</span>
            </div>
            <div class="detail-meta-cell">
              <span class="detail-meta-label">${escapeHtml(t(locale, 'detail.meta.deadline'))}</span>
              <span class="detail-meta-val ${job.urgent ? 'is-urgent' : ''}">${escapeHtml(deadlineText)}</span>
            </div>
          </div>

          <div style="display:flex; flex-direction:column; gap: var(--space-3);">
            <a href="${escapeHtml(applyHref)}" target="_blank" rel="noopener noreferrer" id="job-page-apply-btn" class="btn btn-primary" style="width:100%;">
              ${escapeHtml(applyLabel)} ↗
            </a>
            <button type="button" class="btn btn-outline" id="job-page-save-btn" style="width:100%;">
              ${isSaved ? '★ ' : '☆ '}${escapeHtml(t(locale, isSaved ? 'card.saved' : 'card.save'))}
            </button>
          </div>

          <div class="job-share-strip">
            <span class="detail-meta-label">${escapeHtml(ui.shareTitle)}</span>
            <div class="job-share-btns">
              <a href="https://wa.me/?text=${encodeURIComponent(shareText)}" target="_blank" rel="noopener noreferrer" class="btn btn-outline job-share-mini">WhatsApp</a>
              <a href="https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-outline job-share-mini">LinkedIn</a>
              <a href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-outline job-share-mini">Facebook</a>
              <button type="button" class="btn btn-outline job-share-mini" id="job-page-copy-btn">${escapeHtml(t(locale, 'detail.cta.share'))}</button>
            </div>
          </div>
        </div>

        <!-- Application Readiness Card -->
        <div class="content-card job-sidebar-card">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
            <h3 class="job-sidebar-heading" style="margin:0;">${escapeHtml(ui.checklistTitle)}</h3>
            <span class="badge badge-blue">${checkedCount}/4</span>
          </div>
          <div class="checklist-stack">
            ${checklistLabels
              .map(
                (label, idx) => `
                <label class="checklist-row">
                  <input type="checkbox" data-page-check="${idx}" ${checklist[idx] ? 'checked' : ''} />
                  <span>${escapeHtml(label)}</span>
                </label>
              `
              )
              .join('')}
          </div>
          <textarea id="job-page-note" class="form-textarea" rows="3" style="margin-top:12px; min-height:74px;" placeholder="${escapeHtml(ui.notePlaceholder)}">${escapeHtml(notes[job.id] || '')}</textarea>
        </div>
      </aside>
    </div>
  `;

  document.getElementById('job-page-apply-btn')?.addEventListener('click', () => {
    trackEvent('apply_click', { job_id: job.id, organization: job.organization, locale });
  });
  document.getElementById('job-page-save-btn')?.addEventListener('click', () => toggleBookmark(job.id));
  document.getElementById('job-page-copy-btn')?.addEventListener('click', async () => {
    trackEvent('share_click', { job_id: job.id, platform: 'copy_link', locale });
    try {
      await navigator.clipboard.writeText(shareUrl);
      shell?.toast(t(locale, 'toast.copied'));
    } catch {
      shell?.toast(shareUrl);
    }
  });
  mount.querySelectorAll('[data-page-check]').forEach((cb) => {
    cb.addEventListener('change', () => {
      checklist[Number(cb.dataset.pageCheck)] = cb.checked;
      renderPage();
    });
  });
  document.getElementById('job-page-note')?.addEventListener('input', (e) => {
    notes[job.id] = e.target.value;
    window.localStorage.setItem(STORAGE_NOTES, JSON.stringify(notes));
  });

  renderRelatedJobs(job);
}

async function init() {
  const params = new URLSearchParams(window.location.search);
  const jobId = params.get('id') || params.get('job') || '';

  shell = initSharedShell({
    activePage: 'home',
    pageTitleKey: null,
    onLocaleChange: (nextLoc) => {
      locale = nextLoc;
      renderPage();
    },
  });
  locale = shell.getLocale();

  try {
    const [jobsRes, cfgRes] = await Promise.all([
      fetch('./data/jobs.json', { cache: 'no-cache' }),
      fetch('./data/site-config.json', { cache: 'no-cache' }).catch(() => null),
    ]);
    if (jobsRes && jobsRes.ok) {
      const payload = await jobsRes.json();
      allJobs = Array.isArray(payload.jobs) ? payload.jobs : [];
    }
    if (cfgRes && cfgRes.ok) {
      siteConfig = await cfgRes.json();
    }
  } catch (err) {
    console.error('Failed to load job page data:', err);
  }

  currentJob = allJobs.find((j) => j.id === jobId) || null;
  renderPage();
  if (currentJob) {
    setTimeout(() => {
      trackEvent('job_view', {
        job_id: currentJob.id,
        organization: currentJob.organization,
        category: currentJob.category,
        locale,
      });
    }, 600);
  }
}

init();
