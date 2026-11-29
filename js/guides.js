import { initSharedShell } from './layout.js';
import { pt } from './pages-i18n.js';

const CV_RULES = {
  ar: [
    { title: 'صفحة واحدة للخريجين الجدد، وصفحتان كحد أقصى لذوي الخبرة', body: 'يخصص المشغّلون أقل من 30 ثانية للمسح الأولي؛ اجعل العنوان والمهارات والنتائج الرقمية بارزة في الثلث العلوي.' },
    { title: 'توافق كامل مع أنظمة الفرز الآلي (ATS)', body: 'استخدم خطاً واضحاً بعمود واحد منظم وتجنب الجداول المعقدة أو الرسوم البيانية للغات، وصدّر الملف بصيغة PDF.' },
    { title: 'إنجازات مقاسة بالأرقام بدل المهام العامة', body: 'اكتب مثلاً: «تقليص وقت معالجة الملفات بنسبة 28%» بدل الاكتفاء بعبارة «مسؤول عن معالجة الملفات».' },
    { title: 'ملاءمة المعايير الدولية لعروض كندا وأوروبا', body: 'بالنسبة لكندا، أزل الصورة الشخصية والحالة العائلية والسن، واستعمل نسق السيرة الذاتية الكندية الواضح.' },
  ],
  fr: [
    { title: '1 page pour les juniors, 2 pages max pour les profils confirmés', body: 'Un recruteur parcourt un CV en 30 secondes : mettez le titre du poste, vos compétences clés et vos résultats en haut.' },
    { title: '100 % compatible avec les logiciels ATS', body: 'Privilégiez une mise en page propre en PDF, des titres standards et évitez les jauges graphiques illisibles par les robots.' },
    { title: 'Des réalisations chiffrées plutôt que des tâches vagues', body: 'Préférez « Augmentation de 22 % du portefeuille client » à « Gestion de la relation client ».' },
    { title: 'Adapter le format pour le Canada et l’Europe', body: 'Pour le Canada (format québécois/canadien), supprimez la photo, l’âge et la situation familiale.' },
  ],
  en: [
    { title: '1 page for early-career candidates, max 2 pages for seniors', body: 'Recruiters scan in under 30 seconds—lead with your target title, crisp headline summary, and measurable impact.' },
    { title: 'Clean ATS-friendly layout', body: 'Use standard section headers, clean typography, no multi-column tables or skill bars, and export as searchable PDF.' },
    { title: 'Quantify outcomes instead of listing duties', body: 'Write “Cut incident response time by 35% across 40 servers” instead of “Responsible for IT support.”' },
    { title: 'Adapt to destination-country standards', body: 'For Canadian LMIA/Express Entry applications, omit photo, date of birth, and marital status.' },
  ],
  es: [
    { title: '1 página para perfiles júnior y máximo 2 para sénior', body: 'Los reclutadores dedican menos de 30 segundos al primer filtro: destaca título objetivo y logros medibles arriba.' },
    { title: 'Diseño limpio compatible con filtros ATS', body: 'Usa encabezados estándar, tipografía clara, sin barras gráficas de idiomas y exporta siempre en PDF.' },
    { title: 'Logros cuantificados en lugar de tareas genéricas', body: 'Escribe «Reduje los costes logísticos un 18 %» en vez de «Encargado de logística».' },
    { title: 'Adapta el formato a Canadá y Europa', body: 'Para Canadá elimina foto, fecha de nacimiento y estado civil siguiendo el formato norteamericano.' },
  ],
};

