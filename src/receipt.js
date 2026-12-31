import { parseReceipt } from './receipt-parser.js';
import { prepareReceiptPhoto } from './receipt-image.js';
import { combineReceiptReadings } from './receipt-consensus.js';
import { describeReceiptRow, groupReceiptSegments, mergeReceiptRegions } from './receipt-layout.js';

export { parseReceipt };

function openTesseract(createWorker, languages, oem, logger) {
  let timeout;
  let abandoned = false;
  return new Promise((resolve, reject) => {
    const fail = (error) => {
      abandoned = true;
      reject(new Error(String(error)));
    };
    timeout = setTimeout(() => fail('The receipt scanner took too long to start.'), 45_000);
    createWorker(languages, oem, { logger, errorHandler: fail }).then((worker) => {
      if (abandoned) void worker.terminate().catch(() => {});
      else resolve(worker);
    }, reject);
  }).finally(() => clearTimeout(timeout));
}

let paddleWorker;
let paddleIdleTimer;

function stopPaddle(worker) {
  worker.terminate();
  if (paddleWorker === worker) paddleWorker = null;
}

async function readPaddle(canvas, strategy) {
  clearTimeout(paddleIdleTimer);
  const imageSource = await new Promise((resolve, reject) => {
    canvas.toBlob((image) => image ? resolve(image) : reject(new Error('Could not prepare the receipt photo.')));
  });
  const image = await imageSource.arrayBuffer();
  paddleWorker ||= new Worker(new URL('./receipt-worker.js', import.meta.url), { type: 'module' });
  const worker = paddleWorker;
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      stopPaddle(worker);
      reject(new Error('The OCR model took too long to respond.'));
    }, 75_000);
    const fail = (error) => {
      clearTimeout(timeout);
      stopPaddle(worker);
      reject(new Error(error));
    };
    worker.onmessage = ({ data }) => {
      clearTimeout(timeout);
      if (data.error) fail(data.error);
      else resolve(data);
    };
    worker.onerror = () => fail('The OCR model could not start in this browser.');
    worker.postMessage({ image, strategy }, [image]);
  }).finally(() => {
    worker.onmessage = null;
    worker.onerror = null;
    if (paddleWorker === worker) paddleIdleTimer = setTimeout(() => stopPaddle(worker), 20_000);
  });
}

function tesseractLine({ text, bbox, confidence }) {
  if (!bbox || !text?.trim()) return null;
  return {
    text: text.trim(), confidence: confidence / 100,
    x: bbox.x0, y: bbox.y0, width: bbox.x1 - bbox.x0, height: bbox.y1 - bbox.y0,
  };
}

function tesseractLayouts(data) {
  const lines = (data.blocks || []).flatMap((block) =>
    (block.paragraphs || []).flatMap((paragraph) => paragraph.lines || [])
  );
  const native = lines.map((line) => {
    const part = tesseractLine(line);
    if (!part) return null;
    return describeReceiptRow([part]);
  }).filter(Boolean);
  const words = lines.flatMap((line) =>
    (line.words?.length ? line.words : [line]).map(tesseractLine)
  ).filter(Boolean);
  const raw = data.text.split(/\r?\n/).map((text) => ({ text, confidence: data.confidence / 100 }));
  return [native, groupReceiptSegments(words), raw];
}

function moneyInSegment(text, currency) {
  const clean = text.normalize('NFKC').replace(/^\s*(?:USD|JPY|[¥$\\])\s*/i, '')
    .replace(/\s*(?:USD|JPY|円)\s*$/i, '').replace(/\s/g, '');
  if (!/^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(clean)) return null;
  const amount = Number(clean.replace(/,/g, ''));
  return currency === 'JPY' && !Number.isInteger(amount) ? null : amount;
}

