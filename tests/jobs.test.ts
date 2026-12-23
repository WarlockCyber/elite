import { describe, expect, it } from 'vitest';
import {
  Game,
  JOB_ASTEROID_ENERGY,
  type InputFrame,
  type SpaceObject,
} from '../src/core/game';
import { cashTenths } from '../src/core/trade';
import { jobAsteroidPosition } from '../src/core/jobs';

const idle = (over: Partial<InputFrame> = {}): InputFrame => ({
  yaw: 0, pitch: 0, accelerate: 0, brake: 0, fire: false, ...over,
});

type GameInternals = {
  hitObject(slot: number, power: number, source: 'laser' | 'missile' | 'bomb', byPlayer?: boolean): void;
  player: { jumpTarget: number[] | null };
  completeJump(): void;
};

function enterFlight(g: Game): void {
  if (g.mode === 'station') g.launchFromStation(true);
  for (let i = 0; i < 50; i++) g.step(idle());
  g.player.tunnelPhase = 0;
  g.player.controlsLocked = false;
  g.player.flightSpeed = 0;
  g.player.inputSpeed = 0;
  g.player.inputYaw = 0;
  g.player.inputPitch = 0;
  g.player.flightYaw = 0;
  g.player.flightPitch = 0;
  g.spawnCounter = 1_000_000;
}

function forceArrive(g: Game, seed: number[]): void {
  const anyG = g as unknown as GameInternals;
  anyG.player.jumpTarget = [...seed];
  anyG.completeJump();
  g.player.tunnelPhase = 0;
  g.player.controlsLocked = false;
  g.player.flightSpeed = 0;
  g.player.inputSpeed = 0;
  g.player.inputYaw = 0;
  g.player.inputPitch = 0;
}

function dockAtStation(g: Game): void {
  g.dockWithStation();
  for (let i = 0; i < 50; i++) g.step(idle());
  expect(g.mode).toBe('station');
}

function jobObjects(g: Game, special: 'jobAsteroid' | 'jobFragment'): SpaceObject[] {
  return g.objects.filter((o): o is SpaceObject => !!o && o.active && o.special === special);
}

