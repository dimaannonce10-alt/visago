import { initSharedShell } from './layout.js';
import { pt } from './pages-i18n.js';

let siteConfig = null;

function esc(v) {
  return String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function getContactEmail() {
  return siteConfig?.contact?.email || siteConfig?.footer?.contactEmail || 'dimaannonce10@gmail.com';
}

function getBrandName() {
  return siteConfig?.brandName || 'Visago';
}

function getLastUpdated() {
  return siteConfig?.legal?.lastUpdated || '2026-12-05';
}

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
    { q: 'كيف يمكن للشركات نشر عرض عمل أو الإعلان على فيزاغو؟', a: 'استخدم نموذج الاتصال بجانبك واختر موضوع «المشغّلون / نشر وظيفة» أو «شراكة وإعلان»، وسنرد عليك خلال 24 إلى 48 ساعة.' },
  ],
  fr: [
    { q: 'Visago est-il 100 % gratuit pour les candidats ?', a: 'Oui : consultation des annonces, calculateurs Code du travail, QCM d’entraînement, bourses et favoris sont entièrement gratuits.' },
    { q: 'Comment postuler à une offre ou un concours ?', a: 'Cliquez sur « Voir l’offre » pour consulter les conditions et la checklist dossier, puis cliquez sur « Postuler sur le portail officiel ».' },
    { q: 'Les opportunités à l’étranger avec visa sont-elles officielles ?', a: 'Nous mettons en avant uniquement des dispositifs officiels (Job Bank Canada LMIA/EIMT, ANAPEC International, réseaux hospitaliers européens). Ne payez jamais de frais de placement illégaux.' },
    { q: 'Comment publier une offre ou proposer un partenariat ?', a: 'Envoyez-nous un message via le formulaire ci-contre en choisissant « Recruteur / Publier une offre » ou « Partenariat & Publicité ». Réponse sous 24–48h.' },
  ],
  en: [
    { q: 'Is Visago completely free for job seekers?', a: 'Yes—all listings, Moroccan Labor Code calculators, QCM exam trainers, scholarships, and bookmarks are 100% free.' },
    { q: 'How do I apply to a job or public competition?', a: 'Click “View Details” on any card to inspect requirements and prepare your dossier checklist, then click “Apply on Official Portal.”' },
    { q: 'Are international visa-sponsored tracks legitimate?', a: 'We exclusively highlight official pathways such as Canada Job Bank LMIA, ANAPEC bilateral agreements, and accredited European employers. Never pay illegal recruitment fees.' },
    { q: 'How can employers post a job or inquire about partnerships?', a: 'Use the contact form here and choose “Employer / Post a Job” or “Partnership & Ads”. Our team responds within 24–48 hours.' },
  ],
  es: [
    { q: '¿Es Visago completamente gratuito para candidatos?', a: 'Sí, todas las ofertas, calculadoras laborales, tests QCM y becas son 100 % gratuitos.' },
    { q: '¿Cómo puedo postular a una vacante u oposición?', a: 'Pulsa «Ver detalles» para revisar requisitos y tu checklist, y luego accede al enlace directo del portal oficial.' },
    { q: '¿Son oficiales las vacantes internacionales con visa?', a: 'Destacamos únicamente programas oficiales (Canadá LMIA, acuerdos bilaterales ANAPEC y hospitales europeos acreditados).' },
    { q: '¿Cómo pueden publicar vacantes las empresas?', a: 'Escríbenos mediante el formulario seleccionando «Empresa / Publicar oferta» y responderemos en 24–48 horas.' },
  ],
};

