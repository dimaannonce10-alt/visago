import { initSharedShell } from './layout.js';
import { pt } from './pages-i18n.js';

let SCHOLARSHIPS = [];
let locale = 'ar';
let activeFilter = 'all';

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function loc(field) {
  if (!field) return '';
  if (typeof field === 'string') return field;
  return field[locale] || field.ar || field.en || field.fr || '';
}

function render() {
  document.querySelectorAll('[data-pt]').forEach((el) => {
    el.textContent = pt(locale, el.getAttribute('data-pt'));
  });
  document.querySelectorAll('[data-schol-filter]').forEach((btn) => {
    btn.setAttribute('aria-selected', String(btn.dataset.scholFilter === activeFilter));
  });

  const filtered = SCHOLARSHIPS.filter((s) => {
    if (activeFilter === 'all') return true;
    if (activeFilter === 'full') return s.fullFunding;
    return s.region === activeFilter;
  });

  const grid = document.getElementById('scholarships-grid');
  if (!grid) return;

  grid.innerHTML = filtered
    .map(
      (s) => `
      <article class="job-card">
        ${
          s.image
            ? `<div class="job-card-cover"><img src="${escapeHtml(s.image)}" alt="${escapeHtml(loc(s.title))}" loading="lazy" /></div>`
            : ''
        }
        <div class="badge-row" style="margin-block-end: var(--space-3);">
          <span class="badge badge-emerald">${escapeHtml(loc(s.funding))}</span>
          <span class="badge badge-blue">${escapeHtml(loc(s.country))}</span>
        </div>
        <h3 style="margin: 0 0 8px; font-family: var(--font-display); font-size: 1.1rem; line-height: 1.35;">
          ${escapeHtml(loc(s.title))}
        </h3>
        <p style="margin: 0 0 var(--space-4); font-size: var(--text-sm); color: var(--ink-secondary); flex: 1;">
          ${escapeHtml(loc(s.desc))}
        </p>
        <ul class="job-meta-list">
          <li class="job-meta-item"><strong>${escapeHtml(pt(locale, 'schol.level'))}:</strong> <span>${escapeHtml(loc(s.level))}</span></li>
          <li class="job-meta-item"><strong>${escapeHtml(pt(locale, 'schol.deadline'))}:</strong> <span>${escapeHtml(loc(s.window))}</span></li>
        </ul>
        <a href="${escapeHtml(s.url)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary" style="width: 100%;">
          ${escapeHtml(pt(locale, 'schol.visitOfficial'))}
        </a>
      </article>
    `
    )
    .join('');
}

document.querySelectorAll('[data-schol-filter]').forEach((btn) => {
  btn.addEventListener('click', () => {
    activeFilter = btn.dataset.scholFilter;
    render();
  });
});

async function loadScholarships() {
  try {
    const res = await fetch('./data/scholarships.json', { cache: 'no-cache' });
    if (res.ok) {
      const data = await res.json();
      SCHOLARSHIPS = Array.isArray(data.scholarships) ? data.scholarships : [];
    }
  } catch (err) {
    console.error('Failed to load scholarships.json:', err);
  }
  render();
}

initSharedShell({
  activePage: 'scholarships',
  pageTitleKey: 'schol.pageTitle',
  onLocaleChange: (nextLoc) => {
    locale = nextLoc;
    render();
  },
});

loadScholarships();
