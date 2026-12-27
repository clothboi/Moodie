import { describe, expect, it } from 'vitest';
import { analyseColours, orderByHue } from './palette.js';

const flat = (r, g, b, width, height) => ({
  width,
  height,
  pixels: Uint8ClampedArray.from({ length: 64 * 4 }, (_, i) => [r, g, b, 255][i % 4]),
});

describe('analyseColours', () => {
  it('reports each colour with its share of the tile area', () => {
    const colours = analyseColours([flat(200, 30, 30, 0.5, 1), flat(30, 60, 200, 0.3, 1), flat(240, 240, 240, 0.2, 1)]);
    expect(colours.map(({ hex, percent }) => [hex, percent])).toEqual([['#C81E1E', 50], ['#1E3CC8', 30], ['#F0F0F0', 20]]);
  });

  it('always adds up to 100 and folds slivers into the closest colour', () => {
    const colours = analyseColours([flat(200, 30, 30, 1, 1), flat(30, 60, 200, 1, 1), flat(20, 160, 60, 1, 1), flat(205, 60, 60, 0.02, 1)]);
    expect(colours).toHaveLength(3);
    expect(colours.reduce((sum, { percent }) => sum + percent, 0)).toBe(100);
  });

  it('skips images that cannot be read', () => {
    expect(analyseColours([{ width: 1, height: 1, pixels: null }])).toEqual([]);
  });
});

describe('orderByHue', () => {
  it('keeps similar colours together and puts neutrals last, light to dark', () => {
    const tiles = [[20, 20, 20], [220, 40, 90], [30, 60, 200], [235, 235, 235], [230, 120, 30], [60, 150, 220]];
    const order = orderByHue(analyseColours(tiles.map((rgb, i) => flat(...rgb, 1 + i / 10, 1)))).map(({ hex }) => hex);
    expect(order.slice(-2)).toEqual(['#EBEBEB', '#141414']);
    expect(Math.abs(order.indexOf('#1E3CC8') - order.indexOf('#3C96DC'))).toBe(1);
    expect(Math.abs(order.indexOf('#DC285A') - order.indexOf('#E6781E'))).toBe(1);
  });
});
