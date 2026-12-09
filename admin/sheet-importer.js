/**
 * Visago Google Sheets, Excel (.xlsx/.xls) & CSV Smart Importer
 * Extracts job offers from ANY spreadsheet — whether rows contain:
 *   - Job URLs (automatically detected & scraped cleanly)
 *   - Structured columns (Title, Company, Location, Salary, Description, Link...)
 *   - Raw unstructured text or mixed links + text!
 */

const SHEETJS_CDN = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';

let sheetJsPromise = null;

function loadSheetJS() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  if (sheetJsPromise) return sheetJsPromise;
  sheetJsPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SHEETJS_CDN;
    script.async = true;
    script.onload = () => (window.XLSX ? resolve(window.XLSX) : reject(new Error('Excel library failed to initialize.')));
    script.onerror = () => reject(new Error('Could not load Excel parser (check internet connection or export as CSV).'));
    document.head.appendChild(script);
  });
  return sheetJsPromise;
}

// ============================================================================
// RFC-4180 CSV / TSV / Semicolon Parser (UTF-8 + Multiline Quoted Fields)
// ============================================================================

export function parseCsvText(rawText) {
  const text = String(rawText || '').replace(/^\uFEFF/, '');
  if (!text.trim()) return [];

  // Detect delimiter from first non-empty line outside quotes
  const firstLine = text.split(/\r?\n/).find((l) => l.trim()) || '';
  const countOutside = (ch) => {
    let n = 0;
    let inQ = false;
    for (let i = 0; i < firstLine.length; i++) {
      if (firstLine[i] === '"') inQ = !inQ;
      else if (!inQ && firstLine[i] === ch) n++;
    }
    return n;
  };
  const tabs = countOutside('\t');
  const semis = countOutside(';');
  const commas = countOutside(',');
  const delim = tabs > commas && tabs >= semis ? '\t' : semis > commas ? ';' : ',';

  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

// ============================================================================
// Google Sheets Fetcher (Supports any public / "Anyone with link" Sheet URL)
// ============================================================================

export async function fetchGoogleSheetRows(rawUrl) {
  const url = String(rawUrl || '').trim();
  if (!url) throw new Error('Please paste a Google Sheets link.');

  const idMatch = url.match(/spreadsheets\/d\/([a-zA-Z0-9-_]+)/i);
  const pubMatch = url.match(/spreadsheets\/d\/e\/([a-zA-Z0-9-_]+)/i);
  const gidMatch = url.match(/[?&#]gid=(\d+)/i);
  const gid = gidMatch ? gidMatch[1] : '0';

  const candidates = [];
  if (pubMatch) {
    const pubCsv = `https://docs.google.com/spreadsheets/d/e/${pubMatch[1]}/pub?gid=${gid}&single=true&output=csv`;
    candidates.push(pubCsv, `https://api.allorigins.win/raw?url=${encodeURIComponent(pubCsv)}`);
  } else if (idMatch) {
    const sid = idMatch[1];
    const gviz = `https://docs.google.com/spreadsheets/d/${sid}/gviz/tq?tqx=out:csv&gid=${gid}`;
    const exp = `https://docs.google.com/spreadsheets/d/${sid}/export?format=csv&gid=${gid}`;
    candidates.push(
      gviz,
      `https://api.allorigins.win/raw?url=${encodeURIComponent(exp)}`,
      `https://corsproxy.io/?url=${encodeURIComponent(exp)}`,
      `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(exp)}`
    );
  } else if (/\.csv(\?|$)/i.test(url) || /output=csv|format=csv/i.test(url)) {
    candidates.push(url, `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`);
  } else {
    throw new Error('Could not recognize this Google Sheet URL. Copy the link from your browser address bar (docs.google.com/spreadsheets/d/...).');
  }

  for (const endpoint of candidates) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 13000);
      const res = await fetch(endpoint, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) continue;
      const txt = await res.text();
      if (!txt || /<!doctype html|<html/i.test(txt.slice(0, 300))) continue;
      const rows = parseCsvText(txt);
      if (rows.length) {
        return {
          sourceLabel: idMatch ? `Google Sheet (${idMatch[1].slice(0, 8)}...)` : 'Google Sheet',
          rows,
        };
      }
    } catch {
      // try next endpoint
    }
  }

  throw new Error(
    'Could not read this Google Sheet. Make sure sharing is set to "Anyone with the link → Viewer" (Share button in Google Sheets) or download it as .xlsx / .csv and upload it here.'
  );
}

// ============================================================================
// Excel (.xlsx / .xls / .ods) & CSV File Reader (Preserves Hyperlinks!)
// ============================================================================

