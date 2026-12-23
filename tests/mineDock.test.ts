import { describe, expect, it } from 'vitest';
import {
  Game,
  MINE_AUTODOCK_FRAMES,
  MINE_DOCK_PROMPT_RANGE,
  type InputFrame,
  type SpaceObject,
} from '../src/core/game';
import { cashTenths } from '../src/core/trade';

const idle = (over: Partial<InputFrame> = {}): InputFrame => ({
  yaw: 0, pitch: 0, accelerate: 0, brake: 0, fire: false, ...over,
});

type Internals = {
  completeJump(): void;
  player: { jumpTarget: number[] | null };
};

/** Полёт в пустом космосе рядом с одной шахтой (впереди по курсу). */
function approachGame(asteroidZ: number): { g: Game; mining: SpaceObject } {
  const g = new Game();
  g.newGame();
  g.launchFromStation(true);
  for (let i = 0; i < 50; i++) g.step(idle());
  const mining = g.stationaryObjects[0];
  mining.pos = { x: 0, y: 0, z: asteroidZ };
  mining.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
  g.stationaryObjects = [mining];
  g.player.tunnelPhase = 0;
  g.player.controlsLocked = false;
  g.player.pos = { x: 0, y: 0, z: 0 };
  g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
  g.player.flightSpeed = 0;
  g.player.inputSpeed = 0;
  g.player.inputYaw = 0;
  g.player.inputPitch = 0;
  g.player.flightYaw = 0;
  g.player.flightPitch = 0;
  g.spawnCounter = 1_000_000;
  g.celestial = [];
  g.objects[0]!.pos = { x: 0, y: 0, z: -1000 };
  g.objects.fill(null, 1, 8);
  return { g, mining };
}

function dockAtMine(g: Game): void {
  g.acceptMineDockOffer();
  for (let i = 0; i < MINE_AUTODOCK_FRAMES + 10; i++) g.step(idle());
  expect(g.mode).toBe('station');
}

function forceArrive(g: Game, seed: number[]): void {
  const anyG = g as unknown as Internals;
  anyG.player.jumpTarget = [...seed];
  anyG.completeJump();
  g.player.tunnelPhase = 0;
  g.player.controlsLocked = false;
  g.player.flightSpeed = 0;
  g.player.inputSpeed = 0;
  g.player.inputYaw = 0;
  g.player.inputPitch = 0;
}