function amountCheckArea(rows, candidates, parsed, image) {
  if (!image || !parsed.currency || parsed.ambiguous) return null;
  for (const candidate of candidates) {
    if (candidate.priority < 3) continue;
    const row = rows[candidate.lineIndex];
    const segments = row?.segments || [];
    const amount = segments.find((segment) => moneyInSegment(segment.text, parsed.currency) === parsed.amount);
    const label = candidate.label?.replace(/\s/g, '').toLowerCase();
    if (!amount || !label || amount.confidence < .68 || amount.width < 9) continue;
    const anchor = segments.find((segment) => segment.x < amount.x
      && segment.text.replace(/\s/g, '').toLowerCase().includes(label));
    if (!anchor) continue;
    const margin = Math.max(4, Math.round(amount.height * .27));
    const left = Math.max(0, Math.floor(amount.x) - margin);
    const top = Math.max(0, Math.floor(amount.y) - margin);
    const right = Math.min(image.width, Math.ceil(amount.x + amount.width) + margin);
    const bottom = Math.min(image.height, Math.ceil(amount.y + amount.height) + margin);
    if (right > left && bottom > top) {
      return { image, confidence: amount.confidence, priority: candidate.priority,
        rectangle: { left, top, width: right - left, height: bottom - top } };
    }
  }
  return null;
}

async function verifyPrintedAmount(worker, mode, readings) {
  const choices = readings.filter((reading) => reading.checkArea && reading.amount != null)
    .sort((a, b) => b.checkArea.priority - a.checkArea.priority || b.checkArea.confidence - a.checkArea.confidence);
  const best = choices[0];
  if (!best || choices.some((choice) => choice.amount !== best.amount
    && choice.checkArea.priority >= best.checkArea.priority)) return;
  await worker.setParameters({ tessedit_pageseg_mode: mode });
  const { image, rectangle } = best.checkArea;
  const { data } = await worker.recognize(image, { rectangle });
  const amount = moneyInSegment(data.text.trim(), best.currency);
  if (amount !== best.amount || data.confidence < 74) return;
  readings.push({
    ...best, source: 'tesseract', pass: 'tesseract-amount', confidence: data.confidence / 100,
    totalConfidence: data.confidence / 100, checkArea: null,
    title: null, titleEvidence: null, date: null, payment: null, category: null, currency: null, currencyEvidence: null,
  });
}

function appendReading(readings, layout, confidence, source, pass, image = null) {
  const rows = layout.filter(({ text }) => text.trim());
  const text = rows.map((row) => row.text).join('\n');
  if (!text || readings.some((reading) => reading.pass === pass && reading.text === text)) return;
  const parsed = parseReceipt(text, { rows });
  const candidates = parsed.totalCandidates.filter((candidate) => candidate.priority > 0 && candidate.amount === parsed.amount);
  const matching = candidates.map(({ lineIndex }) => rows[lineIndex]?.confidence ?? confidence);
  readings.push({
    ...parsed, source, pass, confidence, text, checkArea: amountCheckArea(rows, candidates, parsed, image),
    totalConfidence: matching.length ? Math.max(...matching) : confidence,
    explicitTotal: candidates.some(({ explicit }) => explicit),
  });
}

function appendPaddle(readings, result, pass, image) {
  appendReading(readings, result.rows, result.confidence, 'paddle', pass, image);
  const segments = result.rows.flatMap((row) => row.segments || []);
  if (segments.length) appendReading(readings, groupReceiptSegments(segments), result.confidence, 'paddle', pass, image);
}

function hasReceiptDetails(result) {
  return result.totalEvidence === 'confirmed' && result.currency && result.date && result.title;
}

function receiptSignals(readings) {
  return Math.max(0, ...readings.map((reading) => (
    Number(Boolean(reading.date)) + Number(Boolean(reading.title)) + Number(Boolean(reading.payment))
    + Number(reading.totalPriority >= 2) * 2 + Number(reading.totalEvidence === 'corroborated') * 2
  )));
}

