import { describe, expect, it } from 'vitest';
import {
  Game,
  IMPERIAL_BATTLESHIP_MODEL_ID,
  IMPERIAL_FIGHTER_MODEL_ID,
  OBJ_HOSTILE_BIT,
  identityBasis,
  orthonormalize,
  steerBasisToward,
  type InputFrame,
  type SpaceObject,
} from '../src/core/game';
import { getModel, modelRadius } from '../src/core/models';
import { factionOfModel } from '../src/core/factions';
import { isBorderSystem, systemKey } from '../src/core/war';
import { generateGalaxy } from '../src/core/galaxy';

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

function humanFleet(g: Game): SpaceObject[] {
  return g.objects.filter((o): o is SpaceObject => !!o && o.kind === 'ship' && o.battleSide === 'human');
}

function thargoidFleet(g: Game): SpaceObject[] {
  return g.objects.filter(
    (o): o is SpaceObject => !!o && o.kind === 'ship' && o.faction === 'thargoids',
  );
}

describe('новые модели флота Империи', () => {
  it('линейный корабль (id 25): название, Империя, 4 турели, радиус 12× Cobra', () => {
    const m = getModel(IMPERIAL_BATTLESHIP_MODEL_ID);
    expect(IMPERIAL_BATTLESHIP_MODEL_ID).toBe(25);
    expect(m.id).toBe(25);
    expect(m.name).toBe('ImperialBattleship');
    expect(m.title).toContain('Линейный корабль');
    expect(factionOfModel(25)).toBe('empire');
    expect(m.faces.length).toBeGreaterThan(20);
    expect(m.hardpoints?.length).toBe(4);
    expect(modelRadius(m)).toBeCloseTo(modelRadius(getModel(9)) * 12, 5);
  });

  it('имперский истребитель (id 26): название, Империя, компактный радиус', () => {
    const m = getModel(IMPERIAL_FIGHTER_MODEL_ID);
    expect(IMPERIAL_FIGHTER_MODEL_ID).toBe(26);
    expect(m.id).toBe(26);
    expect(m.name).toBe('ImperialFighter');
    expect(m.title.toLowerCase()).toContain('истребитель');
    expect(factionOfModel(26)).toBe('empire');
    expect(m.faces.length).toBeGreaterThan(10);
    expect(modelRadius(m)).toBeCloseTo(modelRadius(getModel(9)) * 1.15, 5);
    expect(modelRadius(m)).toBeLessThan(modelRadius(getModel(IMPERIAL_BATTLESHIP_MODEL_ID)));
  });
});