describe('стыковка с шахтой на астероиде', () => {
  it('при приближении спрашивает, хочет ли игрок стыковаться', () => {
    const { g, mining } = approachGame(5);
    g.step(idle());
    expect(g.mineDockOffer).toBeTruthy();
    expect(g.mineDockOffer!.asteroidIndex).toBe(0);
    expect(g.mineDockOffer!.mineName).toBe(mining.customTitle);
    expect(g.mineDockOffer!.resource).toBe(mining.resource);
    // Далеко от шахты предложения нет.
    const far = approachGame(50);
    far.g.step(idle());
    expect(far.g.mineDockOffer).toBeNull();
    // За спиной шахта предложение не вызывает.
    const behind = approachGame(-5);
    behind.g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
    behind.g.step(idle());
    expect(behind.g.mineDockOffer).toBeNull();
    // Порог подлёта соответствует константе.
    expect(MINE_DOCK_PROMPT_RANGE).toBeLessThan(10);
  });

  it('отказ: пока игрок рядом, повторно не спрашивает; после отлёта — снова спрашивает', () => {
    const { g, mining } = approachGame(5);
    g.step(idle());
    expect(g.mineDockOffer).toBeTruthy();
    g.declineMineDockOffer();
    expect(g.mineDockOffer).toBeNull();
    // Рядом — молчит
    g.player.pos = { x: 0, y: 0, z: 0 };
    g.step(idle());
    expect(g.mineDockOffer).toBeNull();
    // Отлетаем далеко и возвращаемся
    g.player.pos = { x: mining.pos.x, y: mining.pos.y, z: mining.pos.z - 25 };
    g.step(idle());
    g.player.pos = { x: 0, y: 0, z: 0 };
    g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
    g.step(idle());
    expect(g.mineDockOffer).toBeTruthy();
  });

  it('согласие запускает автоматическую стыковку и приводит в ангар шахты', () => {
    const { g, mining } = approachGame(5);
    g.step(idle());
    g.acceptMineDockOffer();
    expect(g.mineDockOffer).toBeNull();
    expect(g.mineDock).toBeTruthy();
    expect(g.player.controlsLocked).toBe(true);
    // Корабль движется к шахте под управлением компьютера шахты.
    const z0 = g.player.pos.z;
    g.step(idle());
    expect(g.player.pos.z).toBeGreaterThan(z0);
    for (let i = 0; i < MINE_AUTODOCK_FRAMES + 5; i++) g.step(idle());
    expect(g.mode).toBe('station');
    expect(g.mineDock).toBeNull();
    expect(g.dockedMineIndex).toBe(0);
    expect(g.player.controlsLocked).toBe(false);
    const info = g.getMineHangarInfo();
    expect(info).toBeTruthy();
    expect(info!.mineName).toBe(mining.customTitle);
    expect(info!.asteroidName).toBe(mining.asteroidName);
    expect(info!.resource).toBe(mining.resource);
    expect(g.docked.message).toContain('СТЫКОВКА С ШАХТОЙ');
  });

  it('ангар шахты предлагает контракт на перевозку её ресурса; взятие занимает трюм', () => {
    const { g, mining } = approachGame(5);
    g.step(idle());
    dockAtMine(g);
    const offer1 = g.getMineDeliveryOffer();
    const offer2 = g.getMineDeliveryOffer();
    expect(offer1).toBeTruthy();
    expect(offer2).toEqual(offer1);
    const offer = offer1!;
    expect(offer.mineName).toBe(mining.customTitle);
    expect(offer.asteroidName).toBe(mining.asteroidName);
    expect(offer.resource).toBe(mining.resource);
    expect(offer.tons).toBeGreaterThanOrEqual(2);
    expect(offer.tons).toBeLessThanOrEqual(5);
    expect(offer.reward).toBeGreaterThan(0);
    expect(offer.destSeed).toBeTruthy();
    expect(offer.destName.length).toBeGreaterThan(0);
    // Другая система, не текущая
    expect(offer.destSeed[3] === g.commander.systemSeed[3] && offer.destSeed[1] === g.commander.systemSeed[1]).toBe(false);

    const free0 = g.commander.freeCargo;
    const res = g.acceptMineDelivery();
    expect(res.ok).toBe(true);
    expect(g.mineDelivery?.id).toBe(offer.id);
    expect(g.commander.freeCargo).toBe(free0 - offer.tons);
    expect(g.mineCargoTons()).toBe(offer.tons);
    // Второй контракт одновременно взять нельзя
    expect(g.acceptMineDelivery().ok).toBe(false);
    expect(g.mineDelivery?.id).toBe(offer.id);
  });

  it('выход из ангара шахты возвращает в полёт рядом с астероидом; груз доставляется на станцию', () => {
    const { g, mining } = approachGame(5);
    g.step(idle());
    dockAtMine(g);
    const offer = g.getMineDeliveryOffer()!;
    const free0 = g.commander.freeCargo;
    const cash0 = cashTenths(g.commander);
    expect(g.acceptMineDelivery().ok).toBe(true);

    g.launchFromStation(true);
    expect(g.mode).toBe('flight');
    expect(g.dockedMineIndex).toBeNull();
    expect(g.player.controlsLocked).toBe(false);
    expect(g.player.tunnelPhase).toBe(0);
    const dist = Math.hypot(
      g.player.pos.x - mining.pos.x,
      g.player.pos.y - mining.pos.y,
      g.player.pos.z - mining.pos.z,
    );
    expect(dist).toBeGreaterThan(mining.radius);
    expect(g.stationaryObjects[0]).toBe(mining);
    expect(mining.active).toBe(true);
    // Не спрашивает повторно сразу после вылета
    g.step(idle());
    expect(g.mineDockOffer).toBeNull();

    // Летим в целевую систему и стыкуемся со станцией
    forceArrive(g, offer.destSeed);
    expect(g.currentName).toBe(offer.destName);
    expect(g.mineDelivery?.id).toBe(offer.id);
    const st = g.objects[0]!;
    st.pos = { x: 0, y: 0, z: -3.75 };
    g.dockWithStation();
    for (let i = 0; i < 50; i++) g.step(idle());
    expect(g.mode).toBe('station');
    expect(g.mineDelivery).toBeNull();
    expect(g.mineCargoTons()).toBe(0);
    expect(g.commander.freeCargo).toBe(free0);
    expect(cashTenths(g.commander)).toBe(cash0 + offer.reward);
    expect(g.docked.message).toContain('ГРУЗ ДОСТАВЛЕН');
  });

  it('можно отменить контракт шахты — груз возвращается в трюм', () => {
    const { g } = approachGame(5);
    g.step(idle());
    dockAtMine(g);
    const free0 = g.commander.freeCargo;
    expect(g.acceptMineDelivery().ok).toBe(true);
    expect(g.abandonMineDelivery().ok).toBe(true);
    expect(g.mineDelivery).toBeNull();
    expect(g.commander.freeCargo).toBe(free0);
  });

  it('состояние ангара шахты и контракт сохраняются и загружаются', () => {
    const { g } = approachGame(5);
    g.step(idle());
    dockAtMine(g);
    expect(g.acceptMineDelivery().ok).toBe(true);
    const deliveryId = g.mineDelivery!.id;
    const save = g.toSave();
    const g2 = new Game();
    g2.loadSave(save);
    expect(g2.mode).toBe('station');
    expect(g2.dockedMineIndex).toBe(0);
    expect(g2.getMineHangarInfo()?.mineName).toBe(g.getMineHangarInfo()?.mineName);
    expect(g2.mineDelivery?.id).toBe(deliveryId);
  });
});
