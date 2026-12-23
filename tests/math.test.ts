import { describe, expect, it } from 'vitest';
import {
  addSigned,
  divide,
  distanceMetricToFuel,
  halfDelta,
  multiplyBytesApprox,
  multiplyHighByteApprox,
  onesComplementDifference,
  squareRoot,
  signedMagnitudeByte,
  toSignedMagnitudeByte,
} from '../src/core/math';
import { GalaxyRng } from '../src/core/rng';

describe('математика оригинала', () => {
  it('SquareRoot воспроизводит эталонные значения оригинала', () => {
    expect(squareRoot(0)).toBe(0x0200);
    expect(squareRoot(64)).toBe(0x0800);
    expect(squareRoot(256)).toBe(0x108b);
    expect(squareRoot(4096)).toBe(0x422f);
    expect(squareRoot(65535)).toBe(0xfffe);
  });

  it('Divide соответствует формуле floor((HL*65536+A*256)/DE)', () => {
    const cases: Array<[number, number, number]> = [
      [0, 1, 0],
      [0, 256, 0x80],
      [32767, 32768, 255],
      [5, 7, 200],
    ];
    for (const [hl, de, a] of cases) {
      const r = divide(hl, de, a);
      const expected = Math.floor((hl * 65536 + a * 256) / de);
      expect(r.q).toBe(expected & 0xffff);
    }
  });

  it('OnesComplementDifference асимметрична для отрицательной разности', () => {
    expect(onesComplementDifference(10, 3)).toBe(7);
    expect(onesComplementDifference(3, 10)).toBe(6); // 10-3-1
    expect(onesComplementDifference(0, 0)).toBe(0);
  });

  it('четверть-квадратные произведения', () => {
    for (let b = 0; b < 256; b += 17) {
      for (let c = 0; c < 256; c += 19) {
        const approx = multiplyBytesApprox(b, c);
        const paritySame = ((b ^ c) & 1) === 0;
        const expected = paritySame ? b * c : b * c - Math.min(b, c);
        expect(approx).toBe(expected);
        const hi = multiplyHighByteApprox(b, c);
        expect(hi).toBeGreaterThanOrEqual(0);
        expect(hi).toBeLessThanOrEqual(255);
      }
    }
  });

  it('знако-модульные формы', () => {
    expect(signedMagnitudeByte(0x80)).toBe(-0);
    expect(signedMagnitudeByte(0x85)).toBe(-5);
    expect(toSignedMagnitudeByte(-7)).toBe(0x87);
    expect(addSigned(0x8003, 0x0005)).toBe(0x0001); // (-3+5)/2 = 1
  });

  it('HalfDelta — половина разности со сдвигом вниз', () => {
    expect(halfDelta(0x000a, 0x0004)).toBe(0x0003);
    expect(halfDelta(0x0004, 0x000a)).toBe(0x8003);
  });

  it('DistanceMetricToFuel: 0 -> 0, ненулевая метрика масштабируется', () => {
    expect(distanceMetricToFuel(0)).toBe(0);
    expect(distanceMetricToFuel(0x0125)).toBeGreaterThan(0);
  });

  it('GalaxyRng: (x,y,z) -> (y,z,x+y+z)', () => {
    const r = new GalaxyRng([0x4a, 0x5a, 0x48, 0x02, 0x53, 0xb7]);
    expect(r.w).toEqual([0x5a4a, 0x0248, 0xb753]);
    r.next();
    expect(r.w[0]).toBe(0x0248);
    expect(r.w[1]).toBe(0xb753);
    expect(r.w[2]).toBe((0x5a4a + 0x0248 + 0xb753) & 0xffff);
  });
});
