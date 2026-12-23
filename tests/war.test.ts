import { describe, expect, it } from 'vitest';
import {
  Game,
  OBJ_HOSTILE_BIT,
  TRAFFIC_DOCK_FRAMES,
  len,
  sub,
  type InputFrame,
  type SpaceObject,
} from '../src/core/game';
import {
  THARGOID_BASE_ENERGY,
  THARGOID_BASE_REWARD,
  THARGOID_PATROL_MAX,
  THARGOID_PATROL_MIN,
  THARGOID_ZONE_MIN_X,
  WAR_BATTLE_INTERVAL_FRAMES,
  computeBorderLine,
  galaxyZone,
  initialZoneAt,
  isBorderSystem,
  isThargoidZone,
  resolveBattleOutcome,
  systemKey,
  zoneLabel,
  type WarBattle,
} from '../src/core/war';
import { generateGalaxy, fuelCostBetween } from '../src/core/galaxy';
import { CORIOLIS_SCALE, getModel, modelRadius } from '../src/core/models';
import { factionOfSystemAt } from '../src/core/factions';

const idle = (over: Partial<InputFrame> = {}): InputFrame => ({
  yaw: 0, pitch: 0, accelerate: 0, brake: 0, fire: false, ...over,
});

function enterFlight(g: Game): void {
  if (g.mode === 'station') g.launchFromStation(true);
  for (let i = 0; i < 50; i++) g.step(idle());
  g.player.tunnelPhase = 0;
  g.player.controlsLocked = false;
  g.player.flightSpeed = 0;
  g.player.inputSpeed = 0;
  g.player.pos = { x: 0, y: 0, z: 0 };
  g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
  g.spawnCounter = 1_000_000;
}

function forceArrive(g: Game, seed: number[]): void {
  const gAny = g as unknown as { player: { jumpTarget: number[] | null }; completeJump(): void };
  gAny.player.jumpTarget = [...seed];
  gAny.completeJump();
  g.player.tunnelPhase = 0;
  g.player.controlsLocked = false;
  g.player.flightSpeed = 0;
  g.player.inputSpeed = 0;
  g.player.pos = { x: 0, y: 0, z: 0 };
  g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
}

function thargoidSeed(g: Game): number[] {
  const sys = generateGalaxy(g.galaxySeed).find((s) => s.x >= THARGOID_ZONE_MIN_X)!;
  return [...sys.seed];
}

function humanSeed(g: Game): number[] {
  const sys = generateGalaxy(g.galaxySeed).find((s) => s.x < THARGOID_ZONE_MIN_X && !(s.x === 20 && s.y === 173))!;
  return [...sys.seed];
}

function patrolShips(g: Game): SpaceObject[] {
  return g.objects.filter((o): o is SpaceObject => !!o && o.kind === 'ship' && !!o.patrol);
}

describe('глобальная война с таргонами: разделение галактики', () => {
  it('карта разделена на две равные части: левая — люди, правая — таргоны', () => {
    expect(THARGOID_ZONE_MIN_X).toBe(128);
    // ровно половина координатного диапазона 0..255
    let human = 0;
    let thargoid = 0;
    for (let x = 0; x < 256; x++) {
      if (isThargoidZone(x, 0)) thargoid++;
      else human++;
    }
    expect(human).toBe(128);
    expect(thargoid).toBe(128);
    expect(isThargoidZone(0, 0)).toBe(false);
    expect(isThargoidZone(127, 200)).toBe(false);
    expect(isThargoidZone(128, 0)).toBe(true);
    expect(isThargoidZone(255, 255)).toBe(true);
    expect(galaxyZone(127, 10)).toBe('human');
    expect(galaxyZone(128, 10)).toBe('thargoids');
    expect(zoneLabel(20, 173)).toContain('Зона людей');
    expect(zoneLabel(200, 10)).toContain('Зона таргонов');
  });

  it('владелец системы в красной зоне — таргоны', () => {
    expect(factionOfSystemAt(3, 20, 173)).toBe('empire');
    expect(factionOfSystemAt(0, 20, 173)).toBe('pirates');
    expect(factionOfSystemAt(3, 200, 100)).toBe('thargoids');
    expect(factionOfSystemAt(0, 200, 100)).toBe('thargoids');
  });

  it('стартовая система (Lave) — в зоне людей', () => {
    const g = new Game();
    g.newGame();
    expect(g.isCurrentThargoidZone()).toBe(false);
    expect(g.objects[0]?.thargoidBase).toBeFalsy();
    expect(g.objects[0]?.faction).toBe('empire');
  });
});

