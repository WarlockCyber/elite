import { describe, expect, it } from 'vitest';
import { Game, type InputFrame, type SpaceObject } from '../src/core/game';
import {
  MS_ACCEPT_BIT,
  MS_CARGO_BIT,
  MS_CLOAK_BIT,
  MS_MARK1_BIT,
  MS_MARK2_BIT,
  MS_MARK3_BIT,
  MS_MARK4_BIT,
  isDiagonalSystem,
  missionRegionMetric,
  warRegion,
  warTaskNumber,
} from '../src/core/missions';
import { generateGalaxy, fuelCostBetween } from '../src/core/galaxy';
import { isBorderSystem } from '../src/core/war';
import { cashTenths } from '../src/core/trade';

const idle = (over: Partial<InputFrame> = {}): InputFrame => ({
  yaw: 0, pitch: 0, accelerate: 0, brake: 0, fire: false, ...over,
});

function forceArrive(g: Game, seed: number[]): void {
  const gAny = g as unknown as { player: { jumpTarget: number[] | null }; completeJump(): void };
  gAny.player.jumpTarget = [...seed];
  gAny.completeJump();
}

function enterFlight(g: Game): void {
  if (g.mode === 'station') g.launchFromStation(true);
  for (let i = 0; i < 50; i++) g.step(idle());
  g.player.tunnelPhase = 0;
  g.player.controlsLocked = false;
  g.player.flightSpeed = 0;
  g.player.inputSpeed = 0;
}

function dockAtStation(g: Game): void {
  g.dockWithStation();
  for (let i = 0; i < 50; i++) g.step(idle());
}

/** Прибыть в приграничную (к зоне таргонов) человеческую систему и сесть на станцию. */
function arriveAtBorderStation(g: Game): void {
  const border = g.getWarBorder();
  const sys = g.getGalaxySystems().find(
    (s) => isBorderSystem(s.x, s.y, border) && g.systemOwner(s.x, s.y) === 'human',
  )!;
  expect(sys).toBeTruthy();
  enterFlight(g);
  forceArrive(g, [...sys.seed]);
  g.player.tunnelPhase = 0;
  g.player.controlsLocked = false;
  dockAtStation(g);
  expect(g.mode).toBe('station');
  g.pendingOffer = null;
}

describe('области и вспомогательные функции миссий', () => {
  it('главная диагональ: -8 <= Y-X <= 7', () => {
    expect(isDiagonalSystem(50, 52)).toBe(true);
    expect(isDiagonalSystem(50, 50)).toBe(true);
    expect(isDiagonalSystem(50, 57)).toBe(true);
    expect(isDiagonalSystem(50, 58)).toBe(false);
    expect(isDiagonalSystem(50, 42)).toBe(true);
    expect(isDiagonalSystem(50, 41)).toBe(false);
  });

  it('область войны существует только в первой галактике при Invasion >= 2', () => {
    expect(warRegion(1, 0x81, 3, 65)).toBe('none');
    expect(warRegion(0, 1, 3, 65)).toBe('none');
    expect(warRegion(0, 0x81, 3, 65)).toBe('resisting');
    expect(warRegion(0, 0x81, 200, 10)).toBe('free');
    expect(missionRegionMetric(3, 65)).toBeLessThan(900);
  });

  it('в первой галактике есть системы в полосе сопротивления', () => {
    const systems = generateGalaxy([0x4a, 0x5a, 0x48, 0x02, 0x53, 0xb7]);
    const resisting = systems.filter((s) => warRegion(0, 0x81, s.x, s.y) === 'resisting');
    expect(resisting.length).toBeGreaterThan(0);
  });
});