const INTERVIEW_QA = {
  ar: [
    { q: 'قدّم نفسك في دقيقتين (Présentez-vous)', a: 'اعتمد قاعدة (الحاضر – الماضي – المستقبل): ابدأ بدبلومك وخبراتك الحالية، اذكر إنجازين ملموسين مرتبطين بالوظيفة، واختم بدافعك للانضمام لهذه المؤسسة تحديداً.' },
    { q: 'كيف تجيب على سؤال «ما هي نقاط ضعفك»؟', a: 'اذكر نقطة تطوير حقيقية غير جوهرية للوظيفة مع شرح الخطوات العملية التي تتخذها لتحسينها حالياً (مثل التدرب على الإلقاء أو تعلم أداة جديدة).' },
    { q: 'كيف تستخدم طريقة STAR في الإجابة عن الأسئلة السلوكية؟', a: 'S (الموقف): صف السياق باختصار · T (المهمة): ما المطلوب منك · A (الفعل): الخطوات التي قمت بها شخصياً · R (النتيجة): الأثر بالأرقام.' },
    { q: 'كيف تستعد للمقابلة الشفوية في مباريات الوظيفة العمومية؟', a: 'راجع اختصاصات الوزارة، مشاريعها الاستراتيجية الكبرى، المستجدات القانونية المرتبطة بالتخصص، وحضّر عرضاً موجزاً وواثقاً لمسارك الأكاديمي.' },
  ],
  fr: [
    { q: '« Présentez-vous en 2 minutes »', a: 'Structure Présent – Passé – Futur : votre diplôme/poste actuel, 2 réalisations chiffrées clés, puis pourquoi ce poste chez cet employeur est la suite logique.' },
    { q: '« Quels sont vos points faibles ? »', a: 'Citez un axe d’amélioration réel mais non bloquant, immédiatement accompagné des actions concrètes déjà mises en place pour progresser.' },
    { q: 'Maîtriser la méthode STAR', a: 'Situation (contexte bref) · Tâche (objectif) · Action (ce que VOUS avez fait) · Résultat (impact mesurable en % ou temps gagné).' },
    { q: 'Réussir l’entretien oral d’un concours public (Wadifa)', a: 'Maîtrisez les missions du ministère, les grands chantiers nationaux (Horizon 2030, digitalisation), et adoptez une posture calme, structurée et respectueuse.' },
  ],
  en: [
    { q: '“Tell me about yourself in 2 minutes”', a: 'Use Present–Past–Future: your current profile/degree, two measurable accomplishments directly matching the role, and why this employer is your next step.' },
    { q: '“What is your biggest weakness?”', a: 'Name a genuine non-core growth area and immediately demonstrate concrete habits or courses you are using to improve it.' },
    { q: 'Structuring answers with the STAR method', a: 'Situation (brief context) · Task (your goal) · Action (specific steps YOU led) · Result (quantified outcome).' },
    { q: 'Acing a public-sector oral jury panel', a: 'Know the ministry’s statutory mandate, national strategic reforms, and prepare concise answers in clear formal language.' },
  ],
  es: [
    { q: '«Háblame de ti en 2 minutos»', a: 'Usa Presente–Pasado–Futuro: perfil actual, dos logros cuantificados relevantes para el puesto y motivación concreta por la empresa.' },
    { q: '«¿Cuál es tu mayor debilidad?»', a: 'Menciona un área real no crítica y explica de inmediato qué acciones concretas aplicas para mejorarla.' },
    { q: 'Domina el método STAR', a: 'Situación (contexto) · Tarea (objetivo) · Acción (pasos que lideraste) · Resultado (impacto medible).' },
    { q: 'Superar la entrevista oral de oposiciones públicas', a: 'Domina las competencias del ministerio, proyectos estratégicos nacionales y responde con claridad y serenidad.' },
  ],
};

let locale = 'ar';
let shell;

