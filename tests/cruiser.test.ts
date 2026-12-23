import { describe, expect, it } from 'vitest';
import {
  Game,
  CRUISER_CLOSE_RANGE,
  CRUISER_SQUAD_SIZE,
  CRUISER_TARGET_SLOT,
  CRUISER_VISIBILITY_RANGE,
  POLICE_CRUISER_DISTANCE,
  POLICE_CRUISER_MODEL_ID,
  OBJ_HOSTILE_BIT,
  add,
  cloneBasis,
  len,
  scale,
  sub,
  type InputFrame,
} from '../src/core/game';
import { getModel, modelRadius, MODELS } from '../src/core/models';
import { factionOfModel } from '../src/core/factions';

const idle = (over: Partial<InputFrame> = {}): InputFrame => ({
  yaw: 0, pitch: 0, accelerate: 0, brake: 0, fire: false, ...over,
});

function setupFlight(over?: { government?: number; mission3?: number }): Game {
  const g = new Game();
  g.newGame();
  if (over?.government !== undefined) {
    g.currentSystem.government = over.government;
    g.commander.government = over.government;
  }
  if (over?.mission3 !== undefined) g.commander.mission3 = over.mission3;
  g.launchFromStation(true);
  for (let i = 0; i < 50; i++) g.step(idle());
  g.player.tunnelPhase = 0;
  g.player.controlsLocked = false;
  g.player.flightSpeed = 0;
  g.player.inputSpeed = 0;
  g.player.pos = { x: 0, y: 0, z: 0 };
  g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
  g.spawnCounter = 1_000_000;
  return g;
}

