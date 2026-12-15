/**
 * Visago Dedicated LinkedIn Job Scraper
 * Trained specifically on LinkedIn's exact 6-field job offer layout:
 *   (1) Company Logo / Icon
 *   (2) Company Name
 *   (3) Job Title
 *   (4) Location (+ Work Type / Contract / Seniority)
 *   (5) Apply Link (External employer URL when available, or clean LinkedIn job link)
 *   (6) Complete "About the job" Description (100% unclipped — everything behind "more" included in one clean description!)
 */

function cleanWs(s) {
  return String(s || '')
    .replace(/\u00A0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\r/g, '')
    .trim();
}

export function isLinkedInUrl(rawUrl) {
  return /(?:^|\.)linkedin\.com\//i.test(String(rawUrl || '').trim());
}

export function extractLinkedInJobId(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  // Pattern 1: ?currentJobId=4498427518 (from LinkedIn Search / Collections / Recommended)
  const qMatch = s.match(/[?&]currentJobId=(\d{6,14})/i);
  if (qMatch) return qMatch[1];
  // Pattern 2: /jobs/view/slug-4498427518 or /jobs/view/4498427518
  const viewMatch = s.match(/\/jobs\/view\/(?:[^/?#]*-)?(\d{6,14})(?:[/?#]|$)/i);
  if (viewMatch) return viewMatch[1];
  // Pattern 3: /jobPosting/4498427518
  const gpMatch = s.match(/\/jobPosting\/(\d{6,14})/i);
  if (gpMatch) return gpMatch[1];
  // Pattern 4: bare numeric ID pasted directly
  if (/^\d{8,14}$/.test(s)) return s;
  return '';
}

export function isLinkedInSearchUrl(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!isLinkedInUrl(s)) return false;
  if (extractLinkedInJobId(s)) return false;
  return /\/jobs\/(search|collections|recommendations)/i.test(s) || /\/jobs\/?(\?|$)/i.test(s);
}

async function fetchJinaText(targetUrl, timeoutMs = 16000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`https://r.jina.ai/${targetUrl}`, {
      headers: { Accept: 'text/plain' },
      signal: controller.signal,
    });
    if (!res.ok) return '';
    const txt = await res.text();
    return txt && txt.length > 60 ? txt : '';
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

function getMarkdownBody(jinaText) {
  if (!jinaText) return '';
  const idx = jinaText.indexOf('Markdown Content:');
  return idx >= 0 ? jinaText.slice(idx + 17).trim() : jinaText.trim();
}

function detectLangSimple(text) {
  const s = String(text || '');
  const ar = (s.match(/[\u0600-\u06FF]/g) || []).length;
  if (ar > 25) return 'ar';
  const low = s.toLowerCase();
  const fr = (low.match(/\b(missions?|profil|poste|entreprise|comp[eé]tences|exp[eé]rience|responsabilit[eé]s|candidature|dipl[oô]me|recrute|travail|bac\+)\b/g) || []).length;
  const es = (low.match(/\b(requisitos|experiencia|empresa|funciones|puesto|candidatos|salario|ubicación)\b/g) || []).length;
  const en = (low.match(/\b(responsibilities|requirements|qualifications|experience|skills|benefits|about the job|full-time|apply)\b/g) || []).length;
  if (fr >= en && fr >= es && fr >= 2) return 'fr';
  if (es > en && es > fr && es >= 2) return 'es';
  return fr > en ? 'fr' : 'en';
}

function inferLinkedInMetadata(fullText, employmentType = '') {
  const low = `${fullText} ${employmentType}`.toLowerCase();

  const visaSponsored =
    /\b(visa\s*sponsor|work\s*permit|lmia|relocation\s*package|blue\s*card|chancenkarte|تأشيرة\s*عمل|parrainage\s*visa)\b/i.test(low);

  let contractKey = 'cdi';
  let contractLabel = employmentType || 'Full-time / CDI';
  if (/\b(intern|internship|stage|pfe|trainee|pr[aá]cticas|تدريب)\b/i.test(low)) {
    contractKey = 'stage-pfe';
    contractLabel = 'Stage / Internship';
  } else if (/\b(contract|temporary|cdd|fixed[- ]term)\b/i.test(low)) {
    contractKey = 'cdd';
    contractLabel = 'CDD / Contract';
  } else if (/\b(freelance|consultant)\b/i.test(low)) {
    contractKey = 'freelance';
    contractLabel = 'Freelance';
  } else if (/\b(part[- ]?time|temps\s*partiel)\b/i.test(low)) {
    contractKey = 'cdd';
    contractLabel = 'Part-time';
  } else if (/\b(full[- ]?time|temps\s*plein|cdi)\b/i.test(low)) {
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
  } else if (/\b(baccalaur[eé]at|niveau\s*bac)\b/i.test(low) && !/bac\s*\+\s*[2345]/i.test(low)) {
    diplomaKey = 'bac';
    diplomaLabel = 'Baccalauréat';
  }

  let category = 'private';
  if (contractKey === 'stage-pfe') category = 'internship';
  else if (visaSponsored || /\b(canada|qu[eé]bec|montr[eé]al|luxembourg|germany|allemagne|france|paris|spain|espagne|belgium|dubai|qatar|saudi)\b/i.test(low)) category = 'international';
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

  return { visaSponsored, contractKey, contractLabel, diplomaKey, diplomaLabel, category, sectorGroup, locationKey };
}

function cleanLinkedInDescription(rawGuestMd) {
  let body = getMarkdownBody(rawGuestMd);
  if (!body) return { fullDescription: '', seniority: '', employmentType: '', industries: '', externalUrl: '' };

  // Extract structured LinkedIn footer metadata before cutting it off
  const grabMeta = (heading) => {
    const m = body.match(new RegExp(`###\\s*${heading}\\s*\\n+([^\\n*#]+)`, 'i'));
    return m ? cleanWs(m[1]) : '';
  };
  const seniority = grabMeta('Seniority level');
  const employmentType = grabMeta('Employment type');
  const industries = grabMeta('Industries');

  // Remove LinkedIn top/bottom UI chrome while keeping 100% of "About the job" intact!
  body = body
    .replace(/^Direct message the job poster[^\n]*\n*/gim, '')
    .replace(/^\s*!\[[^\]]*\]\([^)]+\)\s*$/gm, '');

  const cutMarkers = [
    /\n\*\s+###\s*Seniority level/i,
    /\n###\s*Seniority level/i,
    /\n\*\s+###\s*Employment type/i,
    /\n###\s*Employment type/i,
    /\nReferrals increase your chances/i,
    /\n\[See who you know\]/i,
    /\nShow more\s*$/i,
    /\nShow less\s*$/i,
    /\n##\s*Similar jobs/i,
  ];
  for (const re of cutMarkers) {
    const idx = body.search(re);
    if (idx > 40) body = body.slice(0, idx);
  }

  // Detect any direct external application URL inside the description (excluding linkedin/licdn)
  let externalUrl = '';
  const urlMatches = body.match(/https?:\/\/[^\s)>"',]+/gi) || [];
  for (const u of urlMatches) {
    if (!/(linkedin\.com|licdn\.com)/i.test(u)) {
      externalUrl = u.replace(/[.,;]+$/, '');
      break;
    }
  }

  // Clean up glued bold headings from LinkedIn HTML like "**Competences****Niveau d'études**" -> clean headings & spacing
  body = body
    .replace(/\*\*\s*\*\*/g, '\n\n**')
    .replace(/\*\*([^*]{2,60})\*\*(?=[^\s\n*.,:;!?])/g, '**$1**\n')
    .replace(/^\*\s{2,}/gm, '- ')
    .replace(/^\*\s+/gm, '- ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { fullDescription: body, seniority, employmentType, industries, externalUrl };
}

function extractSectionsFromLinkedInDesc(fullDescription) {
  const lines = String(fullDescription || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const missions = [];
  const requirements = [];
  const benefits = [];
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
    if (isHeading && /^(benefits?|avantages|perks|what we offer|ce que nous offrons|المزايا)/i.test(plain)) {
      mode = 'benefits';
      continue;
    }
    if (isHeading && /^(autres?|other|the company|location|contact|one passion)/i.test(plain)) {
      mode = 'other';
      continue;
    }

    const isBullet = /^[-*•]\s+/.test(line);
    if (mode === 'missions' && isBullet && missions.length < 10) {
      missions.push(plain);
    } else if (mode === 'requirements' && (isBullet || plain.length <= 160) && requirements.length < 10) {
      requirements.push(plain);
    } else if (mode === 'benefits' && isBullet && benefits.length < 6) {
      benefits.push(plain);
    } else if (mode === 'intro' && !isBullet && plain.length >= 40 && introParas.length < 2) {
      introParas.push(plain);
    }
  }

  return { introParas, missions, requirements, benefits };
}

/**
 * Parse the 2 Jina Reader responses (view page + guest jobPosting) into Visago's 6 exact LinkedIn fields.
 */
export function parseLinkedInDualMarkdown(jobId, viewText, guestText) {
  const canonicalUrl = `https://www.linkedin.com/jobs/view/${jobId}/`;
  const viewMd = getMarkdownBody(viewText);

  // (3) Job Title, (2) Company Name, (4) Location from View Title line:
  // "Title: Responsable Technique- Nador West Med Terminal at Liebherr Group — Casablanca, Casablanca-Settat, Morocco | LinkedIn Jobs"
  let title = '';
  let organization = '';
  let location = '';

  const titleLineMatch = String(viewText || '').match(/^Title:\s*(.+)$/m);
  if (titleLineMatch) {
    const rawT = cleanWs(titleLineMatch[1]).replace(/\s*\|\s*LinkedIn(?:\s+Jobs)?\s*$/i, '').trim();
    // Split "Job Title at Company — Location"
    const dashParts = rawT.split(/\s+[—–]\s+/);
    const leftPart = dashParts[0] || rawT;
    if (dashParts[1]) location = cleanWs(dashParts.slice(1).join(' — '));
    const atIdx = leftPart.lastIndexOf(' at ');
    if (atIdx > 2) {
      title = cleanWs(leftPart.slice(0, atIdx));
      organization = cleanWs(leftPart.slice(atIdx + 4));
    } else {
      // French LinkedIn title fallback: "Company recrute pour des postes de Title (Location)"
      const frMatch = rawT.match(/^(.+?)\s+recrute\s+pour\s+des\s+postes\s+de\s+(.+?)(?:\s*\(([^)]+)\))?$/i);
      if (frMatch) {
        organization = cleanWs(frMatch[1]);
        title = cleanWs(frMatch[2]);
        if (frMatch[3] && !location) location = cleanWs(frMatch[3]);
      } else {
        title = rawT;
      }
    }
  }

  // Fallback / reinforcement for (2) Company + (4) Location from topcard markdown line:
  // [Liebherr Group](https://de.linkedin.com/company/liebherr?...)Casablanca, Casablanca-Settat, Morocco
  const compLocMatch = viewMd.match(/\[([^\]]{2,80})\]\(https?:\/\/[a-z.]*linkedin\.com\/company\/[^)\s]+(?:\s+"[^"]*")?\)([^\n]*)/i);
  if (compLocMatch) {
    if (!organization) organization = cleanWs(compLocMatch[1]);
    const inlineLoc = cleanWs(compLocMatch[2]);
    if (inlineLoc && inlineLoc.length >= 3 && !location) {
      location = inlineLoc;
    }
  }

  // (1) Company Icon / Logo (STRICTLY company-logo, never recruiter profile photo!)
  let logo = '';
  const logoMatches = viewMd.matchAll(/!\[[^\]]*\]\((https:\/\/media\.licdn\.com\/dms\/image\/[^)\s]+)\)/gi);
  for (const m of logoMatches) {
    const u = m[1];
    if (/company-logo/i.test(u)) {
      logo = u;
      break;
    }
  }

  // (6) Full "About the job" description (100% unclipped from guest jobPosting endpoint!)
  const parsedGuest = cleanLinkedInDescription(guestText);
  let fullDescription = parsedGuest.fullDescription;

  // Fallback if guest endpoint returned empty: extract from view page before "## Similar jobs"
  if (!fullDescription && viewMd) {
    const fallback = cleanLinkedInDescription(viewText);
    fullDescription = fallback.fullDescription;
  }

  // Extract employment type / seniority from view page bullets if guest missed them
  let employmentType = parsedGuest.employmentType;
  if (!employmentType) {
    const empM = viewMd.match(/^\*\s+(Full-time|Part-time|Contract|Internship|Temporary|Volunteer|Temps plein|CDI|CDD|Stage)\s*$/im);
    if (empM) employmentType = cleanWs(empM[1]);
  }

  // (5) Apply Link: external employer URL if found, else canonical LinkedIn URL
  const isExternalApply = Boolean(parsedGuest.externalUrl);
  const applyUrl = parsedGuest.externalUrl || canonicalUrl;

  const combined = `${title}\n${organization}\n${location}\n${employmentType}\n${fullDescription}`;
  const detectedLang = detectLangSimple(combined);
  const inferred = inferLinkedInMetadata(combined, employmentType);
  const { introParas, missions, requirements, benefits } = extractSectionsFromLinkedInDesc(fullDescription);

  // Crisp 1-2 sentence summary for board card
  let summary = introParas[0] || '';
  if (!summary) {
    const templates = {
      ar: `تعلن ${organization || 'الشركة'} عن توظيف ${title || 'منصب جديد'} في ${location || 'المغرب'}. اكتشف التفاصيل الكاملة ورابط التقديم المباشر.`,
      fr: `${organization || "L'entreprise"} recrute : ${title || 'Nouveau poste'} à ${location || 'Maroc'}. Consultez la description complète et postulez directement.`,
      es: `${organization || 'La empresa'} busca: ${title || 'Nuevo puesto'} en ${location || 'Marruecos'}. Consulta la descripción completa y postula directamente.`,
      en: `${organization || 'Employer'} is hiring: ${title || 'Open Position'} in ${location || 'Morocco'}. View the complete role description and apply directly.`,
    };
    summary = templates[detectedLang] || templates.en;
  }
  if (summary.length > 240) summary = summary.slice(0, 236).trim() + '…';

  const orgShort =
    (organization || 'LI')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0])
      .join('')
      .toUpperCase() || 'LI';

  const defaultCompByLang = {
    ar: inferred.visaSponsored ? 'راتب تنافسي + مرافقة الفيزا' : 'راتب تنافسي حسب الخبرة',
    fr: inferred.visaSponsored ? 'Package compétitif + Relocation Visa' : 'Salaire compétitif selon profil',
    es: inferred.visaSponsored ? 'Salario competitivo + Reubicación Visa' : 'Salario competitivo según perfil',
    en: inferred.visaSponsored ? 'Competitive + Visa Relocation' : 'Competitive (According to profile)',
  };

  return {
    jobId,
    sourceUrl: applyUrl,
    linkedInUrl: canonicalUrl,
    isExternalApply,
    host: 'linkedin.com',
    sourceTag: 'Visago · LinkedIn',
    detectedLang,
    logo,
    selectedLogo: logo,
    selectedCover: '',
    images: logo ? [{ url: logo, alt: `${organization || 'Company'} Logo`, role: 'logo', priority: 10 }] : [],
    organization: organization || 'Company on LinkedIn',
    organizationShort: orgShort.slice(0, 4),
    title: title || 'LinkedIn Job Offer',
    location: location || 'Morocco',
    locationKey: inferred.locationKey,
    contractKey: inferred.contractKey,
    contract: inferred.contractLabel,
    seniority: parsedGuest.seniority || '',
    industries: parsedGuest.industries || '',
    diplomaKey: inferred.diplomaKey,
    diploma: inferred.diplomaLabel,
    category: inferred.category,
    sectorGroup: inferred.sectorGroup,
    visaSponsored: inferred.visaSponsored,
    positions: 1,
    compensation: defaultCompByLang[detectedLang] || defaultCompByLang.en,
    deadline: '',
    summary,
    // Keep 100% of the expanded "About the job" description cleanly in ONE unified description!
    body: fullDescription,
    fullDescription,
    missions,
    requirements,
    benefits,
    rawScrapedText: fullDescription.slice(0, 8000),
    signals: [
      'LinkedIn 6-Field Extractor',
      logo ? '1. Logo ✓' : null,
      organization ? '2. Company ✓' : null,
      title ? '3. Title ✓' : null,
      location ? '4. Location ✓' : null,
      isExternalApply ? '5. External Apply ✓' : '5. LinkedIn Apply Link',
      fullDescription ? `6. Full Description (${fullDescription.length} chars) ✓` : null,
    ].filter(Boolean),
  };
}

