import { initSharedShell } from './layout.js';
import { pt } from './pages-i18n.js';
import { formatCivilDate, formatNumber, tPlural } from './i18n.js';

const QCM_BANK = [
  {
    track: 'law',
    q: {
      ar: 'كم عدد الجهات الإدارية في التقسيم الترابي للمملكة المغربية منذ سنة 2015؟',
      fr: 'Combien de régions compte le découpage territorial du Royaume du Maroc depuis 2015 ?',
      en: 'How many administrative regions make up Morocco’s territorial division since 2015?',
      es: '¿Cuántas regiones administrativas integran la división territorial de Marruecos desde 2015?',
    },
    options: {
      ar: ['10 جهات', '12 جهة', '16 جهة', '14 جهة'],
      fr: ['10 régions', '12 régions', '16 régions', '14 régions'],
      en: ['10 regions', '12 regions', '16 regions', '14 regions'],
      es: ['10 regiones', '12 regiones', '16 regiones', '14 regiones'],
    },
    correct: 1,
    explain: {
      ar: 'بموجب المرسوم رقم 2.15.40 لسنة 2015، ينقسم المغرب إلى 12 جهة في إطار الجهوية المتقدمة.',
      fr: 'Selon le décret n° 2.15.40 de 2015, le Maroc est organisé en 12 régions dans le cadre de la régionalisation avancée.',
      en: 'Under Decree No. 2.15.40 (2015), Morocco is organized into 12 regions under advanced regionalization.',
      es: 'Según el decreto 2.15.40 de 2015, Marruecos se divide en 12 regiones bajo la regionalización avanzada.',
    },
  },
  {
    track: 'law',
    q: {
      ar: 'ما هي المؤسسة الدستورية المكلفة بمراقبة مالية الجماعات الترابية وتنفيذ قوانين المالية بالمغرب؟',
      fr: 'Quelle institution constitutionnelle contrôle les finances publiques et les collectivités territoriales au Maroc ?',
      en: 'Which constitutional institution audits public finances and territorial authorities in Morocco?',
      es: '¿Qué institución constitucional audita las finanzas públicas y entidades territoriales en Marruecos?',
    },
    options: {
      ar: ['مجلس المنافسة', 'المجلس الأعلى للحسابات', 'المجلس الاقتصادي والاجتماعي', 'الهيئة العليا للاتصال'],
      fr: ['Conseil de la Concurrence', 'Cour des Comptes', 'CESE', 'HACA'],
      en: ['Competition Council', 'Court of Accounts (Cour des Comptes)', 'CESE', 'HACA'],
      es: ['Consejo de Competencia', 'Tribunal de Cuentas', 'CESE', 'HACA'],
    },
    correct: 1,
    explain: {
      ar: 'ينص الفصل 147 من دستور 2011 على أن المجلس الأعلى للحسابات هو الهيئة العليا لمراقبة المالية العمومية.',
      fr: 'L’article 147 de la Constitution de 2011 désigne la Cour des Comptes comme institution supérieure de contrôle des finances publiques.',
      en: 'Article 147 of the 2011 Constitution designates the Court of Accounts as the supreme public finance audit body.',
      es: 'El artículo 147 de la Constitución de 2011 designa al Tribunal de Cuentas como órgano supremo de control financiero.',
    },
  },
  {
    track: 'law',
    q: {
      ar: 'في الوظيفة العمومية المغربية، ما هو السلم الإداري المخصص عادة لخريجي الماستر أو مهندسي الدولة؟',
      fr: 'Dans la fonction publique marocaine, à quelle échelle sont recrutés les titulaires d’un Master ou diplôme d’Ingénieur d’État ?',
      en: 'In Moroccan civil service recruitment, which pay scale corresponds to Master’s or State Engineering graduates?',
      es: 'En la función pública marroquí, ¿qué escala corresponde a titulados de Máster o Ingeniería Estatal?',
    },
    options: {
      ar: ['السلم 8', 'السلم 9', 'السلم 10', 'السلم 11'],
      fr: ['Échelle 8', 'Échelle 9', 'Échelle 10', 'Échelle 11'],
      en: ['Scale 8', 'Scale 9', 'Scale 10', 'Scale 11'],
      es: ['Escala 8', 'Escala 9', 'Escala 10', 'Escala 11'],
    },
    correct: 3,
    explain: {
      ar: 'يتم توظيف حاملي الماستر كمتصرفين من الدرجة الثانية ومهندسي الدولة في السلم 11 (بينما الإجازة في السلم 10 والتقني المتخصص في السلم 9).',
      fr: 'Les Masters (Administrateurs 2e grade) et Ingénieurs d’État accèdent à l’échelle 11 (Licence : échelle 10 ; Bac+2 : échelle 9).',
      en: 'Master’s (2nd-grade Administrators) and State Engineers enter at Scale 11 (Bachelor’s: Scale 10; Bac+2: Scale 9).',
      es: 'Los Máster e Ingenieros Estatales acceden a la escala 11 (Grado: escala 10; Técnico Superior: escala 9).',
    },
  },
  {
    track: 'culture',
    q: {
      ar: 'ما هي المدة القانونية الأسبوعية للعمل في القطاع غير الفلاحي حسب مدونة الشغل المغربية؟',
      fr: 'Quelle est la durée légale hebdomadaire du travail dans le secteur non agricole selon le Code du travail marocain ?',
      en: 'What is the statutory weekly working duration in Morocco’s non-agricultural sector under the Labor Code?',
      es: '¿Cuál es la jornada laboral semanal legal en el sector no agrícola según el Código del Trabajo de Marruecos?',
    },
    options: {
      ar: ['35 ساعة', '40 ساعة', '44 ساعة', '48 ساعة'],
      fr: ['35 heures', '40 heures', '44 heures', '48 heures'],
      en: ['35 hours', '40 hours', '44 hours', '48 hours'],
      es: ['35 horas', '40 horas', '44 horas', '48 horas'],
    },
    correct: 2,
    explain: {
      ar: 'تحدد المادة 184 من مدونة الشغل مدة العمل العادية في 44 ساعة أسبوعياً (أي 2288 ساعة سنوياً أو 191 ساعة شهرياً).',
      fr: 'L’article 184 du Code du travail fixe la durée normale à 44 h/semaine (2 288 h/an, soit 191 h/mois).',
      en: 'Article 184 of Law 65-99 sets standard working time at 44 hours/week (2,288 hours/year, or 191 hours/month).',
      es: 'El artículo 184 fija la jornada estándar en 44 horas semanales (2.288 horas/año o 191 horas/mes).',
    },
  },
  {
    track: 'culture',
    q: {
      ar: 'ما هو أكبر ميناء للحاويات في إفريقيا والبحر الأبيض المتوسط ويقع شمال المغرب؟',
      fr: 'Quel est le premier port à conteneurs d’Afrique et de Méditerranée situé au nord du Maroc ?',
      en: 'Which port in northern Morocco ranks as the largest container port in Africa and the Mediterranean?',
      es: '¿Cuál es el mayor puerto de contenedores de África y el Mediterráneo ubicado al norte de Marruecos?',
    },
    options: {
      ar: ['ميناء الدار البيضاء', 'ميناء طنجة المتوسط', 'ميناء أكادير', 'ميناء الجرف الأصفر'],
      fr: ['Port de Casablanca', 'Tanger Med', 'Port d’Agadir', 'Port de Jorf Lasfar'],
      en: ['Port of Casablanca', 'Tanger Med', 'Port of Agadir', 'Port of Jorf Lasfar'],
      es: ['Puerto de Casablanca', 'Tánger Med', 'Puerto de Agadir', 'Puerto de Jorf Lasfar'],
    },
    correct: 1,
    explain: {
      ar: 'يعد مركب ميناء طنجة المتوسط منصة لوجستية عالمية تربط أكثر من 180 ميناءً دولياً.',
      fr: 'Le complexe portuaire Tanger Med est un hub logistique mondial connecté à plus de 180 ports internationaux.',
      en: 'Tanger Med is Africa’s leading industrial-port complex, connected to over 180 global ports.',
      es: 'Tánger Med es el principal complejo portuario de África, conectado con más de 180 puertos mundiales.',
    },
  },
  {
    track: 'culture',
    q: {
      ar: 'ما هو البنك المركزي للمملكة المغربية المسؤول عن السياسة النقدية وإصدار العملة؟',
      fr: 'Quelle est la banque centrale du Royaume du Maroc chargée de la politique monétaire ?',
      en: 'What is the name of Morocco’s central bank responsible for monetary policy?',
      es: '¿Cómo se llama el banco central de Marruecos responsable de la política monetaria?',
    },
    options: {
      ar: ['صندوق الإيداع والتدبير', 'بنك المغرب (Bank Al-Maghrib)', 'الخزينة العامة', 'التجاري وفا بنك'],
      fr: ['CDG', 'Bank Al-Maghrib', 'Trésorerie Générale', 'Attijariwafa Bank'],
      en: ['CDG', 'Bank Al-Maghrib', 'General Treasury', 'Attijariwafa Bank'],
      es: ['CDG', 'Bank Al-Maghrib', 'Tesorería General', 'Attijariwafa Bank'],
    },
    correct: 1,
    explain: {
      ar: 'تأسس بنك المغرب سنة 1959 وهو المؤسسة العمومية المستقلة المسؤولة عن استقرار الأسعار والسياسة النقدية.',
      fr: 'Créée en 1959, Bank Al-Maghrib est la banque centrale indépendante chargée de la stabilité des prix.',
      en: 'Founded in 1959, Bank Al-Maghrib is Morocco’s independent central bank overseeing monetary stability.',
      es: 'Fundado en 1959, Bank Al-Maghrib es el banco central independiente encargado de la estabilidad de precios.',
    },
  },
  {
    track: 'logic',
    q: {
      ar: 'أكمل المتتالية العددية التالية: 3 ، 6 ، 12 ، 24 ، 48 ، ...؟',
      fr: 'Complétez la suite logique suivante : 3, 6, 12, 24, 48, ... ?',
      en: 'Complete the following number sequence: 3, 6, 12, 24, 48, ...?',
      es: 'Completa la siguiente secuencia numérica: 3, 6, 12, 24, 48, ...?',
    },
    options: {
      ar: ['72', '84', '96', '108'],
      fr: ['72', '84', '96', '108'],
      en: ['72', '84', '96', '108'],
      es: ['72', '84', '96', '108'],
    },
    correct: 2,
    explain: {
      ar: 'كل عدد يساوي ضعف العدد السابق له (×2)، وبالتالي 48 × 2 = 96.',
      fr: 'Chaque terme est multiplié par 2 : 48 × 2 = 96.',
      en: 'Each term doubles the previous value (×2), so 48 × 2 = 96.',
      es: 'Cada término se multiplica por 2: 48 × 2 = 96.',
    },
  },
  {
    track: 'logic',
    q: {
      ar: 'إذا كانت 5 آلات تنتج 5 قطع خلال 5 دقائق، فكم دقيقة تحتاج 100 آلة لإنتاج 100 قطعة؟',
      fr: 'Si 5 machines produisent 5 pièces en 5 minutes, combien de minutes faut-il à 100 machines pour produire 100 pièces ?',
      en: 'If 5 machines make 5 parts in 5 minutes, how many minutes do 100 machines take to make 100 parts?',
      es: 'Si 5 máquinas fabrican 5 piezas en 5 minutos, ¿cuántos minutos tardan 100 máquinas en fabricar 100 piezas?',
    },
    options: {
      ar: ['5 دقائق', '20 دقيقة', '50 دقيقة', '100 دقيقة'],
      fr: ['5 minutes', '20 minutes', '50 minutes', '100 minutes'],
      en: ['5 minutes', '20 minutes', '50 minutes', '100 minutes'],
      es: ['5 minutos', '20 minutos', '50 minutos', '100 minutos'],
    },
    correct: 0,
    explain: {
      ar: 'كل آلة واحدة تصنع قطعة واحدة في 5 دقائق؛ إذن 100 آلة تعمل بالتوازي تصنع 100 قطعة في 5 دقائق فقط.',
      fr: 'Chaque machine produit 1 pièce en 5 minutes ; 100 machines en parallèle produisent donc 100 pièces en 5 minutes.',
      en: 'Each machine produces 1 part in 5 minutes, so 100 machines working simultaneously produce 100 parts in 5 minutes.',
      es: 'Cada máquina fabrica 1 pieza en 5 minutos; por tanto, 100 máquinas en paralelo fabrican 100 piezas en 5 minutos.',
    },
  },
  {
    track: 'logic',
    q: {
      ar: 'حصل مرشح على زيادة بنسبة 20% على راتب 10,000 درهم، ثم خصم بنسبة 10%. ما الراتب النهائي؟',
      fr: 'Un salaire de 10 000 MAD augmente de 20 % puis diminue de 10 %. Quel est le montant final ?',
      en: 'A salary of 10,000 MAD increases by 20%, then decreases by 10%. What is the final amount?',
      es: 'Un salario de 10.000 MAD sube un 20 % y luego baja un 10 %. ¿Cuál es el importe final?',
    },
    options: {
      ar: ['10,800 درهم', '11,000 درهم', '10,500 درهم', '11,200 درهم'],
      fr: ['10 800 MAD', '11 000 MAD', '10 500 MAD', '11 200 MAD'],
      en: ['10,800 MAD', '11,000 MAD', '10,500 MAD', '11,200 MAD'],
      es: ['10.800 MAD', '11.000 MAD', '10.500 MAD', '11.200 MAD'],
    },
    correct: 0,
    explain: {
      ar: '10,000 × 1.20 = 12,000 درهم، ثم 12,000 × 0.90 = 10,800 درهم.',
      fr: '10 000 × 1,20 = 12 000 MAD, puis 12 000 × 0,90 = 10 800 MAD.',
      en: '10,000 × 1.20 = 12,000 MAD, then 12,000 × 0.90 = 10,800 MAD.',
      es: '10.000 × 1,20 = 12.000 MAD, y luego 12.000 × 0,90 = 10.800 MAD.',
    },
  },
];

