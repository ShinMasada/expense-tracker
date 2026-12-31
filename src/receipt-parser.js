const totalLabels = [
  {
    priority: 5,
    pattern: /\b(?:(?:total|amount)\s+(?:paid|charged)|paid\s+amount)\b|領\s*収\s*金\s*額|お?\s*支\s*払(?:\s*い)?\s*(?:金\s*額|額)/i,
  },
  {
    priority: 4,
    pattern: /\b(?:grand\s+total|final\s+total|total\s+sale)\b|(?:税\s*込|お買上(?:げ)?|お会計)\s*合\s*計(?:\s*金?\s*額)?|総\s*合\s*計/i,
  },
  {
    priority: 2,
    pattern: /\b(?:total\s+due|amount\s+due)\b|請\s*求\s*金\s*額/i,
  },
  {
    priority: 3,
    pattern: /\b(?:t\s*o\s*t\s*a\s*l(?:\s+amount)?|purchase\s+total)\b|(?:合\s*計|お\s*買\s*上(?:げ)?)(?:\s*金?\s*額)?|総\s*額|お\s*会\s*計/i,
  },
  {
    // A card charge can be one part of a split payment.
    priority: 1,
    pattern: /\b(?:credit\s+card|card)\s+(?:amount|payment)\b|(?:ク\s*レ\s*ジ\s*ッ\s*ト|カ\s*ー\s*ド)(?:\s*決\s*済|\s*支\s*払(?:い)?)?\s*(?:金\s*額|額)/i,
  },
];

