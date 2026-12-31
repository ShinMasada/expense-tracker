import assert from 'node:assert/strict';
import test from 'node:test';
import { parseReceipt } from '../src/receipt-parser.js';

function fields(receipt) {
  const { amount, currency, date, title, category, payment } = parseReceipt(receipt);
  return { amount, currency, date, title, category, payment };
}

test('reads a department store receipt with Japanese pastry and card cues', () => {
  const receipt = [
    'Takashimaya KYOTO',
    '領 収 証',
    '< クレジ ットお買 上明細 >',
    '2026年10月6日 (火) 14:18',
    '洋菓子売場',
    '※ 洋 生 菓 子',
    '350 3点 1,050',
    '軽減8%課税 1,050',
    '消費税等 84',
    '3点 合 計 1, 134 円',
    'お支払内訳 クレジット 1,134',
    'VISA CREDIT',
    'ご 利 用 日 26/10/06 14:18:29',
    'クレジット金額 ¥1, 134',
  ].join('\n');

  assert.deepEqual(fields(receipt), {
    amount: 1134, currency: 'JPY', date: '2026-10-06',
    title: 'Takashimaya', category: 'snacks', payment: 'card',
  });
});

test('reads Japanese merchant alias, split total label and OCR grouping', () => {
  const receipt = [
    '髙 島 屋',
    '領収証',
    '令和08年 10月6日',
    '洋菓子',
    '3点 合',
    '計',
    '１. １３４ 円',
    '現金 ¥2,000',
    'お釣り ¥866',
  ].join('\n');

  assert.deepEqual(fields(receipt), {
    amount: 1134, currency: 'JPY', date: '2026-10-06',
    title: 'Takashimaya', category: 'snacks', payment: 'cash',
  });
});

test('reads a Japanese card charge when the total row is unavailable', () => {
  const receipt = [
    '髙島屋',
    'ご利用日 26/10/06',
    '洋生菓子',
    '消 費 税 合 計 84円',
    'クレジット 金 額 Y1, 134',
  ].join('\n');

  const parsed = parseReceipt(receipt);
  assert.equal(parsed.amount, 1134);
  assert.equal(parsed.currency, 'JPY');
  assert.equal(parsed.date, '2026-10-06');
  assert.equal(parsed.payment, 'card');
  assert.equal(parsed.totalPriority, 1);
});

test('reads English merchant, meal category, date and Visa tender', () => {
  const receipt = [
    'SALES RECEIPT',
    'Harbor Cafe',
    '123 Dock Street',
    'May 5, 2026',
    'Lunch Sandwich $11.75',
    'Subtotal $11.75',
    'Sales Tax $1.00',
    'Total $12.75',
    'VISA CREDIT',
    'EXPIRY 05/2029',
  ].join('\n');

  assert.deepEqual(fields(receipt), {
    amount: 12.75, currency: 'USD', date: '2026-05-05',
    title: 'Harbor Cafe', category: 'food', payment: 'card',
  });
});

test('keeps English paid totals ahead of subtotal, change and tender', () => {
  const receipt = [
    'Corner Grocery',
    '12/06/2025',
    'MILK $2.50',
    'TOTAL $2.75',
    'AMOUNT PAID $2.75',
    'CASH TENDERED $20.00',
    'CHANGE $17.25',
    'We accept VISA and Mastercard',
  ].join('\n');

  assert.deepEqual(fields(receipt), {
    amount: 2.75, currency: 'USD', date: '2025-12-06',
    title: 'Corner Grocery', category: 'groceries', payment: 'cash',
  });
  assert.equal(parseReceipt(receipt).totalPriority, 5);
});

test('uses the sale total and leaves split tender unspecified', () => {
  const receipt = 'Corner Shop\nTOTAL $17.00\nCASH $5.00\nCARD AMOUNT $12.00';
  assert.equal(parseReceipt(receipt).amount, 17);
  assert.equal(parseReceipt(receipt).payment, null);
});