const ANNUAL_CALENDAR = [
  {
    period: { ar: 'يناير – مارس', fr: 'Janvier – Mars', en: 'Jan – Mar', es: 'Ene – Mar' },
    inst: { ar: 'وزارة الصحة والحماية الاجتماعية (ISPITS والأطر)', fr: 'Ministère de la Santé (Infirmiers, Techniciens & Cadres)', en: 'Ministry of Health (Nurses, Technicians & Admins)', es: 'Ministerio de Salud (Enfermería, Técnicos y Cuadros)' },
    level: 'Bac+2 / Bac+3 / Bac+5',
  },
  {
    period: { ar: 'أبريل – يونيو', fr: 'Avril – Juin', en: 'Apr – Jun', es: 'Abr – Jun' },
    inst: { ar: 'وزارة العدل (المنتدبون والمحررون القضائيون)', fr: 'Ministère de la Justice (Attachés & Rédacteurs Judiciaires)', en: 'Ministry of Justice (Judicial Attachés & Clerks)', es: 'Ministerio de Justicia (Adjuntos y Redactores)' },
    level: 'Bac+2 / Bac+3 / Bac+5',
  },
  {
    period: { ar: 'يونيو – شتنبر', fr: 'Juin – Septembre', en: 'Jun – Sep', es: 'Jun – Sep' },
    inst: { ar: 'الأمن الوطني (DGSN)، الدرك الملكي والقوات المساعدة', fr: 'DGSN (Police), Gendarmerie Royale & Forces Auxiliaires', en: 'National Police (DGSN), Royal Gendarmerie & Security', es: 'Policía Nacional (DGSN), Gendarmería y Seguridad' },
    level: 'Bac à Bac+5',
  },
  {
    period: { ar: 'شتنبر – نونبر', fr: 'Septembre – Novembre', en: 'Sep – Nov', es: 'Sep – Nov' },
    inst: { ar: 'وزارة الاقتصاد والمالية (الضرائب، الجمارك، الخزينة) + CRMEF التعليم', fr: 'Ministère des Finances (DGI, Douanes, TGR) & Enseignement (CRMEF)', en: 'Ministry of Finance (Tax, Customs, Treasury) & Teaching (CRMEF)', es: 'Ministerio de Finanzas (Hacienda, Aduanas) y Educación (CRMEF)' },
    level: 'Bac+2 / Bac+3 / Bac+5',
  },
  {
    period: { ar: 'طوال السنة', fr: 'Toute l’année', en: 'Year-Round', es: 'Todo el año' },
    inst: { ar: 'المؤسسات العمومية: ONCF، ONEE، NARSA، العمران والجماعات الترابية', fr: 'Établissements Publics : ONCF, ONEE, NARSA, Al Omrane & Communes', en: 'Public Agencies: ONCF, ONEE, NARSA, Al Omrane & Municipalities', es: 'Entidades Públicas: ONCF, ONEE, NARSA, Al Omrane y Municipios' },
    level: 'Bac+2 à Bac+5',
  },
];

