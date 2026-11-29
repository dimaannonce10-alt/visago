import { initSharedShell } from './layout.js';
import { pt } from './pages-i18n.js';

const SCHOLARSHIPS = [
  {
    id: 'erasmus',
    region: 'europe',
    fullFunding: true,
    country: { ar: 'الاتحاد الأوروبي (عدة دول)', fr: 'Union Européenne (Multi-pays)', en: 'European Union (Multi-country)', es: 'Unión Europea (Multipaís)' },
    title: { ar: 'منحة إيراسموس موندوس للماستر المشترك (Erasmus+)', fr: 'Bourses Erasmus Mundus Joint Masters (UE)', en: 'Erasmus Mundus Joint Masters Scholarships', es: 'Becas Erasmus Mundus Joint Masters (UE)' },
    level: { ar: 'ماستر (Bac+3 فأكثر)', fr: 'Master (Bac+3 et +)', en: 'Master’s Degree', es: 'Máster' },
    funding: { ar: 'تمويل كامل + 1,400 €/شهر + سفر', fr: '100 % financée + 1 400 €/mois + vol', en: 'Full Tuition + €1,400/mo + Travel', es: 'Matrícula + 1.400 €/mes + vuelo' },
    window: { ar: 'أكتوبر – فبراير سنوياً', fr: 'Octobre – Février (annuel)', en: 'October – February (Annual)', es: 'Octubre – Febrero (Anual)' },
    desc: {
      ar: 'برنامج أوروبي مرموق يتيح الدراسة في جامعتين إلى ثلاث جامعات أوروبية مع تغطية شاملة للرسوم والسكن وتذاكر السفر والتأمين.',
      fr: 'Programme européen d’excellence permettant d’étudier dans 2 à 3 universités européennes avec prise en charge totale.',
      en: 'Flagship EU merit scholarship funding study across 2–3 European universities with tuition waiver, monthly stipend, travel, and insurance.',
      es: 'Programa europeo de excelencia para cursar un máster en 2 o 3 universidades europeas con financiación integral.',
    },
    url: 'https://erasmus-plus.ec.europa.eu/',
  },
  {
    id: 'eiffel',
    region: 'europe',
    fullFunding: true,
    country: { ar: 'فرنسا', fr: 'France', en: 'France', es: 'Francia' },
    title: { ar: 'منحة إيفل للتميز (France Excellence Eiffel)', fr: 'Bourse d’Excellence Eiffel (Campus France)', en: 'France Excellence Eiffel Scholarship', es: 'Beca de Excelencia Eiffel (Francia)' },
    level: { ar: 'ماستر ودكتوراه', fr: 'Master & Doctorat', en: 'Master & PhD', es: 'Máster y Doctorado' },
    funding: { ar: '1,181 € – 1,800 €/شهر + سفر + سكن', fr: '1 181 € à 1 800 €/mois + vol + logement', en: '€1,181–€1,800/mo + Travel & Health', es: '1.181 €–1.800 €/mes + vuelo y seguro' },
    window: { ar: 'أكتوبر – يناير', fr: 'Octobre – Janvier', en: 'October – January', es: 'Octubre – Enero' },
    desc: {
      ar: 'منحة وزارة الخارجية الفرنسية لاستقطاب المتفوقين الدوليين في الهندسة، الاقتصاد، القانون والعلوم السياسية.',
      fr: 'Programme du Ministère français des Affaires étrangères pour les meilleurs profils en ingénierie, économie, droit et sciences.',
      en: 'French Ministry of Foreign Affairs scholarship for top international students in engineering, economics, law, and sciences.',
      es: 'Programa del Ministerio francés de Exteriores para estudiantes sobresalientes en ingeniería, economía, derecho y ciencias.',
    },
    url: 'https://www.campusfrance.org/',
  },
  {
    id: 'daad',
    region: 'europe',
    fullFunding: true,
    country: { ar: 'ألمانيا', fr: 'Allemagne', en: 'Germany', es: 'Alemania' },
    title: { ar: 'منح الهيئة الألمانية للتبادل الأكاديمي (DAAD EPOS)', fr: 'Bourses DAAD Allemagne (Master & Recherche)', en: 'DAAD Germany Postgraduate Scholarships', es: 'Becas DAAD Alemania (Máster e Investigación)' },
    level: { ar: 'ماستر / دكتوراه (خبرة سنتين)', fr: 'Master / Doctorat', en: 'Master’s / PhD', es: 'Máster / Doctorado' },
    funding: { ar: '934 € – 1,300 €/شهر + تأمين + سفر', fr: '934 € à 1 300 €/mois + assurance + vol', en: '€934–€1,300/mo + Health & Flights', es: '934 €–1.300 €/mes + seguro y vuelo' },
    window: { ar: 'غشت – نونبر', fr: 'Août – Novembre', en: 'August – November', es: 'Agosto – Noviembre' },
    desc: {
      ar: 'تمويل ألماني شامل للدراسة بالجامعات الألمانية الحكومية مع مسار قوي للاندماج بسوق الشغل الأوروبي بعد التخرج.',
      fr: 'Financement complet dans les universités publiques allemandes avec visa de recherche d’emploi de 18 mois après diplôme.',
      en: 'Comprehensive German government funding for public universities plus an 18-month post-graduation job-seeker residence permit.',
      es: 'Financiación completa en universidades públicas alemanas con permiso de búsqueda de empleo de 18 meses tras graduarse.',
    },
    url: 'https://www.daad.de/',
  },
  {
    id: 'chevening',
    region: 'europe',
    fullFunding: true,
    country: { ar: 'المملكة المتحدة', fr: 'Royaume-Uni', en: 'United Kingdom', es: 'Reino Unido' },
    title: { ar: 'منحة تشيفنينغ البريطانية (Chevening)', fr: 'Bourse Chevening du Gouvernement Britannique', en: 'UK Government Chevening Scholarship', es: 'Beca Chevening del Gobierno Británico' },
    level: { ar: 'ماستر (سنة واحدة)', fr: 'Master (1 an)', en: '1-Year Master’s', es: 'Máster (1 año)' },
    funding: { ar: 'تمويل كامل 100% + فيزا + إقامة', fr: '100 % financée (frais, visa, vie, vol)', en: '100% Funded (Tuition, Visa, Stipend, Airfare)', es: '100 % financiada (matrícula, visa, vuelo)' },
    window: { ar: 'غشت – نونبر', fr: 'Août – Novembre', en: 'August – November', es: 'Agosto – Noviembre' },
    desc: {
      ar: 'منحة قيادية ممولة بالكامل من الحكومة البريطانية تغطي أي جامعة في المملكة المتحدة للخريجين ذوي خبرة مهنية لا تقل عن سنتين.',
      fr: 'Bourse de leadership couvrant 100 % des frais d’un Master au Royaume-Uni pour diplômés ayant 2 ans d’expérience.',
      en: 'Fully funded UK leadership scholarship covering any accredited British university for graduates with 2+ years of experience.',
      es: 'Beca de liderazgo totalmente financiada para cursar un máster en cualquier universidad británica.',
    },
    url: 'https://www.chevening.org/',
  },
  {
    id: 'quebec-pbeee',
    region: 'northamerica',
    fullFunding: true,
    country: { ar: 'كندا (كيبيك)', fr: 'Canada (Québec)', en: 'Canada (Québec)', es: 'Canadá (Quebec)' },
    title: { ar: 'منح التميز للطلبة الأجانب بكندا (PBEEE / إيعفاء الرسوم)', fr: 'Bourses d’Excellence Québec (PBEEE & Exemptions)', en: 'Québec Merit Scholarships for Foreign Students (PBEEE)', es: 'Becas de Excelencia de Quebec (PBEEE)' },
    level: { ar: 'ماستر، دكتوراه وتكوين مهني', fr: 'Master, Doctorat & Formation Technique', en: 'Master, PhD & Technical Studies', es: 'Máster, Doctorado y Técnico' },
    funding: { ar: '25,000 $ CAD/سنة + إعفاء الرسوم', fr: '25 000 $ CAD/an + exemption frais majorés', en: '25,000 CAD/yr + Tuition Waiver', es: '25.000 CAD/año + exención de tasas' },
    window: { ar: 'شتنبر – يناير', fr: 'Septembre – Janvier', en: 'September – January', es: 'Septiembre – Enero' },
    desc: {
      ar: 'إعفاء من الرسوم الدراسية الإضافية ومنح تميز في جامعات مونتريال وكيبيك مع مسار عمل بعد التخرج (PGWP).',
      fr: 'Exemption des frais de scolarité majorés et bourses d’excellence au Québec ouvrant droit au permis de travail postdiplôme.',
      en: 'Merit fellowships and international tuition exemptions in Québec leading directly to Canada’s Post-Graduation Work Permit (PGWP).',
      es: 'Becas de mérito y exención de tasas internacionales en Quebec con acceso al permiso de trabajo postgraduación.',
    },
    url: 'https://frq.gouv.qc.ca/',
  },
  {
    id: 'um6p',
    region: 'morocco',
    fullFunding: true,
    country: { ar: 'المغرب (بنجرير والرباط)', fr: 'Maroc (Benguérir & Rabat)', en: 'Morocco (Benguerir & Rabat)', es: 'Marruecos (Benguerir y Rabat)' },
    title: { ar: 'منح التميز بجامعة محمد السادس متعددة التخصصات (UM6P)', fr: 'Bourses d’Excellence & Sociales UM6P', en: 'UM6P Merit & Social Excellence Scholarships', es: 'Becas de Excelencia UM6P (Marruecos)' },
    level: { ar: 'إجازة، هندسة، ماستر ودكتوراه', fr: 'Bachelor, Ingénieur, Master & PhD', en: 'Bachelor, Engineering, Master & PhD', es: 'Grado, Ingeniería, Máster y Doctorado' },
    funding: { ar: 'إعفاء حتى 100% + إقامة جامعية', fr: 'Couverture jusqu’à 100 % + résidence', en: 'Up to 100% Tuition + Campus Housing', es: 'Hasta 100 % matrícula + residencia' },
    window: { ar: 'مارس – يونيو', fr: 'Mars – Juin', en: 'March – June', es: 'Marzo – Junio' },
    desc: {
      ar: 'تمويل للطلبة المتفوقين في الذكاء الاصطناعي، الهندسة، الطاقات الخضراء، الحكامة وإدارة الأعمال بحرم بنجرير والرباط.',
      fr: 'Bourses de mérite et sociales pour les filières IA, ingénierie, énergies vertes, gouvernance et business à Benguérir et Rabat.',
      en: 'Merit and need-based scholarships across AI, engineering, green energy, public policy, and business in Benguerir and Rabat.',
      es: 'Becas de mérito en IA, ingeniería, energías verdes, gobernanza y negocios en Benguerir y Rabat.',
    },
    url: 'https://www.um6p.ma/',
  },
  {
    id: 'mext',
    region: 'morocco',
    fullFunding: true,
    country: { ar: 'اليابان', fr: 'Japon', en: 'Japan', es: 'Japón' },
    title: { ar: 'منحة الحكومة اليابانية (MEXT) عبر السفارة بالرباط', fr: 'Bourse du Gouvernement Japonais (MEXT)', en: 'Japanese Government MEXT Scholarship', es: 'Beca del Gobierno de Japón (MEXT)' },
    level: { ar: 'إجازة، ماستر، دكتوراه وتقني', fr: 'Licence, Master, Doctorat & Technique', en: 'Undergraduate, Master, PhD & Tech', es: 'Grado, Máster, Doctorado y Técnico' },
    funding: { ar: 'تمويل شامل 100% + تذاكر + منحة شهرية', fr: '100 % financée + billet + allocation mensuelle', en: '100% Tuition + Monthly Allowance + Airfare', es: '100 % financiada + mensualidad + vuelos' },
    window: { ar: 'أبريل – ماي', fr: 'Avril – Mai', en: 'April – May', es: 'Abril – Mayo' },
    desc: {
      ar: 'منحة حكومية يابانية شاملة مفتوحة للطلبة المغاربة عبر سفارة اليابان بالرباط مع سنة تحضيرية للغة اليابانية.',
      fr: 'Programme officiel du gouvernement japonais via l’Ambassade à Rabat couvrant intégralement frais, voyage et année de langue.',
      en: 'Official Japanese government scholarship open to Moroccan applicants via the Embassy in Rabat including preparatory language year.',
      es: 'Beca oficial japonesa tramitada vía Embajada en Rabat con cobertura total e idioma preparatorio.',
    },
    url: 'https://www.ma.emb-japan.go.jp/',
  },
];