test('keeps conflicting totals ambiguous and neglects non-purchase dates', () => {
  const receipt = 'Receipt\nTOTAL ¥1,134\n合計 ¥1,148\n有効期限 26/05/31';
  const parsed = parseReceipt(receipt);
  assert.equal(parsed.amount, null);
  assert.equal(parsed.ambiguous, true);
  assert.equal(parsed.totalPriority, 3);
  assert.equal(parsed.date, null);
  assert.equal(parsed.title, null);
  assert.equal(parsed.category, null);
  assert.equal(parsed.payment, null);
});

test('does not treat an unlabeled quantity as the total', () => {
  assert.equal(parseReceipt('Shop\nTOTAL\n3').amount, null);
});

test('keeps unknown categories and payment methods unassigned and titles intact', () => {
  const parsed = parseReceipt('Total Wine & More\nOrder Date: 12/6/2026\nTOTAL $2.01');
  assert.equal(parsed.title, 'Total Wine & More');
  assert.equal(parsed.category, null);
  assert.equal(parsed.payment, null);
});


test('recovers the printed Japanese charge when a damaged total loses digits', () => {
  const receipt = [
    '誠導証し',
    '登録番号 T9000000000000',
    'クレジットお買上明細',
    '2026年10月6日 14:18',
    '※ 洋 生 菓 子',
    '350 3点 1,050',
    '軽減8%課税 1,050',
    '消費税等 84',
    '3点 合 計 13円',
    'お支払内訳 クレジット 1,134',
    'VISA CREDIT',
    'ご利用日 26/10/06 14:18:29',
    'クレジット金額 ¥1,134',
    'ご来店ありがとうございました',
    'タカシマヤ アプリ',
  ].join('\n');

  assert.deepEqual(fields(receipt), {
    amount: 1134, currency: 'JPY', date: '2026-10-06',
    title: 'Takashimaya', category: 'snacks', payment: 'card',
  });
  const parsed = parseReceipt(receipt);
  assert.equal(parsed.totalEvidence, 'corroborated');
  assert.equal(parsed.titleEvidence, 'branded');
  assert.deepEqual(parsed.totalCandidates.filter((row) => row.priority).map(({ amount, kind, lineIndex, explicit }) =>
    ({ amount, kind, lineIndex, explicit })), [
    { amount: 13, kind: 'total', lineIndex: 8, explicit: true },
    { amount: 1134, kind: 'card', lineIndex: 9, explicit: false },
    { amount: 1134, kind: 'card', lineIndex: 12, explicit: true },
  ]);
});

test('leaves a clipped amount and damaged heading blank when the full amount was not read', () => {
  const parsed = parseReceipt('誠導証し\n2026年10月6日\nお菓子\n軽減8%課税 1,050\n消費税等 84\n合計 13円');
  assert.equal(parsed.amount, null);
  assert.equal(parsed.ambiguous, true);
  assert.equal(parsed.totalEvidence, 'conflicting');
  assert.equal(parsed.title, null);
});

test('uses a card payment supported by US subtotal and tax over a damaged total', () => {
  const receipt = 'Harbor Cafe\nSubtotal $19.30\nSales Tax $2.11\nT0TAL $1.41\nVISA $21.41';
  const parsed = parseReceipt(receipt);
  assert.equal(parsed.amount, 21.41);
  assert.equal(parsed.currency, 'USD');
  assert.equal(parsed.totalEvidence, 'corroborated');
});

test('preserves post-tip amount and verifies a tip and card charge', () => {
  const receipt = 'Harbor Cafe\nTOTAL $10.00\nTIP $15.00\nVISA $25.00';
  assert.equal(parseReceipt(receipt).amount, 25);
  assert.equal(parseReceipt(receipt).totalEvidence, 'corroborated');
  assert.equal(parseReceipt('Harbor Cafe\nTOTAL $10.00\nAMOUNT PAID $25.00').amount, 25);
});