let currentLocale = 'ar';
let publicJobs = [];
let quizState = {
  track: 'all',
  questions: [],
  index: 0,
  score: 0,
  answered: false,
  selected: -1,
  finished: false,
};

function startQuiz(track = quizState.track) {
  const pool = track === 'all' ? [...QCM_BANK] : QCM_BANK.filter((q) => q.track === track);
  quizState = {
    track,
    questions: pool,
    index: 0,
    score: 0,
    answered: false,
    selected: -1,
    finished: false,
  };
  renderQcm();
}

function renderStatic() {
  document.querySelectorAll('[data-pt]').forEach((el) => {
    el.textContent = pt(currentLocale, el.getAttribute('data-pt'));
  });
}

function renderOpenConcours() {
  const grid = document.getElementById('concours-jobs-grid');
  if (!grid) return;
  grid.innerHTML = publicJobs
    .map(
      (job) => `
      <article class="job-card">
        <div class="job-card-top">
          <div class="org-lockup">
            <div class="org-avatar" style="background: ${job.brandHue};">${job.organizationShort}</div>
            <div class="org-info">
              <div class="org-name">${job.organization}</div>
              <div class="job-source-tag">${job.sourceTag}</div>
            </div>
          </div>
          <span class="badge badge-blue">${tPlural(currentLocale, 'card.positions', job.positions)}</span>
        </div>
        <h3 style="margin: 0 0 8px; font-family: var(--font-display); font-size: 1.05rem;">${job.title[currentLocale] || job.title.ar}</h3>
        <p class="job-summary">${job.summary[currentLocale] || job.summary.ar}</p>
        <div class="job-card-footer">
          <span class="deadline-date">${job.deadline ? formatCivilDate(currentLocale, job.deadline) : ''}</span>
          <a href="./index.html?lang=${currentLocale}&job=${encodeURIComponent(job.id)}" class="btn btn-navy" style="min-height: 38px;">
            ${currentLocale === 'ar' ? 'التفاصيل والتقديم' : currentLocale === 'fr' ? 'Voir & Postuler' : currentLocale === 'es' ? 'Ver y Postular' : 'View & Apply'}
          </a>
        </div>
      </article>
    `
    )
    .join('');
}

