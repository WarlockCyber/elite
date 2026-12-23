import { describe, expect, it } from 'vitest';
import {
  CRIMINAL_LEGAL_STATUS,
  FACTIONS,
  FACTION_IDS,
  factionsHostile,
  factionAttitude,
  factionAttitudeText,
  factionName,
  factionOfModel,
  factionOfSystem,
  PIRATE_GOVERNMENT,
} from '../src/core/factions';
import { Game, OBJ_HOSTILE_BIT, type InputFrame } from '../src/core/game';

const idle = (over: Partial<InputFrame> = {}): InputFrame => ({
  yaw: 0, pitch: 0, accelerate: 0, brake: 0, fire: false, ...over,
});

function setupFlight(): Game {
  const g = new Game();
  g.newGame();
  g.launchFromStation(true);
  for (let i = 0; i < 50; i++) g.step(idle());
  g.player.tunnelPhase = 0;
  g.player.controlsLocked = false;
  g.player.flightSpeed = 0;
  g.player.inputSpeed = 0;
  g.player.pos = { x: 0, y: 0, z: 0 };
  g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
  g.spawnCounter = 1_000_000;
  return g;
}

describe('реестр фракций', () => {
  it('четыре фракции с названиями по описанию', () => {
    expect(FACTION_IDS).toEqual(['empire', 'trade', 'pirates', 'thargoids']);
    expect(factionName('empire')).toBe('Галактическая империя');
    expect(factionName('trade')).toBe('Торговая лига');
    expect(factionName('pirates')).toBe('Пираты');
    expect(factionName('thargoids')).toBe('Таргоны');
    for (const id of FACTION_IDS) {
      const def = FACTIONS[id];
      expect(def.name.length).toBeGreaterThan(3);
      expect(def.color.length).toBe(3);
      expect(def.scannerColor.startsWith('#')).toBe(true);
    }
  });

  it('станции и системы: у пиратских планет (анархия) — пираты, у остальных — Империя', () => {
    expect(PIRATE_GOVERNMENT).toBe(0);
    expect(factionOfSystem(0)).toBe('pirates');
    for (let gov = 1; gov < 8; gov++) {
      expect(factionOfSystem(gov)).toBe('empire');
    }
  });

  it('модели кораблей распределены по фракциям', () => {
    expect(factionOfModel(8)).toBe('empire'); // Viper — полиция/военный флот
    for (const id of [9, 10, 17]) expect(factionOfModel(id)).toBe('trade');
    for (const id of [11, 12, 13, 14, 16, 20, 21, 22]) expect(factionOfModel(id)).toBe('pirates');
    for (const id of [15, 18, 19]) expect(factionOfModel(id)).toBe('thargoids');
  });

  it('отношения между фракциями: таргоны воюют со всеми людьми, пираты — с Империей и Лигой', () => {
    for (const human of ['empire', 'trade', 'pirates'] as const) {
      expect(factionsHostile('thargoids', human)).toBe(true);
      expect(factionsHostile(human, 'thargoids')).toBe(true);
      expect(factionsHostile('thargoids', 'thargoids')).toBe(false);
    }
    expect(factionsHostile('empire', 'trade')).toBe(false);
    expect(factionsHostile('empire', 'pirates')).toBe(true);
    expect(factionsHostile('pirates', 'trade')).toBe(true);
    expect(factionsHostile('trade', 'trade')).toBe(false);
    expect(factionsHostile('empire', 'empire')).toBe(false);
  });
});

