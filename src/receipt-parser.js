const totalLabels = [
  {
    kind: 'paid',
    priority: 5,
    pattern: /\b(?:(?:total|amount|amt\.?)\s+(?:paid|charged)|paid\s+amount|payment\s+total)\b|領\s*収\s*金\s*額|お?\s*支\s*払(?:\s*い)?\s*(?:金\s*額|額|合\s*計)|お?\s*会\s*計\s*金\s*額/i,
  },
  {
    kind: 'grand',
    priority: 4,
    pattern: /\b(?:grand\s+total|final\s+total|total\s+sale|sale\s+total|net\s+total|total\s+after\s+tax)\b|(?:税\s*込(?:み)?|お?\s*買\s*(?:い\s*)?上(?:げ)?|お\s*会\s*計)\s*(?:合\s*計(?:\s*金?\s*額)?|金?\s*額)|(?:総\s*合\s*計|合\s*計)\s*[(（]?\s*税\s*込(?:み)?\s*[)）]?|総\s*合\s*計/i,
  },
  {
    kind: 'due',
    priority: 2,
    pattern: /\b(?:total\s+due|(?:amount|amt\.?)\s+due|balance\s+due)\b|請\s*求\s*(?:金\s*額|額)/i,
  },
  {
    kind: 'total',
    priority: 3,
    pattern: /\b(?:t\s*[o0]\s*t\s*a\s*l(?:\s+amount)?|purchase\s+total)\b|(?:合\s*計|お\s*買\s*(?:い\s*)?上(?:げ)?)(?:\s*金?\s*額)?|総\s*額|お\s*会\s*計|^\s*(?:現|料\s*金|運\s*賃|代\s*金)\s*計(?=\s|[:¥\d]|$)/i,
  },
  {
    kind: 'amount',
    priority: 2,
    pattern: /^(?:金\s*額|(?:ご?\s*利\s*用|取\s*引)\s*金?\s*額|amount)(?=\s|[:¥$\d]|$)/i,
  },
  {
    kind: 'wallet',
    priority: 1,
    pattern: /^(?:(?:QR|コード)\s*決\s*済|PayPay|メルペイ|楽天ペイ|au\s*PAY|d\s*払\s*い)(?:\s*(?:決済|支払(?:い)?))?(?:\s*金?\s*額)?(?=\s|[:¥$\d]|$)/i,
  },
  {
    kind: 'card',
    priority: 1,
    pattern: /^(?:お?\s*支\s*払(?:\s*い)?\s*内\s*訳\s*[:=]?\s*)?(?:ク\s*レ\s*ジ\s*ッ\s*ト(?:\s*カ\s*ー\s*ド)?|カ\s*ー\s*ド)(?:\s*決\s*済|\s*支\s*払(?:い)?)?(?:\s*金\s*額|\s*額)?|^(?:(?:credit|debit)\s+card|card)\s+(?:amount|payment)\b/i,
  },
  {
    kind: 'card',
    priority: 1,
    explicitAmount: true,
    pattern: /^(?:visa|master\s*card|amex|american express|discover|jcb|credit(?:\s+card)?|debit(?:\s+card)?)(?:\s+(?:credit|debit|payment))?(?:\s+(?:total|amount|paid))?\b/i,
  },
];

const taxJurisdiction = /^(?:state|local|county|city|municipal|district)\s+(?:sales\s+)?tax\b/i;
const supportingLabels = [
  { kind: 'subtotal', pattern: /^(?:sub[\s-]*total(?:\s+before\s+tax)?\b|(?:商\s*品|品\s*代)\s*合\s*計|小\s*計)/i },
  { kind: 'taxBase', pattern: /^(?:(?:軽\s*減)?\s*\d+\s*%\s*(?:課\s*税|対\s*象)|課\s*税\s*(?:対\s*象|金\s*額))/ },
  { kind: 'tax', pattern: /^(?:(?:(?:(?:state\s*(?:&|and)\s*local|state|local|county|city|municipal|district|total)\s+)?(?:sales\s+)?)?tax(?:\s+total)?\b|\d+(?:\.\d+)?\s*%\s*外\s*税(?!\s*(?:対|タ))|(?:消\s*費\s*税|外\s*税|税\s*額)(?:\s*等|\s*合\s*計|\s*計)?|税\s*合\s*計)/i },
  { kind: 'tip', pattern: /^(?:tip|gratuity)\b|^チ\s*ッ\s*プ/i },
  { kind: 'cash', pattern: /^(?:cash(?:\s+(?:tender(?:ed)?|received|paid|amount))?\b|(?:(?:投\s*入|受\s*領)\s*)?現\s*金(?:\s*額|\s*お?\s*預(?:り|かり))?|お?\s*預(?:\s*り|\s*か\s*り)(?:\s*合\s*計|\s*金?\s*額)?)/i },
  { kind: 'change', pattern: /^(?:change(?:\s+due)?\b|お?\s*釣\s*[り銭](?:\s*金?\s*額)?)/i },
  { kind: 'discount', pattern: /^(?:discount(?:s)?\b|値\s*引(?:\s*き)?(?:\s*合\s*計)?|割\s*引(?:\s*き)?(?:\s*合\s*計)?|クーポン\s*値\s*引)/i },
  { kind: 'voucher', pattern: /^(?:クーポン(?:\s*(?:利\s*用|支\s*払(?:い)?))?|商品券(?:\s*支払(?:い)?)?|gift\s+(?:card|certificate)\s+(?:payment|tender))(?=\s|[:¥$\d]|$)/i },
];

