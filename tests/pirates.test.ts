import { describe, expect, it } from 'vitest';
import {
  Game,
  OBJ_HOSTILE_BIT,
  PIRATE_CARRIER_MODEL_ID,
  PIRATE_RAIDER_MAX,
  PIRATE_RAIDER_MIN,
  HYPER_ARRIVAL_MAX_DISTANCE,
  HYPER_ARRIVAL_MIN_DISTANCE,
  MINING_ASTEROID_MAX_DISTANCE,
  MINING_ASTEROID_MIN_DISTANCE,
  identityBasis,
  len,
  pirateEncounterChance,
  sub,
  type InputFrame,
  type SpaceObject,
} from '../src/core/game';
import { getModel, modelRadius } from '../src/core/models';
import { factionOfModel } from '../src/core/factions';

const idle = (over: Partial<InputFrame> = {}): InputFrame => ({
  yaw: 0, pitch: 0, accelerate: 0, brake: 0, fire: false, ...over,
});

/** Чистый космос: игрок вне охранной зоны станции и крейсера, встречи по таймеру выключены. */
function pirateSpace(): Game {
  const g = new Game();
  g.newGame();
  g.launchFromStation(true);
  for (let i = 0; i < 50; i++) g.step(idle());
  g.player.tunnelPhase = 0;
  g.player.controlsLocked = false;
  g.player.pos = { x: 0, y: 0, z: 60 };
  g.player.basis = identityBasis();
  g.player.flightSpeed = 0;
  g.player.inputSpeed = 0;
  g.objects[0]!.pos = { x: 0, y: 0, z: -200 };
  g.spawnCounter = 1_000_000;
  g.objects.fill(null, 1, 8);
  return g;
}

/** Кадр полёта, в котором игрок не погибает от огня рейдеров. */
function stepFrame(g: Game): void {
  g.spawnCounter = 1_000_000;
  g.player.frontShield = 160;
  g.player.rearShield = 160;
  g.player.damageFront = 0;
  g.player.damageRear = 0;
  g.player.dead = false;
  g.player.deadTimer = 0;
  g.step(idle());
  g.player.frontShield = 160;
  g.player.rearShield = 160;
  g.player.damageFront = 0;
  g.player.damageRear = 0;
  if (g.player.dead) {
    g.player.dead = false;
    g.player.deadTimer = 0;
  }
}

function spawnCarrier(g: Game): SpaceObject {
  (g as unknown as { spawnGroup(): void }).spawnGroup();
  const carrier = g.objects.find((o): o is SpaceObject => !!o && !!o.pirateCarrier);
  expect(carrier).toBeTruthy();
  return carrier!;
}

/** Дождаться окончания выхода матки из гиперпрыжка и отвести игрока на 85 назад,
 *  чтобы рейдеры не долетали до него за время выпуска. */
function finishArrival(g: Game, carrier: SpaceObject): void {
  const duration = carrier.jumpAnim?.duration ?? 0;
  for (let i = 0; i < duration + 1; i++) stepFrame(g);
  expect(carrier.jumpAnim).toBeUndefined();
  g.player.pos = { x: carrier.pos.x, y: carrier.pos.y, z: carrier.pos.z - 85 };
  g.player.basis = identityBasis();
}