async function readWithPaddle(prepared, readings, report) {
  report(.12);
  const initial = await readPaddle(prepared.primary, 'per-box');
  appendPaddle(readings, initial, 'paddle-full', prepared.primary);
  report(.34);
  const first = combineReceiptReadings(readings);
  if (hasReceiptDetails(first)) return prepared.primary;

  let preferred = prepared.primary;
  let bestSignals = receiptSignals(readings);
  const landscape = prepared.primary.width > 1.12 * prepared.primary.height;
  if ((landscape || bestSignals < 3 || (!first.date && first.amount == null)) && prepared.fallbackCandidates) {
    let tried = 0;
    for (const { canvas, label } of prepared.fallbackCandidates()) {
      const start = readings.length;
      appendPaddle(readings, await readPaddle(canvas, 'per-box'), 'paddle-' + label, canvas);
      const signals = receiptSignals(readings.slice(start));
      if (signals > bestSignals) {
        bestSignals = signals;
        preferred = canvas;
      }
      report(.4 + .06 * tried);
      const oriented = readings.slice(start).some(({ date, totalPriority }) => date && totalPriority >= 3);
      if (++tried >= 5 || (landscape ? oriented : bestSignals >= 4)) break;
    }
  }

  const second = combineReceiptReadings(readings);
  if (hasReceiptDetails(second)) return preferred;

  const regions = [];
  for (const { canvas, offset, offsetX, scale, scaleX } of prepared.detailRegions(preferred)) {
    try {
      regions.push({ ...await readPaddle(canvas, 'per-box'), offset, offsetX, scale, scaleX });
      report(.41 + .06 * regions.length);
    } finally {
      canvas.width = 1;
      canvas.height = 1;
    }
  }
  const alternate = preferred === prepared.primary ? prepared.alternate() : preferred;
  const detail = regions.length ? mergeReceiptRegions(regions) : await readPaddle(alternate, 'per-line');
  appendPaddle(readings, detail, 'paddle-detail', regions.length ? preferred : alternate);
  return preferred;
}

async function readWithTesseract(prepared, primary, readings, currencyHint, report) {
  const { createWorker, OEM, PSM } = await import('tesseract.js');
  const language = currencyHint === 'JPY' ? ['jpn', 'eng'] : ['eng', 'jpn'];
  const worker = await openTesseract(createWorker, language, OEM.LSTM_ONLY, ({ status, progress }) => {
    if (status === 'recognizing text') report(.7 + .25 * progress);
  });
  try {
    async function read(canvas, mode, pass) {
      await worker.setParameters({ tessedit_pageseg_mode: mode, preserve_interword_spaces: '1' });
      const { data } = await worker.recognize(canvas, {}, { blocks: true, text: true });
      for (const rows of tesseractLayouts(data)) appendReading(readings, rows, data.confidence / 100, 'tesseract', pass);
    }

    if (combineReceiptReadings(readings).totalEvidence !== 'confirmed') {
      await verifyPrintedAmount(worker, PSM.SINGLE_LINE, readings).catch(() => {});
      if (hasReceiptDetails(combineReceiptReadings(readings))) return;
    }
    await read(primary, PSM.SINGLE_BLOCK, 'tesseract-full');
    const result = combineReceiptReadings(readings);
    if (!hasReceiptDetails(result)) {
      const alternate = primary === prepared.primary ? prepared.alternate() : primary;
      await read(alternate, PSM.AUTO, 'tesseract-alternate');
    }
  } finally {
    await worker.terminate().catch(() => {});
  }
}

async function recognizeReceipt(image, { currencyHint, angle, onProgress }) {
  const prepared = typeof document !== 'undefined' && image instanceof Blob
    ? await prepareReceiptPhoto(image, angle)
    : { primary: image, alternate: () => image, close: () => {} };
  const readings = [];
  let primary = prepared.primary;
  let progress = 0;
  let failure;
  const report = (next) => {
    progress = Math.max(progress, next);
    onProgress({ status: 'recognizing text', progress });
  };
  try {
    if (prepared.detailRegions && typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined') {
      try {
        primary = await readWithPaddle(prepared, readings, report);
      } catch (error) {
        failure = error;
      }
    }
    const first = combineReceiptReadings(readings);
    if (!hasReceiptDetails(first)) {
      report(.69);
      try {
        await readWithTesseract(prepared, primary, readings, first.currency || currencyHint, report);
      } catch (error) {
        failure = error;
      }
    }
    if (!readings.length && failure) throw failure;
    report(1);
    return combineReceiptReadings(readings);
  } finally {
    prepared.close();
  }
}

let scanQueue = Promise.resolve();

export function scanReceipt(image, { currencyHint, angle = 0, onProgress = () => {} } = {}) {
  const scan = scanQueue.then(() => recognizeReceipt(image, { currencyHint, angle, onProgress }));
  scanQueue = scan.catch(() => {});
  return scan;
}
