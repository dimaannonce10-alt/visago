import { initSharedShell } from './layout.js';
import { pt } from './pages-i18n.js';

const ABOUT_CONTENT = {
  ar: {
    blocks: [
      { title: 'رسالتنا', body: 'تسهيل وصول الباحثين عن عمل والطلبة والخريجين المغاربة إلى فرص التوظيف الحقيقية—سواء في الوظيفة العمومية، الشركات الكبرى، التداريب المؤدى عنها، أو عقود العمل القانونية بأوروبا وكندا.' },
      { title: 'لماذا أربع لغات؟', body: 'سوق الشغل الحديث عابر للحدود؛ لذلك توفر فيزاغو كل عرض وأداة قانونية بالعربية (مع دعم RTL كامل)، الفرنسية، الإنجليزية والإسبانية في مكان واحد.' },
      { title: 'أدوات قانونية ومهنية مجانية', body: 'بالإضافة إلى عروض العمل، نوفر حاسبات مطابقة لمدونة الشغل المغربية (القانون 65-99)، اختبارات QCM للمباريات، دليل المنح، ومولّد رسالة التحفيز مجاناً بالكامل.' },
    ],
  },
  fr: {
    blocks: [
      { title: 'Notre Mission', body: 'Rendre accessibles, claires et vérifiées les meilleures opportunités professionnelles au Maroc et à l’international : concours publics, entreprises privées, stages PFE et carrières avec visa.' },
      { title: 'Une expérience en 4 langues', body: 'Parce que la mobilité professionnelle est internationale, chaque annonce et simulateur Visago fonctionne en arabe (RTL), français, anglais et espagnol.' },
      { title: 'Des outils carrière 100 % gratuits', body: 'Calculateurs conformes au Code du travail marocain (Loi 65-99), QCM corrigés pour concours, bourses internationales et générateur de lettre de motivation.' },
    ],
  },
  en: {
    blocks: [
      { title: 'Our Mission', body: 'Make high-trust career opportunities clear, structured, and accessible across Morocco, Europe, and Canada—spanning civil-service competitions, private enterprises, paid PFE internships, and legal visa pathways.' },
      { title: 'Built in Four Languages', body: 'Modern careers cross borders. Every job listing, calculator, QCM exam, and guide on Visago switches seamlessly between Arabic (full RTL), French, English, and Spanish.' },
      { title: 'Free Statutory & Career Tools', body: 'Beyond listings, Visago provides Moroccan Labor Code calculators, timed QCM exam drills, funded scholarship directories, and instant cover-letter tools at zero cost.' },
    ],
  },
  es: {
    blocks: [
      { title: 'Nuestra Misión', body: 'Conectar el talento con oportunidades verificadas en Marruecos, Europa y Canadá: oposiciones públicas, sector privado, prácticas PFE y empleo internacional con visa.' },
      { title: 'Experiencia en 4 Idiomas', body: 'Cada oferta, calculadora y guía funciona de forma nativa en árabe (RTL), francés, inglés y español.' },
      { title: 'Herramientas Profesionales Gratuitas', body: 'Calculadoras del Código del Trabajo marroquí (Ley 65-99), tests QCM, directorio de becas y generador de cartas de motivación.' },
    ],
  },
};