export async function parseExcelOrCsvFile(file) {
  if (!file) throw new Error('No file selected.');
  const name = file.name || 'spreadsheet';
  const ext = name.toLowerCase().split('.').pop();

  if (ext === 'csv' || ext === 'tsv' || ext === 'txt') {
    const text = await file.text();
    return { sourceLabel: name, rows: parseCsvText(text) };
  }

  const XLSX = await loadSheetJS();
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: true });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) throw new Error('This Excel workbook has no sheets.');
  const sheet = wb.Sheets[sheetName];
  const ref = sheet['!ref'];
  if (!ref) return { sourceLabel: name, rows: [] };

  const range = XLSX.utils.decode_range(ref);
  const rows = [];
  for (let r = range.s.r; r <= range.e.r; r++) {
    const row = [];
    for (let c = range.s.c; c <= range.e.c; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = sheet[addr];
      if (!cell) {
        row.push('');
        continue;
      }
      let val = '';
      if (cell.t === 'd' && cell.v instanceof Date) {
        val = cell.v.toISOString().slice(0, 10);
      } else {
        val = String(cell.w ?? cell.v ?? '').trim();
      }
      // Preserve hidden Excel hyperlink URL if cell display text doesn't already contain it!
      const linkTarget = cell.l?.Target || '';
      if (linkTarget && /^https?:\/\//i.test(linkTarget) && !val.includes(linkTarget)) {
        val = val && !/^https?:\/\//i.test(val) ? `${val} (${linkTarget})` : linkTarget;
      }
      row.push(val);
    }
    if (row.some(Boolean)) rows.push(row);
  }
  return { sourceLabel: `${name} (${sheetName})`, rows };
}

// ============================================================================
// Intelligent Row Analyzer (Auto-maps Headers, Detects Links vs Text!)
// ============================================================================

const HEADER_RULES = [
  ['title', /^(title|job\s*title|poste|intitul[eé]|titre|position|role|offer|offre|وظيفة|العنوان|المنصب|puesto|t[ií]tulo)$/i],
  ['organization', /^(company|org|organization|employer|entreprise|soci[eé]t[eé]|recruiter|recruteur|minist[eè]re|institution|شركة|المؤسسة|empresa)$/i],
  ['location', /^(location|city|ville|lieu|pays|country|place|region|المكان|المدينة|ubicaci[oó]n|ciudad)$/i],
  ['compensation', /^(salary|compensation|pay|salaire|r[eé]mun[eé]ration|package|funding|الراتب|الأجر|salario)$/i],
  ['deadline', /^(deadline|date\s*limite|cl[oô]ture|expires?|expiration|closing|آخر\s*أجل|fecha\s*l[ií]mite)$/i],
  ['sourceUrl', /^(url|link|apply|apply\s*link|job\s*link|source|website|lien|site|رابط|الرابط|enlace)$/i],
  ['summary', /^(summary|short\s*description|r[eé]sum[eé]|overview|intro|ملخص|نبذة|resumen)$/i],
  ['body', /^(description|details|content|body|text|job\s*description|d[eé]tails|texte|التفاصيل|الوصف|descripci[oó]n)$/i],
  ['missions', /^(missions?|responsibilities|duties|tasks|t[aâ]ches|المهام|responsabilidades)$/i],
  ['requirements', /^(requirements?|qualifications?|profile|profil|skills|comp[eé]tences|الشروط|المتطلبات|requisitos)$/i],
  ['benefits', /^(benefits?|perks?|avantages|المزايا|beneficios)$/i],
  ['category', /^(category|sector|secteur|cat[eé]gorie|domain|domaine|القطاع|categor[ií]a)$/i],
  ['contract', /^(contract|type|contrat|employment\s*type|العقد|contrato)$/i],
  ['diploma', /^(diploma|degree|education|dipl[oô]me|niveau|level|الدبلوم|المستوى|t[ií]tulo\s*acad[eé]mico)$/i],
  ['image', /^(image|cover|photo|banner|picture|thumbnail|img|صورة|imagen)$/i],
  ['visa', /^(visa|visa\s*sponsored|relocation|فيزا|visado)$/i],
  ['positions', /^(positions?|seats?|openings?|postes?|places?|المناصب|vacantes?)$/i],
];