describe('отношение фракций к игроку', () => {
  it('Империя нейтральна, пока игрок не преступник, и враждебна преступнику', () => {
    expect(factionAttitude('empire', { legalStatus: 0 })).toBe('neutral');
    expect(factionAttitude('empire', { legalStatus: 1 })).toBe('neutral');
    expect(factionAttitude('empire', { legalStatus: CRIMINAL_LEGAL_STATUS - 1 })).toBe('neutral');
    expect(factionAttitude('empire', { legalStatus: CRIMINAL_LEGAL_STATUS })).toBe('hostile');
    expect(factionAttitude('empire', { legalStatus: 255 })).toBe('hostile');
  });

  it('Торговая лига относится положительно всегда', () => {
    expect(factionAttitude('trade', { legalStatus: 0 })).toBe('friendly');
    expect(factionAttitude('trade', { legalStatus: 100 })).toBe('friendly');
    expect(factionAttitudeText('trade', { legalStatus: 255 })).toBe('Дружелюбное');
  });

  it('Пираты — от нейтрального до враждебного по ситуации', () => {
    expect(factionAttitude('pirates', { legalStatus: 0 })).toBe('neutral');
    expect(factionAttitude('pirates', { legalStatus: 255 })).toBe('neutral');
    expect(factionAttitude('pirates', { legalStatus: 0, situationHostile: true })).toBe('hostile');
    expect(factionAttitudeText('pirates', { legalStatus: 0 })).toBe('Нейтральное (по ситуации)');
    expect(factionAttitudeText('pirates', { legalStatus: 0, situationHostile: true })).toBe('Враждебное');
  });

  it('Таргоны враждебны всем людям независимо от статуса', () => {
    expect(factionAttitude('thargoids', { legalStatus: 0 })).toBe('hostile');
    expect(factionAttitude('thargoids', { legalStatus: 255 })).toBe('hostile');
    expect(factionAttitude('thargoids', { legalStatus: 0, situationHostile: false })).toBe('hostile');
    expect(factionAttitudeText('thargoids', { legalStatus: 0 })).toBe('Враждебное');
  });
});