const FAQ_DATA = {
  ar: [
    { q: 'هل منصة فيزاغو مجانية بالكامل للباحثين عن عمل؟', a: 'نعم، تصفح العروض، استخدام حاسبات قانون الشغل، اختبارات QCM، وحفظ الوظائف كلها خدمات مجانية 100%.' },
    { q: 'كيف أتقدم للوظائف والمباريات المنشورة؟', a: 'انقر على «التفاصيل» في أي بطاقة وظيفة لمراجعة الشروط وقائمة الوثائق، ثم اضغط على «التقديم عبر البوابة الرسمية» للانتقال مباشرة لموقع المشغّل أو الوزارة.' },
    { q: 'هل توفر فيزاغو عقود عمل حقيقية للخارج؟', a: 'ننشر فقط المسارات القانونية والرسمية مثل عقود كندا LMIA وبرامج أنابيك الدولية والمستشفيات الأوروبية المعتمدة، مع التشديد على أن التوظيف القانوني لا يتطلب دفع أي رسوم لوسطاء.' },
    { q: 'هل حسابات الراتب وتعويض الفصل دقيقة؟', a: 'تعتمد حاسباتنا على النصوص الرسمية لمدونة الشغل المغربية (المواد 53 و 201 و 231) وسقف CNSS و AMO والضريبة التصاعدية IR، وتُقدم كأداة تقديرية إرشادية.' },
  ],
  fr: [
    { q: 'Visago est-il 100 % gratuit pour les candidats ?', a: 'Oui : consultation des annonces, calculateurs Code du travail, QCM d’entraînement, bourses et favoris sont entièrement gratuits.' },
    { q: 'Comment postuler à une offre ou un concours ?', a: 'Cliquez sur « Voir l’offre » pour consulter les conditions et la checklist dossier, puis cliquez sur « Postuler sur le portail officiel ».' },
    { q: 'Les opportunités à l’étranger avec visa sont-elles officielles ?', a: 'Nous mettons en avant uniquement des dispositifs officiels (Job Bank Canada LMIA/EIMT, ANAPEC International, réseaux hospitaliers européens). Ne payez jamais de frais de placement illégaux.' },
    { q: 'Les simulateurs RH sont-ils conformes au Code du travail marocain ?', a: 'Oui, ils implémentent la Loi n° 65-99 (Art. 53 licenciement, Art. 201 heures sup, Art. 231 congés payés) ainsi que les barèmes CNSS/AMO/IR à titre indicatif.' },
  ],
  en: [
    { q: 'Is Visago completely free for job seekers?', a: 'Yes—all listings, Moroccan Labor Code calculators, QCM exam trainers, scholarships, and bookmarks are 100% free.' },
    { q: 'How do I apply to a job or public competition?', a: 'Click “View Details” on any card to inspect requirements and prepare your dossier checklist, then click “Apply on Official Portal.”' },
    { q: 'Are international visa-sponsored tracks legitimate?', a: 'We exclusively highlight official pathways such as Canada Job Bank LMIA, ANAPEC bilateral agreements, and accredited European employers. Never pay illegal recruitment fees.' },
    { q: 'How accurate are the payroll & labor calculators?', a: 'They follow Morocco’s Law No. 65-99 (Art. 53, 201, 231) and standard CNSS/AMO/IR brackets for reliable indicative planning.' },
  ],
  es: [
    { q: '¿Es Visago completamente gratuito para candidatos?', a: 'Sí, todas las ofertas, calculadoras laborales, tests QCM y becas son 100 % gratuitos.' },
    { q: '¿Cómo puedo postular a una vacante u oposición?', a: 'Pulsa «Ver detalles» para revisar requisitos y tu checklist, y luego accede al enlace directo del portal oficial.' },
    { q: '¿Son oficiales las vacantes internacionales con visa?', a: 'Destacamos únicamente programas oficiales (Canadá LMIA, acuerdos bilaterales ANAPEC y hospitales europeos acreditados).' },
    { q: '¿Las calculadoras siguen el Código del Trabajo marroquí?', a: 'Sí, implementan la Ley 65-99 (Art. 53, 201 y 231) y los tramos CNSS/AMO/IR a título orientativo.' },
  ],
};