describe('полёт в красную зону', () => {
  it('в зону таргонов можно прыгнуть (гиперпрыжок не запрещён)', () => {
    const g = new Game();
    g.newGame();
    enterFlight(g);
    const seed = thargoidSeed(g);
    g.targetSeed = seed;
    g.targetName = 'TEST';
    const cost = fuelCostBetween(g.commander.systemSeed[3], g.commander.systemSeed[1], seed[3], seed[1]);
    // даже дальней цели в красной зоне хватает топлива — зона не блокирует прыжок
    g.commander.fuel = cost;
    const r = g.canJumpToTarget();
    expect(r.cost).toBe(cost);
    expect(r.ok).toBe(true);
    // и сам прыжок запускается (отсчёт стартует), затем переносит в зону таргонов
    g.startJump();
    expect(g.player.jumpFrames).toBeGreaterThan(0);
    expect(g.player.jumpTarget).toEqual(seed);
    for (let i = 0; i < 200 && g.mode === 'flight' && g.player.jumpTarget; i++) {
      g.step(idle());
      if (g.isCurrentThargoidZone()) break;
    }
    expect(g.isCurrentThargoidZone()).toBe(true);
    expect(g.objects[0]?.thargoidBase).toBe(true);
  });

  it('у планеты в красной зоне — таргонская база, а не станция', () => {
    const g = new Game();
    g.newGame();
    enterFlight(g);
    forceArrive(g, thargoidSeed(g));
    expect(g.mode).toBe('flight');
    expect(g.isCurrentThargoidZone()).toBe(true);
    const base = g.objects[0]!;
    expect(base).toBeTruthy();
    expect(base.thargoidBase).toBe(true);
    expect(base.kind).toBe('station');
    expect(base.faction).toBe('thargoids');
    expect(base.customTitle).toBe('Таргонская база');
    expect((base.hostility & OBJ_HOSTILE_BIT) !== 0).toBe(true);
    expect(g.policeCruiser).toBeNull();
    expect(base.energy).toBe(THARGOID_BASE_ENERGY);
    expect(base.maxEnergy).toBe(THARGOID_BASE_ENERGY);
    // база той же величины, что и увеличенная станция Coriolis (модель и радиус)
    expect(base.radius).toBeCloseTo(modelRadius(getModel(0)), 6);
    expect(CORIOLIS_SCALE).toBe(4);
    // база около планеты
    const planet = g.celestial.find((b) => b.kind === 'planet')!;
    const dPlanet = len(sub(base.pos, planet.pos));
    expect(dPlanet).toBeGreaterThan(planet.radius);
    expect(dPlanet).toBeLessThan(planet.radius + 25);
    // это не место обычной станции
    expect(len(sub(base.pos, { x: 0, y: 0, z: 0 }))).toBeGreaterThan(20);
  });

  it('вокруг базы патрулируют от 3 до 10 таргонских кораблей', () => {
    const g = new Game();
    g.newGame();
    enterFlight(g);
    const galaxy = generateGalaxy(g.galaxySeed);
    const thargoids = galaxy.filter((s) => s.x >= THARGOID_ZONE_MIN_X);
    const counts: number[] = [];
    for (let i = 0; i < 8; i++) {
      const seed = [...thargoids[i * 13 % thargoids.length].seed];
      const g2 = new Game();
      g2.newGame();
      enterFlight(g2);
      forceArrive(g2, seed);
      const base = g2.objects[0]!;
      const ships = patrolShips(g2);
      expect(ships.length).toBeGreaterThanOrEqual(THARGOID_PATROL_MIN);
      expect(ships.length).toBeLessThanOrEqual(THARGOID_PATROL_MAX);
      counts.push(ships.length);
      for (const s of ships) {
        expect(s.faction).toBe('thargoids');
        expect([15, 18, 19]).toContain(s.modelId);
        expect((s.hostility & OBJ_HOSTILE_BIT) !== 0).toBe(true);
        expect(s.patrol).toBeTruthy();
        // патрульный корабль находится вокруг базы, недалеко от неё
        const d = len(sub(s.pos, base.pos));
        expect(d).toBeGreaterThan(5);
        expect(d).toBeLessThan(35);
      }
    }
    expect(counts.some((c) => c === THARGOID_PATROL_MIN || c > THARGOID_PATROL_MIN)).toBe(true);
    expect(counts.some((c) => c > THARGOID_PATROL_MIN)).toBe(true);
  });

  it('в зоне таргонов нет гражданского трафика и полицейского крейсера', () => {
    const g = new Game();
    g.newGame();
    enterFlight(g);
    forceArrive(g, thargoidSeed(g));
    // попытки спавна обычного трафика ничего не добавляют
    const before = g.objects.filter((o) => o && o.kind === 'ship').length;
    for (let i = 0; i < 50; i++) g.spawnTraffic();
    expect(g.objects.filter((o) => o && o.kind === 'ship').length).toBe(before);
    expect(g.spawnStationTraffic(true)).toBeNull();
    expect(g.policeCruiser).toBeNull();
  });
});

