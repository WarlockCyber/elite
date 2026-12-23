import { describe, expect, it } from 'vitest';
import { identityBasis, dot, norm } from '../src/core/game';
import { CORIOLIS_SCALE } from '../src/core/models';
import {
  LANDING_LIGHT_PERIOD,
  STATION_GATE_CORNERS,
  STATION_GATE_PLANE_Z,
  landingLightIntensity,
  stationGateCornerWorld,
  stationGateVisible,
} from '../src/render/stationLights';

describe('посадочные огни шлюза станции', () => {
  it('четыре угла проёма лежат на передней грани симметрично', () => {
    expect(STATION_GATE_CORNERS.length).toBe(4);
    for (const c of STATION_GATE_CORNERS) {
      expect(Math.abs(c.x)).toBeCloseTo((10 / 256) * CORIOLIS_SCALE, 6);
      expect(Math.abs(c.y)).toBeCloseTo((30 / 256) * CORIOLIS_SCALE, 6);
      expect(c.z).toBeCloseTo(STATION_GATE_PLANE_Z, 6);
    }
    const xs = STATION_GATE_CORNERS.map((c) => c.x);
    const ys = STATION_GATE_CORNERS.map((c) => c.y);
    expect(xs.filter((x) => x > 0).length).toBe(2);
    expect(xs.filter((x) => x < 0).length).toBe(2);
    expect(ys.filter((y) => y > 0).length).toBe(2);
    expect(ys.filter((y) => y < 0).length).toBe(2);
  });

  it('огоньки мигают попарно по диагоналям и гаснут между вспышками', () => {
    const count = STATION_GATE_CORNERS.length;
    let maxSeen = 0;
    let litFrames = 0;
    for (let step = 0; step < 280; step++) {
      const t = (step / 280) * LANDING_LIGHT_PERIOD;
      const ks = STATION_GATE_CORNERS.map((_, i) => landingLightIntensity(t, i, count));
      for (const k of ks) {
        expect(k).toBeGreaterThanOrEqual(0);
        expect(k).toBeLessThanOrEqual(1);
        maxSeen = Math.max(maxSeen, k);
      }
      // диагональные углы (0,2) и (1,3) мигают синхронно
      expect(ks[0]).toBeCloseTo(ks[2], 10);
      expect(ks[1]).toBeCloseTo(ks[3], 10);
      // в каждый момент горит только одна диагональ
      const pairA = ks[0] > 0.01;
      const pairB = ks[1] > 0.01;
      expect(pairA && pairB).toBe(false);
      if (pairA || pairB) litFrames++;
    }
    expect(maxSeen).toBeGreaterThan(0.9);
    expect(litFrames).toBeGreaterThan(100);
    // каждая диагональ вспыхивает за цикл
    for (let i = 0; i < count; i++) {
      let peak = 0;
      for (let step = 0; step < 140; step++) {
        peak = Math.max(peak, landingLightIntensity((step / 140) * LANDING_LIGHT_PERIOD, i, count));
      }
      expect(peak).toBeGreaterThan(0.9);
    }
  });

  it('пары огней чередуются: половина периода одна диагональ, затем другая', () => {
    const count = STATION_GATE_CORNERS.length;
    const tA = (LANDING_LIGHT_PERIOD / 2) * 0.5; // середина первой половины
    const tB = LANDING_LIGHT_PERIOD * 0.75; // середина второй половины
    expect(landingLightIntensity(tA, 0, count)).toBeGreaterThan(0.9);
    expect(landingLightIntensity(tA, 2, count)).toBeGreaterThan(0.9);
    expect(landingLightIntensity(tA, 1, count)).toBe(0);
    expect(landingLightIntensity(tA, 3, count)).toBe(0);
    expect(landingLightIntensity(tB, 1, count)).toBeGreaterThan(0.9);
    expect(landingLightIntensity(tB, 3, count)).toBeGreaterThan(0.9);
    expect(landingLightIntensity(tB, 0, count)).toBe(0);
    expect(landingLightIntensity(tB, 2, count)).toBe(0);
  });

  it('мировые позиции углов вращаются вместе со станцией вокруг оси стыковки', () => {
    const basis = identityBasis();
    const pos = { x: 0, y: 0, z: 5 };
    const c = STATION_GATE_CORNERS[0];
    const w0 = stationGateCornerWorld(basis, pos, c);
    expect(w0.z).toBeCloseTo(5 + STATION_GATE_PLANE_Z, 6);
    // повернём базис на 90° вокруг f
    basis.r = { x: 0, y: 1, z: 0 };
    basis.d = { x: -1, y: 0, z: 0 };
    const w1 = stationGateCornerWorld(basis, pos, c);
    expect(w1.x).toBeCloseTo(-c.y, 6);
    expect(w1.y).toBeCloseTo(c.x, 6);
    expect(w1.z).toBeCloseTo(w0.z, 6);
    // расстояние до оси (в плоскости r/d) сохраняется
    expect(Math.hypot(w0.x, w0.y)).toBeCloseTo(Math.hypot(w1.x, w1.y), 6);
  });

  it('огни видны только когда передняя грань (проём) обращена к камере', () => {
    const basis = identityBasis();
    const stationPos = { x: 0, y: 0, z: 5 };
    // камера перед станцией со стороны нормали +f (для identity f = +Z)
    expect(stationGateVisible(basis, stationPos, { x: 0, y: 0, z: 10 })).toBe(true);
    // камера сзади — проём не виден
    expect(stationGateVisible(basis, stationPos, { x: 0, y: 0, z: 0 })).toBe(false);
    // под углом сбоку
    expect(stationGateVisible(basis, stationPos, { x: 4, y: 0, z: 9 })).toBe(true);
    expect(stationGateVisible(basis, stationPos, { x: 4, y: 0, z: 1 })).toBe(false);
    // нормаль и смещение согласованы
    const n = norm({ x: 0, y: 0, z: 1 });
    expect(dot(n, { x: 0, y: 0, z: -1 })).toBeLessThan(0);
  });
});
