const analysisSize = 560;
const maxScanEdge = 3800;
const maxScanPixels = 5_000_000;

async function decodePhoto(blob) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      return { image: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    } catch {
      // Some browsers support extra photo formats through the image element.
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

function median(values) {
  return values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
}

function fitEdge(edges, start, end, extent) {
  const samples = [];
  const step = Math.max(1, Math.ceil((end - start) / 32));
  for (let at = Math.max(0, Math.ceil(start)); at < Math.min(edges.length, end); at += step) {
    if (edges[at] >= 0 && edges[at] < extent) samples.push([at, edges[at]]);
  }
  if (samples.length < 8) return null;

  const slopes = [];
  for (let first = 0; first < samples.length; first++) {
    const [x0, y0] = samples[first];
    for (let second = first + 3; second < samples.length; second++) {
      const [x1, y1] = samples[second];
      slopes.push((y1 - y0) / (x1 - x0));
    }
  }
  const slope = median(slopes);
  const offset = median(samples.map(([x, y]) => y - slope * x));
  const tolerance = Math.max(4, extent * .023);
  const inliers = samples.filter(([x, y]) => Math.abs(y - (slope * x + offset)) <= tolerance);
  return Math.abs(slope) <= .72 && inliers.length >= samples.length * .7 ? { slope, offset } : null;
}

function orientedComponent(bounds, width, height) {
  const points = bounds.indices;
  let sumX = 0;
  let sumY = 0;
  let sumXX = 0;
  let sumYY = 0;
  let sumXY = 0;
  for (const index of points) {
    const x = index % width;
    const y = Math.floor(index / width);
    sumX += x;
    sumY += y;
    sumXX += x * x;
    sumYY += y * y;
    sumXY += x * y;
  }
  const xx = sumXX - sumX * sumX / points.length;
  const yy = sumYY - sumY * sumY / points.length;
  const xy = sumXY - sumX * sumY / points.length;
  const spread = Math.hypot(xx - yy, 2 * xy);
  if (spread < (xx + yy) * .43) return null;
  const axis = Math.atan2(2 * xy, xx - yy) / 2;
  const rotation = axis >= 0 ? Math.PI / 2 - axis : -Math.PI / 2 - axis;
  if (Math.abs(rotation) < .145) return null;

  // Fit edges in the paper's axes and map the corners back to the original photo.
  // This avoids an intermediate resample before the perspective correction.
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const extent = Math.ceil(Math.hypot(width, height)) * 2;
  const origin = extent / 2;
  const indices = new Int32Array(points.length);
  let top = extent;
  let left = extent;
  let right = -1;
  let bottom = -1;
  for (let i = 0; i < points.length; i++) {
    const x = points[i] % width;
    const y = Math.floor(points[i] / width);
    const px = Math.round(cos * x - sin * y + origin);
    const py = Math.round(sin * x + cos * y + origin);
    indices[i] = py * extent + px;
    left = Math.min(left, px);
    right = Math.max(right, px);
    top = Math.min(top, py);
    bottom = Math.max(bottom, py);
  }
  // Sparse light areas can be glare or tabletop features, not a tilted receipt.
  if (points.length / ((right - left + 1) * (bottom - top + 1)) < .57) return null;
  const input = { left, right, top, bottom, indices };
  const fromPaper = ([x, y]) => [
    Math.max(0, Math.min(width - 1, cos * (x - origin) + sin * (y - origin))),
    Math.max(0, Math.min(height - 1, -sin * (x - origin) + cos * (y - origin))),
  ];
  const { corners } = findOutline(input, extent, extent);
  return { rotation: rotation * 180 / Math.PI, corners: corners?.map(fromPaper) };
}

function findOutline(bounds, width, height) {
  const boxWidth = bounds.right - bounds.left + 1;
  const boxHeight = bounds.bottom - bounds.top + 1;
  if (boxHeight < .85 * boxWidth) return {};

  const leftAtRow = new Int32Array(height).fill(width);
  const rightAtRow = new Int32Array(height).fill(-1);
  const topAtColumn = new Int32Array(width).fill(height);
  const bottomAtColumn = new Int32Array(width).fill(-1);
  for (const index of bounds.indices) {
    const x = index % width;
    const y = Math.floor(index / width);
    leftAtRow[y] = Math.min(leftAtRow[y], x);
    rightAtRow[y] = Math.max(rightAtRow[y], x);
    topAtColumn[x] = Math.min(topAtColumn[x], y);
    bottomAtColumn[x] = Math.max(bottomAtColumn[x], y);
  }

  // Fitting the long edges through the central rows rejects torn ends and isolated glare.
  const start = bounds.top + boxHeight * .12;
  const end = bounds.bottom - boxHeight * .12;
  const left = fitEdge(leftAtRow, start, end, width);
  const right = fitEdge(rightAtRow, start, end, width);
  if (!left || !right) return {};

  const sides = { left, right, top: bounds.top, bottom: bounds.bottom };
  if (boxHeight < 1.05 * boxWidth) return { sides };

  function endEdge(edge, y) {
    const from = left.offset + left.slope * y;
    const to = right.offset + right.slope * y;
    const inset = (to - from) * .16;
    return fitEdge(edge, from + inset, to - inset, height) || { slope: 0, offset: y };
  }
  const top = endEdge(topAtColumn, bounds.top);
  const bottom = endEdge(bottomAtColumn, bounds.bottom);
  function intersect(side, endLine) {
    const y = (endLine.offset + endLine.slope * side.offset) / (1 - endLine.slope * side.slope);
    const x = side.offset + side.slope * y;
    const padding = Math.max(5, boxWidth * .12);
    if (x < bounds.left - padding || x > bounds.right + padding
      || y < bounds.top - padding || y > bounds.bottom + padding) return null;
    return [Math.max(0, Math.min(width - 1, x)), Math.max(0, Math.min(height - 1, y))];
  }
  const corners = [intersect(left, top), intersect(right, top), intersect(left, bottom), intersect(right, bottom)];
  if (corners.some((point) => !point)) return { sides };
  const [tl, tr, bl, br] = corners;
  if (tr[0] - tl[0] < boxWidth * .42 || br[0] - bl[0] < boxWidth * .42
      || bl[1] - tl[1] < boxHeight * .75 || br[1] - tr[1] < boxHeight * .75) return { sides };
  return { sides, corners };
}


function paperBounds(photo, minimum = 125) {
  const scale = analysisSize / Math.max(photo.width, photo.height);
  const { canvas, context } = canvasAt(photo.width * scale, photo.height * scale);
  const { width, height } = canvas;
  context.drawImage(photo.image, 0, 0, width, height);
  const pixels = context.getImageData(0, 0, width, height).data;
  const mask = new Uint8Array(width * height);
  for (let index = 0; index < mask.length; index++) {
    const color = index * 4;
    const red = pixels[color];
    const green = pixels[color + 1];
    const blue = pixels[color + 2];
    const brightness = (red + 2 * green + blue) / 4;
    if (brightness >= minimum && green >= .83 * red && blue >= .7 * red
      && Math.max(red, green, blue) - Math.min(red, green, blue) <= 65) mask[index] = 1;
  }

  const queue = new Int32Array(mask.length);
  let best;
  let size = 0;
  const enqueue = (index) => {
    if (!mask[index]) return;
    mask[index] = 0;
    queue[size++] = index;
  };
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start]) continue;
    size = 0;
    let cursor = 0;
    let left = width;
    let right = -1;
    let top = height;
    let bottom = -1;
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
    if (size < mask.length * .05 || density < .22 || Math.max(boxWidth, boxHeight) < analysisSize * .32
      || Math.min(boxWidth, boxHeight) < 32 || size <= (best?.size || 0)) continue;
    const candidate = { left, right, top, bottom, size, indices: queue.slice(0, size) };
    if (density < .49 || size < mask.length * .065) {
      const oriented = orientedComponent(candidate, width, height);
      if (!oriented?.corners) continue;
      candidate.oriented = oriented;
    }
    best = candidate;
  }

  if (!best) return minimum === 125 ? paperBounds(photo, 101) : null;
  if (best.right - best.left > width * .95 && best.bottom - best.top > height * .95 && !best.oriented) return null;
  const oriented = best.oriented || orientedComponent(best, width, height);
  const outline = findOutline(best, width, height);
  const corners = oriented ? oriented.corners : outline.corners;
  if (minimum < 125 && !corners) return null;
  const pad = Math.max(6, Math.round(Math.min(best.right - best.left, best.bottom - best.top) * .075));
  return {
    left: Math.max(0, best.left - pad), right: Math.min(width, best.right + pad + 1),
    top: Math.max(0, best.top - pad), bottom: Math.min(height, best.bottom + pad + 1),
    analysisWidth: width, analysisHeight: height, corners,
    sides: oriented ? null : outline.sides,
    rotation: oriented?.rotation || 0,
  };
}

