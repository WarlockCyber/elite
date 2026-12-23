import { describe, expect, it } from 'vitest';
import {
  Game,
  BATTLE_ARMOR,
  BATTLE_CAPITAL_SPEED,
  identityBasis,
  len,
  sub,
  type InputFrame,
  type SpaceObject,
} from '../src/core/game';
import { isBorderSystem, systemKey } from '../src/core/war';
import { generateGalaxy } from '../src/core/galaxy';

const idle = (over: Partial<InputFrame> = {}): InputFrame => ({
  yaw: 0, pitch: 0, accelerate: 0, brake: 0, fire: false, ...over,
});

type Internals = {
  hitObject(slot: number, power: number, source: 'laser' | 'missile' | 'bomb', byPlayer?: boolean, attackerSide?: 'human' | 'thargoids'): void;
  applySystemState(target: number[]): void;
  placeSystem(seed: number[], docked: boolean, opts?: { battleArrival?: boolean }): void;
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

function borderSeed(g: Game, owner: 'human' | 'thargoids'): number[] {
  const border = g.getWarBorder();
  const sys = generateGalaxy(g.galaxySeed).find(
    (s) => isBorderSystem(s.x, s.y, border) && g.systemOwner(s.x, s.y) === owner,
  )!;
  return [...sys.seed];
}

/** Битва в системе с прибытием военным транспортом (позиция как в игре). */
function battleInSystem(g: Game, seed: number[], defender: 'human' | 'thargoids'): string {
  const key = systemKey(seed[3], seed[1]);
  if (defender === 'thargoids') g.war.ownership[key] = 'thargoids';
  g.war.battle = {
    key, seed: [...seed], name: 'Test', x: seed[3], y: seed[1],
    attacker: defender === 'human' ? 'thargoids' : 'human',
    defender, framesLeft: 600, totalFrames: 600,
    humanScore: 0, thargoidScore: 0,
  };
  const internals = g as unknown as Internals;
  internals.applySystemState([...seed]);
  g.mode = 'flight';
  internals.placeSystem([...seed], false, { battleArrival: true });
  g.player.tunnelPhase = 0;
  g.player.controlsLocked = false;
  g.player.flightSpeed = 0;
  g.player.inputSpeed = 0;
  g.spawnCounter = 1_000_000;
  return key;
}

function battleShips(g: Game): SpaceObject[] {
  return g.objects.filter(
    (o): o is SpaceObject => !!o && o.active && !o.exploding && o.kind === 'ship' && !!o.battleSide,
  );
}

function minPairDistance(ships: SpaceObject[]): number {
  let min = Infinity;
  for (let i = 0; i < ships.length; i++) {
    for (let j = i + 1; j < ships.length; j++) {
      min = Math.min(min, len(sub(ships[i].pos, ships[j].pos)));
    }
  }
  return min;
}

describe('просторное сражение: дистанции и строй', () => {
  for (const owner of ['human', 'thargoids'] as const) {
    it(`эскадры появляются далеко от базы и с большими интервалами (${owner})`, () => {
      const g = flightGame();
      const seed = borderSeed(g, owner);
      battleInSystem(g, seed, owner);
      const base = g.objects[0]!;
      const ships = battleShips(g);
      expect(ships.length).toBeGreaterThan(20);
      // эскадра далеко от базы
      const minBase = Math.min(...ships.map((o) => len(sub(o.pos, base.pos))));
      expect(minBase).toBeGreaterThan(55);
      // корабли расставлены с большими интервалами
      expect(minPairDistance(ships)).toBeGreaterThan(17.5);
      // якоря эскадр далеко разнесены друг от друга
      const humanCaps = ships.filter((o) => o.battleSide === 'human' && o.battleRole === 'capital');
      const thargCaps = ships.filter((o) => o.battleSide === 'thargoids' && o.battleRole === 'capital');
      expect(humanCaps.length).toBeGreaterThan(0);
      expect(thargCaps.length).toBeGreaterThan(0);
      const capDist = len(sub(humanCaps[0].pos, thargCaps[0].pos));
      expect(capDist).toBeGreaterThan(150);
    });
  }

  it('линейные корабли не крутятся как волчки: курс в бою неизменен', () => {
    const g = flightGame();
    const seed = borderSeed(g, 'human');
    battleInSystem(g, seed, 'human');
    g.player.pos = { x: 0, y: 1500, z: 0 }; // игрок в стороне, наблюдаем бой
    const caps = battleShips(g).filter((o) => o.battleRole === 'capital');
    expect(caps.length).toBeGreaterThanOrEqual(2);
    const initial = caps.map((c) => ({ obj: c, f: { ...c.basis.f }, r: { ...c.basis.r } }));
    let maxTurn = 0;
    for (let i = 0; i < 240; i++) {
      g.player.pos = { x: 0, y: 1500, z: 0 };
      g.step(idle());
      for (const it of initial) {
        if (!it.obj.active || it.obj.exploding) continue;
        const f = it.obj.basis.f;
        const cos = Math.max(-1, Math.min(1, f.x * it.f.x + f.y * it.f.y + f.z * it.f.z));
        maxTurn = Math.max(maxTurn, Math.acos(cos));
        expect(it.obj.speed).toBeLessThanOrEqual(BATTLE_CAPITAL_SPEED + 0.01);
      }
    }
    expect(maxTurn).toBeLessThan(1e-6);
  });

  it('в бою корабли держат дистанцию и не сбиваются в кучу', () => {
    const g = flightGame();
    const seed = borderSeed(g, 'human');
    battleInSystem(g, seed, 'human');
    let minDist = Infinity;
    for (let i = 0; i < 600; i++) {
      g.player.pos = { x: 0, y: 1500, z: 0 };
      g.step(idle());
      const ships = battleShips(g);
      if (ships.length >= 2) minDist = Math.min(minDist, minPairDistance(ships));
    }
    // заходы истребителей проходят с промахом в ~16+ единиц, не вплотную
    expect(minDist).toBeGreaterThan(8);
  });
});

describe('баланс крепости кораблей людей и таргонов', () => {
  function hitsToKill(g: Game, modelId: number, over: Partial<SpaceObject>, power: number): number {
    g.objects.fill(null, 1);
    g.objects[0]!.pos = { x: 0, y: 0, z: -500 };
    const obj = g.spawnObject(1, modelId, { pos: { x: 0, y: 0, z: 20 }, speed: 0, ...over });
    const internals = g as unknown as Internals;
    let hits = 0;
    while (obj.active && !obj.exploding && hits < 200) {
      internals.hitObject(1, power, 'laser', false, over.battleSide);
      hits++;
    }
    return hits;
  }

  it('линкоры людей и таргонов одинаково крепки', () => {
    const g = flightGame();
    const human = hitsToKill(g, 25, { faction: 'empire', battleSide: 'human', battleRole: 'capital' }, 20);
    const tharg = hitsToKill(g, 27, { faction: 'thargoids', battleSide: 'thargoids', battleRole: 'capital' }, 20);
    expect(human).toBe(tharg);
    expect(human).toBe(25); // 250 энергии при броне 0.5
    expect(BATTLE_ARMOR.humanCapital).toBe(BATTLE_ARMOR.thargoidCapital);
  });

  it('истребитель и таргоновский легкий корабль сопоставимы по крепости', () => {
    const g = flightGame();
    const fighter = hitsToKill(g, 26, { faction: 'empire', battleSide: 'human', battleRole: 'fighter' }, 20);
    const tharglet = hitsToKill(g, 18, { faction: 'thargoids', battleSide: 'thargoids', battleRole: 'thargoid', maxEnergy: 180, energy: 180 }, 20);
    // мелкий таргон в бою: 180 / round(20*0.9) = 10 попаданий,
    // истребитель: 85 / round(20*0.4) = 11 попаданий — сопоставимо
    expect(Math.abs(tharglet - fighter)).toBeLessThanOrEqual(1);
  });

  it('торговец и обычный таргон сопоставимы по крепости', () => {
    const g = flightGame();
    const trader = hitsToKill(g, 9, { faction: 'trade', battleSide: 'human', battleRole: 'trader' }, 20);
    const thargoid = hitsToKill(g, 15, { faction: 'thargoids', battleSide: 'thargoids', battleRole: 'thargoid' }, 20);
    expect(Math.abs(trader - thargoid)).toBeLessThanOrEqual(1);
  });
});