describe('миссия 1: беженцы', () => {
  it('предложение на станции, посадка на борт, доставка и награда', () => {
    const g = new Game();
    g.newGame();
    expect(g.isCurrentBorderSystem()).toBe(false);
    g.considerStationOffers();
    // в стартовой системе (не приграничной) миссия 1 не предлагается
    expect((g.pendingOffer as { id?: string } | null)?.id ?? null).not.toBe('mission1');
    arriveAtBorderStation(g);
    expect(g.isCurrentBorderSystem()).toBe(true);
    g.considerStationOffers();
    expect((g.pendingOffer as { id?: string } | null)?.id).toBe('mission1');
    g.acceptOffer();
    expect(g.commander.mission1).toBe(1);
    expect(g.commander.missionFlags & MS_CARGO_BIT).toBeTruthy();
    expect(g.commander.missionFlags & MS_MARK1_BIT).toBeTruthy();
    expect(g.commander.freeCargo).toBe(0);
    expect(g.commander.cargo.every((v) => v === 0)).toBe(true);
    expect(g.missionDestSeed).not.toBeNull();
    const dest = g.missionDestSeed!;
    const destName = g.missionDestName;
    expect(destName.length).toBeGreaterThan(0);

    enterFlight(g);
    forceArrive(g, dest);
    expect(g.currentName).toBe(destName);
    dockAtStation(g);
    expect(g.mode).toBe('station');
    expect(g.commander.mission1).toBe(0);
    expect(g.commander.missionFlags & MS_CARGO_BIT).toBe(0);
    expect(g.commander.cargo[15]).toBe(100); // 100 г драгоценных камней
    expect(g.commander.freeCargo).toBe(20);
    expect(g.commander.missionFlags & MS_MARK2_BIT).toBeTruthy();
    expect(g.commander.mineralLife).toBe(0);
  });

  it('спасательная капсула снимает миссионный груз без награды', () => {
    const g = new Game();
    g.newGame();
    arriveAtBorderStation(g);
    g.considerStationOffers();
    expect((g.pendingOffer as { id?: string } | null)?.id).toBe('mission1');
    g.acceptOffer();
    g.commander.escapePod = 0xff;
    enterFlight(g);
    g.step(idle({ escapePod: true }));
    expect(g.commander.missionFlags & MS_CARGO_BIT).toBe(0);
    expect(g.commander.mission1).toBe(0);
    expect(g.commander.cargo[15]).toBe(0);
    expect(g.commander.escapePod).toBe(0);
  });
  it('в неприграничной системе (Lave) миссия 1 не предлагается даже после сброса флагов', () => {
    const g = new Game();
    g.newGame();
    g.pendingOffer = null;
    g.commander.mission1 = 0;
    g.commander.missionFlags &= ~MS_MARK1_BIT;
    g.considerStationOffers();
    expect((g.pendingOffer as { id?: string } | null)?.id ?? null).not.toBe('mission1');
    expect(g.isCurrentBorderSystem()).toBe(false);
  });

  it('в приграничной системе миссия 1 предлагается', () => {
    const g = new Game();
    g.newGame();
    arriveAtBorderStation(g);
    expect(g.isCurrentBorderSystem()).toBe(true);
    g.considerStationOffers();
    expect((g.pendingOffer as { id?: string } | null)?.id).toBe('mission1');
  });

});
describe('миссия 2: CLOAKING DEVICE', () => {
  it('встреча, уничтожение корабля, контейнер и получение маскировки', () => {
    const g = new Game();
    g.newGame();
    g.commander.missionFlags = MS_MARK2_BIT;
    g.missionPhase = 0;
    enterFlight(g);
    const anyG = g as unknown as { maybeMissionEncounter(): boolean };
    let ok = false;
    for (let i = 0; i < 500 && !ok; i++) ok = anyG.maybeMissionEncounter();
    expect(ok).toBe(true);
    expect(g.missionPhase).toBe(1);
    const shipSlot = g.objects.findIndex((o) => o && o.kind === 'ship' && (o.flags2 & 0x40));
    expect(shipSlot).toBeGreaterThan(0);
    g.destroyObject(shipSlot, 'laser');
    expect(g.missionPhase).toBe(2);
    const cont = g.objects.find((o) => o && o.special === 'cloak')!;
    expect(cont).toBeTruthy();
    const scoop = g as unknown as { scoopCargo(o: SpaceObject): void };
    scoop.scoopCargo(cont);
    expect(g.commander.missionFlags & MS_CLOAK_BIT).toBeTruthy();
    expect(g.missionPhase).toBe(0);
    expect(g.commander.missionFlags & MS_MARK3_BIT).toBeTruthy();
    expect(g.commander.mission3).toBe(1);
  });

  it('уничтоженный контейнер сбрасывает фазу встречи', () => {
    const g = new Game();
    g.newGame();
    g.commander.missionFlags = MS_MARK2_BIT;
    enterFlight(g);
    const anyG = g as unknown as { maybeMissionEncounter(): boolean };
    for (let i = 0; i < 500 && !anyG.maybeMissionEncounter(); i++) { /* ищем встречу */ }
    const shipSlot = g.objects.findIndex((o) => o && o.kind === 'ship' && (o.flags2 & 0x40));
    g.destroyObject(shipSlot, 'laser');
    const contSlot = g.objects.findIndex((o) => o && o.special === 'cloak');
    g.destroyObject(contSlot, 'laser');
    expect(g.missionPhase).toBe(0);
    expect(g.commander.missionFlags & MS_CLOAK_BIT).toBe(0);
  });
});