describe('таргонская база: стыковка запрещена, база разрушаема', () => {
  it('патруль ходит вокруг базы, пока игрок далеко, и атакует при приближении', () => {
    const g = new Game();
    g.newGame();
    enterFlight(g);
    forceArrive(g, thargoidSeed(g));
    const base = g.objects[0]!;
    const ships = patrolShips(g);
    expect(ships.length).toBeGreaterThan(0);
    const before = ships.map((s) => ({ ...s.pos }));
    // игрок в точке прибытия (далеко от базы) — патруль держится около базы
    for (let i = 0; i < 120; i++) {
      g.step(idle());
      g.player.pos = { x: 0, y: 0, z: 0 };
    }
    const afterShips = patrolShips(g);
    expect(afterShips.length).toBeGreaterThan(0);
    let moved = false;
    for (let i = 0; i < afterShips.length; i++) {
      const s = afterShips[i];
      const dBase = len(sub(s.pos, base.pos));
      expect(dBase).toBeLessThan(35);
      const b0 = before[i];
      if (b0 && len(sub(s.pos, b0)) > 0.01) moved = true;
    }
    expect(moved).toBe(true);
    // игрок подходит к базе — патруль переходит в атаку
    g.player.pos = {
      x: base.pos.x + base.basis.f.x * 4.5,
      y: base.pos.y + base.basis.f.y * 4.5,
      z: base.pos.z + base.basis.f.z * 4.5,
    };
    g.player.flightSpeed = 0;
    g.player.inputSpeed = 0;
    g.player.frontShield = 160;
    g.player.rearShield = 160;
    g.player.energy = [160, 160, 160, 160];
    let attacked = false;
    for (let i = 0; i < 180; i++) {
      g.step(idle());
      g.player.pos = {
        x: base.pos.x + base.basis.f.x * 4.5,
        y: base.pos.y + base.basis.f.y * 4.5,
        z: base.pos.z + base.basis.f.z * 4.5,
      };
      g.player.frontShield = 160;
      g.player.rearShield = 160;
      g.player.energy = [160, 160, 160, 160];
      if (g.beams.some((b) => b.color[0] > 0.9 && b.color[1] < 0.8)) attacked = true;
    }
    expect(attacked).toBe(true);
  });

  it('на базу нельзя сесть (ручная стыковка, автодок, спасательная капсула)', () => {
    const g = new Game();
    g.newGame();
    enterFlight(g);
    forceArrive(g, thargoidSeed(g));
    const base = g.objects[0]!;
    // прямой вызов стыковки не переводит в станцию
    g.dockWithStation();
    expect(g.mode).toBe('flight');
    expect(g.player.tunnelPhase).toBe(0);
    expect(g.messages.some((m) => m.text.includes('СТЫКОВКА НЕВОЗМОЖНА'))).toBe(true);
    // автодок
    g.commander.dockComputer = 1;
    const anyG = g as unknown as { tryAutoDock(): void; tryManualDock(o: SpaceObject, l: { x: number; y: number; z: number }): void };
    g.player.pos = { ...base.pos };
    anyG.tryAutoDock();
    expect(g.player.tunnelPhase).toBe(0);
    expect(g.mode).toBe('flight');
    // ручная стыковка по оси и носом к базе
    g.player.pos = {
      x: base.pos.x + base.basis.f.x * (base.radius + 0.5),
      y: base.pos.y + base.basis.f.y * (base.radius + 0.5),
      z: base.pos.z + base.basis.f.z * (base.radius + 0.5),
    };
    g.player.basis = { r: base.basis.r, d: base.basis.d, f: { x: -base.basis.f.x, y: -base.basis.f.y, z: -base.basis.f.z } };
    anyG.tryManualDock(base, { x: 0, y: 0, z: 0 });
    expect(g.mode).toBe('flight');
    expect(g.player.tunnelPhase).toBe(0);
    // спасательная капсула не тратится и не стыкует
    g.commander.escapePod = 1;
    const anyG2 = g as unknown as { useEscapePod(): void };
    anyG2.useEscapePod();
    expect(g.commander.escapePod).toBe(1);
    expect(g.mode).toBe('flight');
  });

  it('столкновение с базой повреждает корабль и не стыкует', () => {
    const g = new Game();
    g.newGame();
    enterFlight(g);
    forceArrive(g, thargoidSeed(g));
    const base = g.objects[0]!;
    g.player.pos = { ...base.pos };
    g.player.flightSpeed = 0;
    g.player.inputSpeed = 0;
    g.player.damageFront = 0;
    g.step(idle());
    expect(g.mode).toBe('flight');
    expect(g.player.damageFront).toBeGreaterThan(0);
    expect(g.messages.some((m) => m.text.includes('СТЫКОВКА НЕВОЗМОЖНА'))).toBe(true);
    expect(len(sub(g.player.pos, base.pos))).toBeGreaterThan(0);
  });

  it('базу можно уничтожить лазером: энергия падает, затем взрыв и награда', () => {
    const g = new Game();
    g.newGame();
    enterFlight(g);
    const seed = thargoidSeed(g);
    forceArrive(g, seed);
    const base = g.objects[0]!;
    const anyG = g as unknown as { hitObject(slot: number, power: number, source: string, byPlayer?: boolean): void };
    const cash0 = g.commander.cashHigh * 10000 + g.commander.cashLow;
    anyG.hitObject(0, 100, 'laser');
    expect(base.energy).toBe(THARGOID_BASE_ENERGY - 100);
    expect(base.exploding).toBe(false);
    anyG.hitObject(0, 100, 'laser');
    expect(base.energy).toBe(THARGOID_BASE_ENERGY - 200);
    anyG.hitObject(0, 100, 'laser');
    expect(base.energy).toBe(0);
    expect(base.exploding).toBe(true);
    expect(g.messages.some((m) => m.text.includes('ТАРГОНСКАЯ БАЗА УНИЧТОЖЕНА'))).toBe(true);
    expect(g.destroyedThargoidBases.has(seed.join(','))).toBe(true);
    const cash1 = g.commander.cashHigh * 10000 + g.commander.cashLow;
    expect(cash1 - cash0).toBe(THARGOID_BASE_REWARD);
    // после взрыва объект исчезает
    for (let i = 0; i < 50; i++) {
      g.step(idle());
      g.player.pos = { x: 0, y: 0, z: 0 };
    }
    expect(g.objects[0]).toBeNull();
    // повторный прилёт в эту систему — базы и патруля нет
    forceArrive(g, seed);
    expect(g.objects[0]).toBeNull();
    expect(patrolShips(g).length).toBe(0);
  });

  it('уничтоженная база сохраняется в сохранении', () => {
    const g = new Game();
    g.newGame();
    enterFlight(g);
    const seed = thargoidSeed(g);
    forceArrive(g, seed);
    const anyG = g as unknown as { hitObject(slot: number, power: number, source: string, byPlayer?: boolean): void };
    anyG.hitObject(0, 500, 'laser');
    expect(g.destroyedThargoidBases.has(seed.join(','))).toBe(true);
    const save = JSON.parse(JSON.stringify(g.toSave()));
    expect(save.destroyedThargoidBases).toContain(seed.join(','));
    const g2 = new Game();
    g2.loadSave(save);
    expect(g2.destroyedThargoidBases.has(seed.join(','))).toBe(true);
    expect(g2.mode).toBe('flight');
    expect(g2.objects[0]).toBeNull();
  });

  it('обычная система (зона людей) не изменилась: станция и стыковка работают', () => {
    const g = new Game();
    g.newGame();
    enterFlight(g);
    forceArrive(g, humanSeed(g));
    expect(g.isCurrentThargoidZone()).toBe(false);
    expect(g.objects[0]?.kind).toBe('station');
    expect(g.objects[0]?.thargoidBase).toBeFalsy();
    expect(patrolShips(g).length).toBe(0);
    g.dockWithStation();
    expect(g.player.tunnelPhase).toBe(2);
    for (let i = 0; i < TRAFFIC_DOCK_FRAMES + 120; i++) g.step(idle());
    // туннель посадки длится 47 кадров; после него режим станции
    expect(g.mode).toBe('station');
  });
});