function buildPrivacySections(lang, brand, email) {
  const sections = {
    ar: [
      { h: '1. الإطار القانوني وحماية المعطيات (القانون 09-08 و GDPR)', p: `تلتزم منصة ${brand} بحماية خصوصية زوارها ومعطياتهم الشخصية وفقاً للقانون المغربي رقم 09-08 المتعلق بحماية الأشخاص الذاتيين تجاه معالجة المعطيات ذات الطابع الشخصي (CNDP) والمعايير الدولية لحماية البيانات.` },
      { h: '2. البيانات التي نجمعها والتخزين المحلي (LocalStorage)', p: `لا تطلب منصة ${brand} إنشاء حساب لتصفح العروض. يتم تخزين تفضيلات اللغة، الوضع الليلي، الوظائف المحفوظة، وملاحظات الترشيح محلياً داخل متصفحك فقط (LocalStorage) ويمكنك حذفها في أي وقت. عند مراسلتنا عبر صفحة «اتصل بنا»، نستخدم اسمك وبريدك الإلكتروني فقط للرد على استفسارك.` },
      { h: '3. الإعلانات وشركاء الطرف الثالث وملفات تعريف الارتباط (Cookies)', p: `لتقديم خدمات المنصة مجاناً، نعرض إعلانات عبر شبكات إعلانية خارجية (مثل Monetag أو Google). قد تستخدم هذه الشبكات ملفات تعريف الارتباط (Cookies) أو تقنيات مشابهة (مثل إشعارات المتصفح Service Worker بعد موافقتك) لعرض إعلانات ملائمة وقياس الأداء. يمكنك تعطيل ملفات تعريف الارتباط أو سحب إذن الإشعارات في أي وقت من إعدادات متصفحك.` },
      { h: '4. أدوات قياس الأداء والتحليلات (Analytics)', p: 'قد نستخدم أدوات إحصائية مجهولة الهوية (مثل Google Analytics أو GoatCounter) لفهم عدد الزيارات والصفحات الأكثر فائدة وتحسين سرعة وجودة الموقع دون بيع بياناتك لأي طرف ثالث.' },
      { h: '5. الروابط الخارجية لبوابات التوظيف', p: `تحتوي منصة ${brand} على روابط مباشرة نحو مواقع الوزارات والشركات ومنصات المنح. بمجرد انتقالك إلى موقع خارجي، تخضع تصفحاتك لسياسة الخصوصية الخاصة بذلك الموقع.` },
      { h: '6. حقوقك والتواصل معنا', p: `يحق لك طلب الولوج إلى بياناتك التي أرسلتها عبر نموذج التواصل أو تصحيحها أو حذفها نهائياً في أي وقت عبر مراسلتنا على: ${email}.` },
    ],
    fr: [
      { h: '1. Cadre légal (Loi marocaine n° 09-08 / CNDP & RGPD)', p: `${brand} s’engage à protéger la vie privée de ses utilisateurs conformément à la loi marocaine n° 09-08 relative à la protection des données personnelles (CNDP) ainsi qu’aux principes du RGPD.` },
      { h: '2. Données collectées & stockage local (LocalStorage)', p: `Aucun compte n’est requis pour consulter les offres. Vos préférences (langue, thème sombre/clair, offres enregistrées et notes) restent stockées localement dans votre navigateur. Lorsque vous utilisez le formulaire « Contact », votre nom, e-mail et message servent uniquement à vous répondre.` },
      { h: '3. Publicité tierce, cookies & notifications push', p: `Pour maintenir l’accès 100 % gratuit, ${brand} collabore avec des régies publicitaires tierces (telles que Monetag ou Google). Ces partenaires peuvent déposer des cookies ou utiliser des identifiants techniques (et des notifications push uniquement si vous les autorisez) pour diffuser et mesurer les annonces. Vous pouvez gérer ou bloquer les cookies et notifications à tout moment dans les paramètres de votre navigateur.` },
      { h: '4. Mesure d’audience et performance', p: 'Nous pouvons utiliser des outils analytiques agrégés (comme Google Analytics ou GoatCounter) afin de mesurer le trafic, la vitesse des pages et la pertinence des contenus. Nous ne vendons jamais vos données personnelles.' },
      { h: '5. Liens vers des portails externes', p: 'Les boutons de candidature redirigent vers les sites officiels des ministères, entreprises ou universités. Leurs propres politiques de confidentialité s’appliquent dès que vous quittez notre site.' },
      { h: '6. Vos droits & contact', p: `Conformément à la loi 09-08, vous disposez d’un droit d’accès, de rectification et de suppression en écrivant à : ${email}.` },
    ],
    en: [
      { h: '1. Legal Framework (Moroccan Law No. 09-08 / CNDP & GDPR)', p: `${brand} respects your privacy and processes information in accordance with Moroccan Law No. 09-08 on personal data protection (CNDP) and international privacy standards.` },
      { h: '2. Information We Collect & Local-First Storage', p: `No account registration is required to browse ${brand}. Language settings, dark/light theme, saved job shortlists, and candidate notes are stored strictly in your browser’s localStorage. If you submit the Contact Us form, we use your name, email, and message solely to respond to your inquiry.` },
      { h: '3. Third-Party Advertising, Cookies & Push Notifications', p: `To keep ${brand} completely free for job seekers, we display advertisements provided by third-party ad networks (such as Monetag or Google). These partners may use cookies, web beacons, or browser service-worker notifications (only with your permission) to deliver relevant ads and prevent fraud. You can disable cookies or revoke notification permissions anytime in your browser settings.` },
      { h: '4. Analytics & Performance Monitoring', p: 'We may use aggregated analytics tools (such as Google Analytics or GoatCounter) to understand traffic patterns, page load speed, and popular job categories. We never sell your personal information.' },
      { h: '5. External Employer & Government Links', p: 'Job and scholarship application buttons link to official third-party portals. Once you leave our website, those organizations’ privacy policies govern your data.' },
      { h: '6. Your Privacy Rights & Contact', p: `You may request access to, correction of, or deletion of any contact submission at any time by emailing ${email}.` },
    ],
    es: [
      { h: '1. Marco Legal (Ley 09-08 / CNDP y RGPD)', p: `${brand} protege tu privacidad conforme a la Ley marroquí 09-08 de protección de datos personales (CNDP) y estándares internacionales.` },
      { h: '2. Datos Recopilados y Almacenamiento Local', p: `No se requiere registro para usar ${brand}. Idioma, tema, empleos guardados y notas permanecen únicamente en el almacenamiento local de tu navegador. Los datos enviados en «Contacto» se usan solo para responderte.` },
      { h: '3. Publicidad de Terceros, Cookies y Notificaciones', p: `Para mantener ${brand} 100 % gratuito, mostramos anuncios mediante redes publicitarias externas (como Monetag o Google), que pueden emplear cookies o notificaciones push (solo si das tu consentimiento). Puedes desactivarlas en cualquier momento desde los ajustes de tu navegador.` },
      { h: '4. Analítica y Rendimiento', p: 'Podemos emplear herramientas de analítica agregada (como Google Analytics o GoatCounter) para mejorar la velocidad y calidad del sitio. Nunca vendemos datos personales.' },
      { h: '5. Enlaces a Portales Externos', p: 'Los enlaces de postulación dirigen a sitios oficiales de empresas, ministerios o universidades, sujetos a sus propias políticas de privacidad.' },
      { h: '6. Tus Derechos y Contacto', p: `Puedes solicitar acceso, rectificación o eliminación de cualquier consulta escribiendo a: ${email}.` },
    ],
  };
  return sections[lang] || sections.ar;
}