describe('миссия 3: таргониды', () => {
  it('предложение задания и отказ сбрасывают этап', () => {
    const g = new Game();
    g.newGame();
    g.pendingOffer = null;
    g.commander.missionFlags = MS_MARK1_BIT | MS_MARK3_BIT;
    g.commander.mission3 = 1;
    g.considerStationOffers();
    expect((g.pendingOffer as { id?: string } | null)?.id).toBe('mission3');
    g.declineOffer();
    expect(g.commander.mission3).toBe(0);
  });

  it('прибытие в особую систему, бой с таргонидами и награда', () => {
    const g = new Game();
    g.newGame();
    g.pendingOffer = null;
    g.commander.missionFlags = MS_MARK1_BIT | MS_MARK3_BIT;
    g.commander.mission3 = 1;
    g.considerStationOffers();
    expect((g.pendingOffer as { id?: string } | null)?.id).toBe('mission3');
    g.acceptOffer();
    expect(g.commander.mission3).toBe(3);
    expect(g.commander.missionFlags & MS_ACCEPT_BIT).toBeTruthy();

    enterFlight(g);
    forceArrive(g, g.galaxySeed);
    expect(g.commander.mission3).toBe(4);
    const thSlot = g.objects.findIndex(
      (o) => o && o.kind === 'ship' && (o.modelId === 15 || o.modelId === 19),
    );
    expect(thSlot).toBeGreaterThan(0);
    const st = g.objects[0]!;
    expect(st.hostility & 0x04).toBeTruthy();
    const rank0 = g.commander.rankState;
    g.destroyObject(thSlot, 'laser');
    expect(g.commander.mission3).toBe(0);
    expect(g.commander.missionFlags & MS_MARK4_BIT).toBeTruthy();
    expect(g.commander.rankState).toBe(rank0 + 1);
  });

  it('галактический прыжок сбрасывает активные старые задания', () => {
    const g = new Game();
    g.newGame();
    g.commander.mission3 = 3;
    g.commander.missionFlags |= MS_ACCEPT_BIT;
    g.commander.galacticDrive = 0xff;
    g.commander.mission1 = 1;
    enterFlight(g);
    g.startGalacticJump();
    expect(g.commander.mission3).toBe(0);
    expect(g.commander.mission1).toBe(0);
  });
});