function scanScale(width, height, minEdge = 1750) {
  const longest = Math.max(width, height);
  return Math.min(Math.max(1, minEdge / longest), maxScanEdge / longest, Math.sqrt(maxScanPixels / (width * height)));
}

function drawPhoto(photo, bounds) {
  const scaleX = bounds ? photo.width / bounds.analysisWidth : 1;
  const scaleY = bounds ? photo.height / bounds.analysisHeight : 1;
  const left = (bounds?.left || 0) * scaleX;
  const top = (bounds?.top || 0) * scaleY;
  const width = bounds ? (bounds.right - bounds.left) * scaleX : photo.width;
  const height = bounds ? (bounds.bottom - bounds.top) * scaleY : photo.height;
  const scale = scanScale(width, height);
  const { canvas, context } = canvasAt(width * scale, height * scale);
  context.drawImage(photo.image, left, top, width, height, 0, 0, canvas.width, canvas.height);
  return { canvas, context, left, top, width, height };
}

function maskExterior(source, bounds) {
  const { canvas, context } = source;
  const { sides } = bounds;
  const across = canvas.width / (bounds.right - bounds.left);
  const down = canvas.height / (bounds.bottom - bounds.top);
  const inset = Math.max(6, canvas.width * .035);
  // Retain a guard band around the fitted lines. Samples near the ends are
  // deliberately left in place when a fold or curl makes the edges diverge.
  const guard = (sides.bottom - sides.top) * .06;
  for (let y = 0; y < canvas.height; y++) {
    const row = y / down + bounds.top;
    if (row < sides.top + guard || row > sides.bottom - guard) continue;
    const left = (sides.left.offset + sides.left.slope * row - bounds.left) * across;
    const right = (sides.right.offset + sides.right.slope * row - bounds.left) * across;
    if (right - left < canvas.width * .45) continue;
    context.fillRect(0, y, Math.max(0, left - inset), 1);
    const end = Math.min(canvas.width, right + inset);
    context.fillRect(end, y, canvas.width - end, 1);
  }
}