describe('пиратская матка и рейдеры', () => {
  it('вероятность пиратской встречи снижена втрое', () => {
    const old = [0.15, 0.11, 0.08, 0.055, 0.035, 0.02, 0.01, 0.005];
    for (let gov = 0; gov <= 7; gov++) {
      expect(pirateEncounterChance(gov)).toBeCloseTo(old[gov] / 3, 4);
    }
    expect(pirateEncounterChance(0)).toBeCloseTo(0.05, 5);
  });

  it('модель матки: id 29, носовые ангары, пиратская фракция, крупнее военного транспорта', () => {
    const model = getModel(PIRATE_CARRIER_MODEL_ID);
    expect(model.id).toBe(29);
    expect(model.name).toBe('PirateCarrier');
    expect(model.title).toBe('Пиратская матка');
    expect(model.hangarBays?.length).toBe(3);
    expect(model.laserChance).toBe(0);
    expect(model.maxEnergy).toBeLessThan(255); // корабль разрушаем
    expect(factionOfModel(PIRATE_CARRIER_MODEL_ID)).toBe('pirates');
    expect(modelRadius(model)).toBeGreaterThan(modelRadius(getModel(24)));
  });

  it('вместо группы одиночных пиратов приходит одна матка и выпускает 2–6 рейдеров', () => {
    const g = pirateSpace();
    const carrier = spawnCarrier(g);
    expect(carrier.kind).toBe('ship');
    expect(carrier.modelId).toBe(PIRATE_CARRIER_MODEL_ID);
    expect(carrier.faction).toBe('pirates');
    expect(carrier.pirateGroup).toBe(true);
    expect(carrier.raiderTotal).toBeGreaterThanOrEqual(PIRATE_RAIDER_MIN);
    expect(carrier.raiderTotal).toBeLessThanOrEqual(PIRATE_RAIDER_MAX);
    expect(carrier.raidersLaunched).toBe(0);
    expect((carrier.hostility & OBJ_HOSTILE_BIT) !== 0).toBe(true);
    // Матка выходит из гиперпрыжка; других пиратов-одиночек в сцене нет.
    expect(carrier.jumpAnim?.dir).toBe('in');
    expect(carrier.jumpAnim?.kind).toBe('hyper');
    expect(g.objects.filter((o) => !!o && o.kind === 'ship' && o.faction === 'pirates').length).toBe(1);
    expect(g.hasActivePirateGroup()).toBe(true);
    const pos0 = { ...carrier.pos };
    const duration = carrier.jumpAnim!.duration;
    // Пока идёт выход из гипера, рейдеры не появляются и матка не движется.
    for (let i = 0; i < duration - 1; i++) stepFrame(g);
    expect(g.objects.filter((o) => !!o && o.pirateRaider).length).toBe(0);
    expect(carrier.pos).toEqual(pos0);
    finishArrival(g, carrier);

    // Матка выпускает рейдеров из носовых ангаров.
    const raiderSlots = new Set<number>();
    let allFromCarrier = true;
    let allHostile = true;
    for (let i = 0; i < 900 && (carrier.raidersLaunched ?? 0) < (carrier.raiderTotal ?? 0); i++) {
      stepFrame(g);
      for (const o of g.objects) {
        if (!o || !o.pirateRaider || raiderSlots.has(o.slot)) continue;
        raiderSlots.add(o.slot);
        if (len(sub(o.pos, carrier.pos)) > carrier.radius + 0.5) allFromCarrier = false;
        if ((o.hostility & OBJ_HOSTILE_BIT) === 0 || o.faction !== 'pirates' || !o.pirateGroup) {
          allHostile = false;
        }
      }
    }
    expect(carrier.raidersLaunched).toBe(carrier.raiderTotal);
    expect(raiderSlots.size).toBe(carrier.raiderTotal);
    expect(raiderSlots.size).toBeGreaterThanOrEqual(PIRATE_RAIDER_MIN);
    expect(raiderSlots.size).toBeLessThanOrEqual(PIRATE_RAIDER_MAX);
    expect(allFromCarrier).toBe(true);
    expect(allHostile).toBe(true);

    // Пока рейдеры живы, матка остаётся на месте и не уходит в гипер.
    const raiders = g.objects.filter(
      (o): o is SpaceObject => !!o && !!o.pirateRaider && o.active && !o.exploding,
    );
    expect(raiders.length).toBeGreaterThan(0);
    for (let i = 0; i < 8; i++) stepFrame(g);
    expect(carrier.active).toBe(true);
    expect(carrier.jumpAnim).toBeUndefined();
    expect(g.hasActivePirateGroup()).toBe(true);

    // Уничтожаем часть рейдеров — матка всё ещё в системе.
    const firstSlot = raiders[0].slot;
    g.destroyObject(firstSlot, 'laser', true);
    for (let i = 0; i < 4; i++) stepFrame(g);
    expect(carrier.jumpAnim).toBeUndefined();
    expect(g.hasActivePirateGroup()).toBe(true);

    // Уничтожаем остальных — матка уходит в гиперпрыжок.
    for (const o of g.objects) {
      if (o && o.pirateRaider && !o.exploding) g.destroyObject(o.slot, 'laser', true);
    }
    stepFrame(g);
    expect(carrier.jumpAnim?.kind).toBe('hyper');
    expect(carrier.jumpAnim?.dir).toBe('out');
    expect(g.messages.some((m) => m.text.includes('МАТКА') && m.text.includes('ГИПЕР'))).toBe(true);
    // Пока идёт анимация ухода, группа ещё считается активной.
    expect(g.hasActivePirateGroup()).toBe(true);
    for (let i = 0; i < 60; i++) stepFrame(g);
    expect(g.objects.find((o) => !!o && o.pirateCarrier)).toBeUndefined();
    expect(g.hasActivePirateGroup()).toBe(false);
  });

  it('уничтожение матки до конца выпуска останавливает выпуск, уже выпущенные рейдеры продолжают бой', () => {
    const g = pirateSpace();
    const carrier = spawnCarrier(g);
    finishArrival(g, carrier);
    for (let i = 0; i < 400 && (carrier.raidersLaunched ?? 0) < 1; i++) stepFrame(g);
    expect(carrier.raidersLaunched).toBe(1);
    const launchedBefore = carrier.raidersLaunched ?? 0;
    g.destroyObject(carrier.slot, 'laser', true);
    for (let i = 0; i < 120; i++) stepFrame(g);
    // Выпуск остановлен: новых рейдеров не прибавилось.
    expect(carrier.raidersLaunched).toBe(launchedBefore);
    const raiders = g.objects.filter(
      (o): o is SpaceObject => !!o && !!o.pirateRaider && o.active && !o.exploding,
    );
    expect(raiders.length).toBeGreaterThan(0);
    expect(g.hasActivePirateGroup()).toBe(true);
    for (const o of raiders) g.destroyObject(o.slot, 'laser', true);
    for (let i = 0; i < 60; i++) stepFrame(g);
    expect(g.hasActivePirateGroup()).toBe(false);
  });

  it('шансы появления и дальний выход из гиперпрыжка не изменились', () => {
    // Страховка: константы выхода из гиперпрыжка и шахт остались прежними.
    expect(HYPER_ARRIVAL_MIN_DISTANCE).toBe(MINING_ASTEROID_MIN_DISTANCE);
    expect(HYPER_ARRIVAL_MAX_DISTANCE).toBe(MINING_ASTEROID_MAX_DISTANCE);
  });
});