describe('полицейский крейсер (модель 23)', () => {
  it('модель сгенерирована: id 23, имя, фракция Империи, больше 20 граней', () => {
    const m = getModel(POLICE_CRUISER_MODEL_ID);
    expect(POLICE_CRUISER_MODEL_ID).toBe(23);
    expect(m.id).toBe(23);
    expect(m.name).toBe('PoliceCruiser');
    expect(m.title).toBe('Полицейский крейсер');
    expect(factionOfModel(23)).toBe('empire');
    expect(MODELS.length).toBeGreaterThanOrEqual(24);
    expect(m.faces.length).toBeGreaterThan(20);
    expect(m.edges.length).toBeGreaterThan(30);
    expect(m.vertices.length).toBeGreaterThan(40);
    expect(m.normals.length).toBe(m.faces.length);
    for (const f of m.faces) {
      expect(f.normal).toBeTruthy();
      expect(f.normal!.x * f.normal!.x + f.normal!.y * f.normal!.y + f.normal!.z * f.normal!.z).toBeCloseTo(1, 4);
      expect(f.explicit && f.explicit.length).toBeGreaterThan(0);
    }
  });

  it('размер — в 10 раз больше радиуса Cobra Mk III (модели 9)', () => {
    const cobra = getModel(9);
    const cruiser = getModel(POLICE_CRUISER_MODEL_ID);
    const ratio = modelRadius(cruiser) / modelRadius(cobra);
    expect(ratio).toBeCloseTo(10, 4);
  });

  it('на корпусе 4 турели: по две с каждого борта', () => {
    const m = getModel(POLICE_CRUISER_MODEL_ID);
    expect(m.hardpoints).toBeTruthy();
    expect(m.hardpoints!.length).toBe(4);
    const right = m.hardpoints!.filter((p) => p.x > 0);
    const left = m.hardpoints!.filter((p) => p.x < 0);
    expect(right.length).toBe(2);
    expect(left.length).toBe(2);
    // турели стоят на корпусе (в пределах его габаритов) и симметричны
    const maxSpan = 0;
    for (const p of m.hardpoints!) {
      expect(Math.hypot(p.x, p.y, p.z)).toBeLessThan(modelRadius(m));
    }
    for (const p of right) {
      expect(left.some((q) => Math.abs(q.x + p.x) < 1e-6 && Math.abs(q.y - p.y) < 1e-6 && Math.abs(q.z - p.z) < 1e-6)).toBe(true);
    }
    // две турели на разных продольных позициях
    expect(Math.abs(right[0].z - right[1].z)).toBeGreaterThan(0.3);
    void maxSpan;
  });

  it('снизу есть шлюз-ангар с точками вылета под корпусом', () => {
    const m = getModel(POLICE_CRUISER_MODEL_ID);
    expect(m.hangarBays).toBeTruthy();
    expect(m.hangarBays!.length).toBeGreaterThanOrEqual(1);
    for (const b of m.hangarBays!) {
      // низ корпуса — положительная локальная Y
      expect(b.y).toBeGreaterThan(0);
      expect(Math.hypot(b.x, b.y, b.z)).toBeLessThan(modelRadius(m));
    }
    // в модели есть грани тоннеля с явными нормалями внутрь (стенки шлюза)
    const tunnelWalls = m.faces.filter((f) => f.explicit && f.normal && Math.abs(f.normal.y) < 0.01);
    expect(tunnelWalls.length).toBeGreaterThanOrEqual(4);
    // и светящийся портал (яркий tint)
    const portal = m.faces.find((f) => f.tint && f.tint[0] > 2);
    expect(portal).toBeTruthy();
  });

  it('вырез-ангар — настоящий проём в днище, а не навесной короб', () => {
    const m = getModel(POLICE_CRUISER_MODEL_ID);
    const R = modelRadius(m);
    const ys = m.vertices.map((v) => v.y);
    const maxY = Math.max(...ys); // низ корпуса (положительный Y — вниз)
    // Ни одна вершина не выходит заметно ниже днища корпуса (ниши внутри).
    const bays = m.hangarBays!;
    for (const b of bays) expect(b.y).toBeLessThan(maxY + 0.02 * R);
    // Грани днища в полосе выреза не перекрывают середину: все нижние грани
    // корпуса в этой зоне идут только по бокам от проёма (|x| > 0).
    const bayZmin = Math.min(...bays.map((b) => b.z)) - 0.03 * R;
    const bayZmax = Math.max(...bays.map((b) => b.z)) + 0.03 * R;
    const bottomHullFaces = m.faces.filter((f) => {
      if (!f.normal || f.normal.y < 0.25) return false;
      if (f.tint && (f.tint[0] > 2 || f.tint[0] < 0.9)) return false; // портал/потолок ниши
      const zs = f.vertices.map((i) => m.vertices[i].z);
      const cxs = f.vertices.map((i) => Math.abs(m.vertices[i].x));
      const inBay = Math.max(...zs) <= bayZmax && Math.min(...zs) >= bayZmin;
      return inBay && Math.min(...cxs) < 0.02 * R; // грань, заходящая на ось X=0
    });
    expect(bottomHullFaces.length).toBe(0);
    // Внутри есть стенки/потолок ниши (тёмный потолок смотрит вниз, +Y)
    const ceiling = m.faces.find((f) => f.normal && f.normal.y > 0.9 && f.tint && f.tint[0] < 0.9);
    expect(ceiling).toBeTruthy();
    // и яркий портал на потолке
    const portal = m.faces.find((f) => f.normal && f.normal.y > 0.9 && f.tint && f.tint[0] > 2);
    expect(portal).toBeTruthy();
    // стенки ниши идут вглубь корпуса (вверх от днища)
    const wallVerts = portal!.vertices.map((i) => m.vertices[i]);
    const portalY = wallVerts[0].y;
    expect(portalY).toBeLessThan(maxY - 0.05 * R);
  });

  it('крейсер вытянут как клин: длина по Z больше ширины по X', () => {
    const m = getModel(POLICE_CRUISER_MODEL_ID);
    let minZ = Infinity, maxZ = -Infinity, maxX = 0, minY = Infinity;
    for (const v of m.vertices) {
      minZ = Math.min(minZ, v.z);
      maxZ = Math.max(maxZ, v.z);
      maxX = Math.max(maxX, Math.abs(v.x));
      minY = Math.min(minY, v.y);
    }
    const length = maxZ - minZ;
    const width = maxX * 2;
    expect(length).toBeGreaterThan(width * 1.3);
    // Есть надстройка/рубка выше корпуса (y<0 — вверх)
    expect(minY).toBeLessThan(-1.5);
  });
});

describe('полицейский крейсер у станции', () => {
  it('у имперской (не пиратской) станции есть крейсер на заданном удалении', () => {
    const g = setupFlight();
    const station = g.objects[0]!;
    expect(station.faction).toBe('empire');
    const cruiser = g.policeCruiser;
    expect(cruiser).toBeTruthy();
    expect(cruiser!.active).toBe(true);
    expect(cruiser!.modelId).toBe(POLICE_CRUISER_MODEL_ID);
    expect(cruiser!.faction).toBe('empire');
    expect(cruiser!.captain).toBeTruthy();
    expect(cruiser!.hostility & OBJ_HOSTILE_BIT).toBe(0);
    const dist = len(sub(cruiser!.pos, station.pos));
    expect(dist).toBeCloseTo(POLICE_CRUISER_DISTANCE, 3);
    // виден в списке объектов для рендера и подписей
    expect(g.getRenderObjects()).toContain(cruiser);
  });

  it('у пиратской станции (анархия) крейсера нет', () => {
    const g = setupFlight({ government: 0 });
    expect(g.objects[0]!.faction).toBe('pirates');
    expect(g.policeCruiser).toBeNull();
  });

  it('у таргонидской станции (особая система миссии 3) крейсера нет', () => {
    const g = setupFlight({ mission3: 4 });
    expect(g.objects[0]!.faction).toBe('thargoids');
    expect(g.policeCruiser).toBeNull();
  });

  it('в режиме станции после новой игры крейсер есть рядом со станцией', () => {
    const g = new Game();
    g.newGame();
    expect(g.policeCruiser).toBeTruthy();
    expect(g.policeCruiser!.faction).toBe('empire');
    const d = len(sub(g.policeCruiser!.pos, g.objects[0]!.pos));
    expect(d).toBeCloseTo(POLICE_CRUISER_DISTANCE, 3);
  });

  it('после гиперпрыжка в имперскую систему крейсер создаётся заново', () => {
    const g = setupFlight();
    g.placeSystem([...g.commander.systemSeed], false);
    expect(g.policeCruiser).toBeTruthy();
  });
});