/**
 * Scrape ANY LinkedIn job offer link directly from the browser (Zero Backend).
 */
export async function scrapeLinkedInJobDirect(rawUrl) {
  const jobId = extractLinkedInJobId(rawUrl);
  if (!jobId) {
    throw new Error(
      'Could not find a LinkedIn Job ID in that link. Paste a LinkedIn job link like https://www.linkedin.com/jobs/view/4498427518/ or a LinkedIn link containing ?currentJobId=...'
    );
  }

  const viewUrl = `https://www.linkedin.com/jobs/view/${jobId}/`;
  const guestUrl = `https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/${jobId}`;

  const [viewText, guestText] = await Promise.all([
    fetchJinaText(viewUrl, 16000),
    fetchJinaText(guestUrl, 16000),
  ]);

  if (!viewText && !guestText) {
    throw new Error(
      'LinkedIn did not respond right now (temporary rate limit). Try again in a few seconds OR use the 1-Click "Send LinkedIn → Visago" Chrome Bookmarklet!'
    );
  }

  return parseLinkedInDualMarkdown(jobId, viewText, guestText);
}

/**
 * Discover all individual LinkedIn job links from a LinkedIn Search URL or Keywords + Location.
 */
export async function searchLinkedInJobsDirect({ searchUrl = '', keywords = '', location = 'Morocco', maxJobs = 20 } = {}) {
  let kw = cleanWs(keywords);
  let loc = cleanWs(location);

  if (searchUrl) {
    try {
      const p = new URL(searchUrl);
      if (!kw) kw = p.searchParams.get('keywords') || '';
      if (!loc || loc === 'Morocco') loc = p.searchParams.get('location') || loc || 'Morocco';
    } catch {}
  }

  const apiUrl = `https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?keywords=${encodeURIComponent(kw)}&location=${encodeURIComponent(loc)}&start=0`;
  const mdText = await fetchJinaText(apiUrl, 16000);
  if (!mdText) {
    throw new Error('Could not load LinkedIn search results right now. Try again in a few seconds.');
  }

  const body = getMarkdownBody(mdText);
  const seen = new Set();
  const jobs = [];
  const re = /\[([^\]]{3,160})\]\((https?:\/\/[a-z.]*linkedin\.com\/jobs\/view\/[^)\s]+)\)/gi;
  let m;
  while ((m = re.exec(body)) && jobs.length < maxJobs) {
    const title = cleanWs(m[1]);
    const url = m[2];
    const id = extractLinkedInJobId(url);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    jobs.push({
      jobId: id,
      url: `https://www.linkedin.com/jobs/view/${id}/`,
      title,
      source: '💼 LinkedIn',
    });
  }
  return jobs;
}