function buildTermsSections(lang, brand, email) {
  const sections = {
    ar: [
      { h: '1. قبول الشروط وطبيعة الخدمة', p: `باستخدامك لمنصة ${brand}، فإنك توافق على شروط الاستخدام هذه. ${brand} منصة معلوماتية مجانية لنشر عروض العمل والمباريات والمنح وتوفير أدوات وحاسبات مهنية؛ ولا تطلب المنصة أبداً أي رسوم مالية من الباحثين عن عمل.` },
      { h: '2. دقة الإعلانات والمراجع الرسمية', p: 'نبذل قصارى جهدنا للتحقق من صحة الإعلانات وتواريخها، ومع ذلك يبقى الإعلان الرسمي الصادر عن الوزارة أو الشركة أو المؤسسة المشغّلة هو المرجع القانوني الوحيد المعتمد.' },
      { h: '3. الروابط الخارجية والإعلانات', p: `قد يحتوي الموقع على روابط لمواقع خارجية وإعلانات لشركاء طرف ثالث. لا تتحمل ${brand} مسؤولية محتوى أو ممارسات المواقع الخارجية؛ يُرجى دائماً عدم دفع أي مبالغ لوسطاء غير رسميين.` },
      { h: '4. الاستخدام المقبول', p: 'يُمنع استخدام الموقع لأغراض غير قانونية أو نشر معلومات مضللة أو محاولة الإضرار بالبنية التقنية للموقع أو استغلال محتواه تجارياً دون إذن كتابي.' },
      { h: '5. إخلاء المسؤولية عن الحاسبات والأدوات', p: 'الحاسبات القانونية (الراتب الصافي، تعويض الفصل، الساعات الإضافية، العطل) تقدم تقديرات إرشادية مستندة إلى مدونة الشغل المغربية (القانون 65-99) ولا تُعد استشارة قانونية أو ضريبية رسمية.' },
      { h: '6. الملكية الفكرية وتحديث الشروط', p: `جميع حقوق التصميم والعلامة التجارية ${brand} محفوظة، بينما تبقى أسماء وشعارات الشركات والوزارات ملكاً لأصحابها. قد نقوم بتحديث هذه الشروط عند الحاجة. لأي استفسار أو طلب حذف إعلان، راسلنا على: ${email}.` },
    ],
    fr: [
      { h: '1. Acceptation et nature du service', p: `En accédant à ${brand}, vous acceptez les présentes conditions d’utilisation. ${brand} est un portail gratuit d’information emploi, concours, bourses et outils RH. Nous ne facturons jamais de frais aux candidats.` },
      { h: '2. Exactitude des offres & sources officielles', p: 'Malgré notre vérification éditoriale, seul l’avis officiel publié par le ministère, l’organisme ou l’employeur concerné fait foi concernant les conditions et dates limites.' },
      { h: '3. Liens tiers & contenus publicitaires', p: `${brand} contient des liens externes ainsi que des espaces publicitaires partenaires. Nous ne contrôlons pas les sites tiers et rappelons qu’aucun recrutement légal ne doit exiger de frais d’intermédiation.` },
      { h: '4. Utilisation acceptable', p: 'Toute utilisation frauduleuse, tentative de perturbation technique ou réutilisation commerciale abusive du contenu sans autorisation est interdite.' },
      { h: '5. Limitation relative aux simulateurs', p: 'Les calculateurs (salaire net, indemnité art. 53, heures sup art. 201, congés art. 231) fournissent des estimations indicatives basées sur la Loi n° 65-99 et ne remplacent pas un conseil juridique.' },
      { h: '6. Propriété intellectuelle & contact', p: `La marque ${brand}, son interface et ses outils sont protégés. Les marques d’employeurs citées appartiennent à leurs titulaires respectifs. Pour toute demande de rectification ou retrait : ${email}.` },
    ],
    en: [
      { h: '1. Acceptance & Scope of Service', p: `By accessing ${brand}, you agree to these Terms of Use. ${brand} is a free informational career portal, exam-prep hub, and labor calculator suite. We never charge job seekers recruitment or placement fees.` },
      { h: '2. Official Job & Competition Notices', p: 'While we carefully curate and verify listings, the official notice published by the respective employer, ministry, or scholarship institution remains the authoritative legal reference.' },
      { h: '3. Third-Party Links & Advertising', p: `${brand} links to external application portals and displays third-party advertisements. We are not responsible for external websites’ content or hiring decisions. Never pay upfront fees to unofficial intermediaries.` },
      { h: '4. Acceptable Use', p: 'You agree not to misuse the platform, attempt unauthorized access, submit false reports, or scrape/republish proprietary site assets for unlawful purposes.' },
      { h: '5. Career Tools & Calculator Disclaimer', p: 'All payroll and labor-code calculators provide indicative estimates based on Morocco’s Law No. 65-99 and do not constitute formal legal, HR, or tax advice.' },
      { h: '6. Intellectual Property & Contact', p: `The ${brand} brand, design, and original tools are protected. Referenced employer logos and names belong to their respective owners. For takedown requests or legal inquiries, contact ${email}.` },
    ],
    es: [
      { h: '1. Aceptación y Naturaleza del Servicio', p: `Al usar ${brand}, aceptas estos Términos de Uso. ${brand} es un portal informativo gratuito de empleo, oposiciones, becas y herramientas laborales; nunca cobramos comisiones a los candidatos.` },
      { h: '2. Convocatorias Oficiales', p: 'Aunque verificamos cada vacante, la publicación oficial del empleador o ministerio correspondiente es siempre la única referencia vinculante.' },
      { h: '3. Enlaces Externos y Publicidad', p: `${brand} incluye enlaces externos y anuncios de terceros. No somos responsables de sitios externos ni de decisiones de contratación de terceros.` },
      { h: '4. Uso Aceptable', p: 'Queda prohibido el uso ilícito de la plataforma, los intentos de interferencia técnica o la publicación de información engañosa.' },
      { h: '5. Aviso sobre Calculadoras', p: 'Las calculadoras laborales ofrecen estimaciones orientativas según la Ley 65-99 de Marruecos y no sustituyen asesoramiento legal.' },
      { h: '6. Propiedad Intelectual y Contacto', p: `La marca ${brand} y su diseño están protegidos. Las marcas citadas pertenecen a sus titulares. Para consultas legales o solicitudes de retirada, escribe a: ${email}.` },
    ],
  };
  return sections[lang] || sections.ar;
}