describe('миссия 4: MINERAL LIFE', () => {
  function setupColony(g: Game): SpaceObject {
    g.newGame();
    // система на главной диагонали: X=45, Y=50
    g.commander.systemSeed = [g.commander.systemSeed[0], 50, g.commander.systemSeed[2], 45, g.commander.systemSeed[4], g.commander.systemSeed[5]];
    g.commander.cargo[12] = 2;
    g.commander.freeCargo = 18;
    const o = g.spawnObject(4, 5);
    o.cargoType = 12;
    const scoop = g as unknown as { scoopCargo(o: SpaceObject): void };
    scoop.scoopCargo(o);
    return o;
  }

  it('колонизация при подборе минерала на диагонали и ограничения рынка', () => {
    const g = new Game();
    setupColony(g);
    expect(g.commander.cargo[12]).toBe(3);
    expect(g.commander.mineralLife).toBeGreaterThan(0);
    expect(g.commander.mineralLife & 0x80).toBe(0);
    g.refreshMarket();
    expect(g.market.prices[12]).toBe(10000);
    expect(g.market.stock[12]).toBe(0);
  });

  it('продажа живой колонии только от 3 тонн по 1000 CR', () => {
    const g = new Game();
    setupColony(g);
    const cash0 = cashTenths(g.commander);
    expect(g.sell(12, 2).ok).toBe(false);
    const res = g.sell(12, 3);
    expect(res.ok).toBe(true);
    expect(cashTenths(g.commander) - cash0).toBe(30000);
    expect(g.commander.mineralLife).toBe(0); // меньше 3 тонн — колония погибла
  });

  it('кормление при гиперпрыжке: драгоценные камни расходуются', () => {
    const g = new Game();
    setupColony(g);
    g.commander.mineralLife = 5;
    g.commander.cargo[12] = 5;
    g.commander.cargo[15] = 10;
    enterFlight(g);
    const systems = generateGalaxy(g.galaxySeed);
    const cur = g.commander.systemSeed;
    const near = systems.find((s) => {
      const c = fuelCostBetween(cur[3], cur[1], s.x, s.y);
      return c > 0 && c <= 60;
    })!;
    forceArrive(g, near.seed);
    expect(g.commander.cargo[15]).toBe(5);
    expect(g.commander.mineralLife & 0x80).toBe(0);
  });

  it('при нехватке камней колония погибает (бит 7)', () => {
    const g = new Game();
    setupColony(g);
    g.commander.mineralLife = 5;
    g.commander.cargo[12] = 5;
    g.commander.cargo[15] = 2;
    enterFlight(g);
    const systems = generateGalaxy(g.galaxySeed);
    const cur = g.commander.systemSeed;
    const near = systems.find((s) => {
      const c = fuelCostBetween(cur[3], cur[1], s.x, s.y);
      return c > 0 && c <= 60;
    })!;
    forceArrive(g, near.seed);
    expect(g.commander.cargo[15]).toBe((2 - 5) & 0xff);
    expect(g.commander.mineralLife & 0x80).toBeTruthy();
  });
});

describe('миссия 5: ALIEN COMPUTER', () => {
  it('счётчик таргонидов: при нуле появляется контейнер, подбор даёт ALIEN COMPUTER', () => {
    const g = new Game();
    g.newGame();
    g.commander.alienComputer = 0xfe; // следующий таргонид: +2 -> 0 (перенос)
    enterFlight(g);
    const slot = g.spawnObject(1, 15);
    slot.hostility |= 4;
    g.destroyObject(1, 'laser');
    const cont = g.objects.find((o) => o && o.special === 'alien')!;
    expect(cont).toBeTruthy();
    expect(g.commander.alienComputer).toBe(0);
    const scoop = g as unknown as { scoopCargo(o: SpaceObject): void };
    scoop.scoopCargo(cont);
    expect(g.commander.alienComputer & 1).toBe(1);
  });
});

describe('миссия 6: Cobra Mk4', () => {
  it('покупка в системе на главной диагонали за 256 000 CR', () => {
    const g = new Game();
    g.newGame();
    g.pendingOffer = null;
    g.commander.missionFlags = MS_MARK1_BIT; // чтобы не предлагали миссию 1
    g.commander.systemSeed = [g.commander.systemSeed[0], 50, g.commander.systemSeed[2], 45, g.commander.systemSeed[4], g.commander.systemSeed[5]];
    g.commander.cashHigh = 300;
    g.considerStationOffers();
    expect((g.pendingOffer as { id?: string } | null)?.id).toBe('mission6');
    g.acceptOffer();
    expect(g.commander.shipUpgrade).toBe(0xfd);
    expect(g.commander.cashHigh).toBe(44);
  });

  it('без денег предложение не появляется', () => {
    const g = new Game();
    g.newGame();
    g.pendingOffer = null;
    g.commander.missionFlags = MS_MARK1_BIT;
    g.commander.systemSeed = [g.commander.systemSeed[0], 50, g.commander.systemSeed[2], 45, g.commander.systemSeed[4], g.commander.systemSeed[5]];
    g.commander.cashHigh = 10;
    g.considerStationOffers();
    expect((g.pendingOffer as { id?: string } | null)?.id).not.toBe('mission6');
  });
});

