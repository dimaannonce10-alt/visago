/**
 * Visago Dedicated Indeed.com 6-Field Job Scraper
 * Trained specifically on Indeed's job offer layout (works across indeed.com, ma.indeed.com, fr.indeed.com, ca.indeed.com, etc.):
 *   (1) Company Logo / Icon
 *   (2) Company Name
 *   (3) Job Title
 *   (4) Location (+ Salary & Contract Type)
 *   (5) Apply Link (External employer site if off-Indeed, or canonical Indeed viewjob link)
 *   (6) Complete Full Job Description (all in one clean unified description!)
 *
 * Also includes the Universal 1-Click Chrome Bookmarklet ("Send Job → Visago")
 * that works seamlessly on Indeed, LinkedIn, AND any other job board directly from your own browser tab.
 */

function cleanWs(s) {
  return String(s || '')
    .replace(/\u00A0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\r/g, '')
    .trim();
}

export function isIndeedUrl(rawUrl) {
  return /(?:^|\.)indeed\.[a-z.]{2,6}\//i.test(String(rawUrl || '').trim());
}

export function extractIndeedJobKey(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  const m = s.match(/[?&#](?:vjk|jk)=([a-f0-9]{10,24})/i);
  if (m) return m[1];
  const pathM = s.match(/\/(?:viewjob|job)\/[^/?#]*?([a-f0-9]{16})(?:[/?#]|$)/i);
  if (pathM) return pathM[1];
  return '';
}

export function normalizeIndeedUrl(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  try {
    const p = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    const jk = extractIndeedJobKey(s);
    if (jk) return `${p.origin}/viewjob?jk=${jk}`;
    return p.href;
  } catch {
    return s;
  }
}

function detectLangSimple(text) {
  const s = String(text || '');
  const ar = (s.match(/[\u0600-\u06FF]/g) || []).length;
  if (ar > 25) return 'ar';
  const low = s.toLowerCase();
  const fr = (low.match(/\b(missions?|profil|poste|entreprise|comp[eé]tences|exp[eé]rience|responsabilit[eé]s|candidature|dipl[oô]me|recrute|travail|temps plein|cdi|salaire)\b/g) || []).length;
  const es = (low.match(/\b(requisitos|experiencia|empresa|funciones|puesto|candidatos|salario|ubicación|jornada)\b/g) || []).length;
  const en = (low.match(/\b(responsibilities|requirements|qualifications|experience|skills|benefits|full-time|apply|salary|description)\b/g) || []).length;
  if (fr >= en && fr >= es && fr >= 2) return 'fr';
  if (es > en && es > fr && es >= 2) return 'es';
  return fr > en ? 'fr' : 'en';
}

function inferIndeedMetadata(fullText, contractHint = '') {
  const low = `${fullText} ${contractHint}`.toLowerCase();

  const visaSponsored =
    /\b(visa\s*sponsor|work\s*permit|lmia|relocation\s*package|blue\s*card|chancenkarte|تأشيرة\s*عمل|parrainage\s*visa)\b/i.test(low);

  let contractKey = 'cdi';
  let contractLabel = contractHint || 'CDI / Full-Time';
  if (/\b(intern|internship|stage|pfe|trainee|pr[aá]cticas|تدريب)\b/i.test(low)) {
    contractKey = 'stage-pfe';
    contractLabel = 'Stage / Internship';
  } else if (/\b(cdd|contract|temporary|fixed[- ]term|int[eé]rim)\b/i.test(low)) {
    contractKey = 'cdd';
    contractLabel = 'CDD / Contract';
  } else if (/\b(freelance|consultant|ind[eé]pendant)\b/i.test(low)) {
    contractKey = 'freelance';
    contractLabel = 'Freelance';
  } else if (/\b(part[- ]?time|temps\s*partiel)\b/i.test(low)) {
    contractKey = 'cdd';
    contractLabel = 'Part-time';
  } else if (/\b(full[- ]?time|temps\s*plein|cdi|permanent)\b/i.test(low)) {
    contractKey = 'cdi';
    contractLabel = 'CDI / Full-Time';
  }

  let diplomaKey = 'bac+3';
  let diplomaLabel = 'Bac+3 / Bachelor';
  if (/\b(bac\s*\+\s*5|master|ing[eé]nieur|engineer|phd|doctorat|mba|ماستر|مهندس)\b/i.test(low)) {
    diplomaKey = 'bac+5';
    diplomaLabel = 'Bac+5 / Master / Ingénieur';
  } else if (/\b(bac\s*\+\s*2|ofppt|bts|dut|dts|technicien\s*sp[eé]cialis[eé]|ts\b)\b/i.test(low)) {
    diplomaKey = 'bac+2';
    diplomaLabel = 'Bac+2 / Technicien Spécialisé';
  } else if (/\b(baccalaur[eé]at|niveau\s*bac|high\s*school)\b/i.test(low) && !/bac\s*\+\s*[2345]/i.test(low)) {
    diplomaKey = 'bac';
    diplomaLabel = 'Baccalauréat';
  }

  let category = 'private';
  if (contractKey === 'stage-pfe') category = 'internship';
  else if (visaSponsored || /\b(canada|qu[eé]bec|montr[eé]al|luxembourg|germany|allemagne|france|paris|spain|espagne|belgium|dubai|qatar|saudi|usa|united\s*states|uk|london)\b/i.test(low)) category = 'international';
  else if (/\b(infirmier|m[eé]decin|sant[eé]|hospital|nurse|healthcare|pharma|medical)\b/i.test(low)) category = 'healthcare';
  else if (/\b(banque|bank|finance|audit|comptab|assur|accounting)\b/i.test(low)) category = 'banking';
  else if (/\b(developer|d[eé]veloppeur|software|devops|cloud|data|ai|full[- ]?stack|react|python|java|cyber|it\b|informatique)\b/i.test(low)) category = 'tech';

  const sectorGroup =
    category === 'public' ? 'public' : category === 'international' ? 'international' : category === 'internship' ? 'internship' : 'private';

  let locationKey = 'casablanca';
  const locPatterns = [
    ['casablanca', /\bcasablanca|الدار البيضاء\b/i],
    ['rabat', /\brabat|الرباط|sal[eé]|k[eé]nitra\b/i],
    ['tangier', /\btanger|tangier|طنجة|t[eé]touan|nador\b/i],
    ['marrakech', /\bmarrakech|مراكش\b/i],
    ['fes', /\bf[eè]s|فاس|mekn[eè]s\b/i],
    ['agadir', /\bagadir|أكادير\b/i],
    ['canada', /\bcanada|qu[eé]bec|montr[eé]al|toronto\b/i],
    ['europe', /\bfrance|paris|germany|allemagne|berlin|luxembourg|spain|madrid|belgium|netherlands|europe\b/i],
    ['remote', /\bremote|t[eé]l[eé]travail|عن بعد\b/i],
  ];
  for (const [key, re] of locPatterns) {
    if (re.test(low)) {
      locationKey = key;
      break;
    }
  }

  // Extract salary if mentioned in text
  const salM = fullText.match(
    /(?:(?:\$|€|£|MAD|DH|DHS|USD|EUR|CAD)\s?\d[\d\s.,]{1,14}(?:\s*[-–àa]\s*(?:\$|€|£|MAD|DH|DHS|USD|EUR|CAD)?\s?\d[\d\s.,]{1,14})?(?:\s*(?:\/\s*(?:month|mois|year|an|hour|heure)|par\s*(?:mois|an)|a\s*year|an\s*hour))?|\d[\d\s.,]{2,10}(?:\s*[-–àa]\s*\d[\d\s.,]{2,10})?\s*(?:MAD|DH|DHS|EUR|€|\$|USD|CAD)(?:\s*(?:\/\s*(?:month|mois|year|an)|par\s*(?:mois|an)))?)/i
  );

  return {
    visaSponsored,
    contractKey,
    contractLabel,
    diplomaKey,
    diplomaLabel,
    category,
    sectorGroup,
    locationKey,
    salary: salM ? cleanWs(salM[0]) : '',
  };
}

function extractBulletsFromDesc(desc) {
  const lines = String(desc || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const missions = [];
  const requirements = [];
  let mode = 'intro';
  const introParas = [];

  for (const line of lines) {
    const plain = line.replace(/^[-*•#]+\s*/, '').replace(/\*\*/g, '').trim();
    if (!plain) continue;
    const isHeading = line.startsWith('**') || line.startsWith('#') || (plain.length <= 55 && !/[.!?]\s/.test(plain));
    if (isHeading && /^(responsabilit|missions?|t[aâ]ches|duties|what you|your role|activit[eé]s|المهام)/i.test(plain)) {
      mode = 'missions';
      continue;
    }
    if (isHeading && /^(comp[eé]tences|requirements?|qualifications?|profil|exp[eé]rience|formation|niveau|skills|langues|الشروط|المتطلبات)/i.test(plain)) {
      mode = 'requirements';
      continue;
    }
    const isBullet = /^[-*•]\s+/.test(line);
    if (mode === 'missions' && isBullet && missions.length < 10) missions.push(plain);
    else if (mode === 'requirements' && (isBullet || plain.length <= 160) && requirements.length < 10) requirements.push(plain);
    else if (mode === 'intro' && !isBullet && plain.length >= 40 && introParas.length < 2) introParas.push(plain);
  }
  return { introParas, missions, requirements };
}

function isIndeedBotChallenge(text) {
  const low = String(text || '').toLowerCase();
  return (
    low.includes('additional verification required') ||
    low.includes('just a moment...') ||
    low.includes('troubleshooting cloudflare errors') ||
    low.includes('your ray id for this request') ||
    low.includes('enable javascript and cookies to continue') ||
    low.includes('unusual traffic from your computer')
  );
}

function finalizeIndeedExtracted({
  title,
  company,
  location,
  logo,
  applyUrl,
  indeedUrl,
  salary,
  workType,
  description,
  captureSource = 'Indeed 6-Field Extractor',
}) {
  const cleanTitle = cleanWs(title || 'Indeed Job Offer').replace(/\s*[-–|]\s*Indeed(\.[a-z]+)?.*$/i, '').trim();
  const cleanCompany = cleanWs(company || 'Employer on Indeed');
  const cleanLocation = cleanWs(location || 'Morocco');
  const cleanLogo = String(logo || '').trim();
  const cleanIndeedUrl = normalizeIndeedUrl(indeedUrl || applyUrl || '');
  const cleanApply = String(applyUrl || cleanIndeedUrl || '').trim();
  const isExternalApply = Boolean(cleanApply && !isIndeedUrl(cleanApply));
  const cleanDesc = String(description || '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();

  const combined = `${cleanTitle}\n${cleanCompany}\n${cleanLocation}\n${workType || ''}\n${salary || ''}\n${cleanDesc}`;
  const detectedLang = detectLangSimple(combined);
  const inferred = inferIndeedMetadata(combined, workType || '');
  const { introParas, missions, requirements } = extractBulletsFromDesc(cleanDesc);

  let summary = introParas[0] || '';
  if (!summary) {
    const templates = {
      ar: `تعلن ${cleanCompany} عن توظيف ${cleanTitle} في ${cleanLocation}. اكتشف التفاصيل الكاملة ورابط التقديم المباشر.`,
      fr: `${cleanCompany} recrute : ${cleanTitle} à ${cleanLocation}. Consultez la description complète et postulez directement.`,
      es: `${cleanCompany} busca: ${cleanTitle} en ${cleanLocation}. Consulta la descripción completa y postula directamente.`,
      en: `${cleanCompany} is hiring: ${cleanTitle} in ${cleanLocation}. View the complete job description and apply directly.`,
    };
    summary = templates[detectedLang] || templates.en;
  }
  if (summary.length > 240) summary = summary.slice(0, 236).trim() + '…';

  const orgShort =
    cleanCompany
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0])
      .join('')
      .toUpperCase() || 'IN';

  const defaultCompByLang = {
    ar: inferred.visaSponsored ? 'راتب تنافسي + مرافقة الفيزا' : 'راتب تنافسي حسب الخبرة',
    fr: inferred.visaSponsored ? 'Package compétitif + Relocation Visa' : 'Salaire compétitif selon profil',
    es: inferred.visaSponsored ? 'Salario competitivo + Reubicación Visa' : 'Salario competitivo según perfil',
    en: inferred.visaSponsored ? 'Competitive + Visa Relocation' : 'Competitive (According to profile)',
  };

  return {
    jobKey: extractIndeedJobKey(cleanIndeedUrl),
    sourceUrl: cleanApply,
    indeedUrl: cleanIndeedUrl,
    isExternalApply,
    host: isExternalApply
      ? (() => {
          try {
            return new URL(cleanApply).hostname.replace(/^www\./, '');
          } catch {
            return 'indeed.com';
          }
        })()
      : 'indeed.com',
    sourceTag: 'Visago · Indeed',
    detectedLang,
    logo: cleanLogo,
    selectedLogo: cleanLogo,
    selectedCover: '',
    images: cleanLogo ? [{ url: cleanLogo, alt: `${cleanCompany} Logo`, role: 'logo', priority: 10 }] : [],
    organization: cleanCompany,
    organizationShort: orgShort.slice(0, 4),
    title: cleanTitle,
    location: cleanLocation,
    locationKey: inferred.locationKey,
    contractKey: inferred.contractKey,
    contract: cleanWs(workType) || inferred.contractLabel,
    diplomaKey: inferred.diplomaKey,
    diploma: inferred.diplomaLabel,
    category: inferred.category,
    sectorGroup: inferred.sectorGroup,
    visaSponsored: inferred.visaSponsored,
    positions: 1,
    compensation: cleanWs(salary) || inferred.salary || defaultCompByLang[detectedLang] || defaultCompByLang.en,
    deadline: '',
    summary,
    body: cleanDesc,
    fullDescription: cleanDesc,
    missions,
    requirements,
    benefits: [],
    rawScrapedText: cleanDesc.slice(0, 8000),
    signals: [
      captureSource,
      cleanLogo ? '1. Logo ✓' : null,
      cleanCompany ? '2. Company ✓' : null,
      cleanTitle ? '3. Title ✓' : null,
      cleanLocation ? '4. Location ✓' : null,
      isExternalApply ? '5. External Apply ✓' : '5. Indeed Apply Link',
      cleanDesc ? `6. Full Description (${cleanDesc.length} chars) ✓` : null,
    ].filter(Boolean),
  };
}

/**
 * Parse Indeed HTML or Jina Markdown when Indeed returns the job page directly.
 */
export function parseIndeedMarkdown(rawUrl, jinaText) {
  if (!jinaText || isIndeedBotChallenge(jinaText)) {
    throw new Error(
      'Indeed.com showed Cloudflare anti-bot verification to the remote fetcher. Use the 1-Click Chrome Bookmarklet ("📌 Send Job → Visago") while viewing the job on Indeed, OR paste the Indeed page text in the "Paste Indeed Text" tab!'
    );
  }

  const canonicalUrl = normalizeIndeedUrl(rawUrl);
  const idx = jinaText.indexOf('Markdown Content:');
  const md = idx >= 0 ? jinaText.slice(idx + 17).trim() : jinaText.trim();

  // Title line format on Indeed: "Job Title - Location - Indeed.com"
  let title = '';
  let location = '';
  const tM = jinaText.match(/^Title:\s*(.+)$/m);
  if (tM) {
    const rawT = cleanWs(tM[1]).replace(/\s*[-–|]\s*Indeed(\.[a-z.]+)?\s*$/i, '').trim();
    const parts = rawT.split(/\s+[-–]\s+/);
    title = parts[0] || rawT;
    if (parts.length >= 2) location = parts[parts.length - 1];
  }

  const h1M = md.match(/^#\s+(.+)$/m);
  if (h1M && !/indeed|verification/i.test(h1M[1])) {
    title = cleanWs(h1M[1]);
  }

  // Logo image (ignore indeed's own brand logo)
  let logo = '';
  for (const m of md.matchAll(/!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/gi)) {
    if (!/indeed\s*logo|indeed\.com\/images|blob:/i.test(m[1] + m[2])) {
      logo = m[2];
      break;
    }
  }

  // Company name often appears right after H1 as a link to /cmp/
  let company = '';
  const cmpM = md.match(/\[([^\]]{2,80})\]\(https?:\/\/[a-z.]*indeed\.[a-z.]+\/cmp\/[^)]+\)/i);
  if (cmpM) company = cleanWs(cmpM[1]);

  // Extract main description starting from "Full job description" / "Description du poste" if present
  let desc = md;
  const startMatch = desc.search(/(?:^|\n)(?:#+\s*)?(?:Full job description|Description compl[eè]te du poste|Description du poste|Job description)/i);
  if (startMatch >= 0) {
    desc = desc.slice(startMatch).replace(/^(?:\n)?(?:#+\s*)?(?:Full job description|Description compl[eè]te du poste|Description du poste|Job description)\s*/i, '');
  }
  const stopMarkers = [
    /\nReport job/i,
    /\nSignaler cette offre/i,
    /\nHiring Insights/i,
    /\nIf you require alternative methods/i,
    /\n©\s*20\d\d\s*Indeed/i,
  ];
  for (const re of stopMarkers) {
    const pos = desc.search(re);
    if (pos > 60) desc = desc.slice(0, pos);
  }

  desc = desc
    .replace(/^\s*!\[[^\]]*\]\([^)]+\)\s*$/gm, '')
    .replace(/^\*\s+/gm, '- ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return finalizeIndeedExtracted({
    title,
    company,
    location,
    logo,
    applyUrl: canonicalUrl,
    indeedUrl: canonicalUrl,
    salary: '',
    workType: '',
    description: desc,
    captureSource: 'Indeed Link Extractor',
  });
}

/**
 * Attempt to scrape a public Indeed job link directly (cleanly reports Cloudflare block if Indeed gates automated access).
 */
export async function scrapeIndeedJobDirect(rawUrl) {
  const canonicalUrl = normalizeIndeedUrl(rawUrl);
  if (!isIndeedUrl(canonicalUrl)) {
    throw new Error('Please paste a valid Indeed job link (e.g. https://ma.indeed.com/viewjob?jk=... or https://www.indeed.com/viewjob?jk=...).');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14000);
  let jinaText = '';
  try {
    const res = await fetch(`https://r.jina.ai/${canonicalUrl}`, {
      headers: { Accept: 'text/plain' },
      signal: controller.signal,
    });
    if (res.ok) jinaText = await res.text();
  } catch {
    // handled below
  } finally {
    clearTimeout(timer);
  }

  return parseIndeedMarkdown(canonicalUrl, jinaText);
}

/**
 * Clean extractor when the user pastes copied Indeed page text (works 100% even when Indeed blocks remote scrapers!).
 */
export function extractIndeedFromPastedText(rawText, rawUrl = '', companyHint = '') {
  const text = String(rawText || '').replace(/\r/g, '').trim();
  if (text.length < 30) throw new Error('Please paste the Indeed job offer text first.');

  const noiseLines =
    /^(skip to main content|indeed home|home|company reviews|find salaries|sign in|connexion|employers\s*\/\s*post job|entreprises\s*\/\s*publier|apply now|postuler maintenant|postuler sur le site|apply on company site|save|enregistrer|report job|signaler cette offre|job details|d[eé]tails du poste|profile insights|here's how the job qualifications|full job description|description compl[eè]te du poste|description du poste|show more|voir plus|be the first to apply|urgently hiring|recrutement urgent|responsive employer|easily apply|candidature simplifi[eé]e)$/i;

  const lines = text
    .split('\n')
    .map((l) => cleanWs(l))
    .filter((l) => l && !noiseLines.test(l) && !/^\d+(\.\d+)?\s*(stars?|out of 5|★|reviews?|avis)$/i.test(l));

  // Cut trailing Indeed footer noise
  const cutIdx = lines.findIndex((l) => /^(if you require alternative methods|hiring insights|©\s*20\d\d\s*indeed|career advice|browse jobs)/i.test(l));
  const cleanLines = cutIdx > 3 ? lines.slice(0, cutIdx) : lines;

  const title = cleanLines[0] || 'Indeed Job Offer';
  let company = cleanWs(companyHint);
  let location = '';
  let salary = '';
  let workType = '';
  let descStart = 1;

  for (let i = 1; i < Math.min(8, cleanLines.length); i++) {
    const l = cleanLines[i];
    if (!company && l.length <= 70 && !/\d{4,}/.test(l) && !/(full-time|part-time|temps plein|cdi|cdd|remote|hybride|sur site)/i.test(l)) {
      company = l.replace(/\s+\d\.\d\s*★?$/, '').trim();
      descStart = i + 1;
      continue;
    }
    if (!location && l.length <= 75 && /(morocco|maroc|casablanca|rabat|tanger|tangier|marrakech|f[eè]s|agadir|k[eé]nitra|nador|france|paris|canada|qu[eé]bec|montr[eé]al|remote|t[eé]l[eé]travail|spain|germany|dubai|uk|usa|,\s*[A-Z]{2}\b)/i.test(l)) {
      location = l;
      descStart = Math.max(descStart, i + 1);
      continue;
    }
    if (!salary && /(\$|€|£|MAD|DH|DHS|USD|EUR|CAD)/i.test(l) && /\d/.test(l) && l.length <= 65) {
      salary = l;
      descStart = Math.max(descStart, i + 1);
      continue;
    }
    if (!workType && /^(full[- ]?time|part[- ]?time|contract|permanent|temporary|internship|temps\s*plein|temps\s*partiel|cdi|cdd|stage|freelance)(\s*[,·|]\s*(full[- ]?time|part[- ]?time|cdi|cdd|remote|hybrid|on-site|temps\s*plein|t[eé]l[eé]travail))*$/i.test(l)) {
      workType = l;
      descStart = Math.max(descStart, i + 1);
    }
  }

  const description = cleanLines.slice(descStart).join('\n').trim() || cleanLines.join('\n');

  return finalizeIndeedExtracted({
    title,
    company: company || 'Employer on Indeed',
    location: location || 'Morocco',
    logo: '',
    applyUrl: rawUrl,
    indeedUrl: rawUrl,
    salary,
    workType,
    description,
    captureSource: 'Indeed Text Extractor',
  });
}

/**
 * Normalize payload captured by the 1-Click Chrome Bookmarklet directly from the user's open Indeed tab!
 */
export function buildIndeedExtractedFromBookmarklet(data) {
  return finalizeIndeedExtracted({
    title: data.title,
    company: data.company,
    location: data.location,
    logo: data.logo,
    applyUrl: data.applyUrl || data.pageUrl,
    indeedUrl: data.pageUrl || data.applyUrl,
    salary: data.salary || '',
    workType: data.workType || '',
    description: data.description || '',
    captureSource: 'Indeed Chrome Capture',
  });
}

/**
 * Universal 1-Click Chrome Bookmarklet ("📌 Send Job → Visago")
 * Works seamlessly on:
 *   1. Indeed.com (all countries: indeed.com, ma.indeed.com, fr.indeed.com, ca.indeed.com...)
 *   2. LinkedIn.com (clicks "...more" automatically & grabs all 6 exact fields!)
 *   3. Any other job site open in Chrome!
 */
export function buildUniversalJobBookmarkletHref(adminUrl) {
  const cleanAdmin = String(adminUrl || 'https://dimaannonce10-alt.github.io/visago/admin/').split('#')[0].split('?')[0];
  const fn = `
(async function(){
  const host=location.hostname.toLowerCase();
  const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
  const txt=(sels)=>{for(const s of sels){const el=document.querySelector(s);if(el&&el.textContent.trim())return el.textContent.trim().replace(/\\s+/g,' ');}return '';};
  const cleanDesc=(el)=>{
    if(!el)return '';
    const c=el.cloneNode(true);
    c.querySelectorAll('button,script,style').forEach(e=>e.remove());
    c.querySelectorAll('li').forEach(li=>{li.textContent='\\n- '+li.textContent.trim();});
    c.querySelectorAll('p,br,h2,h3,h4,div').forEach(n=>{n.insertAdjacentText('beforebegin','\\n');});
    return (c.textContent||'').replace(/[ \\t]+/g,' ').replace(/\\n{3,}/g,'\\n\\n').trim().slice(0,6500);
  };
  const send=(hashKey,obj)=>{
    const b64=btoa(unescape(encodeURIComponent(JSON.stringify(obj))));
    window.open(${JSON.stringify(cleanAdmin)}+'#'+hashKey+'='+encodeURIComponent(b64),'_blank');
  };

  if(/linkedin\\.com$/.test(host)){
    const moreBtn=document.querySelector('button.jobs-description__footer-button,button[aria-label*="more" i][class*="show-more"],button.show-more-less-html__button--more,.jobs-description button[aria-expanded="false"]');
    if(moreBtn){try{moreBtn.click();await wait(350);}catch(e){}}
    const logoEl=document.querySelector('.job-details-jobs-unified-top-card__company-logo img,.jobs-unified-top-card__company-logo img,.artdeco-entity-image[src*="company-logo"],img[src*="company-logo"]');
    const logo=logoEl?(logoEl.getAttribute('src')||logoEl.getAttribute('data-delayed-url')||''):'';
    const company=txt(['.job-details-jobs-unified-top-card__company-name a','.job-details-jobs-unified-top-card__company-name','.jobs-unified-top-card__company-name a','.topcard__org-name-link']);
    const title=txt(['.job-details-jobs-unified-top-card__job-title h1','.job-details-jobs-unified-top-card__job-title','.jobs-unified-top-card__job-title','h1.t-24','.top-card-layout__title','h1']);
    let loc=txt(['.job-details-jobs-unified-top-card__primary-description-container .tvm__text','.job-details-jobs-unified-top-card__bullet','.jobs-unified-top-card__bullet','.topcard__flavor--bullet']);
    if(!loc){const p=document.querySelector('.job-details-jobs-unified-top-card__primary-description-container');if(p)loc=(p.textContent||'').split('·')[0].trim();}
    const workType=Array.from(document.querySelectorAll('.job-details-preferences-and-skills__pill,.job-details-fit-level-preferences button,.jobs-unified-top-card__job-insight')).map(e=>e.textContent.trim().replace(/\\s+/g,' ')).filter(t=>/on-site|remote|hybrid|full-time|part-time|contract|intern|cdi|cdd|stage|présentiel|hybride|temps/i.test(t)).slice(0,2).join(' · ');
    let applyUrl='';
    const codeApply=document.querySelector('code#applyUrl');
    if(codeApply){const m=codeApply.innerHTML.match(/url=([^&"\\s]+)/i);if(m)applyUrl=decodeURIComponent(m[1]);}
    if(!applyUrl){const aBtn=document.querySelector('a.jobs-apply-button,a[data-tracking-control-name*="apply-link-offsite"],.jobs-s-apply a[href^="http"]');if(aBtn&&aBtn.href&&!/linkedin\\.com\\/jobs/i.test(aBtn.href))applyUrl=aBtn.href;}
    const description=cleanDesc(document.querySelector('#job-details,.jobs-description-content__text,.jobs-box__html-content,.show-more-less-html__markup'));
    const jid=(location.href.match(/currentJobId=(\\d+)/i)||location.href.match(/\\/jobs\\/view\\/(?:[^/?#]*-)?(\\d+)/i)||[])[1]||'';
    const linkedInUrl=jid?('https://www.linkedin.com/jobs/view/'+jid+'/'):location.href;
    return send('li-import',{logo,company,title,location:loc,workType,applyUrl:applyUrl||linkedInUrl,linkedInUrl,description});
  }

  if(/indeed\\./.test(host)){
    const logoEl=document.querySelector('img[data-testid="companyAvatar-image"],.jobsearch-CompanyAvatar-image,.jobsearch-JobInfoHeader-companyLogo img,img[class*="CompanyLogo"]');
    const logo=logoEl?(logoEl.getAttribute('src')||''):'';
    const company=txt(['[data-testid="inlineHeader-companyName"] a','[data-testid="inlineHeader-companyName"]','[data-company-name="true"]','.jobsearch-InlineCompanyRating-companyHeader a','.jobsearch-InlineCompanyRating-companyHeader']);
    const title=txt(['h1[data-testid="jobsearch-JobInfoHeader-title"] span','h1[data-testid="jobsearch-JobInfoHeader-title"]','h2[data-testid="simpler-jobTitle"]','.jobsearch-JobInfoHeader-title','h1']);
    const loc=txt(['[data-testid="inlineHeader-companyLocation"]','[data-testid="job-location"]','[data-testid="jobsearch-JobInfoHeader-companyLocation"]','.jobsearch-JobInfoHeader-subtitle > div:last-child']);
    const salEl=document.querySelector('#salaryInfoAndJobType,[data-testid="jobsearch-OtherJobDetailsContainer"]');
    const salTxt=salEl?salEl.textContent.trim().replace(/\\s+/g,' '):'';
    let salary='';let workType='';
    if(salTxt){
      const sm=salTxt.match(/(?:\\$|€|£|MAD|DH|USD|EUR|CAD)[\\d\\s.,\\-–a-z\\/]+|\\d[\\d\\s.,\\-–]+(?:MAD|DH|EUR|€|\\$)[a-z\\s\\/]*/i);
      if(sm)salary=sm[0].trim();
      const wm=salTxt.match(/(?:Full-time|Part-time|Permanent|Contract|Temporary|Internship|Temps plein|Temps partiel|CDI|CDD|Stage|Freelance)/i);
      if(wm)workType=wm[0].trim();
    }
    let applyUrl='';
    const extBtn=document.querySelector('#applyButtonLinkContainer a[href^="http"],a[data-testid="apply-button-link"][href^="http"],.jobsearch-IndeedApplyButton-newDesign a[href^="http"]');
    if(extBtn&&extBtn.href)applyUrl=extBtn.href;
    const jk=(location.href.match(/[?&#](?:vjk|jk)=([a-f0-9]{10,24})/i)||[])[1]||'';
    const pageUrl=jk?(location.origin+'/viewjob?jk='+jk):location.href;
    const description=cleanDesc(document.querySelector('#jobDescriptionText,.jobsearch-jobDescriptionText,[data-testid="jobDescriptionText"]'));
    return send('ind-import',{logo,company,title,location:loc,salary,workType,applyUrl:applyUrl||pageUrl,pageUrl,description});
  }

  const title=txt(['h1','.job-title','[class*="job-title"]'])||document.title;
  const logoEl=document.querySelector('img[class*="logo" i],meta[property="og:image"]');
  const logo=logoEl?(logoEl.getAttribute('src')||logoEl.getAttribute('content')||''):'';
  const description=cleanDesc(document.querySelector('article,main,[class*="description" i]')||document.body);
  return send('ind-import',{logo,company:host.replace(/^www\\./,''),title,location:'',salary:'',workType:'',applyUrl:location.href,pageUrl:location.href,description});
})();`.replace(/\s*\n\s*/g, '');
  return `javascript:${fn}`;
}
