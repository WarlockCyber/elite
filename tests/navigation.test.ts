import { describe, expect, it, vi } from 'vitest';
import {
  Game,
  CRUISER_GUARD_RADIUS,
  HYPER_ARRIVAL_MAX_DISTANCE,
  HYPER_ARRIVAL_MIN_DISTANCE,
  J_DRIVE_STEP,
  J_MINING_BLOCK_RANGE,
  MINING_ASTEROID_COUNT_MAX,
  MINING_ASTEROID_COUNT_MIN,
  MINING_ASTEROID_MAX_DISTANCE,
  MINING_ASTEROID_MIN_DISTANCE,
  MINING_ASTEROID_MODEL_ID,
  MINING_ASTEROID_NAMES,
  MINING_RESOURCES,
  PIRATE_CARRIER_MODEL_ID,
  add,
  dot,
  len,
  norm,
  scale,
  sub,
  STATIONARY_SLOT_BASE,
  stationaryIndexFromSlot,
  type InputFrame,
} from '../src/core/game';
import { getModel, modelRadius } from '../src/core/models';
import { pickSystemMapObject, selectionFrameBox } from '../src/render/systemMap';
import {
  ASTEROID_BEACON_FLASH,
  ASTEROID_BEACON_PERIOD,
  asteroidBeaconIntensity,
  asteroidBeaconWorld,
} from '../src/render/asteroidBeacon';

const idle = (over: Partial<InputFrame> = {}): InputFrame => ({
  yaw: 0, pitch: 0, accelerate: 0, brake: 0, fire: false, ...over,
});

type Internals = {
  completeJump(): void;
  hitObject(slot: number, power: number, source: 'laser' | 'missile' | 'bomb', byPlayer?: boolean): void;
  hitStationary(slot: number, power: number, source: 'laser' | 'missile' | 'bomb', byPlayer: boolean): void;
  player: { jumpTarget: number[] | null };
};

function flightGame(): Game {
  const g = new Game();
  g.newGame();
  g.launchFromStation(true);
  for (let i = 0; i < 50; i++) g.step(idle());
  g.player.tunnelPhase = 0;
  g.player.controlsLocked = false;
  g.player.pos = { x: 0, y: 0, z: 0 };
  g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
  g.player.flightSpeed = 0;
  g.player.inputSpeed = 0;
  g.player.inputYaw = 0;
  g.player.inputPitch = 0;
  g.player.flightYaw = 0;
  g.player.flightPitch = 0;
  g.spawnCounter = 1_000_000;
  return g;
}

function jumpTo(g: Game, seed: number[]): void {
  const anyG = g as unknown as Internals;
  anyG.player.jumpTarget = [...seed];
  anyG.completeJump();
  g.player.tunnelPhase = 0;
  g.player.controlsLocked = false;
  g.player.flightSpeed = 0;
  g.player.inputSpeed = 0;
}

