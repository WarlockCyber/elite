import { describe, expect, it } from 'vitest';
import { starFromSeed } from '../src/core/star';
import { Game } from '../src/core/game';

describe('звёзды систем: спектр, цвет и яркость', () => {
  it('одинаковое семя даёт одинаковую звезду', () => {
    const a = starFromSeed([1, 2, 3, 4, 5, 6]);
    const b = starFromSeed([1, 2, 3, 4, 5, 6]);
    expect(a).toEqual(b);
  });

  it('разные семена дают разные спектральные классы, цвета, яркость и размер', () => {
    const seeds = Array.from({ length: 120 }, (_, i) => [i * 7 + 1, i * 13 + 5, i * 3, i * 5, 9, (i * 17) & 0xff]);
    const stars = seeds.map((s) => starFromSeed(s));
    const classes = new Set(stars.map((s) => s.cls[0]));
    expect(classes.size).toBeGreaterThanOrEqual(5);
    expect(classes.has('O') || classes.has('B')).toBe(true);
    expect(classes.has('M')).toBe(true);
    expect(classes.has('G') || classes.has('K')).toBe(true);

    const temps = new Set(stars.map((s) => Math.round(s.temperature / 500)));
    expect(temps.size).toBeGreaterThanOrEqual(5);

    const brights = stars.map((s) => s.bright);
    expect(Math.max(...brights) - Math.min(...brights)).toBeGreaterThan(0.4);

    const radius = stars.map((s) => s.radiusScale);
    expect(Math.max(...radius) - Math.min(...radius)).toBeGreaterThan(0.3);

    // цвета действительно различаются (не только оттенками в пределах 0.05)
    let maxColorDist = 0;
    for (let i = 0; i < stars.length; i++) {
      for (let j = i + 1; j < stars.length; j++) {
        const a = stars[i].color;
        const b = stars[j].color;
        maxColorDist = Math.max(maxColorDist, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]));
      }
    }
    expect(maxColorDist).toBeGreaterThan(0.3);

    // голубые звёзды синее красных
    const blue = stars.find((s) => s.cls[0] === 'O' || s.cls[0] === 'B')!;
    const red = stars.find((s) => s.cls[0] === 'M')!;
    expect(blue.color[2]).toBeGreaterThan(blue.color[0]);
    expect(red.color[0]).toBeGreaterThan(red.color[2]);
  });

  it('в игре у систем разные звёзды (цвет и спектр на светиле)', () => {
    const g = new Game();
    g.newGame();
    const first = g.celestial.find((b) => b.kind === 'sun')!;
    expect(first.star).toBeTruthy();
    expect(first.color).toEqual(first.star!.color);
    const seen = new Set<string>();
    const ids = [5, 17, 42, 77, 123, 199, 240];
    const anyG = g as unknown as { placeSystem(seed: number[], docked: boolean): void };
    for (const id of ids) {
      const seed = [id * 3 + 1, id * 7 + 2, id * 5 + 3, id, id * 11 + 4, id * 13 + 5];
      anyG.placeSystem(seed, false);
      const sun = g.celestial.find((b) => b.kind === 'sun')!;
      expect(sun.star).toBeTruthy();
      expect(sun.color).toEqual(sun.star!.color);
      seen.add(`${sun.star!.cls}:${sun.color.map((v) => v.toFixed(2)).join(',')}:${sun.star!.bright.toFixed(2)}`);
    }
    expect(seen.size).toBe(ids.length); // все звёзды разные
  });
});
