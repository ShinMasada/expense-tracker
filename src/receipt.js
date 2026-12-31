import { parseReceipt } from './receipt-parser.js';
import { prepareReceiptPhoto } from './receipt-image.js';
import { combineReceiptReadings } from './receipt-consensus.js';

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

function openPaddle() {
  const worker = new Worker(new URL('./receipt-worker.js', import.meta.url), { type: 'module' });
  return {
    async read(canvas, strategy) {
      const blob = await new Promise((resolve, reject) => {
        canvas.toBlob((image) => image ? resolve(image) : reject(new Error('Could not prepare the receipt photo.')));
      });
      const image = await blob.arrayBuffer();
      return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
          worker.terminate();
          reject(new Error('The OCR model took too long to respond.'));
        }, 75_000);
        worker.onmessage = ({ data }) => {
          clearTimeout(timeout);
          if (data.error) reject(new Error(data.error));
          else resolve(data);
        };
        worker.onerror = () => {
          clearTimeout(timeout);
          reject(new Error('The OCR model could not start in this browser.'));
        };
        worker.postMessage({ image, strategy }, [image]);
      });
    },
    close: () => worker.terminate(),
  };
}

function tesseractRows(blocks) {
  const lines = (blocks || []).flatMap((block) =>
    (block.paragraphs || []).flatMap((paragraph) => paragraph.lines || [])
  ).filter((line) => line.text?.trim() && line.bbox)
    .map(({ text, bbox, confidence }) => ({
      text: text.trim(), confidence: confidence / 100,
      left: bbox.x0, height: bbox.y1 - bbox.y0, center: (bbox.y0 + bbox.y1) / 2,
    })).sort((a, b) => a.center - b.center);
  const rows = [];
  for (const line of lines) {
    const last = rows.at(-1);
    if (last && Math.abs(line.center - last[0].center) <= Math.min(line.height, last[0].height) * .42) {
      last.push(line);
    } else {
      rows.push([line]);
    }
  }
  return rows.map((parts) => ({
    text: parts.sort((a, b) => a.left - b.left).map((line) => line.text).join(' '),
    confidence: Math.min(...parts.map((line) => line.confidence)),
  }));
}

function parseRows(rows, confidence, source, pass) {
  const nonempty = rows.filter(({ text }) => text.trim());
  const parsed = parseReceipt(nonempty.map(({ text }) => text).join('\n'));
  const candidates = parsed.totalCandidates.filter((candidate) => candidate.amount === parsed.amount);
  const matching = candidates.map(({ lineIndex }) => nonempty[lineIndex]?.confidence ?? confidence);
  return {
    ...parsed, source, pass, confidence,
    totalConfidence: matching.length ? Math.max(...matching) : confidence,
    explicitTotal: candidates.some(({ explicit }) => explicit),
  };
}

function mergeRegions(regions) {
  const positioned = regions.flatMap(({ rows, offset, scale }) => rows.map((row) => ({
    ...row, y: offset + row.y / scale, height: row.height / scale,
  }))).sort((a, b) => a.y - b.y);
  const rows = [];
  for (const row of positioned) {
    const previous = rows.at(-1);
    if (!previous || row.y - previous.y > .56 * Math.min(row.height, previous.height)) {
      rows.push(row);
      continue;
    }
    // One printed line must not count as two amounts when crops overlap.
    const score = (item) => item.confidence + Math.min(.12, item.text.length * .003);
    if (score(row) > score(previous)) rows[rows.length - 1] = row;
  }
  const confidence = regions.reduce((sum, item) => sum + item.confidence, 0) / regions.length;
  return { rows, confidence };
}

function hasReceiptDetails(result) {
  return result.amount != null && result.currency && result.date && result.title;
}

async function readWithPaddle(prepared, readings, report) {
  const engine = openPaddle();
  try {
    report(.12);
    const initial = await engine.read(prepared.primary, 'per-line');
    readings.push(parseRows(initial.rows, initial.confidence, 'paddle', 'paddle-full'));
    report(.38);
    const first = combineReceiptReadings(readings);
    if (hasReceiptDetails(first) && first.totalEvidence === 'confirmed' && first.payment && first.category) return;

    const regional = [];
    for (const { canvas, offset, scale } of prepared.detailRegions()) {
      try {
        regional.push({ ...await engine.read(canvas, 'per-box'), offset, scale });
        report(.41 + .06 * regional.length);
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }
    }
    const alternate = regional.length ? mergeRegions(regional) : await engine.read(prepared.alternate(), 'per-box');
    readings.push(parseRows(alternate.rows, alternate.confidence, 'paddle', 'paddle-detail'));
  } finally {
    engine.close();
  }
}

async function readWithTesseract(prepared, readings, currencyHint, report) {
  const { createWorker, OEM, PSM } = await import('tesseract.js');
  const language = currencyHint === 'JPY' ? ['jpn', 'eng'] : ['eng', 'jpn'];
  const worker = await openTesseract(createWorker, language, OEM.LSTM_ONLY, ({ status, progress }) => {
    if (status === 'recognizing text') report(.7 + .25 * progress);
  });
  try {
    async function read(canvas, mode, pass) {
      await worker.setParameters({ tessedit_pageseg_mode: mode, preserve_interword_spaces: '1' });
      const { data } = await worker.recognize(canvas, {}, { blocks: true, text: true });
      const rows = tesseractRows(data.blocks);
      const confidence = data.confidence / 100;
      if (rows.length) readings.push(parseRows(rows, confidence, 'tesseract', pass));
      const raw = data.text.split(/\r?\n/).map((text) => ({ text, confidence }));
      readings.push(parseRows(raw, confidence, 'tesseract', pass));
    }

    await read(prepared.primary, PSM.SINGLE_BLOCK, 'tesseract-full');
    const result = combineReceiptReadings(readings);
    if (!hasReceiptDetails(result) || result.totalEvidence !== 'confirmed') {
      await read(prepared.uncropped?.() || prepared.alternate(), PSM.AUTO, 'tesseract-alternate');
    }
  } finally {
    await worker.terminate().catch(() => {});
  }
}

async function recognizeReceipt(image, { currencyHint, onProgress }) {
  const prepared = typeof document !== 'undefined' && image instanceof Blob
    ? await prepareReceiptPhoto(image)
    : { primary: image, alternate: () => image, close: () => {} };
  const readings = [];
  let progress = 0;
  let failure;
  const report = (next) => {
    progress = Math.max(progress, next);
    onProgress({ status: 'recognizing text', progress });
  };
  try {
    if (prepared.detailRegions && typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined') {
      try {
        await readWithPaddle(prepared, readings, report);
      } catch (error) {
        failure = error;
      }
    }
    const first = combineReceiptReadings(readings);
    if (!hasReceiptDetails(first) || first.totalEvidence !== 'confirmed') {
      report(.69);
      try {
        await readWithTesseract(prepared, readings, first.currency || currencyHint, report);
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

export function scanReceipt(image, { currencyHint, onProgress = () => {} } = {}) {
  const scan = scanQueue.then(() => recognizeReceipt(image, { currencyHint, onProgress }));
  scanQueue = scan.catch(() => {});
  return scan;
}