describe('гиперпрыжок: выход далеко от базы', () => {
  it('после прыжка корабль далеко от планеты (1200–3000) и носом к базе', () => {
    const g = new Game();
    g.newGame();
    const other = g.getGalaxySystems().find((s) => s.name !== g.currentName)!;
    jumpTo(g, other.seed);
    const station = g.objects[0]!;
    const planet = g.celestial.find((b) => b.kind === 'planet')!;
    const planetDist = len(sub(g.player.pos, planet.pos));
    expect(planetDist).toBeGreaterThanOrEqual(HYPER_ARRIVAL_MIN_DISTANCE - 0.01);
    expect(planetDist).toBeLessThanOrEqual(HYPER_ARRIVAL_MAX_DISTANCE + 0.01);
    expect(len(sub(g.player.pos, station.pos))).toBeGreaterThan(1000);
    // Точка выхода запомнена — она ограничивает зону появления пиратов.
    expect(g.jumpExitPos).toEqual(g.player.pos);
    // Нос смотрит на базу/станцию.
    const toBase = norm(sub(station.pos, g.player.pos));
    expect(dot(g.player.basis.f, toBase)).toBeGreaterThan(0.99);
    // Вне охранной зоны станции и крейсера — по пути возможны встречи.
    expect(g.isStationProtected()).toBe(false);
    expect(g.isInCruiserGuardZone(g.player.pos)).toBe(false);
    for (const b of g.celestial) {
      expect(len(sub(g.player.pos, b.pos))).toBeGreaterThan(b.radius * 2.5);
    }
    // В системе есть стационарные объекты, в т.ч. база.
    const map = g.getSystemMapObjects();
    expect(map.some((o) => o.id === 'station' && o.kind === 'station')).toBe(true);
    expect(map.filter((o) => o.kind === 'miningAsteroid').length).toBeGreaterThanOrEqual(MINING_ASTEROID_COUNT_MIN);
  });

  it('случайные встречи при прыжке появляются вокруг игрока, а не у станции', () => {
    const g = new Game();
    g.newGame();
    const other = g.getGalaxySystems().find((s) => s.name !== g.currentName)!;
    const seen: Array<{ x: number; y: number; z: number }> = [];
    const spy = vi.spyOn(g, 'spawnTraffic').mockImplementation(() => {
      seen.push({ ...g.player.pos });
    });
    jumpTo(g, other.seed);
    spy.mockRestore();
    expect(seen.length).toBeGreaterThan(0);
    const station = g.objects[0]!;
    // В момент появления встречи игрок уже далеко от станции (дистанция выхода).
    expect(len(sub(seen[0], station.pos))).toBeGreaterThan(1000);
    expect(len(sub(seen[0], g.player.pos))).toBeLessThan(1e-6);
    // И сама встреча при спавне ставится впереди игрока, а не возле станции.
    expect(len(sub(g.player.pos, station.pos))).toBeGreaterThan(1000);
  });

  it('в каждой системе 3–6 астероидов с шахтой на удалении 1200–3000 от планеты, одинаково при повторном входе', () => {
    const g = new Game();
    g.newGame();
    const systems = g.getGalaxySystems().slice(0, 4);
    for (const s of systems) {
      jumpTo(g, s.seed);
      const count = g.stationaryObjects.length;
      expect(count).toBeGreaterThanOrEqual(MINING_ASTEROID_COUNT_MIN);
      expect(count).toBeLessThanOrEqual(MINING_ASTEROID_COUNT_MAX);
      const planet = g.celestial.find((b) => b.kind === 'planet')!;
      for (const o of g.stationaryObjects) {
        expect(o.modelId).toBe(MINING_ASTEROID_MODEL_ID);
        expect(o.special).toBe('miningAsteroid');
        expect(o.kind).toBe('asteroid');
        expect(o.speed).toBe(0);
        const d = len(sub(o.pos, planet.pos));
        expect(d).toBeGreaterThanOrEqual(MINING_ASTEROID_MIN_DISTANCE - 0.01);
        expect(d).toBeLessThanOrEqual(MINING_ASTEROID_MAX_DISTANCE + 0.01);
      }
    }
    // Повторный вход в ту же систему даёт те же позиции.
    const target = systems[1];
    jumpTo(g, target.seed);
    const first = g.stationaryObjects.map((o) => ({ x: o.pos.x, y: o.pos.y, z: o.pos.z }));
    const other = systems[2];
    jumpTo(g, other.seed);
    jumpTo(g, target.seed);
    const second = g.stationaryObjects.map((o) => ({ x: o.pos.x, y: o.pos.y, z: o.pos.z }));
    expect(second).toEqual(first);
  });
});

