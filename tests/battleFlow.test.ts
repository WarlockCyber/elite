import { describe, expect, it } from 'vitest';
import {
  Game,
  OBJ_HOSTILE_BIT,
  THARGOID_DAMAGE_ARMOR,
  THARGOID_CAPITAL_MODEL_ID,
  identityBasis,
  type InputFrame,
  type SpaceObject,
} from '../src/core/game';
import { getModel, modelRadius } from '../src/core/models';
import { factionOfModel } from '../src/core/factions';
import { isBorderSystem, systemKey, THARGOID_BASE_ENERGY } from '../src/core/war';
import { generateGalaxy } from '../src/core/galaxy';

const idle = (over: Partial<InputFrame> = {}): InputFrame => ({
  yaw: 0, pitch: 0, accelerate: 0, brake: 0, fire: false, ...over,
});

type GameInternals = {
  hitObject(slot: number, power: number, source: 'laser' | 'missile' | 'bomb', byPlayer?: boolean, attackerSide?: 'human' | 'thargoids'): void;
};

function flightGame(): Game {
  const g = new Game();
  g.newGame();
  if (g.mode === 'station') g.launchFromStation(true);
  for (let i = 0; i < 50; i++) g.step(idle());
  g.player.tunnelPhase = 0;
  g.player.controlsLocked = false;
  g.player.flightSpeed = 0;
  g.player.inputSpeed = 0;
  g.player.pos = { x: 0, y: 0, z: 0 };
  g.player.basis = identityBasis();
  g.spawnCounter = 1_000_000;
  return g;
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
  g.player.basis = identityBasis();
}

function borderSeed(g: Game, owner: 'human' | 'thargoids'): number[] {
  const border = g.getWarBorder();
  const sys = generateGalaxy(g.galaxySeed).find(
    (s) => isBorderSystem(s.x, s.y, border) && g.systemOwner(s.x, s.y) === owner,
  )!;
  return [...sys.seed];
}

function battleInSystem(g: Game, seed: number[], defender: 'human' | 'thargoids'): string {
  const key = systemKey(seed[3], seed[1]);
  if (defender === 'thargoids') g.war.ownership[key] = 'thargoids';
  g.war.battle = {
    key, seed: [...seed], name: 'Test', x: seed[3], y: seed[1],
    attacker: defender === 'human' ? 'thargoids' : 'human',
    defender, framesLeft: 600, totalFrames: 600,
    humanScore: 0, thargoidScore: 0,
  };
  forceArrive(g, seed);
  return key;
}

function destroyAllThargoidShips(g: Game): void {
  for (const o of g.objects) {
    if (o && o.active && !o.exploding && o.kind === 'ship' && o.faction === 'thargoids') {
      g.destroyObject(o.slot, 'laser', false, 'human');
    }
  }
}

function live(g: Game, side: 'human' | 'thargoids', role?: string): SpaceObject[] {
  return g.objects.filter(
    (o): o is SpaceObject =>
      !!o && o.active && !o.exploding && o.kind === 'ship'
      && o.battleSide === side && (!role || o.battleRole === role),
  );
}

