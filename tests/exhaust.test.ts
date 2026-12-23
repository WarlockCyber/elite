import { describe, expect, it } from 'vitest';
import {
  EXHAUST_BASE_RATIO,
  EXHAUST_SIZE_MUL_MAX,
  EXHAUST_SIZE_MUL_MIN,
  exhaustFlameCenter,
  exhaustFlameState,
  exhaustFlicker,
} from '../src/render/exhaust';
import { Game, type InputFrame } from '../src/core/game';

const base = {
  frame: 0,
  seed: 1,
  speed: 0,
  acceleration: 0,
  shipRadius: 1,
  scale: 1,
};

const idle = (over: Partial<InputFrame> = {}): InputFrame => ({
  yaw: 0, pitch: 0, accelerate: 0, brake: 0, fire: false, ...over,
});

describe('пламя сопел: мерцающий огненный шарик', () => {
  it('мерцание меняется от кадра к кадру и ограничено разумными пределами', () => {
    const seen = new Set<number>();
    for (let f = 0; f < 120; f++) {
      const v = exhaustFlicker(f, 1);
      expect(v).toBeGreaterThanOrEqual(0.66);
      expect(v).toBeLessThanOrEqual(1.12);
      seen.add(Math.round(v * 1000));
    }
    expect(seen.size).toBeGreaterThan(30); // мерцает, а не стоит на месте
    // разные сопла (семена) мерцают несинхронно
    const a = exhaustFlicker(10, 1);
    const b = exhaustFlicker(10, 2.37);
    expect(Math.abs(a - b)).toBeGreaterThan(0.005);
  });

  it('чем больше ускорение — тем ярче и крупнее, но в разумных пределах', () => {
    const states = [0, 0.5, 1, 1.5, 2].map((acceleration) => exhaustFlameState({ ...base, acceleration }));
    for (let i = 1; i < states.length; i++) {
      expect(states[i].sizeMul).toBeGreaterThanOrEqual(states[i - 1].sizeMul);
      expect(states[i].radius).toBeGreaterThanOrEqual(states[i - 1].radius);
    }
    // на полном форсаже заметно крупнее и ярче, чем без тяги
    const off = states[0];
    const full = states[states.length - 1];
    expect(full.radius).toBeGreaterThan(off.radius * 1.7);
    expect(full.intensity).toBeGreaterThan(off.intensity * 1.6);
    // цвет становится горячее (больше зелёного и синего)
    expect(full.color[1]).toBeGreaterThan(off.color[1]);
    expect(full.color[2]).toBeGreaterThan(off.color[2]);
    // ограничения: даже при абсурдном ускорении размер и яркость не растут бесконечно
    const insane = exhaustFlameState({ ...base, acceleration: 999, speed: 999 });
    expect(insane.sizeMul).toBeLessThanOrEqual(EXHAUST_SIZE_MUL_MAX);
    expect(insane.sizeMul).toBeGreaterThanOrEqual(EXHAUST_SIZE_MUL_MIN);
    expect(insane.intensity).toBeLessThanOrEqual(1.35);
    expect(insane.radius).toBeLessThanOrEqual(1 * EXHAUST_BASE_RATIO * 1 * EXHAUST_SIZE_MUL_MAX + 1e-9);
    expect(Number.isFinite(insane.radius)).toBe(true);
  });

  it('скорость тоже немного увеличивает шарик, мерцание влияет на размер/яркость', () => {
    const slow = exhaustFlameState({ ...base, speed: 0, acceleration: 0 });
    const fast = exhaustFlameState({ ...base, speed: 32, acceleration: 0 });
    expect(fast.radius).toBeGreaterThanOrEqual(slow.radius);
    expect(fast.intensity).toBeGreaterThan(slow.intensity);
    // при одном ускорении разные кадры дают разный размер/яркость (мерцание)
    const sizes = new Set<number>();
    for (let f = 0; f < 40; f++) {
      const s = exhaustFlameState({ ...base, frame: f, acceleration: 1 });
      sizes.add(Math.round(s.radius * 10000));
    }
    expect(sizes.size).toBeGreaterThan(5);
  });

  it('масштаб сопла и радиус корабля пропорционально меняют шарик; центр смещён вдоль выхлопа', () => {
    const one = exhaustFlameState({ ...base, acceleration: 1, scale: 1 });
    const two = exhaustFlameState({ ...base, acceleration: 1, scale: 2 });
    expect(two.radius).toBeCloseTo(one.radius * 2, 6);
    const big = exhaustFlameState({ ...base, acceleration: 1, shipRadius: 2 });
    expect(big.radius).toBeCloseTo(one.radius * 2, 6);
    const c = exhaustFlameCenter({ x: 1, y: 2, z: 3 }, { x: 0, y: 0, z: -1 }, 0.5);
    expect(c.z).toBeCloseTo(3 - 0.5 * 0.55, 6);
    expect(c.x).toBe(1);
    expect(c.y).toBe(2);
  });

  it('игрок: нажатие «ускорение» даёт тягу для пламени, отпускание — нет', () => {
    const g = new Game();
    g.newGame();
    g.launchFromStation(true);
    for (let i = 0; i < 50; i++) g.step(idle());
    g.player.tunnelPhase = 0;
    g.player.controlsLocked = false;
    g.player.dead = false;
    g.step(idle());
    expect(g.getPlayerShipObject().acceleration).toBe(0);
    g.step(idle({ accelerate: 1 }));
    const thrust = g.getPlayerShipObject().acceleration;
    expect(thrust).toBeGreaterThanOrEqual(1);
    expect(thrust).toBeLessThanOrEqual(2);
    g.step(idle({ accelerate: 0.5 }));
    const half = g.getPlayerShipObject().acceleration;
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(thrust);
    g.step(idle());
    expect(g.getPlayerShipObject().acceleration).toBe(0);
  });
});