describe('J-двигатель и астероиды', () => {
  function jSetup(): Game {
    const g = flightGame();
    g.objects[0]!.pos = { x: 0, y: 0, z: -1000 };
    g.celestial = [];
    g.objects.fill(null, 1, 8);
    return g;
  }

  it('обычный астероид на пути не выключает J-двигатель', () => {
    const g = jSetup();
    g.stationaryObjects = [];
    g.spawnObject(1, 6, { kind: 'asteroid', pos: { x: 0, y: 0, z: 10 }, speed: 0 });
    g.step(idle({ fastTravel: true }));
    expect(g.fastTravelActive).toBe(true);
    expect(g.player.pos.z - 0).toBeGreaterThan(J_DRIVE_STEP - 0.1);
    expect(g.player.pos.z).toBeLessThan(J_DRIVE_STEP + 0.1);
    expect(g.objects[1]).toBeNull(); // окружение очищено
  });

  it('большой астероид с шахтой рядом блокирует J-двигатель', () => {
    const g = jSetup();
    const mining = g.stationaryObjects[0];
    expect(mining).toBeTruthy();
    mining.pos = { x: 0, y: 0, z: 10 };
    mining.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
    g.stationaryObjects = [mining];
    const z0 = g.player.pos.z;
    g.step(idle({ fastTravel: true }));
    expect(g.miningAsteroidBlocksJ()).toBe(true);
    expect(g.fastTravelActive).toBe(false);
    expect(Math.abs(g.player.pos.z - z0)).toBeLessThan(0.1);
    expect(g.stationaryObjects.length).toBe(1);
  });

  it('астероид с шахтой в стороне от курса блокирует J, как корабль; вдали — не мешает и не стирается', () => {
    const g = jSetup();
    const mining = g.stationaryObjects[0];
    mining.pos = { x: 35, y: 0, z: 12 };
    g.stationaryObjects = [mining];
    const z0 = g.player.pos.z;
    g.step(idle({ fastTravel: true }));
    expect(g.miningAsteroidBlocksJ()).toBe(true);
    expect(g.fastTravelActive).toBe(false);
    expect(Math.abs(g.player.pos.z - z0)).toBeLessThan(0.1);
    expect(g.stationaryObjects).toContain(mining);
    // На расстоянии больше радиуса видимости/сканера астероид J не мешает
    mining.pos = { x: J_MINING_BLOCK_RANGE + mining.radius + 40, y: 0, z: 12 };
    expect(g.miningAsteroidBlocksJ()).toBe(false);
    g.step(idle({ fastTravel: true }));
    expect(g.fastTravelActive).toBe(true);
    expect(g.player.pos.z - z0).toBeGreaterThan(J_DRIVE_STEP - 0.1);
    expect(g.player.pos.z - z0).toBeLessThan(J_DRIVE_STEP + 0.1);
    expect(g.stationaryObjects).toContain(mining);
    expect(g.stationaryObjects.length).toBe(1);
  });

  it('астероид с шахтой позади рядом блокирует J, а далёкий позади — нет', () => {
    const g = jSetup();
    const mining = g.stationaryObjects[0];
    mining.pos = { x: 3, y: 0, z: -4 };
    g.stationaryObjects = [mining];
    expect(g.miningAsteroidBlocksJ()).toBe(true);
    g.step(idle({ fastTravel: true }));
    expect(g.fastTravelActive).toBe(false);
    mining.pos = { x: 250, y: 0, z: -250 };
    expect(g.miningAsteroidBlocksJ()).toBe(false);
    g.step(idle({ fastTravel: true }));
    expect(g.fastTravelActive).toBe(true);
  });

  it('J-двигатель сдвигает игрока ровно на шаг и блокируется при появлении корабля', () => {
    const g = jSetup();
    g.stationaryObjects = [];
    g.step(idle({ fastTravel: true }));
    expect(g.player.pos.z).toBeGreaterThan(J_DRIVE_STEP - 0.1);
    expect(g.player.pos.z).toBeLessThan(J_DRIVE_STEP + 0.1);
    g.spawnObject(2, 9, { pos: { x: 0, y: 0, z: 20 }, speed: 0 });
    const pos = { ...g.player.pos };
    g.step(idle({ fastTravel: true }));
    expect(g.fastTravelActive).toBe(false);
    expect(Math.abs(g.player.pos.z - pos.z)).toBeLessThan(0.1);
  });
});