const PRIVACY_SECTIONS = {
  ar: [
    { h: '1. الإطار القانوني (القانون 09-08 و CNDP)', p: 'تلتزم منصة فيزاغو باحترام خصوصية مستخدميها وحماية معطياتهم الشخصية وفقاً للقانون المغربي رقم 09-08 الصادر بتنفيذه الظهير الشريف رقم 1.09.15 ومبادئ اللجنة الوطنية لمراقبة حماية المعطيات ذات الطابع الشخصي (CNDP).' },
    { h: '2. المعطيات المخزنة محلياً فقط', p: 'لا تقوم فيزاغو ببيع أو مشاركة أي بيانات شخصية مع أطراف ثالثة. يتم تخزين تفضيلات اللغة، الوضع الليلي، قائمة الوظائف المحفوظة، وبطاقة المترشح محلياً فقط داخل متصفحك (LocalStorage) ويمكنك مسحها في أي وقت.' },
    { h: '3. ملفات تعريف الارتباط والتتبع', p: 'تعمل المنصة بدون ملفات تعريف ارتباط إعلانية متطفلة. عند انتقالك إلى البوابات الرسمية للوزارات أو الشركات للتقديم، تخضع تلك المواقع لسياسات الخصوصية الخاصة بها.' },
    { h: '4. حقوقك (الولوج، التصحيح، والتعرض)', p: 'يمكنك ممارسة حقك في الولوج أو التصحيح أو الحذف في أي وقت عبر التواصل معنا على البريد الإلكتروني: contact@visago.careers.' },
  ],
  fr: [
    { h: '1. Cadre légal (Loi n° 09-08 / CNDP)', p: 'Visago s’engage à protéger la vie privée de ses utilisateurs conformément à la loi marocaine n° 09-08 relative à la protection des personnes physiques à l’égard du traitement des données à caractère personnel (CNDP).' },
    { h: '2. Stockage local & minimisation des données', p: 'Visago ne vend ni ne cède aucune donnée personnelle. Vos préférences de langue, thème, favoris et fiches de préparation sont stockés uniquement dans le stockage local de votre navigateur (LocalStorage).' },
    { h: '3. Cookies et liens externes', p: 'Visago n’utilise aucun traceur publicitaire intrusif. Lorsque vous cliquez vers un portail officiel de ministère ou d’employeur, la politique de confidentialité de ce tiers s’applique.' },
    { h: '4. Exercice de vos droits', p: 'Conformément à la loi 09-08, vous disposez d’un droit d’accès, de rectification et d’opposition en écrivant à : contact@visago.careers.' },
  ],
  en: [
    { h: '1. Legal Framework (Moroccan Law No. 09-08 / CNDP)', p: 'Visago is committed to protecting personal privacy in alignment with Moroccan Law No. 09-08 on personal data protection (CNDP) and global data-minimization best practices.' },
    { h: '2. Local-First Storage', p: 'Visago never sells or shares personal data. Language choice, theme preference, saved job shortlists, and candidate prep notes remain strictly in your browser’s localStorage and can be cleared anytime.' },
    { h: '3. Cookies & External Portals', p: 'We operate without invasive ad-tracking cookies. When you follow an application link to an official ministry or employer portal, that organization’s privacy policy applies.' },
    { h: '4. Your Rights', p: 'You may request access, correction, or deletion of any inquiry sent to us at any time by emailing contact@visago.careers.' },
  ],
  es: [
    { h: '1. Marco Legal (Ley 09-08 / CNDP)', p: 'Visago protege tu privacidad conforme a la Ley marroquí 09-08 sobre protección de datos personales (CNDP) y buenas prácticas internacionales.' },
    { h: '2. Almacenamiento Local', p: 'Visago no vende ni comparte datos personales. Tu idioma, tema, favoritos y notas permanecen únicamente en el almacenamiento local de tu navegador.' },
    { h: '3. Cookies y Portales Externos', p: 'No empleamos cookies publicitarias invasivas. Al dirigirte a un portal oficial de empleo o ministerio, aplica su propia política de privacidad.' },
    { h: '4. Tus Derechos', p: 'Puedes ejercer tus derechos de acceso, rectificación o supresión escribiendo a contact@visago.careers.' },
  ],
};