/**
 * Normalize payload received from the 1-Click Chrome Bookmarklet (which runs directly inside the user's logged-in LinkedIn tab!).
 */
export function buildLinkedInExtractedFromBookmarklet(data) {
  const title = cleanWs(data.title || 'LinkedIn Job Offer');
  const organization = cleanWs(data.company || 'Company on LinkedIn');
  const location = cleanWs(data.location || 'Morocco');
  const logo = String(data.logo || '').trim();
  const applyUrl = String(data.applyUrl || data.linkedInUrl || '').trim();
  const linkedInUrl = String(data.linkedInUrl || applyUrl || '').trim();
  const isExternalApply = Boolean(applyUrl && !/linkedin\.com\//i.test(applyUrl));
  const fullDescription = String(data.description || '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
  const contractHint = cleanWs(data.workType || '');

  const combined = `${title}\n${organization}\n${location}\n${contractHint}\n${fullDescription}`;
  const detectedLang = detectLangSimple(combined);
  const inferred = inferLinkedInMetadata(combined, contractHint);
  const { introParas, missions, requirements, benefits } = extractSectionsFromLinkedInDesc(fullDescription);

  let summary = introParas[0] || '';
  if (!summary) {
    const templates = {
      ar: `تعلن ${organization} عن توظيف ${title} في ${location}. اكتشف التفاصيل الكاملة ورابط التقديم المباشر.`,
      fr: `${organization} recrute : ${title} à ${location}. Consultez la description complète et postulez directement.`,
      es: `${organization} busca: ${title} en ${location}. Consulta la descripción completa y postula directamente.`,
      en: `${organization} is hiring: ${title} in ${location}. View the complete role description and apply directly.`,
    };
    summary = templates[detectedLang] || templates.en;
  }
  if (summary.length > 240) summary = summary.slice(0, 236).trim() + '…';

  const orgShort =
    organization
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0])
      .join('')
      .toUpperCase() || 'LI';

  return {
    jobId: extractLinkedInJobId(linkedInUrl),
    sourceUrl: applyUrl,
    linkedInUrl,
    isExternalApply,
    host: isExternalApply ? (() => { try { return new URL(applyUrl).hostname.replace(/^www\./, ''); } catch { return 'linkedin.com'; } })() : 'linkedin.com',
    sourceTag: 'Visago · LinkedIn',
    detectedLang,
    logo,
    selectedLogo: logo,
    selectedCover: '',
    images: logo ? [{ url: logo, alt: `${organization} Logo`, role: 'logo', priority: 10 }] : [],
    organization,
    organizationShort: orgShort.slice(0, 4),
    title,
    location,
    locationKey: inferred.locationKey,
    contractKey: inferred.contractKey,
    contract: contractHint || inferred.contractLabel,
    diplomaKey: inferred.diplomaKey,
    diploma: inferred.diplomaLabel,
    category: inferred.category,
    sectorGroup: inferred.sectorGroup,
    visaSponsored: inferred.visaSponsored,
    positions: 1,
    compensation: detectedLang === 'fr' ? 'Salaire compétitif selon profil' : detectedLang === 'ar' ? 'راتب تنافسي حسب الخبرة' : 'Competitive (According to profile)',
    deadline: '',
    summary,
    body: fullDescription,
    fullDescription,
    missions,
    requirements,
    benefits,
    rawScrapedText: fullDescription.slice(0, 8000),
    signals: [
      'LinkedIn Chrome Capture',
      logo ? '1. Logo ✓' : null,
      organization ? '2. Company ✓' : null,
      title ? '3. Title ✓' : null,
      location ? '4. Location ✓' : null,
      isExternalApply ? '5. External Apply ✓' : '5. LinkedIn Apply Link',
      fullDescription ? `6. Full Description (${fullDescription.length} chars) ✓` : null,
    ].filter(Boolean),
  };
}

