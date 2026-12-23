import { describe, expect, it } from 'vitest';
import { createDust, projectDust, wrapCoord, wrapDustAround } from '../src/render/particles';

const cam = (eye = { x: 0, y: 0, z: 0 }) => ({
  right: { x: 1, y: 0, z: 0 },
  down: { x: 0, y: 1, z: 0 },
  forward: { x: 0, y: 0, z: 1 },
  eye,
  focal: 800,
  W: 1280,
  H: 800,
});

describe('частицы пыли в полёте', () => {
  it('createDust детерминирован и распределён в кубе', () => {
    const a = createDust(200, 30, 42);
    const b = createDust(200, 30, 42);
    expect(a).toEqual(b);
    expect(a.length).toBe(200);
    for (const p of a.slice(0, 30)) {
      expect(Math.abs(p.x)).toBeLessThanOrEqual(30);
      expect(Math.abs(p.y)).toBeLessThanOrEqual(30);
      expect(Math.abs(p.z)).toBeLessThanOrEqual(30);
      expect(p.size).toBeGreaterThan(0);
      expect(p.bright).toBeGreaterThan(0);
    }
  });

  it('wrapCoord заворачивает координату в интервал вокруг центра', () => {
    expect(wrapCoord(0, 0, 10)).toBe(0);
    expect(wrapCoord(11, 0, 10)).toBeCloseTo(-9);
    expect(wrapCoord(-11, 0, 10)).toBeCloseTo(9);
    expect(wrapCoord(112, 100, 10)).toBeCloseTo(92);
  });

  it('wrapDustAround удерживает частицы в кубе вокруг игрока после перемещения', () => {
    const dust = createDust(150, 20, 7);
    wrapDustAround(dust, { x: 0, y: 0, z: 0 }, 20);
    wrapDustAround(dust, { x: 15, y: -7, z: 33 }, 20);
    for (const p of dust) {
      expect(Math.abs(p.x - 15)).toBeLessThanOrEqual(20 + 1e-9);
      expect(Math.abs(p.y + 7)).toBeLessThanOrEqual(20 + 1e-9);
      expect(Math.abs(p.z - 33)).toBeLessThanOrEqual(20 + 1e-9);
    }
  });

  it('projectDust: при движении камеры частицы получают шлейф навстречу', () => {
    const dust = [{ x: 0, y: 0, z: 10, size: 1, bright: 1, tint: 0.5, phase: 0 }];
    const still = projectDust(dust, cam(), { x: 0, y: 0, z: 0 }, { near: 0.4, maxDist: 30 });
    expect(still.length).toBe(1);
    expect(Math.hypot(still[0].x - still[0].px, still[0].y - still[0].py)).toBeCloseTo(0);

    // Двигаемся вперёд на +z: частица приближается и смещается от центра к краям
    const moving = projectDust(dust, cam(), { x: 0, y: 0, z: 1 }, { near: 0.4, maxDist: 30 });
    expect(moving.length).toBe(1);
    const streak = Math.hypot(moving[0].x - moving[0].px, moving[0].y - moving[0].py);
    // Частица прямо по центру — шлейф нулевой; проверим боковую частицу
    const side = [{ x: 2, y: 0, z: 10, size: 1, bright: 1, tint: 0.5, phase: 0 }];
    const m2 = projectDust(side, cam(), { x: 0, y: 0, z: 1 }, { near: 0.4, maxDist: 30 });
    expect(m2.length).toBe(1);
    expect(m2[0].x).toBeGreaterThan(m2[0].px); // улетает от центра наружу
    expect(Math.hypot(m2[0].x - m2[0].px, m2[0].y - m2[0].py)).toBeGreaterThan(1);
    void streak;
  });

  it('projectDust отсекает частицы за камерой и далеко, ограничивает шлейф', () => {
    const dust = [
      { x: 0, y: 0, z: -5, size: 1, bright: 1, tint: 0.5, phase: 0 },
      { x: 0, y: 0, z: 100, size: 1, bright: 1, tint: 0.5, phase: 0 },
      { x: 1, y: 0, z: 2, size: 1, bright: 1, tint: 0.5, phase: 0 },
    ];
    const res = projectDust(dust, cam(), { x: 0, y: 0, z: 20 }, { near: 0.4, maxDist: 30, maxStreak: 50 });
    expect(res.length).toBe(1);
    const len = Math.hypot(res[0].x - res[0].px, res[0].y - res[0].py);
    expect(len).toBeLessThanOrEqual(50.001);
    expect(len).toBeGreaterThan(5);
  });
});
