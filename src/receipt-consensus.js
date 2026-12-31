const sourceStrength = { paddle: 1, tesseract: 0 };
const currencyRank = { amount: 4, address: 3, printed: 2, locale: 1 };

function currencyFrom(readings) {
  const currencies = new Set();
  let rank = 0;
  for (const reading of readings) {
    if (!reading.currency) continue;
    const weight = currencyRank[reading.currencyEvidence] ?? 1;
    if (weight < rank) continue;
    if (weight > rank) currencies.clear();
    rank = weight;
    currencies.add(reading.currency);
  }
  return { currency: currencies.size === 1 ? [...currencies][0] : null, rank, conflicting: currencies.size > 1 };
}

function groupTotals(readings) {
  const groups = new Map();
  for (const reading of readings) {
    if (reading.amount == null || reading.totalEvidence === 'weak' || reading.ambiguous) continue;
    const group = groups.get(reading.amount) || { amount: reading.amount, sightings: [] };
    group.sightings.push(reading);
    groups.set(reading.amount, group);
  }

  return Array.from(groups.values(), (group) => {
    const currency = currencyFrom(group.sightings);
    const printed = group.sightings.some(({ totalEvidence, totalConfidence }) =>
      totalEvidence === 'corroborated' && totalConfidence >= .61);
    const independent = new Set(group.sightings.map(({ source }) => source)).size > 1;
    const clear = group.sightings.filter(({ totalEvidence, totalPriority, totalConfidence }) =>
      totalEvidence === 'labeled' && totalPriority >= 3 && totalConfidence >= .76);
    const repeated = new Set(clear.map(({ pass }) => pass)).size > 1;
    const clearPaddle = clear.some(({ source, totalConfidence, explicitTotal }) =>
      source === 'paddle' && totalConfidence >= .92 && explicitTotal);
    const rank = currency.conflicting ? 0 : printed ? 4 : independent ? 3 : repeated ? 2 : clearPaddle ? 1 : 0;
    return {
      ...group, rank, currency: currency.currency, currencyRank: currency.rank, conflicting: currency.conflicting,
      priority: Math.max(...group.sightings.map(({ totalPriority }) => totalPriority || 0)),
    };
  }).sort((a, b) => b.rank - a.rank || b.priority - a.priority);
}

function merchantName(readings) {
  const named = readings.filter(({ title }) => title);
  const branded = new Set(named.filter(({ titleEvidence }) => titleEvidence === 'branded').map(({ title }) => title));
  if (branded.size) return branded.size === 1 ? [...branded][0] : null;
  const labeled = named.filter(({ titleEvidence }) => titleEvidence === 'labeled' && titleEvidence);
  const source = labeled.length ? labeled : named;
  const merchantKey = (title) => title.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const spellings = new Set(source.map(({ title }) => merchantKey(title)));
  const byName = new Map();
  for (const reading of source) {
    const trimmed = merchantKey(reading.title.replace(/^(?:\d{1,2}|[A-Za-z])[ .:]+\s*/u, ''));
    const key = spellings.has(trimmed) ? trimmed : merchantKey(reading.title);
    if (!key) continue;
    const group = byName.get(key) || [];
    group.push(reading);
    byName.set(key, group);
  }
  const names = Array.from(byName, ([key, group]) => ({
    title: group.find(({ title }) => merchantKey(title) === key)?.title || group[0].title,
    engines: new Set(group.map(({ source }) => source)).size,
    passes: new Set(group.map(({ pass }) => pass)).size,
    confidence: Math.max(...group.map(({ confidence }) => confidence)),
    paddle: group.some(({ source }) => source === 'paddle'),
  })).sort((a, b) => b.engines - a.engines || b.passes - a.passes
    || Number(b.paddle) - Number(a.paddle) || b.confidence - a.confidence);
  const [first, second] = names;
  if (!first) return null;
  if (second && first.engines === second.engines && first.passes === second.passes
    && (first.paddle === second.paddle || labeled.length)) return null;
  return first.engines > 1 || labeled.length || first.confidence >= (first.paddle ? .70 : .85)
    ? first.title : null;
}

export function combineReceiptReadings(readings) {
  const best = [...readings].sort((a, b) =>
    sourceStrength[b.source] - sourceStrength[a.source] || b.confidence - a.confidence);
  const [first, ...alternatives] = groupTotals(best);
  const disagreement = alternatives.some((other) => other.rank > 0 && (
    other.rank === first.rank || (first.rank < 4 && (
      other.rank >= 2 || other.priority >= first.priority
    ))
  ));
  const hadConflict = best.some(({ ambiguous }) => ambiguous);
  const documentCurrency = currencyFrom(best);
  const currency = documentCurrency.rank > (first?.currencyRank || 0) || !first
    ? documentCurrency.currency : first.currency;
  const plausible = first && (currency !== 'JPY' || Number.isInteger(first.amount));
  const strongerUnresolved = plausible && best.some((reading) => reading.ambiguous
    && reading.totalCandidates?.some((candidate) =>
      candidate.explicit && candidate.priority > first.priority && candidate.amount !== first.amount));
  const confident = plausible && first.rank >= 3 && !disagreement && !(first.rank < 4 && strongerUnresolved);
  const suggested = plausible && first.rank === 2 && currency && !disagreement && !hadConflict
    && first.sightings.some((reading) => reading.date && reading.title && reading.explicitTotal
      && reading.currency === currency && reading.totalConfidence >= .87);
  const related = currency ? best.filter((reading) => !reading.currency || reading.currency === currency
    || (currencyRank[reading.currencyEvidence] ?? 1) < documentCurrency.rank) : best;
  const unique = (key) => {
    const values = new Set(related.map((reading) => reading[key]).filter(Boolean));
    return values.size === 1 ? [...values][0] : null;
  };

  return {
    amount: confident || suggested ? first.amount : null,
    currency,
    date: unique('date'),
    title: merchantName(related),
    payment: unique('payment'),
    category: unique('category'),
    ambiguous: Boolean(!confident && (disagreement || hadConflict || alternatives.length || first?.conflicting)),
    totalEvidence: confident ? 'confirmed' : suggested ? 'suggested' : first ? 'weak' : null,
  };
}
