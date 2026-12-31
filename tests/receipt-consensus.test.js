import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReceipt } from '../src/receipt-parser.js';
import { combineReceiptReadings } from '../src/receipt-consensus.js';

function reading(text, source, pass, confidence = .96) {
  const result = parseReceipt(text);
  return {
    ...result, source, pass, confidence, totalConfidence: confidence,
    explicitTotal: result.totalCandidates.some((candidate) => candidate.explicit && candidate.amount === result.amount),
  };
}

test('prefers a corroborated card charge and rejects the clipped amount', () => {
  const clipped = reading('TOTAL ¥23', 'tesseract', 'full');
  const recovered = reading('スクエア百貨店\n合計 23円\n小計 2,000円\n消費税 200円\nクレジット金額 ¥2,200\nお支払内訳 クレジット 2,200', 'paddle', 'detail');
  const result = combineReceiptReadings([clipped, recovered]);
  assert.equal(result.amount, 2200);
  assert.equal(result.totalEvidence, 'confirmed');
});

test('a single possible total stays unfilled even with high OCR confidence', () => {
  const result = combineReceiptReadings([reading('TOTAL $0.97', 'paddle', 'full')]);
  assert.equal(result.amount, null);
  assert.equal(result.totalEvidence, 'weak');
});

test('two interpretations of one OCR pass do not count as two reads', () => {
  const a = reading('TOTAL $18.25', 'tesseract', 'full');
  const b = reading('TOTAL $18.25', 'tesseract', 'full');
  assert.equal(combineReceiptReadings([a, b]).amount, null);
});

test('two engines agreeing can confirm a receipt with one printed total', () => {
  const a = reading("Market Cafe\nTOTAL $18.25", 'paddle', 'paddle-full');
  const b = reading("Market Cafe\nTOTAL $18.25", 'tesseract', 'tesseract-full');
  const result = combineReceiptReadings([a, b]);
  assert.equal(result.amount, 18.25);
  assert.equal(result.totalEvidence, 'confirmed');
});

test('two plausible conflicting readings never become an amount alone', () => {
  const a = reading('TOTAL $18.25', 'paddle', 'full');
  const b = reading('TOTAL $16.25', 'paddle', 'detail');
  const result = combineReceiptReadings([a, b]);
  assert.equal(result.amount, null);
  assert.equal(result.ambiguous, true);
});


test('a repeated reading from one engine does not verify an isolated total', () => {
  const a = reading('TOTAL $0.97', 'paddle', 'full');
  const b = reading('TOTAL $0.97', 'paddle', 'detail');
  const result = combineReceiptReadings([a, b]);
  assert.equal(result.amount, null);
  assert.equal(result.totalEvidence, 'weak');
});


test('prefers grounded currency at the same price over noisy language inference', () => {
  const a = { ...reading('TOTAL 18.25', 'paddle', 'paddle-full'), currency: 'JPY', currencyEvidence: 'locale' };
  const b = reading('MERCURY MARKET\nFLORENCE SC 29505\nTOTAL 18.25', 'tesseract', 'tesseract-full');
  const result = combineReceiptReadings([a, b]);
  assert.equal(result.amount, 18.25);
  assert.equal(result.currency, 'USD');
});

test('a repeated strong proposal with receipt metadata still needs review', () => {
  const a = reading('HARBOR MARKET\nDate 02/01/2025\nTOTAL $18.25', 'paddle', 'paddle-full');
  const b = reading('HARBOR MARKET\nDate 02/01/2025\nTOTAL $18.25', 'paddle', 'paddle-detail');
  const result = combineReceiptReadings([a, b]);
  assert.equal(result.amount, 18.25);
  assert.equal(result.totalEvidence, 'suggested');
});
