import { afterEach, describe, expect, it } from 'vitest';
import {
  Game,
  identityBasis,
  type InputFrame,
  type SpaceObject,
  type Vec3,
} from '../src/core/game';
import {
  clearCustomModels,
  getModel,
  registerCustomModel,
  type ModelDef,
} from '../src/core/models';
import { setSelectedPlayerShipModelId } from '../src/core/customModels';

const idle = (over: Partial<InputFrame> = {}): InputFrame => ({
  yaw: 0, pitch: 0, accelerate: 0, brake: 0, fire: false, ...over,
});

const HP: Vec3[] = [
  { x: -0.4, y: -0.1, z: 0.3 },
  { x: 0.5, y: 0.2, z: -0.2 },
  { x: 0.0, y: 0.3, z: 0.1 },
];

function setupFlight(): Game {
  const g = new Game();
  g.newGame();
  g.launchFromStation(true);
  for (let i = 0; i < 47; i++) g.step(idle());
  g.objects.fill(null, 1, 8);
  g.objects[0]!.pos = { x: 0, y: 0, z: -100 };
  g.player.pos = { x: 0, y: 0, z: 0 };
  g.player.basis = identityBasis();
  g.player.flightSpeed = 0;
  g.player.inputSpeed = 0;
  g.player.inputYaw = 0;
  g.player.inputPitch = 0;
  g.player.flightYaw = 0;
  g.player.flightPitch = 0;
  g.player.laserHeat = 0;
  g.player.laserMountIndex = 0;
  g.spawnCounter = 100000;
  return g;
}

/** Подменить localStorage/window для выбора модели игрока в node-окружении. */
function usePlayerModel(id: number): void {
  const store = new Map<string, string>();
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => { store.delete(k); },
  };
  (globalThis as unknown as { window?: unknown }).window = {};
  (globalThis as unknown as { localStorage?: unknown }).localStorage = storage;
  setSelectedPlayerShipModelId(id);
}

function registerShipWithHardpoints(id: number, hardpoints: Vec3[] = HP): ModelDef {
  const model: ModelDef = {
    ...getModel(9),
    id,
    name: `HardpointShip${id}`,
    title: `Hardpoint Ship ${id}`,
    hardpoints: hardpoints.map((p) => ({ ...p })),
  };
  registerCustomModel(model);
  return model;
}

function spawnHardpointShip(g: Game, model: ModelDef): SpaceObject {
  const ship = g.spawnObject(1, 16, { pos: { x: 2, y: 0, z: 5 }, speed: 0 });
  ship.model = model;
  ship.basis = identityBasis();
  return ship;
}

function expectVec(actual: Vec3, expected: Vec3): void {
  expect(actual.x).toBeCloseTo(expected.x, 5);
  expect(actual.y).toBeCloseTo(expected.y, 5);
  expect(actual.z).toBeCloseTo(expected.z, 5);
}

afterEach(() => {
  clearCustomModels();
  delete (globalThis as unknown as { window?: unknown }).window;
  delete (globalThis as unknown as { localStorage?: unknown }).localStorage;
});

describe('точки турелей (hardpoints) — места выстрелов', () => {
  it('игрок с hardpoints стреляет импульсным лазером по очереди из каждой точки', () => {
    registerShipWithHardpoints(1500);
    usePlayerModel(1500);
    const g = setupFlight();
    g.commander.lasers = [1, 0, 0, 0];

    const origins: Vec3[] = [];
    for (let i = 0; i < 4; i++) {
      const before = { ...g.player.pos };
      g.player.laserHeat = 0;
      g.beams = [];
      g.step(idle({ fire: true }));
      const beam = g.beams.find((b) => b.kind === 'pulse');
      expect(beam).toBeTruthy();
      expect(beam!.side).toBe(0);
      const hp = HP[i % HP.length];
      expectVec(beam!.from, {
        x: before.x + hp.x,
        y: before.y + hp.y,
        z: before.z + hp.z,
      });
      origins.push({
        x: beam!.from.x - before.x,
        y: beam!.from.y - before.y,
        z: beam!.from.z - before.z,
      });
    }
    expect(origins.length).toBe(4);
    // 4-й выстрел вернулся к первой точке (точек три).
    expectVec(origins[3], origins[0]);
  });

  it('игрок с hardpoints: непрерывный луч выходит из очередной точки и держится на ней', () => {
    registerShipWithHardpoints(1501);
    usePlayerModel(1501);
    const g = setupFlight();
    g.commander.lasers = [2, 0, 0, 0];

    const before = { ...g.player.pos };
    g.step(idle({ fire: true }));
    const beam = g.beams.find((b) => b.kind === 'beam');
    expect(beam).toBeTruthy();
    expectVec(beam!.from, {
      x: before.x + HP[0].x,
      y: before.y + HP[0].y,
      z: before.z + HP[0].z,
    });
    for (let i = 0; i < 5; i++) {
      const pre = { ...g.player.pos };
      g.step(idle());
      expectVec(beam!.from, {
        x: pre.x + HP[0].x,
        y: pre.y + HP[0].y,
        z: pre.z + HP[0].z,
      });
    }
    expect(g.playerBeam?.mountIndex).toBe(0);
  });

  it('NPC с несколькими hardpoints стреляет по очереди из каждой точки', () => {
    const model = registerShipWithHardpoints(1502);
    const g = setupFlight();
    const ship = spawnHardpointShip(g, model);
    const anyG = g as unknown as { enemyFire(o: SpaceObject, slot?: number): void };

    for (let i = 0; i < 5; i++) {
      g.beams = [];
      anyG.enemyFire(ship, 1);
      const beam = g.beams[0];
      expect(beam).toBeTruthy();
      const hp = HP[i % HP.length];
      expectVec(beam.from, {
        x: ship.pos.x + hp.x,
        y: ship.pos.y + hp.y,
        z: ship.pos.z + hp.z,
      });
    }
  });

  it('без hardpoints выстрел идёт из прежней точки перед корпусом', () => {
    const g = setupFlight();
    const ship = g.spawnObject(1, 16, { pos: { x: 2, y: 0, z: 5 }, speed: 0 });
    ship.basis = identityBasis();
    const anyG = g as unknown as { enemyFire(o: SpaceObject, slot?: number): void };
    g.beams = [];
    anyG.enemyFire(ship, 1);
    const beam = g.beams[0];
    expect(beam).toBeTruthy();
    expectVec(beam.from, { x: ship.pos.x, y: ship.pos.y, z: ship.pos.z + 0.3 });
  });

  it('боевой корабль с hardpoints без турелей тоже чередует точки выстрела', () => {
    const model = registerShipWithHardpoints(1503);
    const g = setupFlight();
    const ship = spawnHardpointShip(g, model);
    const target = g.spawnObject(2, 9, { pos: { x: 2, y: 0, z: 12 }, speed: 0 });
    target.basis = identityBasis();
    const anyG = g as unknown as { battleFire(o: SpaceObject, slot: number): boolean };

    for (let i = 0; i < 3; i++) {
      g.beams = [];
      expect(anyG.battleFire(ship, 2)).toBe(true);
      const hp = HP[i % HP.length];
      expectVec(g.beams[0].from, {
        x: ship.pos.x + hp.x,
        y: ship.pos.y + hp.y,
        z: ship.pos.z + hp.z,
      });
    }
  });
});