function mapHeaderName(cell) {
  const clean = String(cell || '').trim().replace(/[*_:#]/g, '').trim();
  for (const [field, re] of HEADER_RULES) {
    if (re.test(clean)) return field;
  }
  return null;
}

function extractFirstUrl(str) {
  const m = String(str || '').match(/https?:\/\/[^\s)>"',]+/i);
  return m ? m[0].replace(/[.,;]+$/, '') : '';
}

function isImageUrl(u) {
  return /\.(jpg|jpeg|png|webp|gif|avif|svg)(\?|$)/i.test(String(u || ''));
}

export function analyzeSpreadsheetRows(rows) {
  if (!Array.isArray(rows) || !rows.length) return [];

  // Detect whether row 0 is a header row
  const firstRow = rows[0] || [];
  const headerMap = firstRow.map(mapHeaderName);
  const headerHits = headerMap.filter(Boolean).length;
  const hasHeader = headerHits >= 1 && !firstRow.some((c) => /^https?:\/\//i.test(String(c || '').trim()));
  const dataRows = hasHeader ? rows.slice(1) : rows;

  const items = [];
  for (let i = 0; i < dataRows.length; i++) {
    const r = dataRows[i];
    if (!r || !r.some((c) => String(c || '').trim())) continue;

    const fields = {};
    const extraTexts = [];
    const foundUrls = [];

    r.forEach((rawCell, colIdx) => {
      const val = String(rawCell || '').trim();
      if (!val) return;

      const mapped = hasHeader ? headerMap[colIdx] : null;
      const cellUrl = extractFirstUrl(val);
      if (cellUrl) foundUrls.push({ url: cellUrl, mapped });

      if (mapped) {
        if (mapped === 'sourceUrl') {
          fields.sourceUrl = cellUrl || val;
        } else if (mapped === 'image') {
          fields.image = cellUrl || val;
        } else if (fields[mapped]) {
          fields[mapped] = `${fields[mapped]}\n${val}`;
        } else {
          fields[mapped] = val;
        }
      } else {
        // Unmapped column: if it's purely a URL, record as link/image; otherwise keep as text
        if (cellUrl && val === cellUrl) {
          if (isImageUrl(cellUrl) && !fields.image) fields.image = cellUrl;
          else if (!fields.sourceUrl) fields.sourceUrl = cellUrl;
        } else {
          extraTexts.push(val);
        }
      }
    });

    // If no mapped sourceUrl yet, grab first non-image URL found anywhere in row
    if (!fields.sourceUrl) {
      const nonImg = foundUrls.find((u) => !isImageUrl(u.url) && u.mapped !== 'image');
      if (nonImg) fields.sourceUrl = nonImg.url;
    }

    // Remove raw URL tokens from extraTexts to judge how much descriptive text the row actually contains
    const textContentParts = [
      fields.title,
      fields.organization,
      fields.summary,
      fields.body,
      fields.missions,
      fields.requirements,
      ...extraTexts,
    ]
      .filter(Boolean)
      .map((s) => String(s).replace(/https?:\/\/[^\s)]+/gi, '').trim())
      .filter(Boolean);

    const combinedText = textContentParts.join('\n');
    const hasRichText = combinedText.length >= 40 || (Boolean(fields.title) && Boolean(fields.organization || fields.summary || fields.body));
    const hasLink = Boolean(fields.sourceUrl && /^https?:\/\//i.test(fields.sourceUrl));

    // Decide extraction strategy:
    // - Has URL + little/no text => scrape_link (fetches the webpage & extracts everything)
    // - Has rich text (with or without URL) => text_post (structures directly from spreadsheet!)
    const mode = hasLink && !hasRichText ? 'scrape_link' : hasRichText ? 'text_post' : hasLink ? 'scrape_link' : null;
    if (!mode) continue;

    const previewTitle =
      fields.title ||
      (combinedText ? combinedText.split('\n')[0].slice(0, 100) : '') ||
      (fields.sourceUrl ? fields.sourceUrl.replace(/^https?:\/\/(www\.)?/, '').slice(0, 90) : `Row #${i + 1}`);

    items.push({
      rowNumber: hasHeader ? i + 2 : i + 1,
      mode, // 'scrape_link' | 'text_post'
      title: previewTitle,
      organization: fields.organization || '',
      sourceUrl: fields.sourceUrl || '',
      fields,
      rawText: [
        fields.title ? `Title: ${fields.title}` : '',
        fields.organization ? `Organization: ${fields.organization}` : '',
        fields.location ? `Location: ${fields.location}` : '',
        fields.compensation ? `Salary: ${fields.compensation}` : '',
        fields.deadline ? `Deadline: ${fields.deadline}` : '',
        fields.summary || '',
        fields.body || '',
        fields.missions ? `Responsibilities:\n${fields.missions}` : '',
        fields.requirements ? `Requirements:\n${fields.requirements}` : '',
        fields.benefits ? `Benefits:\n${fields.benefits}` : '',
        ...extraTexts,
      ]
        .filter(Boolean)
        .join('\n'),
    });
  }

  return items;
}

export function downloadSampleCsvTemplate() {
  const sample = [
    ['Title', 'Company', 'Location', 'Salary', 'Deadline', 'Category', 'Contract', 'Link', 'Summary', 'Missions', 'Requirements', 'Benefits', 'Image'],
    [
      'Senior Full-Stack Engineer',
      'Atlas Tech Morocco',
      'Casablanca, Morocco',
      '18,000 - 24,000 MAD/mo',
      '2026-12-30',
      'tech',
      'CDI',
      'https://example.com/jobs/fullstack',
      'Join our Casablanca engineering team to build scalable cloud web applications.',
      'Build modern React and Node.js applications; Lead code reviews and architecture; Collaborate with product designers',
      'Bac+5 in Computer Science; 3+ years full-stack experience; Fluent in French and English',
      'Hybrid remote work; Private health insurance; Annual bonus',
      '',
    ],
    [
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      'https://jobs.lear.com/job/Tangier-Tooling-Specialist-90000/1464167933/',
      '',
      '',
      '',
      '',
      '',
    ],
  ];
  const csv = sample
    .map((r) => r.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(','))
    .join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'visago-import-template.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