function warpPaper(source, bounds, photo) {
  const corners = bounds.corners.map(([x, y]) => [
    (x * photo.width / bounds.analysisWidth - source.left) * source.canvas.width / source.width,
    (y * photo.height / bounds.analysisHeight - source.top) * source.canvas.height / source.height,
  ]);
  // Keep text that touches an estimated edge of the white paper component.
  const center = corners.reduce(([x, y], [cx, cy]) => [x + cx / 4, y + cy / 4], [0, 0]);
  const [tl, tr, bl, br] = corners.map(([x, y]) => [
    x + (x - center[0]) * .025, y + (y - center[1]) * .015,
  ]);
  const distance = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const width = (distance(tl, tr) + distance(bl, br)) / 2;
  const height = (distance(tl, bl) + distance(tr, br)) / 2;
  const scale = scanScale(width, height);
  const margin = Math.max(12, Math.round(width * scale * .025));
  const target = canvasAt(width * scale + margin * 2, height * scale + margin * 2);
  const innerWidth = target.canvas.width - margin * 2;
  const innerHeight = target.canvas.height - margin * 2;

  // Inverse projective mapping from the straight page to the photographed paper corners.
  const [ax, ay] = tl;
  const [bx, by] = tr;
  const [cx, cy] = bl;
  const [dx, dy] = br;
  const determinant = (bx - dx) * (cy - dy) - (cx - dx) * (by - dy);
  if (Math.abs(determinant) < 1) return null;
  const skewX = ax - bx - cx + dx;
  const skewY = ay - by - cy + dy;
  const uWeight = (skewX * (cy - dy) - (cx - dx) * skewY) / determinant;
  const vWeight = ((bx - dx) * skewY - skewX * (by - dy)) / determinant;
  const ux = bx * (1 + uWeight) - ax;
  const uy = by * (1 + uWeight) - ay;
  const vx = cx * (1 + vWeight) - ax;
  const vy = cy * (1 + vWeight) - ay;

  const { width: sourceWidth, height: sourceHeight } = source.canvas;
  const input = source.context.getImageData(0, 0, sourceWidth, sourceHeight).data;
  const output = target.context.getImageData(0, 0, target.canvas.width, target.canvas.height);
  const { data } = output;
  for (let y = 0; y < innerHeight; y++) {
    const v = y / (innerHeight - 1);
    const rowX = ax + vx * v;
    const rowY = ay + vy * v;
    const rowWeight = 1 + vWeight * v;
    for (let x = 0; x < innerWidth; x++) {
      const u = x / (innerWidth - 1);
      const weight = rowWeight + uWeight * u;
      const sx = (rowX + ux * u) / weight;
      const sy = (rowY + uy * u) / weight;
      if (sx < 0 || sy < 0 || sx >= sourceWidth - 1 || sy >= sourceHeight - 1) continue;
      const ix = Math.floor(sx);
      const iy = Math.floor(sy);
      const fx = sx - ix;
      const fy = sy - iy;
      const top = (iy * sourceWidth + ix) * 4;
      const bottom = top + sourceWidth * 4;
      const out = ((y + margin) * target.canvas.width + x + margin) * 4;
      for (let channel = 0; channel < 3; channel++) {
        const color = top + channel;
        const next = bottom + channel;
        const topValue = input[color] + (input[color + 4] - input[color]) * fx;
        const bottomValue = input[next] + (input[next + 4] - input[next]) * fx;
        data[out + channel] = topValue + (bottomValue - topValue) * fy;
      }
    }
  }
  target.context.putImageData(output, 0, 0);
  return { ...target, margin };
}