describe('эскадры в битве за пограничную систему', () => {
  it('в человеческой системе: 2–4 линкора, 10–15 истребителей, 1–5 торговцев и равное число таргонов', () => {
    const g = flightGame();
    const seed = borderSeed(g, 'human');
    g.war.battle = {
      key: systemKey(seed[3], seed[1]), seed, name: 'Test', x: seed[3], y: seed[1],
      attacker: 'thargoids', defender: 'human', framesLeft: 600, totalFrames: 600,
      humanScore: 0, thargoidScore: 0,
    };
    forceArrive(g, seed);

    const humans = humanFleet(g);
    const capitals = humans.filter((o) => o.battleRole === 'capital');
    const fighters = humans.filter((o) => o.battleRole === 'fighter');
    const traders = humans.filter((o) => o.battleRole === 'trader');
    expect(capitals.length).toBeGreaterThanOrEqual(2);
    expect(capitals.length).toBeLessThanOrEqual(4);
    expect(fighters.length).toBeGreaterThanOrEqual(10);
    expect(fighters.length).toBeLessThanOrEqual(15);
    expect(traders.length).toBeGreaterThanOrEqual(1);
    expect(traders.length).toBeLessThanOrEqual(5);

    for (const c of capitals) {
      expect(c.modelId).toBe(IMPERIAL_BATTLESHIP_MODEL_ID);
      expect(c.faction).toBe('empire');
      expect(c.turretDirs?.length).toBe(4);
      expect(c.hostility & OBJ_HOSTILE_BIT).toBe(0);
    }
    for (const f of fighters) {
      expect(f.modelId).toBe(IMPERIAL_FIGHTER_MODEL_ID);
      expect(f.faction).toBe('empire');
      expect(f.hostility & OBJ_HOSTILE_BIT).toBe(0);
    }
    for (const t of traders) {
      expect(t.modelId).toBe(9); // Cobra Mk III, как у игрока
      expect(t.faction).toBe('trade');
    }

    const thargoids = thargoidFleet(g);
    const humanTotal = humans.length + 1; // эскадра + игрок
    expect(Math.abs(thargoids.length - humanTotal)).toBeLessThanOrEqual(1);
    const thargCapitals = thargoids.filter((o) => o.battleRole === 'capital');
    expect(thargCapitals.length).toBeGreaterThanOrEqual(2);
    expect(thargCapitals.length).toBeLessThanOrEqual(4);
    for (const c of thargCapitals) expect(c.modelId).toBe(27);
    for (const th of thargoids) {
      expect(th.battleSide).toBe('thargoids');
      expect(th.faction).toBe('thargoids');
      expect(th.hostility & OBJ_HOSTILE_BIT).toBe(OBJ_HOSTILE_BIT);
    }
  });

  it('в таргонской системе: люди высаживаются эскадрой, таргонов с патрулём столько же', () => {
    const g = flightGame();
    const seed = borderSeed(g, 'thargoids');
    const key = systemKey(seed[3], seed[1]);
    g.war.ownership[key] = 'thargoids';
    g.war.battle = {
      key, seed, name: 'Test', x: seed[3], y: seed[1],
      attacker: 'human', defender: 'thargoids', framesLeft: 600, totalFrames: 600,
      humanScore: 0, thargoidScore: 0,
    };
    forceArrive(g, seed);
    expect(g.objects[0]?.thargoidBase).toBe(true);

    const humans = humanFleet(g);
    expect(humans.filter((o) => o.battleRole === 'capital').length).toBeGreaterThanOrEqual(2);
    expect(humans.filter((o) => o.battleRole === 'fighter').length).toBeGreaterThanOrEqual(10);
    expect(humans.filter((o) => o.battleRole === 'trader').length).toBeGreaterThanOrEqual(1);
    const thargoids = thargoidFleet(g);
    expect(thargoids.length).toBeGreaterThanOrEqual(13);
    expect(Math.abs(thargoids.length - (humans.length + 1))).toBeLessThanOrEqual(1);
    // патруль у базы тоже втянут в битву
    expect(thargoids.some((o) => o.battleSide === 'thargoids')).toBe(true);
    const thargCapitals = thargoids.filter((o) => o.battleRole === 'capital');
    expect(thargCapitals.length).toBeGreaterThanOrEqual(2);
    expect(thargCapitals.length).toBeLessThanOrEqual(4);
    for (const c of thargCapitals) expect(c.modelId).toBe(27);
  });

  it('корабли обеих сторон в битве атакуют друг друга, а не только игрока', () => {
    const g = flightGame();
    g.objects.fill(null, 1);
    g.objects[0]!.pos = { x: 0, y: 0, z: -100 };
    g.celestial = [];
    g.player.pos = { x: 0, y: 0, z: 0 };
    g.player.basis = identityBasis();
    g.player.flightSpeed = 0;
    g.player.inputSpeed = 0;

    const human = g.spawnObject(1, IMPERIAL_FIGHTER_MODEL_ID, {
      faction: 'empire', pos: { x: 0, y: 0, z: 20 }, speed: 0,
    });
    human.battleSide = 'human';
    human.battleRole = 'fighter';
    human.basis = identityBasis();
    human.laserTimer = 0;
    const thargoid = g.spawnObject(2, 18, {
      faction: 'thargoids', pos: { x: 0, y: 0, z: 26 }, speed: 0,
    });
    thargoid.battleSide = 'thargoids';
    thargoid.battleRole = 'thargoid';
    thargoid.basis = identityBasis();
    steerBasisToward(thargoid.basis, { x: 0, y: 0, z: -1 }, Math.PI);
    orthonormalize(thargoid.basis);
    thargoid.laserTimer = 0;

    let sawHumanBeam = false;
    let sawThargoidBeam = false;
    let damaged = false;
    for (let i = 0; i < 150; i++) {
      g.step(idle());
      for (const b of g.beams) {
        if (b.color[2] > 0.9 && b.color[0] < 0.6) sawHumanBeam = true;
        if (b.color[0] > 0.9 && b.color[1] < 0.7) sawThargoidBeam = true;
      }
      if (human.energy < human.maxEnergy || thargoid.energy < thargoid.maxEnergy) damaged = true;
      if (sawHumanBeam && sawThargoidBeam && damaged) break;
    }
    expect(sawHumanBeam || sawThargoidBeam).toBe(true);
    expect(damaged).toBe(true);
    // огонь таргонов не делает имперский корабль враждебным игроку
    if (human.active && !human.exploding) {
      expect(human.hostility & OBJ_HOSTILE_BIT).toBe(0);
    }
  });

  it('уничтожение кораблей эскадрами засчитывается в исход битвы', () => {
    const g = flightGame();
    const seed = borderSeed(g, 'human');
    const key = systemKey(seed[3], seed[1]);
    g.war.battle = {
      key, seed, name: 'Test', x: seed[3], y: seed[1],
      attacker: 'thargoids', defender: 'human', framesLeft: 600, totalFrames: 600,
      humanScore: 0, thargoidScore: 0,
    };
    forceArrive(g, seed);
    const humanShips = humanFleet(g);
    const thargoids = thargoidFleet(g);
    expect(humanShips.length).toBeGreaterThan(0);
    expect(thargoids.length).toBeGreaterThan(0);
    const h = humanShips[0];
    const th = thargoids[0];
    g.destroyObject(th.slot, 'laser', false, 'human');
    expect(g.war.battle!.humanScore).toBe(1);
    g.destroyObject(h.slot, 'laser', false, 'thargoids');
    expect(g.war.battle!.thargoidScore).toBe(1);
  });

  it('после завершения битвы корабли эскадр покидают систему', () => {
    const g = flightGame();
    const seed = borderSeed(g, 'human');
    const key = systemKey(seed[3], seed[1]);
    g.war.battle = {
      key, seed, name: 'Test', x: seed[3], y: seed[1],
      attacker: 'thargoids', defender: 'human', framesLeft: 600, totalFrames: 600,
      humanScore: 0, thargoidScore: 0,
    };
    forceArrive(g, seed);
    expect(humanFleet(g).length).toBeGreaterThan(0);
    // уничтожаем всех таргонов — флот переходит к сбору и уходу
    for (const o of g.objects) {
      if (o && o.active && o.kind === 'ship' && o.faction === 'thargoids') {
        g.destroyObject(o.slot, 'laser', false, 'human');
      }
    }
    let sawDepart = false;
    for (let i = 0; i < 3000 && g.war.battle; i++) {
      g.step(idle());
      if (g.battleFlow?.phase === 'depart') sawDepart = true;
    }
    expect(g.war.battle).toBeNull();
    expect(sawDepart).toBe(true);
    const leftoverFleet = g.objects.filter((o) => o && o.active && o.battleFleet);
    expect(leftoverFleet.length).toBe(0);
    const leftHuman = g.objects.filter(
      (o) => o && o.active && o.kind === 'ship' && o.battleSide === 'human',
    );
    expect(leftHuman.length).toBe(0);
  });
});
