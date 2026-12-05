/**
 * Shared Visago Multi-Page Shell (Header, Mobile Drawer, Footer, Theme, Language Switcher)
 * Guarantees 100% visual & navigation consistency across all 10 pages.
 */

import { SUPPORTED_LOCALES, LOCALE_META, detectInitialLocale, t } from './i18n.js';
import { pt } from './pages-i18n.js';

const STORAGE_LOCALE = 'visago_locale_v2';
const STORAGE_THEME = 'visago_theme';
const STORAGE_SAVED = 'visago_saved_jobs';

export const NAV_ITEMS = [
  { id: 'home', href: './index.html', key: 'nav.home' },
  { id: 'concours', href: './concours.html', key: 'nav.concours' },
  { id: 'tools', href: './tools.html', key: 'nav.tools' },
  { id: 'scholarships', href: './scholarships.html', key: 'nav.scholarships' },
  { id: 'guides', href: './guides.html', key: 'nav.guides' },
  { id: 'recruiters', href: './recruiters.html', key: 'nav.recruiters' },
];

export function initSharedShell({ activePage, pageTitleKey, onLocaleChange }) {
  let locale = detectInitialLocale();
  let theme = window.localStorage.getItem(STORAGE_THEME) || 'light';
  let siteConfig = null;

  function esc(v) {
    return String(v ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  }

  function safeHref(u) {
    const s = String(u ?? '').trim();
    return /^(https?:\/\/|mailto:|tel:|\/|\.\/)/i.test(s) ? s : '';
  }

  function locField(f) {
    if (!f) return '';
    if (typeof f === 'string') return f;
    return f[locale] || f.ar || f.en || f.fr || '';
  }

  function applyGlobalConfig() {
    if (!siteConfig) return;
    if (siteConfig.theme?.brandBlue && /^#[0-9a-fA-F]{6}$/.test(siteConfig.theme.brandBlue)) {
      document.documentElement.style.setProperty('--brand-blue-500', siteConfig.theme.brandBlue);
      document.documentElement.style.setProperty('--brand-blue-600', siteConfig.theme.brandBlue);
    }
    if (siteConfig.theme?.brandNavy && /^#[0-9a-fA-F]{6}$/.test(siteConfig.theme.brandNavy)) {
      document.documentElement.style.setProperty('--brand-navy-900', siteConfig.theme.brandNavy);
    }

    const existingBar = document.getElementById('site-announcement-bar');
    const annText = siteConfig.announcement?.enabled ? locField(siteConfig.announcement.text) : '';
    if (annText) {
      let bar = existingBar;
      if (!bar) {
        bar = document.createElement('div');
        bar.id = 'site-announcement-bar';
        document.body.prepend(bar);
      }
      const style = ['emerald', 'amber', 'rose'].includes(siteConfig.announcement.style)
        ? ` site-announcement-bar--${siteConfig.announcement.style}`
        : '';
      bar.className = `site-announcement-bar${style}`;
      const href = safeHref(siteConfig.announcement.link);
      bar.innerHTML = href
        ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(annText)}</a>`
        : esc(annText);
    } else if (existingBar) {
      existingBar.remove();
    }

    if (siteConfig.brandName) {
      document.querySelectorAll('.brand-name').forEach((el) => {
        el.textContent = siteConfig.brandName;
      });
    }
    if (siteConfig.brandLogo) {
      document.querySelectorAll('.brand-logo-wrap img').forEach((img) => {
        img.src = siteConfig.brandLogo.startsWith('http') || siteConfig.brandLogo.startsWith('./')
          ? siteConfig.brandLogo
          : `./${siteConfig.brandLogo}`;
      });
    }
    const footerBrandCol = document.querySelector('.footer-brand-row')?.parentElement;
    if (footerBrandCol) {
      const tagline = locField(siteConfig.footer?.tagline);
      const p = footerBrandCol.querySelector('p');
      if (tagline && p) p.textContent = tagline;

      let socialsWrap = footerBrandCol.querySelector('.footer-socials');
      const socials = siteConfig.footer?.socials || {};
      const entries = [
        ['LinkedIn', socials.linkedin],
        ['Facebook', socials.facebook],
        ['Instagram', socials.instagram],
        ['WhatsApp', socials.whatsapp],
        ['Telegram', socials.telegram],
        ['Email', siteConfig.footer?.contactEmail ? `mailto:${siteConfig.footer.contactEmail}` : ''],
      ].filter(([, href]) => safeHref(href));

      if (entries.length) {
        if (!socialsWrap) {
          socialsWrap = document.createElement('div');
          socialsWrap.className = 'footer-socials';
          footerBrandCol.appendChild(socialsWrap);
        }
        socialsWrap.innerHTML = entries
          .map(
            ([label, href]) =>
              `<a class="footer-social-link" href="${esc(safeHref(href))}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`
          )
          .join('');
      } else if (socialsWrap) {
        socialsWrap.remove();
      }
    }

    // Optional Analytics configured in /admin/
    if (siteConfig.analytics && !window.__visagoAnalyticsLoaded) {
      const ga4 = String(siteConfig.analytics.ga4Id || '').trim();
      const gc = String(siteConfig.analytics.goatCounterCode || '').trim().replace(/[^a-zA-Z0-9-]/g, '');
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
  }

  function getSavedCount() {
    try {
      const arr = JSON.parse(window.localStorage.getItem(STORAGE_SAVED) || '[]');
      return Array.isArray(arr) ? arr.length : 0;
    } catch {
      return 0;
    }
  }

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', theme);
    const icon = document.getElementById('shell-theme-icon');
    if (icon) {
      icon.innerHTML =
        theme === 'dark'
          ? '<circle cx="12" cy="12" r="4"></circle><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"></path>'
          : '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"></path>';
    }
  }

  function renderHeaderFooter() {
    const meta = LOCALE_META[locale] || LOCALE_META.ar;
    document.documentElement.lang = meta.code;
    document.documentElement.dir = meta.dir;
    if (pageTitleKey) {
      document.title = pt(locale, pageTitleKey);
    }

    const headerMount = document.getElementById('site-header-mount');
    if (headerMount) {
      const navLinksHtml = NAV_ITEMS.map(
        (item) =>
          `<a class="nav-link ${item.id === activePage ? 'is-active' : ''}" href="${item.href}">${pt(locale, item.key)}</a>`
      ).join('');

      headerMount.innerHTML = `
        <header class="site-header">
          <div class="container header-inner">
            <a href="./index.html" class="brand-link" aria-label="Visago">
              <div class="brand-logo-wrap">
                <img src="./assets/visago-logo.png" alt="Visago logo" width="40" height="40" />
              </div>
              <div class="brand-text">
                <span class="brand-name">Visago</span>
                <span class="brand-sync-pill">
                  <span class="live-dot" aria-hidden="true"></span>
                  <span>${t(locale, 'nav.sourceBadge')}</span>
                </span>
              </div>
            </a>

            <nav class="primary-nav" aria-label="Primary">${navLinksHtml}</nav>

            <div class="header-actions">
              <div class="lang-switcher" role="group" aria-label="${t(locale, 'nav.languageLabel')}">
                ${SUPPORTED_LOCALES.map(
                  (code) =>
                    `<button type="button" class="lang-btn" data-shell-lang="${code}" aria-pressed="${code === locale}">${code.toUpperCase()}</button>`
                ).join('')}
              </div>

              <a href="./index.html#jobs-board" class="icon-btn" title="${t(locale, 'nav.saved')}">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/></svg>
                <span class="saved-badge">${getSavedCount()}</span>
              </a>

              <button type="button" class="icon-btn" id="shell-theme-btn" aria-label="${t(locale, 'nav.themeToggle')}">
                <svg id="shell-theme-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"></svg>
              </button>

              <button type="button" class="icon-btn mobile-menu-btn" id="shell-menu-btn" aria-label="${t(locale, 'nav.menuToggle')}" aria-expanded="false">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
              </button>
            </div>
          </div>
          <nav class="mobile-nav-panel" id="shell-mobile-nav" hidden>
            <div class="container mobile-nav-inner">
              ${navLinksHtml}
              <div class="mobile-nav-divider"></div>
              <a class="nav-link ${activePage === 'about' ? 'is-active' : ''}" href="./about.html">${pt(locale, 'nav.about')}</a>
              <a class="nav-link ${activePage === 'contact' ? 'is-active' : ''}" href="./contact.html">${pt(locale, 'nav.contact')}</a>
            </div>
          </nav>
        </header>
      `;

      headerMount.querySelectorAll('[data-shell-lang]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const next = btn.dataset.shellLang;
          if (!SUPPORTED_LOCALES.includes(next)) return;
          locale = next;
          window.localStorage.setItem(STORAGE_LOCALE, next);
          const url = new URL(window.location.href);
          url.searchParams.set('lang', next);
          window.history.replaceState({}, '', url.toString());
          renderHeaderFooter();
          onLocaleChange?.(locale);
        });
      });

      document.getElementById('shell-theme-btn')?.addEventListener('click', () => {
        theme = theme === 'dark' ? 'light' : 'dark';
        window.localStorage.setItem(STORAGE_THEME, theme);
        applyTheme();
      });

      const menuBtn = document.getElementById('shell-menu-btn');
      const mobileNav = document.getElementById('shell-mobile-nav');
      const closeMobileNav = () => {
        if (mobileNav && !mobileNav.hidden) {
          mobileNav.hidden = true;
          menuBtn?.setAttribute('aria-expanded', 'false');
        }
      };
      menuBtn?.addEventListener('click', () => {
        const isHidden = mobileNav.hidden;
        mobileNav.hidden = !isHidden;
        menuBtn.setAttribute('aria-expanded', String(isHidden));
      });
      mobileNav?.addEventListener('click', (e) => {
        if (e.target.closest('a')) closeMobileNav();
      });
      if (!window.__visagoShellBound) {
        window.__visagoShellBound = true;
        window.addEventListener('resize', () => {
          if (window.innerWidth >= 1180) {
            const nav = document.getElementById('shell-mobile-nav');
            if (nav && !nav.hidden) {
              nav.hidden = true;
              document.getElementById('shell-menu-btn')?.setAttribute('aria-expanded', 'false');
            }
          }
        });
        document.addEventListener('keydown', (e) => {
          if (e.key === 'Escape') {
            const nav = document.getElementById('shell-mobile-nav');
            if (nav && !nav.hidden) {
              nav.hidden = true;
              document.getElementById('shell-menu-btn')?.setAttribute('aria-expanded', 'false');
            }
          }
        });
      }
    }

    const footerMount = document.getElementById('site-footer-mount');
    if (footerMount) {
      footerMount.innerHTML = `
        <footer class="site-footer">
          <div class="container">
            <div class="footer-grid">
              <div>
                <div class="footer-brand-row">
                  <div class="brand-logo-wrap" style="width: 48px; height: 48px;">
                    <img src="./assets/visago-logo.png" alt="Visago logo" width="40" height="40" />
                  </div>
                  <span class="brand-name" style="color: #FFFFFF;">Visago</span>
                </div>
                <p style="margin: 0; font-size: var(--text-sm); color: rgba(255, 255, 255, 0.72); max-width: 38ch;">${t(locale, 'footer.tagline')}</p>
              </div>

              <div>
                <h3 class="footer-heading">${pt(locale, 'footer.col.explore')}</h3>
                <ul class="footer-links">
                  <li><a href="./index.html">${pt(locale, 'nav.home')}</a></li>
                  <li><a href="./concours.html">${pt(locale, 'nav.concours')}</a></li>
                  <li><a href="./scholarships.html">${pt(locale, 'nav.scholarships')}</a></li>
                  <li><a href="./recruiters.html">${pt(locale, 'nav.recruiters')}</a></li>
                </ul>
              </div>

              <div>
                <h3 class="footer-heading">${pt(locale, 'footer.col.tools')}</h3>
                <ul class="footer-links">
                  <li><a href="./tools.html#salary">${pt(locale, 'tools.tab.salary')}</a></li>
                  <li><a href="./tools.html#severance">${pt(locale, 'tools.tab.severance')}</a></li>
                  <li><a href="./tools.html#overtime">${pt(locale, 'tools.tab.overtime')}</a></li>
                  <li><a href="./tools.html#leave">${pt(locale, 'tools.tab.leave')}</a></li>
                  <li><a href="./guides.html">${pt(locale, 'nav.guides')}</a></li>
                </ul>
              </div>

              <div>
                <h3 class="footer-heading">${pt(locale, 'footer.col.company')}</h3>
                <ul class="footer-links">
                  <li><a href="./about.html">${pt(locale, 'nav.about')}</a></li>
                  <li><a href="./contact.html">${pt(locale, 'nav.contact')}</a></li>
                  <li><a href="./privacy.html">${pt(locale, 'nav.privacy')}</a></li>
                  <li><a href="./terms.html">${pt(locale, 'nav.terms')}</a></li>
                </ul>
              </div>
            </div>

            <div class="footer-bottom">
              <span>${t(locale, 'footer.copyright', { year: 2026 })}</span>
              <span>AR · FR · EN · ES</span>
            </div>
          </div>
        </footer>
      `;
    }

    applyTheme();
    applyGlobalConfig();
  }

  renderHeaderFooter();
  onLocaleChange?.(locale);

  fetch('./data/site-config.json', { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : null))
    .then((cfg) => {
      if (cfg) {
        siteConfig = cfg;
        applyGlobalConfig();
      }
    })
    .catch(() => {});

  return {
    getLocale: () => locale,
    toast: (msg) => {
      let el = document.getElementById('toast');
      if (!el) {
        el = document.createElement('div');
        el.id = 'toast';
        el.className = 'toast';
        document.body.appendChild(el);
      }
      el.textContent = msg;
      el.classList.add('is-visible');
      window.clearTimeout(el._t);
      el._t = window.setTimeout(() => el.classList.remove('is-visible'), 2500);
    },
  };
}
