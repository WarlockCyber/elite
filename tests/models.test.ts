import { describe, expect, it } from 'vitest';
import { CORIOLIS_SCALE, getModel, MODELS, type ModelDef } from '../src/core/models';
import type { Basis, Vec3 } from '../src/core/game';
import { identityBasis, dot, vecToWorld, norm } from '../src/core/game';
import { computeFaceVisibility, edgeVisible, worldVertices } from '../src/render/visibility';

const IDENTITY: Basis = identityBasis();

function withFaces(): ModelDef[] {
  return MODELS.filter((m) => m.faces.length > 0 && m.normals.length > 0);
}

/** Ожидаемая видимость грани: внешняя нормаль смотрит в сторону глаза. */
function expectedVisible(model: ModelDef, basis: Basis, eye: Vec3, pos: Vec3): boolean[] {
  const wv = worldVertices(model, basis, pos, { sx: 1, sy: 1, sz: 1 });
  const out: boolean[] = [];
  for (const face of model.faces) {
    if (!face.normal) { out[face.normalIndex] = true; continue; }
    const nw = norm(vecToWorld(basis, face.normal));
    let cx = 0, cy = 0, cz = 0;
    for (const vi of face.vertices) { cx += wv[vi].x; cy += wv[vi].y; cz += wv[vi].z; }
    const k = face.vertices.length;
    const toEye = { x: eye.x - cx / k, y: eye.y - cy / k, z: eye.z - cz / k };
    out[face.normalIndex] = dot(nw, toEye) > 0;
  }
  return out;
}

