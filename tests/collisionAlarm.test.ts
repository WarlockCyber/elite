import { describe, expect, it } from 'vitest';
import { Game, type InputFrame } from '../src/core/game';

const idle = (over: Partial<InputFrame> = {}): InputFrame => ({
  yaw: 0, pitch: 0, accelerate: 0, brake: 0, fire: false, ...over,
});

/** Полёт в пустом космосе: станция и светила далеко, игрок в (0,0,0) носом в +Z. */
function skyGame(): Game {
  const g = new Game();
  g.newGame();
  g.launchFromStation(true);
  for (let i = 0; i < 50; i++) g.step(idle());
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
  g.objects.fill(null, 1, 8);
  g.objects[0]!.pos = { x: 0, y: 0, z: -1000 };
  g.stationaryObjects = [];
  return g;
}

function setSpeed(g: Game, speed: number): void {
  g.player.flightSpeed = speed;
  g.player.inputSpeed = speed << 8;
}

describe('сигнализация угрозы столкновения', () => {
  it('срабатывает при сближении с шахтой на астероиде и даёт звук alarm', () => {
    const g = new Game();
    g.newGame();
    g.launchFromStation(true);
    for (let i = 0; i < 50; i++) g.step(idle());
    const mining = g.stationaryObjects[0];
    mining.pos = { x: 0, y: 0, z: 8 };
    mining.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
    g.stationaryObjects = [mining];
    g.player.tunnelPhase = 0;
    g.player.controlsLocked = false;
    g.player.pos = { x: 0, y: 0, z: 0 };
    g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
    setSpeed(g, 20);
    g.player.inputYaw = 0;
    g.player.inputPitch = 0;
    g.spawnCounter = 1_000_000;
    g.celestial = [];
    g.objects[0]!.pos = { x: 0, y: 0, z: -1000 };
    g.objects.fill(null, 1, 8);
    g.drainSfx();
    g.step(idle());
    expect(g.collisionAlarmActive).toBe(true);
    expect(g.collisionAlarmLabel).toContain('ШАХТА');
    expect(g.drainSfx()).toContain('alarm');
  });

  it('срабатывает для станции, корабля и планеты на курсе столкновения', () => {
    // Станция
    const g1 = skyGame();
    g1.objects[0]!.pos = { x: 0, y: 0, z: 9 };
    setSpeed(g1, 20);
    g1.step(idle());
    expect(g1.collisionAlarmActive).toBe(true);
    expect(g1.collisionAlarmLabel).toBe('СТАНЦИЯ');

    // Корабль
    const g2 = skyGame();
    g2.spawnObject(1, 16, { pos: { x: 0, y: 0, z: 9 }, speed: 0 });
    setSpeed(g2, 20);
    g2.step(idle());
    expect(g2.collisionAlarmActive).toBe(true);
    expect(g2.collisionAlarmLabel).toContain('SIDEWINDER');

    // Планета (большой радиус: поверхность ближе горизонта прогноза)
    const g3 = skyGame();
    g3.celestial = [{ pos: { x: 0, y: 0, z: 15 }, radius: 10, kind: 'planet', color: [0.3, 0.5, 0.9] }];
    setSpeed(g3, 20);
    g3.step(idle());
    expect(g3.collisionAlarmActive).toBe(true);
    expect(g3.collisionAlarmLabel).toBe('ПЛАНЕТА');
  });

  it('не срабатывает, если объект в стороне, далеко или игрок улетает', () => {
    const g = skyGame();
    const mining = g.stationaryObjects[0] ?? (() => {
      const gg = new Game();
      gg.newGame();
      return gg.stationaryObjects[0];
    })();
    mining.pos = { x: 0, y: 0, z: 8 };
    g.stationaryObjects = [mining];
    // В стороне от курса
    mining.pos = { x: 50, y: 0, z: 8 };
    setSpeed(g, 20);
    g.step(idle());
    expect(g.collisionAlarmActive).toBe(false);
    // По курсу, но далеко за горизонтом прогноза
    mining.pos = { x: 0, y: 0, z: 600 };
    g.step(idle());
    expect(g.collisionAlarmActive).toBe(false);
    // Близко, но улетаем (нос развёрнут в -Z)
    mining.pos = { x: 0, y: 0, z: 8 };
    g.player.pos = { x: 0, y: 0, z: 0 };
    g.player.basis = { r: { x: -1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: -1 } };
    setSpeed(g, 20);
    g.step(idle());
    expect(g.collisionAlarmActive).toBe(false);
  });

  it('сигнализация гаснет, когда угроза исчезла, и в безопасных состояниях', () => {
    const g = skyGame();
    const tmp = new Game();
    tmp.newGame();
    const mining = tmp.stationaryObjects[0];
    mining.pos = { x: 0, y: 0, z: 8 };
    g.stationaryObjects = [mining];
    setSpeed(g, 20);
    g.step(idle());
    expect(g.collisionAlarmActive).toBe(true);
    // Уводим шахту с курса — сигнализация пропадает
    mining.pos = { x: 80, y: 0, z: 8 };
    g.player.pos = { x: 0, y: 0, z: 0 };
    g.step(idle());
    expect(g.collisionAlarmActive).toBe(false);
    // В паузе (оверлей) — тоже не активна
    g.player.pos = { x: 0, y: 0, z: 0 };
    mining.pos = { x: 0, y: 0, z: 8 };
    g.overlay = 'pause';
    g.step(idle());
    expect(g.collisionAlarmActive).toBe(false);
  });
});