describe('полиция вылетает из крейсера при атаке базы', () => {
  it('при атаке имперской станции полицейские корабли стартуют у крейсера', () => {
    const g = setupFlight();
    const cruiser = g.policeCruiser!;
    g.objects.fill(null, 1, 8);
    g.summonPolice(-1);
    const police = g.objects.filter((o) => o && o.active && o.modelId === 8 && o.policeTarget === -1);
    expect(police.length).toBeGreaterThan(0);
    for (const p of police) {
      const dCruiser = len(sub(p!.pos, cruiser.pos));
      expect(dCruiser).toBeLessThan(4);
      expect(p!.faction).toBe('empire');
      expect(p!.hostility & OBJ_HOSTILE_BIT).not.toBe(0);
    }
  });

  it('атака напавшего на станцию корабля: полиция вылетает с крейсера и целит в него', () => {
    const g = setupFlight();
    const cruiser = g.policeCruiser!;
    g.objects.fill(null, 1, 8);
    const pirate = g.spawnObject(1, 16, { pos: { x: 0, y: 0, z: 6 }, speed: 0 });
    pirate.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: -1 } };
    pirate.hostility |= OBJ_HOSTILE_BIT;
    const anyG = g as unknown as { enemyFire(o: unknown, slot: number): void };
    anyG.enemyFire(pirate, 1);
    const police = g.objects.filter((o) => o && o.active && o.modelId === 8 && o.policeTarget === 1);
    expect(police.length).toBeGreaterThan(0);
    for (const p of police) {
      expect(len(sub(p!.pos, cruiser.pos))).toBeLessThan(4);
    }
  });

  it('если крейсера нет — полиция вылетает со станции (запасной вариант)', () => {
    const g = setupFlight();
    const station = g.objects[0]!;
    g.policeCruiser = null;
    g.objects.fill(null, 1, 8);
    g.summonPolice(-1);
    const police = g.objects.filter((o) => o && o.active && o.modelId === 8 && o.policeTarget === -1);
    expect(police.length).toBeGreaterThan(0);
    for (const p of police) {
      expect(len(sub(p!.pos, station.pos))).toBeLessThan(5);
    }
  });
});

describe('столкновение с крейсером', () => {
  it('игрок не пролетает сквозь корпус: получает урон и выталкивается', () => {
    const g = setupFlight();
    const cruiser = g.policeCruiser!;
    // Точка внутри корпуса-клина недалеко от центра (локально z=3)
    g.player.pos = add(cruiser.pos, scale(cruiser.basis.f, 3));
    g.player.flightSpeed = 0;
    g.player.inputSpeed = 0;
    const startDist = len(sub(g.player.pos, cruiser.pos));
    g.step(idle());
    expect(g.messages.some((m) => m.text.includes('КРЕЙСЕР'))).toBe(true);
    expect(g.player.damageFront).toBeGreaterThan(0);
    // игрока сдвинуло наружу
    expect(len(sub(g.player.pos, cruiser.pos))).toBeGreaterThan(startDist);
  });

  it('вне корпуса столкновения нет', () => {
    const g = setupFlight();
    const cruiser = g.policeCruiser!;
    // далеко от крейсера (вне дистанции открытия огня и вне корпуса)
    g.player.pos = add(cruiser.pos, scale(cruiser.basis.f, 45));
    g.player.flightSpeed = 0;
    g.player.inputSpeed = 0;
    g.step(idle());
    expect(g.messages.some((m) => m.text.includes('СТОЛКНОВЕНИЕ С КРЕЙСЕРОМ'))).toBe(false);
    expect(g.player.damageFront).toBe(0);
  });
});

