import test from 'node:test';
import assert from 'node:assert/strict';
import { describeReceiptRow, groupReceiptSegments, mergeReceiptRegions } from '../src/receipt-layout.js';

function token(text, x, y, width = 55, height = 14) {
  return { text, x, y, width, height, confidence: .95 };
}

test('uses the vertical text position to match amounts to their respective labels', () => {
  const rows = groupReceiptSegments([
    token('Total', 15, 65), token('$12.60', 200, 68), token('State tax', 15, 41),
    token('$0.60', 200, 44), token('Subtotal', 15, 18), token('$12.00', 200, 20),
  ]);
  assert.deepEqual(rows.map(({ text }) => text), ['Subtotal $12.00', 'State tax $0.60', 'Total $12.60']);
  assert.equal(rows[2].segments[1].x, 200);
});

test('preserves a total when one of the overlapping crops reads only part of the same row', () => {
  const a = describeReceiptRow([token('Total', 15, 166), token('$12.60', 200, 166)]);
  const b = describeReceiptRow([token('$12.60', 110, 40, 27.5, 7)]);
  const merged = mergeReceiptRegions([
    { rows: [a], offset: 0, offsetX: 0, scale: 1, confidence: .95 },
    { rows: [b], offset: 86, offsetX: -20, scale: .5, confidence: .95 },
  ]);
  assert.equal(merged.rows.length, 1);
  assert.equal(merged.rows[0].text, 'Total $12.60');
});

test('rejoins separate left and right row fragments across a region boundary', () => {
  const left = describeReceiptRow([token('Total', 20, 166)]);
  const right = describeReceiptRow([token('$12.60', 200, 66)]);
  const merged = mergeReceiptRegions([
    { rows: [left], offset: 0, scale: 1, confidence: .95 },
    { rows: [right], offset: 100, scale: 1, confidence: .95 },
  ]);
  assert.equal(merged.rows[0].text, 'Total $12.60');
});