const CONTACT_UI = {
  ar: {
    emailLabel: 'البريد الإلكتروني',
    subjectLabel: 'الموضوع',
    msgLabel: 'رسالتك',
    subjects: ['استفسار عام', 'سؤال حول وظيفة أو مباراة', 'مشغّل / نشر عرض عمل', 'شراكة وإعلان', 'الإبلاغ عن رابط أو خطأ'],
    directTitle: 'قنوات التواصل المباشر',
    responseLabel: 'متوسط وقت الرد',
    sending: 'جاري الإرسال...',
    sentOk: 'تم إرسال رسالتك بنجاح! سنرد عليك قريباً على بريدك الإلكتروني.',
    sentFallback: 'تعذر الإرسال التلقائي من المتصفح. يمكنك إرسال رسالتك فوراً عبر تطبيق البريد بالضغط على الزر أدناه:',
    openMail: 'فتح تطبيق البريد لإرسال الرسالة ↗',
    updatedLabel: 'آخر تحديث',
  },
  fr: {
    emailLabel: 'Adresse e-mail',
    subjectLabel: 'Objet',
    msgLabel: 'Votre message',
    subjects: ['Question générale', 'Question sur une offre ou un concours', 'Recruteur / Publier une offre', 'Partenariat & Publicité', 'Signaler un lien ou une erreur'],
    directTitle: 'Canaux de contact direct',
    responseLabel: 'Délai moyen de réponse',
    sending: 'Envoi en cours...',
    sentOk: 'Message envoyé avec succès ! Nous vous répondrons très bientôt par e-mail.',
    sentFallback: 'L’envoi direct a été bloqué par le navigateur. Cliquez ci-dessous pour envoyer immédiatement par e-mail :',
    openMail: 'Envoyer via votre messagerie ↗',
    updatedLabel: 'Dernière mise à jour',
  },
  en: {
    emailLabel: 'Email Address',
    subjectLabel: 'Subject',
    msgLabel: 'Your Message',
    subjects: ['General Inquiry', 'Question about a Job / Competition', 'Employer / Post a Job', 'Partnership & Advertising', 'Report a Broken Link or Issue'],
    directTitle: 'Direct Contact Channels',
    responseLabel: 'Typical response time',
    sending: 'Sending message...',
    sentOk: 'Message sent successfully! Our team will reply to your email soon.',
    sentFallback: 'Direct browser delivery was blocked. Click below to send immediately via your email app:',
    openMail: 'Open Email App to Send ↗',
    updatedLabel: 'Last updated',
  },
  es: {
    emailLabel: 'Correo electrónico',
    subjectLabel: 'Asunto',
    msgLabel: 'Tu mensaje',
    subjects: ['Consulta general', 'Pregunta sobre una oferta', 'Empresa / Publicar vacante', 'Colaboración y publicidad', 'Reportar un enlace o error'],
    directTitle: 'Canales de contacto directo',
    responseLabel: 'Tiempo medio de respuesta',
    sending: 'Enviando...',
    sentOk: '¡Mensaje enviado con éxito! Te responderemos pronto por correo.',
    sentFallback: 'El envío directo fue bloqueado. Pulsa abajo para enviarlo desde tu correo:',
    openMail: 'Abrir aplicación de correo ↗',
    updatedLabel: 'Última actualización',
  },
};

