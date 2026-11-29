import { initSharedShell } from './layout.js';
import { pt } from './pages-i18n.js';

let locale = 'ar';
let activeTab = 'post';
let shell;

const LABELS = {
  ar: {
    company: 'اسم الشركة أو المؤسسة',
    jobTitle: 'عنوان المنصب',
    city: 'المدينة / الدولة',
    contract: 'نوع العقد',
    salary: 'الأجر أو المزايا (اختياري)',
    desc: 'وصف موجز للمهام والشروط',
    previewTitle: 'معاينة فورية لبطاقة العرض على فيزاغو',
    cvName: 'الاسم الكامل',
    cvHeadline: 'المسمى المهني / الدبلوم',
    cvCity: 'المدينة الحالية',
    cvLangs: 'اللغات المتقنة',
    cvTarget: 'الهدف المهني (المغرب / كندا / أوروبا)',
    cvPreview: 'بطاقتك المهنية الجاهزة على فيزاغو',
  },
  fr: {
    company: 'Entreprise ou Organisme',
    jobTitle: 'Intitulé du poste',
    city: 'Ville / Pays',
    contract: 'Type de contrat',
    salary: 'Rémunération / Avantages (optionnel)',
    desc: 'Résumé des missions et profil recherché',
    previewTitle: 'Aperçu en direct de votre annonce Visago',
    cvName: 'Nom complet',
    cvHeadline: 'Titre professionnel / Diplôme',
    cvCity: 'Ville actuelle',
    cvLangs: 'Langues maîtrisées',
    cvTarget: 'Mobilité visée (Maroc / Canada / Europe)',
    cvPreview: 'Votre fiche candidat prête sur Visago',
  },
  en: {
    company: 'Company or Organization',
    jobTitle: 'Job Title',
    city: 'City / Country',
    contract: 'Contract Type',
    salary: 'Compensation / Perks (Optional)',
    desc: 'Role overview and requirements',
    previewTitle: 'Live Preview on Visago Job Board',
    cvName: 'Full Name',
    cvHeadline: 'Headline / Degree',
    cvCity: 'Current City',
    cvLangs: 'Languages Spoken',
    cvTarget: 'Target Mobility (Morocco / Canada / Europe)',
    cvPreview: 'Your Candidate Snapshot on Visago',
  },
  es: {
    company: 'Empresa u Organización',
    jobTitle: 'Título del puesto',
    city: 'Ciudad / País',
    contract: 'Tipo de contrato',
    salary: 'Remuneración / Beneficios (Opcional)',
    desc: 'Resumen de funciones y requisitos',
    previewTitle: 'Vista previa en vivo en Visago',
    cvName: 'Nombre completo',
    cvHeadline: 'Titular profesional / Título',
    cvCity: 'Ciudad actual',
    cvLangs: 'Idiomas',
    cvTarget: 'Movilidad objetivo (Marruecos / Canadá / Europa)',
    cvPreview: 'Tu ficha profesional en Visago',
  },
};