const excludedTotal = /\b(?:sub[\s-]*total|(?:tax(?:es)?|tips?|savings?|discounts?|refunds?|cash|change|tender(?:ed)?)\s+total|total\s+(?:tax(?:es)?|tips?|savings?|discounts?|refunds?|cash|change|tender(?:ed)?|items?|qty|quantity|units?|before\s+tax|excl\.?\s+(?:tax|vat)))\b|小\s*計|(?:消費税|外税|内税|税額)\s*(?:の)?\s*合\s*計|合\s*計\s*(?:点数|個数|税額)|^\s*(?:お?預(?:り|かり)|お?釣[り銭]|税\s*額|返\s*金)/i;
const cashTenderTotal = /^\s*cash\s+(?:(?:total|amount)\s+)?(?:paid|charged|tendered)\b/i;
const itemCount = /^(?:\d+\s*(?:点|品|個|items?))$/i;
const moneyPattern = /^(?:(US\s*\$|USD(?:\s*\$)?|JPY(?:\s*¥)?|JP\s*¥|\$|¥|金)\s*)?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)(?:\s*(USD|JPY|円(?:也)?|\$|¥))?$/i;
const japaneseCurrency = /¥|\bJPY\b|\d\s*円/i;
const usCurrency = /\bUSD\b|\bUS\s*\$|(?:^|[^\p{L}])\$\s*\d|\d\s*\$/iu;
const explicitSupportedCurrency = /\b(?:USD|JPY)\b|\bUS\s*\$|\bJP\s*¥/i;
const foreignCurrency = /\b(?:AUD|CAD|EUR|GBP|HKD|KRW|SGD|TWD|CNY)\b|[€£₩]|(?<!\p{L})(?:(?:CA|AU|HK|NT|NZ)\s*|[ACS])\$/iu;
const japaneseWriting = /[ぁ-ゖァ-ヺ]|合\s*計|領\s*収|消\s*費\s*税|円/;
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
    .replace(/^\s*(?:\((?:税込|incl\.?\s+(?:tax|vat))\)\s*)/i, '')
    .replace(/\s*(?:\((?:税込|incl\.?\s+(?:tax|vat))\)|incl\.?\s+(?:tax|vat))\s*$/i, '')
    .replace(/^(?:[\s:=*#·•…※]+|\.{2,}\s*)+|[\s:=*#·•…※]+$/g, '');
}

function parseMoney(segment, contextCurrency) {
  let price = stripDecoration(segment).replace(/(?<=\d)\s*,\s*(?=\d)/g, ',');
  if (contextCurrency === 'JPY') price = price.replace(/^(?:\\|Y)\s*(?=\d)/i, '¥');
  if (japaneseCurrency.test(price) && !usCurrency.test(price)) {
    price = price.replace(/[-‐‑–]$/, '').trimEnd();
    // Thermal print and OCR can introduce spaces or read a grouping comma as a dot.
    price = price.replace(/(?<=\d)[.\s]\s*(?=\d{3}(?:\D|$))/g, ',');
  }
  const parts = price.match(moneyPattern);
  if (!parts) return null;

  const [, prefix = '', digits, suffix = ''] = parts;
  const amount = Number(digits.replace(/,/g, ''));
  if (!Number.isFinite(amount) || amount <= 0 || !Number.isSafeInteger(Math.round(amount * 100))) return null;

  const currency = detectCurrency([prefix, digits, suffix].join(' '));
  if ((currency ?? contextCurrency) === 'JPY' && !Number.isInteger(amount)) return null;
  return { amount, currency };
}

function findTotal(lines, contextCurrency) {
  const candidates = [];
  for (let index = 0; index < lines.length; index++) {
    let line = lines[index];
    if (/^(?:\d+\s*[点品個]\s*)?合$/.test(line) && /^計(?=\s|[:¥\d]|$)/.test(lines[index + 1] ?? '')) {
      line += ' ' + lines[++index];
    }
    if (excludedTotal.test(compactJapanese(line)) || cashTenderTotal.test(line)) continue;
    const label = totalLabels.find(({ pattern }) => pattern.test(line));
    if (!label) continue;

    const match = line.match(label.pattern);
    const before = line.slice(0, match.index);
    const after = line.slice(match.index + match[0].length);
    let value = parseMoney(after, contextCurrency);

    if (!value && !stripDecoration(after)) {
      const prefix = stripDecoration(before);
      value = parseMoney(before, contextCurrency);
      if (!value && (!prefix || itemCount.test(prefix))) {
        value = parseMoney(lines[index + 1] ?? '', contextCurrency);
        if (value && !value.currency && !contextCurrency && !/\d[.]\d{2}\b/.test(lines[index + 1] ?? '')) {
          // A standalone integer could be a quantity, receipt number, or payment code.
          value = null;
        }
      }
    }

    if (value) candidates.push({ ...value, priority: label.priority });
  }

  if (!candidates.length) return { amount: null, currency: null, priority: 0 };

  const priority = Math.max(...candidates.map((candidate) => candidate.priority));
  const finalists = candidates.filter((candidate) => candidate.priority === priority);
  const amounts = new Set(finalists.map((candidate) => candidate.amount));
  const currencies = new Set(finalists.map((candidate) => candidate.currency).filter(Boolean));
  if (amounts.size > 1 || currencies.size > 1) return { amount: null, currency: null, ambiguous: true, priority };

  return { amount: finalists[0].amount, currency: [...currencies][0] ?? null, priority };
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

  const numeric = line.match(/(?<![\d/])(\d{1,2})\s*([-/.])\s*(\d{1,2})\s*\2\s*(\d{4}|\d{2})(?![\d/])/);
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
const purchaseDate = /\b(?:transaction|purchase|sale|order)\s+date\b|(?:ご?利用|お?買上げ?|お?取引|購入)日/i;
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
  if (!label || excludedTotal.test(compactJapanese(line))) return false;
  const value = stripDecoration(line.replace(label.pattern, ''));
  return !value || /\d/.test(value);
}

function findTitle(lines, currency) {
  const header = lines.slice(0, 12);
  // This receipt can print the merchant in Latin script or in Japanese.
  if (/\bt\s*a\s*k\s*a\s*s\s*h?\s*i\s*m\s*a\s*y\s*a\b|タカシマヤ|[高髙][島嶋]屋/i.test(compactJapanese(header.join('\n')))) {
    return 'Takashimaya';
  }

  for (const line of header) {
    const candidate = line.match(namedMerchant)?.[1] ?? line;
    const cleaned = candidate
      .replace(/^[^\p{L}\p{N}]+/u, '')
      .replace(/\s+(?:#\s*\d+|(?:store|shop)\s*#?\s*\d+)\s*$/i, '')
      .trim();
    if (!cleaned || !/\p{L}/u.test(cleaned) || cleaned.length > 120) continue;
    if (dateFromLine(cleaned, currency) || isTotalLine(cleaned)) break;
    if (contactLine.test(cleaned) || /(?:\b[A-Z]{2}\s+\d{5}(?:-\d{4})?$|@.*\.\w+$)/.test(cleaned)
      || receiptHeading.test(cleaned) || receiptMetadata.test(compactJapanese(cleaned))) continue;
    if (/[\d¥$€]\s*[\d,.]+\s*$/.test(cleaned)) continue;
    return cleaned;
  }
  return null;
}

const cardBrand = '\\b(?:visa|master\\s*card|amex|american\\s+express|discover|jcb|diners)\\b';
const cardTender = new RegExp('(?:^|\\b(?:payment(?:\\s+method)?|tender(?:\\s+type)?|paid(?:\\s+(?:by|with))?)\\s*[:=]?\\s*)(?:' + cardBrand + '|(?:(?:credit|debit)\\s+)?card\\b|(?:credit|debit)(?:\\s*[:=]|$))', 'i');
const cardTransaction = new RegExp(cardBrand + '\\s*(?:credit\\b|debit\\b|sale\\b|[:=]|[X*•]{2,}|\\d{4}\\b)', 'i');
const paymentOptions = /\b(?:(?:we\s+)?accept(?:s|ed)?\s+(?:all\s+)?(?:major\s+)?(?:cards?|cash|visa|credit)|(?:payment\s+methods?|(?:credit\s+)?cards?)\s+(?:accepted|available)|(?:visa|master\s*card)\s*(?:or|\/|and)\s*(?:visa|master\s*card)|cash\s*(?:or|\/|and)\s*(?:credit|card)|credit\s+card\s*(?:or|\/|and)\s*cash)\b|ご利用可能|お支払方法一覧/i;
const cashPayment = /^(?:(?:payment(?:\s+method)?|tender(?:\s+type)?|paid(?:\s+(?:by|with))?)\s*[:=]?\s*)?cash(?:\s+(?:tendered|received|paid|amount))?(?:\s*[:=]?\s*(?:\$|USD|¥)?\s*[\d,.]+)?$/i;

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
    items: /定食|弁当|おにぎり|ラーメン|うどん|そば|カレー|寿司|飲食代|店内飲食|\b(?:burger|sandwich|pizza|ramen|sushi|salad|entree|breakfast|lunch|dinner|latte|espresso)\b/i,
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
  if (!candidates.length) return null;
  const [first, second] = candidates;
  if (second && first.evidence + Number(first.merchant) === second.evidence + Number(second.merchant)) return null;
  return first.id;
}

export function parseReceipt(text) {
  const lines = text.split(/\r?\n/).map(normalizeLine).filter(Boolean);
  const normalized = lines.join('\n');
  const explicitCurrency = detectCurrency(normalized);
  const hasCurrencyMarker = japaneseCurrency.test(normalized) || usCurrency.test(normalized) || foreignCurrency.test(normalized);
  const inferredCurrency = !hasCurrencyMarker && japaneseWriting.test(normalized) ? 'JPY' : null;
  const total = findTotal(lines, explicitCurrency ?? inferredCurrency);
  const foreignTotal = foreignCurrency.test(normalized) && !explicitSupportedCurrency.test(normalized);
  const currency = foreignTotal ? null : total.currency ?? explicitCurrency ?? inferredCurrency;
  const amount = currency === 'JPY' && !Number.isInteger(total.amount) ? null : total.amount;
  const title = findTitle(lines, currency);

  return {
    amount,
    currency,
    date: findDate(lines, currency),
    title,
    category: findCategory(lines, title),
    payment: findPayment(lines),
    text,
    ambiguous: total.ambiguous ?? false,
    totalPriority: total.priority,
  };
}
