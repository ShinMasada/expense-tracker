const analysisSize = 460;

async function decodePhoto(blob) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      return { image: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    } catch {
      // The browser may support this image format through its image element only.
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return { image, width: image.naturalWidth, height: image.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

function canvasAt(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  return { canvas, context };
}

function paperBounds(photo) {
  const scale = analysisSize / Math.max(photo.width, photo.height);
  const { canvas, context } = canvasAt(photo.width * scale, photo.height * scale);
  const { width, height } = canvas;
  context.drawImage(photo.image, 0, 0, width, height);
  const pixels = context.getImageData(0, 0, width, height).data;
  const mask = new Uint8Array(width * height);
  for (let index = 0; index < mask.length; index++) {
    const color = 4 * index;
    const red = pixels[color];
    const green = pixels[color + 1];
    const blue = pixels[color + 2];
    const brightness = (red + 2 * green + blue) / 4;
    if (brightness >= 138 && green >= .78 * red && Math.max(red, green, blue) - Math.min(red, green, blue) <= 65) {
      mask[index] = 1;
    }
  }

  const queue = new Int32Array(mask.length);
  let best;
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start]) continue;
    let size = 0;
    let cursor = 0;
    let left = width;
    let right = -1;
    let top = height;
    let bottom = -1;
    const enqueue = (index) => {
      if (!mask[index]) return;
      mask[index] = 0;
      queue[size++] = index;
    };
    enqueue(start);
    while (cursor < size) {
      const index = queue[cursor++];
      const x = index % width;
      const y = Math.floor(index / width);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      if (x > 0) enqueue(index - 1);
      if (x < width - 1) enqueue(index + 1);
      if (y > 0) enqueue(index - width);
      if (y < height - 1) enqueue(index + width);
    }
    const boxWidth = right - left + 1;
    const boxHeight = bottom - top + 1;
    const density = size / (boxWidth * boxHeight);
    const longSide = Math.max(boxWidth, boxHeight);
    const shortSide = Math.min(boxWidth, boxHeight);
    if (size < mask.length * .07 || density < .5 || longSide < analysisSize * .38
      || shortSide < 35 || size <= (best?.size || 0)) continue;
    best = { left, right, top, bottom, size, indices: queue.slice(0, size) };
  }

  if (!best || (best.right - best.left > width * .92 && best.bottom - best.top > height * .92)) return null;
  const rowLeft = new Int32Array(height).fill(width);
  const rowRight = new Int32Array(height).fill(-1);
  for (const index of best.indices) {
    const x = index % width;
    const y = Math.floor(index / width);
    rowLeft[y] = Math.min(rowLeft[y], x);
    rowRight[y] = Math.max(rowRight[y], x);
  }
  const pad = Math.max(3, Math.round((best.right - best.left) * .075));
  return {
    left: Math.max(0, best.left - pad), right: Math.min(width, best.right + pad + 1),
    top: Math.max(0, best.top - pad), bottom: Math.min(height, best.bottom + pad + 1),
    analysisWidth: width, analysisHeight: height, rowLeft, rowRight,
    minPaperWidth: (best.right - best.left) * .45, pad,
  };
}

function increaseContrast(canvas, context) {
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const { data } = image;
  const histogram = new Uint32Array(256);
  for (let pixel = 0; pixel < data.length; pixel += 4) {
    const gray = Math.round(.299 * data[pixel] + .587 * data[pixel + 1] + .114 * data[pixel + 2]);
    data[pixel] = gray;
    histogram[gray]++;
  }
  function percentile(fraction) {
    let remaining = canvas.width * canvas.height * fraction;
    return histogram.findIndex((count) => (remaining -= count) <= 0);
  }
  const black = Math.min(128, Math.max(24, percentile(.035)));
  const white = Math.max(171, Math.min(246, percentile(.83)));
  const contrast = 255 / (white - black);
  for (let pixel = 0; pixel < data.length; pixel += 4) {
    const level = (data[pixel] - black) * contrast;
    data[pixel] = level;
    data[pixel + 1] = level;
    data[pixel + 2] = level;
  }
  context.putImageData(image, 0, 0);
}

function drawPhoto(photo, bounds, enhance) {
  const sourceX = bounds ? photo.width / bounds.analysisWidth : 1;
  const sourceY = bounds ? photo.height / bounds.analysisHeight : 1;
  const left = (bounds?.left || 0) * sourceX;
  const top = (bounds?.top || 0) * sourceY;
  const width = bounds ? (bounds.right - bounds.left) * sourceX : photo.width;
  const height = bounds ? (bounds.bottom - bounds.top) * sourceY : photo.height;
  const longest = Math.max(width, height);
  const scale = Math.min(Math.max(1, 1450 / longest), 3500 / longest, Math.sqrt(7_000_000 / (width * height)));
  const { canvas, context } = canvasAt(width * scale, height * scale);
  context.drawImage(photo.image, left, top, width, height, 0, 0, canvas.width, canvas.height);

  if (bounds && height > width) {
    const stepX = canvas.width / (bounds.right - bounds.left);
    const stepY = canvas.height / (bounds.bottom - bounds.top);
    context.fillStyle = '#fff';
    for (let row = bounds.top; row < bounds.bottom; row++) {
      const min = bounds.rowLeft[row];
      const max = bounds.rowRight[row];
      if (max - min < bounds.minPaperWidth) continue;
      const y = Math.floor((row - bounds.top) * stepY);
      const end = Math.floor((row + 1 - bounds.top) * stepY);
      const leftEdge = Math.max(0, Math.floor((min - bounds.left - bounds.pad / 2) * stepX));
      const rightEdge = Math.min(canvas.width, Math.ceil((max - bounds.left + 1 + bounds.pad / 2) * stepX));
      context.fillRect(0, y, leftEdge, end - y);
      context.fillRect(rightEdge, y, canvas.width - rightEdge, end - y);
    }
  }
  if (enhance) increaseContrast(canvas, context);
  return canvas;
}

export async function prepareReceiptPhoto(blob) {
  const photo = await decodePhoto(blob);
  try {
    const bounds = paperBounds(photo);
    return {
      primary: drawPhoto(photo, bounds, true),
      alternate: () => drawPhoto(photo, bounds, false),
      uncropped: bounds ? () => drawPhoto(photo, null, false) : null,
      close: photo.close,
    };
  } catch (error) {
    photo.close();
    throw error;
  }
}
