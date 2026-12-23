import { describe, expect, it } from 'vitest';
import {
  Game,
  type InputFrame,
  type SpaceObject,
} from '../src/core/game';
import { getModel, modelRadius, MODELS } from '../src/core/models';
import { factionOfModel } from '../src/core/factions';
import { ED_SHIP_IDS, ED_SHIP_SPECS } from '../src/core/edShips';

const idle = (over: Partial<InputFrame> = {}): InputFrame => ({
  yaw: 0, pitch: 0, accelerate: 0, brake: 0, fire: false, ...over,
});

function flightGame(government = 3, economy?: number): Game {
  const g = new Game();
  g.newGame();
  g.commander.government = government;
  g.currentSystem.government = government;
  if (economy !== undefined) g.currentSystem.economy = economy;
  g.launchFromStation(true);
  for (let i = 0; i < 50; i++) g.step(idle());
  g.player.tunnelPhase = 0;
  g.player.controlsLocked = false;
  g.player.flightSpeed = 0;
  g.player.inputSpeed = 0;
  g.player.pos = { x: 0, y: 0, z: 0 };
  g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
  g.spawnCounter = 1_000_000;
  g.war.nextBattleTimer = 1_000_000_000;
  return g;
}

describe('новые корабли Elite Dangerous (модели 30–60)', () => {
  it('31 новая модель встроена в MODELS с уникальными id 30–60 и корректной геометрией', () => {
    expect(ED_SHIP_SPECS.length).toBe(31);
    expect(MODELS.length).toBe(61);
    const ids = new Set<number>();
    for (const spec of ED_SHIP_SPECS) {
      expect(spec.id).toBeGreaterThanOrEqual(30);
      expect(spec.id).toBeLessThanOrEqual(60);
      expect(ids.has(spec.id)).toBe(false);
      ids.add(spec.id);
      const m = getModel(spec.id);
      expect(m.id).toBe(spec.id);
      expect(MODELS[spec.id]).toBe(m);
      expect(m.name).toBe(spec.name);
      expect(m.title).toBe(spec.title);
      expect(m.description.length).toBeGreaterThan(20);
      expect(m.faces.length).toBeGreaterThanOrEqual(20);
      expect(m.vertices.length).toBeGreaterThanOrEqual(30);
      expect(m.normals.length).toBe(m.faces.length);
      expect(m.edges.length).toBeGreaterThan(20);
      expect(modelRadius(m)).toBeCloseTo(spec.radius, 5);
      expect(m.maxEnergy).toBeGreaterThanOrEqual(60);
      expect(m.maxEnergy).toBeLessThan(255); // 255 — служебное «неуязвим»
      expect(m.maxSpeed).toBeGreaterThanOrEqual(14);
      expect(m.maxSpeed).toBeLessThanOrEqual(44);
      expect(m.collision).toBeGreaterThanOrEqual(50);
      expect(m.collision).toBeLessThanOrEqual(240);
      expect(m.laserChance).toBeGreaterThanOrEqual(80);
      expect(m.laserChance).toBeLessThanOrEqual(255);
      expect(m.rating).toBeGreaterThan(0);
      for (const v of m.vertices) {
        expect(Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z)).toBe(true);
      }
      for (const f of m.faces) {
        expect(f.triangles.length).toBeGreaterThan(0);
        expect(f.normal).toBeTruthy();
      }
    }
    // все 31 id покрыты
    expect(ids.size).toBe(31);
    // новые модели не ломают оригинальные 0–29
    for (let id = 0; id <= 29; id++) expect(getModel(id).id).toBe(id);
  });

  it('фракции новых кораблей заданы спецификацией, а не фолбэком', () => {
    for (const spec of ED_SHIP_SPECS) {
      expect(factionOfModel(spec.id)).toBe(spec.faction);
    }
    // есть корабли всех трёх человеческих фракций
    const factions = new Set(ED_SHIP_SPECS.map((s) => s.faction));
    expect(factions).toEqual(new Set(['empire', 'trade', 'pirates']));
    // ключевые корабли
    expect(factionOfModel(ED_SHIP_IDS.Anaconda)).toBe('trade');
    expect(factionOfModel(ED_SHIP_IDS.ImperialCutter)).toBe('empire');
    expect(factionOfModel(ED_SHIP_IDS.Mamba)).toBe('pirates');
    expect(factionOfModel(ED_SHIP_IDS.KraitMkII)).toBe('pirates');
  });

  it('новые торговые корабли появляются в гражданском трафике станции', () => {
    const newIds = new Set(ED_SHIP_SPECS.map((s) => s.id));
    const seen = new Set<number>();
    // богатая и сельскохозяйственная экономика
    for (const econ of [0, 1, 5]) {
      const g = flightGame(3, econ);
      for (let i = 0; i < 800; i++) {
        g.objects.fill(null, 1, 8);
        const ship = g.spawnStationTraffic(i % 2 === 0);
        if (!ship) continue;
        seen.add(ship.modelId);
        expect(ship.faction === 'trade' || ship.faction === 'empire').toBe(true);
        expect(ship.kind).toBe('ship');
      }
    }
    const newSeen = [...seen].filter((id) => newIds.has(id)).sort((a, b) => a - b);
    expect(newSeen.length).toBeGreaterThanOrEqual(6);
    // встречаются и старые корабли
    expect(seen.has(9)).toBe(true);
    expect(seen.has(10)).toBe(true);
  });

  it('у пиратской станции появляются новые пиратские корабли Mamba и Krait MkII', () => {
    const g = flightGame(0, 2);
    const seen = new Set<number>();
    for (let i = 0; i < 600; i++) {
      g.objects.fill(null, 1, 8);
      const ship = g.spawnStationTraffic(i % 2 === 0);
      if (!ship) continue;
      seen.add(ship.modelId);
      expect(ship.faction).toBe('pirates');
    }
    expect(seen.has(ED_SHIP_IDS.Mamba)).toBe(true);
    expect(seen.has(ED_SHIP_IDS.KraitMkII)).toBe(true);
    expect(seen.has(16)).toBe(true);
    expect(seen.has(14)).toBe(true);
  });

  it('мирные встречи в полёте включают новые корабли', () => {
    const g = flightGame(3, 1);
    const newIds = new Set(ED_SHIP_SPECS.map((s) => s.id));
    const seen = new Set<number>();
    for (let i = 0; i < 500; i++) {
      g.objects.fill(null, 1, 8);
      (g as unknown as { spawnPeaceful(): void }).spawnPeaceful();
      for (const o of g.objects) {
        if (o && o.slot !== 0) seen.add(o.modelId);
      }
    }
    const newSeen = [...seen].filter((id) => newIds.has(id));
    expect(newSeen.length).toBeGreaterThanOrEqual(5);
    expect(seen.has(8) || seen.has(9) || seen.has(10)).toBe(true);
  });

  it('рейдеры пиратской матки — Sidewinder/Adder, иногда Mamba/Krait MkII', () => {
    const g = flightGame(0, 1);
    g.objects.fill(null, 1, 8);
    const carrier = g.spawnObject(1, 29, { faction: 'pirates', pirateCarrier: true });
    carrier.raidersLaunched = 0;
    const seen = new Set<number>();
    for (let i = 0; i < 200; i++) {
      for (let s = 1; s <= 8; s++) if (s !== 1) g.objects[s] = null;
      const before = new Set(g.objects.filter((o): o is SpaceObject => !!o && !!o.pirateRaider).map((o) => o.slot));
      const ok = (g as unknown as { launchRaider(c: SpaceObject): boolean }).launchRaider(carrier);
      if (!ok) continue;
      for (const o of g.objects) {
        if (o && o.pirateRaider && !before.has(o.slot)) {
          seen.add(o.modelId);
          expect(o.faction).toBe('pirates');
          if (o.modelId !== 17) expect(factionOfModel(o.modelId)).toBe('pirates');
        }
      }
    }
    // Adder (17) в базовой таблице — торговый, но рейдер матки принудительно пиратский;
    // поэтому фракцию проверяем у самих объектов, а не только factionOfModel.
    expect(seen.has(16) || seen.has(17)).toBe(true);
    expect(seen.has(ED_SHIP_IDS.Mamba)).toBe(true);
    expect(seen.has(ED_SHIP_IDS.KraitMkII)).toBe(true);
    expect(factionOfModel(16)).toBe('pirates');
    expect(factionOfModel(ED_SHIP_IDS.Mamba)).toBe('pirates');
    expect(factionOfModel(ED_SHIP_IDS.KraitMkII)).toBe('pirates');
  });
});