function switchTab(tab) {
  activeTab = tab;
  document.querySelectorAll('[data-rec-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.recTab === tab)));
  document.getElementById('panel-post').hidden = tab !== 'post';
  document.getElementById('panel-cv').hidden = tab !== 'cv';
}

function renderLabels() {
  document.querySelectorAll('[data-pt]').forEach((el) => {
    el.textContent = pt(locale, el.getAttribute('data-pt'));
  });
  const L = LABELS[locale] || LABELS.ar;
  Object.entries(L).forEach(([k, v]) => {
    const el = document.querySelector(`[data-rl="${k}"]`);
    if (el) el.textContent = v;
  });
  updateJobPreview();
  updateCvPreview();
}

function updateJobPreview() {
  const company = document.getElementById('rec-company')?.value.trim() || 'Visago Partner Corp';
  const title = document.getElementById('rec-title')?.value.trim() || (locale === 'ar' ? 'مهندس تطوير برمجيات Full-Stack' : 'Full-Stack Software Engineer');
  const city = document.getElementById('rec-city')?.value.trim() || (locale === 'ar' ? 'الدار البيضاء / هجين' : 'Casablanca / Hybrid');
  const contract = document.getElementById('rec-contract')?.value || 'CDI';
  const salary = document.getElementById('rec-salary')?.value.trim() || '16,000 MAD/mo';
  const desc = document.getElementById('rec-desc')?.value.trim() || (locale === 'ar' ? 'فرصة مهنية مميزة ضمن فريق دولي متطور مع مزايا تحفيزية.' : 'High-impact role inside a modern engineering squad.');

  const host = document.getElementById('rec-job-preview');
  if (!host) return;
  const initials = company.split(/\s+/).map((w) => w[0]).join('').slice(0, 3).toUpperCase() || 'VP';
  host.innerHTML = `
    <article class="job-card">
      <div class="job-card-top">
        <div class="org-lockup">
          <div class="org-avatar" style="background: var(--brand-blue-600);">${initials}</div>
          <div class="org-info">
            <div class="org-name">${company}</div>
            <div class="job-source-tag">Visago · Featured Employer</div>
          </div>
        </div>
        <span class="badge badge-blue">${contract}</span>
      </div>
      <h3 style="margin: 0 0 8px; font-family: var(--font-display);">${title}</h3>
      <p class="job-summary">${desc}</p>
      <div class="badge-row">
        <span class="badge badge-neutral">${city}</span>
        <span class="badge badge-emerald">${salary}</span>
      </div>
    </article>
  `;
}

function updateCvPreview() {
  const name = document.getElementById('cv-name')?.value.trim() || (locale === 'ar' ? 'سلمى بنعلي' : 'Salma Benali');
  const headline = document.getElementById('cv-headline')?.value.trim() || (locale === 'ar' ? 'مهندسة دولة في البيانات والذكاء الاصطناعي (Bac+5)' : 'State Engineer in Data & AI (Bac+5)');
  const city = document.getElementById('cv-city')?.value.trim() || 'Rabat, Morocco';
  const langs = document.getElementById('cv-langs')?.value.trim() || 'AR · FR · EN';
  const target = document.getElementById('cv-target')?.value.trim() || 'Morocco / Europe / Canada';

  const host = document.getElementById('rec-cv-preview');
  if (!host) return;
  host.innerHTML = `
    <div class="content-card">
      <div class="badge-row"><span class="badge badge-emerald">Visago Talent Profile</span><span class="badge badge-blue">${langs}</span></div>
      <h3 style="margin: 8px 0 4px; font-family: var(--font-display); font-size: var(--text-xl);">${name}</h3>
      <p style="margin: 0 0 12px; font-weight: 600; color: var(--brand-blue-600); font-size: var(--text-sm);">${headline}</p>
      <p style="margin: 0 0 6px; font-size: var(--text-sm); color: var(--ink-secondary);">📍 ${city}</p>
      <p style="margin: 0; font-size: var(--text-sm); color: var(--ink-secondary);">🌍 ${target}</p>
    </div>
  `;
}

document.querySelectorAll('[data-rec-tab]').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.recTab)));
['rec-company', 'rec-title', 'rec-city', 'rec-contract', 'rec-salary', 'rec-desc'].forEach((id) =>
  document.getElementById(id)?.addEventListener('input', updateJobPreview)
);
['cv-name', 'cv-headline', 'cv-city', 'cv-langs', 'cv-target'].forEach((id) =>
  document.getElementById(id)?.addEventListener('input', updateCvPreview)
);

document.getElementById('rec-post-form')?.addEventListener('submit', (e) => {
  e.preventDefault();
  shell?.toast(pt(locale, 'rec.successJob'));
});
document.getElementById('rec-cv-form')?.addEventListener('submit', (e) => {
  e.preventDefault();
  window.localStorage.setItem('visago_candidate_profile', JSON.stringify({
    name: document.getElementById('cv-name')?.value,
    headline: document.getElementById('cv-headline')?.value,
    city: document.getElementById('cv-city')?.value,
  }));
  shell?.toast(pt(locale, 'rec.successCv'));
});

shell = initSharedShell({
  activePage: 'recruiters',
  pageTitleKey: 'rec.pageTitle',
  onLocaleChange: (loc) => {
    locale = loc;
    renderLabels();
  },
});