describe('тактическая карта системы', () => {
  it('содержит базу, астероиды с шахтой и выбранный объект; цель сбрасывается при прыжке', () => {
    const g = flightGame();
    const objects = g.getSystemMapObjects();
    expect(objects[0].id).toBe('station');
    expect(objects[0].kind).toBe('station');
    const mining = objects.filter((o) => o.kind === 'miningAsteroid');
    expect(mining.length).toBe(g.stationaryObjects.length);
    expect(mining[0].id).toBe('mining:0');
    expect(mining[0].title).toMatch(/^Шахта «.+»$/);
    expect(mining[0].color).toBe('#ffb347');
    // У каждой шахты свой ресурс и описание с названием астероида.
    for (const m of mining) {
      expect(m.resource && MINING_RESOURCES).toContain(m.resource);
      expect(m.description).toContain(m.resource!);
      expect(m.description).toContain(m.title.replace('Шахта «', '').replace('»', ''));
    }
    expect(new Set(mining.map((m) => m.resource)).size).toBe(mining.length);
    expect(g.navTargetId).toBeNull();
    expect(g.getNavTarget()).toBeNull();

    const targetObj = mining[mining.length - 1];
    const targetId = targetObj.id;
    expect(g.setNavTarget(targetId)).toBe(true);
    expect(g.navTargetId).toBe(targetId);
    const nav = g.getNavTarget();
    expect(nav).toBeTruthy();
    expect(nav!.id).toBe(targetId);
    expect(nav!.pos).toEqual(targetObj.pos);

    expect(g.setNavTarget('no-such-object')).toBe(false);
    expect(g.navTargetId).toBe(targetId);

    expect(g.setNavTarget('station')).toBe(true);
    expect(g.getNavTarget()!.kind).toBe('station');

    // Выделение объекта на карте (для рамки на HUD) хранится в игре.
    expect(g.selectedMapObjectId).toBeNull();
    expect(g.getSelectedMapObject()).toBeNull();
    expect(g.setSelectedMapObject('no-such-object')).toBe(false);
    expect(g.setSelectedMapObject(targetId)).toBe(true);
    expect(g.selectedMapObjectId).toBe(targetId);
    const sel = g.getSelectedMapObject();
    expect(sel).toBeTruthy();
    expect(sel!.id).toBe(targetId);
    expect(sel!.pos).toEqual(targetObj.pos);
    expect(g.setSelectedMapObject('station')).toBe(true);
    expect(g.getSelectedMapObject()!.kind).toBe('station');

    // Прыжок в другую систему сбрасывает выбранную цель и выделение.
    const other = g.getGalaxySystems().find((s) => s.name !== g.currentName)!;
    jumpTo(g, other.seed);
    expect(g.navTargetId).toBeNull();
    expect(g.getNavTarget()).toBeNull();
    expect(g.selectedMapObjectId).toBeNull();
    expect(g.getSelectedMapObject()).toBeNull();

    g.setNavTarget(null);
    expect(g.navTargetId).toBeNull();
  });

  it('попадание мышью в центр карты выбирает станцию', () => {
    const g = flightGame();
    const rect = { x: 0, y: 0, w: 400, h: 400 };
    const picked = pickSystemMapObject(g, rect, 200, 200, 20, false);
    expect(picked).toBeTruthy();
    expect(picked!.id).toBe('station');
    // Вдали от объектов — ничего не выбрано.
    expect(pickSystemMapObject(g, rect, 5, 5, 6, false)).toBeNull();
  });

  it('астероид с шахтой построен из корпуса станции: новые вершины, искажение по оси, турели и маячок на поверхности', () => {
    const model = getModel(MINING_ASTEROID_MODEL_ID);
    const station = getModel(0);
    expect(model.title).toBe('Шахта на астероиде');
    expect(model.faces.length).toBeGreaterThan(0);
    expect(model.faces.length).toBeLessThan(200);
    // Размер астероида равен размеру станции.
    expect(modelRadius(model)).toBeCloseTo(modelRadius(station), 5);
    // В основе — 12 вершин корпуса станции + новые вершины в центрах граней.
    expect(model.vertices.length).toBeGreaterThan(12);
    expect(model.vertices.length).toBeLessThan(station.vertices.length + 20);
    // 4 точки с лазерами (турели системы защиты) — ровно на вершинах поверхности,
    // а не в воздухе.
    expect(model.hardpoints?.length).toBe(4);
    for (const hp of model.hardpoints!) {
      const onSurface = model.vertices.some((v) => Math.hypot(v.x - hp.x, v.y - hp.y, v.z - hp.z) < 1e-6);
      expect(onSurface).toBe(true);
    }
    // Маячок тоже на вершине поверхности (верхняя грань, отрицательный Y).
    expect(model.beacons?.length).toBe(1);
    const beacon = model.beacons![0];
    expect(model.vertices.some((v) => Math.hypot(v.x - beacon.x, v.y - beacon.y, v.z - beacon.z) < 1e-6)).toBe(true);
    expect(beacon.y).toBeLessThan(-modelRadius(model) * 0.5);
    // Вершины на разном удалении — неровная глыба, а не шар/коробка.
    const radii = model.vertices.map((v) => Math.hypot(v.x, v.y, v.z));
    expect(Math.min(...radii)).toBeLessThan(Math.max(...radii) * 0.85);
    // Нормали граней направлены наружу от центра.
    for (const f of model.faces) {
      expect(f.normal).toBeTruthy();
      expect(f.explicit?.length).toBeGreaterThan(0);
      let cx = 0, cy = 0, cz = 0;
      for (const vi of f.vertices) {
        cx += model.vertices[vi].x; cy += model.vertices[vi].y; cz += model.vertices[vi].z;
      }
      const n = f.vertices.length;
      expect(f.normal!.x * cx / n + f.normal!.y * cy / n + f.normal!.z * cz / n).toBeGreaterThan(0);
    }
  });

  it('у каждой шахты в системе своё название по астероиду и свой ресурс', () => {
    const g = flightGame();
    const names: string[] = [];
    const resources: string[] = [];
    for (const o of g.stationaryObjects) {
      expect(o.customTitle).toMatch(/^Шахта «.+»$/);
      const astName = o.customTitle!.replace('Шахта «', '').replace('»', '');
      expect(MINING_ASTEROID_NAMES).toContain(astName);
      expect(o.resource).toBeTruthy();
      expect(MINING_RESOURCES).toContain(o.resource!);
      expect(o.customDescription).toContain(astName);
      expect(o.customDescription).toContain(o.resource!);
      names.push(astName);
      resources.push(o.resource!);
    }
    expect(new Set(names).size).toBe(names.length);
    expect(new Set(resources).size).toBe(resources.length);
    // Названия и ресурсы детерминированы: при повторном входе те же.
    const first = g.stationaryObjects.map((o) => `${o.customTitle}:${o.resource}`);
    const targetSeed = [...g.commander.systemSeed];
    const other = g.getGalaxySystems().find((s) => s.name !== g.currentName)!;
    jumpTo(g, other.seed);
    jumpTo(g, targetSeed);
    const second = g.stationaryObjects.map((o) => `${o.customTitle}:${o.resource}`);
    expect(second).toEqual(first);
  });

  it('выделенный на карте объект остаётся выделенным: шахта неразрушима', () => {
    const g = flightGame();
    const mining = g.stationaryObjects[0];
    mining.pos = { x: 0, y: 0, z: 10 };
    g.stationaryObjects = [mining];
    expect(g.setSelectedMapObject('mining:0')).toBe(true);
    expect(g.getSelectedMapObject()!.id).toBe('mining:0');
    const e0 = mining.energy;
    (g as unknown as Internals).hitObject(STATIONARY_SLOT_BASE, 400, 'laser', true);
    expect(mining.active).toBe(true);
    expect(mining.exploding).toBe(false);
    expect(mining.energy).toBe(e0);
    expect(g.getSelectedMapObject()!.id).toBe('mining:0');
    expect(g.getSystemMapObjects().some((o) => o.id === 'mining:0')).toBe(true);
  });

  it('астероид с шахтой берётся в прицел, не разрушается и включает оборону по игроку', () => {
    const g = flightGame();
    const mining = g.stationaryObjects[0];
    mining.pos = { x: 0, y: 0, z: 8 };
    g.stationaryObjects = [mining];
    g.player.pos = { x: 0, y: 0, z: 0 };
    g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
    const aim = g.findAimTarget(40, 0.1);
    expect(aim).toBeTruthy();
    expect(aim!.slot).toBe(STATIONARY_SLOT_BASE);
    expect(aim!.obj).toBe(mining);
    expect(stationaryIndexFromSlot(aim!.slot)).toBe(0);
    const e0 = mining.energy;
    (g as unknown as Internals).hitObject(STATIONARY_SLOT_BASE, 40, 'laser', true);
    expect(mining.energy).toBe(e0); // урона нет
    expect(mining.active).toBe(true);
    expect(g.fragments.length).toBeGreaterThan(0);
    expect(mining.defenseTargetSlot).toBe(-1); // система защиты навелась на игрока
    // Даже огромный урон не разрушает шахту.
    for (let i = 0; i < 20; i++) (g as unknown as Internals).hitObject(STATIONARY_SLOT_BASE, 500, 'laser', true);
    expect(mining.active).toBe(true);
    expect(mining.exploding).toBe(false);
    expect(mining.energy).toBe(e0);
    expect(g.getSystemMapObjects().some((o) => o.kind === 'miningAsteroid')).toBe(true);
  });

  it('случайная ракета игрока по шахте не разрушает её и поднимает оборону', () => {
    const g = flightGame();
    const mining = g.stationaryObjects[0];
    mining.pos = { x: 0, y: 0, z: 10 };
    g.stationaryObjects = [mining];
    const e0 = mining.energy;
    (g as unknown as Internals).hitStationary(STATIONARY_SLOT_BASE, 90, 'missile', true);
    expect(mining.active).toBe(true);
    expect(mining.energy).toBe(e0);
    expect(mining.defenseTargetSlot).toBe(-1);
  });

  it('оборона шахты стреляет по игроку, открывшему огонь, и по вражеским кораблям', () => {
    const g = flightGame();
    const mining = g.stationaryObjects[0];
    mining.pos = { x: 0, y: 0, z: 20 };
    g.stationaryObjects = [mining];
    g.objects[0]!.pos = { x: 0, y: 0, z: -1000 };
    g.celestial = [];
    g.objects.fill(null, 1, 8);
    g.spawnCounter = 1_000_000;
    g.player.pos = { x: 0, y: 0, z: 0 };
    g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
    g.player.frontShield = 160;
    g.player.rearShield = 160;
    g.player.damageFront = 0;
    g.player.damageRear = 0;
    (g as unknown as Internals).hitObject(STATIONARY_SLOT_BASE, 30, 'laser', true);
    expect(mining.defenseTargetSlot).toBe(-1);
    let damaged = false;
    for (let i = 0; i < 400 && !damaged; i++) {
      g.step(idle());
      g.player.pos = { x: 0, y: 0, z: 0 };
      damaged = g.player.damageFront > 0 || g.player.damageRear > 0
        || g.player.frontShield < 160 || g.player.rearShield < 160;
    }
    expect(damaged).toBe(true);
    expect(mining.active).toBe(true);
    expect(mining.energy).toBe(mining.maxEnergy);
  });

  it('пират атакует шахту, а её оборона отвечает огнём', () => {
    const g = flightGame();
    const mining = g.stationaryObjects[0];
    mining.pos = { x: 0, y: 0, z: 60 };
    g.stationaryObjects = [mining];
    g.objects[0]!.pos = { x: 0, y: 0, z: -1000 };
    g.celestial = [];
    g.objects.fill(null, 1, 8);
    g.spawnCounter = 1_000_000;
    g.player.pos = { x: 0, y: 0, z: 0 };
    g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
    const pirate = g.spawnObject(1, 16, { pos: { x: 0, y: 0, z: 45 }, speed: 0 });
    pirate.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
    pirate.hostility |= 4;
    pirate.laserTimer = 0;
    const e0 = pirate.energy;
    let defenseWarned = false;
    let pirateDamaged = false;
    for (let i = 0; i < 900 && !(defenseWarned && pirateDamaged); i++) {
      g.step(idle());
      if (mining.defenseWarned) defenseWarned = true;
      const p = g.objects[1];
      if (!p || p.energy < e0) pirateDamaged = true;
    }
    expect(defenseWarned).toBe(true);
    expect(pirateDamaged).toBe(true);
    expect(mining.active).toBe(true);
    expect(mining.energy).toBe(mining.maxEnergy);
    // Оборона не бьёт по игроку, который не стрелял по шахте.
    expect(mining.defenseTargetSlot).not.toBe(-1);
    expect(g.player.damageFront).toBe(0);
    expect(g.player.damageRear).toBe(0);
  });

  it('столкновение игрока с астероидом с шахтой уничтожает корабль, астероид цел', () => {
    const g = flightGame();
    const mining = g.stationaryObjects[0];
    mining.pos = { x: 0, y: 0, z: 1.0 };
    g.stationaryObjects = [mining];
    g.player.pos = { x: 0, y: 0, z: 0 };
    g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
    g.player.flightSpeed = 0;
    g.player.inputSpeed = 0;
    g.player.frontShield = 160;
    g.player.rearShield = 160;
    g.player.damageFront = 0;
    g.step(idle());
    expect(g.player.dead).toBe(true);
    expect(g.gameoverReason).toContain('астероид');
    expect(mining.active).toBe(true);
    expect(mining.exploding).toBe(false);
    expect(g.messages.some((m) => m.text.includes('СТОЛКНОВЕНИЕ С АСТЕРОИДОМ С ШАХТОЙ'))).toBe(true);
  });

  it('выход из гиперпрыжка не попадает внутрь астероида с шахтой', () => {
    for (const sys of new Game().getGalaxySystems().slice(0, 12)) {
      const g = new Game();
      g.newGame();
      jumpTo(g, sys.seed);
      for (const o of g.stationaryObjects) {
        if (!o.active) continue;
        expect(len(sub(g.player.pos, o.pos))).toBeGreaterThan(o.radius + 2);
      }
    }
  });
});