describe('неровная граница по пограничным системам', () => {
  it('граница — ломаная через реальные системы около середины карты', () => {
    const g = new Game();
    g.newGame();
    const systems = g.getGalaxySystems();
    const border = computeBorderLine(systems);
    expect(border.pivots.length).toBeGreaterThanOrEqual(4);
    // каждая опорная точка — реальная система из галактики
    for (const p of border.pivots) {
      expect(systems.some((s) => s.x === p.x && s.y === p.y)).toBe(true);
      expect(Math.abs(p.x - THARGOID_ZONE_MIN_X)).toBeLessThanOrEqual(30);
    }
    // граница неровная: X меняется с высотой Y
    const xs = border.pivots.map((p) => p.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThanOrEqual(10);
    expect(Math.abs(border.borderXAt(20) - border.borderXAt(170))).toBeGreaterThan(5);
    // опорные системы отсортированы по Y
    for (let i = 1; i < border.pivots.length; i++) {
      expect(border.pivots[i].y).toBeGreaterThanOrEqual(border.pivots[i - 1].y);
    }
  });

  it('владение системой определяется стороной ломаной границы', () => {
    const g = new Game();
    g.newGame();
    const systems = g.getGalaxySystems();
    const border = g.getWarBorder();
    let human = 0;
    let thargoids = 0;
    for (const s of systems) {
      const owner = g.systemOwner(s.x, s.y);
      expect(owner).toBe(initialZoneAt(s.x, s.y, border));
      // по обе стороны границы участки примерно сопоставимы (равные половины)
      if (owner === 'thargoids') thargoids++; else human++;
    }
    expect(human).toBeGreaterThan(80);
    expect(thargoids).toBeGreaterThan(80);
    expect(Math.abs(human - thargoids)).toBeLessThan(60);
    // ломаная проходит по системам: есть системы в пограничной полосе
    const borderSys = systems.filter((s) => isBorderSystem(s.x, s.y, border));
    expect(borderSys.length).toBeGreaterThanOrEqual(10);
    // среди пограничных систем есть и человеческие, и таргонские
    expect(borderSys.some((s) => g.systemOwner(s.x, s.y) === 'human')).toBe(true);
    expect(borderSys.some((s) => g.systemOwner(s.x, s.y) === 'thargoids')).toBe(true);
  });

  it('фракция системы и зона на карте следуют за владельцем', () => {
    const g = new Game();
    g.newGame();
    const border = g.getWarBorder();
    const systems = g.getGalaxySystems();
    const borderSys = systems.find((s) => isBorderSystem(s.x, s.y, border) && g.systemOwner(s.x, s.y) === 'human')!;
    expect(g.systemFactionAt(borderSys.government, borderSys.x, borderSys.y)).not.toBe('thargoids');
    // захватываем систему таргонами
    g.war.ownership[systemKey(borderSys.x, borderSys.y)] = 'thargoids';
    expect(g.systemOwner(borderSys.x, borderSys.y)).toBe('thargoids');
    expect(g.systemFactionAt(borderSys.government, borderSys.x, borderSys.y)).toBe('thargoids');
    expect(zoneLabel(borderSys.x, borderSys.y, g.warZoneAt(borderSys.x, borderSys.y))).toContain('таргонов');
  });
});

describe('периодические битвы за пограничные системы', () => {
  function flightGame(): Game {
    const g = new Game();
    g.newGame();
    enterFlight(g);
    return g;
  }

  it('битва начинается по таймеру за пограничную систему (со стороны людей или таргонов)', () => {
    const g = flightGame();
    expect(g.war.battle).toBeNull();
    expect(g.war.nextBattleTimer).toBeGreaterThan(0);
    const border = g.getWarBorder();
    g.war.nextBattleTimer = 1;
    g.step(idle());
    const b = g.war.battle!;
    expect(b).toBeTruthy();
    expect(isBorderSystem(b.x, b.y, border)).toBe(true);
    // нападает противоположная владельцу сторона
    expect(b.defender).toBe(g.systemOwner(b.x, b.y));
    expect(b.attacker).not.toBe(b.defender);
    expect(b.framesLeft).toBeGreaterThan(0);
    expect(b.humanScore).toBe(0);
    expect(b.thargoidScore).toBe(0);
    expect(g.messages.some((m) => m.text.includes('БИТВА ЗА СИСТЕМУ'))).toBe(true);
  });

  it('битва идёт по кадрам и завершается исходом; таймер запускает следующую', () => {
    const g = flightGame();
    g.war.nextBattleTimer = 1;
    g.step(idle());
    const b = g.war.battle!;
    // игрок отказался от участия — битва идёт своим ходом
    g.declineBattleOffer();
    const before = b.framesLeft;
    g.step(idle());
    expect(g.war.battle!.framesLeft).toBe(before - 1);
    // ускоряем завершение
    g.war.battle!.framesLeft = 1;
    g.step(idle());
    expect(g.war.battle).toBeNull();
    expect(g.war.battlesFought).toBe(1);
    expect(g.war.nextBattleTimer).toBe(WAR_BATTLE_INTERVAL_FRAMES);
    expect(g.war.lastBattleKey).toBe(b.key);
    const msgs = g.messages.map((m) => m.text).join(' | ');
    expect(msgs.includes('БИТВА ЗА') && (msgs.includes('ПЕРЕШЛА') || msgs.includes('УДЕРЖАЛИ'))).toBe(true);
    // после периода начинается следующая битва
    g.war.nextBattleTimer = 1;
    g.step(idle());
    expect(g.war.battle).toBeTruthy();
  });

  it('исход битвы: вклад игрока решает, иначе атака имеет небольшое преимущество', () => {
    const mk = (over: Partial<WarBattle>): WarBattle => ({
      key: '1,1', seed: [0, 0, 0, 0, 0, 0], name: 'Test', x: 1, y: 1,
      attacker: 'thargoids', defender: 'human', framesLeft: 10, totalFrames: 10,
      humanScore: 0, thargoidScore: 0, ...over,
    });
    expect(resolveBattleOutcome(mk({ humanScore: 1 }), () => 255)).toBe('human');
    expect(resolveBattleOutcome(mk({ thargoidScore: 2 }), () => 0)).toBe('thargoids');
    // без вклада игрока — случайно, с перевесом атакующего
    let attackerWins = 0;
    for (let b = 0; b < 256; b += 4) {
      const w = resolveBattleOutcome(mk({}), () => b);
      if (w === 'thargoids') attackerWins++;
    }
    expect(attackerWins).toBeGreaterThan(32);
    expect(attackerWins).toBeLessThan(48);
  });

  it('победа таргонов переводит пограничную систему под их контроль (база и патруль при прилёте)', () => {
    const g = flightGame();
    const border = g.getWarBorder();
    const systems = g.getGalaxySystems();
    // человеческая пограничная система
    const humanBorder = systems.find((s) => isBorderSystem(s.x, s.y, border) && g.systemOwner(s.x, s.y) === 'human')!;
    const key = systemKey(humanBorder.x, humanBorder.y);
    g.war.battle = {
      key, seed: [...humanBorder.seed], name: humanBorder.name, x: humanBorder.x, y: humanBorder.y,
      attacker: 'thargoids', defender: 'human', framesLeft: 1, totalFrames: 10,
      humanScore: 0, thargoidScore: 1, // игрок помог таргонам / либо исход в их пользу
    };
    g.step(idle());
    expect(g.war.battle).toBeNull();
    expect(g.war.ownership[key]).toBe('thargoids');
    expect(g.systemOwner(humanBorder.x, humanBorder.y)).toBe('thargoids');
    // теперь при прилёте туда — таргонская база и патруль
    const g2 = flightGame();
    g2.war.ownership[key] = 'thargoids';
    forceArrive(g2, [...humanBorder.seed]);
    expect(g2.objects[0]?.thargoidBase).toBe(true);
    expect(patrolShips(g2).length).toBeGreaterThanOrEqual(THARGOID_PATROL_MIN);
  });

  it('победа людей возвращает таргонскую пограничную систему в зону людей (станция вместо базы)', () => {
    const g = flightGame();
    const border = g.getWarBorder();
    const systems = g.getGalaxySystems();
    const thBorder = systems.find((s) => isBorderSystem(s.x, s.y, border) && g.systemOwner(s.x, s.y) === 'thargoids')!;
    const key = systemKey(thBorder.x, thBorder.y);
    g.war.ownership[key] = 'thargoids'; // уже таргонская (или изначально)
    g.war.battle = {
      key, seed: [...thBorder.seed], name: thBorder.name, x: thBorder.x, y: thBorder.y,
      attacker: 'human', defender: 'thargoids', framesLeft: 1, totalFrames: 10,
      humanScore: 1, thargoidScore: 0,
    };
    g.step(idle());
    expect(g.war.ownership[key]).toBe('human');
    const g2 = flightGame();
    g2.war.ownership[key] = 'human';
    forceArrive(g2, [...thBorder.seed]);
    expect(g2.isCurrentThargoidZone()).toBe(false);
    expect(g2.objects[0]?.thargoidBase).toBeFalsy();
    expect(g2.objects[0]?.kind).toBe('station');
    expect(patrolShips(g2).length).toBe(0);
  });

  it('убийства игрока в системе битвы учитываются в её исходе', () => {
    const g = flightGame();
    const border = g.getWarBorder();
    const systems = g.getGalaxySystems();
    const humanBorder = systems.find((s) => isBorderSystem(s.x, s.y, border) && g.systemOwner(s.x, s.y) === 'human')!;
    const key = systemKey(humanBorder.x, humanBorder.y);
    forceArrive(g, [...humanBorder.seed]);
    g.war.battle = {
      key, seed: [...humanBorder.seed], name: humanBorder.name, x: humanBorder.x, y: humanBorder.y,
      attacker: 'thargoids', defender: 'human', framesLeft: 600, totalFrames: 600,
      humanScore: 0, thargoidScore: 0,
    };
    // в системе идёт бой, таргоны атакуют (выставлены при placeSystem? уже нет — выставим вручную)
    // ставим таргонский корабль и уничтожаем его игроком
    const slot = g.findFreeSlot();
    const th = g.spawnObject(slot, 15, { faction: 'thargoids' });
    th.hostility |= OBJ_HOSTILE_BIT;
    g.destroyObject(slot, 'laser', true);
    expect(g.war.battle!.humanScore).toBe(1);
    expect(g.war.battle!.thargoidScore).toBe(0);
    // уничтожение имперского корабля засчитывается таргонам
    const slot2 = g.findFreeSlot();
    g.spawnObject(slot2, 8, { faction: 'empire' });
    g.destroyObject(slot2, 'laser', true);
    expect(g.war.battle!.thargoidScore).toBe(1);
  });

  it('при прилёте в человеческую систему во время битвы появляются атакующие таргоны', () => {
    const g = flightGame();
    const border = g.getWarBorder();
    const systems = g.getGalaxySystems();
    const humanBorder = systems.find((s) => isBorderSystem(s.x, s.y, border) && g.systemOwner(s.x, s.y) === 'human')!;
    const key = systemKey(humanBorder.x, humanBorder.y);
    g.war.battle = {
      key, seed: [...humanBorder.seed], name: humanBorder.name, x: humanBorder.x, y: humanBorder.y,
      attacker: 'thargoids', defender: 'human', framesLeft: 600, totalFrames: 600,
      humanScore: 0, thargoidScore: 0,
    };
    forceArrive(g, [...humanBorder.seed]);
    expect(g.activeBattleHere()).toBe(true);
    const attackers = g.objects.filter((o) => o && o.kind === 'ship' && o.faction === 'thargoids' && (o.hostility & OBJ_HOSTILE_BIT));
    expect(attackers.length).toBeGreaterThanOrEqual(3);
    for (const a of attackers) expect([15, 18, 27]).toContain(a!.modelId);
  });

  it('состояние войны (захваты и битва) сохраняется и загружается', () => {
    const g = flightGame();
    const border = g.getWarBorder();
    const systems = g.getGalaxySystems();
    const humanBorder = systems.find((s) => isBorderSystem(s.x, s.y, border) && g.systemOwner(s.x, s.y) === 'human')!;
    const key = systemKey(humanBorder.x, humanBorder.y);
    g.war.ownership[key] = 'thargoids';
    g.war.battlesFought = 3;
    g.war.nextBattleTimer = 123;
    g.war.battle = {
      key, seed: [...humanBorder.seed], name: humanBorder.name, x: humanBorder.x, y: humanBorder.y,
      attacker: 'human', defender: 'thargoids', framesLeft: 99, totalFrames: 1200,
      humanScore: 2, thargoidScore: 0,
    };
    const save = JSON.parse(JSON.stringify(g.toSave()));
    const g2 = new Game();
    g2.loadSave(save);
    expect(g2.war.ownership[key]).toBe('thargoids');
    expect(g2.war.battlesFought).toBe(3);
    expect(g2.war.nextBattleTimer).toBe(123);
    expect(g2.war.battle?.key).toBe(key);
    expect(g2.war.battle?.framesLeft).toBe(99);
    expect(g2.war.battle?.humanScore).toBe(2);
    expect(g2.systemOwner(humanBorder.x, humanBorder.y)).toBe('thargoids');
  });
});