test('does not substitute a partial card charge for an unreadable split-tender total', () => {
  const receipt = 'Corner Shop\nSubtotal $17.00\nCASH $5.00\nCARD AMOUNT $12.00';
  assert.equal(parseReceipt(receipt).amount, null);
  assert.equal(parseReceipt(receipt).payment, null);
});

test('treats a card payment heading as receipt metadata and keeps scanning the item rows', () => {
  const parsed = parseReceipt('VISA CREDIT\nHarbor Cafe\n06/18/2026\nLunch Sandwich $12.00\nTOTAL $12.00');
  assert.equal(parsed.title, 'Harbor Cafe');
  assert.equal(parsed.category, 'food');
  assert.equal(parsed.payment, 'card');
});


test('pairs a separate subtotal, state and local tax, and total amount column', () => {
  const parsed = parseReceipt([
    "Miller's Roadside",
    'Server: Riley',
    'Check #51',
    'Printed 06/07/2026',
    'Ordered: 6/6/’26 2:13 PM',
    '1 Original Tenders',
    'Subtotal',
    'State & Local Tax',
    'Total',
    '$11.00',
    '$0.96',
    '$11.96',
    'VISA CREDIT',
  ].join('\n'));
  assert.equal(parsed.title, "Miller's Roadside");
  assert.equal(parsed.date, '2026-06-06');
  assert.equal(parsed.amount, 11.96);
  assert.equal(parsed.currency, 'USD');
  assert.equal(parsed.payment, 'card');
  assert.equal(parsed.category, 'food');
  assert.equal(parsed.totalEvidence, 'corroborated');
});

test('uses separate state, county and city taxes to corroborate the printed total', () => {
  const receipt = 'Harbor Cafe\nSubtotal $11.00\nState Tax $0.60\nCounty Tax $0.21\nCity Sales Tax $0.15\nTotal $11.96';
  const parsed = parseReceipt(receipt);
  assert.equal(parsed.amount, 11.96);
  assert.equal(parsed.totalEvidence, 'corroborated');
});

test('recognizes restaurant point-of-sale details when an item name provides no category cue', () => {
  const parsed = parseReceipt("Miller's Roadside\nServer: Riley\nCheck #51\nOrdered: 6/6/2026\nOne Gran Torino\nTOTAL $11.96");
  assert.equal(parsed.category, 'food');
});


test('does not attach the first written amount to a total when separated columns fail arithmetic', () => {
  const receipt = 'Harbor Cafe\nSubtotal:\nState & Local Tax:\nTotal:\n$11.00\n$0.96\n$12.96';
  assert.equal(parseReceipt(receipt).amount, null);
});


test('rejects a total misaligned to the tax amount when the subtotal is unreadable', () => {
  const parsed = parseReceipt('Harbor Cafe\nState & Local Tax $0.96\nTOTAL $0.96');
  assert.equal(parsed.amount, null);
  assert.equal(parsed.ambiguous, true);
});

test('reads a US decimal separator that OCR mistook for a comma', () => {
  const parsed = parseReceipt("Miller ' s Roadside\nTOTAL $11,96");
  assert.equal(parsed.amount, 11.96);
  assert.equal(parsed.title, "Miller's Roadside");
});


test('uses the matching printed website to trim noise from a clearly read merchant header', () => {
  for (const header of [
    "Alder's Roadside",
    "1 Alder’s Roadside",
    "To n & Country Vi 1 lage Alder's Roadside",
  ]) {
    const receipt = header + '\nOrdered: 6/6/’26\nTOTAL $11.96\nwww. alders. example';
    const parsed = parseReceipt(receipt);
    assert.equal(parsed.title, "Alder's Roadside");
    assert.equal(parsed.titleEvidence, 'branded');
  }
  const unrelated = parseReceipt('Harbor Cafe\nTOTAL $11.96\nwww.paymentprocessor.example');
  assert.equal(unrelated.title, 'Harbor Cafe');
  assert.equal(unrelated.titleEvidence, 'header');
});