describe('фракции в игре', () => {
  it('стартовая станция (Lave, не анархия) принадлежит Галактической империи', () => {
    const g = new Game();
    g.newGame();
    expect(g.stationFaction()).toBe('empire');
    expect(g.objects[0]?.faction).toBe('empire');
    expect((g.objects[0]?.hostility ?? 0) & OBJ_HOSTILE_BIT).toBe(0);
  });

  it('у пиратской планеты (анархия) станция и её трафик принадлежат пиратам', () => {
    const g = setupFlight();
    g.currentSystem.government = 0;
    g.commander.government = 0;
    g.launchFromStation(true);
    expect(g.stationFaction()).toBe('pirates');
    expect(g.objects[0]?.faction).toBe('pirates');
    // нейтральна по умолчанию (пираты по ситуации)
    expect((g.objects[0]?.hostility ?? 0) & OBJ_HOSTILE_BIT).toBe(0);
    // трафик у пиратской станции — пиратские корабли, изначально нейтральные
    const pirateModels = new Set([11, 12, 14, 16, 20, 21, 22, 52, 54]);
    for (let i = 0; i < 20; i++) {
      g.objects.fill(null, 1, 8);
      const ship = g.spawnStationTraffic(i % 2 === 0);
      expect(ship).toBeTruthy();
      expect(ship!.faction).toBe('pirates');
      expect(pirateModels.has(ship!.modelId)).toBe(true);
      expect(ship!.hostility & OBJ_HOSTILE_BIT).toBe(0);
    }
  });

  it('у имперской станции трафик — имперский патруль и торговцы', () => {
    const g = setupFlight();
    g.currentSystem.government = 3; // не анархия
    g.launchFromStation(true);
    expect(g.objects[0]?.faction).toBe('empire');
    const seen = new Map<number, string>();
    for (let i = 0; i < 80; i++) {
      g.objects.fill(null, 1, 8);
      const ship = g.spawnStationTraffic(i % 2 === 0)!;
      expect(ship).toBeTruthy();
      seen.set(ship.modelId, ship.faction);
      expect(['empire', 'trade']).toContain(ship.faction);
      if (ship.modelId === 8) expect(ship.faction).toBe('empire');
      else expect(ship.faction).toBe('trade');
    }
    // в выборке есть и имперский Viper, и торговцы
    expect(seen.has(8)).toBe(true);
    expect([...seen.keys()].some((id) => id === 9 || id === 10 || id === 17)).toBe(true);
  });

  it('особую станцию таргонидов (миссия 3) защищают таргониды, трафика у неё нет', () => {
    const g = setupFlight();
    g.commander.mission3 = 4;
    g.launchFromStation(true);
    expect(g.stationFaction()).toBe('thargoids');
    expect(g.objects[0]?.faction).toBe('thargoids');
    expect((g.objects[0]?.hostility ?? 0) & OBJ_HOSTILE_BIT).not.toBe(0);
    g.objects.fill(null, 1, 8);
    expect(g.spawnStationTraffic(true)).toBeNull();
    g.summonPolice(-1);
    const defenders = g.objects.filter((o) => o && o.policeTarget === -1);
    expect(defenders.length).toBeGreaterThan(0);
    expect(defenders.every((o) => o!.faction === 'thargoids' && (o!.hostility & OBJ_HOSTILE_BIT) !== 0)).toBe(true);
  });

  it('полиция принадлежит Империи и вылетает со станции Империи', () => {
    const g = setupFlight();
    g.objects.fill(null, 1, 8);
    g.summonPolice(-1);
    const police = g.objects.filter((o) => o && o.modelId === 8 && o.policeTarget === -1);
    expect(police.length).toBeGreaterThan(0);
    expect(police.every((p) => p!.faction === 'empire')).toBe(true);
  });

  it('пиратская станция посылает своих пиратов вместо имперской полиции', () => {
    const g = setupFlight();
    g.currentSystem.government = 0;
    g.commander.government = 0;
    g.launchFromStation(true);
    g.objects.fill(null, 1, 8);
    g.summonPolice(-1);
    const defenders = g.objects.filter((o) => o && o.policeTarget === -1);
    expect(defenders.length).toBeGreaterThan(0);
    expect(defenders.every((o) => o!.faction === 'pirates' && o!.modelId !== 8)).toBe(true);
    expect(g.messages.some((m) => m.text.includes('ПИРАТЫ'))).toBe(true);
  });

  it('имперские корабли враждебны преступнику и нейтральны законопослушному', () => {
    const g = setupFlight();
    g.player.pos = { x: 0, y: 0, z: 60 };
    g.commander.legalStatus = 0;
    const viper = g.spawnObject(1, 8, { pos: { x: 0, y: 0, z: 66 }, speed: 0 });
    viper.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: -1 } };
    viper.hostility = 0;
    viper.laserTimer = 9999;
    for (let i = 0; i < 5; i++) {
      g.step(idle());
      g.player.pos = { x: 0, y: 0, z: 60 };
    }
    expect(viper.hostility & OBJ_HOSTILE_BIT).toBe(0);
    // игрок стал преступником — имперский корабль становится враждебным
    g.commander.legalStatus = CRIMINAL_LEGAL_STATUS;
    for (let i = 0; i < 5; i++) {
      g.step(idle());
      g.player.pos = { x: 0, y: 0, z: 60 };
    }
    expect(viper.hostility & OBJ_HOSTILE_BIT).not.toBe(0);
  });

  it('торговцы дружелюбны: не атакуют законопослушного игрока и помечены фракцией Лиги', () => {
    const g = setupFlight();
    g.player.pos = { x: 0, y: 0, z: 60 };
    const trader = g.spawnObject(1, 9, { pos: { x: 0, y: 0, z: 66 }, speed: 0 });
    trader.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: -1 } };
    trader.hostility = 0;
    trader.laserTimer = 0;
    let damaged = false;
    for (let i = 0; i < 120; i++) {
      g.step(idle());
      g.player.pos = { x: 0, y: 0, z: 60 };
      trader.pos = { x: 0, y: 0, z: 66 };
      trader.speed = 0;
      damaged = damaged || g.player.frontShield < 160 || g.player.rearShield < 160;
    }
    expect(trader.faction).toBe('trade');
    expect(trader.hostility & OBJ_HOSTILE_BIT).toBe(0);
    expect(damaged).toBe(false);
  });

  it('таргоны всегда враждебны, даже если сбросить бит враждебности при создании', () => {
    const g = setupFlight();
    const thargoid = g.spawnObject(1, 15, { hostility: 0 });
    expect(thargoid.faction).toBe('thargoids');
    expect(thargoid.hostility & OBJ_HOSTILE_BIT).not.toBe(0);
    const tharglet = g.spawnObject(2, 18, { hostility: 0 });
    expect(tharglet.faction).toBe('thargoids');
    expect(tharglet.hostility & OBJ_HOSTILE_BIT).not.toBe(0);
  });

  it('нападение на Лигу/Империю повышает правовой статус, на пиратов — нет', () => {
    const g = setupFlight();
    g.commander.legalStatus = 0;
    g.spawnObject(1, 9); // торговец
    g.spawnObject(2, 12); // пират
    g.destroyObject(1, 'laser', true);
    expect(g.commander.legalStatus).toBeGreaterThanOrEqual(2);
    const afterTrader = g.commander.legalStatus;
    g.destroyObject(2, 'laser', true);
    expect(g.commander.legalStatus).toBe(afterTrader);
  });

  it('станция Империи становится враждебной преступнику', () => {
    const g = setupFlight();
    g.commander.legalStatus = CRIMINAL_LEGAL_STATUS;
    const station = g.objects[0]!;
    station.hostility &= ~OBJ_HOSTILE_BIT;
    g.step(idle());
    expect(station.hostility & OBJ_HOSTILE_BIT).not.toBe(0);
  });
});