describe('крейсер открывает огонь', () => {
  it('стреляет по игроку при приближении на близкое расстояние', () => {
    const g = setupFlight();
    const cruiser = g.policeCruiser!;
    // игрок почти вплотную к носу крейсера (вне корпуса, но в зоне обстрела)
    g.player.pos = add(cruiser.pos, scale(cruiser.basis.f, 5.7));
    g.player.flightSpeed = 0;
    g.player.inputSpeed = 0;
    g.player.frontShield = 160;
    g.player.rearShield = 160;
    const total = (): number => g.player.frontShield + g.player.rearShield
      + g.player.energy[0] + g.player.energy[1] + g.player.energy[2] + g.player.energy[3];
    const startShield = total();
    let blueBeams = 0;
    let minTotal = startShield;
    for (let i = 0; i < 120; i++) {
      g.step(idle());
      if (g.beams.some((b) => b.color[2] > 0.9 && b.color[0] < 0.7)) blueBeams++;
      minTotal = Math.min(minTotal, total());
    }
    expect(blueBeams).toBeGreaterThan(0);
    expect(g.messages.some((m) => m.text.includes('КРЕЙСЕР ОТКРЫВАЕТ ОГОНЬ'))).toBe(true);
    expect(minTotal).toBeLessThan(startShield);
  });

  it('не стреляет по игроку на почтительном расстоянии', () => {
    const g = setupFlight();
    const cruiser = g.policeCruiser!;
    g.player.pos = add(cruiser.pos, scale(cruiser.basis.f, 10));
    g.player.flightSpeed = 0;
    g.player.inputSpeed = 0;
    for (let i = 0; i < 120; i++) g.step(idle());
    expect(g.beams.length).toBe(0);
    expect(g.player.frontShield).toBe(160);
    expect(g.player.rearShield).toBe(160);
  });

  it('четыре лазера крейсера стреляют по очереди из разных точек', () => {
    const g = setupFlight();
    const cruiser = g.policeCruiser!;
    g.player.pos = add(cruiser.pos, scale(cruiser.basis.f, 5.7));
    g.player.flightSpeed = 0;
    g.player.inputSpeed = 0;
    const origins: string[] = [];
    let prevBeams = 0;
    let prevIndex = g.cruiserLaserIndex;
    const indexSeen = new Set<number>();
    for (let i = 0; i < 260; i++) {
      prevBeams = g.beams.length;
      g.step(idle());
      // лечим игрока, чтобы крейсер мог стрелять долго
      g.player.frontShield = 160;
      g.player.rearShield = 160;
      g.player.energy = [160, 160, 160, 160];
      if (g.beams.length > prevBeams) {
        const b = g.beams[g.beams.length - 1];
        origins.push(`${b.from.x.toFixed(2)},${b.from.y.toFixed(2)},${b.from.z.toFixed(2)}`);
      }
      if (g.cruiserLaserIndex !== prevIndex) {
        indexSeen.add(prevIndex);
        prevIndex = g.cruiserLaserIndex;
      }
    }
    const distinct = new Set(origins);
    // стволы вращаются за целью, поэтому дульные точки со временем смещаются,
    // но выстрелы идут с четырёх разных турелей
    expect(distinct.size).toBeGreaterThanOrEqual(4);
    expect(indexSeen.size).toBe(4);
    // каждая установка расположена на корпусе крейсера (рядом с его центром)
    for (const o of origins) {
      const [x, y, z] = o.split(',').map(Number);
      const d = Math.hypot(x - cruiser.pos.x, y - cruiser.pos.y, z - cruiser.pos.z);
      expect(d).toBeLessThan(cruiser.radius * 1.3);
    }
  });

  it('турели вращаются вслед за целью и возвращаются наружу без цели', () => {
    const g = setupFlight();
    const cruiser = g.policeCruiser!;
    expect(cruiser.turretDirs).toBeTruthy();
    expect(cruiser.turretDirs!.length).toBe(4);
    // по умолчанию стволы смотрят наружу от бортов (x по знаку турели)
    for (let i = 0; i < 4; i++) {
      const hp = cruiser.model.hardpoints![i];
      expect(Math.sign(cruiser.turretDirs![i].x)).toBe(Math.sign(hp.x));
    }
    // игрок почти вплотную к крейсеру — турели доворачивают стволы на него
    g.player.pos = add(cruiser.pos, scale(cruiser.basis.f, 5.7));
    g.player.flightSpeed = 0;
    g.player.inputSpeed = 0;
    for (let i = 0; i < 60; i++) {
      g.step(idle());
      g.player.frontShield = 160;
      g.player.rearShield = 160;
      g.player.energy = [160, 160, 160, 160];
      g.player.pos = add(cruiser.pos, scale(cruiser.basis.f, 5.7));
    }
    const hp = cruiser.model.hardpoints!;
    let aimed = 0;
    for (let i = 0; i < 4; i++) {
      const pivotWorld = add(cruiser.pos, {
        x: cruiser.basis.r.x * hp[i].x + cruiser.basis.d.x * hp[i].y + cruiser.basis.f.x * hp[i].z,
        y: cruiser.basis.r.y * hp[i].x + cruiser.basis.d.y * hp[i].y + cruiser.basis.f.y * hp[i].z,
        z: cruiser.basis.r.z * hp[i].x + cruiser.basis.d.z * hp[i].y + cruiser.basis.f.z * hp[i].z,
      });
      const d = cruiser.turretDirs![i];
      const dirWorld = {
        x: cruiser.basis.r.x * d.x + cruiser.basis.d.x * d.y + cruiser.basis.f.x * d.z,
        y: cruiser.basis.r.y * d.x + cruiser.basis.d.y * d.y + cruiser.basis.f.y * d.z,
        z: cruiser.basis.r.z * d.x + cruiser.basis.d.z * d.y + cruiser.basis.f.z * d.z,
      };
      const toTarget = sub(g.player.pos, pivotWorld);
      const tl = Math.hypot(toTarget.x, toTarget.y, toTarget.z);
      const dl = Math.hypot(dirWorld.x, dirWorld.y, dirWorld.z);
      if (dl > 0 && tl > 0) {
        const cs = (dirWorld.x * toTarget.x + dirWorld.y * toTarget.y + dirWorld.z * toTarget.z) / (dl * tl);
        if (cs > 0.99) aimed++;
      }
    }
    expect(aimed).toBe(4);
    // игрок ушёл за пределы видимости крейсера — бой прекращается, турели
    // возвращаются к наружному положению
    g.player.pos = add(cruiser.pos, scale(cruiser.basis.f, CRUISER_VISIBILITY_RANGE + 30));
    for (let i = 0; i < 120; i++) g.step(idle());
    expect(g.cruiserEngagedSlot).toBeNull();
    for (let i = 0; i < 4; i++) {
      expect(Math.sign(cruiser.turretDirs![i].x)).toBe(Math.sign(hp[i].x));
    }
  });

  it('стреляет по пиратам в радиусе действия', () => {
    const g = setupFlight();
    const cruiser = g.policeCruiser!;
    g.player.pos = { x: 0, y: 0, z: 0 };
    g.player.flightSpeed = 0;
    g.player.inputSpeed = 0;
    // пират рядом с крейсером
    const pirate = g.spawnObject(1, 16, {
      pos: add(cruiser.pos, scale(cruiser.basis.f, 12)),
      speed: 0,
    });
    pirate.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: -1 } };
    pirate.hostility = OBJ_HOSTILE_BIT;
    const e0 = pirate.energy;
    let hitPirate = false;
    for (let i = 0; i < 120; i++) {
      g.step(idle());
      const o = g.objects[1];
      if (!o || !o.active || o.energy < e0) { hitPirate = true; break; }
    }
    expect(hitPirate).toBe(true);
  });

  it('не стреляет по мирным кораблям', () => {
    const g = setupFlight();
    const cruiser = g.policeCruiser!;
    g.player.pos = { x: 0, y: 0, z: 0 };
    g.player.flightSpeed = 0;
    g.player.inputSpeed = 0;
    const trader = g.spawnObject(1, 9, {
      pos: add(cruiser.pos, scale(cruiser.basis.f, 12)),
      speed: 0,
    });
    trader.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: -1 } };
    trader.hostility = 0;
    const e0 = trader.energy;
    for (let i = 0; i < 120; i++) g.step(idle());
    expect(g.beams.length).toBe(0);
    expect(g.objects[1]?.energy).toBe(e0);
  });

  it('при атаке станции крейсер открывает огонь по игроку, трафик со станции не вылетает', () => {
    const g = setupFlight();
    const cruiser = g.policeCruiser!;
    g.objects[0]!.pos = { x: 0, y: 0, z: 6 };
    g.objects[0]!.hostility = 0;
    for (let i = 1; i <= 7; i++) g.objects[i] = null;
    g.player.pos = { x: 0, y: 0, z: 0 };
    g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
    g.player.flightSpeed = 0;
    g.player.inputSpeed = 0;
    g.player.frontShield = 160;
    g.player.rearShield = 160;
    g.step(idle({ fire: true }));
    expect(g.stationAttackTimer).toBeGreaterThan(0);
    // гражданский трафик станция не выпускает, пока под атакой
    expect(g.spawnStationTraffic(true)).toBeNull();
    expect(g.spawnStationTraffic(false)).toBeNull();
    // защитники вылетели с крейсера
    const police = g.objects.filter((o) => o && o.active && o.modelId === 8 && o.policeTarget === -1);
    expect(police.length).toBeGreaterThan(0);
    for (const p of police) expect(len(sub(p!.pos, cruiser.pos))).toBeLessThan(4);
    // и сам крейсер стреляет по напавшему
    let cruiserShot = false;
    for (let i = 0; i < 60; i++) {
      g.step(idle());
      if (g.beams.some((b) => b.color[2] > 0.9 && b.color[0] < 0.7)) cruiserShot = true;
      g.player.pos = { x: 0, y: 0, z: 0 };
    }
    expect(cruiserShot).toBe(true);
  });
});