function buildLetter() {
  const name = document.getElementById('let-name')?.value.trim() || (locale === 'ar' ? 'يوسف العلمي' : 'Youssef El Alami');
  const role = document.getElementById('let-role')?.value.trim() || (locale === 'ar' ? 'مهندس برمجيات' : 'Ingénieur Full-Stack');
  const company = document.getElementById('let-company')?.value.trim() || 'OCP / Orange Business';
  const skill = document.getElementById('let-skill')?.value.trim() || (locale === 'ar' ? 'ماستر في هندسة البرمجيات وخبرة عملية في المشاريع الرقمية' : 'Bac+5 & gestion de projets digitaux');

  const templates = {
    ar: `الموضوع: طلب ترشيح لمنصب ${role}\n\nالسيدات والسادة مسؤولو الموارد البشرية في ${company}،\n\nأتابع باهتمام بالغ المشاريع الرائدة التي تقودها مؤسستكم ${company}، ويسعدني التقدم بترشيحي لمنصب ${role}.\n\nبصفتي حاصلاً على ${skill}، طورت مهارات عملية دقيقة وقدرة عالية على العمل الجماعي وحل المشكلات التقنية والتنظيمية بكفاءة.\n\nسأكون سعيداً بتسخير خبرتي والتزامي للمساهمة في أهداف فريقكم. أبقى رهن إشارتكم لإجراء مقابلة شخصية في الموعد الذي يناسبكم.\n\nوتفضلوا بقبول فائق التقدير والاحترام،\n${name}`,
    fr: `Objet : Candidature au poste de ${role}\n\nMadame, Monsieur,\n\nActeur de référence dans votre secteur, ${company} porte des projets ambitieux auxquels je souhaite vivement contribuer en tant que ${role}.\n\nFort de mon parcours (${skill}), j’ai développé une solide rigueur analytique, le sens des résultats et une capacité d’adaptation immédiate en équipe.\n\nRejoindre ${company} représente l’opportunité idéale de mettre mon énergie et mes compétences au service de vos objectifs. Je reste à votre disposition pour un entretien.\n\nJe vous prie d’agréer, Madame, Monsieur, mes salutations distinguées,\n${name}`,
    en: `Subject: Application for ${role}\n\nDear Hiring Team at ${company},\n\nI have followed ${company}’s impressive growth and impact, and I am eager to apply for the ${role} opportunity.\n\nBringing ${skill}, I combine strong technical execution with measurable problem-solving and cross-functional collaboration.\n\nI would welcome the opportunity to contribute directly to your team’s goals and discuss how my background aligns with ${company}’s roadmap.\n\nWarm regards,\n${name}`,
    es: `Asunto: Candidatura al puesto de ${role}\n\nEstimado equipo de selección de ${company},\n\nSigo con gran interés la trayectoria de ${company} y me entusiasma presentar mi candidatura para el puesto de ${role}.\n\nCon formación y experiencia en ${skill}, aporto rigor analítico, orientación a resultados y rápida adaptación a equipos multidisciplinares.\n\nQuedo a su entera disposición para mantener una entrevista y detallar cómo puedo contribuir a los objetivos de ${company}.\n\nUn cordial saludo,\n${name}`,
  };

  const out = document.getElementById('letter-output');
  if (out) out.textContent = templates[locale] || templates.ar;
}

function render() {
  document.querySelectorAll('[data-pt]').forEach((el) => {
    el.textContent = pt(locale, el.getAttribute('data-pt'));
  });

  const cvGrid = document.getElementById('cv-rules-grid');
  if (cvGrid) {
    cvGrid.innerHTML = (CV_RULES[locale] || CV_RULES.ar)
      .map(
        (r, i) => `
        <div class="pipeline-card">
          <div class="pipeline-icon" style="font-family: var(--font-mono); font-weight: 800;">0${i + 1}</div>
          <h3>${r.title}</h3>
          <p>${r.body}</p>
        </div>
      `
      )
      .join('');
  }

  const qaHost = document.getElementById('interview-accordion');
  if (qaHost) {
    qaHost.innerHTML = (INTERVIEW_QA[locale] || INTERVIEW_QA.ar)
      .map(
        (item, idx) => `
        <details class="accordion-item" ${idx === 0 ? 'open' : ''}>
          <summary>${item.q}</summary>
          <div class="accordion-body">${item.a}</div>
        </details>
      `
      )
      .join('');
  }

  buildLetter();
}

['let-name', 'let-role', 'let-company', 'let-skill'].forEach((id) => {
  document.getElementById(id)?.addEventListener('input', buildLetter);
});

document.getElementById('copy-letter-btn')?.addEventListener('click', async () => {
  const txt = document.getElementById('letter-output')?.textContent || '';
  try {
    await navigator.clipboard.writeText(txt);
    shell?.toast(locale === 'ar' ? 'تم نسخ رسالة التحفيز!' : locale === 'fr' ? 'Lettre copiée !' : locale === 'es' ? '¡Carta copiada!' : 'Cover letter copied!');
  } catch {
    shell?.toast(txt.slice(0, 60));
  }
});

shell = initSharedShell({
  activePage: 'guides',
  pageTitleKey: 'guides.pageTitle',
  onLocaleChange: (loc) => {
    locale = loc;
    render();
  },
});