function percentile(histogram, fraction, count) {
  let remaining = count * fraction;
  return histogram.findIndex((size) => (remaining -= size) <= 0);
}

function enhancePhoto(source, flattenLighting) {
  const { width, height } = source.canvas;
  const output = canvasAt(width, height);
  const image = source.context.getImageData(0, 0, width, height);
  const { data } = image;
  const histogram = new Uint32Array(256);
  for (let pixel = 0; pixel < data.length; pixel += 4) {
    const gray = Math.round(.299 * data[pixel] + .587 * data[pixel + 1] + .114 * data[pixel + 2]);
    data[pixel] = gray;
    histogram[gray]++;
  }
  const black = Math.min(93, Math.max(18, percentile(histogram, .035, width * height)));
  const white = Math.max(169, Math.min(247, percentile(histogram, .8, width * height)));

  // Estimate paper brightness by region so folds, uneven light, and glare do not set
  // the contrast for the entire page. Limit the correction to preserve faint thermal print.
  const tileSize = Math.max(34, Math.round(Math.min(width, height) / 12));
  const across = flattenLighting ? Math.ceil(width / tileSize) : 1;
  const down = flattenLighting ? Math.ceil(height / tileSize) : 1;
  const tones = new Uint8Array(across * down).fill(white);
  const local = new Uint32Array(256);
  if (flattenLighting) {
    const margin = source.margin || 0;
    for (let row = 0; row < down; row++) {
      for (let column = 0; column < across; column++) {
        let count = 0;
        local.fill(0);
        for (let y = Math.max(margin, row * tileSize); y < Math.min(height - margin, (row + 1) * tileSize); y += 3) {
          for (let x = Math.max(margin, column * tileSize); x < Math.min(width - margin, (column + 1) * tileSize); x += 3) {
            local[data[(y * width + x) * 4]]++;
            count++;
          }
        }
        if (count) tones[row * across + column] = Math.max(white * .68, percentile(local, .79, count));
      }
    }
  }
  const tileX = new Float32Array(width);
  for (let x = 0; x < width; x++) tileX[x] = Math.max(0, Math.min(across - 1, x / tileSize - .5));
  for (let y = 0; y < height; y++) {
    const tileY = Math.max(0, Math.min(down - 1, y / tileSize - .5));
    const row = Math.floor(tileY);
    const nextRow = Math.min(down - 1, row + 1);
    const fy = tileY - row;
    for (let x = 0; x < width; x++) {
      const column = Math.floor(tileX[x]);
      const nextColumn = Math.min(across - 1, column + 1);
      const fx = tileX[x] - column;
      const top = tones[row * across + column] * (1 - fx) + tones[row * across + nextColumn] * fx;
      const bottom = tones[nextRow * across + column] * (1 - fx) + tones[nextRow * across + nextColumn] * fx;
      const paperTone = top * (1 - fy) + bottom * fy;
      const offset = black * paperTone / white;
      const pixel = (y * width + x) * 4;
      const level = (data[pixel] - offset) * 255 / Math.max(90, paperTone - offset);
      data[pixel] = level;
      data[pixel + 1] = level;
      data[pixel + 2] = level;
    }
  }
  output.context.putImageData(image, 0, 0);
  return output.canvas;
}


