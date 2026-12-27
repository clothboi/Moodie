// Palettes made from the images on the board, for the export window:
//  - blur: their colours heavily blurred, slightly muted, with film grain
//  - bar:  their main colours as a bar, sized and labelled by share
// The blur shrinks and grows the picture, so it works in every browser.

const GRID_LONG_EDGE = 28;
const THUMB_SIZE = 12;
const MUTE_AMOUNT = 0.08;
const DIM_AMOUNT = 0.14;
const GRAIN_TILE = 512;
const GRAIN_STRENGTH = 0.68;
const SAMPLE_SIZE = 32;
const MAX_COLOURS = 8;
const MIN_SHARE = 0.03;
const MERGE_DISTANCE = 0.075;

let grainTile = null;

function makeCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const context = canvas.getContext('2d');
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  return { canvas, context };
}

function getGrainTile() {
  if (grainTile) {
    return grainTile;
  }

  const { canvas, context } = makeCanvas(GRAIN_TILE, GRAIN_TILE);
  const noise = context.createImageData(GRAIN_TILE, GRAIN_TILE);

  for (let index = 0; index < noise.data.length; index += 4) {
    // Two randoms summed, so most specks are faint and a few are strong.
    const value = Math.random() + Math.random() - 1;
    const shade = value > 0 ? 255 : 0;
    noise.data[index] = shade;
    noise.data[index + 1] = shade;
    noise.data[index + 2] = shade;
    noise.data[index + 3] = Math.abs(value) * 255 * GRAIN_STRENGTH;
  }

  context.putImageData(noise, 0, 0);
  grainTile = canvas;
  return canvas;
}

// Small copy of the visible part of an image, plus its pixels for counting
// colours. `crop` is in fractions of the image.
export function sampleTile(image, crop) {
  const sourceWidth = image.naturalWidth || image.width;
  const sourceHeight = image.naturalHeight || image.height;
  const medium = makeCanvas(THUMB_SIZE * 8, THUMB_SIZE * 8);
  medium.context.drawImage(
    image,
    crop.x * sourceWidth,
    crop.y * sourceHeight,
    crop.width * sourceWidth,
    crop.height * sourceHeight,
    0,
    0,
    medium.canvas.width,
    medium.canvas.height,
  );
  const thumb = makeCanvas(THUMB_SIZE, THUMB_SIZE);
  thumb.context.drawImage(medium.canvas, 0, 0, THUMB_SIZE, THUMB_SIZE);

  let pixels = null;

  try {
    const sample = makeCanvas(SAMPLE_SIZE, SAMPLE_SIZE);
    sample.context.drawImage(medium.canvas, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
    pixels = sample.context.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data;
  } catch {
    // The image's website blocks reading it. It still blurs, but is not counted.
  }

  return { thumb: thumb.canvas, pixels };
}

function growSmoothly(source, width, height) {
  let current = source;

  while (current.width < width / 2 && current.width < 900) {
    const next = makeCanvas(current.width * 2, current.height * 2);

    // Averaging four shifted copies rounds off the square edges.
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([dx, dy], index) => {
      next.context.globalAlpha = 1 / (index + 1);
      next.context.drawImage(current, dx - 2, dy - 2, next.canvas.width + 4, next.canvas.height + 4);
    });
    current = next.canvas;
  }

  const result = makeCanvas(width, height);
  result.context.drawImage(current, 0, 0, width, height);
  return result.canvas;
}

// tiles: [{ thumb, x, y, width, height }], positions as fractions of the board.
export function createBlurCanvas({ width, height, tiles, grain = 0.5, grainScale = 1 }) {
  if (!tiles.length || width <= 0 || height <= 0) {
    return null;
  }

  const shrink = GRID_LONG_EDGE / Math.max(width, height);
  const small = makeCanvas(Math.max(6, width * shrink), Math.max(6, height * shrink));
  const { canvas: base, context: paint } = small;

  // Fill gaps with nearby colour first: widest copies, then closer, then exact.
  for (const [spread, alpha] of [[5, 0.5], [2.4, 0.75], [1.5, 0.9], [1, 1]]) {
    paint.globalAlpha = alpha;

    for (const tile of tiles) {
      const tileWidth = tile.width * base.width * spread;
      const tileHeight = tile.height * base.height * spread;
      paint.drawImage(
        tile.thumb,
        (tile.x + tile.width / 2) * base.width - tileWidth / 2,
        (tile.y + tile.height / 2) * base.height - tileHeight / 2,
        tileWidth,
        tileHeight,
      );
    }
  }

  // Shrink once more so no tile edge survives.
  const tiny = makeCanvas(Math.max(4, base.width / 3), Math.max(4, base.height / 3));
  tiny.context.drawImage(base, 0, 0, tiny.canvas.width, tiny.canvas.height);

  tiny.context.globalCompositeOperation = 'saturation';
  tiny.context.fillStyle = `rgba(128, 128, 128, ${MUTE_AMOUNT})`;
  tiny.context.fillRect(0, 0, tiny.canvas.width, tiny.canvas.height);
  tiny.context.globalCompositeOperation = 'source-over';
  tiny.context.fillStyle = `rgba(20, 21, 23, ${DIM_AMOUNT})`;
  tiny.context.fillRect(0, 0, tiny.canvas.width, tiny.canvas.height);

  const canvas = growSmoothly(tiny.canvas, width, height);
  const context = canvas.getContext('2d');
  context.globalAlpha = grain;
  context.imageSmoothingEnabled = false;
  context.scale(grainScale, grainScale);
  context.fillStyle = context.createPattern(getGrainTile(), 'repeat');
  context.fillRect(0, 0, width / grainScale, height / grainScale);
  return canvas;
}

