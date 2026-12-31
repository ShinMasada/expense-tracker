import { PaddleOcrService, V6_SMALL_MODEL } from 'ppu-paddle-ocr/web';
import { describeReceiptRow } from './receipt-layout.js';

const revision = 'b703cc4d45acb2fd6efa0f1de1abc2c6d2938730';
const model = Object.fromEntries(Object.entries(V6_SMALL_MODEL).map(([key, url]) => [
  key, url.replace('/resolve/main/', '/resolve/' + revision + '/'),
]));
const service = new PaddleOcrService({
  model,
  session: { executionProviders: ['wasm'] },
  detection: { maxSideLength: 1850 },
  recognition: { minimumConfidence: .51, maxCropSourceSideLength: 3200, recBatchSize: 4, spaceRecovery: true },
  processing: { engine: 'canvas-native' },
});

let ready;
self.onmessage = async ({ data }) => {
  try {
    ready ||= service.initialize();
    await ready;
    const result = await service.recognize(data.image, { strategy: data.strategy, noCache: true });
    const rows = result.lines.map((line) =>
      describeReceiptRow(line.map(({ text, box, confidence }) => ({ text, confidence, ...box })))
    ).filter(Boolean);
    self.postMessage({ rows, confidence: result.confidence });
  } catch (failure) {
    self.postMessage({ error: failure.message || 'The receipt model could not read the photo.' });
  }
};