describe('тарьгонский линкор и стойкость таргонов', () => {
  it('модель таргонского линкора (id 27): линкор, фракция таргонов, 4 турели', () => {
    const m = getModel(THARGOID_CAPITAL_MODEL_ID);
    expect(THARGOID_CAPITAL_MODEL_ID).toBe(27);
    expect(m.id).toBe(27);
    expect(m.name).toBe('ThargoidDreadnought');
    expect(m.title.toLowerCase()).toContain('линкор');
    expect(factionOfModel(27)).toBe('thargoids');
    expect(m.faces.length).toBeGreaterThan(15);
    expect(m.hardpoints?.length).toBe(4);
    expect(modelRadius(m)).toBeCloseTo(modelRadius(getModel(9)) * 10, 5);
    expect(m.maxEnergy).toBeLessThanOrEqual(250);
  });

  it('таргоны гораздо крепче: урон по ним снижается, одного попадания мало', () => {
    const g = flightGame();
    g.objects.fill(null, 1);
    g.objects[0]!.pos = { x: 0, y: 0, z: -200 };
    g.celestial = [];
    g.player.pos = { x: 0, y: 0, z: 0 };
    const th = g.spawnObject(1, 15, { faction: 'thargoids', pos: { x: 0, y: 0, z: 10 }, speed: 0 });
    th.hostility |= OBJ_HOSTILE_BIT;
    const internals = g as unknown as GameInternals;
    const e0 = th.energy;
    expect(e0).toBe(240);
    internals.hitObject(1, 15, 'laser', false, 'human');
    // 15 * 0.65 = 9.75 → 10 урона
    expect(th.energy).toBe(e0 - Math.round(15 * THARGOID_DAMAGE_ARMOR));
    expect(th.active).toBe(true);
    expect(th.exploding).toBe(false);
    let hits = 1;
    while (th.active && !th.exploding && hits < 100) {
      internals.hitObject(1, 15, 'laser', false, 'human');
      hits++;
    }
    expect(hits).toBeGreaterThan(20); // раньше таргон гибнул от первого попадания
    expect(th.exploding).toBe(true);
  });

  it('исправлен баг энергии: корабль с энергией больше 128 не гибнет от первого попадания', () => {
    const g = flightGame();
    g.objects.fill(null, 1);
    g.objects[0]!.pos = { x: 0, y: 0, z: -200 };
    g.celestial = [];
    g.player.pos = { x: 0, y: 0, z: 0 };
    const trader = g.spawnObject(1, 9, { faction: 'trade', pos: { x: 0, y: 0, z: 10 }, speed: 0 });
    expect(trader.energy).toBe(150);
    const internals = g as unknown as GameInternals;
    internals.hitObject(1, 15, 'laser', false, 'human');
    expect(trader.active).toBe(true);
    expect(trader.exploding).toBe(false);
    expect(trader.energy).toBe(135);
  });
});

describe('сценарий битвы: победа, уничтожение базы, сбор и уход флота', () => {
  it('в человеческой системе: после уничтожения врагов флот собирает истребители и уходит в гипер', () => {
    const g = flightGame();
    const seed = borderSeed(g, 'human');
    battleInSystem(g, seed, 'human');
    expect(g.battleFlow?.phase).toBe('fight');
    const fighters0 = live(g, 'human', 'fighter').length;
    const capitals0 = live(g, 'human', 'capital').length;
    expect(fighters0).toBeGreaterThanOrEqual(10);
    expect(capitals0).toBeGreaterThanOrEqual(2);

    destroyAllThargoidShips(g);
    g.step(idle());
    expect(g.battleFlow?.phase).toBe('collect');

    let sawDepartWithShips = false;
    for (let i = 0; i < 3000 && g.war.battle; i++) {
      g.step(idle());
      if (g.battleFlow?.phase === 'depart') {
        if (live(g, 'human').length > 0) {
          sawDepartWithShips = true;
          expect(live(g, 'human', 'capital').every((c) => c.jumpAnim?.dir === 'out')).toBe(true);
        }
      }
    }
    expect(g.war.battle).toBeNull();
    expect(sawDepartWithShips).toBe(true);
    expect(g.war.battlesFought).toBe(1);
    expect(g.systemOwner(seed[3], seed[1])).toBe('human');
    expect(live(g, 'human').length).toBe(0);
  });

  it('в системе таргонов: флот уничтожает базу, собирает истребители, уходит и система переходит людям', () => {
    const g = flightGame();
    const seed = borderSeed(g, 'thargoids');
    const key = battleInSystem(g, seed, 'thargoids');
    expect(g.objects[0]?.thargoidBase).toBe(true);
    const baseBefore = g.objects[0]!;
    expect(baseBefore.energy).toBe(THARGOID_BASE_ENERGY);

    destroyAllThargoidShips(g);
    // фаза атаки базы: её уничтожают линейные корабли флота без участия игрока
    let sawBasePhase = false;
    let baseDestroyedByFleet = false;
    for (let i = 0; i < 1500 && g.war.battle; i++) {
      g.step(idle());
      if (g.battleFlow?.phase === 'base') sawBasePhase = true;
      if (baseBefore.exploding || baseBefore.energy <= 0) baseDestroyedByFleet = true;
      if (sawBasePhase && g.battleFlow?.phase === 'collect') break;
    }
    expect(sawBasePhase).toBe(true);
    expect(baseDestroyedByFleet).toBe(true);
    expect(g.battleFlow?.phase).toBe('collect');
    expect(g.destroyedThargoidBases.has(seed.join(','))).toBe(true);

    // сбор истребителей и уход больших кораблей
    let sawDepart = false;
    for (let i = 0; i < 3000 && g.war.battle; i++) {
      g.step(idle());
      if (g.battleFlow?.phase === 'depart') {
        sawDepart = true;
        const big = live(g, 'human').filter((o) => o.battleRole === 'capital' || o.battleRole === 'trader');
        expect(big.every((o) => o.jumpAnim?.dir === 'out')).toBe(true);
      }
    }
    expect(sawDepart).toBe(true);
    expect(g.war.battle).toBeNull();
    expect(g.war.ownership[key]).toBe('human');
    expect(g.systemOwner(seed[3], seed[1])).toBe('human');
  });

  it('истребители собираются на линейных кораблях (исчезают в ангарах)', () => {
    const g = flightGame();
    const seed = borderSeed(g, 'human');
    battleInSystem(g, seed, 'human');
    const totalFighters = g.battleFlow!.totalFighters;
    expect(totalFighters).toBeGreaterThanOrEqual(10);
    destroyAllThargoidShips(g);
    g.step(idle());
    expect(g.battleFlow?.phase).toBe('collect');
    let maxCollected = 0;
    for (let i = 0; i < 1500 && g.battleFlow?.phase === 'collect'; i++) {
      g.step(idle());
      maxCollected = Math.max(maxCollected, g.battleFlow?.collectedFighters ?? 0);
    }
    expect(g.battleFlow?.phase).toBe('depart');
    expect(maxCollected).toBe(totalFighters);
  });
});