// OKLab: distances in it match how different two colours look.
function toOklab(red, green, blue) {
  const [r, g, b] = [red, green, blue].map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function toHex([lightness, a, b]) {
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const channels = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((value) => {
    const clipped = Math.min(1, Math.max(0, value));
    const encoded = clipped <= 0.0031308 ? clipped * 12.92 : 1.055 * clipped ** (1 / 2.4) - 0.055;
    return Math.round(encoded * 255);
  });
  return `#${channels.map((value) => value.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

const distanceSquared = (p, q) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;

function mergeGroups(target, source) {
  const weight = target.weight + source.weight;
  target.lab = target.lab.map((value, axis) => (value * target.weight + source.lab[axis] * source.weight) / weight);
  target.weight = weight;
}

// Main colours, largest first. Bigger tiles count for more.
export function analyseColours(tiles) {
  const bins = new Map();

  for (const tile of tiles) {
    if (!tile.pixels) {
      continue;
    }

    const weight = tile.width * tile.height;

    for (let index = 0; index < tile.pixels.length; index += 4) {
      const alpha = tile.pixels[index + 3] / 255;

      if (alpha < 0.5) {
        continue;
      }

      const lab = toOklab(tile.pixels[index], tile.pixels[index + 1], tile.pixels[index + 2]);
      const key = lab.map((value) => Math.round(value * 40)).join();
      const bin = bins.get(key);

      if (bin) {
        mergeGroups(bin, { lab, weight });
      } else {
        bins.set(key, { lab, weight });
      }
    }
  }

  const points = [...bins.values()];

  if (!points.length) {
    return [];
  }

  // Start from the most common colour, then the ones furthest from those
  // already picked, so small accents get found as well as large areas.
  const centres = [points.reduce((best, point) => (point.weight > best.weight ? point : best)).lab];

  while (centres.length < Math.min(MAX_COLOURS * 2, points.length)) {
    let best = null;
    let bestScore = 0;

    for (const point of points) {
      const score = Math.min(...centres.map((centre) => distanceSquared(point.lab, centre))) * Math.sqrt(point.weight);

      if (score > bestScore) {
        best = point;
        bestScore = score;
      }
    }

    if (!best) {
      break;
    }

    centres.push(best.lab);
  }

  let groups = [];

  for (let pass = 0; pass < 14; pass += 1) {
    const sums = centres.map(() => ({ lab: [0, 0, 0], weight: 0 }));

    for (const point of points) {
      let nearest = 0;

      for (let index = 1; index < centres.length; index += 1) {
        if (distanceSquared(point.lab, centres[index]) < distanceSquared(point.lab, centres[nearest])) {
          nearest = index;
        }
      }

      mergeGroups(sums[nearest], point);
    }

    sums.forEach((sum, index) => {
      if (sum.weight) centres[index] = sum.lab;
    });
    groups = sums.filter((sum) => sum.weight);
  }

  // Join near-identical colours, then fold slivers into their closest match.
  const total = groups.reduce((sum, group) => sum + group.weight, 0);

  while (groups.length > 1) {
    groups.sort((first, second) => second.weight - first.weight);
    let pair = null;
    let closest = Infinity;
    let cheapest = Infinity;

    for (let first = 0; first < groups.length; first += 1) {
      for (let second = first + 1; second < groups.length; second += 1) {
        // Cost grows with size, so two large, different colours are never
        // averaged into one that is not on the board.
        const { lab: labA, weight: weightA } = groups[first];
        const { lab: labB, weight: weightB } = groups[second];
        const squared = distanceSquared(labA, labB);
        const cost = (squared * weightA * weightB) / (weightA + weightB);

        closest = Math.min(closest, Math.sqrt(squared));

        if (cost < cheapest) {
          cheapest = cost;
          pair = [first, second];
        }
      }
    }

    if (groups.length <= MAX_COLOURS && closest >= MERGE_DISTANCE) {
      const last = groups.length - 1;

      if (groups[last].weight / total >= MIN_SHARE) {
        break;
      }

      const match = groups
        .slice(0, last)
        .reduce((best, group, index, all) =>
          distanceSquared(group.lab, groups[last].lab) < distanceSquared(all[best].lab, groups[last].lab) ? index : best, 0);
      // Keep the larger colour as it is, so a sliver does not muddy it.
      groups[match].weight += groups[last].weight;
      groups.pop();
      continue;
    }

    mergeGroups(groups[pair[0]], groups[pair[1]]);
    groups.splice(pair[1], 1);
  }

  // Whole percentages that always add up to 100.
  const shares = groups.map((group) => (group.weight / total) * 100);
  const percents = shares.map(Math.floor);
  const order = shares.map((share, index) => index).sort((p, q) => (shares[q] % 1) - (shares[p] % 1));
  const missing = 100 - percents.reduce((sum, value) => sum + value, 0);

  for (let index = 0; index < missing; index += 1) {
    percents[order[index % order.length]] += 1;
  }

  return groups
    .map((group, index) => ({ hex: toHex(group.lab), lab: group.lab, light: group.lab[0] > 0.62, share: shares[index] / 100, percent: percents[index] }))
    .sort((first, second) => second.share - first.share);
}

// Same colours in hue order, so similar ones sit together. Greys, blacks and
// whites have no real hue, so they go at the end, light to dark.
export function orderByHue(colours) {
  const chroma = ({ lab }) => Math.hypot(lab[1], lab[2]);
  const hue = ({ lab }) => (Math.atan2(lab[2], lab[1]) * 180) / Math.PI;
  const neutrals = colours.filter((colour) => chroma(colour) < 0.03).sort((p, q) => q.lab[0] - p.lab[0]);
  const hued = colours.filter((colour) => chroma(colour) >= 0.03).sort((p, q) => hue(p) - hue(q));

  // Hue is a circle: cut it at the widest gap so no close pair is split up.
  let start = 0;
  let widest = -1;

  hued.forEach((colour, index) => {
    const previous = hued[(index + hued.length - 1) % hued.length];
    const gap = (hue(colour) - hue(previous) + 360) % 360;

    if (gap > widest) {
      widest = gap;
      start = index;
    }
  });

  return [...hued.slice(start), ...hued.slice(0, start), ...neutrals];
}

// Height of the bar's percentage row, as a share of its width.
const BAR_LABEL_RATIO = 0.036;

function roundedRect(context, x, y, width, height, radius) {
  const corner = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(x + corner, y);
  context.arcTo(x + width, y, x + width, y + height, corner);
  context.arcTo(x + width, y + height, x, y + height, corner);
  context.arcTo(x, y + height, x, y, corner);
  context.arcTo(x, y, x + width, y, corner);
  context.closePath();
}

// Draws either palette into a rectangle. `pixelScale` is output pixels per unit.
export function drawPalette(context, { style, order = 'hue', x, y, width, height, tiles, grain, grainScale, radius = 0, ink = '#fff', font = 'sans-serif', pixelScale = 1 }) {
  context.save();

  if (style === 'blur') {
    const canvas = createBlurCanvas({ width: width * pixelScale, height: height * pixelScale, tiles, grain, grainScale });

    if (canvas) {
      roundedRect(context, x, y, width, height, radius);
      context.clip();
      context.drawImage(canvas, x, y, width, height);
    }

    context.restore();
    return;
  }

  const found = analyseColours(tiles);
  const colours = order === 'hue' ? orderByHue(found) : found;

  if (!colours.length) {
    context.restore();
    throw new Error('The images on this board block colour reading.');
  }

  const barHeight = height - width * BAR_LABEL_RATIO;
  const percentSize = width * 0.017;
  const hexSize = width * 0.0105;
  let left = x;

  context.save();
  roundedRect(context, x, y, width, barHeight, radius);
  context.clip();

  for (const colour of colours) {
    const colourWidth = colour.share * width;
    context.fillStyle = colour.hex;
    context.fillRect(left, y, colourWidth + 1 / pixelScale, barHeight);

    // Hex code reads upwards, so it fits even the narrowest colour.
    context.save();
    context.translate(left + colourWidth / 2, y + barHeight - hexSize);
    context.rotate(-Math.PI / 2);
    context.fillStyle = colour.light ? 'rgba(0, 0, 0, 0.7)' : 'rgba(255, 255, 255, 0.8)';
    context.font = `500 ${hexSize}px ${font}`;
    context.textBaseline = 'middle';
    context.fillText(colour.hex, 0, 0);
    context.restore();
    left += colourWidth;
  }

  context.restore();
  context.fillStyle = ink;
  context.font = `600 ${percentSize}px ${font}`;
  context.textAlign = 'center';
  context.textBaseline = 'alphabetic';
  left = x;

  for (const colour of colours) {
    context.fillText(`${colour.percent}%`, left + (colour.share * width) / 2, y + height - percentSize * 0.25);
    left += colour.share * width;
  }

  context.restore();
}