const pageType = document.body.dataset.page || 'about';
let locale = 'ar';
let shell;

function render() {
  document.querySelectorAll('[data-pt]').forEach((el) => {
    el.textContent = pt(locale, el.getAttribute('data-pt'));
  });

  const email = getContactEmail();
  const brand = getBrandName();
  const ui = CONTACT_UI[locale] || CONTACT_UI.ar;

  if (pageType === 'about') {
    const grid = document.getElementById('about-blocks-grid');
    if (grid) {
      grid.innerHTML = (ABOUT_CONTENT[locale] || ABOUT_CONTENT.ar).blocks
        .map(
          (b, i) => `
          <div class="pipeline-card">
            <div class="pipeline-icon" style="font-family: var(--font-mono); font-weight: 800;">0${i + 1}</div>
            <h3>${esc(b.title)}</h3>
            <p>${esc(b.body)}</p>
          </div>
        `
        )
        .join('');
    }
  }

  if (pageType === 'contact') {
    const emailLbl = document.getElementById('c-email-label');
    const subjLbl = document.getElementById('c-subject-label');
    const msgLbl = document.getElementById('c-msg-label');
    const subjSel = document.getElementById('c-subject');
    if (emailLbl) emailLbl.textContent = ui.emailLabel;
    if (subjLbl) subjLbl.textContent = ui.subjectLabel;
    if (msgLbl) msgLbl.textContent = ui.msgLabel;
    if (subjSel) {
      const prev = subjSel.value;
      subjSel.innerHTML = ui.subjects.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
      if (prev && ui.subjects.includes(prev)) subjSel.value = prev;
    }

    const location = siteConfig?.contact?.location || 'Casablanca & Rabat, Morocco';
    const respTime = siteConfig?.contact?.responseTime || '24–48 hours';
    const directInfo = document.getElementById('contact-direct-info');
    if (directInfo) {
      directInfo.innerHTML = `
        <div>📧 <a href="mailto:${esc(email)}" style="color:var(--brand-blue-600);font-weight:600;">${esc(email)}</a></div>
        <div>📍 ${esc(location)} · ⏱ ${esc(ui.responseLabel)}: <strong>${esc(respTime)}</strong></div>
      `;
    }

    const channelsCard = document.getElementById('contact-channels-card');
    if (channelsCard) {
      const socials = siteConfig?.footer?.socials || {};
      const links = [
        ['Email', `mailto:${email}`],
        ['WhatsApp', socials.whatsapp],
        ['Telegram', socials.telegram],
        ['LinkedIn', socials.linkedin],
        ['Facebook', socials.facebook],
        ['Instagram', socials.instagram],
      ].filter(([, href]) => href && /^(https?:\/\/|mailto:)/i.test(href));

      channelsCard.innerHTML = `
        <h3 style="margin: 0 0 8px; font-family: var(--font-display); font-size: 1.08rem;">${esc(ui.directTitle)}</h3>
        <p style="margin: 0 0 12px; font-size: var(--text-sm); color: var(--ink-secondary);">
          ${esc(email)} · ${esc(location)}
        </p>
        <div style="display:flex; flex-wrap:wrap; gap:8px;">
          ${links
            .map(
              ([label, href]) =>
                `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer" class="btn btn-outline" style="min-height:36px; padding-inline:14px; font-size:var(--text-xs);">${esc(label)} ↗</a>`
            )
            .join('')}
        </div>
      `;
    }

    const faqHost = document.getElementById('contact-faq-list');
    if (faqHost) {
      faqHost.innerHTML = (FAQ_DATA[locale] || FAQ_DATA.ar)
        .map(
          (f, i) => `
          <details class="accordion-item" ${i === 0 ? 'open' : ''}>
            <summary>${esc(f.q)}</summary>
            <div class="accordion-body">${esc(f.a)}</div>
          </details>
        `
        )
        .join('');
    }
  }

  if (pageType === 'privacy' || pageType === 'terms') {
    const host = document.getElementById('legal-prose-mount');
    if (host) {
      const list =
        pageType === 'privacy'
          ? buildPrivacySections(locale, brand, email)
          : buildTermsSections(locale, brand, email);
      const extraField = pageType === 'privacy' ? siteConfig?.legal?.privacyExtra : siteConfig?.legal?.termsExtra;
      const extraText = extraField?.[locale] || extraField?.ar || extraField?.en || '';

      host.innerHTML = `
        <div style="margin-bottom: var(--space-5); padding-bottom: var(--space-3); border-bottom: 1px solid var(--border-subtle); display:flex; flex-wrap:wrap; justify-content:space-between; gap:8px; font-size: var(--text-xs); color: var(--ink-muted);">
          <span><strong>${esc(brand)}</strong> · ${esc(ui.updatedLabel)}: <strong>${esc(getLastUpdated())}</strong></span>
          <a href="mailto:${esc(email)}" style="color:var(--brand-blue-600); font-weight:600;">${esc(email)}</a>
        </div>
        ${list.map((s) => `<h2>${esc(s.h)}</h2><p>${esc(s.p)}</p>`).join('')}
        ${extraText ? `<div style="margin-top:var(--space-5); padding:var(--space-4); border-radius:var(--radius-md); background:var(--surface-subtle);">${extraText.split(/\n+/).filter(Boolean).map((p) => `<p>${esc(p)}</p>`).join('')}</div>` : ''}
      `;
    }
  }
}

document.getElementById('contact-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const ui = CONTACT_UI[locale] || CONTACT_UI.ar;
  const email = getContactEmail();
  const name = document.getElementById('c-name')?.value.trim() || '';
  const fromEmail = document.getElementById('c-email')?.value.trim() || '';
  const subject = document.getElementById('c-subject')?.value.trim() || 'Contact Visago';
  const message = document.getElementById('c-msg')?.value.trim() || '';

  const btn = document.getElementById('c-submit-btn');
  const statusBox = document.getElementById('contact-status-box');
  if (btn) {
    btn.disabled = true;
    btn.textContent = ui.sending;
  }

  const endpoint = siteConfig?.contact?.formEndpoint?.trim() || `https://formsubmit.co/ajax/${encodeURIComponent(email)}`;
  let delivered = false;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        name,
        email: fromEmail,
        _replyto: fromEmail,
        _subject: `[${getBrandName()}] ${subject}`,
        subject,
        message,
      }),
    });
    if (res.ok) delivered = true;
  } catch {
    delivered = false;
  }

  if (btn) {
    btn.disabled = false;
    btn.textContent = pt(locale, 'contact.sendBtn');
  }

  if (delivered) {
    form.reset();
    if (statusBox) {
      statusBox.hidden = false;
      statusBox.style.background = 'var(--status-emerald-bg)';
      statusBox.style.color = 'var(--status-emerald-ink)';
      statusBox.style.border = '1px solid var(--status-emerald-border)';
      statusBox.textContent = `✓ ${ui.sentOk}`;
    }
    shell?.toast(ui.sentOk);
  } else {
    const mailto = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(`[${getBrandName()}] ${subject}`)}&body=${encodeURIComponent(`From: ${name} (${fromEmail})\n\n${message}`)}`;
    if (statusBox) {
      statusBox.hidden = false;
      statusBox.style.background = 'var(--status-amber-bg)';
      statusBox.style.color = 'var(--status-amber-ink)';
      statusBox.style.border = '1px solid var(--status-amber-border)';
      statusBox.innerHTML = `${esc(ui.sentFallback)}<div style="margin-top:8px;"><a href="${esc(mailto)}" class="btn btn-primary" style="min-height:36px;">${esc(ui.openMail)}</a></div>`;
    }
  }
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

fetch('./data/site-config.json', { cache: 'no-cache' })
  .then((r) => (r.ok ? r.json() : null))
  .then((cfg) => {
    if (cfg) {
      siteConfig = cfg;
      render();
    }
  })
  .catch(() => {});