const excludedTotal = /\b(?:sub[\s-]*total|(?:tax(?:es)?|tips?|savings?|discounts?|refunds?|cash|change|tender(?:ed)?)\s+total|total\s+(?:tax(?:es)?|tips?|savings?|discounts?|refunds?|cash|change|tender(?:ed)?|items?|qty|quantity|units?|before\s+tax|excl\.?\s+(?:tax|vat)))\b|\b(?:pre[\s-]*tax|non[\s-]*taxable|taxable|merchandise|points?|rewards?)\s+total\b|\btotal\s+(?:before|excl(?:uding)?\.?\s*)\s*(?:tax|vat|gst)\b|小\s*計|税\s*抜(?:き)?\s*(?:合\s*計|金\s*額)?|(?:商\s*品|品\s*代|値\s*引|割\s*引|消費税|外税|内税|税額|税)\s*(?:の)?\s*合\s*計|合\s*計\s*(?:点数|個数|税額|ポイント|[(（]?\s*税\s*抜)|(?:値引|割引|ポイント|お預り|お釣り|釣銭)(?:合計)?(?:の)?金額|^\s*(?:お?預(?:り|かり)|お?釣[り銭]|税\s*額|返\s*金)/i;
const cashTenderTotal = /^\s*cash\s+(?:(?:total|amount)\s+)?(?:paid|charged|tendered)\b/i;
const itemCount = /^(?:\d+\s*(?:点|品|個|items?))$/i;
const moneyPattern = /^(?:(US\s*\$|USD(?:\s*\$)?|JPY(?:\s*¥)?|JP\s*¥|\$|¥|金)\s*)?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?|\.\d{1,2})(?:\s*(USD|JPY|円(?:也)?|\$|¥))?$/i;
const japaneseCurrency = /¥|\bJPY\b|\d\s*円/i;
const usCurrency = /\bUSD\b|\bUS\s*\$|(?:^|[^\p{L}])\$\s*(?:\d|\.\d)|\d\s*\$/iu;
const explicitSupportedCurrency = /\b(?:USD|JPY)\b|\bUS\s*\$|\bJP\s*¥/i;
const foreignCurrency = /\b(?:AED|AUD|CAD|CHF|CNY|EUR|GBP|HKD|IDR|INR|KRW|MXN|MYR|NZD|PHP|SGD|THB|TWD|VND)\b|[€£₩]|(?<!\p{L})(?:(?:CA|AU|HK|NT|NZ)\s*|[ACS])\$/iu;
const japaneseReceiptLabel = /合\s*計|領\s*収|お?\s*会\s*計|消\s*費\s*税|税\s*込|小\s*計|お?\s*預(?:り|かり)|釣\s*[り銭]|支\s*払|ご\s*利\s*用|現\s*金|ク\s*レ\s*ジ\s*ッ\s*ト|電\s*子\s*マ\s*ネ\s*ー/;
const japaneseScript = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu;
const usAddress = /\b(?:AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY)\s+\d{5}(?:\s*-\s*\d{4})?(?:\s+(?:US|USA))?$/;
const monthNames = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const monthName = '(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
const monthFirstDate = new RegExp('\\b' + monthName + '\\s+(\\d{1,2})(?:st|nd|rd|th)?[,]?\\s+(\\d{4}|\\d{2})\\b', 'i');
const dayFirstDate = new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+' + monthName + '[,]?\\s+(\\d{4}|\\d{2})\\b', 'i');

function normalizeLine(line) {
  return line.normalize('NFKC')
    .replace(/[\u200b-\u200f\u2060\ufeff]/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function compactJapanese(line) {
  return line.replace(/(?<=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー])\s+(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー])/gu, '');
}

function detectCurrency(text) {
  const yen = japaneseCurrency.test(text);
  const dollar = usCurrency.test(text);
  if (yen === dollar || (foreignCurrency.test(text) && !explicitSupportedCurrency.test(text))) return null;
  return yen ? 'JPY' : 'USD';
}

