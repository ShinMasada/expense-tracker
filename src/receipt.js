const totalLabels = [
  {
    priority: 5,
    pattern: /\b(?:(?:total|amount)\s+(?:paid|charged)|paid\s+amount)\b|領\s*収\s*金\s*額|お?\s*支\s*払(?:い)?\s*(?:金\s*額|額)/i,
  },
  {
    priority: 4,
    pattern: /\b(?:grand\s+total|final\s+total|total\s+sale)\b|(?:税込|お買上(?:げ)?|お会計)\s*合\s*計|総\s*合\s*計/i,
  },
  {
    priority: 2,
    pattern: /\b(?:total\s+due|amount\s+due)\b|請\s*求\s*金\s*額/i,
  },
  {
    priority: 3,
    pattern: /\b(?:t\s*o\s*t\s*a\s*l(?:\s+amount)?|purchase\s+total)\b|合\s*計|総\s*額|お\s*会\s*計/i,
  },
];

const excludedTotal = /\b(?:sub[\s-]*total|(?:tax(?:es)?|tips?|savings?|discounts?|refunds?|cash|change|tender(?:ed)?)\s+total|total\s+(?:tax(?:es)?|tips?|savings?|discounts?|refunds?|cash|change|tender(?:ed)?|items?|qty|quantity|units?|before\s+tax|excl\.?\s+(?:tax|vat)))\b|小\s*計|(?:消費税|外税|内税|税額)\s*(?:の)?\s*合\s*計|合\s*計\s*(?:点数|個数|税額)|^\s*(?:お?預(?:り|かり)|お?釣[り銭]|税\s*額|返\s*金)/i;

const moneyPattern = /^(?:(US\s*\$|USD(?:\s*\$)?|JPY(?:\s*¥)?|JP\s*¥|\$|¥|金)\s*)?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)(?:\s*(USD|JPY|円(?:也)?|\$|¥))?$/i;
const japaneseCurrency = /¥|\bJPY\b|\d\s*円/i;
const usCurrency = /\bUSD\b|\bUS\s*\$|(?:^|[^\p{L}])\$\s*\d|\d\s*\$/iu;
const foreignCurrency = /\b(?:AUD|CAD|EUR|GBP|HKD|KRW|SGD|TWD|CNY)\b|[€£₩]|(?<!\p{L})(?:(?:CA|AU|HK|NT|NZ)\s*|[ACS])\$/iu;
const japaneseWriting = /[ぁ-ゖァ-ヺ]|合\s*計|領\s*収|消\s*費\s*税|円/;
const monthNames = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const monthName = '(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
const monthFirstDate = new RegExp('\\b' + monthName + '\\s+(\\d{1,2})(?:st|nd|rd|th)?[,]?\\s+(\\d{4}|\\d{2})\\b', 'i');
const dayFirstDate = new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+' + monthName + '[,]?\\s+(\\d{4}|\\d{2})\\b', 'i');

function normalizeLine(line) {
  return line.normalize('NFKC').replace(/[\u200b-\u200f\u2060\ufeff]/g, '').replace(/[ \t]+/g, ' ').trim();
}

function detectCurrency(text) {
  const yen = japaneseCurrency.test(text);
  const dollar = usCurrency.test(text);
  if (yen === dollar || foreignCurrency.test(text)) return null;
  return yen ? 'JPY' : 'USD';
}