describe('пираты: охранная зона крейсера и размер группы', () => {
  function flightInLave(): Game {
    const g = new Game();
    g.newGame();
    g.launchFromStation(true);
    for (let i = 0; i < 50; i++) g.step(idle());
    g.player.tunnelPhase = 0;
    g.player.controlsLocked = false;
    g.player.flightSpeed = 0;
    g.player.inputSpeed = 0;
    g.commander.government = 0; // анархия: пиратский бросок срабатывает часто
    g.spawnCounter = 1_000_000;
    return g;
  }

  it('пиратская матка выпускает от 2 до 6 рейдеров; все вне охранной зоны и не дальше точки выхода', () => {
    const g = flightInLave();
    const st = g.objects[0]!;
    expect(g.policeCruiser?.active).toBe(true);
    const dir = { x: 0, y: 0, z: 1 };
    const exitPos = add(st.pos, scale(dir, 2000));
    g.jumpExitPos = { ...exitPos };
    g.player.pos = { ...exitPos };
    g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: -1, z: 0 }, f: { x: 0, y: 0, z: -1 } };
    const exitDist = len(sub(exitPos, st.pos));
    // Дожидаемся появления матки-носителя.
    let carrier: (typeof g.objects)[number] = null;
    for (let i = 0; i < 400 && !carrier; i++) {
      g.objects.fill(null, 1, 8);
      g.player.pos = { ...exitPos };
      g.spawnTraffic();
      carrier = g.objects.find((o) => !!o && o.pirateCarrier) ?? null;
    }
    expect(carrier).toBeTruthy();
    expect(carrier!.modelId).toBe(PIRATE_CARRIER_MODEL_ID);
    expect(g.isInCruiserGuardZone(carrier!.pos)).toBe(false);
    expect(len(sub(carrier!.pos, st.pos))).toBeLessThanOrEqual(exitDist + 0.001);
    // Убираем остальные объекты, оставляем матку; ждём выпуска всех рейдеров.
    for (let i = 1; i <= 8; i++) if (g.objects[i] && g.objects[i] !== carrier) g.objects[i] = null;
    const raiderSlots = new Set<number>();
    let allAllowed = true;
    for (let frame = 0; frame < 900 && (carrier!.raidersLaunched ?? 0) < (carrier!.raiderTotal ?? 0); frame++) {
      g.spawnCounter = 1_000_000;
      g.player.pos = { ...exitPos };
      g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: -1, z: 0 }, f: { x: 0, y: 0, z: -1 } };
      g.step(idle());
      // Игрок в тесте не должен погибнуть от рейдеров.
      g.player.frontShield = 160;
      g.player.rearShield = 160;
      g.player.damageFront = 0;
      g.player.damageRear = 0;
      g.player.dead = false;
      for (const o of g.objects) {
        if (!o || !o.pirateRaider || raiderSlots.has(o.slot)) continue;
        raiderSlots.add(o.slot);
        if (g.isInCruiserGuardZone(o.pos) || len(sub(o.pos, st.pos)) > exitDist + 0.001) allAllowed = false;
      }
    }
    expect(raiderSlots.size).toBeGreaterThanOrEqual(2);
    expect(raiderSlots.size).toBeLessThanOrEqual(6);
    expect(raiderSlots.size).toBe(carrier!.raiderTotal);
    expect(allAllowed).toBe(true);
  });

  it('в охранной зоне полицейского крейсера пираты не появляются', () => {
    const g = flightInLave();
    const st = g.objects[0]!;
    const inside = add(st.pos, { x: 0, y: 0, z: 60 });
    g.player.pos = { ...inside };
    expect(g.isStationProtected()).toBe(false);
    expect(g.isInCruiserGuardZone(inside)).toBe(true);
    expect(g.pirateSpawnAllowedAt(inside)).toBe(false);
    expect(g.pirateSpawnAllowedAt(add(st.pos, { x: 0, y: 0, z: CRUISER_GUARD_RADIUS - 1 }))).toBe(false);
    expect(g.pirateSpawnAllowedAt(add(st.pos, { x: 0, y: 0, z: CRUISER_GUARD_RADIUS + 1 }))).toBe(true);
    const spy = vi.spyOn(g as unknown as { spawnGroup(): void }, 'spawnGroup');
    for (let i = 0; i < 300; i++) {
      g.objects.fill(null, 1, 8);
      g.player.pos = { ...inside };
      g.spawnTraffic();
    }
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('пираты появляются только между точкой выхода игрока и охранной зоной', () => {
    const g = flightInLave();
    const st = g.objects[0]!;
    const dir = { x: 0, y: 0, z: 1 };
    const exitPos = add(st.pos, scale(dir, 2000));
    const exitDist = len(sub(exitPos, st.pos));
    g.jumpExitPos = { ...exitPos };

    // Игрок ушёл дальше точки выхода — пиратов нет.
    const beyond = add(st.pos, scale(dir, exitDist + 300));
    const spy = vi.spyOn(g as unknown as { spawnGroup(): void }, 'spawnGroup');
    for (let i = 0; i < 300; i++) {
      g.objects.fill(null, 1, 8);
      g.player.pos = { ...beyond };
      g.spawnTraffic();
    }
    expect(spy).not.toHaveBeenCalled();

    // Возвращаемся в коридор между охранной зоной и точкой выхода — группа появляется.
    const corridor = add(st.pos, scale(dir, (CRUISER_GUARD_RADIUS + exitDist) / 2));
    spy.mockClear();
    for (let i = 0; i < 300 && spy.mock.calls.length === 0; i++) {
      g.objects.fill(null, 1, 8);
      g.player.pos = { ...corridor };
      g.player.basis = { r: { x: -1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: -1 } };
      g.spawnTraffic();
    }
    expect(spy.mock.calls.length).toBeGreaterThan(0);
    spy.mockRestore();
  });
});

