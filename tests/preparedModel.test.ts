import { describe, expect, it } from 'vitest';
import { allModels, getModel, type ModelDef } from '../src/core/models';
import { getPreparedModel, prepareModelGeometry } from '../src/render/preparedModel';
import { buildModelFromMesh, parseObj } from '../src/core/modelImport';

const CUBE_OBJ = [
  'v -1 -1 1', 'v 1 -1 1', 'v 1 1 1', 'v -1 1 1',
  'v -1 -1 -1', 'v 1 -1 -1', 'v 1 1 -1', 'v -1 1 -1',
  'f 1 2 3 4', 'f 5 8 7 6', 'f 1 5 6 2', 'f 2 6 7 3', 'f 3 7 8 4', 'f 4 8 5 1',
].join('\n');

describe('подготовленная геометрия модели (кеш для GL-рендера)', () => {
  it('для всех встроенных моделей число треугольников совпадает с суммой по граням', () => {
    for (const model of allModels()) {
      const prepared = prepareModelGeometry(model);
      let expected = 0;
      for (const f of model.faces) {
        if (!f.normal) continue;
        expected += f.explicit ? f.explicit.length : f.triangles.length;
      }
      expect(prepared.triangleCount).toBe(expected);
      expect(prepared.corners.length).toBe(expected * 3);
      expect(prepared.cornerU.length).toBe(expected * 3);
      expect(prepared.cornerV.length).toBe(expected * 3);
      // Все углы ссылаются на существующие вершины.
      for (let i = 0; i < prepared.corners.length; i++) {
        expect(prepared.corners[i]).toBeLessThan(prepared.vertexCount);
      }
      for (let i = 0; i < prepared.cornerU.length; i++) {
        expect(Number.isFinite(prepared.cornerU[i])).toBe(true);
        expect(Number.isFinite(prepared.cornerV[i])).toBe(true);
      }
      for (const f of prepared.faces) {
        expect(Math.hypot(f.nx, f.ny, f.nz)).toBeCloseTo(1, 4);
        expect(f.end - f.start).toBeGreaterThanOrEqual(3);
        expect((f.end - f.start) % 3).toBe(0);
      }
    }
  });

  it('встроенные модели односторонние, импортированные — двусторонние (allTwoSided)', () => {
    expect(prepareModelGeometry(getModel(9)).allTwoSided).toBe(false);
    expect(prepareModelGeometry(getModel(0)).allTwoSided).toBe(false);
    const custom = buildModelFromMesh(parseObj(CUBE_OBJ), {
      id: 2000,
      title: 'Cube',
      name: 'Cube',
      description: '',
      faction: 'trade',
      role: 'trader',
      radius: 1,
      maxSpeed: 24,
      maxEnergy: 120,
      laserChance: 120,
      collisionWorld: 0.8,
      rating: 0,
      bounty: 0,
      cargo: 0,
      launchMask: 0,
      orientation: 'identity',
    });
    const prepared = prepareModelGeometry(custom);
    expect(prepared.triangleCount).toBe(12);
    expect(prepared.allTwoSided).toBe(true);
    expect(prepared.faces.every((f) => f.twoSided)).toBe(true);
    expect(prepared.vertexCount).toBe(8); // без виртуальных центров: все грани явные
  });

  it('веерные грани получают виртуальный центр, свет и UV конечны', () => {
    const viper = getModel(8);
    const prepared = prepareModelGeometry(viper);
    // У Viper есть веерные грани (не explicit) — значит вершин в подготовке больше, чем в модели.
    expect(prepared.vertexCount).toBeGreaterThan(viper.vertices.length);
    for (const f of prepared.faces) {
      expect(Number.isFinite(f.cx) && Number.isFinite(f.cy) && Number.isFinite(f.cz)).toBe(true);
    }
  });

  it('getPreparedModel кеширует результат по объекту модели', () => {
    const model: ModelDef = getModel(9);
    const a = getPreparedModel(model);
    const b = getPreparedModel(model);
    expect(a).toBe(b);
  });
});