const TERMS_SECTIONS = {
  ar: [
    { h: '1. طبيعة الخدمة', p: 'فيزاغو هي منصة معلوماتية وأكاديمية مهنية تهدف إلى تجميع وتنظيم عروض العمل والمباريات والمنح وتوفير حاسبات استرشادية. فيزاغو ليست وكالة وساطة بمقابل ولا تطلب أبداً أي مبالغ مالية من المترشحين.' },
    { h: '2. التحقق من الإعلانات والروابط الرسمية', p: 'نحرص على دقة التواريخ والشروط، ومع ذلك يبقى الإعلان الرسمي الصادر عن الوزارة أو الشركة المشغّلة هو المرجع القانوني النهائي للترشيح.' },
    { h: '3. إخلاء المسؤولية عن الحاسبات', p: 'الحاسبات القانونية (الراتب الصافي، تعويض الفصل، الساعات الإضافية، العطل) تقدم تقديرات مبنية على النصوص العامة لمدونة الشغل المغربية ولا تعوض الاستشارة القانونية أو المحاسبية الرسمية.' },
    { h: '4. الملكية الفكرية', p: 'العلامة التجارية فيزاغو (Visago)، التصميم، الشيفرة البرمجية، والمحتوى التحريري محمية بحقوق الملكية الفكرية. وتظل أسماء وشعارات المؤسسات المعلنة ملكاً لأصحابها.' },
  ],
  fr: [
    { h: '1. Nature du service', p: 'Visago est une plateforme d’information carrière, d’entraînement aux concours et de simulation RH. Visago ne facture aucun frais aux candidats et n’agit jamais comme intermédiaire payant.' },
    { h: '2. Vérification des annonces officielles', p: 'Malgré notre vigilance éditoriale, seul l’avis officiel publié par le ministère ou l’employeur concerné fait foi pour les dates limites et critères d’éligibilité.' },
    { h: '3. Utilisation des simulateurs', p: 'Les calculateurs (salaire net, indemnité art. 53, heures sup art. 201, congés art. 231) fournissent des estimations indicatives et ne remplacent pas un conseil juridique ou comptable.' },
    { h: '4. Propriété intellectuelle', p: 'La marque Visago, son identité visuelle et ses outils sont protégés. Les marques et noms des employeurs cités appartiennent à leurs titulaires respectifs.' },
  ],
  en: [
    { h: '1. Scope of Service', p: 'Visago is an informational career platform, exam-prep hub, and payroll simulator suite. Visago never charges job seekers placement fees.' },
    { h: '2. Official Announcements', p: 'While we verify listings carefully, the official notice published by the respective ministry, agency, or employer remains the authoritative legal reference for deadlines and eligibility.' },
    { h: '3. Calculator Disclaimer', p: 'All labor-code calculators provide indicative estimates based on standard Moroccan statutory formulas and do not constitute formal legal or tax advice.' },
    { h: '4. Intellectual Property', p: 'The Visago brand, interface design, and original content are protected. Referenced employer and ministry names belong to their respective owners.' },
  ],
  es: [
    { h: '1. Naturaleza del Servicio', p: 'Visago es una plataforma informativa de empleo, preparación de oposiciones y simuladores laborales. Visago nunca cobra comisiones a los candidatos.' },
    { h: '2. Convocatorias Oficiales', p: 'Aunque verificamos cada oferta, el anuncio oficial publicado por el ministerio o empleador correspondiente es siempre la referencia vinculante.' },
    { h: '3. Aviso sobre Calculadoras', p: 'Las calculadoras laborales ofrecen estimaciones orientativas basadas en el Código del Trabajo marroquí y no sustituyen asesoría legal profesional.' },
    { h: '4. Propiedad Intelectual', p: 'La marca Visago, su diseño y contenido original están protegidos. Los nombres de empresas e instituciones pertenecen a sus titulares.' },
  ],
};

const pageType = document.body.dataset.page || 'about';
let locale = 'ar';
let shell;

function render() {
  document.querySelectorAll('[data-pt]').forEach((el) => {
    el.textContent = pt(locale, el.getAttribute('data-pt'));
  });

  if (pageType === 'about') {
    const grid = document.getElementById('about-blocks-grid');
    if (grid) {
      grid.innerHTML = (ABOUT_CONTENT[locale] || ABOUT_CONTENT.ar).blocks
        .map(
          (b, i) => `
          <div class="pipeline-card">
            <div class="pipeline-icon" style="font-family: var(--font-mono); font-weight: 800;">0${i + 1}</div>
            <h3>${b.title}</h3>
            <p>${b.body}</p>
          </div>
        `
        )
        .join('');
    }
  }

  if (pageType === 'contact') {
    const faqHost = document.getElementById('contact-faq-list');
    if (faqHost) {
      faqHost.innerHTML = (FAQ_DATA[locale] || FAQ_DATA.ar)
        .map(
          (f, i) => `
          <details class="accordion-item" ${i === 0 ? 'open' : ''}>
            <summary>${f.q}</summary>
            <div class="accordion-body">${f.a}</div>
          </details>
        `
        )
        .join('');
    }
  }

  if (pageType === 'privacy') {
    const host = document.getElementById('legal-prose-mount');
    if (host) {
      host.innerHTML = (PRIVACY_SECTIONS[locale] || PRIVACY_SECTIONS.ar)
        .map((s) => `<h2>${s.h}</h2><p>${s.p}</p>`)
        .join('');
    }
  }

  if (pageType === 'terms') {
    const host = document.getElementById('legal-prose-mount');
    if (host) {
      host.innerHTML = (TERMS_SECTIONS[locale] || TERMS_SECTIONS.ar)
        .map((s) => `<h2>${s.h}</h2><p>${s.p}</p>`)
        .join('');
    }
  }
}

document.getElementById('contact-form')?.addEventListener('submit', (e) => {
  e.preventDefault();
  e.target.reset();
  shell?.toast(pt(locale, 'contact.sentMsg'));
});

const titleMap = {
  about: 'about.pageTitle',
  contact: 'contact.pageTitle',
  privacy: 'privacy.pageTitle',
  terms: 'terms.pageTitle',
};

shell = initSharedShell({
  activePage: pageType,
  pageTitleKey: titleMap[pageType] || 'about.pageTitle',
  onLocaleChange: (loc) => {
    locale = loc;
    render();
  },
});