describe('маячок астероида и рамка выбранного объекта', () => {
  it('маячок мигает: короткая вспышка раз в период и тьма между вспышками', () => {
    const peakT = ASTEROID_BEACON_PERIOD * ASTEROID_BEACON_FLASH * 0.5;
    const peak = asteroidBeaconIntensity(peakT);
    expect(peak).toBeGreaterThan(0.95);
    expect(asteroidBeaconIntensity(0)).toBeCloseTo(0, 5);
    expect(asteroidBeaconIntensity(ASTEROID_BEACON_PERIOD * 0.5)).toBe(0);
    expect(asteroidBeaconIntensity(ASTEROID_BEACON_PERIOD + peakT)).toBeCloseTo(peak, 5);
    // Фаза сдвигает вспышку другого астероида.
    expect(asteroidBeaconIntensity(peakT, 0.5)).toBe(0);
  });

  it('мировая точка маячка привязана к модели астероида', () => {
    const g = flightGame();
    const o = g.stationaryObjects[0];
    o.pos = { x: 10, y: 20, z: 30 };
    o.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
    const w = asteroidBeaconWorld(o);
    const local = o.model.beacons![0];
    expect(w.x).toBeCloseTo(o.pos.x + local.x, 5);
    expect(w.y).toBeCloseTo(o.pos.y + local.y, 5);
    expect(w.z).toBeCloseTo(o.pos.z + local.z, 5);
  });

  it('рамка выбранного объекта: в центре экрана вокруг цели, а за краем — прижата к краю', () => {
    const eye = { x: 0, y: 0, z: 0 };
    const right = { x: 1, y: 0, z: 0 };
    const down = { x: 0, y: 1, z: 0 };
    const forward = { x: 0, y: 0, z: 1 };
    const focal = 600;
    const W = 1280;
    const H = 800;
    const inside = selectionFrameBox({ x: 0, y: 0, z: 100 }, 5, eye, right, down, forward, focal, W, H);
    expect(inside.clamped).toBe(false);
    expect(inside.x).toBeCloseTo(W / 2, 5);
    expect(inside.y).toBeCloseTo(H / 2, 5);
    expect(inside.size).toBeGreaterThan(25);

    const farRight = selectionFrameBox({ x: 1000, y: 0, z: 100 }, 5, eye, right, down, forward, focal, W, H);
    expect(farRight.clamped).toBe(true);
    expect(farRight.dirX).toBeGreaterThan(0.9);
    expect(farRight.x).toBeLessThan(W);
    expect(farRight.x).toBeGreaterThan(W - 130);

    const behind = selectionFrameBox({ x: 0, y: 0, z: -100 }, 5, eye, right, down, forward, focal, W, H);
    expect(behind.clamped).toBe(true);
    expect(behind.dirY).toBeGreaterThan(0.9);
    expect(behind.y).toBeLessThan(H);
    for (const b of [farRight, behind]) {
      expect(b.x).toBeGreaterThan(0);
      expect(b.x).toBeLessThan(W);
      expect(b.y).toBeGreaterThan(0);
      expect(b.y).toBeLessThan(H);
    }
  });
});
