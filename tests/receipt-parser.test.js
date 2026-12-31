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
