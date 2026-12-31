import { parseReceipt } from './receipt-parser.js';
import { prepareReceiptPhoto } from './receipt-image.js';

export { parseReceipt };

function openWorker(createWorker, languages, oem, logger) {
  let timeout;
  let abandoned = false;
  return new Promise((resolve, reject) => {
    const fail = (error) => {
      abandoned = true;
      reject(new Error(String(error)));
    };
    timeout = setTimeout(() => fail('The receipt scanner took too long to start.'), 60_000);

    createWorker(languages, oem, { logger, errorHandler: fail }).then((worker) => {
      if (abandoned) void worker.terminate().catch(() => {});
      else resolve(worker);
    }, reject);
  }).finally(() => clearTimeout(timeout));
}

function textInReadingOrder(blocks) {
  const lines = (blocks || []).flatMap((block) =>
    (block.paragraphs || []).flatMap((paragraph) => paragraph.lines || [])
  ).filter((line) => line.text?.trim() && line.bbox)
    .map(({ text, bbox }) => ({
      text: text.trim(),
      left: bbox.x0,
      height: bbox.y1 - bbox.y0,
      center: (bbox.y0 + bbox.y1) / 2,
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
  return rows.map((parts) => parts.sort((a, b) => a.left - b.left).map((line) => line.text).join(' ')).join('\n');
}

function combineReadings(readings) {
  const ranked = [...readings].sort((a, b) => {
    const details = (result) => ['date', 'currency', 'title', 'category', 'payment']
      .filter((key) => result[key] != null).length;
    return (b.totalPriority || 0) - (a.totalPriority || 0) || details(b) - details(a)
      || (b.confidence || 0) - (a.confidence || 0);
  });
  const totals = ranked.filter((result) => result.amount != null || result.ambiguous);
  const priority = totals[0]?.totalPriority ?? 0;
  const strongest = totals.filter((result) => (result.totalPriority ?? 0) === priority);
  const amounts = new Set(strongest.map((result) => result.amount).filter((amount) => amount != null));
  const currencies = new Set(strongest.map((result) => result.currency).filter(Boolean));
  const ambiguous = amounts.size > 1 || currencies.size > 1 || strongest.some((result) => result.ambiguous);
  const amount = ambiguous ? null : [...amounts][0] ?? null;
  const currency = currencies.size > 1 ? null : [...currencies][0] ?? ranked.find((result) => result.currency)?.currency ?? null;
  const sources = currency ? ranked.filter((result) => result.currency == null || result.currency === currency) : ranked;
  const first = (key) => sources.find((result) => result[key])?.[key] ?? null;
  const singleValue = (key) => {
    const values = new Set(sources.map((result) => result[key]).filter(Boolean));
    return values.size === 1 ? [...values][0] : null;
  };
  return {
    amount, currency, ambiguous, date: singleValue('date'), title: first('title'),
    payment: singleValue('payment'), category: singleValue('category'),
    confidence: ranked[0].confidence, text: ranked[0].text,
  };
}

async function recognizeReceipt(image, { currencyHint, onProgress }) {
  const prepared = typeof document !== 'undefined' && image instanceof Blob
    ? await prepareReceiptPhoto(image) : { primary: image, alternate: () => image, close: () => {} };
  let worker;
  let completed = false;
  let phase = 0;
  try {
    const { createWorker, OEM, PSM } = await import('tesseract.js');
    const japaneseFirst = ['jpn', 'eng'];
    const englishFirst = ['eng', 'jpn'];
    const languages = currencyHint === 'JPY' ? japaneseFirst : englishFirst;
    const logger = (event) => {
      if (event.status !== 'recognizing text') onProgress(event);
      else onProgress({ ...event, progress: [0, .55, .84][phase] + event.progress * [.55, .29, .15][phase] });
    };
    worker = await openWorker(createWorker, languages, OEM.LSTM_ONLY, logger);

    const readings = [];
    async function read(input, mode) {
      await worker.setParameters({ tessedit_pageseg_mode: mode, preserve_interword_spaces: '1' });
      const { data } = await worker.recognize(input, {}, { blocks: true, text: true });
      const layoutText = textInReadingOrder(data.blocks);
      for (const text of new Set([data.text || '', layoutText || data.text || ''])) {
        readings.push({ ...parseReceipt(text), confidence: data.confidence });
      }
      return combineReadings(readings);
    }

    let result = await read(prepared.primary, PSM.SINGLE_BLOCK);
    const complete = result.amount != null && result.currency && result.date && result.title
      && result.payment && (result.currency !== 'JPY' || result.category) && result.confidence >= 75;
    if (!complete) {
      try {
        phase = 1;
        const alternateLanguages = result.currency === 'USD' ? englishFirst : japaneseFirst;
        if (alternateLanguages !== languages) await worker.reinitialize(alternateLanguages, OEM.LSTM_ONLY);
        result = await read(prepared.alternate(), PSM.AUTO);
        if (!result.ambiguous && (result.amount == null || !result.currency) && prepared.uncropped) {
          phase = 2;
          result = await read(prepared.uncropped(), PSM.SPARSE_TEXT);
        }
      } catch (error) {
        if (result.amount == null && !result.title && !result.date) throw error;
      }
    }
    completed = true;
    onProgress({ status: 'recognizing text', progress: 1 });
    return result;
  } finally {
    prepared.close();
    if (worker) {
      await worker.terminate().catch((error) => {
        if (!completed) console.warn('Could not close the receipt scanner.', error);
      });
    }
  }
}

let scanQueue = Promise.resolve();

export function scanReceipt(image, { currencyHint, onProgress = () => {} } = {}) {
  const scan = scanQueue.then(() => recognizeReceipt(image, { currencyHint, onProgress }));
  scanQueue = scan.catch(() => {});
  return scan;
}