describe('миссия 7: INVASION', () => {
  it('переполнение рейтинга запускает вторжение при наличии ALIEN COMPUTER и допуска', () => {
    const g = new Game();
    g.newGame();
    g.commander.alienComputer = 1;
    g.commander.rankState = 0x20;
    g.commander.jumpFlags = 0x20;
    g.commander.rating = 0xfff0;
    const anyG = g as unknown as { addRating(p: number): void };
    anyG.addRating(0x20);
    expect(g.commander.invasion).toBe(0x81);
    expect(g.commander.rankState).toBe(0x81);
    expect(g.messages.some((m) => m.text.includes('INVADED'))).toBe(true);
  });

  it('без ALIEN COMPUTER / MINERAL LIFE вторжение не начинается', () => {
    const g = new Game();
    g.newGame();
    g.commander.alienComputer = 0;
    g.commander.mineralLife = 0;
    g.commander.rankState = 0x20;
    g.commander.jumpFlags = 0x20;
    g.commander.rating = 0xfff0;
    const anyG = g as unknown as { addRating(p: number): void };
    anyG.addRating(0x20);
    expect(g.commander.invasion).toBe(0);
    expect(g.commander.jumpFlags & 0x80).toBeTruthy();
  });

  it('доброволец в полосе сопротивления получает задание 7+1 и доставляет беженцев', () => {
    const g = new Game();
    g.newGame();
    g.commander.invasion = 0x81;
    g.commander.rankState = 0x81;
    g.commander.jumpFlags = 0x20;
    const systems = generateGalaxy(g.galaxySeed);
    const resisting = systems.find((s) => warRegion(0, 0x81, s.x, s.y) === 'resisting')!;
    expect(resisting).toBeTruthy();
    // переезжаем в сопротивляющуюся систему на станцию
    forceArrive(g, resisting.seed);
    g.mode = 'station';
    g.pendingOffer = null;
    g.considerStationOffers();
    expect((g.pendingOffer as { id?: string } | null)?.id).toBe('war-volunteer');
    g.acceptOffer();
    expect(g.commander.rankState & 0x80).toBeTruthy();
    expect(warTaskNumber(g.commander.rankState)).toBe(1);
    expect(g.commander.missionFlags & MS_CARGO_BIT).toBeTruthy();
    expect(g.missionDestSeed).not.toBeNull();
    const dest = g.missionDestSeed!;

    enterFlight(g);
    forceArrive(g, dest);
    g.mode = 'station';
    g.pendingOffer = null;
    g.considerStationOffers(); // доставка вне зоны войны уже произошла в onDocked? проверим вручную:
    // прибытие само по себе не вызывает onDocked; имитируем стыковку
    dockAtStation(g);
    expect(g.commander.missionFlags & MS_CARGO_BIT).toBe(0);
    expect(g.commander.missionFlags & MS_MARK1_BIT).toBeTruthy();
  });

  it('в зоне войны появляются таргониды', () => {
    const g = new Game();
    g.newGame();
    g.commander.invasion = 0x81;
    g.commander.rankState = 0x81;
    const systems = generateGalaxy(g.galaxySeed);
    const resisting = systems.find((s) => warRegion(0, 0x81, s.x, s.y) === 'resisting')!;
    forceArrive(g, resisting.seed);
    const anyG = g as unknown as { maybeWarSpawn(): boolean };
    let ok = false;
    for (let i = 0; i < 50 && !ok; i++) ok = anyG.maybeWarSpawn();
    expect(ok).toBe(true);
    expect(g.objects.some((o) => o && (o.modelId === 15 || o.modelId === 19))).toBe(true);
  });
});
