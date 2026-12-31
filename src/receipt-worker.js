import { PaddleOcrService, V6_SMALL_MODEL } from 'ppu-paddle-ocr/web';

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
    const rows = result.lines.map((line) => ({
      text: line.map((item) => item.text).join(' ').trim(),
      confidence: Math.min(...line.map((item) => item.confidence)),
      y: line.reduce((sum, { box }) => sum + box.y + box.height / 2, 0) / line.length,
      height: Math.max(...line.map(({ box }) => box.height)),
    })).filter((row) => row.text);
    self.postMessage({ rows, confidence: result.confidence });
  } catch (failure) {
    self.postMessage({ error: failure.message || 'The receipt model could not read the photo.' });
  }
};
