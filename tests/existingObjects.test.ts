import { afterEach, describe, expect, it } from 'vitest';
import {
  allModels,
  clearCustomModels,
  cloneModelDef,
  getBuiltInModel,
  getModel,
  isBuiltInModelId,
  isCustomModel,
  isModelOverridden,
  modelRadius,
  registerCustomModel,
  unregisterCustomModel,
} from '../src/core/models';
import {
  copyGeometryInto,
  parseObj,
  replaceModelGeometryWithMesh,
} from '../src/core/modelImport';
import { factionOfModel } from '../src/core/factions';
import { Game } from '../src/core/game';

const CUBE_OBJ = [
  'v -1 -1 1', 'v 1 -1 1', 'v 1 1 1', 'v -1 1 1',
  'v -1 -1 -1', 'v 1 -1 -1', 'v 1 1 -1', 'v -1 1 -1',
  'f 1 2 3 4', 'f 5 8 7 6', 'f 1 5 6 2', 'f 2 6 7 3', 'f 3 7 8 4', 'f 4 8 5 1',
].join('\n');

afterEach(() => {
  clearCustomModels();
});

describe('редактирование существующих объектов (замена модели встроенных 0–60)', () => {
  it('cloneModelDef делает глубокую копию, не связанную с оригиналом', () => {
    const original = getBuiltInModel(9);
    const copy = cloneModelDef(original);
    expect(copy.id).toBe(original.id);
    expect(copy.vertices.length).toBe(original.vertices.length);
    copy.vertices[0].x += 123;
    if (copy.faces[0].normal) copy.faces[0].normal.x += 5;
    expect(original.vertices[0].x).not.toBe(copy.vertices[0].x);
    expect(original.faces[0].normal?.x).not.toBe(copy.faces[0].normal?.x);
    expect(copy.title).toBe(original.title);
  });

  it('replaceModelGeometryWithMesh: меняет геометрию, сохраняя id, название и характеристики', () => {
    const target = cloneModelDef(getBuiltInModel(9));
    const oldTitle = target.title;
    const oldDesc = target.description;
    const oldSpeed = target.maxSpeed;
    const oldEnergy = target.maxEnergy;
    const oldCollision = target.collision;
    const oldRadius = modelRadius(target);
    // Точки старой геометрии при замене очищаются.
    target.hardpoints = [{ x: 0.1, y: 0, z: 0.2 }];
    target.exhausts = [{ pos: { x: 0, y: 0, z: -1 }, dir: { x: 0, y: 0, z: -1 }, scale: 1 }];

    const mesh = parseObj(CUBE_OBJ);
    replaceModelGeometryWithMesh(target, mesh, {
      orientation: 'y-up',
      radius: oldRadius,
      sourceFile: 'new-cobra.obj',
    });

    expect(target.id).toBe(9);
    expect(target.title).toBe(oldTitle);
    expect(target.description).toBe(oldDesc);
    expect(target.maxSpeed).toBe(oldSpeed);
    expect(target.maxEnergy).toBe(oldEnergy);
    expect(target.collision).toBe(oldCollision);
    expect(target.custom).toBeUndefined();
    // Куб: 8 вершин, 12 треугольных граней, радиус — прежний радиус объекта.
    expect(target.vertices.length).toBe(8);
    expect(target.faces.length).toBe(12);
    expect(target.vertexCount).toBe(8);
    expect(target.edgeCount).toBeGreaterThan(0);
    expect(modelRadius(target)).toBeCloseTo(oldRadius, 4);
    expect(target.faces.every((f) => f.twoSided === true)).toBe(true);
    // Точки старой модели сброшены (новая геометрия — новые точки).
    expect(target.hardpoints).toEqual([]);
    expect(target.exhausts).toEqual([]);
  });

  it('replaceModelGeometryWithMesh масштабирует меш под заданный радиус объекта', () => {
    const target = cloneModelDef(getBuiltInModel(0));
    replaceModelGeometryWithMesh(target, parseObj(CUBE_OBJ), { orientation: 'identity', radius: 2.5 });
    expect(modelRadius(target)).toBeCloseTo(2.5, 4);
    expect(target.id).toBe(0);
    expect(target.faces.length).toBe(12);
  });

  it('copyGeometryInto переносит геометрию и точки из .ship.json-модели с масштабом', () => {
    const target = cloneModelDef(getBuiltInModel(23)); // крейсер с турелями
    const source = cloneModelDef(getBuiltInModel(9));
    source.exhausts = [{ pos: { x: 0, y: 0, z: -1 }, dir: { x: 0, y: 0, z: -1 }, scale: 1 }];
    source.hardpoints = [{ x: 1, y: 0, z: 0 }];
    const sourceRadius = modelRadius(source);
    copyGeometryInto(target, source, { radius: 3, copyMarkers: true });
    expect(target.id).toBe(23);
    expect(target.vertices.length).toBe(source.vertices.length);
    expect(target.faces.length).toBe(source.faces.length);
    expect(modelRadius(target)).toBeCloseTo(3, 4);
    expect(target.exhausts?.length).toBe(1);
    expect(target.hardpoints?.length).toBe(1);
    expect(target.hardpoints![0].x).toBeCloseTo((1 / sourceRadius) * 3, 4);
    // Исходная модель не изменилась.
    expect(modelRadius(source)).toBeCloseTo(sourceRadius, 5);
  });

  it('реестр: замена встроенной модели подменяет её в allModels без дублей', () => {
    const builtInCount = allModels().length;
    const builtIn = getBuiltInModel(9);
    const before = builtIn.vertices.length;
    const override = cloneModelDef(builtIn);
    replaceModelGeometryWithMesh(override, parseObj(CUBE_OBJ), { orientation: 'identity', radius: 0.5 });
    registerCustomModel(override);

    expect(isBuiltInModelId(9)).toBe(true);
    expect(isModelOverridden(9)).toBe(true);
    expect(isCustomModel(9)).toBe(false);
    expect(getModel(9)).toBe(override);
    expect(getBuiltInModel(9).vertices.length).toBe(before);
    expect(allModels().length).toBe(builtInCount);
    expect(allModels().filter((m) => m.id === 9).length).toBe(1);
    expect(allModels().find((m) => m.id === 9)).toBe(override);
    // Фракция встроенного объекта остаётся прежней (Cobra Mk III — Торговая лига).
    expect(factionOfModel(9)).toBe('trade');

    unregisterCustomModel(9);
    expect(isModelOverridden(9)).toBe(false);
    expect(getModel(9).vertices.length).toBe(before);
  });

  it('игра использует заменённую модель встроенного объекта', () => {
    const override = cloneModelDef(getBuiltInModel(9));
    replaceModelGeometryWithMesh(override, parseObj(CUBE_OBJ), { orientation: 'identity', radius: 0.5 });
    registerCustomModel(override);

    const g = new Game();
    g.newGame();
    const ship = g.getPlayerShipObject();
    expect(ship.modelId).toBe(9);
    expect(ship.model).toBe(override);
    expect(ship.model.vertices.length).toBe(8);
    // В пул пользовательских кораблей замена встроенной модели не попадает.
    const anyG = g as unknown as { pickCustomShipModel(f: string[]): number | null };
    expect(anyG.pickCustomShipModel(['trade', 'empire', 'pirates'])).toBeNull();
  });
});
