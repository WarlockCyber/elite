import { describe, expect, it, afterEach } from 'vitest';
import {
  alignModelOrientation,
  axisVectorFromKey,
  buildModelFromMesh,
  deserializeCustomModel,
  modelSummary,
  nextCustomModelId,
  parseMeshFile,
  parseObj,
  parseStl,
  serializeCustomModel,
} from '../src/core/modelImport';
import {
  allModels,
  clearCustomModels,
  getCustomModels,
  getModel,
  hasModel,
  modelRadius,
  registerCustomModel,
  unregisterCustomModel,
  type ModelDef,
} from '../src/core/models';
import { factionOfModel } from '../src/core/factions';
import {
  THIRD_PERSON_VIEW,
  makeThirdPersonCamera,
  projectPerspective,
} from '../src/catalog/render3d';
import { getSelectedPlayerShipModelId } from '../src/core/customModels';
import { Game } from '../src/core/game';

const OBJ_SIMPLE = `
# unit tetrahedron with quad face
v 0 0 0
v 2 0 0
v 2 0 2
v 0 0 2
v 1 -2 1
f 1 2 3 4
f 1 2 5
f 2 3 5
f 3 4 5
f 4 1 5
`;

function makeBinaryStl(tris: Array<[number, number, number][]>): Uint8Array {
  const buf = new ArrayBuffer(84 + tris.length * 50);
  const dv = new DataView(buf);
  dv.setUint32(80, tris.length, true);
  let off = 84;
  for (const tri of tris) {
    off += 12; // normal
    for (const v of tri) {
      dv.setFloat32(off, v[0], true);
      dv.setFloat32(off + 4, v[1], true);
      dv.setFloat32(off + 8, v[2], true);
      off += 12;
    }
    off += 2;
  }
  return new Uint8Array(buf);
}

function sampleParams(over: Partial<Parameters<typeof buildModelFromMesh>[1]> = {}) {
  return {
    title: 'Test Ship',
    name: 'TestShip',
    description: 'Тестовый корабль',
    faction: 'trade' as const,
    role: 'trader' as const,
    radius: 1,
    maxSpeed: 24,
    maxEnergy: 120,
    laserChance: 120,
    collisionWorld: 0.8,
    rating: 300,
    bounty: 0,
    cargo: 2,
    launchMask: 1,
    ...over,
  };
}

afterEach(() => {
  clearCustomModels();
});