describe('рендер граней моделей', () => {
  it('порядок faces не совпадает с номерами граней (причина рассинхрона флагов)', () => {
    // У большинства моделей first-seen порядок рёбер даёт другой порядок граней.
    const mismatched = withFaces().filter((m) => m.faces.some((f, i) => f.normalIndex !== i));
    expect(mismatched.length).toBeGreaterThan(0);
  });

  it('флаги видимости лежат по номеру грани, а не по индексу массива faces', () => {
    for (const model of withFaces()) {
      const pos = { x: 0, y: 0, z: 6 };
      const eye = { x: 0, y: 0, z: 0 };
      const basis: Basis = {
        r: { x: 0, y: 0, z: -1 },
        d: { x: 0, y: 1, z: 0 },
        f: { x: 1, y: 0, z: 0 },
      };
      const wv = worldVertices(model, basis, pos, { sx: 1, sy: 1, sz: 1 });
      const vis = computeFaceVisibility(model, basis, eye, wv);
      const exp = expectedVisible(model, basis, eye, pos);
      for (const face of model.faces) {
        expect(vis[face.normalIndex]).toBe(exp[face.normalIndex]);
        // Внутри допустимого диапазона все флаги заданы явно.
        expect(vis[face.normalIndex]).toBeTypeOf('boolean');
      }
      // Повёрнутый боком корабль показывает боковые грани (не только рёбра).
      expect(vis.some((v) => v)).toBe(true);
    }
  });

  it('для всех направлений обзора видимые грани — ровно те, что обращены к камере', () => {
    const dirs: Vec3[] = [
      { x: 1, y: 0, z: 0 }, { x: -1, y: 0, z: 0 },
      { x: 0, y: 1, z: 0 }, { x: 0, y: -1, z: 0 },
      { x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: -1 },
      { x: 1, y: 1, z: 1 }, { x: -1, y: 0.5, z: -0.75 },
    ];
    for (const model of withFaces()) {
      for (const dir of dirs) {
        const eye = { x: 0, y: 0, z: 0 };
        const basis = IDENTITY;
        const pos = { x: dir.x * 6, y: dir.y * 6, z: dir.z * 6 };
        const wv = worldVertices(model, basis, pos, { sx: 1, sy: 1, sz: 1 });
        const vis = computeFaceVisibility(model, basis, eye, wv);
        const exp = expectedVisible(model, basis, eye, pos);
        for (const face of model.faces) expect(vis[face.normalIndex]).toBe(exp[face.normalIndex]);
        expect(vis.filter((v) => v).length).toBeGreaterThan(0);
        expect(vis.filter((v) => v).length).toBeLessThan(vis.length);
      }
    }
  });

  it('боковая грань Cobra/Viper видна при обзоре сбоку', () => {
    for (const name of ['CobraTrader', 'Viper', 'PythonTrader', 'Thargoid']) {
      const model = MODELS.find((m) => m.name === name)!;
      const side = { r: { x: 0, y: 0, z: -1 }, d: { x: 0, y: 1, z: 0 }, f: { x: 1, y: 0, z: 0 } } as Basis;
      const pos = { x: 0, y: 0, z: 5 };
      const wv = worldVertices(model, side, pos, { sx: 1, sy: 1, sz: 1 });
      const vis = computeFaceVisibility(model, side, { x: 0, y: 0, z: 0 }, wv);
      const visibleCount = vis.filter((v) => v).length;
      expect(visibleCount).toBeGreaterThan(0);
      expect(visibleCount).toBeLessThan(model.faces.length);
    }
  });

  it('видимость ребра — OR двух соседних граней; 0x0f — ребро без граней видно всегда', () => {
    const faceVisible = [true, false, false, true, false];
    expect(edgeVisible({ faces: 0x24 }, faceVisible)).toBe(false); // грани 4 и 2 невидимы
    expect(edgeVisible({ faces: 0x42 }, faceVisible)).toBe(false);
    expect(edgeVisible({ faces: 0x13 }, faceVisible)).toBe(true); // грань 3 видима
    expect(edgeVisible({ faces: 0x04 }, faceVisible)).toBe(true); // грань 0 (старшая тетрада) видима
    expect(edgeVisible({ faces: 0x0 }, faceVisible)).toBe(true); // детальное ребро на видимой грани 0
    expect(edgeVisible({ faces: 0x0 }, new Array(8).fill(false))).toBe(false);
    expect(edgeVisible({ faces: 0xff }, new Array(8).fill(false))).toBe(true);
  });

  it('рёбра с одинаковыми номерами граней в обеих тетрадах не дублируются', () => {
    const viper = getModel(8);
    expect(viper.name).toBe('Viper');
    const rear = viper.faces.find((f) => f.normalIndex === 0)!;
    // У Viper 12 рёбер кормовой грани (6 контурных + 6 детальных), а не 18.
    expect(rear.triangles.length).toBe(12);
    for (const model of MODELS) {
      for (const face of model.faces) {
        const keys = face.triangles.map(([a, b]) => `${a}-${b}`);
        expect(new Set(keys).size).toBe(keys.length);
      }
    }
  });

  it('в заголовке модели есть faces и нормали для всех кораблей', () => {
    const viper = getModel(8);
    expect(viper.faces.length).toBe(7);
    expect(viper.normals.length).toBe(7);
  });

  it('шлюз станции Coriolis — углублённый тоннель, а не плоский прямоугольник', () => {
    const coriolis = getModel(0);
    const front = coriolis.faces.find((f) => f.normalIndex === 8)!;
    expect(front).toBeTruthy();
    // Передняя грань разбита на 8 треугольников с вырезом под проём
    expect(front.explicit?.length).toBe(8);
    expect(front.explicit!.every(([a, b, c]) => a !== undefined && b !== undefined && c !== undefined)).toBe(true);
    // Площадь выреза равна площади шлюза (20×60 в сырых единицах / 256)
    const v = coriolis.vertices;
    const area = (tri: [number, number, number]): number => {
      const [a, b, c] = tri.map((i) => v[i]);
      const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
      const vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
      return 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    };
    const ringArea = front.explicit!.reduce((s, t) => s + area(t), 0);
    const diamond = Math.pow((320 / 256) * CORIOLIS_SCALE, 2) / 2;
    const slot = ((20 / 256) * CORIOLIS_SCALE) * ((60 / 256) * CORIOLIS_SCALE);
    expect(ringArea).toBeCloseTo(diamond - slot, 4);
    // Стены тоннеля уходят вглубь (z меньше плоскости передней грани)
    const tunnelFaces = coriolis.faces.filter((f) => f.normalIndex >= 14);
    const walls = tunnelFaces.filter((f) => f.normal && Math.abs(f.normal.z) < 0.01);
    expect(walls.length).toBeGreaterThanOrEqual(4);
    const wallZ = walls.flatMap((f) => f.vertices.map((i) => v[i].z));
    expect(Math.min(...wallZ)).toBeLessThan((160 / 256) * CORIOLIS_SCALE - 0.1);
    // Есть торцевая грань и световой портал
    const caps = tunnelFaces.filter((f) => f.normal && f.normal.z > 0.9);
    expect(caps.length).toBeGreaterThanOrEqual(2);
  });
});