describe('поражение и эвакуация', () => {
  it('если уничтожены все линейные корабли Империи — битва проиграна, игрока эвакуируют', () => {
    const g = flightGame();
    const seed = borderSeed(g, 'human');
    const key = battleInSystem(g, seed, 'human');
    const humanCapitals = live(g, 'human', 'capital');
    expect(humanCapitals.length).toBeGreaterThanOrEqual(2);
    for (const c of humanCapitals) {
      g.destroyObject(c.slot, 'laser', false, 'thargoids');
    }
    g.step(idle());
    expect(g.war.battle).toBeNull();
    expect(g.battleFlow).toBeNull();
    expect(g.war.ownership[key]).toBe('thargoids');
    expect(g.systemOwner(seed[3], seed[1])).toBe('thargoids');
    expect(g.messages.some((m) => m.text.includes('ЭВАКУАЦИЯ'))).toBe(true);
    // таргоны-победители остаются в системе как обычные враждебные корабли
    const survivors = g.objects.filter(
      (o) => o && o.active && !o.exploding && o.kind === 'ship' && o.faction === 'thargoids',
    );
    expect(survivors.length).toBeGreaterThan(0);
    for (const s of survivors) expect(s!.battleSide).toBeUndefined();
  });

  it('в битве с участием игрока поражение запускает возврат транспортом (эвакуацию)', () => {
    const g = flightGame();
    const seed = borderSeed(g, 'human');
    const originSeed = [...g.commander.systemSeed];
    const key = battleInSystem(g, seed, 'human');
    g.battleTrip = {
      originSeed,
      originName: 'Origin',
      originPos: { x: 0, y: 0, z: 0 },
      originBasis: identityBasis(),
      originFlightSpeed: 0,
      originInputSpeed: 0,
      originFlightYaw: 0,
      originFlightPitch: 0,
      originTargetSeed: null,
      originTargetName: '',
      originTargetDistance: 0,
      originTargetX: 0,
      originTargetY: 0,
      battleKey: key,
      battleSeed: [...seed],
      battleName: 'Test',
    };
    for (const c of live(g, 'human', 'capital')) {
      g.destroyObject(c.slot, 'laser', false, 'thargoids');
    }
    g.step(idle());
    expect(g.war.battle).toBeNull();
    expect(g.cutscene?.purpose).toBe('battleBack');
    expect(g.cutscene?.stage).toBe('pickup');
  });
});