describe('импорт моделей (OBJ/STL/ship.json)', () => {
  it('OBJ: вершины, грани-полигоны и отрицательные индексы', () => {
    const mesh = parseObj(OBJ_SIMPLE);
    expect(mesh.positions.length).toBe(5);
    // квад 1 2 3 4 → 2 треугольника + 4 треугольника боковых граней
    expect(mesh.triangles.length).toBe(6);
    const neg = parseObj(`
      v 0 0 0
      v 1 0 0
      v 0 1 0
      f -3 -2 -1
      v 0 0 1
      v 2 0 0
      v 2 2 0
      f 4/1/1 5/2/2 2/3/3
    `);
    expect(neg.triangles).toEqual([[0, 1, 2], [3, 4, 1]]);
    expect(() => parseObj('v 0 0 0\nv 1 0 0')).toThrow();
  });

  it('STL: бинарный и ASCII разбираются в треугольники', () => {
    const bin = makeBinaryStl([
      [[0, 0, 0], [1, 0, 0], [0, 1, 0]],
      [[0, 0, 0], [0, 1, 0], [0, 0, 1]],
    ]);
    const m1 = parseStl(bin);
    expect(m1.positions.length).toBe(6);
    expect(m1.triangles).toEqual([[0, 1, 2], [3, 4, 5]]);

    const ascii = `solid test
      facet normal 0 0 1
        outer loop
          vertex 0 0 0
          vertex 1 0 0
          vertex 0 1 0
        endloop
      endfacet
    endsolid test`;
    const m2 = parseStl(new TextEncoder().encode(ascii));
    expect(m2.positions.length).toBe(3);
    expect(m2.triangles).toEqual([[0, 1, 2]]);
  });

  it('parseMeshFile определяет формат по расширению', () => {
    const objMesh = parseMeshFile('ship.obj', OBJ_SIMPLE);
    expect(objMesh.positions.length).toBe(5);
    const stl = makeBinaryStl([[[0, 0, 0], [1, 0, 0], [0, 1, 0]]]);
    const stlMesh = parseMeshFile('ship.stl', stl);
    expect(stlMesh.triangles.length).toBe(1);
    expect(() => parseMeshFile('ship.ply', new Uint8Array([1, 2, 3]))).toThrow();
  });

  it('сборка ModelDef из меша: ориентация, центрирование, масштаб, грани и нормали', () => {
    const rawMesh = parseObj(`
      v 0 0 0
      v 2 0 0
      v 0 2 0
      v 0 0 2
      f 1 2 3
      f 1 2 4
      f 2 3 4
      f 3 1 4
    `);
    const model = buildModelFromMesh(rawMesh, sampleParams({ radius: 1.5, orientation: 'y-up', exhausts: [{ pos: { x: 0, y: 0, z: -1 }, dir: { x: 0, y: 0, z: -1 }, scale: 1.2 }] }));
    expect(model.id).toBeGreaterThanOrEqual(1000);
    expect(model.title).toBe('Test Ship');
    expect(model.custom?.faction).toBe('trade');
    expect(model.faces.length).toBe(4);
    expect(model.normals.length).toBe(4);
    expect(model.vertices.length).toBeGreaterThanOrEqual(4);
    expect(modelRadius(model)).toBeCloseTo(1.5, 4);
    // y-up → y инвертирован; габариты по осям симметричны после центрирования
    const s = modelSummary(model);
    expect(s.triangles).toBe(4);
    expect(s.length).toBeGreaterThan(0);
    expect(s.width).toBeGreaterThan(0);
    expect(s.height).toBeGreaterThan(0);
    // каждая грань — один треугольник с explicit и нормалью
    for (const f of model.faces) {
      expect(f.explicit?.length).toBe(1);
      expect(f.triangles.length).toBe(1);
      expect(f.normal).toBeTruthy();
      const n = f.normal!;
      expect(Math.hypot(n.x, n.y, n.z)).toBeCloseTo(1, 5);
    }
    // масштаб коллизии ×256, энергия/скорость/прочее
    expect(model.collision).toBe(Math.round(0.8 * 256));
    expect(model.maxSpeed).toBe(24);
    expect(model.maxEnergy).toBe(120);
    expect(model.exhausts?.length).toBe(1);
    // фракция и реестр
    registerCustomModel(model);
    expect(getModel(model.id)).toBe(model);
    expect(hasModel(model.id)).toBe(true);
    expect(allModels().some((m) => m.id === model.id)).toBe(true);
    expect(factionOfModel(model.id)).toBe('trade');
  });

  it('ориентации z-up и identity дают разные оси, переворот нормалей инвертирует их', () => {
    const mesh = parseObj('v 0 0 0\nv 3 0 0\nv 0 1 0\nv 0 0 4\nf 1 2 3\nf 1 2 4\nf 2 3 4\nf 3 1 4');
    const yUp = buildModelFromMesh(mesh, sampleParams({ orientation: 'y-up' }));
    const zUp = buildModelFromMesh(mesh, sampleParams({ orientation: 'z-up' }));
    const sy = modelSummary(yUp);
    const sz = modelSummary(zUp);
    // у z-up высота и длина меняются местами относительно y-up (ось Z файла → Y игры)
    expect(sz.height).toBeCloseTo(sy.length, 4);
    expect(sz.length).toBeCloseTo(sy.height, 4);
    const flipped = buildModelFromMesh(mesh, sampleParams({ orientation: 'y-up', flipNormals: true }));
    for (let i = 0; i < yUp.faces.length; i++) {
      const a = yUp.faces[i].normal!;
      const b = flipped.faces[i].normal!;
      expect(a.x).toBeCloseTo(-b.x, 6);
      expect(a.y).toBeCloseTo(-b.y, 6);
      expect(a.z).toBeCloseTo(-b.z, 6);
    }
  });

  it('импортированные грани двусторонние, а отражение Y-up сохраняет внешние нормали', () => {
    // Замкнутый куб, грани обходом CCW снаружи (стандартный STL/OBJ).
    const cube = parseObj([
      'v -1 -1 -1', 'v 1 -1 -1', 'v 1 1 -1', 'v -1 1 -1',
      'v -1 -1 1', 'v 1 -1 1', 'v 1 1 1', 'v -1 1 1',
      'f 5 6 7 8', 'f 1 4 3 2', 'f 1 5 8 4', 'f 2 3 7 6', 'f 4 8 7 3', 'f 1 2 6 5',
    ].join('\n'));
    for (const orientation of ['y-up', 'z-up', 'identity'] as const) {
      const m = buildModelFromMesh(cube, sampleParams({ orientation }));
      let outward = 0;
      for (const f of m.faces) {
        expect(f.twoSided).toBe(true);
        let cx = 0, cy = 0, cz = 0;
        for (const vi of f.vertices) {
          cx += m.vertices[vi].x; cy += m.vertices[vi].y; cz += m.vertices[vi].z;
        }
        const l = Math.hypot(cx, cy, cz) || 1;
        const n = f.normal!;
        if ((n.x * cx + n.y * cy + n.z * cz) / l > 0) outward++;
      }
      // Все 12 треугольников куба смотрят наружу — части граней не пропадают.
      expect(outward).toBe(12);
    }
    // Двусторонность сохраняется в .ship.json и выставляется при регистрации старых моделей.
    const m = buildModelFromMesh(cube, sampleParams());
    const parsed = deserializeCustomModel(serializeCustomModel(m));
    expect(parsed.faces.every((f) => f.twoSided === true)).toBe(true);
    delete parsed.faces[0].twoSided;
    registerCustomModel(parsed);
    expect(getModel(parsed.id).faces[0].twoSided).toBe(true);
    // Грани с twoSided видны с обеих сторон (computeFaceVisibility не отсекает).
    expect(parsed.faces.every((f) => f.twoSided !== false)).toBe(true);
  });

  it('alignModelOrientation: верх и нос модели выравниваются к экранному верху (−Y) и вперёд (+Z)', () => {
    // Коробка: длина 6 вдоль X (нос +X), высота 2 вдоль Z (верх +Z), ширина 2 вдоль Y.
    const positions = [
      { x: 0, y: -1, z: -2 }, { x: 6, y: -1, z: -2 }, { x: 6, y: 1, z: -2 }, { x: 0, y: 1, z: -2 },
      { x: 0, y: -1, z: 0 }, { x: 6, y: -1, z: 0 }, { x: 6, y: 1, z: 0 }, { x: 0, y: 1, z: 0 },
    ];
    const triangles: Array<[number, number, number]> = [
      [4, 5, 6], [4, 6, 7], [0, 1, 2], [0, 2, 3],
      [0, 4, 7], [0, 7, 3], [1, 5, 6], [1, 6, 2],
      [0, 1, 5], [0, 5, 4], [3, 7, 6], [3, 6, 2],
    ];
    const model = buildModelFromMesh({ positions, triangles }, sampleParams({ orientation: 'identity', radius: 1 }));
    const before = modelSummary(model);
    expect(before.length).toBeLessThan(before.width); // длина вдоль X больше, чем вдоль Z
    const k = before.width / 6;
    model.exhausts = [{ pos: { x: before.width / 2, y: 0, z: before.height / 2 }, dir: { x: 1, y: 0, z: 0 }, scale: 1 }];
    // Ось верха +Z, нос +X.
    expect(alignModelOrientation(model, axisVectorFromKey('+Z')!, axisVectorFromKey('+X')!)).toBe(true);
    const after = modelSummary(model);
    // Нос теперь вдоль +Z (длина = прежняя длина по X), верх вдоль −Y (высота = прежняя Z), ширина = прежняя Y.
    expect(after.length).toBeCloseTo(before.width, 4);
    expect(after.height).toBeCloseTo(before.height, 4);
    expect(after.width).toBeCloseTo(before.height, 4);
    const ex = model.exhausts![0];
    expect(ex.pos.z).toBeCloseTo(before.width / 2, 4);   // нос спереди (+Z)
    expect(ex.pos.y).toBeCloseTo(-before.height / 2, 4); // верх — это −Y (вверх экрана)
    expect(ex.dir.z).toBeCloseTo(1, 5);
    expect(ex.dir.x).toBeCloseTo(0, 5);
    expect(Math.hypot(ex.dir.x, ex.dir.y, ex.dir.z)).toBeCloseTo(1, 5);
    // Вершина с прежним верхом (z = max) оказалась на −Y (вверху экрана).
    const minY = Math.min(...model.vertices.map((v) => v.y));
    expect(minY).toBeCloseTo(-k, 4);
    // Одна и та же ось для верха и носа — отказ, геометрия не меняется.
    const snapshot = JSON.stringify(model.vertices);
    expect(alignModelOrientation(model, axisVectorFromKey('+Z')!, axisVectorFromKey('-Z')!)).toBe(false);
    expect(JSON.stringify(model.vertices)).toBe(snapshot);
    // Повторное выравнивание по уже правильным осям (−Y, +Z) — почти без изменений.
    const after2 = JSON.stringify(model.vertices);
    expect(alignModelOrientation(model, axisVectorFromKey('-Y')!, axisVectorFromKey('+Z')!)).toBe(true);
    expect(modelSummary(model).length).toBeCloseTo(after.length, 4);
    expect(after2).not.toBe('');
    expect(axisVectorFromKey('bad')).toBeNull();
  });

  it('вид 5 (третье лицо): камера позади и сверху, модель в кадре, проекция перспективная', () => {
    expect(THIRD_PERSON_VIEW).toEqual({ back: 5.5, up: 2.2, lookAhead: 4, fovDeg: 48 });
    const W = 464, H = 261;
    const cam = makeThirdPersonCamera(W, H);
    // Камера в (0, −up, −back) — сзади и выше корабля в начале координат.
    expect(cam.eye.x).toBeCloseTo(0, 6);
    expect(cam.eye.y).toBeCloseTo(-THIRD_PERSON_VIEW.up, 6);
    expect(cam.eye.z).toBeCloseTo(-THIRD_PERSON_VIEW.back, 6);
    // Ось взгляда направлена вперёд и вниз (к точке (0,0,lookAhead)).
    expect(cam.f.z).toBeGreaterThan(0.9);
    expect(cam.f.y).toBeGreaterThan(0); // в игре +Y — вниз: камера смотрит на корабль сверху вниз
    expect(cam.r.x).toBeCloseTo(1, 5);
    expect(cam.focal).toBeCloseTo((H / 2) / Math.tan((48 * Math.PI) / 360), 6);
    // Центр корабля в кадре, чуть ниже центра (как в игре) и в пределах окна.
    const center = projectPerspective(cam, { x: 0, y: 0, z: 0 });
    expect(center.depth).toBeGreaterThan(0);
    expect(center.x).toBeCloseTo(W / 2, 4);
    expect(center.y).toBeGreaterThan(H / 2);
    expect(center.y).toBeLessThan(H * 0.8);
    // Нос (передняя точка +Z) ближе к камере? Нет: нос дальше от камеры, чем корма,
    // и проецируется выше по экрану; верх (−Y) — выше центра.
    const nose = projectPerspective(cam, { x: 0, y: 0, z: 1 });
    const tail = projectPerspective(cam, { x: 0, y: 0, z: -1 });
    expect(nose.depth).toBeGreaterThan(tail.depth);
    expect(nose.y).toBeLessThan(tail.y);
    const top = projectPerspective(cam, { x: 0, y: -1, z: 0 });
    const bottom = projectPerspective(cam, { x: 0, y: 1, z: 0 });
    expect(top.y).toBeLessThan(bottom.y);
    // Перспектива: одинаковые по размеру объекты ближе — больше (фокус/глубина).
    const pNear = projectPerspective(cam, { x: 0.5, y: 0, z: 0 });
    const pFar = projectPerspective(cam, { x: 0.5, y: 2, z: 0 });
    expect(pNear.depth).toBeLessThan(pFar.depth);
    expect(Math.abs(pNear.x - W / 2)).toBeGreaterThan(Math.abs(pFar.x - W / 2));
    // Корабль типичного радиуса 1 целиком помещается в кадр по высоте.
    const topEdge = projectPerspective(cam, { x: 0, y: -1, z: 0 });
    const bottomEdge = projectPerspective(cam, { x: 0, y: 1, z: 0 });
    expect(topEdge.y).toBeGreaterThanOrEqual(0);
    expect(bottomEdge.y).toBeLessThanOrEqual(H);
  });

  it('ошибки импорта: пустой/слишком большой меш', () => {
    expect(() => buildModelFromMesh({ positions: [], triangles: [] }, sampleParams())).toThrow();
    const tooMany = {
      positions: [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }],
      triangles: Array.from({ length: 40001 }, () => [0, 1, 2] as [number, number, number]),
    };
    expect(() => buildModelFromMesh(tooMany, sampleParams())).toThrow(/много/);
  });

  it('.ship.json: сериализация и обратный разбор, новые id', () => {
    const mesh = parseObj('v 0 0 0\nv 2 0 0\nv 0 2 0\nv 0 0 2\nf 1 2 3\nf 1 2 4\nf 2 3 4\nf 3 1 4');
    const model = buildModelFromMesh(mesh, sampleParams());
    model.exhausts = [{ pos: { x: 0, y: 0, z: -0.5 }, dir: { x: 0, y: 0, z: -1 }, scale: 1 }];
    const json = serializeCustomModel(model);
    const parsed = deserializeCustomModel(json);
    expect(parsed.id).toBe(model.id);
    expect(parsed.title).toBe(model.title);
    expect(parsed.vertices.length).toBe(model.vertices.length);
    expect(parsed.faces.length).toBe(model.faces.length);
    expect(parsed.exhausts?.length).toBe(1);
    expect(parsed.exhausts![0].dir.z).toBeCloseTo(-1, 6);
    const copy = deserializeCustomModel(json, true);
    expect(copy.id).not.toBe(model.id);
    expect(copy.id).toBeGreaterThanOrEqual(1000);
    expect(() => deserializeCustomModel('not json')).toThrow();
    expect(() => deserializeCustomModel('{"model":{}}')).toThrow();
  });

  it('реестр: регистрация, удаление, id с 1000 не пересекаются со встроенными', () => {
    const builtInCount = allModels().length;
    expect(nextCustomModelId()).toBeGreaterThanOrEqual(1000);
    const star: ModelDef = {
      ...getModel(9),
      id: 1000,
      title: 'Star',
      name: 'Star',
      custom: { faction: 'empire', role: 'combat' },
      vertices: [{ x: 0, y: 0, z: 1 }, { x: 1, y: 0, z: 0 }, { x: -1, y: 0, z: 0 }],
      faces: [{ normalIndex: 0, normal: { x: 0, y: -1, z: 0 }, triangles: [[0, 1, 2]], vertices: [0, 1, 2], explicit: [[0, 1, 2]] }],
      normals: [{ x: 0, y: -1, z: 0 }],
      exhausts: [{ pos: { x: 0, y: 0, z: -0.5 }, dir: { x: 0, y: 0, z: -1 } }],
    };
    registerCustomModel(star);
    expect(getCustomModels().length).toBe(1);
    expect(allModels().length).toBe(builtInCount + 1);
    expect(getModel(1000).title).toBe('Star');
    expect(factionOfModel(1000)).toBe('empire');
    expect(factionOfModel(9)).toBe('trade');
    unregisterCustomModel(1000);
    expect(getModel(1000).id).not.toBe(1000); // фолбэк на станцию
    expect(hasModel(1000)).toBe(false);
  });

  it('игра: выбранный корабль по умолчанию Cobra Mk III, кастомные модели попадают в пул спавна', () => {
    const g = new Game();
    g.newGame();
    expect(getSelectedPlayerShipModelId()).toBe(9);
    const ship = g.getPlayerShipObject();
    expect(ship.modelId).toBe(9);

    const custom: ModelDef = {
      ...getModel(9),
      id: 1001,
      title: 'My Trader',
      name: 'MyTrader',
      custom: { faction: 'trade', role: 'trader' },
      vertices: [{ x: 0, y: 0, z: 1 }, { x: 1, y: 0, z: 0 }, { x: -1, y: 0, z: 0 }],
      normals: [{ x: 0, y: -1, z: 0 }],
      faces: [{ normalIndex: 0, normal: { x: 0, y: -1, z: 0 }, triangles: [[0, 1, 2]], vertices: [0, 1, 2], explicit: [[0, 1, 2]] }],
      exhausts: [],
    };
    registerCustomModel(custom);
    const anyG = g as unknown as { pickCustomShipModel(f: string[]): number | null };
    expect(anyG.pickCustomShipModel(['trade'])).toBe(1001);
    expect(anyG.pickCustomShipModel(['pirates'])).toBeNull();
  });
});