function renderCalendar() {
  const tbody = document.getElementById('concours-calendar-body');
  if (!tbody) return;
  tbody.innerHTML = ANNUAL_CALENDAR.map(
    (row) => `
    <tr>
      <td><strong>${row.period[currentLocale] || row.period.ar}</strong></td>
      <td>${row.inst[currentLocale] || row.inst.ar}</td>
      <td><span class="badge badge-neutral">${row.level}</span></td>
    </tr>
  `
  ).join('');
}

function renderQcm() {
  const host = document.getElementById('qcm-stage');
  if (!host) return;

  document.querySelectorAll('[data-qcm-track]').forEach((btn) => {
    btn.setAttribute('aria-selected', String(btn.dataset.qcmTrack === quizState.track));
  });

  if (quizState.finished) {
    const pct = Math.round((quizState.score / quizState.questions.length) * 100);
    host.innerHTML = `
      <div style="text-align: center; padding-block: var(--space-6);">
        <span class="eyebrow-pill">${pt(currentLocale, 'concours.scoreLabel')}</span>
        <div style="font-family: var(--font-display); font-size: 3rem; font-weight: 800; color: var(--brand-blue-600); margin-block: var(--space-2);">
          ${formatNumber(currentLocale, quizState.score)} / ${formatNumber(currentLocale, quizState.questions.length)} (${pct}%)
        </div>
        <button type="button" class="btn btn-primary" id="qcm-restart-btn" style="margin-block-start: var(--space-4);">
          ${pt(currentLocale, 'concours.startBtn')}
        </button>
      </div>
    `;
    document.getElementById('qcm-restart-btn')?.addEventListener('click', () => startQuiz(quizState.track));
    return;
  }

  const item = quizState.questions[quizState.index];
  if (!item) return;
  const pct = ((quizState.index + (quizState.answered ? 1 : 0)) / quizState.questions.length) * 100;
  const opts = item.options[currentLocale] || item.options.ar;

  host.innerHTML = `
    <div style="display: flex; justify-content: space-between; align-items: center; margin-block-end: var(--space-2); font-size: var(--text-xs); font-weight: 700; color: var(--ink-muted);">
      <span>${quizState.index + 1} / ${quizState.questions.length}</span>
      <span>${pt(currentLocale, 'concours.scoreLabel')}: ${quizState.score}</span>
    </div>
    <div class="progress-track"><div class="progress-fill" style="width: ${pct}%;"></div></div>
    <h3 style="margin: var(--space-4) 0 var(--space-5); font-family: var(--font-display); font-size: var(--text-xl); line-height: 1.45;">
      ${item.q[currentLocale] || item.q.ar}
    </h3>
    <div>
      ${opts
        .map((label, idx) => {
          let cls = 'qcm-option';
          if (quizState.answered) {
            if (idx === item.correct) cls += ' is-correct';
            else if (idx === quizState.selected) cls += ' is-wrong';
          }
          return `
            <button type="button" class="${cls}" data-opt-idx="${idx}" ${quizState.answered ? 'disabled' : ''}>
              <span class="badge badge-neutral" style="font-family: var(--font-mono);">${String.fromCharCode(65 + idx)}</span>
              <span>${label}</span>
            </button>
          `;
        })
        .join('')}
    </div>
    ${
      quizState.answered
        ? `
        <div style="margin-block-start: var(--space-4); padding: var(--space-4); border-radius: var(--radius-md); background: var(--surface-subtle); font-size: var(--text-sm);">
          <strong style="display: block; margin-block-end: 4px; color: ${quizState.selected === item.correct ? 'var(--status-emerald-ink)' : 'var(--status-rose-ink)'};">
            ${pt(currentLocale, quizState.selected === item.correct ? 'concours.correct' : 'concours.wrong')}
          </strong>
          <span style="color: var(--ink-secondary);">${item.explain[currentLocale] || item.explain.ar}</span>
        </div>
        <div style="margin-block-start: var(--space-4); display: flex; justify-content: flex-end;">
          <button type="button" class="btn btn-primary" id="qcm-next-btn">
            ${pt(currentLocale, quizState.index + 1 < quizState.questions.length ? 'concours.nextBtn' : 'concours.finishBtn')}
          </button>
        </div>
      `
        : ''
    }
  `;

  host.querySelectorAll('[data-opt-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (quizState.answered) return;
      const picked = Number(btn.dataset.optIdx);
      quizState.answered = true;
      quizState.selected = picked;
      if (picked === item.correct) quizState.score += 1;
      renderQcm();
    });
  });

  document.getElementById('qcm-next-btn')?.addEventListener('click', () => {
    if (quizState.index + 1 < quizState.questions.length) {
      quizState.index += 1;
      quizState.answered = false;
      quizState.selected = -1;
    } else {
      quizState.finished = true;
    }
    renderQcm();
  });
}

document.querySelectorAll('[data-qcm-track]').forEach((btn) => {
  btn.addEventListener('click', () => startQuiz(btn.dataset.qcmTrack));
});

async function boot() {
  try {
    const res = await fetch('./data/jobs.json');
    const json = await res.json();
    publicJobs = (json.jobs || []).filter((j) => j.sectorGroup === 'public' || j.contractKey === 'concours');
  } catch (e) {
    console.error(e);
  }

  initSharedShell({
    activePage: 'concours',
    pageTitleKey: 'concours.pageTitle',
    onLocaleChange: (loc) => {
      currentLocale = loc;
      renderStatic();
      renderOpenConcours();
      renderCalendar();
      if (!quizState.questions.length) startQuiz('all');
      else renderQcm();
    },
  });
}

boot();
