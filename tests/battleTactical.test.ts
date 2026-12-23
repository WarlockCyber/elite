import { describe, expect, it } from 'vitest';
import { Game, identityBasis, type InputFrame, type SpaceObject } from '../src/core/game';
import { isBorderSystem, systemKey } from '../src/core/war';
import { generateGalaxy, prettySystemName } from '../src/core/galaxy';
import { FACTIONS } from '../src/core/factions';

const idle = (over: Partial<InputFrame> = {}): InputFrame => ({
  yaw: 0, pitch: 0, accelerate: 0, brake: 0, fire: false, ...over,
});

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

function live(g: Game, side: 'human' | 'thargoids', role?: string): SpaceObject[] {
  return g.objects.filter(
    (o): o is SpaceObject =>
      !!o && o.active && !o.exploding && o.kind === 'ship'
      && o.battleSide === side && (!role || o.battleRole === role),
  );
}

describe('тактический экран боя за планету', () => {
  it('вне боя и вне полёта сводки нет', () => {
    const g = new Game();
    g.newGame();
    expect(g.getBattleTacticalSummary()).toBeNull();
    g.launchFromStation(true);
    for (let i = 0; i < 50; i++) g.step(idle());
    g.player.controlsLocked = false;
    expect(g.getBattleTacticalSummary()).toBeNull();
  });

  it('в бою в системе: стороны, типы, количества и цвета фракций', () => {
    const g = flightGame();
    const seed = borderSeed(g, 'human');
    battleInSystem(g, seed, 'human');
    const sum = g.getBattleTacticalSummary();
    expect(sum).toBeTruthy();
    expect(sum!.planetName).toBe(prettySystemName('Test').toUpperCase());
    expect(sum!.phase).toBe('fight');

    const humans = live(g, 'human');
    const thargoids = live(g, 'thargoids');
    // эскадра людей + корабль игрока
    expect(sum!.human.total).toBe(humans.length + 1);
    expect(sum!.thargoids.total).toBe(thargoids.length);
    expect(sum!.human.total).toBe(sum!.human.rows.reduce((s, r) => s + r.count, 0));
    expect(sum!.thargoids.total).toBe(sum!.thargoids.rows.reduce((s, r) => s + r.count, 0));
    const playerRow = sum!.human.rows.find((r) => r.type === 'Ваш корабль');
    expect(playerRow).toBeTruthy();
    expect(playerRow!.count).toBe(1);
    expect(playerRow!.faction).toBe('trade');
    expect(playerRow!.color).toBe(FACTIONS.trade.scannerColor);
    // на таргонской стороне подбор флота учитывает игрока — силы сходятся
    expect(Math.abs(sum!.thargoids.total - sum!.human.total)).toBeLessThanOrEqual(1);
    expect(sum!.human.side).toBe('human');
    expect(sum!.thargoids.side).toBe('thargoids');
    expect(sum!.human.color).toBe(FACTIONS.empire.scannerColor);
    expect(sum!.thargoids.color).toBe(FACTIONS.thargoids.scannerColor);

    // Люди: линкор, истребитель (Империя) и торговец (Лига).
    const cap = sum!.human.rows.find((r) => r.type === 'Линкор')!;
    const fighter = sum!.human.rows.find((r) => r.type === 'Истребитель')!;
    const trader = sum!.human.rows.find((r) => r.type === 'Торговец')!;
    expect(cap.count).toBe(live(g, 'human', 'capital').length);
    expect(fighter.count).toBe(live(g, 'human', 'fighter').length);
    expect(trader.count).toBe(live(g, 'human', 'trader').length);
    expect(cap.color).toBe(FACTIONS.empire.scannerColor);
    expect(cap.faction).toBe('empire');
    expect(fighter.color).toBe(FACTIONS.empire.scannerColor);
    expect(fighter.faction).toBe('empire');
    expect(trader.color).toBe(FACTIONS.trade.scannerColor);
    expect(trader.faction).toBe('trade');
    // Линкор идёт первым.
    expect(sum!.human.rows[0].type).toBe('Линкор');

    // Таргоны: линкор (Таргонский линкор) и мелкие корабли, все зелёные.
    const tCap = sum!.thargoids.rows.find((r) => r.type === 'Линкор')!;
    expect(tCap.count).toBe(live(g, 'thargoids', 'capital').length);
    expect(tCap.color).toBe(FACTIONS.thargoids.scannerColor);
    expect(tCap.faction).toBe('thargoids');
    expect(sum!.thargoids.rows[0].type).toBe('Линкор');
    for (const r of sum!.thargoids.rows) {
      expect(r.color).toBe(FACTIONS.thargoids.scannerColor);
      expect(r.faction).toBe('thargoids');
      expect(r.count).toBeGreaterThan(0);
    }
    const regular = sum!.thargoids.rows.filter((r) => r.type !== 'Линкор');
    expect(regular.length).toBeGreaterThan(0);
    for (const r of regular) {
      expect(['Таргон', 'Тарглет', 'Таргон-6']).toContain(r.type);
    }
    expect(regular.reduce((s, r) => s + r.count, 0)).toBe(live(g, 'thargoids').length - tCap.count);
  });

  it('потери обновляют тактический экран', () => {
    const g = flightGame();
    const seed = borderSeed(g, 'human');
    battleInSystem(g, seed, 'human');
    const before = g.getBattleTacticalSummary()!;
    const fighter = live(g, 'human', 'fighter')[0];
    const fightersBefore = before.human.rows.find((r) => r.type === 'Истребитель')!.count;
    g.destroyObject(fighter.slot, 'laser', false);
    const after = g.getBattleTacticalSummary()!;
    expect(after.human.rows.find((r) => r.type === 'Истребитель')!.count).toBe(fightersBefore - 1);
    expect(after.human.total).toBe(before.human.total - 1);
    expect(after.human.rows.some((r) => r.type === 'Ваш корабль' && r.count === 1)).toBe(true);

    const th = live(g, 'thargoids').find((o) => o.battleRole !== 'capital')!;
    const tBefore = g.getBattleTacticalSummary()!.thargoids.total;
    g.destroyObject(th.slot, 'laser', false, 'human');
    expect(g.getBattleTacticalSummary()!.thargoids.total).toBe(tBefore - 1);
  });

  it('в таргонской системе патруль учитывается в таргонской стороне', () => {
    const g = flightGame();
    const seed = borderSeed(g, 'thargoids');
    battleInSystem(g, seed, 'thargoids');
    const sum = g.getBattleTacticalSummary()!;
    expect(sum.thargoids.total).toBe(live(g, 'thargoids').length);
    expect(sum.human.total).toBe(live(g, 'human').length + 1);
    expect(sum.thargoids.total).toBeGreaterThan(0);
  });

  it('погибший игрок не учитывается в счёте людей', () => {
    const g = flightGame();
    const seed = borderSeed(g, 'human');
    battleInSystem(g, seed, 'human');
    const before = g.getBattleTacticalSummary()!;
    expect(before.human.rows.some((r) => r.type === 'Ваш корабль')).toBe(true);
    g.player.dead = true;
    const after = g.getBattleTacticalSummary()!;
    expect(after.human.rows.some((r) => r.type === 'Ваш корабль')).toBe(false);
    expect(after.human.total).toBe(before.human.total - 1);
  });

  it('фазы битвы отражаются в сводке и в списке заданий', () => {
    const g = flightGame();
    const seed = borderSeed(g, 'human');
    battleInSystem(g, seed, 'human');
    expect(g.getBattleTacticalSummary()!.phase).toBe('fight');
    g.battleFlow!.phase = 'collect';
    expect(g.getBattleTacticalSummary()!.phase).toBe('collect');
    g.battleFlow!.phase = 'depart';
    expect(g.getBattleTacticalSummary()!.phase).toBe('depart');
  });

  it('без активной битвы или на станции сводка исчезает', () => {
    const g = flightGame();
    const seed = borderSeed(g, 'human');
    battleInSystem(g, seed, 'human');
    expect(g.getBattleTacticalSummary()).toBeTruthy();
    g.battleFlow = null;
    expect(g.getBattleTacticalSummary()).toBeNull();
    g.mode = 'station';
    expect(g.getBattleTacticalSummary()).toBeNull();
  });
});