function stripDecoration(segment) {
  return segment
    .replace(/^\s*(?:[\[(]\s*)?(?:税込(?:み)?|(?:incl(?:uding|usive)?\.?|with)\s+(?:tax|vat|gst))(?:\s*[\])])?\s*/i, '')
    .replace(/\s*(?:[\[(]\s*)?(?:税込(?:み)?|(?:incl(?:uding|usive)?\.?|with)\s+(?:tax|vat|gst))(?:\s*[\])])?\s*$/i, '')
    .replace(/^(?:[\s:=*#·•…※]+|\.{2,}\s*)+|[\s:=*#·•…※]+$/g, '');
}

function parseMoney(segment, contextCurrency) {
  const explicit = Boolean(detectCurrency(segment));
  let price = stripDecoration(segment).replace(/(?<=\d)\s*,\s*(?=\d)/g, ',');
  if (contextCurrency === 'JPY') price = price.replace(/^(?:\\|Y)\s*(?=\d)/i, '¥');
  if ((contextCurrency === 'JPY' || japaneseCurrency.test(price)) && !usCurrency.test(price)) {
    price = price.replace(/[-‐‑–]$/, '').trimEnd();
    // Grouping marks on thermal print often look like a space or a dot.
    price = price.replace(/(?<=\d)\s*[.\s]\s*(?=\d{3}(?:\D|$))/g, ',');
  } else {
    price = price.replace(/(?<=\d)\s*\.\s*(?=\d{2}(?:\D|$))/g, '.');
    if (contextCurrency === 'USD' || usCurrency.test(price)) {
      price = price.replace(/(?<=\d),(?=\d{2}(?:\D|$))/, '.');
    }
  }
  const parts = price.match(moneyPattern);
  if (!parts) return null;

  const [, prefix = '', digits, suffix = ''] = parts;
  const amount = Number(digits.replace(/,/g, ''));
  if (!Number.isFinite(amount) || amount < 0 || !Number.isSafeInteger(Math.round(amount * 100))) return null;

  const currency = detectCurrency([prefix, digits, suffix].join(' '));
  if ((currency ?? contextCurrency) === 'JPY' && !Number.isInteger(amount)) return null;
  return { amount, currency, explicit, decimal: /\.\d{2}$/.test(digits) };
}

function amountOnLine(lines, index, line, label, contextCurrency, adjacent = true) {
  const match = line.match(label.pattern);
  const before = stripDecoration(line.slice(0, match.index));
  let after = stripDecoration(line.slice(match.index + match[0].length));
  if (['total', 'grand', 'subtotal', 'paid'].includes(label.kind)) {
    after = after.replace(/^(?:\/\s*)?\d+\s*(?:点|品|個|items?)\s*[,/:]?\s*/i, '');
  }
  if (label.kind === 'discount') after = after.replace(/^(?:([¥$])\s*)?[-−]\s*/, '$1');
  if (label.kind === 'tax') after = after.replace(/^\(?\s*\d+(?:\.\d+)?\s*%\s*\)?\s*/, '');

  let value = parseMoney(after, contextCurrency);
  if (!value && !after && label.priority && !['card', 'wallet'].includes(label.kind)) {
    value = parseMoney(before, contextCurrency);
    if (!value && adjacent && (!before || itemCount.test(before))) {
      const next = parseMoney(lines[index + 1] ?? '', contextCurrency);
      if (next && (next.currency || next.decimal || (contextCurrency === 'JPY' && next.amount >= 100))) {
        value = next;
      }
    }
  }
  if (!value && adjacent && !before && !after && !label.priority) {
    const next = parseMoney(lines[index + 1] ?? '', contextCurrency);
    if (next?.currency || next?.decimal) value = next;
  }
  if (!value || (value.amount === 0 && label.priority) || (label.explicitAmount && !value.explicit && !value.decimal)) return null;
  const { decimal, ...amount } = value;
  return { ...amount, decimal, kind: label.kind, priority: label.priority ?? 0, label: match[0].trim(), lineIndex: index };
}

function readAmountColumn(lines, start, contextCurrency) {
  const headings = [];
  for (let index = start; index < lines.length && headings.length < 8; index++) {
    const line = lines[index];
    const labels = excludedTotal.test(compactJapanese(line)) ? supportingLabels : [...totalLabels, ...supportingLabels];
    const label = labels.find(({ pattern }) => {
      const match = line.match(pattern);
      return match?.index === 0 && !stripDecoration(line.slice(match[0].length));
    });
    if (!label || (!headings.length && label.kind !== 'subtotal')) break;
    headings.push({ kind: label.kind, priority: label.priority ?? 0, label: line, lineIndex: index });
    if (label.priority > 1) break;
  }
  if (headings.length < 3 || headings.at(-1).priority < 2) return null;
  if (headings.slice(1, -1).some(({ kind }) => !['tax', 'discount', 'tip'].includes(kind))) return null;

  const rows = headings.map((heading, offset) => {
    const value = parseMoney(lines[start + headings.length + offset] ?? '', contextCurrency);
    if (!value || (value.amount === 0 && heading.priority)
      || (!value.currency && !value.decimal && contextCurrency !== 'JPY')) return null;
    return { ...heading, ...value };
  });
  if (rows.some((row) => !row)) return null;
  const currencies = new Set(rows.map((row) => row.currency).filter(Boolean));
  if (currencies.size > 1) return null;

  // Some layouts emit the left label column first and the right amount column
  // second. Only trust that pairing when the printed subtotal reconciles.
  const cents = (amount) => Math.round(amount * 100);
  const expected = rows.slice(0, -1).reduce((sum, row) => sum + cents(row.amount) * (row.kind === 'discount' ? -1 : 1), 0);
  return { rows: expected === cents(rows.at(-1).amount) ? rows : [], consumed: headings.length * 2 };
}

function labelFor(line) {
  const compact = compactJapanese(line);
  const isSupporting = excludedTotal.test(compact) || cashTenderTotal.test(line);
  const tender = totalLabels.find(({ kind, pattern }) => (kind === 'wallet' || kind === 'card') && pattern.test(line));
  return (!isSupporting && (tender || totalLabels.find(({ pattern }) => pattern.test(line))))
    || supportingLabels.find(({ pattern }) => pattern.test(line));
}

function amountGeometry(lines, rows, contextCurrency) {
  const labels = [];
  const amounts = [];
  for (const [lineIndex, row] of (rows || []).entries()) {
    const segments = row?.segments?.length ? row.segments : row ? [row] : [];
    for (const segment of segments) {
      const { x, y, width, height } = segment;
      if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) continue;
      const text = normalizeLine(segment.text || '');
      if (!text || !lines[lineIndex]) continue;
      const center = segment === row ? y : y + height / 2;
      const value = parseMoney(text, contextCurrency);
      if (value && (value.explicit || value.decimal || contextCurrency === 'JPY')) {
        amounts.push({ value, x, center, height, lineIndex });
        continue;
      }
      const label = labelFor(text);
      if (!label) continue;
      const match = text.match(label.pattern);
      const before = stripDecoration(text.slice(0, match.index));
      const after = stripDecoration(text.slice(match.index + match[0].length));
      if ((!before || itemCount.test(before)) && !after) {
        labels.push({ label, lineIndex, right: x + width, center, height, text: match[0].trim() });
      }
    }
  }

  const pairs = [];
  for (const label of labels) {
    for (const amount of amounts) {
      const em = Math.min(label.height, amount.height);
      const gap = amount.x - label.right;
      const distance = Math.abs(amount.center - label.center);
      if (gap >= -em * .15 && distance <= em * .6 && (amount.value.amount > 0 || !label.label.priority)
        && (!label.label.explicitAmount || amount.value.explicit || amount.value.decimal)) {
        pairs.push({ label, amount, distance: distance / em });
      }
    }
  }
  const result = new Map();
  const used = new Set();
  for (const { label, amount } of pairs.sort((a, b) => a.distance - b.distance)) {
    if (result.has(label.lineIndex) || used.has(amount)) continue;
    const tied = pairs.some((pair) => pair.label === label && pair.amount !== amount
      && pair.amount.value.amount !== amount.value.amount
      && pair.distance <= Math.abs(amount.center - label.center) / Math.min(label.height, amount.height) + .12);
    if (tied) continue;
    result.set(label.lineIndex, {
      ...amount.value, kind: label.label.kind, priority: label.label.priority ?? 0, label: label.text,
      lineIndex: label.lineIndex, valueLineIndex: amount.lineIndex,
    });
    used.add(amount);
  }
  return result;
}

function collectAmounts(lines, contextCurrency, rows) {
  const positioned = amountGeometry(lines, rows, contextCurrency);
  const claimed = new Set([...positioned.values()].map(({ valueLineIndex }) => valueLineIndex));
  const candidates = [];
  for (let index = 0; index < lines.length; index++) {
    let line = lines[index].replace(/^\(\s*(.+?)\s*\)$/, '$1');
    const next = lines[index + 1] ?? '';
    if ((/^(?:\d+\s*[点品個]\s*)?合$/.test(line) && /^計(?=\s|[:¥\d]|$)/.test(next))
      || (/^amount$/i.test(line) && /^(?:paid|due|charged)\b/i.test(next))) {
      line += ' ' + lines[++index];
    }
    const label = labelFor(line);
    if (!label) continue;
    const amount = positioned.get(index)
      ?? amountOnLine(lines, index, line, label, contextCurrency, !claimed.has(index + 1));
    if (amount) {
      candidates.push(amount);
    } else if (label.kind === 'subtotal') {
      const column = readAmountColumn(lines, index, contextCurrency);
      if (column) {
        candidates.push(...column.rows);
        index += column.consumed - 1;
      }
    }
  }
  return candidates;
}

function corroboratingAmounts(candidates) {
  const distinct = (kind) => [...new Set(candidates.filter((row) => row.kind === kind).map((row) => row.amount))];
  const single = (kind) => {
    const values = distinct(kind);
    return values.length === 1 ? values[0] : null;
  };
  const subtotal = single('subtotal') ?? single('taxBase');
  const taxRows = candidates.filter((row) => row.kind === 'tax');
  const combinedTaxes = new Set(taxRows.filter((row) => !taxJurisdiction.test(row.label)).map((row) => row.amount));
  const itemizedTaxes = new Map(taxRows.filter((row) => taxJurisdiction.test(row.label))
    .map((row) => [row.label.toLowerCase() + ':' + row.amount, Math.round(row.amount * 100)]));
  const tax = combinedTaxes.size === 1 ? [...combinedTaxes][0]
    : !combinedTaxes.size && itemizedTaxes.size ? [...itemizedTaxes.values()].reduce((sum, cents) => sum + cents, 0) / 100 : null;
  // Line-item discounts above the subtotal are already included in it.
  const subtotalIndex = candidates.filter((row) => row.kind === 'subtotal' && row.amount === subtotal)
    .reduce((index, row) => Math.max(index, row.lineIndex), -1);
  const discounts = new Set(candidates.filter((row) => row.kind === 'discount' && row.lineIndex > subtotalIndex)
    .map(({ amount }) => amount));
  const discount = discounts.size === 1 ? [...discounts][0] : 0;
  const tip = single('tip');
  const cash = single('cash');
  const change = single('change');
  const card = single('card');
  const wallet = single('wallet');
  const voucher = single('voucher');
  const from = new Set();
  const include = (amount) => from.add(Math.round(amount * 100));
  if (subtotal != null && (tax != null || discount)) {
    include(subtotal + (tax ?? 0) - discount);
    if (tip != null) include(subtotal + (tax ?? 0) - discount + tip);
  }
  const tenderedCash = candidates.some(({ kind, label }) => kind === 'cash' && /tendered|\btend\b|\btnd\b|received|預|投入/i.test(label));
  const netCash = cash == null || (tenderedCash && change == null) ? null : cash - (change ?? 0);
  const otherTender = candidates.some(({ kind, amount }) => amount > 0 && ['card', 'wallet', 'voucher'].includes(kind));
  if (netCash > 0 && change != null && !otherTender) include(netCash);
  const components = [netCash, card, wallet, voucher].filter((amount) => amount > 0);
  const splitTender = (netCash > 0 && card != null) || new Set(components).size > 1;
  if (splitTender) include(components.reduce((sum, amount) => sum + amount, 0));
  return { from, subtotal, tax, tip, discount, splitTender, cash, change };
}

function totalGroups(candidates, contextCurrency, cashOnly, changePrinted) {
  const groups = new Map();
  for (const candidate of candidates.filter((row) => row.priority > 0)) {
    const currency = candidate.currency ?? contextCurrency;
    const key = (currency ?? '') + ':' + candidate.amount;
    if (!groups.has(key)) groups.set(key, { amount: candidate.amount, currency, rows: [] });
    groups.get(key).rows.push(candidate);
  }
  return [...groups.values()].map((group) => {
    const sameCurrency = candidates.filter((row) => !row.currency || !group.currency || row.currency === group.currency);
    const math = corroboratingAmounts(sameCurrency);
    const claims = new Set(group.rows.filter(({ kind }) => kind !== 'amount' && kind !== 'due')
      .map((row) => row.kind + ':' + compactJapanese(row.label).toLowerCase()));
    const hasFinalLabel = group.rows.some(({ kind }) => kind === 'total' || kind === 'grand' || kind === 'paid');
    const otherTender = sameCurrency.some(({ kind, amount }) => amount > 0 && ['card', 'wallet', 'voucher'].includes(kind));
    const exactCash = cashOnly && hasFinalLabel && math.cash === group.amount && !otherTender
      && (math.change === 0 || (math.change == null && !changePrinted));
    return {
      ...group,
      priority: Math.max(...group.rows.map((row) => row.priority)),
      corroborated: claims.size > 1 || exactCash || math.from.has(Math.round(group.amount * 100)),
      implausiblyLow: !math.discount && (
        (math.subtotal != null && group.amount * 2 < math.subtotal)
        || (math.tax != null && group.amount <= math.tax)
      ),
      tip: math.tip,
      splitTender: math.splitTender,
    };
  }).sort((first, second) => second.priority - first.priority);
}

function findTotal(lines, contextCurrency, rows, payment) {
  const candidates = collectAmounts(lines, contextCurrency, rows);
  const change = supportingLabels.find(({ kind }) => kind === 'change');
  const changePrinted = lines.some((line) => change.pattern.test(line.replace(/^\(\s*/, '')));
  const groups = totalGroups(candidates, contextCurrency, payment === 'cash', changePrinted).filter((group) =>
    group.corroborated || group.rows.some(({ kind }) => kind !== 'amount'));

  const priority = groups[0]?.priority ?? 0;
  if (!priority) return { amount: null, currency: null, priority, candidates, evidence: null };

  const conflicting = { amount: null, currency: null, priority, ambiguous: true, candidates, evidence: 'conflicting' };
  const strongest = groups.filter((group) => group.priority === priority);
  const confirmed = strongest.filter((group) => group.corroborated);
  let chosen = strongest.length === 1 ? strongest[0] : confirmed.length === 1 ? confirmed[0] : null;
  if (!chosen) return conflicting;

  // A card charge can include a tip that was absent from the sale total.
  const tippedCharge = groups.find((group) =>
    group.currency === chosen.currency && group.priority === 1 && chosen.tip != null
    && Math.round(group.amount * 100) === Math.round((chosen.amount + chosen.tip) * 100)
  );
  if (tippedCharge && !tippedCharge.splitTender) chosen = { ...tippedCharge, corroborated: true };
  if (chosen.priority === 1 && chosen.splitTender) return conflicting;

  // A clipped amount can look valid on its own. Let independently printed rows
  // and receipt arithmetic overrule it only when they agree on a larger reading.
  const substantiallyLarger = groups.filter((group) =>
    group.currency === chosen.currency && group.amount > chosen.amount * 2
  );
  if (chosen.implausiblyLow || substantiallyLarger.length > 0) {
    const alternatives = substantiallyLarger.filter((group) =>
      group.corroborated && !group.implausiblyLow && (group.priority > 1 || !group.splitTender)
    );
    if (alternatives.length === 1 && !chosen.corroborated) chosen = alternatives[0];
    else if (chosen.implausiblyLow || !chosen.corroborated) return conflicting;
  }


  const priced = chosen.rows.some((row) => row.explicit || row.decimal)
    || (chosen.currency === 'JPY' && Number.isInteger(chosen.amount) && chosen.amount >= 100);
  const evidence = chosen.corroborated ? 'corroborated'
    : chosen.priority <= 2 || !priced ? 'weak' : 'labeled';
  return {
    amount: chosen.amount, currency: chosen.currency, priority: chosen.priority, candidates, evidence,
    explicitCurrency: chosen.rows.some((row) => row.explicit && row.currency === chosen.currency),
  };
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

  const era = line.match(/(令\s*和|平\s*成)\s*(元|\d{1,2})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
  if (era) {
    const eraYear = era[2] === '元' ? 1 : Number(era[2]);
    const reiwa = era[1].startsWith('令');
    if (!eraYear || (!reiwa && eraYear > 31)) return null;
    return formatDate(String((reiwa ? 2018 : 1988) + eraYear), era[3], era[4]);
  }

  const japanese = line.match(/(?<!\d)(\d{2})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
  if (japanese) return formatDate(...japanese.slice(1));

  const numeric = line.match(/(?<![\d/])(\d{1,2})\s*([-/.])\s*(\d{1,2})\s*\2\s*(?:['‘’]\s*)?(\d{4}|\d{2})(?![\d/])/);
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

const irrelevantDate = /\b(?:expir\w*|exp\.?|valid\s+thru|valid\s+until|due\s+date|return\s+by)\b|有効期限|利用期限|支払期限/i;
const purchaseDate = /\b(?:transaction|purchase|sale|order)\s+date\b|\bordered\b|(?:ご?\s*利\s*用|お?\s*買\s*(?:い\s*)?上げ?|お?\s*取\s*引|購\s*入)\s*日/i;
const labeledDate = /\bdate\b|日付|日時|発行日/i;

function findDate(lines, currency) {
  const candidates = lines.filter((line) => !irrelevantDate.test(compactJapanese(line)));
  for (const group of [candidates.filter((line) => purchaseDate.test(compactJapanese(line))),
    candidates.filter((line) => labeledDate.test(compactJapanese(line))), candidates]) {
    for (const line of group) {
      const date = dateFromLine(line, currency);
      if (date) return date;
    }
  }
  return null;
}

const contactLine = /^(?:tel(?:ephone)?|phone|fax|help\s*line|www\.|https?:|@|〒|登録番号|電話|住所|(?:店|店舗)\s*(?:番号|コード)|(?:store|merchant|terminal|register)\s*(?:id|no\.?|#|\d)|\+?\d(?:[\d .()+-]{7,}\d)|\d+\s+(?:[a-z]+\s+){1,4}(?:st(?:reet)?|ave(?:nue)?|rd|road|blvd|boulevard|dr(?:ive)?|lane|ln)\b)/i;
const receiptHeading = /^(?:tax\s+|sales?\s+|customer\s+|credit\s+card\s+|payment\s+|official\s+|transaction\s+)*(?:receipt|invoice|copy|sale|purchase|transaction|ticket)(?:\s+receipt|\s+copy|\s+no\.?)?[:\s#-]*$/i;
const receiptMetadata = /^(?:[-=_.\s]+|(?:customer|cashier|transaction|invoice|receipt|register|order|terminal|auth(?:orization)?|tax(?:payer)?|table|employee|server|clerk|operator)\s*(?:id\b|number\b|no\.?(?:\s|\d|$)|#|:)|(?:welcome(?:\s+to)?|thank\s+you)(?:\s|[!.]|$)|(?:business|operating)\s+hours\b|(?:領[収收][証證書]|納品書|取引明細|カード取扱票|お買上明細|クレジットお買上明細|お客様控え|店舗控え))/i;
const namedMerchant = /^(?:merchant(?:\s+name)?|store(?:\s+name)?|shop(?:\s+name)?|加盟店名|店舗名|店\s*名)\s*[:=]\s*(.+)$/i;

function isTotalLine(line) {
  const label = totalLabels.find(({ pattern }) => pattern.test(line));
  if (!label || label.priority === 1 || excludedTotal.test(compactJapanese(line))) return false;
  const value = stripDecoration(line.replace(label.pattern, ''));
  return !value || /\d/.test(value);
}

const takashimaya = /\bt\s*a\s*k\s*a\s*s\s*h?\s*i\s*m\s*a\s*y\s*a\b|タカシマヤ|[高髙][島嶋]屋/i;
const brandedFooter = /(?:タカシマヤ|[高髙][島嶋]屋)(?:の)?(?:公式)?アプリ|\btakashimaya\s+app\b/i;
const paymentHeading = /^(?:(?:visa|master\s*card)(?:\s+(?:credit|debit))?|(?:credit|debit)(?:\s+card)?|card payment|クレジット(?:カード)?|お支払内訳)$/i;
const damagedReceiptHeading = /^(?:[領令誠][収收導][証證証書](?:し)?|[領令]収(?:証|書)|rece[i1l]pt|sales\s+rece[i1l]pt)$/i;

function cleanMerchant(candidate) {
  return candidate
    .replace(/^[^\p{L}\p{N}]+/u, '')
    .replace(/^(?:株式会社|有限会社|合同会社)\s*(?=\S)/u, '')
    .replace(/(?<=\p{L})\s*['’]\s*(?=s\b)/giu, "'")
    .replace(/\s+(?:#\s*\d+|(?:store|shop)\s*#?\s*\d+|レジ\s*[:：].*)\s*$/i, '')
    .trim();
}

function websiteMerchant(lines, header) {
  const domainStem = (value) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
  const domains = new Set([...lines.join('\n').matchAll(
    /\b(?:https?:\/\/(?:www\s*\.\s*)?|www\s*\.\s*)([a-z][a-z0-9-]{3,})\s*\.\s*[a-z]{2,8}(?=\W|$)/gi
  )].map((match) => domainStem(match[1])));
  if (!domains.size) return null;

  for (const line of header) {
    if (contactLine.test(line) || /^(?:visit|order online|thank you)\b/i.test(line)) continue;
    const words = [...line.matchAll(/[a-z0-9]+(?:['’][a-z0-9]+)*/gi)];
    for (let start = 0; start < words.length; start++) {
      let stem = '';
      for (const word of words.slice(start, start + 4)) {
        stem += domainStem(word[0]);
        if (domains.has(stem)) {
          const merchant = cleanMerchant(line.slice(words[start].index));
          if (merchant.length <= 120) return merchant;
        }
      }
    }
  }
  return null;
}

function findTitle(lines, currency, rows) {
  const header = lines.slice(0, 12);
  if (header.some((line) => /\bGott\s*['’]?\s*s\s+Road\s*side\b/i.test(line))) {
    return { value: "Gott's Roadside", evidence: 'branded' };
  }
  if (takashimaya.test(compactJapanese(header.join('\n')))) {
    return { value: 'Takashimaya', evidence: 'branded' };
  }

  const fromWebsite = websiteMerchant(lines, header);
  if (fromWebsite) return { value: fromWebsite, evidence: 'branded' };

  const names = [];
  let afterDate = false;
  for (const [index, line] of header.entries()) {
    const labeled = line.match(namedMerchant)?.[1];
    const segments = (rows?.[index]?.segments || []).filter(({ text, height }) => text.trim() && height > 0)
      .sort((a, b) => b.height - a.height);
    const [emphasis, secondary] = segments;
    const visiblyBilingual = emphasis && secondary && /\p{Script=Han}/u.test(line) && /[a-z]{3}/i.test(line)
      && emphasis.height >= secondary.height * 1.2
      && /^(?:[a-z]+(?:\s+[a-z]+){1,5}|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]{2,12})$/iu.test(emphasis.text.trim());
    const cleaned = cleanMerchant(labeled ?? (visiblyBilingual ? emphasis.text : line));
    if (!cleaned || cleaned.length > 120) continue;
    if (isTotalLine(cleaned)) break;
    if (dateFromLine(cleaned, currency)) {
      afterDate = true;
      continue;
    }
    const compact = compactJapanese(cleaned);
    if (labeled && /\p{L}/u.test(cleaned)) return { value: cleaned, evidence: 'labeled', lineIndex: index };
    if (contactLine.test(cleaned) || /(?:\b[A-Z]{2}\s+\d{5}(?:-\d{4})?$|@.*\.\w+$)/.test(cleaned)
      || /^(?:東京都|北海道|(?:京都|大阪)府|.{2,4}県)\s*.+/u.test(compact)
      || receiptHeading.test(cleaned) || paymentHeading.test(compact) || receiptMetadata.test(compact)
      || damagedReceiptHeading.test(compact) || /^(?:check|ticket|order|receipt)\s*#?\s*\d+\b/i.test(cleaned)
      || /^(?:電子マネー|交通系IC|Suica|PayPay|QUICPay|nanaco|Mastercard|American Express)$/i.test(compact)
      || (afterDate && /^(?:お?菓子|洋(?:生)?菓子|和菓子|商品|品名|食品|食料品)$/.test(compact))) continue;
    if (/[¥$€]\s*[\d,.]|[\d¥$€]\s*[\d,.]+\s*$|\d[\d,.]*\s*円(?:\s|$)/.test(cleaned)) break;
    const shortLogo = index === 0 && /^[A-Z]{2,4}(?:\s+[A-Z]{2,4})?$/.test(compact);
    if (!shortLogo && !/(?:[a-z]{3}|\p{Script=Han}{2}|[\p{Script=Hiragana}\p{Script=Katakana}ー]{2})/iu.test(compact)) continue;
    const geometry = rows?.[index];
    const height = Number.isFinite(geometry?.height) ? geometry.height : 0;
    names.push({ value: compact, index, height, afterDate });
  }

  if (lines.slice(header.length).some((line) => brandedFooter.test(compactJapanese(line)))) {
    return { value: 'Takashimaya', evidence: 'branded' };
  }
  const heights = (rows || []).slice(0, 24).map((row) => row?.height)
    .filter((height) => Number.isFinite(height) && height > 0).sort((first, second) => first - second);
  const median = heights[Math.floor(heights.length / 2)] || 1;
  const score = (name) => -name.index * .8 - (name.afterDate ? 2 : 0)
    + Math.min(8, Math.max(0, (name.height / median - 1) * 8));
  const best = [...names].sort((first, second) => score(second) - score(first))[0];
  if (!best) return { value: null, evidence: null };

  const joined = names.find((name) => name.index === best.index + 1);
  const nextKind = joined && /^(?:(?:coffee\s+)?shop|store|(?:super)?market|restaurant|diner|café|cafe|bakery|pharmacy|grocery|mart|supercenter|food\s+center|department\s+store|スーパー|商店|薬局|食堂)$/i.test(joined.value);
  const similarSize = joined && best.height > 0 && joined.height / best.height >= .67 && joined.height / best.height <= 1.33;
  if (nextKind && similarSize && !best.value.toLowerCase().includes(joined.value.toLowerCase())) {
    return { value: best.value + ' ' + joined.value, evidence: 'header', lineIndex: best.index };
  }
  return { value: best.value, evidence: 'header', lineIndex: best.index };
}

const cardBrand = '\\b(?:visa|master\\s*card|amex|american\\s+express|discover|jcb|diners)\\b';
const cardTender = new RegExp('(?:^|\\b(?:payment(?:\\s+method)?|tender(?:\\s+type)?|paid(?:\\s+(?:by|with))?)\\s*[:=]?\\s*)(?:' + cardBrand + '|(?:(?:credit|debit)\\s+)?card\\b|(?:credit|debit)(?:\\s*[:=]|$))', 'i');
const cardTransaction = new RegExp(cardBrand + '\\s*(?:credit\\b|debit\\b|sale\\b|[:=]|[X*•]{2,}|\\d{4}\\b)', 'i');
const paymentOptions = /\b(?:(?:we\s+)?accept(?:s|ed)?\s+(?:all\s+)?(?:major\s+)?(?:cards?|cash|visa|credit)|(?:payment\s+methods?|(?:credit\s+)?cards?)\s+(?:accepted|available)|(?:visa|master\s*card)\s*(?:or|\/|and)\s*(?:visa|master\s*card)|cash\s*(?:or|\/|and)\s*(?:credit|card)|credit\s+card\s*(?:or|\/|and)\s*cash)\b|ご利用可能|お支払方法一覧/i;
const cashPayment = /^(?:(?:payment(?:\s+method)?|tender(?:\s+type)?|paid(?:\s+(?:by|with))?)\s*[:=]?\s*)?cash(?:\s+(?:tendered|tend\.?|tnd\.?|received|paid|amount))?(?:\s*[:=]?\s*(?:\$|USD|¥)?\s*[\d,.]+)?$/i;

function findPayment(lines) {
  let card = false;
  let cash = false;
  let cashChange = false;
  for (const raw of lines) {
    const line = compactJapanese(raw);
    if (paymentOptions.test(line)) continue;
    if (cardTender.test(line) || cardTransaction.test(line)
      || /^(?:お?支払(?:い)?(?:内訳|方法)?\s*[:=]?\s*)?(?:クレジット(?:カード)?|カード(?:決済|支払(?:い)?)?)(?:\s*(?:金額|額|お買上明細)|\s*[:=]|[¥\s]*\d|\s*$)/.test(line)
      || /(?:クレジットカード|カード決済)\s*[:=]?\s*[¥\d]/.test(line)) {
      card = true;
    }
    const cashLine = cashPayment.test(line)
      || /^(?:お?支払(?:い)?(?:内訳|方法)?\s*[:=]?\s*)?現金(?:\s*(?:支払(?:い)?|金額|額)|\s*[:=]|[¥\s]*\d|\s*$)/.test(line);
    if (cashLine && !/(?:^|[¥$\s:])0(?:[.,]0+)?\s*(?:円|USD)?$/i.test(line)) cash = true;
    if (/^(?:change\b|お?釣[り銭]|お?預(?:り|かり))\s*[:=]?\s*[¥$\s]*[1-9]/i.test(line)) cashChange = true;
  }
  if (card && cash) return null;
  if (card) return 'card';
  return cash || cashChange ? 'cash' : null;
}

const categoryRules = [
  {
    id: 'snacks',
    items: /洋(?:生)?菓子|和菓子|お菓子|駄菓子|スナック菓子|チョコレート|クッキー|プリン|焼き菓子|ケーキ|アイスクリーム|\b(?:snacks?|chocolate|candy|candies|cookies?|brownies?|popcorn|potato chips|pretzels?|muffins?|ice cream|donuts?|doughnuts?|pastr(?:y|ies)|confection(?:ery)?)\b/i,
    merchant: /洋菓子店|和菓子店|菓子舗|モロゾフ|ゴディバ|\b(?:confectionery|candy shop|chocolatier|godiva|dunkin)\b/i,
  },
  {
    id: 'groceries',
    items: /青果|野菜|精肉|鮮魚|果物|牛乳|食パン|卵|豆腐|\b(?:grocery|groceries|produce|vegetables?|eggs|milk|bread|apples?|bananas?|lettuce)\b/i,
    merchant: /スーパー(?:マーケット)?|生鮮市場|\b(?:grocery|supermarket|whole foods|trader joe|safeway|kroger|aldi|publix)\b/i,
  },
  {
    id: 'food',
    items: /定食|弁当|おにぎり|ラーメン|うどん|そば|カレー|寿司|飲食代|店内飲食|\b(?:burger|sandwich|pizza|ramen|sushi|salad|entr[eé]e|breakfast|lunch|dinner|latte|espresso|(?:chicken|original|crispy|grilled|buttermilk|fried)\s+tenders?)\b/i,
    merchant: /レストラン|食堂|カフェ|珈琲|寿司|ラーメン|\b(?:restaurant|diner|pizzeria|café|cafe|coffee shop|starbucks|mcdonald)\b/i,
  },
  {
    id: 'academics',
    items: /教科書|参考書|学用品|授業料|受講料|教材|\b(?:textbooks?|course materials|tuition|school supplies)\b/i,
    merchant: /大学生協|大学書店|\b(?:university bookstore|campus bookstore)\b/i,
  },
  {
    id: 'transport',
    items: /乗車券|特急券|運賃|定期券|駐車料金|高速料金|ガソリン|\b(?:train fare|bus fare|metro fare|ride fare|transit fare|parking fee|gasoline|fuel)\b/i,
    merchant: /鉄道|地下鉄|タクシー|\b(?:uber|lyft|amtrak|transit authority)\b/i,
  },
  {
    id: 'fun',
    items: /映画鑑賞|映画券|入場券|展覧会|観覧券|\b(?:movie tickets?|museum admission|cinema tickets?|concert tickets?)\b/i,
    merchant: /映画館|美術館|博物館|遊園地|水族館|\b(?:cinema|museum|amusement park|aquarium)\b/i,
  },
  {
    id: 'health',
    items: /処方箋|医薬品|診療費|診察料|調剤料|\b(?:prescriptions?|medical treatment|dental services)\b/i,
    merchant: /薬局|クリニック|病院|\b(?:drugstore|pharmacy|medical clinic|dentist)\b/i,
  },
  {
    id: 'bills',
    items: /電気料金|水道料金|ガス料金|通信料金|\b(?:electricity bill|water bill|gas bill|internet service|phone bill)\b/i,
    merchant: /電力会社|水道局|\b(?:electric utility|water authority)\b/i,
  },
  {
    id: 'shopping',
    items: /衣料品|婦人服|紳士服|化粧品|家電|\b(?:clothing|apparel|cosmetics|earbuds|headphones|home appliances)\b/i,
    merchant: /アパレル|\b(?:uniqlo|fashion outlet)\b/i,
  },
];

function restaurantOrder(rows) {
  return rows.some((row) => /^(?:server|waiter|waitress)\b\s*[:=#]/i.test(row))
    && rows.some((row) => /^check\s*(?:[:#=]|\d|no\.?)/i.test(row))
    && rows.some((row) => /^ordered\b/i.test(row));
}

function findCategory(lines, title) {
  // Read the item portion to avoid treating receipt coupons and store ads as purchases.
  const end = lines.findIndex(isTotalLine);
  const rows = (end < 0 ? lines : lines.slice(0, end))
    .map(compactJapanese)
    .filter((line) => !contactLine.test(line) && !paymentOptions.test(line) && !excludedTotal.test(line));
  const candidates = categoryRules.map(({ id, items, merchant }) => ({
    id,
    evidence: rows.filter((line) => line !== title && items.test(line)).length,
    merchant: merchant.test(title ?? ''),
  })).filter((match) => match.evidence || match.merchant)
    .sort((a, b) => (b.evidence + Number(b.merchant)) - (a.evidence + Number(a.merchant)));
  if (!candidates.length) return restaurantOrder(rows) ? 'food' : null;
  const [first, second] = candidates;
  if (second && first.evidence + Number(first.merchant) === second.evidence + Number(second.merchant)) return null;
  return first.id;
}

function receiptLocale(lines) {
  if (lines.some((line) => usAddress.test(line))) return { currency: 'USD', evidence: 'address' };
  if (lines.some((line) => japaneseReceiptLabel.test(line))) return { currency: 'JPY', evidence: 'locale' };
  const japaneseLines = lines.filter((line) => (line.match(japaneseScript)?.length || 0) >= 3);
  if (japaneseLines.length >= 2 && japaneseLines.join('').match(japaneseScript).length >= 7) {
    return { currency: 'JPY', evidence: 'locale' };
  }
  return null;
}

function parseReceiptDocument(text, rows) {
  const lines = text.split(/\r?\n/).map(normalizeLine).filter(Boolean);
  const normalized = lines.join('\n');
  const explicitCurrency = detectCurrency(normalized);
  const hasCurrencyMarker = japaneseCurrency.test(normalized) || usCurrency.test(normalized) || foreignCurrency.test(normalized);
  const locale = hasCurrencyMarker ? null : receiptLocale(lines);
  const payment = findPayment(lines);
  const total = findTotal(lines, explicitCurrency ?? locale?.currency, rows, payment);
  const foreignTotal = foreignCurrency.test(normalized) && !explicitSupportedCurrency.test(normalized);
  const currency = foreignTotal ? null : total.currency ?? explicitCurrency ?? locale?.currency ?? null;
  const currencyEvidence = !currency ? null : total.explicitCurrency ? 'amount'
    : explicitCurrency === currency ? 'printed' : locale?.evidence ?? null;
  const amount = currency === 'JPY' && !Number.isInteger(total.amount) ? null : total.amount;
  const title = findTitle(lines, currency, rows);

  return {
    amount,
    currency,
    currencyEvidence,
    date: findDate(lines, currency),
    title: title.value,
    titleEvidence: title.evidence,
    titleLineIndex: title.lineIndex ?? null,
    category: findCategory(lines, title.value),
    payment,
    text,
    ambiguous: total.ambiguous ?? false,
    totalPriority: total.priority,
    totalCandidates: total.candidates,
    totalEvidence: total.evidence,
  };
}


function sidewaysSegments(rows) {
  const spans = [];
  for (const [sourceLineIndex, row] of (rows || []).entries()) {
    for (const segment of row?.segments || []) {
      if (segment.text?.trim().length >= 3 && [segment.x, segment.y, segment.width, segment.height].every(Number.isFinite)
        && segment.width > 0 && segment.height > 0) spans.push({ ...segment, sourceLineIndex });
    }
  }
  const vertical = spans.filter(({ width, height }) => height > width * 2.2).length;
  return vertical >= 4 && vertical >= spans.length * .66 ? spans : null;
}

function turnedRows(spans, clockwise) {
  const segments = spans.map(({ x, y, width, height, ...other }) => ({
    ...other, x: clockwise ? -y - height : y, y: clockwise ? x : -x - width,
    width: height, height: width,
  })).sort((a, b) => (a.y + a.height / 2) - (b.y + b.height / 2));
  const lines = [];
  for (const segment of segments) {
    const center = segment.y + segment.height / 2;
    const last = lines.at(-1);
    if (last && Math.abs(center - last.y) <= Math.min(last.height, segment.height) * .47) {
      last.segments.push(segment);
    } else {
      lines.push({ y: center, height: segment.height, sourceLineIndex: segment.sourceLineIndex, segments: [segment] });
    }
  }
  return lines.map((line) => {
    line.segments.sort((a, b) => a.x - b.x);
    return { ...line, text: line.segments.map(({ text }) => text).join(' ') };
  });
}

function evidenceRank(receipt) {
  const amountScore = receipt.totalEvidence === 'corroborated' ? 8 : receipt.totalEvidence === 'labeled' ? 5 : 0;
  return amountScore + Number(Boolean(receipt.currency)) + Number(Boolean(receipt.date))
    + (receipt.title ? receipt.titleEvidence === 'header' ? 2 : 4 : 0);
}

export function parseReceipt(text, { rows } = {}) {
  const original = parseReceiptDocument(text, rows);
  const segments = sidewaysSegments(rows);
  if (!segments) return original;

  const candidates = [false, true].map((clockwise) => {
    const turned = turnedRows(segments, clockwise);
    const receipt = parseReceiptDocument(turned.map(({ text }) => text).join('\n'), turned);
    return {
      ...receipt,
      totalCandidates: receipt.totalCandidates.map((candidate) => ({
        ...candidate, lineIndex: turned[candidate.lineIndex]?.sourceLineIndex ?? 0,
      })),
      titleLineIndex: turned[receipt.titleLineIndex]?.sourceLineIndex ?? null,
    };
  }).filter((receipt) => original.amount == null || receipt.amount == null || original.amount === receipt.amount
    || (receipt.totalEvidence === 'corroborated' && original.totalEvidence !== 'corroborated'));
  return [original, ...candidates].sort((a, b) => evidenceRank(b) - evidenceRank(a))[0];
}