let locale = 'ar';
let activeFilter = 'all';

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
        <div class="badge-row" style="margin-block-end: var(--space-3);">
          <span class="badge badge-emerald">${s.funding[locale] || s.funding.ar}</span>
          <span class="badge badge-blue">${s.country[locale] || s.country.ar}</span>
        </div>
        <h3 style="margin: 0 0 8px; font-family: var(--font-display); font-size: 1.1rem; line-height: 1.35;">
          ${s.title[locale] || s.title.ar}
        </h3>
        <p style="margin: 0 0 var(--space-4); font-size: var(--text-sm); color: var(--ink-secondary); flex: 1;">
          ${s.desc[locale] || s.desc.ar}
        </p>
        <ul class="job-meta-list">
          <li class="job-meta-item"><strong>${pt(locale, 'schol.level')}:</strong> <span>${s.level[locale] || s.level.ar}</span></li>
          <li class="job-meta-item"><strong>${pt(locale, 'schol.deadline')}:</strong> <span>${s.window[locale] || s.window.ar}</span></li>
        </ul>
        <a href="${s.url}" target="_blank" rel="noopener noreferrer" class="btn btn-primary" style="width: 100%;">
          ${pt(locale, 'schol.visitOfficial')}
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

initSharedShell({
  activePage: 'scholarships',
  pageTitleKey: 'schol.pageTitle',
  onLocaleChange: (loc) => {
    locale = loc;
    render();
  },
});
