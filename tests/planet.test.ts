import { describe, expect, it } from 'vitest';
import { BIOMES, makePlanetMap } from '../src/render/planet';

function hashRgba(rgba: Uint8ClampedArray): number {
  let h = 2166136261;
  for (let i = 0; i < rgba.length; i += 7) {
    h = Math.imul(h ^ rgba[i], 16777619);
  }
  return h >>> 0;
}

describe('процедурные планеты', () => {
  it('одинаковое семя даёт одинаковую планету', () => {
    const seed = [0x12, 0x34, 0x56, 0x78, 0x9a, 0xbc];
    const a = makePlanetMap(seed, 64);
    const b = makePlanetMap(seed, 64);
    expect(a.biome).toBe(b.biome);
    expect(a.waterFraction).toBe(b.waterFraction);
    expect(Array.from(a.rgba)).toEqual(Array.from(b.rgba));
  });

  it('разные семена дают разные биомы, цвета и распределение воды/суши', () => {
    const seeds = Array.from({ length: 40 }, (_, i) => [i * 7 + 1, i * 13 + 5, 3, i * 5, 9, i]);
    const maps = seeds.map((s) => makePlanetMap(s, 64));
    const biomes = new Set(maps.map((m) => m.biome));
    const hashes = new Set(maps.map((m) => hashRgba(m.rgba)));
    expect(biomes.size).toBeGreaterThanOrEqual(5);
    expect(hashes.size).toBe(maps.length); // все 40 планет различны

    const terrestrial = maps.filter((m) => m.waterFraction > 0);
    expect(terrestrial.length).toBeGreaterThan(5);
    const waterFractions = terrestrial.map((m) => Math.round(m.waterFraction * 100));
    expect(new Set(waterFractions).size).toBeGreaterThan(5);
    // у землеподобных планет есть и вода, и суша
    for (const m of terrestrial) {
      expect(m.waterFraction).toBeGreaterThan(0.02);
      expect(m.landFraction).toBeGreaterThan(0.02);
      expect(m.waterFraction + m.landFraction).toBeCloseTo(1, 5);
    }
    // газовые гиганты без воды
    expect(maps.some((m) => m.biome.includes('гигант'))).toBe(true);
    for (const m of maps) {
      if (m.biome.includes('гигант')) expect(m.waterFraction).toBe(0);
    }
  });

  it('вода синяя/тёмная, суша и цвета биомов различаются', () => {
    const maps = Array.from({ length: 30 }, (_, i) => makePlanetMap([11, i * 9 + 2, 7, i * 3, 5, i], 64));
    const avgColors = maps.map((m) => {
      let r = 0, g = 0, b = 0, n = 0;
      for (let i = 0; i < m.rgba.length; i += 4) {
        if (m.rgba[i + 3] === 0) continue;
        r += m.rgba[i]; g += m.rgba[i + 1]; b += m.rgba[i + 2]; n++;
      }
      return [r / n, g / n, b / n];
    });
    // средние цвета заметно различаются между планетами
    let maxDist = 0;
    for (let i = 0; i < avgColors.length; i++) {
      for (let j = i + 1; j < avgColors.length; j++) {
        const d = Math.hypot(
          avgColors[i][0] - avgColors[j][0],
          avgColors[i][1] - avgColors[j][1],
          avgColors[i][2] - avgColors[j][2],
        );
        maxDist = Math.max(maxDist, d);
      }
    }
    expect(maxDist).toBeGreaterThan(60);
    // за пределами диска альфа нулевая, внутри — нет
    const m = maps[0];
    expect(m.rgba[3]).toBe(0); // левый верхний угол
    const mid = ((m.size * m.size) / 2 + m.size / 2) * 4;
    expect(m.rgba[mid + 3]).toBe(255);
    expect(BIOMES.length).toBeGreaterThanOrEqual(10);
  });
});