describe('крейсер: боевой режим, тройки полиции и стрельба по крейсеру', () => {
  function shootStation(g: Game): void {
    g.objects[0]!.pos = { x: 0, y: 0, z: 6 };
    g.objects[0]!.hostility = 0;
    for (let i = 1; i <= 7; i++) g.objects[i] = null;
    g.player.pos = { x: 0, y: 0, z: 0 };
    g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
    g.player.flightSpeed = 0;
    g.player.inputSpeed = 0;
    g.spawnCounter = 1_000_000;
    g.step(idle({ fire: true }));
  }

  function policeWithTarget(g: Game, slot: number) {
    return g.objects.filter((o) => o && o.active && o.modelId === 8 && o.policeTarget === slot);
  }

  it('стрельба по станции переводит крейсер в боевой режим и выпускает тройку', () => {
    const g = setupFlight();
    const cruiser = g.policeCruiser!;
    shootStation(g);
    expect(g.cruiserEngagedSlot).toBe(-1);
    const squad = policeWithTarget(g, -1);
    expect(squad.length).toBe(CRUISER_SQUAD_SIZE);
    for (const p of squad) {
      expect(len(sub(p!.pos, cruiser.pos))).toBeLessThan(4);
      expect(p!.hostility & OBJ_HOSTILE_BIT).not.toBe(0);
    }
  });

  it('стрельба по мирному кораблю включает боевой режим, по пирату и таргону — нет', () => {
    // мирный торговец
    const g = setupFlight();
    g.objects.fill(null, 1, 8);
    g.spawnCounter = 1_000_000;
    const trader = g.spawnObject(1, 9, { pos: { x: 0, y: 0, z: 8 }, speed: 0 });
    trader.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: -1 } };
    trader.hostility = 0;
    trader.faction = 'trade';
    g.step(idle({ fire: true }));
    expect(g.cruiserEngagedSlot).toBe(-1);
    expect(policeWithTarget(g, -1).length).toBe(CRUISER_SQUAD_SIZE);

    // пират
    const gp = setupFlight();
    gp.objects.fill(null, 1, 8);
    gp.spawnCounter = 1_000_000;
    const pirate = gp.spawnObject(1, 16, { pos: { x: 0, y: 0, z: 8 }, speed: 0 });
    pirate.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: -1 } };
    pirate.hostility |= OBJ_HOSTILE_BIT;
    pirate.laserTimer = 99999;
    gp.step(idle({ fire: true }));
    expect(gp.cruiserEngagedSlot).toBeNull();
    expect(policeWithTarget(gp, -1).length).toBe(0);

    // таргон
    const gt = setupFlight();
    gt.objects.fill(null, 1, 8);
    gt.spawnCounter = 1_000_000;
    const thargoid = gt.spawnObject(1, 15, { pos: { x: 0, y: 0, z: 8 }, speed: 0 });
    thargoid.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: -1 } };
    thargoid.hostility |= OBJ_HOSTILE_BIT;
    thargoid.laserTimer = 99999;
    gt.step(idle({ fire: true }));
    expect(gt.cruiserEngagedSlot).toBeNull();
    expect(policeWithTarget(gt, -1).length).toBe(0);
  });

  it('выстрел по крейсеру возможен, не наносит урона и переводит его в бой', () => {
    const g = setupFlight();
    const cruiser = g.policeCruiser!;
    g.objects.fill(null, 1, 8);
    g.player.pos = add(cruiser.pos, scale(cruiser.basis.f, -20));
    g.player.basis = cloneBasis(cruiser.basis);
    g.player.flightSpeed = 0;
    g.player.inputSpeed = 0;
    g.player.inputYaw = 0;
    g.player.inputPitch = 0;
    g.player.flightYaw = 0;
    g.player.flightPitch = 0;
    g.player.laserHeat = 0;
    g.spawnCounter = 1_000_000;
    const aim = g.findAimTarget(30, 0.1);
    expect(aim).toBeTruthy();
    expect(aim!.slot).toBe(CRUISER_TARGET_SLOT);
    expect(aim!.obj).toBe(cruiser);
    const e0 = cruiser.energy;
    g.step(idle({ fire: true }));
    expect(cruiser.energy).toBe(e0);
    expect(cruiser.active).toBe(true);
    expect(cruiser.exploding).toBe(false);
    expect(g.cruiserEngagedSlot).toBe(-1);
    expect(g.messages.some((m) => m.text.includes('КРЕЙСЕР НЕ ПОВРЕЖДЁН'))).toBe(true);
    expect(g.fragments.length).toBeGreaterThan(0);
    expect(policeWithTarget(g, -1).length).toBe(CRUISER_SQUAD_SIZE);
  });

  it('лучевой лазер по крейсеру держит цель, но не снимает энергию', () => {
    const g = setupFlight();
    const cruiser = g.policeCruiser!;
    g.commander.lasers = [2, 0, 0, 0];
    g.objects.fill(null, 1, 8);
    g.player.pos = add(cruiser.pos, scale(cruiser.basis.f, -20));
    g.player.basis = cloneBasis(cruiser.basis);
    g.player.flightSpeed = 0;
    g.player.inputSpeed = 0;
    g.player.inputYaw = 0;
    g.player.inputPitch = 0;
    g.player.flightYaw = 0;
    g.player.flightPitch = 0;
    g.player.laserHeat = 0;
    g.spawnCounter = 1_000_000;
    const e0 = cruiser.energy;
    g.step(idle({ fire: true }));
    expect(g.playerBeam).toBeTruthy();
    expect(g.playerBeam!.targetSlot).toBe(CRUISER_TARGET_SLOT);
    expect(g.cruiserEngagedSlot).toBe(-1);
    for (let i = 0; i < 40; i++) g.step(idle());
    expect(cruiser.energy).toBe(e0);
    expect(cruiser.active).toBe(true);
    expect(g.playerBeam!.targetSlot).toBe(CRUISER_TARGET_SLOT);
  });

  it('полиция вылетает тройками: новая тройка — только после уничтожения всей тройки', () => {
    const g = setupFlight();
    const cruiser = g.policeCruiser!;
    shootStation(g);
    const first = policeWithTarget(g, -1);
    expect(first.length).toBe(CRUISER_SQUAD_SIZE);
    // уничтожаем два корабля из тройки — третий ещё жив, новая тройка не вылетает
    g.destroyObject(first[0]!.slot, 'laser', false);
    g.destroyObject(first[1]!.slot, 'laser', false);
    g.player.pos = { x: 0, y: 0, z: 0 };
    g.step(idle());
    const aliveAfterTwo = policeWithTarget(g, -1).filter((o) => o && !o.exploding);
    expect(aliveAfterTwo.length).toBe(1);
    const countAfterTwo = policeWithTarget(g, -1).length;
    expect(countAfterTwo).toBe(3); // двое взрываются, новых нет
    // уничтожаем последнего — тут же вылетает новая тройка
    g.destroyObject(first[2]!.slot, 'laser', false);
    g.player.pos = { x: 0, y: 0, z: 0 };
    g.step(idle());
    const aliveNew = policeWithTarget(g, -1).filter((o) => o && o.active && !o.exploding);
    expect(aliveNew.length).toBe(CRUISER_SQUAD_SIZE);
    for (const p of aliveNew) {
      expect(len(sub(p!.pos, cruiser.pos))).toBeLessThan(4);
    }
    expect(g.messages.some((m) => m.text.includes('НОВАЯ ТРОЙКА'))).toBe(true);
  });

  it('бой идёт, пока нарушитель в зоне видимости, и прекращается за её пределами', () => {
    const g = setupFlight();
    const cruiser = g.policeCruiser!;
    shootStation(g);
    expect(g.cruiserEngagedSlot).toBe(-1);
    // уводим игрока в пределах видимости: крейсер продолжает стрелять
    const inside = add(cruiser.pos, scale(cruiser.basis.f, CRUISER_VISIBILITY_RANGE - 20));
    let shotsInside = 0;
    let prevBeams = g.beams.length;
    for (let i = 0; i < 80; i++) {
      g.player.pos = inside;
      g.player.flightSpeed = 0;
      g.player.inputSpeed = 0;
      g.step(idle());
      g.player.frontShield = 160;
      g.player.rearShield = 160;
      g.player.energy = [160, 160, 160, 160];
      if (g.beams.length > prevBeams) shotsInside++;
      prevBeams = g.beams.length;
    }
    expect(g.cruiserEngagedSlot).toBe(-1);
    expect(shotsInside).toBeGreaterThan(0);

    // уводим за пределы видимости: бой прекращается, полиция снимает цель
    const outside = add(cruiser.pos, scale(cruiser.basis.f, CRUISER_VISIBILITY_RANGE + 30));
    g.player.pos = outside;
    g.player.flightSpeed = 0;
    g.player.inputSpeed = 0;
    g.beams = [];
    g.step(idle());
    expect(g.cruiserEngagedSlot).toBeNull();
    expect(g.messages.some((m) => m.text.includes('ВНЕ ЗОНЫ ВИДИМОСТИ'))).toBe(true);
    expect(policeWithTarget(g, -1).length).toBe(0);
    // дальнейшие шаги не выпускают новую тройку и не ведут огонь
    for (let i = 0; i < 30; i++) {
      g.player.pos = outside;
      g.player.flightSpeed = 0;
      g.player.inputSpeed = 0;
      g.step(idle());
    }
    expect(policeWithTarget(g, -1).length).toBe(0);
    expect(g.beams.length).toBe(0);
    expect(g.cruiserFireTimer).toBe(0);
  });

  it('слишком близкий подход корабля включает боевой режим против него', () => {
    const g = setupFlight();
    const cruiser = g.policeCruiser!;
    g.objects.fill(null, 1, 8);
    g.spawnCounter = 1_000_000;
    const trader = g.spawnObject(1, 9, {
      pos: add(cruiser.pos, scale(cruiser.basis.f, 4)),
      speed: 0,
    });
    trader.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: -1 } };
    trader.hostility = 0;
    trader.faction = 'trade';
    const e0 = trader.energy;
    g.step(idle());
    expect(g.cruiserEngagedSlot).toBe(1);
    const squad = policeWithTarget(g, 1);
    expect(squad.length).toBe(CRUISER_SQUAD_SIZE);
    // крейсер стреляет по нарушителю
    let hit = false;
    for (let i = 0; i < 90 && !hit; i++) {
      g.step(idle());
      const o = g.objects[1];
      hit = !o || !o.active || o.exploding || o.energy < e0;
    }
    expect(hit).toBe(true);
  });

  it('за пределами видимости выстрелы по станции и мирным не включают крейсер', () => {
    const g = setupFlight();
    const cruiser = g.policeCruiser!;
    g.objects.fill(null, 1, 8);
    g.spawnCounter = 1_000_000;
    // игрок далеко за пределами видимости крейсера, перед ним мирный корабль
    g.player.pos = add(cruiser.pos, scale(cruiser.basis.f, CRUISER_VISIBILITY_RANGE + 40));
    g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
    g.player.flightSpeed = 0;
    g.player.inputSpeed = 0;
    const trader = g.spawnObject(1, 9, { pos: add(g.player.pos, { x: 0, y: 0, z: 8 }), speed: 0 });
    trader.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: -1 } };
    trader.hostility = 0;
    trader.faction = 'trade';
    g.step(idle({ fire: true }));
    expect(g.cruiserEngagedSlot).toBeNull();
    expect(policeWithTarget(g, -1).length).toBe(0);
    void CRUISER_CLOSE_RANGE;
  });

  it('ракета по крейсеру: взрыв без урона, но крейсер переходит в бой', () => {
    const g = setupFlight();
    const cruiser = g.policeCruiser!;
    g.objects.fill(null, 1, 8);
    g.player.pos = add(cruiser.pos, scale(cruiser.basis.f, -20));
    g.player.basis = cloneBasis(cruiser.basis);
    g.player.flightSpeed = 0;
    g.player.inputSpeed = 0;
    g.player.inputYaw = 0;
    g.player.inputPitch = 0;
    g.player.flightYaw = 0;
    g.player.flightPitch = 0;
    g.spawnCounter = 1_000_000;
    g.commander.missiles = 1;
    const e0 = cruiser.energy;
    g.step(idle({ target: true }));
    expect(g.player.aimState).toBe(2);
    expect(g.player.missileTarget).toBe(CRUISER_TARGET_SLOT);
    g.step(idle({ launchMissile: true }));
    const missile = g.objects.find((o) => o && o.kind === 'missile');
    expect(missile).toBeTruthy();
    expect(missile!.missileTargetSlot).toBe(CRUISER_TARGET_SLOT);
    for (let i = 0; i < 500; i++) {
      if (!g.objects.includes(missile!)) break;
      g.step(idle());
    }
    expect(g.objects.includes(missile!)).toBe(false);
    expect(cruiser.energy).toBe(e0);
    expect(cruiser.active).toBe(true);
    expect(g.cruiserEngagedSlot).toBe(-1);
    expect(policeWithTarget(g, -1).length).toBe(CRUISER_SQUAD_SIZE);
  });

  it('отпущенная полиция не снова враждебна игроку даже при высоком рейтинге', () => {
    const g = setupFlight();
    const cruiser = g.policeCruiser!;
    g.commander.rating = 0x28;
    shootStation(g);
    expect(g.cruiserEngagedSlot).toBe(-1);
    // уводим игрока из зоны видимости — бой прекращается
    g.player.pos = add(cruiser.pos, scale(cruiser.basis.f, CRUISER_VISIBILITY_RANGE + 40));
    g.player.flightSpeed = 0;
    g.player.inputSpeed = 0;
    g.player.inputYaw = 0;
    g.player.inputPitch = 0;
    g.player.flightYaw = 0;
    g.player.flightPitch = 0;
    g.step(idle());
    expect(g.cruiserEngagedSlot).toBeNull();
    expect(policeWithTarget(g, -1).length).toBe(0);
    // отпущенные Viper больше не враждебны и не атакуют игрока
    for (let i = 0; i < 80; i++) {
      g.step(idle());
    }
    const hostileShips = g.objects.filter((o) => o && o.active && o.kind === 'ship' && (o.hostility & OBJ_HOSTILE_BIT) !== 0);
    expect(hostileShips.length).toBe(0);
  });

  it('подошедший вплотную под маскировкой игрок тоже переводит крейсер в бой', () => {
    const g = setupFlight();
    const cruiser = g.policeCruiser!;
    g.player.cloakActive = true;
    g.player.pos = add(cruiser.pos, scale(cruiser.basis.f, 5.7));
    g.player.flightSpeed = 0;
    g.player.inputSpeed = 0;
    g.step(idle());
    expect(g.cruiserEngagedSlot).toBe(-1);
    expect(policeWithTarget(g, -1).length).toBe(CRUISER_SQUAD_SIZE);
  });
});