describe('станционные задания: генерация и доска', () => {
  it('на станции есть задания обоих типов, детерминированные и с разными целями', () => {
    const g = new Game();
    g.newGame();
    const jobs1 = g.getStationJobs();
    const jobs2 = g.getStationJobs();
    expect(jobs1.length).toBeGreaterThanOrEqual(2);
    expect(jobs1.map((j) => j.id)).toEqual(jobs2.map((j) => j.id));
    expect(jobs1.some((j) => j.kind === 'cargo')).toBe(true);
    expect(jobs1.some((j) => j.kind === 'asteroid')).toBe(true);
    expect(new Set(jobs1.map((j) => j.id)).size).toBe(jobs1.length);
    const curX = g.commander.systemSeed[3];
    const curY = g.commander.systemSeed[1];
    for (const job of jobs1) {
      expect(job.reward).toBeGreaterThan(0);
      expect(job.description.length).toBeGreaterThan(10);
      if (job.kind === 'cargo') {
        expect(job.destSeed).toBeTruthy();
        expect(job.destName).toBeTruthy();
        expect(job.destSeed![3] === curX && job.destSeed![1] === curY).toBe(false);
        expect(job.cargoTons).toBeGreaterThanOrEqual(2);
      } else {
        expect(job.targetSeed).toBeTruthy();
        expect(job.targetName).toBeTruthy();
        expect(job.targetSeed![3] === curX && job.targetSeed![1] === curY).toBe(false);
        expect(job.fragmentsRequired).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('вне станции задания не принимаются', () => {
    const g = new Game();
    g.newGame();
    const jobs = g.getStationJobs();
    enterFlight(g);
    const res = g.acceptJob(jobs[0].id);
    expect(res.ok).toBe(false);
    expect(g.activeJob).toBeNull();
  });
});

describe('задание 1: перевозка особого груза', () => {
  it('принятие занимает трюм, доставка в целевую систему платит награду', () => {
    const g = new Game();
    g.newGame();
    const offer = g.getStationJobs().find((j) => j.kind === 'cargo')!;
    const free0 = g.commander.freeCargo;
    const cash0 = cashTenths(g.commander);
    const res = g.acceptJob(offer.id);
    expect(res.ok).toBe(true);
    expect(g.activeJob?.id).toBe(offer.id);
    expect(g.commander.freeCargo).toBe(free0 - (offer.cargoTons ?? 0));
    expect(g.jobCargoTons()).toBe(offer.cargoTons);
    // на доске задание больше не числится
    expect(g.getStationJobs().some((j) => j.id === offer.id)).toBe(false);
    // второе задание одновременно взять нельзя
    const other = g.getStationJobs()[0];
    expect(g.acceptJob(other.id).ok).toBe(false);
    expect(g.activeJob?.id).toBe(offer.id);

    enterFlight(g);
    forceArrive(g, offer.destSeed!);
    expect(g.currentName).toBe(offer.destName);
    expect(g.activeJob?.id).toBe(offer.id);
    // стыковка в системе назначения завершает задание
    const st = g.objects[0]!;
    st.pos = { x: 0, y: 0, z: -3.75 };
    dockAtStation(g);
    expect(g.activeJob).toBeNull();
    expect(g.commander.freeCargo).toBe(free0);
    expect(cashTenths(g.commander)).toBe(cash0 + offer.reward);
    expect(g.completedJobIds.has(offer.id)).toBe(true);
    expect(g.getStationJobs().some((j) => j.id === offer.id)).toBe(false);
    expect(g.docked.message).toContain('ЗАДАНИЕ ВЫПОЛНЕНО');
  });

  it('отмена задания возвращает груз и место в трюме', () => {
    const g = new Game();
    g.newGame();
    const offer = g.getStationJobs().find((j) => j.kind === 'cargo')!;
    const free0 = g.commander.freeCargo;
    expect(g.acceptJob(offer.id).ok).toBe(true);
    expect(g.commander.freeCargo).toBeLessThan(free0);
    const res = g.abandonJob();
    expect(res.ok).toBe(true);
    expect(g.activeJob).toBeNull();
    expect(g.commander.freeCargo).toBe(free0);
    expect(g.getStationJobs().some((j) => j.id === offer.id)).toBe(true);
  });

  it('без места в трюме задание не берётся', () => {
    const g = new Game();
    g.newGame();
    const offer = g.getStationJobs().find((j) => j.kind === 'cargo')!;
    g.commander.freeCargo = 0;
    const res = g.acceptJob(offer.id);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('трюм');
    expect(g.activeJob).toBeNull();
  });
});

describe('задание 2: особый астероид', () => {
  function acceptAsteroidJob(g: Game) {
    const offer = g.getStationJobs().find((j) => j.kind === 'asteroid')!;
    expect(g.acceptJob(offer.id).ok).toBe(true);
    return offer;
  }

  it('в целевой системе появляется особый астероид и указатель направления', () => {
    const g = new Game();
    g.newGame();
    const offer = acceptAsteroidJob(g);
    enterFlight(g);
    // в текущей системе цели ещё нет
    expect(jobObjects(g, 'jobAsteroid').length).toBe(0);
    expect(g.getJobObjective()).toBeNull();
    forceArrive(g, offer.targetSeed!);
    expect(g.currentName).toBe(offer.targetName);
    const asteroids = jobObjects(g, 'jobAsteroid');
    expect(asteroids.length).toBe(1);
    const ast = asteroids[0];
    expect(ast.kind).toBe('asteroid');
    expect(ast.hostility & 4).toBe(0);
    expect(ast.energy).toBe(JOB_ASTEROID_ENERGY);
    const expectedPos = jobAsteroidPosition(g.activeJob!);
    expect(ast.pos.x).toBeCloseTo(expectedPos.x, 5);
    expect(ast.pos.y).toBeCloseTo(expectedPos.y, 5);
    expect(ast.pos.z).toBeCloseTo(expectedPos.z, 5);
    const obj = g.getJobObjective();
    expect(obj).toBeTruthy();
    expect(obj!.kind).toBe('asteroid');
    expect(obj!.pos).toEqual(ast.pos);
    expect(g.messages.some((m) => m.text.includes('ОСОБЫЙ АСТЕРОИД ОБНАРУЖЕН'))).toBe(true);
  });

  it('попадание по астероиду не злит его; уничтожение выбивает осколки', () => {
    const g = new Game();
    g.newGame();
    const offer = acceptAsteroidJob(g);
    enterFlight(g);
    forceArrive(g, offer.targetSeed!);
    const ast = jobObjects(g, 'jobAsteroid')[0];
    const internals = g as unknown as GameInternals;
    internals.hitObject(ast.slot, 30, 'laser', true);
    // обычный урон, без агрессии
    expect(ast.energy).toBe(JOB_ASTEROID_ENERGY - 30);
    expect(ast.hostility & 4).toBe(0);
    expect(ast.active).toBe(true);
    internals.hitObject(ast.slot, 60, 'laser', true);
    expect(ast.exploding).toBe(true);
    expect(g.activeJob!.asteroidDestroyed).toBe(true);
    const fragments = jobObjects(g, 'jobFragment');
    expect(fragments.length).toBe(offer.fragmentsRequired);
    for (const f of fragments) {
      expect(f.kind).toBe('cargo');
      expect(f.special).toBe('jobFragment');
    }
    expect(g.getJobObjective()?.kind).toBe('fragments');
  });

  it('осколки подбираются без топливного ковша, затем доставка на станцию', () => {
    const g = new Game();
    g.newGame();
    const offer = acceptAsteroidJob(g);
    enterFlight(g);
    forceArrive(g, offer.targetSeed!);
    const ast = jobObjects(g, 'jobAsteroid')[0];
    (g as unknown as GameInternals).hitObject(ast.slot, 200, 'laser', true);
    const need = offer.fragmentsRequired!;
    expect(g.activeJob!.fragmentsCollected).toBe(0);
    g.commander.fuelScoops = 0; // ковша нет
    // собираем осколки, пролетая сквозь них
    let guard = 0;
    while (jobObjects(g, 'jobFragment').length > 0 && guard++ < 80) {
      const frag = jobObjects(g, 'jobFragment')[0];
      g.player.pos = { ...frag.pos };
      g.player.flightSpeed = 0;
      g.player.inputSpeed = 0;
      g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
      g.step(idle());
    }
    expect(jobObjects(g, 'jobFragment').length).toBe(0);
    expect(g.activeJob!.fragmentsCollected).toBe(need);
    expect(g.getJobObjective()).toBeNull();
    expect(g.messages.some((m) => m.text.includes('ВСЕ ОСКОЛКИ СОБРАНЫ'))).toBe(true);

    // возвращение на станцию, выдавшую задание
    const cash0 = cashTenths(g.commander);
    forceArrive(g, g.activeJob!.originSeed);
    const st = g.objects[0]!;
    st.pos = { x: 0, y: 0, z: -3.75 };
    dockAtStation(g);
    expect(g.activeJob).toBeNull();
    expect(cashTenths(g.commander)).toBe(cash0 + offer.reward);
    expect(g.completedJobIds.has(offer.id)).toBe(true);
  });

  it('при уходе из целевой системы астероид появляется снова при возврате', () => {
    const g = new Game();
    g.newGame();
    const offer = acceptAsteroidJob(g);
    enterFlight(g);
    forceArrive(g, offer.targetSeed!);
    expect(jobObjects(g, 'jobAsteroid').length).toBe(1);
    // улетаем в другую систему и возвращаемся
    forceArrive(g, g.activeJob!.originSeed);
    expect(jobObjects(g, 'jobAsteroid').length).toBe(0);
    forceArrive(g, offer.targetSeed!);
    expect(jobObjects(g, 'jobAsteroid').length).toBe(1);
  });

  it('сохранение и загрузка сохраняют активное задание и выполненные', () => {
    const g = new Game();
    g.newGame();
    const offer = g.getStationJobs().find((j) => j.kind === 'asteroid')!;
    g.acceptJob(offer.id);
    g.completedJobIds.add('gal:done:0:cargo');
    const save = g.toSave();
    expect(save.activeJob?.id).toBe(offer.id);
    const g2 = new Game();
    g2.newGame();
    g2.loadSave(save);
    expect(g2.activeJob?.id).toBe(offer.id);
    expect(g2.activeJob?.kind).toBe('asteroid');
    expect(g2.activeJob?.targetSeed).toEqual(offer.targetSeed);
    expect(g2.completedJobIds.has('gal:done:0:cargo')).toBe(true);
  });

  it('галактический прыжок аннулирует активное задание и возвращает груз', () => {
    const g = new Game();
    g.newGame();
    const offer = g.getStationJobs().find((j) => j.kind === 'cargo')!;
    const free0 = g.commander.freeCargo;
    expect(g.acceptJob(offer.id).ok).toBe(true);
    enterFlight(g);
    g.player.tunnelPhase = 0;
    g.commander.galacticDrive = 0xff;
    g.player.jumpFrames = 0;
    g.startGalacticJump();
    expect(g.player.jumpFrames).toBeGreaterThan(0);
    expect(g.activeJob).toBeNull();
    expect(g.commander.freeCargo).toBe(free0);
    expect(g.messages.some((m) => m.text.includes('АННУЛИРОВАНО'))).toBe(true);
  });

  it('J-двигатель не стирает особый астероид и его осколки', () => {
    const g = new Game();
    g.newGame();
    const offer = acceptAsteroidJob(g);
    enterFlight(g);
    forceArrive(g, offer.targetSeed!);
    // убираем всё лишнее, чтобы J-двигатель сработал
    g.objects[0]!.pos = { x: 0, y: 0, z: -500 };
    g.celestial = [];
    const ast = jobObjects(g, 'jobAsteroid')[0];
    (g as unknown as GameInternals).hitObject(ast.slot, 200, 'laser', true);
    const frags0 = jobObjects(g, 'jobFragment').length;
    expect(frags0).toBe(offer.fragmentsRequired);
    g.player.pos = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < 30; i++) g.step(idle({ fastTravel: true }));
    expect(jobObjects(g, 'jobFragment').length).toBe(frags0);
  });

  it('энергобомба и огонь не уничтожают осколки особого астероида', () => {
    const g = new Game();
    g.newGame();
    const offer = acceptAsteroidJob(g);
    enterFlight(g);
    forceArrive(g, offer.targetSeed!);
    const ast = jobObjects(g, 'jobAsteroid')[0];
    // игрок недалеко от астероида (вне столкновения), взрываем энергобомбу
    g.player.pos = { x: ast.pos.x + 3, y: ast.pos.y, z: ast.pos.z };
    g.player.flightSpeed = 0;
    g.player.inputSpeed = 0;
    g.commander.energyBomb = 1;
    const astEnergy = ast.energy;
    g.step(idle({ energyBomb: true }));
    expect(ast.active).toBe(true);
    expect(ast.exploding).toBe(false);
    expect(ast.energy).toBe(astEnergy);
    // уничтожаем астероид лазером — выпадают осколки
    (g as unknown as GameInternals).hitObject(ast.slot, 200, 'laser', true);
    const frags = jobObjects(g, 'jobFragment');
    expect(frags.length).toBe(offer.fragmentsRequired);
    const e0 = frags[0].energy;
    (g as unknown as GameInternals).hitObject(frags[0].slot, 200, 'laser', true);
    expect(frags[0].active).toBe(true);
    expect(frags[0].energy).toBe(e0);
    expect(jobObjects(g, 'jobFragment').length).toBe(frags.length);
  });

  it('пропавшие осколки восстанавливаются, пока игрок в целевой системе', () => {
    const g = new Game();
    g.newGame();
    const offer = acceptAsteroidJob(g);
    enterFlight(g);
    forceArrive(g, offer.targetSeed!);
    const ast = jobObjects(g, 'jobAsteroid')[0];
    (g as unknown as GameInternals).hitObject(ast.slot, 200, 'laser', true);
    const need = offer.fragmentsRequired!;
    // имитируем потерю одного осколка (например, слот был занят)
    const frag = jobObjects(g, 'jobFragment')[0];
    frag.active = false;
    g.objects[frag.slot] = null;
    expect(jobObjects(g, 'jobFragment').length).toBe(need - 1);
    g.player.pos = { x: 0, y: 0, z: 0 };
    g.step(idle());
    expect(jobObjects(g, 'jobFragment').length).toBe(need);
  });

  it('приём беженцев отменяет грузовое задание', () => {
    const g = new Game();
    g.newGame();
    const offer = g.getStationJobs().find((j) => j.kind === 'cargo')!;
    expect(g.acceptJob(offer.id).ok).toBe(true);
    // имитируем взятие беженцев (как acceptOffer mission1)
    g.commander.missionFlags &= ~0x01;
    g.pendingOffer = { id: 'mission1', title: 'МИССИЯ 1 · БЕЖЕНЦЫ', text: 'x' };
    g.acceptOffer();
    expect(g.activeJob).toBeNull();
    expect(g.commander.missionFlags & 0x20).toBeTruthy();
    expect(g.messages.some((m) => m.text.includes('ОТМЕНЕНО'))).toBe(true);
  });
});