function stripDecoration(segment) {
  return segment
    .replace(/^\s*(?:\((?:税込|incl\.?\s+(?:tax|vat))\)\s*)/i, '')
    .replace(/\s*(?:\((?:税込|incl\.?\s+(?:tax|vat))\)|incl\.?\s+(?:tax|vat))\s*$/i, '')
    .replace(/^(?:[\s:=*#·•…※]+|\.{2,}\s*)+|[\s:=*#·•…※]+$/g, '');
}

function parseMoney(segment) {
  const cleaned = stripDecoration(segment);
  const price = japaneseCurrency.test(cleaned) ? cleaned.replace(/[-‐‑–]$/, '').trimEnd() : cleaned;
  const parts = price.match(moneyPattern);
  if (!parts) return null;

  const [, prefix = '', digits, suffix = ''] = parts;
  const amount = Number(digits.replace(/,/g, ''));
  if (!Number.isFinite(amount) || amount <= 0 || !Number.isSafeInteger(Math.round(amount * 100))) return null;

  const currency = detectCurrency([prefix, digits, suffix].join(' '));
  if (currency === 'JPY' && !Number.isInteger(amount)) return null;
  return { amount, currency };
}

function findTotal(lines) {
  const candidates = [];
  for (const [index, line] of lines.entries()) {
    if (excludedTotal.test(line) || /^\s*cash\s+(?:(?:total|amount)\s+)?(?:paid|charged|tendered)\b/i.test(line)) continue;
    const label = totalLabels.find(({ pattern }) => pattern.test(line));
    if (!label) continue;

    const match = line.match(label.pattern);
    const before = line.slice(0, match.index);
    const after = line.slice(match.index + match[0].length);
    let value = parseMoney(after);

    if (!value && !stripDecoration(after)) {
      value = parseMoney(before);
      if (!value && !stripDecoration(before)) value = parseMoney(lines[index + 1] ?? '');
    }

    if (value) candidates.push({ ...value, priority: label.priority });
  }

  if (!candidates.length) return { amount: null, currency: null };

  const priority = Math.max(...candidates.map((candidate) => candidate.priority));
  const finalists = candidates.filter((candidate) => candidate.priority === priority);
  const amounts = new Set(finalists.map((candidate) => candidate.amount));
  const currencies = new Set(finalists.map((candidate) => candidate.currency).filter(Boolean));
  if (amounts.size > 1 || currencies.size > 1) return { amount: null, currency: null, ambiguous: true };

  return { amount: finalists[0].amount, currency: [...currencies][0] ?? null };
}

function formatDate(year, month, day) {
  const fullYear = Number(year) + (year.length === 2 ? 2000 : 0);
  const monthNumber = Number(month);
  const dayNumber = Number(day);
  if (fullYear < 1900 || monthNumber < 1 || monthNumber > 12 || dayNumber < 1 || dayNumber > 31) return null;

  const date = new Date(Date.UTC(fullYear, monthNumber - 1, dayNumber));
  if (date.getUTCMonth() !== monthNumber - 1) return null;
  return date.toISOString().slice(0, 10);
}

function dateFromLine(line, currency) {
  const international = line.match(/(?<!\d)(\d{4})\s*(?:[-/.]|年)\s*(\d{1,2})\s*(?:[-/.]|月)\s*(\d{1,2})(?!\d)/);
  if (international) return formatDate(...international.slice(1));

  const japanese = line.match(/(?<!\d)(\d{2})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
  if (japanese) return formatDate(...japanese.slice(1));

  const era = line.match(/(令和|平成)\s*(元|\d{1,2})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
  if (era) {
    const eraYear = era[2] === '元' ? 1 : Number(era[2]);
    if (!eraYear || (era[1] === '平成' && eraYear > 31)) return null;
    const year = (era[1] === '令和' ? 2018 : 1988) + eraYear;
    return formatDate(String(year), era[3], era[4]);
  }

  const numeric = line.match(/(?<![\d/])(\d{1,2})([-/])(\d{1,2})\2(\d{4}|\d{2})(?![\d/])/);
  if (numeric) {
    const [, first, , middle, last] = numeric;
    if (currency === 'JPY' && Number(first) >= 20 && last.length === 2) {
      return formatDate(first, middle, last);
    }
    const [month, day] = Number(first) > 12 ? [middle, first] : [first, middle];
    return formatDate(last, month, day);
  }

  const monthFirst = line.match(monthFirstDate);
  if (monthFirst) {
    const [, month, day, year] = monthFirst;
    return formatDate(year, monthNames.indexOf(month.slice(0, 3).toLowerCase()) + 1, day);
  }

  const dayFirst = line.match(dayFirstDate);
  if (dayFirst) {
    const [, day, month, year] = dayFirst;
    return formatDate(year, monthNames.indexOf(month.slice(0, 3).toLowerCase()) + 1, day);
  }

  return null;
}

function findDate(lines, currency) {
  const eligibleLines = lines.filter((line) => !/\b(?:expir\w*|exp\.?|valid\s+thru|valid\s+until|due\s+date|return\s+by)\b|有効期限|利用期限|支払期限/i.test(line));
  const labeledDates = eligibleLines.filter((line) => /\bdate\b|日\s*付|日\s*時/i.test(line));
  for (const line of [...labeledDates, ...eligibleLines]) {
    const date = dateFromLine(line, currency);
    if (date) return date;
  }
  return null;
}

export function parseReceipt(text) {
  const lines = text.split(/\r?\n/).map(normalizeLine).filter(Boolean);
  const normalized = lines.join('\n');
  const total = findTotal(lines);
  const explicitCurrency = detectCurrency(normalized);
  const hasCurrencyMarker = japaneseCurrency.test(normalized) || usCurrency.test(normalized) || foreignCurrency.test(normalized);
  const inferredCurrency = !hasCurrencyMarker && japaneseWriting.test(normalized) ? 'JPY' : null;
  const foreignTotal = foreignCurrency.test(normalized) && !/\b(?:USD|JPY)\b|\bUS\s*\$|\bJP\s*¥/i.test(normalized);
  const currency = foreignTotal ? null : total.currency ?? explicitCurrency ?? inferredCurrency;
  const amount = currency === 'JPY' && !Number.isInteger(total.amount) ? null : total.amount;

  return { amount, currency, date: findDate(lines, currency), text, ambiguous: total.ambiguous ?? false };
}

function openWorker(createWorker, oem, logger) {
  let timeout;
  let expired = false;
  return new Promise((resolve, reject) => {
    timeout = setTimeout(() => {
      expired = true;
      reject(new Error('The receipt scanner took too long to start.'));
    }, 60_000);

    createWorker(['eng', 'jpn'], oem, {
      logger,
      errorHandler: (error) => reject(new Error(String(error))),
    }).then((worker) => {
      if (expired) {
        void worker.terminate().catch(() => {});
      } else {
        resolve(worker);
      }
    }, reject);
  }).finally(() => clearTimeout(timeout));
}

async function recognizeReceipt(image, onProgress) {
  const { createWorker, OEM, PSM } = await import('tesseract.js');
  const worker = await openWorker(createWorker, OEM.LSTM_ONLY, onProgress);
  try {
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
      preserve_interword_spaces: '1',
    });
    const { data: initial } = await worker.recognize(image);
    const parsed = parseReceipt(initial.text);
    if (parsed.amount !== null || parsed.ambiguous) return { ...parsed, confidence: initial.confidence };

    await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
    const { data: alternative } = await worker.recognize(image);
    const fallback = parseReceipt(alternative.text);
    if (fallback.amount !== null || alternative.confidence > initial.confidence) {
      return { ...fallback, date: fallback.date ?? parsed.date, confidence: alternative.confidence };
    }
    return { ...parsed, date: parsed.date ?? fallback.date, confidence: initial.confidence };
  } finally {
    await worker.terminate();
  }
}

let scanQueue = Promise.resolve();

export function scanReceipt(image, { onProgress = () => {} } = {}) {
  const scan = scanQueue.then(() => recognizeReceipt(image, onProgress));
  scanQueue = scan.catch(() => {});
  return scan;
}
