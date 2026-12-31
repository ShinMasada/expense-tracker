export function describeReceiptRow(segments) {
  const parts = [...segments].filter(({ text }) => text?.trim()).sort((a, b) => a.x - b.x);
  if (!parts.length) return null;
  const x = parts[0].x;
  const right = Math.max(...parts.map((part) => part.x + part.width));
  const centers = parts.map((part) => part.y + part.height / 2).sort((a, b) => a - b);
  return {
    text: parts.map(({ text }) => text.trim()).join(' '),
    x,
    y: centers[Math.floor(centers.length / 2)],
    width: right - x,
    height: Math.max(...parts.map(({ height }) => height)),
    confidence: Math.min(...parts.map(({ confidence }) => confidence)),
    segments: parts,
  };
}

function lineCenter(segment) {
  return segment.y + segment.height / 2;
}

export function groupReceiptSegments(segments) {
  const ordered = segments.filter(({ text, x, y, width, height }) =>
    text?.trim() && Number.isFinite(x) && Number.isFinite(y) && width > 0 && height > 0
  ).sort((a, b) => lineCenter(a) - lineCenter(b));
  const clusters = [];

  for (const segment of ordered) {
    let nearest;
    let nearestDistance = Infinity;
    for (const cluster of clusters.slice(-4)) {
      const reference = cluster.anchor;
      const smallerHeight = Math.min(segment.height, reference.height);
      const distance = Math.abs(lineCenter(segment) - lineCenter(reference));
      if (distance > smallerHeight * .64 || distance >= nearestDistance) continue;
      const overlapsAnotherFragment = cluster.parts.some((part) => (
        Math.min(part.x + part.width, segment.x + segment.width) - Math.max(part.x, segment.x)
          > Math.min(part.width, segment.width) * .32
      ));
      if (overlapsAnotherFragment) continue;
      nearest = cluster;
      nearestDistance = distance;
    }
    if (nearest) {
      nearest.parts.push(segment);
      if (segment.width > nearest.anchor.width) nearest.anchor = segment;
    } else {
      clusters.push({ anchor: segment, parts: [segment] });
    }
  }

  return clusters.map(({ parts }) => describeReceiptRow(parts)).sort((a, b) => a.y - b.y);
}

export function mergeReceiptRegions(regions) {
  const rows = regions.flatMap(({ rows, offset, offsetX, scale, scaleX = scale }, region) => rows.map((row) => ({
    ...row, region, x: (offsetX || 0) + row.x / scaleX, y: offset + row.y / scale,
    width: row.width / scaleX, height: row.height / scale,
    segments: row.segments?.map((segment) => ({
      ...segment, x: (offsetX || 0) + segment.x / scaleX, y: offset + segment.y / scale,
      width: segment.width / scaleX, height: segment.height / scale,
    })),
  }))).sort((a, b) => a.y - b.y);
  const merged = [];
  for (const row of rows) {
    const previous = merged.at(-1);
    if (!previous || previous.region === row.region
      || row.y - previous.y > .56 * Math.min(row.height, previous.height)) {
      merged.push(row);
      continue;
    }

    if (previous.segments?.length && row.segments?.length
      && (row.x >= previous.x + previous.width || previous.x >= row.x + row.width)) {
      merged[merged.length - 1] = {
        ...describeReceiptRow([...previous.segments, ...row.segments]), region: row.region,
      };
      continue;
    }
    // A row at a crop boundary often loses one side of the line. Prefer the
    // version with more printed content unless its OCR confidence is worse.
    const score = (item) => item.confidence + Math.min(.16, item.text.length * .004);
    if (score(row) > score(previous)) merged[merged.length - 1] = row;
  }
  const confidence = regions.reduce((sum, item) => sum + item.confidence, 0) / regions.length;
  return { rows: merged, confidence };
}