function sampleInkSlope(image, [x, y, fractionX, fractionY], minGain, limit = 7.5) {
  const sourceWidth = image.width * fractionX;
  const sourceHeight = image.height * fractionY;
  const previewScale = Math.min(1, 1180 / Math.max(sourceWidth, sourceHeight));
  const { canvas, context } = canvasAt(sourceWidth * previewScale, sourceHeight * previewScale);
  const { width, height } = canvas;
  if (width < 150 || height < 150) return 0;
  context.drawImage(image, x * image.width, y * image.height, sourceWidth, sourceHeight, 0, 0, width, height);
  const pixels = context.getImageData(0, 0, width, height).data;
  const left = Math.ceil(width * .045);
  const right = Math.floor(width * .955);
  const top = Math.max(2, Math.ceil(height * .055));
  const bottom = Math.min(height - 2, Math.floor(height * .88));
  const ink = [];
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x += 2) {
      const index = (y * width + x) * 4;
      const above = pixels[index - 2 * width * 4];
      const below = pixels[index + 2 * width * 4];
      const contrast = Math.abs(above - below);
      if (contrast >= 72 && Math.min(above, below) <= 164 && Math.max(above, below) >= 186) {
        ink.push(x - width / 2, y, Math.min(1, (contrast - 51) / 92));
      }
    }
  }
  if (ink.length < 600) return 0;

  // Correctly aligned dark letter edges converge into tighter horizontal bands.
  const padding = Math.ceil(Math.tan((limit + 1) * Math.PI / 180) * width / 2) + 3;
  const profile = new Float32Array(height + padding * 2);
  function score(angle) {
    profile.fill(0);
    const slope = Math.tan(angle * Math.PI / 180);
    for (let index = 0; index < ink.length; index += 3) {
      const row = ink[index + 1] - ink[index] * slope + padding;
      const floor = Math.floor(row);
      const blend = row - floor;
      profile[floor] += (1 - blend) * ink[index + 2];
      profile[floor + 1] += blend * ink[index + 2];
    }
    let concentration = 0;
    for (let index = 1; index < profile.length - 1; index++) {
      const band = profile[index - 1] + profile[index] * 2 + profile[index + 1];
      concentration += band * band;
    }
    return concentration;
  }

  const baseline = score(0);
  let best = { angle: 0, score: baseline };
  function check(angle) {
    const value = score(angle);
    if (value > best.score) best = { angle, score: value };
  }
  const stepSize = limit > 10 ? 1.5 : .5;
  for (let angle = -limit; angle <= limit; angle += stepSize) check(angle);
  const coarseAngle = best.angle;
  for (let step = -Math.ceil(stepSize * 6); step <= Math.ceil(stepSize * 6); step++) {
    check(coarseAngle + step * .1);
  }

  return Math.abs(best.angle) >= .55 && Math.abs(best.angle) < limit && best.score > baseline * (1 + minGain)
    ? Math.round(best.angle * 10) / 10 : 0;
}