/**
 * Generates the 1-Click Chrome Bookmarklet that runs right inside the user's open LinkedIn tab:
 *   - Automatically clicks "...more" / "See more" if collapsed
 *   - Captures all 6 exact fields (Logo, Company, Title, Location, External Apply URL, Full Description)
 *   - Sends them straight to Visago Admin!
 */
export function buildLinkedInBookmarkletHref(adminUrl) {
  const cleanAdmin = String(adminUrl || 'https://dimaannonce10-alt.github.io/visago/admin/').split('#')[0].split('?')[0];
  const fn = `
(async function(){
  if(!/linkedin\\.com/i.test(location.hostname)){alert('Open a LinkedIn job offer first, then click this bookmark!');return;}
  const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
  const moreBtn=document.querySelector('button.jobs-description__footer-button,button[aria-label*="more" i][class*="show-more"],button.show-more-less-html__button--more,.jobs-description button[aria-expanded="false"]');
  if(moreBtn){try{moreBtn.click();await wait(350);}catch(e){}}
  const txt=(sels)=>{for(const s of sels){const el=document.querySelector(s);if(el&&el.textContent.trim())return el.textContent.trim().replace(/\\s+/g,' ');}return '';};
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
  if(!applyUrl){
    const aBtn=document.querySelector('a.jobs-apply-button,a[data-tracking-control-name*="apply-link-offsite"],.jobs-s-apply a[href^="http"]');
    if(aBtn&&aBtn.href&&!/linkedin\\.com\\/jobs/i.test(aBtn.href))applyUrl=aBtn.href;
  }
  const descEl=document.querySelector('#job-details,.jobs-description-content__text,.jobs-box__html-content,.show-more-less-html__markup');
  let description='';
  if(descEl){
    const clone=descEl.cloneNode(true);
    clone.querySelectorAll('button,script,style').forEach(e=>e.remove());
    clone.querySelectorAll('li').forEach(li=>{li.textContent='\\n- '+li.textContent.trim();});
    clone.querySelectorAll('p,br,h2,h3,h4,div').forEach(el=>{el.insertAdjacentText('beforebegin','\\n');});
    description=(clone.textContent||'').replace(/[ \\t]+/g,' ').replace(/\\n{3,}/g,'\\n\\n').trim().slice(0,6500);
  }
  const jid=(location.href.match(/currentJobId=(\\d+)/i)||location.href.match(/\\/jobs\\/view\\/(?:[^/?#]*-)?(\\d+)/i)||[])[1]||'';
  const linkedInUrl=jid?('https://www.linkedin.com/jobs/view/'+jid+'/'):location.href;
  const payload={logo,company,title,location:loc,workType,applyUrl:applyUrl||linkedInUrl,linkedInUrl,description};
  const b64=btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
  window.open(${JSON.stringify(cleanAdmin)}+'#li-import='+encodeURIComponent(b64),'_blank');
})();`.replace(/\s*\n\s*/g, '');
  return `javascript:${fn}`;
}