function measureInkSlope(image) {
  // The upper and middle text are often sharper than the curved tail of the
  // receipt. Agreement between the zones can outrank texture outside the paper.
  const upper = sampleInkSlope(image, [.12, 0, .76, .56], .065);
  const middle = sampleInkSlope(image, [.18, .18, .66, .4], .065);
  if (upper && middle && Math.abs(upper - middle) <= .9) {
    return Math.round((upper + middle) * 5) / 10;
  }
  return sampleInkSlope(image, [0, 0, 1, 1], .03);
}

function rotateCanvas(image, angle, background = null) {
  const radians = angle * Math.PI / 180;
  const sin = Math.abs(Math.sin(radians));
  const cos = Math.abs(Math.cos(radians));
  const width = image.width * cos + image.height * sin;
  const height = image.width * sin + image.height * cos;
  const scale = scanScale(width, height, 0);
  const { canvas, context } = canvasAt(width * scale, height * scale);
  if (background) {
    context.fillStyle = background;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate(radians);
  context.scale(scale, scale);
  context.drawImage(image, -image.width / 2, -image.height / 2);
  return canvas;
}

function releaseCanvas(canvas) {
  canvas.width = 1;
  canvas.height = 1;
}

function rotateInPlace(image, angle) {
  const rotated = rotateCanvas(image, angle);
  releaseCanvas(image);
  return rotated;
}

function emphasizeInk(primary) {
  const { canvas, context } = canvasAt(primary.width, primary.height);
  context.drawImage(primary, 0, 0);
  const frame = context.getImageData(0, 0, canvas.width, canvas.height);
  for (let pixel = 0; pixel < frame.data.length; pixel += 4) {
    // Lower the paper-white point to clear residual shadows, without making a
    // hard black/white decision that would erase thin thermal strokes.
    const tone = (frame.data[pixel] - 27) * (255 / 202);
    frame.data[pixel] = tone;
    frame.data[pixel + 1] = tone;
    frame.data[pixel + 2] = tone;
  }
  context.putImageData(frame, 0, 0);
  return canvas;
}

function* fallbackCrops(primary, photo, uncropped) {
  const center = sampleInkSlope(primary, [.18, .17, .64, .65], .09, 51);
  const upper = sampleInkSlope(primary, [.15, .06, .7, .61], .09, 51);
  if (Math.abs(center) >= 9 && Math.abs(center - upper) <= 3) {
    yield { canvas: rotateCanvas(primary, -(center + upper) / 2), label: 'oblique' };
  }
  if (primary.width > primary.height * 1.12) {
    yield { canvas: rotateCanvas(primary, 90), label: 'sideways' };
    yield { canvas: rotateCanvas(primary, 270), label: 'sideways-opposite' };
  }
  yield { canvas: rotateCanvas(primary, 180), label: 'upside-down' };
  const frame = drawPhoto(photo, null).canvas;
  try {
    const angles = center < 0 ? [45, -45] : [-45, 45];
    for (const angle of angles) {
      const turned = rotateCanvas(frame, angle, '#303030');
      try {
        const view = paperViews({ image: turned, width: turned.width, height: turned.height });
        releaseCanvas(view.alternate);
        yield { canvas: view.primary, label: angle < 0 ? 'left-oblique-crop' : 'right-oblique-crop' };
      } finally {
        releaseCanvas(turned);
      }
    }
  } finally {
    releaseCanvas(frame);
  }
  yield { canvas: emphasizeInk(primary), label: 'faint-print' };
  if (uncropped) yield { canvas: uncropped(), label: 'full-frame' };
}

function* detailCrops(canvas) {
  if (canvas.height < 1350 || canvas.height < canvas.width * 1.38) return;
  const regions = [
    { start: 0, end: .44, position: 'top' },
    { start: .25, end: .75, position: 'middle' },
    { start: .57, end: 1, position: 'bottom' },
  ];
  for (const { start, end, position } of regions) {
    const y = Math.round(start * canvas.height);
    const height = Math.round(end * canvas.height) - y;
    const scale = Math.min(1, 1950 / Math.max(canvas.width, height));
    const margin = 14;
    const detail = canvasAt(canvas.width * scale + margin * 2, height * scale + margin * 2);
    detail.context.drawImage(canvas, 0, y, canvas.width, height, margin, margin,
      detail.canvas.width - margin * 2, detail.canvas.height - margin * 2);
    const scaleY = (detail.canvas.height - margin * 2) / height;
    const scaleX = (detail.canvas.width - margin * 2) / canvas.width;
    yield { canvas: detail.canvas, position, offset: y - margin / scaleY, scale: scaleY, offsetX: -margin / scaleX, scaleX };
  }
}

function paperViews(photo) {
  const bounds = paperBounds(photo);
  const source = drawPhoto(photo, bounds);
  const rectified = bounds?.corners && warpPaper(source, bounds, photo);
  const color = rectified || source;
  if (rectified) releaseCanvas(source.canvas);
  else if (bounds?.sides) maskExterior(source, bounds);

  let primary = enhancePhoto(color, true);
  let alternate = color.canvas;
  const rotation = bounds?.rotation || 0;
  if (rotation && !rectified) {
    primary = rotateInPlace(primary, rotation);
    alternate = rotateInPlace(alternate, rotation);
  }
  const deskewAngle = measureInkSlope(primary);
  if (deskewAngle) {
    primary = rotateInPlace(primary, -deskewAngle);
    alternate = rotateInPlace(alternate, -deskewAngle);
  }
  return { primary, alternate, bounds, rectified, rotation, deskewAngle };
}

export async function prepareReceiptPhoto(blob, angle = 0) {
  let photo = await decodePhoto(blob);
  try {
    if (Number.isFinite(angle) && angle !== 0) {
      const turned = rotateCanvas(photo.image, angle, '#303030');
      photo.close();
      photo = { image: turned, width: turned.width, height: turned.height, close: () => releaseCanvas(turned) };
    }
    const { primary, alternate, bounds, rectified, rotation, deskewAngle } = paperViews(photo);
    const images = new Set([primary, alternate]);
    const uncropped = bounds ? () => {
      const canvas = drawPhoto(photo, null).canvas;
      images.add(canvas);
      return canvas;
    } : null;
    function* trackRegions(regions) {
      for (const region of regions) {
        images.add(region.canvas);
        yield region;
      }
    }
    return {
      primary,
      rectified: Boolean(rectified),
      deskewAngle,
      geometry: { cropped: Boolean(bounds), rectified: Boolean(rectified), rotation: rotation - deskewAngle },
      alternate: () => alternate,
      uncropped,
      detailRegions: (image = primary) => trackRegions(detailCrops(image)),
      fallbackCandidates: () => trackRegions(fallbackCrops(primary, photo, uncropped)),
      close: () => {
        for (const canvas of images) releaseCanvas(canvas);
        images.clear();
        photo.close();
      },
    };
  } catch (error) {
    photo.close();
    throw error;
  }
}