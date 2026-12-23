// Игровое ядро Elite 3 (кладовская версия): полёт, объекты, бой, стыковка,
// гиперпрыжок и станция. Рендер и ввод подключаются снаружи.

import { CombatRng, advanceGalaxySeed } from './rng';
import {
  ECONOMY_TYPES,
  economyWealth,
  INITIAL_GALAXY_SEED,
  generateGalaxy,
  advanceSystemSeed,
  deriveSystemProperties,
  findNearestSystem,
  fuelCostBetween,
  governmentName,
  prettySystemName,
  seedCoords,
  systemName,
  type SystemProperties,
} from './galaxy';
import {
  MAX_FUEL,
  MAX_MISSILES,
  cashTenths,
  cloneCommander,
  createCommander,
  equipmentAvailable,
  equipmentPrice,
  formatCredits,
  generateMarket,
  buyCargo,
  cargoCapacity,
  cargoUsed,
  installLaser,
  purchaseEquipment,
  sellCargo,
  type Commander,
  type MarketPrices,
  type TradeResult,
} from './trade';
import { CORIOLIS_SCALE, allModels, getModel, isCustomModel, modelRadius, type ModelDef, type Vec3 } from './models';
import { getSelectedPlayerShipModelId } from './customModels';
import {
  cloneActiveJob,
  cloneMineDelivery,
  generateMineDeliveryOffer,
  generateStationJobs,
  jobAsteroidPosition,
  type ActiveJob,
  type MineDeliveryOffer,
  type StationJobOffer,
} from './jobs';
import {
  CRIMINAL_LEGAL_STATUS,
  FACTIONS,
  PIRATE_GOVERNMENT,
  factionAttitude,
  factionOfModel,
  factionOfSystem,
  type FactionId,
} from './factions';

export { PIRATE_GOVERNMENT } from './factions';
import { starFromSeed, type StarInfo } from './star';
import { ED_SHIP_IDS } from './edShips';
import {
  THARGOID_BASE_ENERGY,
  THARGOID_BASE_REWARD,
  THARGOID_PATROL_AGGRO_RANGE,
  THARGOID_PATROL_MAX,
  THARGOID_PATROL_MIN,
  WAR_BATTLE_DURATION_FRAMES,
  WAR_BATTLE_INTERVAL_FRAMES,
  computeBorderLine,
  createWarState,
  isBorderSystem,
  ownerOf,
  pickBattleSystem,
  resolveBattleOutcome,
  systemKey,
  systemKeyFromSeed,
  type BorderLine,
  type GalaxyZone,
  type WarState,
} from './war';
import {
  MS_ACCEPT_BIT,
  MS_CARGO_BIT,
  MS_CLOAK_BIT,
  MS_MARK1_BIT,
  MS_MARK2_BIT,
  MS_MARK3_BIT,
  MS_MARK4_BIT,
  RANK_ELITE_MIN,
  RANK_RSV_BIT,
  RANK_START_CODE,
  MISSION_TEXT,
  isDiagonalSystem,
  isLiveColony,
  warRegion,
  warTaskNumber,
  type MissionOffer,
  type WarRegion,
} from './missions';
export type { Vec3 } from './models';
import type { GalaxySystem } from './galaxy';
import { multiplyHighByteApprox } from './math';

export function v3(x = 0, y = 0, z = 0): Vec3 { return { x, y, z }; }
export function add(a: Vec3, b: Vec3): Vec3 { return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z }; }
export function sub(a: Vec3, b: Vec3): Vec3 { return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }; }
export function scale(a: Vec3, s: number): Vec3 { return { x: a.x * s, y: a.y * s, z: a.z * s }; }
export function dot(a: Vec3, b: Vec3): number { return a.x * b.x + a.y * b.y + a.z * b.z; }
export function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}
export function len(a: Vec3): number { return Math.hypot(a.x, a.y, a.z); }
export function norm(a: Vec3): Vec3 {
  const l = len(a);
  if (l < 1e-9) return { x: 0, y: 0, z: 1 };
  return { x: a.x / l, y: a.y / l, z: a.z / l };
}
/** Линейная интерполяция векторов. */
function lerpVec(a: Vec3, b: Vec3, t: number): Vec3 {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
}
/** Плавное ускорение/замедление 0..1. */
function easeInOutStep(t: number): number {
  const u = Math.max(0, Math.min(1, t));
  return u < 0.5 ? 2 * u * u : 1 - ((-2 * u + 2) ** 2) / 2;
}

export interface Basis {
  r: Vec3; // локальная ось X (вправо), в мировых координатах
  d: Vec3; // локальная ось Y (вниз на экране)
  f: Vec3; // локальная ось Z (вперёд)
}

export function identityBasis(): Basis {
  return { r: v3(1, 0, 0), d: v3(0, 1, 0), f: v3(0, 0, 1) };
}

export function orthonormalize(b: Basis): void {
  b.f = norm(b.f);
  b.r = norm(cross(b.d, b.f));
  b.d = cross(b.f, b.r);
}

export function cloneBasis(b: Basis): Basis {
  return { r: { ...b.r }, d: { ...b.d }, f: { ...b.f } };
}

export function vecToWorld(b: Basis, v: Vec3): Vec3 {
  return {
    x: b.r.x * v.x + b.d.x * v.y + b.f.x * v.z,
    y: b.r.y * v.x + b.d.y * v.y + b.f.y * v.z,
    z: b.r.z * v.x + b.d.z * v.y + b.f.z * v.z,
  };
}

export function worldToLocal(b: Basis, v: Vec3): Vec3 {
  return { x: dot(v, b.r), y: dot(v, b.d), z: dot(v, b.f) };
}

/** Поворот базиса вокруг единичной оси на угол (радианы). */
export function rotateBasis(b: Basis, axis: Vec3, angle: number): void {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const rot = (v: Vec3): Vec3 => {
    // формула Родрига
    const k = axis;
    const kv = cross(k, v);
    const kd = dot(k, v);
    return {
      x: v.x * c + kv.x * s + k.x * kd * (1 - c),
      y: v.y * c + kv.y * s + k.y * kd * (1 - c),
      z: v.z * c + kv.z * s + k.z * kd * (1 - c),
    };
  };
  b.r = rot(b.r);
  b.d = rot(b.d);
  b.f = rot(b.f);
  orthonormalize(b);
}

/** Поворот вектора f к желаемому направлению с ограничением шага. */
export function steerBasisToward(b: Basis, desired: Vec3, maxAngle: number): boolean {
  const dir = norm(desired);
  const fd = dot(b.f, dir);
  const angle = Math.acos(Math.max(-1, Math.min(1, fd)));
  if (angle < 1e-4) return true;
  const axis = cross(b.f, dir);
  const axisLen = len(axis);
  if (axisLen < 1e-6) return angle < 0.05;
  const step = Math.min(angle, maxAngle);
  rotateBasis(b, scale(axis, 1 / axisLen), step);
  return angle <= maxAngle;
}

// ---- Флаги объектов (Includes/Const/Objects.inc) ----
export const OBJ_ESCAPE_BIT = 0x80;
export const OBJ_ACTIVE_BIT = 0x40;
export const OBJ_EXPLODE_BIT = 0x20;
export const OBJ_DESTROY_BIT = 0x10;
export const OBJ_LASER_BIT = 0x08;
export const OBJ_HOSTILE_BIT = 0x04;
export const OBJ_ANGER_BIT = 0x02;
export const OBJ_FAST_BIT = 0x01;
export const OBJ_FLEE_BIT = 0x08;

export const F2_ALIEN_BIT = 0x80;
export const F2_MISSION_BIT = 0x40;
export const F2_RETREAT_BIT = 0x20;
export const F2_NOTSHIP_BIT = 0x08;
export const F2_SPECIAL_BIT = 0x04;
export const F2_SCOOP_BIT = 0x02;
export const F2_MISSILE_BIT = 0x01;

export type SpaceObjectKind = 'ship' | 'station' | 'missile' | 'cargo' | 'asteroid' | 'escapepod';

export interface SpaceObject {
  slot: number;
  active: boolean;
  modelId: number;
  model: ModelDef;
  kind: SpaceObjectKind;
  pos: Vec3;
  basis: Basis;
  speed: number;
  acceleration: number;
  energy: number;
  maxEnergy: number;
  flags: number;
  hostility: number;
  target: number;
  flags2: number;
  cargoType: number;
  laserTimer: number;
  missileTargetSlot: number; // -1 = игрок, иначе слот 1..6 (для ракет)
  spinRate: number; // видимое вращение
  exploding: boolean;
  explodeTimer: number;
  hitFlash: number;
  radius: number;
  faction: FactionId;
  launchCount: number;
  noDamage?: boolean;
  special?: 'cloak' | 'alien' | 'jobAsteroid' | 'jobFragment' | 'miningAsteroid';
  /** Имя капитана корабля (для подписей Alt). */
  captain?: string;
  /** Для полицейских кораблей: -1 — цель игрок, >=0 — слот объекта-нарушителя. */
  policeTarget?: number;
  /** Анимация выхода/входа из гиперперехода или J-режима. */
  jumpAnim?: JumpAnim;
  /** Гражданский трафик станции: 'inbound' — прибывает, 'outbound' — улетает. */
  stationTraffic?: 'inbound' | 'outbound';
  trafficStage?: TrafficStage;
  trafficTimer?: number;
  /** Входящий корабль выровнен по оси и заходит в шлюз (этап approach). */
  trafficFinal?: boolean;
  /** Дистанция от станции, после которой уходящий корабль уходит в прыжок. */
  trafficJumpDist?: number;
  /** Текущие направления стволов турелей в локальных координатах модели. */
  turretDirs?: Vec3[];
  /** Индекс следующей точки hardpoints для выстрелов (по очереди). */
  laserMountIndex?: number;
  /** Разрушаемая таргонская база (объект-станция в зоне таргонов). */
  thargoidBase?: boolean;
  /** Отображаемое имя вместо названия модели (таргонская база и т.п.). */
  customTitle?: string;
  /** Патрулирование вокруг центра (корабли таргонов у базы). */
  patrol?: {
    center: Vec3;
    radius: number;
    angle: number;
    speed: number;
    height: number;
  };
  /** Сторона битвы за пограничную систему: человеческий флот или таргоны. */
  battleSide?: 'human' | 'thargoids';
  /** Роль корабля в битве (линкор, истребитель, торговец, таргон). */
  battleRole?: 'capital' | 'fighter' | 'trader' | 'thargoid';
  /** Корабль из прибывшей на битву эскадры (отступает после окончания боя). */
  battleFleet?: boolean;
  /** Корабль пиратской группы нападения (одна группа за раз). */
  pirateGroup?: boolean;
  /** Пиратская матка — носитель рейдеров (приходит в систему и выпускает рейдеров). */
  pirateCarrier?: boolean;
  /** Рейдер, выпущенный пиратской маткой. */
  pirateRaider?: boolean;
  /** Сколько рейдеров должна выпустить матка (2–6). */
  raiderTotal?: number;
  /** Сколько рейдеров уже выпущено. */
  raidersLaunched?: number;
  /** Кадров до очередного выпуска рейдера. */
  raiderLaunchTimer?: number;
  /** Шахта на астероиде: добываемый ресурс и описание (название — в customTitle). */
  resource?: string;
  asteroidName?: string;
  customDescription?: string;
  /** Цель системы защиты шахты: -1 — игрок, >= 0 — слот корабля; undefined — не активна. */
  defenseTargetSlot?: number;
  defenseTargetRef?: SpaceObject | null;
  /** Таймер залпа и очередь турелей системы защиты. */
  defenseTimer?: number;
  defenseLaserIndex?: number;
  defenseWarned?: boolean;
}

export interface Explosion {
  pos: Vec3;
  age: number;
  duration: number;
  radius: number;
  maxRadius: number;
}

export interface LaserBeam {
  from: Vec3;
  to: Vec3;
  age: number;
  duration: number;
  color: [number, number, number];
  /** Визуальный тип луча: импульсный выстрел, непрерывный лучевой (2 с) или выстрел врага. */
  kind?: 'pulse' | 'beam' | 'enemy';
  /** Сторона борта для импульсного лазера: -1 слева, +1 справа, 0 по центру. */
  side?: number;
  /** Луч попал в цель (рисуется вспышка попадания). */
  impact?: boolean;
  /** Слот цели непрерывного луча (обновляется каждый кадр). */
  targetSlot?: number;
}

/** Осколок/искра, выбитая попаданием из цели: отлетает и исчезает. */
export interface HitFragment {
  pos: Vec3;
  vel: Vec3;
  age: number;
  duration: number;
  size: number;
  color: [number, number, number];
  /** Фаза формы и вращения осколка. */
  seed: number;
  spin: number;
}

/** Активный непрерывный луч игрока (лучевой/супер лазер, 2 секунды). */
export interface PlayerBeamState {
  beam: LaserBeam;
  framesLeft: number;
  tickTimer: number;
  power: number;
  targetSlot: number;
  /** Сам объект цели: защита от повторного использования слота другим кораблём. */
  targetRef: SpaceObject | null;
  /** Индекс точки турели/орудия, из которой выпущен луч; -1 — старый центральный вылет. */
  mountIndex: number;
}

export interface CelestialBody {
  pos: Vec3;
  radius: number;
  kind: 'sun' | 'planet';
  color: [number, number, number];
  /** Имя планеты по системе («Lave 1», «Lave 2», …) для карты и сигнализации. */
  name?: string;
  /** Семя процедурной планеты (биом, материки, вода) — своё у каждой системы. */
  seed?: number[];
  /** Климатическая зона дополнительной планеты по удалению от солнца. */
  biomeZone?: 'inner' | 'middle' | 'outer';
  /** Спектр, цвет и яркость звезды (для светила). */
  star?: StarInfo;
}

export interface PlayerState {
  pos: Vec3;
  basis: Basis;
  // Управление в 8.8 (как InputMotion): слова со знаком для рыскания/тангажа, скорость без знака
  inputYaw: number; // знак в бите 15, модуль в битах 14..0 (1/256)
  inputPitch: number;
  inputSpeed: number;
  flightYaw: number; // -15..15
  flightPitch: number;
  flightSpeed: number; // 0..31
  /** Текущая тяга двигателя 0..2 (для пламени сопел: 1 — разгон, 2 — форсаж). */
  thrustAccel: number;
  energy: [number, number, number, number]; // банки 1..4, 0..160
  frontShield: number;
  rearShield: number;
  laserHeat: number;
  /** Следующий борт импульсного лазера: -1 слева, +1 справа (для моделей без hardpoints). */
  laserSide: number;
  /** Индекс следующей точки турели/орудия (hardpoints) для выстрела игрока. */
  laserMountIndex: number;
  damageFront: number;
  damageRear: number;
  energyDrain: number;
  cloakActive: boolean;
  ecmTimer: number;
  dead: boolean;
  deadTimer: number;
  aimState: 0 | 1 | 2;
  missileTarget: number; // слот цели или 0
  stationZone: boolean;
  jumpFrames: number;
  jumpTarget: SeedRef | null;
  /** Индекс планеты назначения в системе прибытия (0 — главная планета). */
  jumpPlanetIndex: number;
  jumpGalactic: boolean;
  controlsLocked: boolean;
  tunnelPhase: number; // 0 нет, 1 старт, 2 посадка, 3 гиперпрыжок
  tunnelFrames: number;
  fuelScoopTimer: number;
  lastDamageMessage: string;
  /** Активен ли J-режим (удерживается J и условия выполнены). */
  jActive: boolean;
  /** Эффект входа/выхода из гиперперехода или J-режима. */
  warpFx: WarpFx | null;
}

export type SeedRef = number[];

export interface FlightMessage {
  text: string;
  frames: number;
  color?: string;
}

export type Overlay =
  | null
  | 'status'
  | 'cargo'
  | 'market'
  | 'equipment'
  | 'chart'
  | 'localChart'
  | 'info'
  | 'pause'
  | 'controls'
  | 'systemMap'
  | 'save'
  | 'jumpPlanet'
  | 'systemPlanets';

export type GameMode = 'title' | 'flight' | 'station' | 'gameover';

/** Предложение поучаствовать в битве за пограничную систему (окно в полёте). */
export interface BattleOffer {
  key: string;
  seed: number[];
  name: string;
  x: number;
  y: number;
  title: string;
  text: string;
}

/** Данные поездки на войну: исходная система и битва, куда доставил транспорт. */
export interface BattleTrip {
  originSeed: number[];
  originName: string;
  originPos: Vec3;
  originBasis: Basis;
  originFlightSpeed: number;
  originInputSpeed: number;
  originFlightYaw: number;
  originFlightPitch: number;
  originTargetSeed: number[] | null;
  originTargetName: string;
  originTargetDistance: number;
  originTargetX: number;
  originTargetY: number;
  battleKey: string;
  battleSeed: number[];
  battleName: string;
}

/** Кинематографическая переброска военным транспортом (туда или обратно). */
export interface CutsceneState {
  purpose: 'battleOut' | 'battleBack';
  stage: 'pickup' | 'delivery';
  timer: number;
  transport: SpaceObject;
  shipStowed: boolean;
  basePos: Vec3;
  baseBasis: Basis;
  hoverPos: Vec3;
  startPos: Vec3;
  warpFired: boolean;
  battleName: string;
  originName: string;
}

/** Фазы активной битвы: бой → уничтожение базы → сбор истребителей → уход флота. */
export type BattlePhase = 'fight' | 'base' | 'collect' | 'depart';

export interface BattleFlow {
  key: string;
  phase: BattlePhase;
  timer: number;
  humanCapitalsTotal: number;
  totalFighters: number;
  collectedFighters: number;
}

export type SystemMapObjectKind = 'station' | 'planet' | 'miningAsteroid' | 'jobAsteroid';

/** Объект на тактической карте системы (стационарные ориентиры). */
export interface SystemMapObject {
  id: string;
  kind: SystemMapObjectKind;
  title: string;
  pos: Vec3;
  radius: number;
  color: string;
  /** Описание объекта (например, шахта: астероид и добываемый ресурс). */
  description?: string;
  /** Добываемый ресурс (для шахт на астероидах). */
  resource?: string;
}

/** Предложение стыковки с шахтой на астероиде (модальное окно в полёте). */
export interface MineDockOffer {
  asteroidIndex: number;
  mineName: string;
  asteroidName: string;
  resource: string;
}

/** Состояние автоматической стыковки с шахтой (кораблём управляет её компьютер). */
export interface MineDockState {
  asteroidIndex: number;
  elapsed: number;
  duration: number;
  startPos: Vec3;
  startBasis: Basis;
  outDir: Vec3;
  approachPoint: Vec3;
  dockPoint: Vec3;
}

/** Строка тактического экрана: тип корабля, сколько осталось, цвет фракции. */
export interface BattleTacticalRow {
  type: string;
  count: number;
  color: string;
  faction: FactionId;
}

/** Сторона тактического экрана боя за планету. */
export interface BattleTacticalSide {
  side: 'human' | 'thargoids';
  title: string;
  color: string;
  total: number;
  rows: BattleTacticalRow[];
}

/** Сводка тактического экрана в бою за планету (тип, количество, цвета фракций). */
export interface BattleTacticalSummary {
  planetName: string;
  phase: BattlePhase;
  human: BattleTacticalSide;
  thargoids: BattleTacticalSide;
}

export interface InputFrame {
  // аналоговые оси -1..1 (клавиатура/геймпад/тач уже сведены)
  yaw: number;
  pitch: number;
  accelerate: number; // 0..1
  brake: number; // 0..1
  fire: boolean;
  // однократные команды
  view?: number;
  target?: boolean;
  launchMissile?: boolean;
  disarmMissile?: boolean;
  ecm?: boolean;
  energyBomb?: boolean;
  escapePod?: boolean;
  autoDock?: boolean;
  cloak?: boolean;
  jump?: boolean;
  galacticJump?: boolean;
  fastTravel?: boolean;
  toggleOverlay?: Overlay | 'togglePause';
  setOverlay?: Overlay;
  closeOverlay?: boolean;
  pauseToggle?: boolean;
  pauseKey?: string;
  menuConfirm?: boolean;
  menuCancel?: boolean;
  menuUp?: boolean;
  menuDown?: boolean;
  menuLeft?: boolean;
  menuRight?: boolean;
  menuChar?: string;
  menuEnter?: boolean;
}

export interface DockedMenuState {
  tab: 'main' | 'market' | 'equipment' | 'jobs' | 'equipmentLaser';
  selected: number;
  quantityText: string;
  message: string;
  messageFrames: number;
  laserType: number;
  direction: number;
  marketSide: 'buy' | 'sell';
}

export interface ChartState {
  cursorX: number;
  cursorY: number;
  selectedSeed: number[] | null;
  selectedName: string;
  selectedFuel: number;
  selectedX: number;
  selectedY: number;
  selectedProps?: SystemProperties;
  searchText: string;
  showInfo: boolean;
  centerX: number;
  centerY: number;
  scale: number;
}

export interface SaveData {
  version: 1;
  commander: Commander;
  galaxy: number;
  targetSeed: number[] | null;
  targetName: string;
  docked: boolean;
  missionPhase?: number;
  missionDestSeed?: number[] | null;
  missionDestName?: string;
  /** Уничтоженные таргонские базы (ключи систем) — глобальное событие. */
  destroyedThargoidBases?: string[];
  /** Состояние войны с таргонами (захваты систем, текущая битва, таймер). */
  war?: WarState;
  /** Активная переброска на битву (чтобы сохранить возврат после боя). */
  battleTrip?: BattleTrip;
  /** Активное станционное задание и выполненные задания (по id). */
  activeJob?: ActiveJob | null;
  completedJobIds?: string[];
  /** Контракт шахты на перевозку добытого ресурса. */
  mineDelivery?: MineDeliveryOffer | null;
  /** Стыковка с шахтой: индекс астероида (если игрок в ангаре шахты). */
  dockedMineIndex?: number | null;
}

// Масштаб поступательного движения мира: 0.5 — скорость полёта вдвое ниже оригинальной,
// чтобы корабли и противники не проскакивали кадр незамеченными.
export const FLIGHT_SPEED_SCALE = 0.5;

/** Индексы видов камеры (клавиши 1..5). */
export const VIEW_FRONT = 0;
export const VIEW_REAR = 1;
export const VIEW_LEFT = 2;
export const VIEW_RIGHT = 3;
export const VIEW_THIRD_PERSON = 4;
export const VIEW_COUNT = 5;
/** Третье лицо: камера сверху и сзади корабля игрока. */
export const THIRD_PERSON_BACK = 5.5;
export const THIRD_PERSON_UP = 2.2;
/** Точка впереди корабля, на которую смотрит камера (чтобы корабль был виден выше центра). */
export const THIRD_PERSON_LOOK_AHEAD = 4;
/** Модель корабля игрока (Cobra Mk III). */
export const PLAYER_SHIP_MODEL_ID = 9;

/** Импульсный лазер: длительность видимого луча (кадров) и точки вылета левого/правого ствола. */
export const PULSE_LASER_DURATION = 9;
export const PULSE_MOUNT_OFFSET = 0.10;
export const PULSE_MOUNT_DOWN = 0.045;
export const PULSE_MUZZLE_FORWARD = 0.6;
/** Лучевой лазер: длительность непрерывного луча 2 секунды (120 кадров при 60 Гц). */
export const BEAM_LASER_DURATION = 120;
/** Лучевой лазер: период и мощность тиков урона непрерывного луча. */
export const BEAM_LASER_TICK_FRAMES = 12;
export const BEAM_LASER_TICK_POWER = 15;
export const SUPER_BEAM_TICK_POWER = 25;
export const BEAM_LASER_RANGE = 30;

/** Радиус охранной зоны станции: в ней противники не нападают, а нарушителя встречает полиция. */
export const STATION_ZONE_RADIUS = 15;

/** Слоты объектов: 0 — станция/база, 1..MAX_SHIP_SLOTS — корабли/груз, MISSILE_SLOT — ракеты игрока. */
export const MAX_SHIP_SLOTS = 63;
export const MISSILE_SLOT = 64;
export const OBJECT_SLOT_COUNT = 65;

/** Радиус, в котором вокруг станции идёт гражданский трафик (прилёт/вылет). */
export const STATION_TRAFFIC_RADIUS = 55;
/** Модель полицейского крейсера (сгенерирована, id 23). */
export const POLICE_CRUISER_MODEL_ID = 23;
/** Модель пиратской матки — носителя рейдеров (сгенерирована, id 29). */
export const PIRATE_CARRIER_MODEL_ID = 29;
/** Сколько рейдеров выпускает пиратская матка (2–6). */
export const PIRATE_RAIDER_MIN = 2;
export const PIRATE_RAIDER_MAX = 6;
/** Задержка перед первым выпуском рейдера (кадры), интервал и разброс между рейдерами. */
export const PIRATE_CARRIER_FIRST_LAUNCH = 60;
export const PIRATE_CARRIER_LAUNCH_INTERVAL = 45;
export const PIRATE_CARRIER_LAUNCH_JITTER = 20;
/** Удаление, на котором пиратская матка появляется перед игроком. */
export const PIRATE_CARRIER_ARRIVAL_MIN = 16;
export const PIRATE_CARRIER_ARRIVAL_MAX = 26;
/** Модель большого астероида с шахтой (сгенерирована, id 28). */
export const MINING_ASTEROID_MODEL_ID = 28;
/** Количество астероидов с шахтой в системе. */
export const MINING_ASTEROID_COUNT_MIN = 3;
export const MINING_ASTEROID_COUNT_MAX = 6;
/** Удаление астероидов с шахтой от планеты (мировые единицы). */
export const MINING_ASTEROID_MIN_DISTANCE = 1200;
export const MINING_ASTEROID_MAX_DISTANCE = 3000;
/** Названия астероидов (шахта получает название по имени астероида). */
export const MINING_ASTEROID_NAMES: readonly string[] = [
  'Церера', 'Веста', 'Паллада', 'Юнона', 'Гигея', 'Давида', 'Европа', 'Кибела',
  'Ирида', 'Флора', 'Метида', 'Психея', 'Ида', 'Гаспра', 'Эрос', 'Апофис',
  'Астрея', 'Геба', 'Фетида', 'Мелета',
];
/** Виды ресурсов, которые добывают шахты (в системе у каждой шахты свой). */
export const MINING_RESOURCES: readonly string[] = [
  'Минералы', 'Золото', 'Платина', 'Драгоценные камни', 'Сплавы',
  'Радиоактивные материалы', 'Промышленное оборудование',
];
/** Система защиты шахты: радиус действия, интервал, урон и доворот турелей. */
export const MINE_DEFENSE_RANGE = 60;
export const MINE_DEFENSE_FIRE_INTERVAL = 14;
export const MINE_DEFENSE_LASER_DAMAGE = 8;
export const MINE_DEFENSE_TURRET_TURN = 0.08;
/** Радиус, в котором пират/вражеский корабль нападает на шахту. */
export const MINE_PIRATE_ATTACK_RANGE = 44;
/** Дистанция, с которой шахта предлагает стыковку (и отпускает после отказа). */
export const MINE_DOCK_PROMPT_RANGE = 6;
export const MINE_DOCK_RELEASE_RANGE = 10;
/** Длительность автоматической стыковки с шахтой (кадры). */
export const MINE_AUTODOCK_FRAMES = 104;
/** Окно прогноза угрозы столкновения (кадры) и период сигнала тревоги. */
export const COLLISION_ALARM_FRAMES = 120;
export const COLLISION_ALARM_SFX_INTERVAL = 26;
/** Шаг J-двигателя за кадр (мировые единицы) и зазор вокруг шахтного астероида. */
export const J_DRIVE_STEP = 32;
export const J_MINING_CLEARANCE = 2.5;
/** Радиус присутствия астероида с шахтой: в нём он блокирует J-двигатель
 *  так же, как корабль в сцене (совпадает с дальностью сканера). */
export const J_MINING_BLOCK_RANGE = 64;
/** Удаление корабля игрока от планеты после гиперпрыжка (как у астероидов). */
export const HYPER_ARRIVAL_MIN_DISTANCE = MINING_ASTEROID_MIN_DISTANCE;
export const HYPER_ARRIVAL_MAX_DISTANCE = MINING_ASTEROID_MAX_DISTANCE;
/** Входящий гражданский корабль выходит из гиперпрыжка на таком же удалении от
 *  станции, как и игрок после гиперпрыжка (1200–3000), а не рядом со станцией. */
export const TRAFFIC_JUMP_IN_MIN_DISTANCE = HYPER_ARRIVAL_MIN_DISTANCE;
export const TRAFFIC_JUMP_IN_MAX_DISTANCE = HYPER_ARRIVAL_MAX_DISTANCE;
/** Максимальная скорость далёкого захода входящего трафика (единицы скорости корабля)
 *  и прирост целевой скорости на единицу оставшейся дистанции до порта. */
export const TRAFFIC_APPROACH_MAX_SPEED = 220;
export const TRAFFIC_APPROACH_SPEED_GAIN = 1.5;
/** Планетарная система: всего планет (включая главную) и орбитальные параметры остальных. */
export const PLANET_COUNT_MIN = 2;
export const PLANET_COUNT_MAX = 5;
/** Удаление дополнительных планет от солнца (мировые единицы): минимум втрое
 *  дальше самых дальних шахт (3 × 3000 = 9000), за границами пояса шахт. */
export const PLANET_ORBIT_MIN_RADIUS = MINING_ASTEROID_MAX_DISTANCE * 3;
export const PLANET_ORBIT_MAX_RADIUS = 18000;
/** Минимальная разница расстояний до солнца между планетами. */
export const PLANET_ORBIT_MIN_GAP = 400;
/** Геометрическое отношение соседних орбит (как в реальных системах: промежутки
 *  между планетами растут наружу): от 1.15 до 1.5 (с учётом PLANET_ORBIT_MAX_RADIUS). */
export const PLANET_ORBIT_RATIO_MIN = 1.15;
export const PLANET_ORBIT_RATIO_MAX = 1.5;
/** Золотой угол распределения долгот планет вокруг солнца (равномерный разброс). */
export const PLANET_GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
/** Планеты не появляются ближе этого к станции/точке старта (начало координат). */
export const PLANET_ORIGIN_CLEARANCE = 90;
/** Минимальный зазор между поверхностями планет (и между планетой и солнцем). */
export const PLANET_SURFACE_GAP = 20;
/** Имя планеты системы: «<Система> 1» — главная (обитаемая), далее по номеру. */
export function planetName(systemName: string, index: number): string {
  return `${systemName} ${index + 1}`;
}
/** Модель военного транспорта (сгенерирована, id 24). */
export const MILITARY_TRANSPORT_MODEL_ID = 24;
/** Линейный корабль Империи (модель 25). */
export const IMPERIAL_BATTLESHIP_MODEL_ID = 25;
/** Имперский истребитель (модель 26). */
export const IMPERIAL_FIGHTER_MODEL_ID = 26;
/** Таргонский линкор (модель 27). */
export const THARGOID_CAPITAL_MODEL_ID = 27;
/** Доля урона, проходящая по корпусам таргонов вне битвы (таргоны крепче). */
export const THARGOID_DAMAGE_ARMOR = 0.65;
/** Состав имперской эскадры в битве за пограничную систему. */
export const BATTLE_CAPITAL_MIN = 2;
export const BATTLE_CAPITAL_MAX = 4;
export const BATTLE_FIGHTER_MIN = 10;
export const BATTLE_FIGHTER_MAX = 15;
export const BATTLE_TRADER_MIN = 1;
export const BATTLE_TRADER_MAX = 5;
/** Баланс крепости кораблей в битве: доля входящего урона по ролям. */
export const BATTLE_ARMOR = {
  humanCapital: 0.5,
  thargoidCapital: 0.5,
  humanFighter: 0.4,
  humanTrader: 0.55,
  thargoidRegular: 0.9,
} as const;
/** Удаление эскадры людей от станции/таргонской базы. */
export const BATTLE_HUMAN_ANCHOR_DIST = 140;
/** Удаление эскадры таргонов от базы (дальше эскадры людей по линии боя). */
export const BATTLE_THARGOID_ANCHOR_DIST = 330;
/** Удаление игрока от базы при высадке военным транспортом. */
export const BATTLE_ARRIVAL_DIST = 110;
/** Разброс эскадры вокруг якоря и минимальные интервалы между кораблями. */
export const BATTLE_FLEET_SPREAD = 60;
export const BATTLE_CAPITAL_SPACING = 45;
export const BATTLE_FIGHTER_SEPARATION = 18;
export const BATTLE_MIN_SEPARATION = 18;
/** Дальность и скорости боя. */
export const BATTLE_CAPITAL_RANGE = 260;
export const BATTLE_CAPITAL_SPEED = 0;
export const BATTLE_FIGHTER_RANGE = 55;
export const BATTLE_FIGHTER_ENGAGE = 65;
export const BATTLE_PASS_OFFSET = 16;
/** Ускорение истребителей при сборе в ангарах и предел времени сбора. */
export const BATTLE_COLLECT_SPEED_MULT = 4;
export const BATTLE_COLLECT_TIMEOUT = 1500;
/** Кадры кат-сцены: подлёт транспорта к кораблю игрока. */
export const CUTSCENE_APPROACH_FRAMES = 80;
/** Кадры кат-сцены: погрузка корабля игрока в транспорт. */
export const CUTSCENE_LOAD_FRAMES = 45;
/** Кадры кат-сцены: высадка корабля игрока из транспорта. */
export const CUTSCENE_RELEASE_FRAMES = 35;
/** Кадры кат-сцены: отлёт/прыжок транспорта. */
export const CUTSCENE_DEPART_FRAMES = 55;
/** Удаление центра полицейского крейсера от станции (мировые единицы). */
export const POLICE_CRUISER_DISTANCE = 48;
/** Пределы «видимости» крейсера: бой с нарушителем идёт, пока он в этом радиусе. */
export const CRUISER_VISIBILITY_RANGE = 100;
/** Охранная зона полицейского крейсера вокруг станции: покрывает его стоянку и радиус видимости.
 *  Пираты в ней не появляются. */
export const CRUISER_GUARD_RADIUS = POLICE_CRUISER_DISTANCE + CRUISER_VISIBILITY_RANGE;
/** Размер тройки полицейских кораблей, выпускаемой крейсером. */
export const CRUISER_SQUAD_SIZE = 3;
/** Служебный номер цели «полицейский крейсер» для прицела/попаданий игрока. */
export const CRUISER_TARGET_SLOT = -2;
/** Базовый служебный номер для стационарных объектов (slot = -1000 - индекс). */
export const STATIONARY_SLOT_BASE = -1000;
export function stationaryTargetSlot(index: number): number {
  return STATIONARY_SLOT_BASE - index;
}
export function stationaryIndexFromSlot(slot: number): number {
  return slot <= STATIONARY_SLOT_BASE ? STATIONARY_SLOT_BASE - slot : -1;
}
/** Дистанция, с которой крейсер открывает огонь по приблизившемуся игроку
 *  (почти расстояние столкновения с корпусом). */
export const CRUISER_CLOSE_RANGE = 6.5;
/** Дистанция, в пределах которой крейсер стреляет по пиратам и таргонам. */
export const CRUISER_ENEMY_RANGE = 28;
/** Интервал между выстрелами лазеров крейсера (кадры, базовая величина). */
export const CRUISER_FIRE_INTERVAL = 9;
/** Урон одного попадания лазера крейсера. */
export const CRUISER_LASER_DAMAGE = 8;
/** Скорость доворота турелей крейсера за кадр (радианы). */
export const CRUISER_TURRET_TURN = 0.07;
/** Длина ствола турели в мировых единицах (от оси вращения до дула). */
export const CRUISER_TURRET_LENGTH = 0.5;
/** Сколько кадров после атаки станция считается атакованной (не выпускает трафик). */
export const STATION_ATTACK_COOLDOWN = 600;
/** Угловая скорость вращения станции вокруг оси стыковки, рад/с (≈1 оборот за 25 с). */
export const STATION_SPIN_RATE = 0.25;
/** Длительность анимации выхода корабля из станции. */
export const TRAFFIC_LAUNCH_FRAMES = 30;
/** Длительность анимации захода корабля в станцию. */
export const TRAFFIC_DOCK_FRAMES = 26;

/** Точка входа в шлюз (порт) отстоит от центра станции по оси стыковки на радиус + этот зазор. */
export const STATION_PORT_OFFSET = 0.35;
/** Дистанция точки выравнивания перед портом (по оси стыковки). */
export const STATION_GATE_DISTANCE = 6;
/** Зазор от корпуса станции при облёте (радиус маршрутной точки). */
export const STATION_APPROACH_CLEARANCE = 2.5;

/** Точка входа в шлюз (центр передней грани по оси стыковки). */
export function stationPortPoint(stationPos: Vec3, axis: Vec3, radius: number): Vec3 {
  return {
    x: stationPos.x + axis.x * (radius + STATION_PORT_OFFSET),
    y: stationPos.y + axis.y * (radius + STATION_PORT_OFFSET),
    z: stationPos.z + axis.z * (radius + STATION_PORT_OFFSET),
  };
}

/** Точка выравнивания перед шлюзом: на оси стыковки перед портом. */
export function stationGatePoint(stationPos: Vec3, axis: Vec3, radius: number): Vec3 {
  const port = stationPortPoint(stationPos, axis, radius);
  return {
    x: port.x + axis.x * STATION_GATE_DISTANCE,
    y: port.y + axis.y * STATION_GATE_DISTANCE,
    z: port.z + axis.z * STATION_GATE_DISTANCE,
  };
}

/** Расстояние от точки p до отрезка [a, b]. */
export function pointSegmentDistance(p: Vec3, a: Vec3, b: Vec3): number {
  const ab = sub(b, a);
  const ap = sub(p, a);
  const denom = dot(ab, ab);
  const t = denom > 1e-12 ? Math.max(0, Math.min(1, dot(ap, ab) / denom)) : 0;
  const closest = { x: a.x + ab.x * t, y: a.y + ab.y * t, z: a.z + ab.z * t };
  return len(sub(p, closest));
}

/**
 * Куда лететь входящему кораблю: напрямую к точке выравнивания перед шлюзом,
 * если путь не пересекает станцию, иначе — к боковой обходной точке.
 * Прямой отрезок до ворот должен проходить мимо корпуса станции с запасом.
 * Возвращает также признак `direct` (можно ли идти прямо к воротам).
 */
export function stationApproachTarget(
  stationPos: Vec3,
  axis: Vec3,
  radius: number,
  shipPos: Vec3,
  clearance = STATION_APPROACH_CLEARANCE,
): { target: Vec3; direct: boolean } {
  const gate = stationGatePoint(stationPos, axis, radius);
  const clearanceRadius = radius + 0.8;
  if (pointSegmentDistance(stationPos, shipPos, gate) >= clearanceRadius) {
    return { target: gate, direct: true };
  }
  // Корабль сбоку/сзади: идём в обходную точку сбоку от станции на его стороне.
  const rel = sub(shipPos, stationPos);
  const along = dot(rel, axis);
  let lateral = sub(rel, scale(axis, along));
  if (len(lateral) < 1e-3) {
    // Корабль точно на оси сзади — берём любое перпендикулярное направление.
    const up = Math.abs(axis.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
    const c = cross(axis, up);
    lateral = len(c) > 1e-3 ? norm(c) : { x: 1, y: 0, z: 0 };
  } else {
    lateral = norm(lateral);
  }
  const sideR = radius + clearance;
  const target = {
    x: stationPos.x + lateral.x * sideR,
    y: stationPos.y + lateral.y * sideR,
    z: stationPos.z + lateral.z * sideR,
  };
  return { target, direct: false };
}

/** Анимация выхода/входа из гиперперехода или J-режима. */
export interface JumpAnim {
  kind: 'hyper' | 'j';
  dir: 'in' | 'out';
  elapsed: number;
  duration: number;
}

/** Полноэкранный эффект входа/выхода игрока из гиперперехода или J-режима. */
export interface WarpFx {
  kind: 'hyper' | 'j';
  dir: 'in' | 'out';
  elapsed: number;
  duration: number;
}

export type TrafficStage = 'jumpin' | 'approach' | 'dock' | 'launch' | 'depart' | 'jumpout';

export interface StationTrafficConfig {
  /** Средний интервал попыток появления трафика, кадры. */
  interval: number;
  /** Максимум одновременно летающих кораблей у станции. */
  maxShips: number;
}

/** Чем богаче экономика планеты, тем больше и чаще трафик у её станции. */
export function stationTrafficConfig(economy: number): StationTrafficConfig {
  const wealth = economyWealth(economy);
  if (wealth >= 2) return { interval: 70, maxShips: 4 };
  if (wealth === 1) return { interval: 150, maxShips: 2 };
  return { interval: 280, maxShips: 1 };
}

/** Вероятность пиратской встречи за попытку появления в зависимости от
 * «рейтинга» планеты (правительства, 0 — анархия … 7 — корпорация):
 * чем ниже рейтинг, тем выше вероятность. Одна группа за раз, поэтому
 * значения подобраны так, чтобы встреча была редкой (раз в минуты полёта).
 * Понижены втрое от исходных 0.15, 0.11, 0.08, 0.055, 0.035, 0.02, 0.01, 0.005. */
export const PIRATE_CHANCE_BY_GOVERNMENT: readonly number[] = [
  0.05, 0.0367, 0.0267, 0.0183, 0.0117, 0.0067, 0.0033, 0.0017,
];
export function pirateEncounterChance(government: number): number {
  const g = Math.max(0, Math.min(7, Math.floor(government) & 7));
  return PIRATE_CHANCE_BY_GOVERNMENT[g] ?? 0;
}

/** Энергия особого астероида задания (урон лазера/ракет). */
export const JOB_ASTEROID_ENERGY = 90;

const TUNNEL_LAUNCH_FRAMES = 47;
const TUNNEL_DOCK_FRAMES = 47;
const JUMP_COUNTDOWN_FRAMES = 180;

/** Детерминированный 32-битный ГПСЧ (mulberry32) планетарной системы.
 *  Отдельный поток от солнца, главной планеты и шахт, чтобы не сдвигать их генерацию. */
function planetRng(seed: number[]): () => number {
  let h = 2166136261 ^ 0x706c616e; // salt "plan"
  for (const b of seed) {
    h ^= b & 0xff;
    h = Math.imul(h, 16777619) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b) >>> 0;
  h ^= h >>> 16;
  let t = h >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}


/** Все тела системы по её семени: солнце, главная планета и дополнительные планеты
 *  на орбитах. Чистая детерминированная функция — используется и при размещении
 *  системы, и для предпросмотра планет цели гиперпрыжка. */
function buildSystemCelestial(seed: number[]): CelestialBody[] {
  const h = (i: number) => (seed[i] * 2654435761) >>> 0;
  const dirFrom = (i: number): Vec3 => {
    const a = ((h(i) % 3600) / 3600) * Math.PI * 2;
    const b = (((h(i + 1) % 2000) / 2000) - 0.5) * Math.PI * 0.7;
    return norm(v3(Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)));
  };
  const sunDir = dirFrom(1);
  const planetDir = dirFrom(3);
  const sunSeed = [
    seed[0] ^ 0x9e, seed[1] ^ 0x37, seed[2] ^ 0xc1,
    seed[3] ^ 0x5a, seed[4] ^ 0x6d, seed[5] ^ 0x83,
  ];
  const star = starFromSeed(sunSeed);
  const sun: CelestialBody = {
    pos: scale(sunDir, 180),
    radius: Math.round((22 + (seed[2] % 10)) * star.radiusScale),
    kind: 'sun',
    color: star.color,
    seed: sunSeed,
    star,
  };
  const systemName = prettySystemName(deriveSystemProperties(seed).name);
  const planet: CelestialBody = {
    pos: scale(planetDir, 70),
    radius: 10 + (seed[4] % 6),
    kind: 'planet',
    color: [0.35, 0.55, 0.9],
    name: planetName(systemName, 0),
    seed: [
      seed[0] ^ 0x3c, seed[1] ^ 0x91, seed[2] ^ 0x5e,
      seed[3] ^ 0x17, seed[4] ^ 0xa3, seed[5] ^ 0x2a,
    ],
  };
  if (sunDir.z < 0.1) sun.pos = scale(v3(0.4, -0.15, 1), 180);
  if (planetDir.z < 0.05) planet.pos = scale(v3(-0.45, 0.2, 1), 70);
  return [sun, planet, ...generateAdditionalPlanets(seed, sun, planet, systemName)];
}

/** Планета назначения гиперпрыжка (для окна выбора планеты в системе-цели). */
export interface JumpPlanetOption {
  /** Индекс планеты в системе (0 — главная, обитаемая). */
  index: number;
  name: string;
  /** Удаление от солнца (мировые единицы). */
  orbit: number;
  radius: number;
  /** Климатическая зона дополнительной планеты по удалению от солнца. */
  biomeZone?: 'inner' | 'middle' | 'outer';
  /** Семя планеты для детерминированного описания биома. */
  seed: number[];
  /** Главная планета системы (якорь станции и шахт). */
  primary: boolean;
}

/** Дополнительные планеты системы на орбитах вокруг солнца (всего 2–5 планет).
 *  Планеты лежат в одной орбитальной плоскости с главной планетой, идут по
 *  порядку удаления от солнца, соседние орбиты отличаются в ratio раз
 *  (геометрическая прогрессия: промежутки растут наружу), долготы распределены
 *  золотым углом. Детерминировано семенем системы; главная планета не меняется. */
function generateAdditionalPlanets(seed: number[], sun: CelestialBody, primary: CelestialBody, systemName: string): CelestialBody[] {
  const rng = planetRng(seed);
  const total = PLANET_COUNT_MIN + Math.floor(rng() * (PLANET_COUNT_MAX - PLANET_COUNT_MIN + 1));
  const extraCount = total - 1;
  // Дополнительные планеты — за поясом шахт: удаление от главной планеты
  // не меньше PLANET_ORBIT_MIN_RADIUS (втрое дальше шахт).
  const primaryOrbit = len(sub(primary.pos, sun.pos));
  const minOrbit = Math.max(
    PLANET_ORBIT_MIN_RADIUS,
    sun.radius * 2 + PLANET_SURFACE_GAP,
    primaryOrbit + PLANET_ORBIT_MIN_RADIUS,
  );
  const maxOrbit = Math.max(
    minOrbit + PLANET_ORBIT_MIN_GAP * Math.max(1, extraCount),
    PLANET_ORBIT_MAX_RADIUS,
  );
  // Геометрическая прогрессия орбит: отношение ratio подбирается от семени
  // и ограничено так, чтобы самая дальняя планета уложилась в maxOrbit.
  const maxRatio = extraCount > 1 ? Math.pow(maxOrbit / minOrbit, 1 / (extraCount - 1)) : PLANET_ORBIT_RATIO_MAX;
  const minRatio = Math.max(PLANET_ORBIT_RATIO_MIN, 1 + PLANET_ORBIT_MIN_GAP / minOrbit);
  const upperRatio = Math.max(minRatio, Math.min(PLANET_ORBIT_RATIO_MAX, maxRatio));
  const ratio = minRatio + rng() * (upperRatio - minRatio);
  // Орбитальная плоскость системы: через солнце и главную планету.
  const u = norm(sub(primary.pos, sun.pos));
  let v = cross(v3(0, 1, 0), u);
  if (len(v) < 1e-3) v = cross(v3(1, 0, 0), u);
  if (len(v) < 1e-3) v = v3(0, 0, 1);
  v = norm(v);
  // Долготы: случайная фаза, далее золотой угол с небольшим дрожанием.
  let angle = rng() * Math.PI * 2;
  const planets: CelestialBody[] = [];
  for (let i = 0; i < extraCount; i++) {
    // Одна дополнительная планета — внешняя; при нескольких — зоны от внутренних к внешним.
    const t = extraCount > 1 ? i / (extraCount - 1) : 1;
    const orbit = minOrbit * Math.pow(ratio, i);
    const biomeZone: 'inner' | 'middle' | 'outer' = t < 0.34 ? 'inner' : t < 0.7 ? 'middle' : 'outer';
    // Размеры: внутренние — небольшие каменные, средние — землеподобные,
    // внешние — крупные, в т.ч. газовые гиганты.
    const radius = biomeZone === 'inner'
      ? Math.round(6 + rng() * 3)
      : biomeZone === 'middle'
        ? Math.round(10 + rng() * 4)
        : Math.round(15 + rng() * 7);
    const dir = add(scale(u, Math.cos(angle)), scale(v, Math.sin(angle)));
    const pos = add(sun.pos, scale(dir, orbit));
    angle += PLANET_GOLDEN_ANGLE + (rng() - 0.5) * 0.5;
    const planetSeed: number[] = [];
    for (let k = 0; k < 6; k++) planetSeed.push(Math.floor(rng() * 256));
    planets.push({
      pos,
      radius,
      kind: 'planet',
      color: [0.35, 0.55, 0.9],
      name: planetName(systemName, i + 1),
      seed: planetSeed,
      biomeZone,
    });
  }
  return planets;
}

export class Game {
  mode: GameMode = 'title';
  overlay: Overlay = null;
  commander: Commander = createCommander();
  galaxyIndex = 0;
  galaxySeed: SeedRef = [...INITIAL_GALAXY_SEED];
  currentSystem!: SystemProperties;
  currentName = 'Lave';
  targetSeed: SeedRef | null = null;
  targetName = '';
  targetDistance = 0;
  targetX = 0;
  targetY = 0;
  /** Выбранная планета в окне выбора планеты для гиперпрыжка. */
  jumpSelectIndex = 0;
  /** Откуда открыто окно выбора планеты: из карты (вернёмся на карту) или из полёта. */
  jumpSelectFromChart: 'chart' | 'localChart' | null = null;
  /** Окно «Планеты системы» (клик по системе на карте I/O): семя и имя системы, откуда открыто. */
  systemPlanetsSeed: number[] | null = null;
  systemPlanetsName = '';
  systemPlanetsFromChart: 'chart' | 'localChart' | null = null;

  player: PlayerState = this.createPlayer();
  objects: Array<SpaceObject | null> = new Array(OBJECT_SLOT_COUNT).fill(null);
  explosions: Explosion[] = [];
  beams: LaserBeam[] = [];
  /** Осколки попаданий (визуальный эффект, не расходует боевой RNG). */
  fragments: HitFragment[] = [];
  /** Активный непрерывный луч игрока (лучевой лазер, 2 с). */
  playerBeam: PlayerBeamState | null = null;
  celestial: CelestialBody[] = [];
  market: MarketPrices = { prices: [], stock: [], fuelPrice: 0 };
  rng = new CombatRng(0x1337);
  /** Отдельный генератор для визуальных эффектов, чтобы не сдвигать боевые последовательности. */
  fxRng = new CombatRng(0x9e37);
  /** Отдельный равномерный ГПСЧ для вероятностей встреч (у боевого CombatRng короткий период). */
  private encounterRng = 0x2545f491;
  frame = 0;
  spawnCounter = 0;
  view = 0;
  messages: FlightMessage[] = [];
  modeMessage = '';
  docked: DockedMenuState = {
    tab: 'main', selected: 0, quantityText: '', message: '', messageFrames: 0,
    laserType: 0, direction: 0, marketSide: 'buy',
  };
  chart: ChartState = {
    cursorX: 0, cursorY: 0, selectedSeed: null, selectedName: '', selectedFuel: 0,
    selectedX: 0, selectedY: 0, searchText: '', showInfo: false, centerX: 128, centerY: 128, scale: 1.6,
  };
  // настройки управления (пауза)
  config = { brake: true, stop: false, invertYaw: false, invertPitch: false, sound: true, music: true };
  // Запросы к UI/звуку, выставляются ядром
  sfxEvents: string[] = [];
  lastFireView = 0;
  titleObject: SpaceObject | null = null;
  /** Полицейский крейсер-носитель у имперской станции (не входит в слоты objects). */
  policeCruiser: SpaceObject | null = null;
  /** Условно стационарные объекты системы (большие астероиды с шахтой). */
  stationaryObjects: SpaceObject[] = [];
  /** Выбранная на карте системы цель навигации (id объекта из getSystemMapObjects). */
  navTargetId: string | null = null;
  /** Выбранный на тактической карте объект (рисуется на HUD в рамочке). */
  selectedMapObjectId: string | null = null;
  /** Точка выхода игрока из гиперпрыжка в текущей системе (граница зоны появления пиратов). */
  jumpExitPos: Vec3 | null = null;
  /** Таймер «станция под атакой»: пока >0, гражданский трафик не вылетает со станции. */
  stationAttackTimer = 0;
  /** Боевой режим крейсера: нарушитель (-1 — игрок, >= 0 — слот корабля). */
  cruiserEngagedSlot: number | null = null;
  /** Ссылка на объект-нарушитель (защита от повторного использования слота). */
  cruiserEngagedRef: SpaceObject | null = null;
  /** Очередь из 4 лазеров крейсера (стреляют по очереди). */
  cruiserLaserIndex = 0;
  cruiserFireTimer = 0;
  cruiserWarned = false;
  /** Глобальная война с таргонами: уничтоженные таргонские базы (ключи систем). */
  destroyedThargoidBases: Set<string> = new Set();
  /** Состояние войны: захваты систем, текущая битва, таймер до следующей. */
  war: WarState = createWarState();
  private warBorderCache: BorderLine | null = null;
  private warBorderKey = '';
  gameoverReason = '';
  gameoverTimer = 0;
  dockedAtLaunch = true;
  jumpTunnelFrames = 0;
  hudMessage = '';
  hudMessageFrames = 0;
  currentMarketMessage = '';
  elapsed = 0;
  shipUpgrade = 0;
  // Подписи кораблей на экране (Alt / сенсорная кнопка)
  labelsVisible = false;
  // J-двигатель (быстрый перенос): чередующаяся фаза появления #55/#AA и флаг кадра для эффекта звёзд
  fastSpawnPhase = 0x55;
  fastTravelActive = false;
  // Гражданский трафик у станции
  stationTrafficTimer = 40;
  // Миссии
  missionPhase = 0; // фаза встречи миссии 2 (CLOAKING DEVICE)
  missionDestSeed: number[] | null = null;
  missionDestName = '';
  /** Активное станционное задание (одно за раз) и выполненные задания станций. */
  activeJob: ActiveJob | null = null;
  completedJobIds: Set<string> = new Set();
  pendingOffer: MissionOffer | null = null;
  /** Предложение стыковки с шахтой (полёт приостановлен до ответа). */
  mineDockOffer: MineDockOffer | null = null;
  /** Автоматическая стыковка с шахтой (управляет компьютер шахты). */
  mineDock: MineDockState | null = null;
  /** Индекс астероида, в ангаре которого находится игрок (mode === 'station'). */
  dockedMineIndex: number | null = null;
  /** Активный контракт шахты на перевозку добытого ресурса. */
  mineDelivery: MineDeliveryOffer | null = null;
  /** Направление выхода из шахты (из центра астероида к стороне стыковки). */
  mineDockOutDir: Vec3 | null = null;
  /** Шахта, от стыковки с которой отказались (не спрашивать, пока игрок рядом). */
  private mineOfferDeclined: number | null = null;
  /** Сигнализация угрозы столкновения (HUD + звук). */
  collisionAlarmActive = false;
  collisionAlarmLabel = '';
  collisionAlarmFrames = 0;
  private collisionAlarmSfxTimer = 0;
  /** Окно предложения участия в битве (показ в полёте, мир заморожен). */
  battleOffer: BattleOffer | null = null;
  /** Активная поездка на битву: куда вернуть игрока после боя. */
  battleTrip: BattleTrip | null = null;
  /** Кат-сцена переброски военным транспортом. */
  cutscene: CutsceneState | null = null;
  /** Итог битвы, который нужно показать после возвращения транспортом. */
  private pendingBattleResult: { text: string; color: string } | null = null;
  /** Ключ системы, для которой уже выставлены эскадры битвы. */
  private battleFleetKey: string | null = null;
  /** Текущий сценарий активной битвы (фазы боя, базы, сбора и ухода флота). */
  battleFlow: BattleFlow | null = null;
  /** Для теста: после первого вылета со станции запустить битву и предложение. */
  private firstLaunchBattleArmed = false;
  private firstLaunchBattleDone = false;

  constructor() {
    this.player = this.createPlayer();
    this.setupTitle();
  }

  createPlayer(): PlayerState {
    return {
      pos: v3(0, 0, 0),
      basis: identityBasis(),
      inputYaw: 0,
      inputPitch: 0,
      inputSpeed: 0x0c00,
      flightYaw: 0,
      flightPitch: 0,
      flightSpeed: 12,
      thrustAccel: 0,
      energy: [160, 160, 160, 160],
      frontShield: 160,
      rearShield: 160,
      laserHeat: 0,
      /** Следующий борт импульсного лазера: -1 слева, +1 справа (чередуется). */
      laserSide: -1,
      /** Следующая точка турели/орудия модели (hardpoints) для выстрела. */
      laserMountIndex: 0,
      damageFront: 0,
      damageRear: 0,
      energyDrain: 0,
      cloakActive: false,
      ecmTimer: 0,
      dead: false,
      deadTimer: 0,
      aimState: 0,
      missileTarget: 0,
      stationZone: false,
      jumpFrames: 0,
      jumpTarget: null,
      jumpPlanetIndex: 0,
      jumpGalactic: false,
      controlsLocked: false,
      tunnelPhase: 0,
      tunnelFrames: 0,
      fuelScoopTimer: 0,
      lastDamageMessage: '',
      jActive: false,
      warpFx: null,
    };
  }

  // ---------------------------------------------------------------- титул/старт
  setupTitle(): void {
    this.mode = 'title';
    this.overlay = null;
    this.objects = new Array(OBJECT_SLOT_COUNT).fill(null);
    this.policeCruiser = null;
    this.stationaryObjects = [];
    this.navTargetId = null;
    this.selectedMapObjectId = null;
    this.jumpExitPos = null;
    this.battleOffer = null;
    this.battleTrip = null;
    this.cutscene = null;
    this.pendingBattleResult = null;
    this.battleFleetKey = null;
    this.battleFlow = null;
    this.firstLaunchBattleArmed = false;
    this.firstLaunchBattleDone = false;
    this.stationAttackTimer = 0;
    this.cruiserEngagedSlot = null;
    this.cruiserEngagedRef = null;
    this.cruiserLaserIndex = 0;
    this.cruiserFireTimer = 0;
    this.cruiserWarned = false;
    this.mineDockOffer = null;
    this.mineDock = null;
    this.dockedMineIndex = null;
    this.mineDelivery = null;
    this.mineDockOutDir = null;
    this.mineOfferDeclined = null;
    this.collisionAlarmActive = false;
    this.collisionAlarmLabel = '';
    this.collisionAlarmFrames = 0;
    this.collisionAlarmSfxTimer = 0;
    this.activeJob = null;
    this.completedJobIds = new Set();
    this.explosions = [];
    this.beams = [];
    this.fragments = [];
    this.playerBeam = null;
    this.fxRng = new CombatRng(0x9e37);
    const basis = identityBasis();
    rotateBasis(basis, v3(0, 1, 0), 0.7);
    rotateBasis(basis, v3(1, 0, 0), 0.35);
    const titleModelId = getSelectedPlayerShipModelId();
    this.titleObject = {
      slot: -1,
      active: true,
      modelId: titleModelId,
      model: getModel(titleModelId),
      kind: 'ship',
      pos: v3(0.2, -0.1, 3.2),
      basis,
      speed: 0,
      acceleration: 0,
      energy: 150,
      maxEnergy: 150,
      flags: OBJ_ACTIVE_BIT,
      hostility: 0,
      target: 0,
      flags2: 0,
      cargoType: 0,
      laserTimer: 0,
      missileTargetSlot: -1,
      spinRate: 0.35,
      exploding: false,
      explodeTimer: 0,
      hitFlash: 0,
      radius: 0.5,
      faction: 'trade',
      launchCount: 0,
    };
  }

  newGame(_templateName?: string): void {
    this.destroyedThargoidBases = new Set();
    this.war = createWarState();
    this.battleOffer = null;
    this.battleTrip = null;
    this.cutscene = null;
    this.mineDockOffer = null;
    this.mineDock = null;
    this.dockedMineIndex = null;
    this.mineDelivery = null;
    this.mineDockOutDir = null;
    this.mineOfferDeclined = null;
    this.collisionAlarmActive = false;
    this.collisionAlarmLabel = '';
    this.collisionAlarmFrames = 0;
    this.collisionAlarmSfxTimer = 0;
    this.pendingBattleResult = null;
    this.battleFleetKey = null;
    this.battleFlow = null;
    this.firstLaunchBattleArmed = false;
    this.firstLaunchBattleDone = false;
    this.commander = createCommander();
    this.galaxyIndex = this.commander.galaxy;
    this.galaxySeed = [...this.commander.galaxySeed];
    this.targetSeed = null;
    const seed = [...this.commander.systemSeed];
    const props = deriveSystemProperties(seed);
    this.currentSystem = props;
    this.currentName = prettySystemName(props.name);
    this.targetSeed = [...seed];
    this.targetName = this.currentName;
    this.targetX = seed[3];
    this.targetY = seed[1];
    this.targetDistance = 0;
    this.commander.technology = props.technology;
    this.commander.government = props.government;
    this.commander.marketRandom = this.systemVariationByte(seed);
    this.market = generateMarket(
      props.economy, this.commander.marketRandom, this.commander.fuel, seed[0],
    );
    // ResetCommander сохраняет остатки рынка из шаблона
    if (this.commander.marketStock.length === 17) {
      this.market.stock = [...this.commander.marketStock];
    }
    this.applyMarketRestrictions();
    this.player = this.createPlayer();
    this.view = 0;
    this.messages = [];
    this.missionPhase = 0;
    this.missionDestSeed = null;
    this.missionDestName = '';
    this.pendingOffer = null;
    this.activeJob = null;
    this.completedJobIds = new Set();
    this.placeSystem(seed, true);
    this.mode = 'station';
    this.docked = {
      tab: 'main', selected: 0, quantityText: '', message: '', messageFrames: 0,
      laserType: 0, direction: 0, marketSide: 'buy',
    };
    this.pauseFlight();
    this.message(`ПРИБЫТИЕ: ${this.currentName.toUpperCase()}`);
    this.considerStationOffers();
  }

  private pauseFlight(): void {
    this.player.flightSpeed = 0;
    this.player.inputSpeed = 0;
    this.player.inputYaw = 0;
    this.player.inputPitch = 0;
    this.player.flightYaw = 0;
    this.player.flightPitch = 0;
  }

  loadSave(data: SaveData): void {
    this.commander = cloneCommander(data.commander);
    this.galaxyIndex = data.galaxy;
    this.galaxySeed = [...this.commander.galaxySeed];
    this.targetSeed = data.targetSeed ? [...data.targetSeed] : null;
    this.targetName = data.targetName;
    const seed = [...this.commander.systemSeed];
    const props = deriveSystemProperties(seed);
    this.currentSystem = props;
    this.currentName = prettySystemName(props.name);
    this.targetX = seed[3];
    this.targetY = seed[1];
    this.targetDistance = 0;
    this.commander.marketRandom = this.systemVariationByte(seed);
    this.market = generateMarket(props.economy, this.commander.marketRandom, this.commander.fuel, seed[0]);
    if (this.commander.marketStock.length === 17) this.market.stock = [...this.commander.marketStock];
    this.player = this.createPlayer();
    this.missionPhase = data.missionPhase ?? 0;
    this.missionDestSeed = data.missionDestSeed ? [...data.missionDestSeed] : null;
    this.missionDestName = data.missionDestName ?? '';
    this.activeJob = cloneActiveJob(data.activeJob);
    this.completedJobIds = new Set(data.completedJobIds ?? []);
    this.mineDelivery = cloneMineDelivery(data.mineDelivery ?? null);
    this.pendingOffer = null;
    this.mineDockOffer = null;
    this.mineDock = null;
    this.dockedMineIndex = null;
    this.mineDockOutDir = null;
    this.mineOfferDeclined = null;
    this.collisionAlarmActive = false;
    this.collisionAlarmLabel = '';
    this.collisionAlarmFrames = 0;
    this.collisionAlarmSfxTimer = 0;
    this.battleOffer = null;
    this.cutscene = null;
    this.pendingBattleResult = null;
    this.battleFleetKey = null;
    this.battleFlow = null;
    this.firstLaunchBattleArmed = false;
    this.firstLaunchBattleDone = true;
    this.battleTrip = data.battleTrip
      ? {
          ...data.battleTrip,
          originSeed: [...data.battleTrip.originSeed],
          originPos: { ...data.battleTrip.originPos },
          originBasis: cloneBasis(data.battleTrip.originBasis),
          originTargetSeed: data.battleTrip.originTargetSeed ? [...data.battleTrip.originTargetSeed] : null,
          battleSeed: [...data.battleTrip.battleSeed],
        }
      : null;
    this.destroyedThargoidBases = new Set(data.destroyedThargoidBases ?? []);
    this.war = data.war
      ? {
          ownership: { ...(data.war.ownership ?? {}) },
          battle: data.war.battle ? { ...data.war.battle, seed: [...data.war.battle.seed] } : null,
          nextBattleTimer: data.war.nextBattleTimer ?? WAR_BATTLE_INTERVAL_FRAMES,
          battlesFought: data.war.battlesFought ?? 0,
          lastBattleKey: data.war.lastBattleKey ?? null,
        }
      : createWarState();
    this.warBorderCache = null;
    this.warBorderKey = '';
    this.applyMarketRestrictions();
    const inThargoidZone = this.systemOwner(seed[3], seed[1]) === 'thargoids';
    if (data.docked && !inThargoidZone) {
      this.placeSystem(seed, true);
      const mineIdx = data.dockedMineIndex;
      if (mineIdx !== null && mineIdx !== undefined && this.stationaryObjects[mineIdx]) {
        this.dockedMineIndex = mineIdx;
        this.mode = 'station';
        this.pauseFlight();
      } else {
        this.mode = 'station';
        this.pauseFlight();
      }
    } else if (inThargoidZone) {
      // В зоне таргонов стыковки нет: загружаемся в полёт к базе/патрулю.
      this.placeSystem(seed, false);
      this.mode = 'flight';
      this.overlay = null;
      this.player.tunnelPhase = 0;
      this.player.controlsLocked = false;
      this.player.stationZone = false;
    } else {
      this.placeSystem(seed, true);
      this.mode = 'flight';
      this.launchFromStation(true);
    }
  }

  toSave(): SaveData {
    return {
      version: 1,
      commander: cloneCommander(this.commander),
      galaxy: this.galaxyIndex,
      targetSeed: this.targetSeed ? [...this.targetSeed] : null,
      targetName: this.targetName,
      docked: this.mode === 'station',
      missionPhase: this.missionPhase,
      missionDestSeed: this.missionDestSeed ? [...this.missionDestSeed] : null,
      missionDestName: this.missionDestName,
      destroyedThargoidBases: [...this.destroyedThargoidBases],
      war: {
        ownership: { ...this.war.ownership },
        battle: this.war.battle ? { ...this.war.battle, seed: [...this.war.battle.seed] } : null,
        nextBattleTimer: this.war.nextBattleTimer,
        battlesFought: this.war.battlesFought,
        lastBattleKey: this.war.lastBattleKey,
      },
      battleTrip: this.battleTrip
        ? {
            ...this.battleTrip,
            originSeed: [...this.battleTrip.originSeed],
            originPos: { ...this.battleTrip.originPos },
            originBasis: cloneBasis(this.battleTrip.originBasis),
            originTargetSeed: this.battleTrip.originTargetSeed ? [...this.battleTrip.originTargetSeed] : null,
            battleSeed: [...this.battleTrip.battleSeed],
          }
        : undefined,
      activeJob: cloneActiveJob(this.activeJob),
      completedJobIds: [...this.completedJobIds],
      mineDelivery: cloneMineDelivery(this.mineDelivery),
      dockedMineIndex: this.mode === 'station' ? this.dockedMineIndex : null,
    };
  }

  private systemVariationByte(seed: number[]): number {
    // Детерминированный байт вариации системы (аналог GetSystemVariationByte)
    let h = 0x37 ^ this.commander.marketRandom;
    for (let i = 0; i < 6; i++) {
      h = (h * 31 + seed[i] + i * 17) & 0xff;
    }
    h ^= seed[1];
    return h & 0xff;
  }

  /** Ломаная граница зон (по пограничным системам) для текущей галактики. */
  getWarBorder(): BorderLine {
    const key = this.galaxySeed.join(',');
    if (!this.warBorderCache || this.warBorderKey !== key) {
      this.warBorderCache = computeBorderLine(this.getGalaxySystems());
      this.warBorderKey = key;
    }
    return this.warBorderCache;
  }

  /** Текущий владелец точки карты (системы) с учётом битв и ломаной границы. */
  systemOwner(x: number, y: number): GalaxyZone {
    return ownerOf(x, y, this.getWarBorder(), this.war.ownership);
  }

  /** Зона точки карты (для интерфейса). */
  warZoneAt(x: number, y: number): GalaxyZone {
    return this.systemOwner(x, y);
  }

  /** Фракция-владелец системы по её координатам и правительству. */
  systemFactionAt(government: number, x: number, y: number): FactionId {
    return this.systemOwner(x, y) === 'thargoids' ? 'thargoids' : factionOfSystem(government);
  }

  /** Текущая система находится в зоне таргонов. */
  /** Текущая система — приграничная (на карте помечена оранжевым кольцом). */
  isCurrentBorderSystem(): boolean {
    const seed = this.commander.systemSeed;
    return isBorderSystem(seed[3], seed[1], this.getWarBorder());
  }

  isCurrentThargoidZone(): boolean {
    const seed = this.commander.systemSeed;
    return this.systemOwner(seed[3], seed[1]) === 'thargoids';
  }

  /** Система с данным семенем — в зоне таргонов. */
  isThargoidSystem(seed: number[]): boolean {
    return this.systemOwner(seed[3], seed[1]) === 'thargoids';
  }

  /** Фракция-владелец станции текущей системы. */
  stationFaction(): FactionId {
    // В особой системе таргонидов (миссия 3), в оккупированной зоне и в зоне
    // таргонов (глобальная война) — таргоны.
    if (this.commander.mission3 === 4 || this.currentWarRegion() === 'occupied') return 'thargoids';
    if (this.isCurrentThargoidZone()) return 'thargoids';
    return factionOfSystem(this.currentSystem.government);
  }

  /** Враждебна ли станция игроку: таргоны/оккупация, либо игрок — преступник у Империи. */
  private stationHostileToPlayer(): boolean {
    if (this.commander.mission3 === 4 || this.currentWarRegion() === 'occupied') return true;
    if (this.stationFaction() === 'thargoids') return true;
    return this.stationFaction() === 'empire' && this.commander.legalStatus >= CRIMINAL_LEGAL_STATUS;
  }

  /** Направление стоянки полицейского крейсера относительно станции (нормировано). */
  private policeCruiserDirection(station: SpaceObject): Vec3 {
    // Сбоку и впереди от станции, чуть выше плоскости докового коридора:
    // не перекрывает ось стыковки и виден после вылета.
    return norm(add(scale(station.basis.f, 0.84), add(scale(station.basis.r, 0.51), scale(station.basis.d, -0.18))));
  }

  /**
   * Полицейский крейсер-носитель: появляется рядом с не-пиратской (имперской)
   * станцией на удалении POLICE_CRUISER_DISTANCE. Из него вылетает полиция
   * при атаке базы; у пиратских и таргонидских станций крейсера нет.
   */
  private spawnPoliceCruiser(station: SpaceObject): void {
    this.policeCruiser = null;
    this.cruiserEngagedSlot = null;
    this.cruiserEngagedRef = null;
    this.cruiserLaserIndex = 0;
    this.cruiserFireTimer = 0;
    this.cruiserWarned = false;
    if (station.faction !== 'empire') return;
    const model = getModel(POLICE_CRUISER_MODEL_ID);
    const pos = add(station.pos, scale(this.policeCruiserDirection(station), POLICE_CRUISER_DISTANCE));
    const basis = cloneBasis(station.basis);
    const first = CAPTAIN_FIRST[this.rng.nextByte() % CAPTAIN_FIRST.length];
    const last = CAPTAIN_LAST[this.rng.nextByte() % CAPTAIN_LAST.length];
    const cruiser: SpaceObject = {
      slot: -1,
      active: true,
      modelId: POLICE_CRUISER_MODEL_ID,
      model,
      kind: 'ship',
      pos,
      basis,
      speed: 0,
      acceleration: 0,
      energy: 255,
      maxEnergy: 255,
      flags: OBJ_ACTIVE_BIT,
      hostility: 0,
      target: 0,
      flags2: 0,
      cargoType: 0,
      laserTimer: 99999,
      missileTargetSlot: -1,
      spinRate: 0,
      exploding: false,
      explodeTimer: 0,
      hitFlash: 0,
      radius: modelRadius(model),
      faction: 'empire',
      launchCount: 0,
      noDamage: true,
      captain: `командор ${first} ${last}`,
    };
    // Турели по умолчанию смотрят наружу от бортов.
    cruiser.turretDirs = (model.hardpoints ?? []).map((h) => norm({ x: h.x >= 0 ? 1 : -1, y: -0.25, z: 0 }));
    this.policeCruiser = cruiser;
  }

  /** Плавный доворот единичного вектора cur к desired не более чем на maxAngle. */
  private rotateVecToward(cur: Vec3, desired: Vec3, maxAngle: number): Vec3 {
    const c1 = norm(cur);
    const d1 = norm(desired);
    const cosA = Math.max(-1, Math.min(1, dot(c1, d1)));
    const angle = Math.acos(cosA);
    if (angle <= maxAngle || angle < 1e-5) return { ...d1 };
    const axis = cross(c1, d1);
    const al = len(axis);
    if (al < 1e-6) return { ...d1 };
    const k = scale(axis, 1 / al);
    const cos = Math.cos(maxAngle);
    const sin = Math.sin(maxAngle);
    const kv = cross(k, c1);
    const kd = dot(k, c1);
    return norm({
      x: c1.x * cos + kv.x * sin + k.x * kd * (1 - cos),
      y: c1.y * cos + kv.y * sin + k.y * kd * (1 - cos),
      z: c1.z * cos + kv.z * sin + k.z * kd * (1 - cos),
    });
  }

  /** Все планеты системы (первая — главная, обитаемая). */
  getPlanets(): CelestialBody[] {
    return this.celestial.filter((b) => b.kind === 'planet');
  }

  /** Главная планета системы: якорь шахт, гипервыхода, таргонской базы и заданий. */
  getPrimaryPlanet(): CelestialBody | null {
    return this.celestial.find((b) => b.kind === 'planet') ?? null;
  }

  /** Планеты системы по её семени для окна выбора планеты гиперпрыжка.
   *  Та же детерминированная генерация, что и в placeSystem, без изменения
   *  текущей системы. */
  getJumpPlanetOptions(seed: number[] | null = this.targetSeed): JumpPlanetOption[] {
    if (!seed) return [];
    const bodies = buildSystemCelestial(seed);
    const sun = bodies.find((b) => b.kind === 'sun');
    return bodies
      .filter((b) => b.kind === 'planet')
      .map((b, index) => ({
        index,
        name: b.name ?? planetName(this.targetName || 'Планета', index),
        orbit: sun ? len(sub(b.pos, sun.pos)) : 0,
        radius: b.radius,
        biomeZone: b.biomeZone,
        seed: [...(b.seed ?? [])],
        primary: index === 0,
      }));
  }

  /** Размещение системы: светила, станция, очистка объектов. */
  placeSystem(seed: number[], docked: boolean, options?: { battleArrival?: boolean }): void {
    this.objects = new Array(OBJECT_SLOT_COUNT).fill(null);
    this.explosions = [];
    this.beams = [];
    this.fragments = [];
    this.playerBeam = null;
    this.fxRng = new CombatRng(0x9e37);
    this.policeCruiser = null;
    this.stationaryObjects = [];
    this.navTargetId = null;
    this.selectedMapObjectId = null;
    this.jumpExitPos = null;
    this.mineDockOffer = null;
    this.mineDock = null;
    this.dockedMineIndex = null;
    this.mineDockOutDir = null;
    this.mineOfferDeclined = null;
    this.collisionAlarmActive = false;
    this.collisionAlarmLabel = '';
    this.collisionAlarmFrames = 0;
    this.collisionAlarmSfxTimer = 0;
    this.stationAttackTimer = 0;
    this.cruiserEngagedSlot = null;
    this.cruiserEngagedRef = null;
    this.cruiserLaserIndex = 0;
    this.cruiserFireTimer = 0;
    this.cruiserWarned = false;
    this.battleFleetKey = null;
    this.battleFlow = null;
    this.player.pos = v3(0, 0, 0);
    this.player.basis = identityBasis();
    this.player.energy = [160, 160, 160, 160];
    this.player.frontShield = 160;
    this.player.rearShield = 160;
    this.player.laserHeat = 0;
    this.player.laserSide = -1;
    this.player.laserMountIndex = 0;
    this.player.dead = false;
    this.player.deadTimer = 0;
    this.player.aimState = 0;
    this.player.missileTarget = 0;
    this.player.stationZone = false;
    this.player.jumpFrames = 0;
    this.player.jumpTarget = null;
    this.player.jumpPlanetIndex = 0;
    this.jumpSelectFromChart = null;
    this.systemPlanetsSeed = null;
    this.systemPlanetsName = '';
    this.systemPlanetsFromChart = null;
    this.player.tunnelPhase = 0;
    this.player.tunnelFrames = 0;
    this.player.ecmTimer = 0;
    this.player.cloakActive = false;
    this.player.damageFront = 0;
    this.player.damageRear = 0;
    this.player.energyDrain = 0;
    this.spawnCounter = 0; // 8-битный счётчик появления, как CombatState.SpawnCounter
    this.rng = new CombatRng((seed[0] << 8) ^ (seed[1] * 251) ^ (seed[3] * 97) ^ 0x5a5a);
    this.encounterRng = ((seed[0] * 0x9e3779b1) ^ (seed[1] * 0x85ebca6b) ^ (seed[2] * 0xc2b2ae35) ^ 0x2545f491) >>> 0;
    if (this.encounterRng === 0) this.encounterRng = 0x2545f491;
    this.stationTrafficTimer = 30 + (this.rng.nextByte() % 50);
    this.player.jActive = false;
    this.player.warpFx = null;

    // Светило, главная планета и дополнительные планеты на орбитах вокруг солнца.
    this.celestial = buildSystemCelestial(seed);
    const planet = this.celestial[1];

    // Станция или таргонская база (в зоне таргонов — война)
    const stationBasis: Basis = { r: v3(-1, 0, 0), d: v3(0, 1, 0), f: v3(0, 0, -1) };
    // немного наклоним станцию для выразительности
    rotateBasis(stationBasis, v3(0, 1, 0), 0.25);
    rotateBasis(stationBasis, v3(1, 0, 0), -0.12);
    const thargoidZone = this.systemOwner(seed[3], seed[1]) === 'thargoids';
    const actuallyDocked = docked && !thargoidZone;
    if (thargoidZone) {
      // В зоне таргонов: около планеты — таргонская база, вокруг неё патруль.
      // На базу нельзя сесть, но её можно уничтожить.
      const key = seed.join(',');
      if (!this.destroyedThargoidBases.has(key)) {
        const toOrigin = norm(scale(planet.pos, -1));
        let side = cross(toOrigin, v3(0, 1, 0));
        if (len(side) < 1e-3) side = v3(1, 0, 0);
        side = norm(side);
        const basePos = add(
          add(planet.pos, scale(toOrigin, planet.radius + 14)),
          scale(side, 5),
        );
        const baseBasis = identityBasis();
        steerBasisToward(baseBasis, toOrigin, Math.PI);
        orthonormalize(baseBasis);
        const base: SpaceObject = {
          slot: 0,
          active: true,
          modelId: 0,
          model: getModel(0),
          kind: 'station',
          pos: basePos,
          basis: baseBasis,
          speed: 0,
          acceleration: 0,
          energy: THARGOID_BASE_ENERGY,
          maxEnergy: THARGOID_BASE_ENERGY,
          flags: OBJ_ACTIVE_BIT,
          hostility: OBJ_HOSTILE_BIT,
          target: 0,
          flags2: F2_SPECIAL_BIT,
          cargoType: 0,
          laserTimer: 0,
          missileTargetSlot: -1,
          spinRate: STATION_SPIN_RATE,
          exploding: false,
          explodeTimer: 0,
          hitFlash: 0,
          radius: modelRadius(getModel(0)),
          faction: 'thargoids',
          launchCount: 0,
          noDamage: false,
          thargoidBase: true,
          customTitle: 'Таргонская база',
          captain: 'Улей таргонов',
        };
        this.objects[0] = base;
        this.spawnThargoidPatrol(base);
      }
    } else {
      const stationPos = actuallyDocked ? v3(0, 0, 1.1) : v3(1.5, -0.5, 4.6);
      const station: SpaceObject = {
        slot: 0,
        active: true,
        modelId: 0,
        model: getModel(0),
        kind: 'station',
        pos: stationPos,
        basis: stationBasis,
        speed: 0,
        acceleration: 0,
        energy: 240,
        maxEnergy: 240,
        flags: OBJ_ACTIVE_BIT,
        hostility: 0,
        target: 0,
        flags2: F2_SPECIAL_BIT,
        cargoType: 0,
        laserTimer: 0,
        missileTargetSlot: -1,
        spinRate: STATION_SPIN_RATE,
        exploding: false,
        explodeTimer: 0,
        hitFlash: 0,
        radius: modelRadius(getModel(0)),
        faction: this.stationFaction(),
        launchCount: 0,
        noDamage: true,
        captain: `Диспетчер «${this.currentName}»`,
      };
      if (this.stationHostileToPlayer()) {
        station.hostility |= OBJ_HOSTILE_BIT;
      }
      this.objects[0] = station;
      this.spawnPoliceCruiser(station);
    }
    this.generateStationaryAsteroids(seed);
    this.player.stationZone = actuallyDocked;
    this.player.flightSpeed = actuallyDocked ? 0 : 12;
    this.player.inputSpeed = actuallyDocked ? 0 : 0x0c00;

    // Прибытие военным транспортом к месту боя: высадка далеко от базы,
    // рядом с якорем имперской эскадры (эскадра подходит отдельно).
    if (options?.battleArrival) {
      const base = this.objects[0];
      const dir = norm(scale(planet.pos, -1));
      const basePos = base && base.active ? base.pos : v3(0, 0, 0);
      this.player.pos = add(basePos, scale(dir, BATTLE_ARRIVAL_DIST));
      // Разворачиваем корабль игрока к строю своего флота и противнику.
      const arrivalBasis = identityBasis();
      steerBasisToward(arrivalBasis, dir, Math.PI);
      orthonormalize(arrivalBasis);
      this.player.basis = arrivalBasis;
      this.player.stationZone = false;
    }
    // Если в этой системе сейчас идёт битва — выставляем эскадры обеих сторон.
    this.spawnBattleAttackersIfNeeded();
    // Задание «особый астероид»: при входе в целевую систему появляется цель.
    this.spawnJobAsteroidIfNeeded(seed);
  }

  /** Патруль таргонов вокруг базы: 3–10 кораблей, ходят по орбите до подхода игрока. */
  private spawnThargoidPatrol(base: SpaceObject): void {
    const span = THARGOID_PATROL_MAX - THARGOID_PATROL_MIN + 1;
    const count = THARGOID_PATROL_MIN + (this.rng.nextByte() % span);
    for (let i = 0; i < count; i++) {
      const slot = this.findFreeSlot();
      if (slot < 0) break;
      const r = this.rng.nextByte();
      const modelId = r < 90 ? 15 : (r < 170 ? 18 : 19); // Thargoid / Tharglet / Thargoid6
      const obj = this.spawnObject(slot, modelId, { faction: 'thargoids' });
      const angle = (i / count) * Math.PI * 2 + (this.rng.nextByte() / 255) * 0.4;
      const radius = 10 + (this.rng.nextByte() % 14);
      const height = ((this.rng.nextByte() / 255) - 0.5) * 6;
      obj.pos = add(base.pos, {
        x: Math.cos(angle) * radius,
        y: height,
        z: Math.sin(angle) * radius,
      });
      obj.basis = identityBasis();
      steerBasisToward(
        obj.basis,
        norm(v3(-Math.sin(angle), 0, Math.cos(angle))),
        Math.PI,
      );
      orthonormalize(obj.basis);
      obj.speed = 10;
      obj.hostility |= OBJ_HOSTILE_BIT;
      obj.laserTimer = 30 + (this.rng.nextByte() % 60);
      obj.patrol = {
        center: { ...base.pos },
        radius,
        angle,
        speed: 0.0025 + (this.rng.nextByte() / 255) * 0.0025,
        height,
      };
    }
  }

  // ------------------------------------------------------------- управление
  message(text: string, frames = 150, color?: string): void {
    this.messages = this.messages.filter((m) => m.text !== text);
    this.messages.push({ text, frames, color });
    if (this.messages.length > 5) this.messages.shift();
  }

  setHudMessage(text: string, frames = 120): void {
    this.hudMessage = text;
    this.hudMessageFrames = frames;
  }

  sfx(name: string): void {
    this.sfxEvents.push(name);
  }

  /** Получить накопленные звуковые события и очистить очередь. */
  drainSfx(): string[] {
    const out = this.sfxEvents;
    this.sfxEvents = [];
    return out;
  }

  // ------------------------------------------------------------- миссии
  private sameSeed(a: number[], b: number[]): boolean {
    return a.length === b.length && a.every((v, i) => v === b[i]);
  }

  /** Текущая область войны (первая галактика, Invasion >= 2). */
  currentWarRegion(): WarRegion {
    return warRegion(
      this.galaxyIndex,
      this.commander.invasion,
      this.commander.systemSeed[3],
      this.commander.systemSeed[1],
    );
  }

  isBaseSystem(seed: number[]): boolean {
    return this.sameSeed(seed, this.galaxySeed);
  }

  /** Ограничения рынка от миссий: живая колония и военная зона. */
  private applyMarketRestrictions(): void {
    const c = this.commander;
    const live = c.mineralLife > 0 && !(c.mineralLife & 0x80);
    if (live) {
      this.market.stock[12] = 0;
      if (c.marketStock) c.marketStock[12] = 0;
      this.market.prices[12] = 10000; // 1000 CR за тонну
    }
    const region = this.currentWarRegion();
    if (region === 'resisting' || region === 'occupied') {
      this.market.stock[1] = 0; // Textiles
      if (c.marketStock) c.marketStock[1] = 0;
      this.market.stock[10] = 0; // Firearms
      if (c.marketStock) c.marketStock[10] = 0;
    }
  }

  private pickMissionDestination(seed: number[], safeOnly: boolean): { seed: number[]; name: string } {
    const galaxy = generateGalaxy(this.galaxySeed);
    const curX = seed[3];
    const curY = seed[1];
    const fuel = Math.max(this.commander.fuel, 40);
    const candidates = galaxy.filter((sys) => {
      if (sys.x === curX && sys.y === curY) return false;
      const cost = fuelCostBetween(curX, curY, sys.x, sys.y);
      if (cost <= 0 || cost > fuel) return false;
      if (safeOnly) {
        const r = warRegion(this.galaxyIndex, this.commander.invasion, sys.x, sys.y);
        if (r === 'resisting' || r === 'occupied') return false;
      }
      return true;
    });
    if (candidates.length === 0) {
      const any = galaxy.find((sys) => !(sys.x === curX && sys.y === curY)) ?? galaxy[0];
      return { seed: [...any.seed], name: prettySystemName(any.name) };
    }
    const pick = candidates[this.rng.nextByte() % candidates.length];
    return { seed: [...pick.seed], name: prettySystemName(pick.name) };
  }

  private boardRefugees(evac: boolean): void {
    const c = this.commander;
    // Грузовое задание несовместимо с полной загрузкой беженцев — отменяем его.
    if (this.activeJob && this.activeJob.kind === 'cargo') {
      this.removeJobObjects();
      this.activeJob = null;
      this.message('ЗАДАНИЕ НА ПЕРЕВОЗКУ ГРУЗА ОТМЕНЕНО: ТРЮМ ЗАНЯТ БЕЖЕНЦАМИ', 200, '#ffd166');
    }
    // Ответ Y очищает 17 товаров и свободный тоннаж, затем занимает трюм
    for (let i = 0; i < 17; i++) c.cargo[i] = 0;
    c.freeCargo = 0;
    c.missionFlags |= MS_CARGO_BIT;
    if (!evac) {
      c.mission1 = 1;
      c.missionFlags |= MS_MARK1_BIT;
    }
    const dest = this.pickMissionDestination(c.systemSeed, evac);
    this.missionDestSeed = dest.seed;
    this.missionDestName = dest.name;
    this.message(MISSION_TEXT.mission1Boarded, 200, '#8ef');
    if (this.mode === 'station') {
      this.docked.message = `${evac ? 'ЭВАКУАЦИЯ' : 'БЕЖЕНЦЫ НА БОРТУ'}: ${dest.name.toUpperCase()}`;
      this.docked.messageFrames = 260;
    }
  }

  private deliverRefugees(): void {
    const c = this.commander;
    if (!(c.missionFlags & MS_CARGO_BIT)) return;
    const evac = !!(c.rankState & 0x80) && warTaskNumber(c.rankState) === 1;
    c.missionFlags &= ~MS_CARGO_BIT;
    c.freeCargo = cargoCapacity(c) - cargoUsed(c);
    if (evac) {
      c.missionFlags |= MS_MARK1_BIT;
      c.mission1 = 0;
      this.addCash(5000);
      this.message(`${MISSION_TEXT.mission7TaskDone} +500 CR`, 240, '#8f8');
      if (this.mode === 'station') {
        this.docked.message = `${MISSION_TEXT.mission7TaskDone} +500 CR`;
        this.docked.messageFrames = 300;
      }
      this.sfx('ok');
    } else {
      c.mission1 = 0;
      c.cargo[15] = (c.cargo[15] + 100) & 0xff; // 100 г драгоценных камней
      c.mineralLife = 0;
      this.message(MISSION_TEXT.mission1Delivered, 260, '#8f8');
      if (this.mode === 'station') {
        this.docked.message = MISSION_TEXT.mission1Delivered;
        this.docked.messageFrames = 320;
      }
      this.sfx('ok');
      if (!(c.missionFlags & MS_MARK2_BIT) && !(c.missionFlags & MS_CLOAK_BIT)) {
        c.missionFlags |= MS_MARK2_BIT;
        this.message('RIGHT ON COMMANDER!', 220, '#ffd166');
      }
    }
    this.missionDestSeed = null;
    this.missionDestName = '';
  }

  /** Вызывается после стыковки: доставка беженцев и предложения заданий. */
  private onDocked(): void {
    const c = this.commander;
    if (c.missionFlags & MS_CARGO_BIT) {
      const evac = !!(c.rankState & 0x80) && warTaskNumber(c.rankState) === 1;
      if (evac) {
        const region = this.currentWarRegion();
        if (region !== 'resisting' && region !== 'occupied') this.deliverRefugees();
      } else if (this.missionDestSeed && this.sameSeed(c.systemSeed, this.missionDestSeed)) {
        this.deliverRefugees();
      }
    }
    this.checkActiveJobOnDock();
    this.checkMineDeliveryOnDock();
    this.considerStationOffers();
  }

  // ------------------------------------------------------ станционные задания
  /** Доступные задания на текущей станции (без выполненных и активного). */
  getStationJobs(): StationJobOffer[] {
    const systems = this.getGalaxySystems()
      .filter((s) => this.systemOwner(s.x, s.y) !== 'thargoids')
      .map((s) => ({ seed: s.seed, name: s.name, x: s.x, y: s.y }));
    const offers = generateStationJobs({
      systemSeed: this.commander.systemSeed,
      galaxyIndex: this.galaxyIndex,
      currentName: this.currentName,
      systems,
    });
    return offers.filter((o) => !this.completedJobIds.has(o.id) && o.id !== this.activeJob?.id);
  }

  /** Сколько тонн трюма занято особым грузом активного задания. */
  jobCargoTons(): number {
    return this.activeJob && this.activeJob.kind === 'cargo' ? (this.activeJob.cargoTons ?? 0) : 0;
  }

  /** Взять задание со станции. Одно активное задание за раз. */
  acceptJob(jobId: string): { ok: boolean; message?: string; error?: string } {
    if (this.mode !== 'station') return { ok: false, error: 'Задания доступны только на станции' };
    if (this.activeJob) return { ok: false, error: 'Уже есть активное задание' };
    const offer = this.getStationJobs().find((j) => j.id === jobId);
    if (!offer) return { ok: false, error: 'Задание недоступно' };
    const c = this.commander;
    if (offer.kind === 'cargo') {
      const tons = offer.cargoTons ?? 0;
      if (c.freeCargo < tons) return { ok: false, error: `Не хватает места в трюме: нужно ${tons} т` };
      c.freeCargo -= tons;
    }
    const job: ActiveJob = {
      ...offer,
      originSeed: [...c.systemSeed],
      fragmentsCollected: 0,
      asteroidDestroyed: false,
    };
    this.activeJob = cloneActiveJob(job);
    const msg = offer.kind === 'cargo'
      ? `ЗАДАНИЕ ПРИНЯТО: доставить «${offer.cargoName}» в систему ${offer.destName}`
      : `ЗАДАНИЕ ПРИНЯТО: особый астероид в системе ${offer.targetName}`;
    this.message(msg, 200, '#8ef');
    this.sfx('ok');
    return { ok: true, message: msg };
  }

  /** Отменить активное задание (груз возвращается в трюм, цели убираются). */
  abandonJob(): { ok: boolean; message?: string; error?: string } {
    const job = this.activeJob;
    if (!job) return { ok: false, error: 'Нет активного задания' };
    if (job.kind === 'cargo') {
      const cap = cargoCapacity(this.commander);
      const maxFree = Math.max(0, cap - cargoUsed(this.commander));
      this.commander.freeCargo = Math.min(255, Math.min(maxFree, this.commander.freeCargo + (job.cargoTons ?? 0)));
    }
    this.removeJobObjects();
    this.activeJob = null;
    const msg = 'ЗАДАНИЕ ОТМЕНЕНО';
    this.message(msg, 140, '#ffd166');
    this.sfx('beep');
    return { ok: true, message: msg };
  }

  private removeJobObjects(): void {
    for (let i = 1; i < this.objects.length; i++) {
      const o = this.objects[i];
      if (o && (o.special === 'jobAsteroid' || o.special === 'jobFragment')) {
        o.active = false;
        this.objects[i] = null;
      }
    }
  }

  private completeActiveJob(): void {
    const job = this.activeJob;
    if (!job) return;
    if (job.kind === 'cargo') {
      const cap = cargoCapacity(this.commander);
      const maxFree = Math.max(0, cap - cargoUsed(this.commander));
      this.commander.freeCargo = Math.min(255, Math.min(maxFree, this.commander.freeCargo + (job.cargoTons ?? 0)));
    }
    this.addCash(job.reward);
    this.completedJobIds.add(job.id);
    this.activeJob = null;
    const msg = `ЗАДАНИЕ ВЫПОЛНЕНО: ${job.title} · +${formatCredits(job.reward)}`;
    this.message(msg, 280, '#8f8');
    if (this.mode === 'station') {
      this.docked.message = msg;
      this.docked.messageFrames = 320;
    }
    this.sfx('ok');
  }

  private checkActiveJobOnDock(): void {
    const job = this.activeJob;
    if (!job) return;
    const c = this.commander;
    if (job.kind === 'cargo') {
      if (job.destSeed && this.sameSeed(c.systemSeed, job.destSeed)) this.completeActiveJob();
      return;
    }
    if (job.kind === 'asteroid' && job.originSeed) {
      const need = job.fragmentsRequired ?? 0;
      const got = job.fragmentsCollected ?? 0;
      if (this.sameSeed(c.systemSeed, job.originSeed)) {
        if (got >= need) this.completeActiveJob();
        else if (got > 0) {
          const msg = `ОСКОЛКОВ НЕ ХВАТАЕТ: ${got} / ${need}`;
          this.docked.message = msg;
          this.docked.messageFrames = 240;
          this.message(msg, 180, '#ffd166');
        }
      } else if (got >= need) {
        const msg = `ДОСТАВЬТЕ ОСКОЛКИ НА СТАНЦИЮ «${job.originName.toUpperCase()}»`;
        this.docked.message = msg;
        this.docked.messageFrames = 240;
        this.message(msg, 180, '#ffd166');
      }
    }
  }

  /** Цель-подсказка для HUD: особый астероид или оставшиеся осколки в текущей системе. */
  getJobObjective(): { pos: Vec3; kind: 'asteroid' | 'fragments'; label: string; progress: string } | null {
    if (this.mode !== 'flight' || this.cutscene) return null;
    const job = this.activeJob;
    if (!job || job.kind !== 'asteroid' || !job.targetSeed) return null;
    if (!this.sameSeed(this.commander.systemSeed, job.targetSeed)) return null;
    const required = job.fragmentsRequired ?? 3;
    const collected = job.fragmentsCollected ?? 0;
    if (collected >= required) return null;
    for (const o of this.objects) {
      if (o && o.active && !o.exploding && o.special === 'jobAsteroid') {
        return { pos: o.pos, kind: 'asteroid', label: 'ОСОБЫЙ АСТЕРОИД', progress: '' };
      }
    }
    let best: SpaceObject | null = null;
    let bestD = Infinity;
    for (const o of this.objects) {
      if (!o || !o.active || o.exploding || o.special !== 'jobFragment') continue;
      const d = len(sub(o.pos, this.player.pos));
      if (d < bestD) {
        bestD = d;
        best = o;
      }
    }
    if (best) {
      return {
        pos: best.pos,
        kind: 'fragments',
        label: 'ОСКОЛКИ',
        progress: `${collected}/${required}`,
      };
    }
    return null;
  }

  /** Провалить активное задание (например, при галактическом прыжке): груз возвращается. */
  private failActiveJob(reason: string): void {
    const job = this.activeJob;
    if (!job) return;
    if (job.kind === 'cargo') {
      const cap = cargoCapacity(this.commander);
      const maxFree = Math.max(0, cap - cargoUsed(this.commander));
      this.commander.freeCargo = Math.min(255, Math.min(maxFree, this.commander.freeCargo + (job.cargoTons ?? 0)));
    }
    this.removeJobObjects();
    this.activeJob = null;
    this.message(`${reason}: ЗАДАНИЕ «${job.title}» АННУЛИРОВАНО`, 240, '#ffd166');
  }

  /** Сколько активных осколков задания сейчас в системе. */
  private activeJobFragmentCount(): number {
    let n = 0;
    for (const o of this.objects) {
      if (o && o.active && !o.exploding && o.special === 'jobFragment') n++;
    }
    return n;
  }

  /**
   * Поддержание объектов задания «особый астероид» в целевой системе:
   * появляется астероид (или оставшиеся осколки после его уничтожения) и
   * восстанавливаются пропавшие осколки (например, если слоты были заняты).
   */
  private spawnJobAsteroidIfNeeded(seed: number[] = this.commander.systemSeed): void {
    const job = this.activeJob;
    if (!job || job.kind !== 'asteroid' || !job.targetSeed) return;
    if (!this.sameSeed(seed, job.targetSeed)) return;
    const required = job.fragmentsRequired ?? 3;
    const collected = job.fragmentsCollected ?? 0;
    if (collected >= required) return;
    const center = jobAsteroidPosition(job);
    if (job.asteroidDestroyed) {
      const existing = this.activeJobFragmentCount();
      const need = Math.max(0, required - collected - existing);
      if (need <= 0) return;
      const spawned = this.spawnJobFragments(center, need);
      if (existing === 0 && spawned > 0) {
        this.message(`ОСКОЛКИ ОСОБОГО АСТЕРОИДА В СИСТЕМЕ: ${required - collected}`, 220, '#ffd166');
      }
      return;
    }
    for (const o of this.objects) {
      if (o && o.active && o.special === 'jobAsteroid') return;
    }
    const slot = this.findFreeSlot();
    if (slot < 0) return;
    const model = getModel(6);
    this.spawnObject(slot, 6, {
      kind: 'asteroid',
      pos: center,
      basis: identityBasis(),
      speed: 0,
      acceleration: 0,
      spinRate: 0.3,
      energy: JOB_ASTEROID_ENERGY,
      maxEnergy: JOB_ASTEROID_ENERGY,
      flags: OBJ_ACTIVE_BIT,
      hostility: 0,
      special: 'jobAsteroid',
      customTitle: 'Особый астероид',
      captain: '—',
      radius: modelRadius(model) * 1.5,
    });
    this.message(`ОСОБЫЙ АСТЕРОИД ОБНАРУЖЕН В СИСТЕМЕ ${this.currentName.toUpperCase()} — СЛЕДУЙТЕ ПО УКАЗАТЕЛЮ`, 260, '#ffd166');
    this.sfx('lock');
  }

  private spawnJobFragments(center: Vec3, count: number): number {
    let spawned = 0;
    for (let k = 0; k < count; k++) {
      const slot = this.findFreeSlot();
      if (slot < 0) break;
      const ang = (k / Math.max(1, count)) * Math.PI * 2 + 0.5;
      const r = 1.4 + (k % 2) * 0.8;
      const pos = add(center, v3(Math.cos(ang) * r, (k % 2 === 0 ? 0.3 : -0.25), Math.sin(ang) * r));
      const frag = this.spawnObject(slot, 5, {
        kind: 'cargo',
        pos,
        special: 'jobFragment',
        customTitle: 'Осколок особого астероида',
        flags: OBJ_ACTIVE_BIT | OBJ_LASER_BIT,
        flags2: F2_SCOOP_BIT,
        cargoType: 12,
        hostility: 0,
        speed: 2,
      });
      frag.basis = identityBasis();
      steerBasisToward(frag.basis, norm(sub(pos, center)), Math.PI);
      frag.speed = 2;
      spawned++;
    }
    return spawned;
  }

  private onJobAsteroidDestroyed(obj: SpaceObject): void {
    const job = this.activeJob;
    if (!job || job.kind !== 'asteroid') return;
    job.asteroidDestroyed = true;
    const required = job.fragmentsRequired ?? 3;
    const remaining = Math.max(1, required - (job.fragmentsCollected ?? 0));
    this.spawnJobFragments(obj.pos, remaining);
    this.message(`ОСОБЫЙ АСТЕРОИД УНИЧТОЖЕН! ПОДБЕРИТЕ ОСКОЛКИ: ${job.fragmentsCollected ?? 0}/${required}`, 260, '#8f8');
    this.sfx('ok');
  }

  /** Порядок предложений заданий на станции. */
  considerStationOffers(): void {
    if (this.pendingOffer || this.mode !== 'station') return;
    const c = this.commander;
    const region = this.currentWarRegion();

    // Военные задания в полосе сопротивления (миссия 7)
    if (c.invasion >= 2 && this.galaxyIndex === 0 && region === 'resisting' && !(c.missionFlags & MS_CARGO_BIT)) {
      if (!(c.rankState & 0x80) || warTaskNumber(c.rankState) === 0) {
        this.pendingOffer = {
          id: 'war-volunteer',
          title: MISSION_TEXT.mission7VolunteerTitle,
          text: MISSION_TEXT.mission7VolunteerOffer,
          acceptText: 'Вступить (Y)',
          declineText: 'Отказаться (N)',
        };
        return;
      }
      const task = warTaskNumber(c.rankState);
      const mark = 1 << (task - 1);
      if (task >= 1 && task <= 4 && (c.missionFlags & mark)) {
        this.advanceWarTask();
        return;
      }
    }

    // Старая миссия 1: беженцы — только в приграничных к зоне таргонов
    // системах (на карте они помечены оранжевым кольцом).
    if (
      c.mission1 === 0 &&
      !(c.missionFlags & MS_MARK1_BIT) &&
      !(c.missionFlags & MS_CARGO_BIT) &&
      region !== 'occupied' &&
      this.isCurrentBorderSystem()
    ) {
      this.pendingOffer = {
        id: 'mission1',
        title: MISSION_TEXT.mission1Title,
        text: MISSION_TEXT.mission1Offer,
        acceptText: 'Взять на борт (Y)',
        declineText: 'Отказаться (N)',
      };
      return;
    }

    // Старая миссия 3: предложение таргонидского задания
    if (c.mission3 === 1 && (c.missionFlags & MS_ACCEPT_BIT) === 0) {
      this.pendingOffer = {
        id: 'mission3',
        title: MISSION_TEXT.mission3Title,
        text: MISSION_TEXT.mission3Offer,
        acceptText: 'Принять (Y)',
        declineText: 'Отказаться (N)',
      };
      return;
    }

    // Миссия 6: Cobra Mk4 в системах на главной диагонали
    if (
      c.shipUpgrade === 0 &&
      c.cashHigh >= 256 &&
      isDiagonalSystem(c.systemSeed[3], c.systemSeed[1])
    ) {
      this.pendingOffer = {
        id: 'mission6',
        title: MISSION_TEXT.mission6Title,
        text: MISSION_TEXT.mission6Offer,
        acceptText: 'Купить (Y)',
        declineText: 'Отказаться (N)',
      };
      return;
    }
  }

  acceptOffer(): void {
    const offer = this.pendingOffer;
    if (!offer) return;
    this.pendingOffer = null;
    const c = this.commander;
    switch (offer.id) {
      case 'mission1':
        this.boardRefugees(false);
        this.sfx('ok');
        break;
      case 'mission3':
        c.mission3 = 3;
        c.missionFlags |= MS_ACCEPT_BIT;
        this.docked.message = MISSION_TEXT.mission3Accepted;
        this.docked.messageFrames = 320;
        this.message(MISSION_TEXT.mission3Accepted, 200, '#8ef');
        this.sfx('ok');
        break;
      case 'mission6':
        if (c.cashHigh >= 256 && c.shipUpgrade === 0) {
          c.cashHigh -= 256; // 256 000 кредитов через старший байт CashHigh
          c.shipUpgrade = 0xfd;
          this.docked.message = MISSION_TEXT.mission6Bought;
          this.docked.messageFrames = 320;
          this.message(MISSION_TEXT.mission6Bought, 220, '#8f8');
          this.sfx('buy');
        }
        break;
      case 'war-volunteer':
        this.enlistWar();
        break;
      default:
        break;
    }
  }

  declineOffer(): void {
    const offer = this.pendingOffer;
    if (!offer) return;
    this.pendingOffer = null;
    if (offer.id === 'mission3') {
      this.commander.mission3 = 0; // OfferThirdMission: другой ответ обнуляет этап
      this.docked.message = 'ЗАДАНИЕ ОТКЛОНЕНО';
      this.docked.messageFrames = 200;
    }
  }

  private enlistWar(): void {
    const c = this.commander;
    c.rankState = (c.rankState + 1) & 0xff; // INC RankState: #81 -> #82 (первый военный этап)
    this.docked.message = `${MISSION_TEXT.mission7Enlisted} ${MISSION_TEXT.mission7Task1}`;
    this.docked.messageFrames = 360;
    this.message(MISSION_TEXT.mission7Enlisted, 220, '#ffd166');
    this.sfx('ok');
    this.boardRefugees(true);
  }

  /** Повышение после выполненного военного этапа и выдача следующего. */
  private advanceWarTask(): void {
    const c = this.commander;
    const task = warTaskNumber(c.rankState);
    if (task >= 4) {
      c.rankState = (c.rankState + 1) & 0xff;
      c.invasion = 0;
      this.docked.message = MISSION_TEXT.mission7Complete;
      this.docked.messageFrames = 420;
      this.message(MISSION_TEXT.mission7Complete, 320, '#8f8');
      this.sfx('ok');
      return;
    }
    c.rankState = (c.rankState + 1) & 0xff;
    const next = warTaskNumber(c.rankState);
    const texts: Record<number, string> = {
      1: MISSION_TEXT.mission7Task1,
      2: MISSION_TEXT.mission7Task2,
      3: MISSION_TEXT.mission7Task3,
      4: MISSION_TEXT.mission7Task4,
    };
    const taskText = texts[next] ?? '';
    this.docked.message = `${MISSION_TEXT.mission7TaskDone} ${taskText}`;
    this.docked.messageFrames = 380;
    this.message(MISSION_TEXT.mission7TaskDone, 220, '#ffd166');
    this.sfx('ok');
  }

  /** Добавление рейтинга с обработкой переполнения (UpdateInvasionOnRatingOverflow). */
  private addRating(points: number): void {
    const c = this.commander;
    const total = c.rating + points;
    c.rating = total & 0xffff;
    if (total > 0xffff) {
      c.rankState = (c.rankState + 1) & 0xff;
      this.updateInvasionOnRatingOverflow();
    }
  }

  private updateInvasionOnRatingOverflow(): void {
    const c = this.commander;
    if (c.invasion & 0x80) {
      // активная война: чётный код уменьшается до нечётного
      if ((c.rankState & 1) === 0) c.rankState = (c.rankState - 1) & 0xff;
      return;
    }
    c.rankState &= ~RANK_RSV_BIT;
    if (c.mission1 || c.mission3) return;
    if (c.alienComputer === 0 && c.mineralLife === 0) {
      c.jumpFlags |= 0x80;
      return;
    }
    if (c.invasion === 0) {
      if (c.rankState < RANK_ELITE_MIN) {
        c.jumpFlags |= 0x80;
        return;
      }
      if ((c.rankState & c.jumpFlags) === 0) {
        c.jumpFlags |= 0x80;
        return;
      }
      c.missionFlags &= 0xd0; // MS_START_MASK
      c.rankState = RANK_START_CODE;
      c.invasion = RANK_START_CODE;
      this.message(MISSION_TEXT.mission7Start, 420, '#f88');
      this.sfx('bomb');
      return;
    }
    c.jumpFlags |= 0x80;
    if ((c.rankState & 1) === 0) c.rankState = (c.rankState - 1) & 0xff;
  }

  private spawnThargoids(count: number): void {
    for (let i = 0; i < count; i++) {
      const slot = this.findFreeSlot();
      if (slot < 0) return;
      const modelId = i % 3 === 2 ? 19 : 15;
      const obj = this.spawnObject(slot, modelId);
      obj.hostility |= OBJ_HOSTILE_BIT;
      obj.flags |= OBJ_ACTIVE_BIT;
      this.placeObjectInFront(obj, 9 + (this.rng.nextByte() % 12));
      obj.hostility |= OBJ_HOSTILE_BIT;
      this.beginJumpIn(obj);
    }
  }

  /** Миссия 2: особая встреча с кораблём, несущим CLOAKING DEVICE. */
  private maybeMissionEncounter(): boolean {
    const c = this.commander;
    if (
      (c.missionFlags & MS_MARK2_BIT) &&
      !(c.missionFlags & MS_CLOAK_BIT) &&
      this.missionPhase === 0
    ) {
      if (this.rng.nextByte() < 30) {
        const slot = this.findFreeSlot();
        if (slot < 0) return false;
        this.missionPhase = 1;
        const obj = this.spawnObject(slot, 13);
        obj.flags2 |= 0x40; // F2_MISSION_BIT
        obj.hostility |= OBJ_HOSTILE_BIT;
        this.placeObjectInFront(obj, 10 + (this.rng.nextByte() % 8));
        this.beginJumpIn(obj);
        // группа сопровождения 2..4 (Sidewinder / Adder) — пираты
        const count = 2 + (this.rng.nextByte() % 3);
        for (let i = 0; i < count; i++) {
          const s = this.findFreeSlot();
          if (s < 0) break;
          const o = this.spawnObject(s, 16 + (this.rng.nextByte() & 1), { faction: 'pirates' });
          this.placeObjectInFront(o, 10 + (this.rng.nextByte() % 10));
          this.beginJumpIn(o);
        }
        this.message(MISSION_TEXT.mission2Encounter, 240, '#ffd166');
        this.sfx('lock');
        return true;
      }
    }
    return false;
  }

  /** Миссия 7: таргониды в зоне войны (первая галактика). */
  private maybeWarSpawn(): boolean {
    if (this.commander.invasion < 2 || this.galaxyIndex !== 0) return false;
    const region = this.currentWarRegion();
    if (region !== 'resisting' && region !== 'occupied') return false;
    if (this.rng.nextByte() < 110) {
      this.spawnThargoids(2 + (this.rng.nextByte() % 3));
      return true;
    }
    return false;
  }

  /** События прибытия после гиперпрыжка: кормление колонии, особая система, секретная база. */
  private onJumpArrival(): void {
    const c = this.commander;
    // Кормление MINERAL LIFE при гиперпрыжке: 1 г драгоценных камней на тонну
    if (c.mineralLife > 0 && !(c.mineralLife & 0x80) && c.cargo[12] > 0) {
      const minerals = c.cargo[12];
      const gems = c.cargo[15];
      if (gems < minerals) {
        c.cargo[15] = (gems - minerals) & 0xff;
        c.mineralLife = c.cargo[15] === 0 ? 0xff : c.cargo[15];
        this.message(MISSION_TEXT.mission4Died, 260, '#f88');
      } else {
        c.cargo[15] = gems - minerals;
        this.message(MISSION_TEXT.mission4Fed, 220, '#8f8');
      }
    }
    // Миссия 3: прибытие в особую систему (семя совпадает с базовым семенем галактики)
    if (c.mission3 === 3 || c.mission3 === 4) {
      if (this.isBaseSystem(c.systemSeed)) {
        if (c.mission3 === 3) {
          c.mission3 = 4;
          this.message(MISSION_TEXT.mission3Special, 300, '#f88');
        }
        this.spawnThargoids(3);
        const st = this.objects[0];
        if (st) {
          st.faction = 'thargoids';
          st.hostility |= OBJ_HOSTILE_BIT;
        }
      } else if (c.mission3 === 4) {
        c.mission3 = 3;
      }
    }
    // Военное задание 7+4: секретная база (X=3, Y=92) в первой галактике
    if (
      (c.rankState & 0x80) &&
      warTaskNumber(c.rankState) === 4 &&
      this.galaxyIndex === 0 &&
      c.systemSeed[3] === 3 &&
      c.systemSeed[1] === 92
    ) {
      c.missionFlags |= MS_MARK4_BIT;
      this.spawnThargoids(2);
      const st = this.objects[0];
      if (st) {
        st.faction = 'thargoids';
        st.hostility |= OBJ_HOSTILE_BIT;
      }
      this.message(`${MISSION_TEXT.mission7TaskDone} ${MISSION_TEXT.mission7Task4}`, 260, '#ffd166');
    }
    // FinishArrival сбрасывает фазу встречи миссии 2
    this.missionPhase = 0;
    this.applyMarketRestrictions();
  }

  /** Реакция мира на уничтожение объекта (миссии 2, 3, 5, 7+3). */
  private onObjectDestroyed(obj: SpaceObject): void {
    const c = this.commander;
    // Миссия 2: корабль с устройством; после гибели появляется специальный контейнер
    if (obj.kind === 'ship' && (obj.flags2 & 0x40) && this.missionPhase === 1) {
      this.missionPhase = 2;
      this.message(MISSION_TEXT.mission2Container, 240, '#ffd166');
      const slot = this.findFreeSlot();
      if (slot >= 0) {
        const cont = this.spawnObject(slot, 4);
        cont.special = 'cloak';
        cont.kind = 'cargo';
        cont.flags2 = 0x40 | 0x02; // миссионный + подбираемый ковшом
        cont.flags = OBJ_ACTIVE_BIT;
        cont.hostility = 0;
        cont.target = 0;
        cont.speed = 10;
        cont.pos = add(obj.pos, v3(1, 0.4, -1));
        cont.basis = cloneBasis(this.player.basis);
        steerBasisToward(cont.basis, norm(sub(obj.pos, this.player.pos)), Math.PI);
      }
      return;
    }
    if (obj.special === 'cloak') {
      this.missionPhase = 0;
      this.message(MISSION_TEXT.mission2Lost, 200, '#f88');
      return;
    }
    const isThargoid = obj.kind === 'ship' && (obj.modelId === 15 || obj.modelId === 19);
    if (!isThargoid) return;
    // Миссия 5: счётчик ALIEN COMPUTER (+2 за таргонида, при нуле — контейнер)
    c.alienComputer = (c.alienComputer + 2) & 0xff;
    if (c.alienComputer === 0) {
      const slot = this.findFreeSlot();
      if (slot >= 0) {
        const cont = this.spawnObject(slot, 4);
        cont.special = 'alien';
        cont.kind = 'cargo';
        cont.flags2 = 0x04 | 0x02; // специальный контейнер
        cont.flags = OBJ_ACTIVE_BIT;
        cont.hostility = 0;
        cont.target = 0;
        cont.speed = 14;
        cont.pos = add(obj.pos, v3(-2, 1, -2));
        cont.basis = cloneBasis(this.player.basis);
        steerBasisToward(cont.basis, norm(sub(obj.pos, this.player.pos)), Math.PI);
        this.message(MISSION_TEXT.mission5Container, 240, '#ffd166');
      }
    }
    // Миссия 3: уничтожение таргонида в особой системе
    if (c.mission3 === 4 && this.isBaseSystem(c.systemSeed)) {
      c.mission3 = 0;
      c.rankState = (c.rankState + 1) & 0xff;
      c.missionFlags |= MS_MARK4_BIT;
      this.message(MISSION_TEXT.mission3Complete, 340, '#8f8');
      this.sfx('ok');
    }
    // Военное задание 7+3: таргонид в зоне боёв (оккупированной или сопротивляющейся системе)
    if (
      (c.rankState & 0x80) &&
      warTaskNumber(c.rankState) === 3 &&
      (this.currentWarRegion() === 'occupied' || this.currentWarRegion() === 'resisting')
    ) {
      c.missionFlags |= MS_MARK3_BIT;
      c.invasion = Math.max(2, c.invasion - 8);
      this.message(MISSION_TEXT.mission7TaskDone, 220, '#ffd166');
    }
  }

  /** Проверка колонизации MINERAL LIFE перед подбором минерала. */
  private tryColonizeMinerals(idx: number): void {
    if (idx !== 12) return;
    const c = this.commander;
    if (c.mineralLife !== 0) return; // поле уже занято; #FF запрещает повторное создание
    if (c.cargo[12] < 2) return; // после подбора будет не меньше трёх тонн
    const seed = c.systemSeed;
    if (!isDiagonalSystem(seed[3], seed[1])) return;
    const planet = this.getPrimaryPlanet();
    if (planet) {
      const d = len(sub(this.player.pos, planet.pos));
      if (d < 56) return; // PlanetDistanceHint: удаление от планеты не меньше 56
    }
    c.mineralLife = c.cargo[12] + 1;
    this.message(MISSION_TEXT.mission4Colony, 260, '#8f8');
    this.sfx('ok');
  }

  // ------------------------------------------------------------- торговля
  marketPrices(): number[] {
    return this.market.prices;
  }

  refreshMarket(): void {
    const seed = this.commander.systemSeed;
    this.commander.marketRandom = this.systemVariationByte(seed);
    this.market = generateMarket(
      this.currentSystem.economy,
      this.commander.marketRandom,
      this.commander.fuel,
      seed[0],
    );
    this.applyMarketRestrictions();
  }

  buy(goodIndex: number, qty: number): TradeResult {
    const res = buyCargo(this.commander, goodIndex, qty, this.market.prices);
    if (res.ok) {
      this.commander.marketStock = [...this.commander.marketStock];
      // синхронизируем остатки в рынке
      this.market.stock = this.commander.marketStock.length === 17 ? this.commander.marketStock : this.market.stock;
      this.sfx('trade');
    }
    return res;
  }

  sell(goodIndex: number, qty: number): TradeResult {
    const c = this.commander;
    const liveColony = isLiveColony(c);
    let prices = this.market.prices;
    if (goodIndex === 12 && liveColony) {
      if (qty < 3) return { ok: false, error: 'Живая колония продаётся партиями от 3 тонн' };
      prices = [...prices];
      prices[12] = 10000; // 1000 CR за тонну
    }
    const res = sellCargo(c, goodIndex, qty, prices);
    if (res.ok) {
      if (goodIndex === 12 && liveColony && c.cargo[12] < 3) {
        c.mineralLife = 0;
        this.message(MISSION_TEXT.mission4Died, 220, '#f88');
      }
      // Миссия 7+2: поставка продовольствия или оружия в полосу сопротивления
      if (
        (goodIndex === 0 || goodIndex === 10) &&
        c.invasion >= 2 &&
        (c.rankState & 0x80) &&
        warTaskNumber(c.rankState) === 2 &&
        this.currentWarRegion() === 'resisting'
      ) {
        c.missionFlags |= MS_MARK2_BIT;
        this.message(`${MISSION_TEXT.mission7TaskDone} ${MISSION_TEXT.mission7Task2}`, 220, '#ffd166');
      }
      this.sfx('trade');
    }
    return res;
  }

  buyEquipment(itemId: number, _direction?: number): { ok: boolean; error?: string; message?: string; needsDirection?: boolean; laserType?: number } {
    const res = purchaseEquipment(this.commander, itemId, this.market);
    if (res.ok) {
      this.sfx('buy');
      if (res.needsDirection) {
        this.docked.laserType = res.laserType ?? 0;
        this.docked.tab = 'equipmentLaser';
        this.docked.direction = 0;
        this.docked.message = 'Выберите направление: 0 перед, 1 зад, 2 лево, 3 право';
        this.docked.messageFrames = 300;
      } else {
        if (itemId === 1) {
          // цена топлива обнуляется при полном баке
          this.market.fuelPrice = 0;
        }
        this.docked.message = res.message;
        this.docked.messageFrames = 180;
        this.refreshMarketPricesOnly();
      }
    } else {
      this.sfx('error');
      this.docked.message = res.error ?? 'Ошибка';
      this.docked.messageFrames = 180;
    }
    return res;
  }

  private refreshMarketPricesOnly(): void {
    // Пересчёт цен/топлива без сброса остатков, которые меняются в торговле
    const oldStock = [...this.market.stock];
    this.market = generateMarket(
      this.currentSystem.economy,
      this.commander.marketRandom,
      this.commander.fuel,
      this.commander.systemSeed[0],
    );
    this.market.stock = oldStock;
    this.commander.marketStock = [...this.market.stock];
    this.applyMarketRestrictions();
  }

  confirmLaserDirection(dir: number): void {
    if (dir < 0 || dir > 3) return;
    const res = installLaser(this.commander, this.docked.laserType, dir);
    this.sfx(res.ok ? 'buy' : 'error');
    this.docked.message = res.ok ? (res.message ?? 'Установлено') : (res.error ?? 'Ошибка');
    this.docked.messageFrames = 240;
    this.docked.tab = 'equipment';
    this.refreshMarketPricesOnly();
  }

  equipmentList() {
    return equipmentAvailable(this.commander.technology);
  }

  equipmentPrice(itemId: number): number {
    return equipmentPrice(itemId, this.market);
  }

  // ------------------------------------------------------------- станция
  launchFromStation(silent = false): void {
    if (this.dockedMineIndex !== null) {
      this.launchFromMine(silent);
      return;
    }
    this.mineDockOffer = null;
    this.mineDock = null;
    this.mineDockOutDir = null;
    this.mineOfferDeclined = null;
    this.collisionAlarmActive = false;
    this.collisionAlarmLabel = '';
    this.collisionAlarmFrames = 0;
    this.collisionAlarmSfxTimer = 0;
    if (this.systemOwner(this.commander.systemSeed[3], this.commander.systemSeed[1]) === 'thargoids') {
      // В зоне таргонов станции нет — только база и патруль; стартуем в космосе.
      this.mode = 'flight';
      this.overlay = null;
      this.placeSystem([...this.commander.systemSeed], false);
      this.player.tunnelPhase = 0;
      this.player.controlsLocked = false;
      this.player.stationZone = false;
      if (!silent) {
        this.message('УДАЧНОГО ПОЛЁТА, КОМАНДОР!', 180, '#8ef');
        this.sfx('launch');
      }
      return;
    }
    this.mode = 'flight';
    this.overlay = null;
    this.player.tunnelPhase = 1;
    this.player.tunnelFrames = TUNNEL_LAUNCH_FRAMES;
    this.player.controlsLocked = true;
    // Для теста: первый обычный вылет со станции запускает битву и предложение участия.
    if (!silent && !this.firstLaunchBattleDone) this.firstLaunchBattleArmed = true;
    this.player.stationZone = true;
    this.player.basis = identityBasis();
    this.player.pos = v3(0, 0, 0);
    this.player.flightSpeed = 12;
    this.player.flightYaw = 0;
    this.player.flightPitch = 0;
    this.player.inputYaw = 0;
    this.player.inputPitch = 0;
    this.player.inputSpeed = 0x0c00;
    this.player.energy = [160, 160, 160, 160];
    this.player.frontShield = 160;
    this.player.rearShield = 160;
    this.player.laserHeat = 0;
    this.player.laserSide = -1;
    this.player.laserMountIndex = 0;
    this.player.dead = false;
    this.player.aimState = 0;
    this.player.cloakActive = false;
    this.player.ecmTimer = 0;
    this.player.energyDrain = 0;
    this.player.damageFront = 0;
    this.player.damageRear = 0;
    this.player.jumpFrames = 0;
    // Станция сзади (Z = -0.9375 для исходной станции, с учётом масштаба Coriolis)
    this.objects = new Array(OBJECT_SLOT_COUNT).fill(null);
    this.policeCruiser = null;
    this.stationAttackTimer = 0;
    this.cruiserEngagedSlot = null;
    this.cruiserEngagedRef = null;
    this.cruiserLaserIndex = 0;
    this.cruiserFireTimer = 0;
    this.cruiserWarned = false;
    const stationBasis = identityBasis();
    rotateBasis(stationBasis, v3(0, 1, 0), 0.25);
    rotateBasis(stationBasis, v3(1, 0, 0), -0.12);
    this.objects[0] = {
      slot: 0, active: true, modelId: 0, model: getModel(0), kind: 'station',
      pos: v3(0, 0, -0.9375 * CORIOLIS_SCALE), basis: stationBasis, speed: 0, acceleration: 0,
      energy: 240, maxEnergy: 240, flags: OBJ_ACTIVE_BIT, hostility: this.stationHostileToPlayer() ? OBJ_HOSTILE_BIT : 0, target: 0,
      flags2: F2_SPECIAL_BIT, cargoType: 0, laserTimer: 0, missileTargetSlot: -1,
      spinRate: STATION_SPIN_RATE, exploding: false, explodeTimer: 0, hitFlash: 0, radius: modelRadius(getModel(0)),
      faction: this.stationFaction(), launchCount: 0, noDamage: true,
      captain: `Диспетчер «${this.currentName}»`,
    };
    this.spawnPoliceCruiser(this.objects[0] as SpaceObject);
    this.stationaryObjects = [];
    this.navTargetId = null;
    this.selectedMapObjectId = null;
    this.jumpExitPos = null;
    this.generateStationaryAsteroids(this.commander.systemSeed);
    this.player.stationZone = true;
    this.player.jActive = false;
    this.player.warpFx = null;
    // после вылета трафик у станции появляется почти сразу
    this.stationTrafficTimer = 8 + (this.rng.nextByte() % 20);
    // Задание «особый астероид»: если цель в этой системе — появляется при взлёте.
    this.spawnJobAsteroidIfNeeded(this.commander.systemSeed);
    if (!silent) {
      this.message('УДАЧНОГО ПОЛЁТА, КОМАНДОР!', 180, '#8ef');
      this.sfx('launch');
    }
  }

  dockWithStation(): void {
    const st = this.objects[0];
    if (st && st.thargoidBase) {
      this.message('ТАРГОНСКАЯ БАЗА: СТЫКОВКА НЕВОЗМОЖНА', 120, '#f88');
      this.sfx('error');
      return;
    }
    this.cancelPlayerBeam();
    this.mode = 'flight';
    this.player.tunnelPhase = 2;
    this.player.tunnelFrames = TUNNEL_DOCK_FRAMES;
    this.player.controlsLocked = true;
    this.player.flightSpeed = 12;
    this.player.flightYaw = 0;
    this.player.flightPitch = 0;
    this.player.inputYaw = 0;
    this.player.inputPitch = 0;
    this.player.inputSpeed = 0x0c00;
    this.player.ecmTimer = 0;
    this.sfx('dock');
  }

  private finishDocking(): void {
    this.mode = 'station';
    this.overlay = null;
    this.dockedMineIndex = null;
    this.mineDockOffer = null;
    this.mineDock = null;
    this.player.tunnelPhase = 0;
    this.player.controlsLocked = false;
    this.pauseFlight();
    this.commander.systemSeed = [...this.commander.systemSeed];
    this.docked = {
      tab: 'main', selected: 0, quantityText: '', message: 'СТЫКОВКА ЗАВЕРШЕНА', messageFrames: 160,
      laserType: 0, direction: 0, marketSide: 'buy',
    };
    this.refreshMarketPricesOnly();
    this.sfx('docked');
    this.onDocked();
  }

  // ------------------------------------------------------------- система/карта
  openChart(): void {
    this.overlay = 'chart';
    this.chart.cursorX = this.commander.systemSeed[3];
    this.chart.cursorY = this.commander.systemSeed[1];
    this.chart.selectedSeed = this.targetSeed ? [...this.targetSeed] : null;
    this.chart.selectedName = this.targetName;
    this.chart.selectedFuel = this.targetDistance;
    this.chart.selectedX = this.targetX;
    this.chart.selectedY = this.targetY;
    this.selectNearestToCursor();
  }

  selectNearestToCursor(): void {
    const cur = seedCoords(this.commander.systemSeed);
    const res = findNearestSystem(
      this.galaxySeed, this.chart.cursorX, this.chart.cursorY, cur.x, cur.y,
    );
    this.chart.selectedSeed = [...res.seed];
    this.chart.selectedName = prettySystemName(res.props.name);
    this.chart.selectedFuel = res.fuel;
    this.chart.selectedX = res.seed[3];
    this.chart.selectedY = res.seed[1];
    this.chart.selectedProps = res.props;
  }

  /** Выбрать конкретную систему на карте (курсор на её координаты, свойства и расход топлива). */
  selectSystemOnChart(seed: number[]): void {
    const props = deriveSystemProperties(seed);
    const cur = seedCoords(this.commander.systemSeed);
    this.chart.cursorX = seed[3];
    this.chart.cursorY = seed[1];
    this.chart.selectedSeed = [...seed];
    this.chart.selectedName = prettySystemName(props.name);
    this.chart.selectedFuel = fuelCostBetween(cur.x, cur.y, seed[3], seed[1]);
    this.chart.selectedX = seed[3];
    this.chart.selectedY = seed[1];
    this.chart.selectedProps = props;
  }

  /** Открыть окно «Планеты системы» с карты галактики (I) или ближней карты (O).
   *  По умолчанию — выбранная на карте система; seed позволяет открыть по клику. */
  openSystemPlanets(seed?: number[] | null): boolean {
    if (this.overlay !== 'chart' && this.overlay !== 'localChart') return false;
    const from = this.overlay;
    const chosen = seed ? [...seed] : (this.chart.selectedSeed ? [...this.chart.selectedSeed] : null);
    if (!chosen) return false;
    this.selectSystemOnChart(chosen);
    this.systemPlanetsSeed = chosen;
    this.systemPlanetsName = this.chart.selectedName;
    this.systemPlanetsFromChart = from;
    this.overlay = 'systemPlanets';
    this.sfx('beep');
    return true;
  }

  /** Закрыть окно «Планеты системы» и вернуться на карту, откуда оно открыто. */
  closeSystemPlanets(): void {
    if (this.overlay !== 'systemPlanets') return;
    this.overlay = this.systemPlanetsFromChart ?? 'chart';
    this.systemPlanetsFromChart = null;
    this.systemPlanetsSeed = null;
    this.systemPlanetsName = '';
  }

  /** Список планет для окна «Планеты системы». */
  getSystemPlanetsWindow(): JumpPlanetOption[] {
    return this.getJumpPlanetOptions(this.systemPlanetsSeed ?? this.chart.selectedSeed);
  }

  setTargetFromChart(): void {
    if (!this.chart.selectedSeed) return;
    this.targetSeed = [...this.chart.selectedSeed];
    this.targetName = this.chart.selectedName;
    this.targetDistance = this.chart.selectedFuel;
    this.targetX = this.chart.selectedX;
    this.targetY = this.chart.selectedY;
    this.sfx('ok');
  }

  searchSystemByName(query: string): boolean {
    const q = query.trim().toUpperCase();
    if (!q) return false;
    for (let i = 0; i < 256; i++) {
      // перебор систем галактики
    }
    const systems = generateGalaxy(this.galaxySeed);
    const found = systems.find((s) => s.name.toUpperCase() === q);
    if (found) {
      this.chart.cursorX = found.x;
      this.chart.cursorY = found.y;
      this.chart.selectedSeed = [...found.seed];
      this.chart.selectedName = prettySystemName(found.name);
      this.chart.selectedX = found.x;
      this.chart.selectedY = found.y;
      const cur = seedCoords(this.commander.systemSeed);
      this.chart.selectedFuel = fuelCostBetween(cur.x, cur.y, found.x, found.y);
      return true;
    }
    // поиск по префиксу
    return false;
  }

  canJumpToTarget(): { ok: boolean; reason?: string; cost: number } {
    if (!this.targetSeed) return { ok: false, reason: 'Цель не выбрана', cost: 0 };
    const seed = this.commander.systemSeed;
    const cost = fuelCostBetween(seed[3], seed[1], this.targetSeed[3], this.targetSeed[1]);
    if (cost === 0) return { ok: false, reason: 'Вы уже в этой системе', cost };
    if (cost > this.commander.fuel) return { ok: false, reason: 'Недостаточно топлива', cost };
    return { ok: true, cost };
  }

  /** Открыть дополнительное окно выбора планеты в системе-цели гиперпрыжка.
   *  Доступно из полёта (H) и с карты галактики; при отмене возвращает на
   *  карту, если окно было открыто с неё, иначе — в полёт. */
  openJumpPlanetSelect(): boolean {
    if (this.mode !== 'flight' || this.player.tunnelPhase !== 0) return false;
    if (this.overlay && this.overlay !== 'chart' && this.overlay !== 'localChart') return false;
    const fromChart = this.overlay === 'chart' || this.overlay === 'localChart' ? this.overlay : null;
    const check = this.canJumpToTarget();
    if (!check.ok) {
      this.message(check.reason ?? 'ПРЫЖОК НЕВОЗМОЖЕН', 150, '#f88');
      this.sfx('error');
      return false;
    }
    if (this.player.jumpFrames > 0) return false;
    this.jumpSelectIndex = 0;
    this.jumpSelectFromChart = fromChart;
    this.overlay = 'jumpPlanet';
    this.sfx('beep');
    return true;
  }

  /** Закрыть окно выбора планеты без прыжка. */
  cancelJumpPlanetSelect(): void {
    if (this.overlay !== 'jumpPlanet') return;
    this.overlay = this.jumpSelectFromChart;
    this.jumpSelectFromChart = null;
  }

  /** Запустить гиперпрыжок к выбранной планете назначения (по умолчанию — главная). */
  startJump(planetIndex = 0): void {
    if (this.mode !== 'flight' || this.player.tunnelPhase !== 0) return;
    const check = this.canJumpToTarget();
    if (!check.ok) {
      this.message(check.reason ?? 'ПРЫЖОК НЕВОЗМОЖЕН', 150, '#f88');
      this.sfx('error');
      return;
    }
    if (this.player.jumpFrames > 0) return;
    this.cancelPlayerBeam();
    const planets = this.getJumpPlanetOptions(this.targetSeed);
    const idx = planets.length > 0
      ? Math.max(0, Math.min(planets.length - 1, Math.floor(planetIndex) || 0))
      : 0;
    this.player.jumpPlanetIndex = idx;
    this.player.jumpFrames = JUMP_COUNTDOWN_FRAMES;
    this.player.jumpTarget = [...this.targetSeed!];
    this.player.jumpGalactic = false;
    this.commander.fuel = Math.max(0, this.commander.fuel - check.cost);
    this.player.warpFx = { kind: 'hyper', dir: 'out', elapsed: 0, duration: 66 };
    if (this.overlay === 'jumpPlanet') this.overlay = null;
    this.jumpSelectFromChart = null;
    this.message('ГИПЕРПРЫЖОК...', 180, '#8ef');
    this.sfx('jump');
  }

  startGalacticJump(): void {
    if (this.mode !== 'flight' || this.player.tunnelPhase !== 0) return;
    if (!this.commander.galacticDrive) {
      this.message('ГАЛАКТИЧЕСКИЙ ПРИВОД НЕ УСТАНОВЛЕН', 150, '#f88');
      this.sfx('error');
      return;
    }
    if (this.player.jumpFrames > 0) return;
    this.cancelPlayerBeam();
    this.commander.galacticDrive = 0;
    const res = advanceGalaxySeed(this.galaxyIndex, this.galaxySeed);
    this.galaxyIndex = res.galaxy;
    this.galaxySeed = res.seed;
    this.commander.galaxy = this.galaxyIndex;
    this.commander.galaxySeed = [...this.galaxySeed];
    // ClearMissions: галактический переход сбрасывает активные старые задания
    this.commander.mission1 = 0;
    this.commander.mission3 = 0;
    this.missionPhase = 0;
    this.failActiveJob('ГАЛАКТИЧЕСКИЙ ПРЫЖОК');
    // Случайная система новой галактики
    const systems = generateGalaxy(this.galaxySeed);
    const pick = systems[Math.floor(this.rng.nextByte() / 256 * systems.length) % systems.length];
    this.player.jumpFrames = JUMP_COUNTDOWN_FRAMES;
    this.player.jumpTarget = [...pick.seed];
    this.player.jumpPlanetIndex = 0;
    this.player.jumpGalactic = true;
    this.player.warpFx = { kind: 'hyper', dir: 'out', elapsed: 0, duration: 66 };
    this.message('ГАЛАКТИЧЕСКИЙ ПРЫЖОК...', 180, '#c8f');
    this.sfx('jump');
  }

  /** Применить систему (свойства, рынок, командир) при прибытии — общая часть прыжка/переброски. */
  private applySystemState(target: number[]): void {
    const props = deriveSystemProperties(target);
    this.commander.systemSeed = [...target];
    this.currentSystem = props;
    this.currentName = prettySystemName(props.name);
    this.commander.technology = props.technology;
    this.commander.government = props.government;
    this.targetSeed = [...target];
    this.targetName = this.currentName;
    this.targetX = target[3];
    this.targetY = target[1];
    this.targetDistance = 0;
    this.commander.marketRandom = this.systemVariationByte(target);
    this.market = generateMarket(props.economy, this.commander.marketRandom, this.commander.fuel, target[0]);
    this.commander.marketStock = [...this.market.stock];
  }

  /** Поставить корабль игрока далеко от выбранной планеты/базы после гиперпрыжка,
   *  носом к базе. planetIndex — планета назначения в системе прибытия (0 — главная). */
  private placePlayerAtJumpArrival(target: number[], planetIndex = 0): void {
    const base = this.objects[0];
    const basePos = base && base.active ? base.pos : v3(0, 0, 0);
    const planets = this.getPlanets();
    const chosen = planets[Math.max(0, Math.min(planets.length - 1, Math.floor(planetIndex) || 0))]
      ?? this.getPrimaryPlanet();
    const anchor = chosen ? chosen.pos : basePos;
    const h = (
      (target[0] ?? 0) * 31 ^ (target[1] ?? 0) * 17 ^ (target[2] ?? 0) * 7 ^
      (target[3] ?? 0) * 13 ^ (target[4] ?? 0) * 3 ^ (target[5] ?? 0)
    ) >>> 0;
    let ang = ((h % 3600) / 3600) * Math.PI * 2;
    // Детерминированная дистанция выхода 1200–3000 от планеты (как у астероидов).
    const distSpan = HYPER_ARRIVAL_MAX_DISTANCE - HYPER_ARRIVAL_MIN_DISTANCE;
    const dist = HYPER_ARRIVAL_MIN_DISTANCE + (((h >>> 12) % 1000) / 999) * distSpan;
    const ring = (a: number): Vec3 => add(anchor, v3(Math.cos(a) * dist, 0, Math.sin(a) * dist));
    let pos = ring(ang);
    for (let attempt = 0; attempt < 24; attempt++) {
      const cand = ring(ang);
      let ok = true;
      for (const b of this.celestial) {
        if (len(sub(cand, b.pos)) < b.radius * 2.5 + 4) { ok = false; break; }
      }
      if (ok) {
        for (const o of this.stationaryObjects) {
          if (!o.active) continue;
          if (len(sub(cand, o.pos)) < o.radius + J_MINING_CLEARANCE + 3) { ok = false; break; }
        }
      }
      if (ok) { pos = cand; break; }
      ang += Math.PI / 12;
    }
    this.player.pos = pos;
    this.jumpExitPos = { ...pos };
    // Нос смотрит на базу/станцию.
    const f = norm(sub(basePos, pos));
    const up = Math.abs(f.y) > 0.95 ? v3(1, 0, 0) : v3(0, 1, 0);
    let r = cross(up, f);
    if (len(r) < 1e-5) r = v3(1, 0, 0);
    r = norm(r);
    const d = norm(cross(f, r));
    this.player.basis = { r, d, f };
    this.player.stationZone = false;
  }

  /** Сгенерировать стационарные объекты системы: 3–6 больших астероидов с шахтой
   *  на удалении 1200–3000 от планеты. */
  private generateStationaryAsteroids(seed: number[]): void {
    this.stationaryObjects = [];
    let h = 2166136261;
    for (const b of seed) {
      h ^= (b & 0xff);
      h = Math.imul(h, 16777619) >>> 0;
    }
    h ^= 0x6d696e65; // "mine"
    const rng = new CombatRng((h ^ (h >>> 16)) & 0xffff);
    // Отдельный генератор для названий и ресурсов, чтобы не сдвигать расстановку.
    const metaSeed = (h ^ 0x6e616d65) >>> 0;
    const metaRng = new CombatRng((metaSeed ^ (metaSeed >>> 16)) & 0xffff);
    const shuffle = <T,>(arr: readonly T[]): T[] => {
      const a = [...arr];
      for (let i = a.length - 1; i > 0; i--) {
        const j = metaRng.nextByte() % (i + 1);
        const tmp = a[i];
        a[i] = a[j];
        a[j] = tmp;
      }
      return a;
    };
    const namePool = shuffle(MINING_ASTEROID_NAMES);
    const resourcePool = shuffle(MINING_RESOURCES);
    const count = MINING_ASTEROID_COUNT_MIN + (rng.nextByte() % (MINING_ASTEROID_COUNT_MAX - MINING_ASTEROID_COUNT_MIN + 1));
    const model = getModel(MINING_ASTEROID_MODEL_ID);
    const radius = modelRadius(model);
    const base = this.objects[0];
    const basePos = base && base.active ? base.pos : v3(0, 0, 0);
    const planet = this.getPrimaryPlanet();
    const anchor = planet ? planet.pos : basePos;
    const distSpan = MINING_ASTEROID_MAX_DISTANCE - MINING_ASTEROID_MIN_DISTANCE;
    const placed: Vec3[] = [];
    for (let i = 0; i < count; i++) {
      let pos: Vec3 | null = null;
      for (let attempt = 0; attempt < 32; attempt++) {
        const a = (rng.nextByte() / 256) * Math.PI * 2;
        const el = ((rng.nextByte() / 255) - 0.5) * 0.6;
        const r = MINING_ASTEROID_MIN_DISTANCE + (rng.nextByte() / 255) * distSpan;
        const horiz = Math.cos(el) * r;
        const cand = v3(
          anchor.x + Math.cos(a) * horiz,
          anchor.y + Math.sin(el) * r,
          anchor.z + Math.sin(a) * horiz,
        );
        if (len(sub(cand, basePos)) < 22) continue;
        let nearBody = false;
        for (const b of this.celestial) {
          if (len(sub(cand, b.pos)) < b.radius + radius + 8) { nearBody = true; break; }
        }
        if (nearBody) continue;
        let nearOther = false;
        for (const p of placed) {
          if (len(sub(cand, p)) < 60) { nearOther = true; break; }
        }
        if (nearOther) continue;
        pos = cand;
        break;
      }
      if (!pos) {
        const a = (i / count) * Math.PI * 2 + 0.7;
        const r = (MINING_ASTEROID_MIN_DISTANCE + MINING_ASTEROID_MAX_DISTANCE) / 2;
        pos = v3(anchor.x + Math.cos(a) * r, anchor.y, anchor.z + Math.sin(a) * r);
      }
      placed.push(pos);
      const basis = identityBasis();
      rotateBasis(basis, v3(0, 1, 0), (rng.nextByte() / 256) * Math.PI * 2);
      rotateBasis(basis, v3(1, 0, 0), ((rng.nextByte() / 255) - 0.5) * 1.4);
      const asteroidName = namePool[i % namePool.length];
      const resource = resourcePool[i % resourcePool.length];
      // Турели системы защиты по умолчанию смотрят наружу от площадки.
      const turretDirs = (model.hardpoints ?? []).map((hp) => {
        const horiz = Math.hypot(hp.x, hp.z) || 1;
        return norm(v3(hp.x, -0.3 * horiz, hp.z));
      });
      this.stationaryObjects.push({
        slot: -1,
        active: true,
        modelId: MINING_ASTEROID_MODEL_ID,
        model,
        kind: 'asteroid',
        pos,
        basis,
        speed: 0,
        acceleration: 0,
        energy: model.maxEnergy,
        maxEnergy: model.maxEnergy,
        flags: OBJ_ACTIVE_BIT,
        hostility: 0,
        target: 0,
        flags2: 0,
        cargoType: 0,
        laserTimer: 99999,
        missileTargetSlot: -1,
        spinRate: 0,
        exploding: false,
        explodeTimer: 0,
        hitFlash: 0,
        radius,
        faction: 'trade',
        launchCount: 0,
        special: 'miningAsteroid',
        customTitle: `Шахта «${asteroidName}»`,
        asteroidName,
        customDescription: `Астероид «${asteroidName}». Добывает: ${resource}.`,
        resource,
        turretDirs,
        captain: '—',
      });
    }
  }

  private completeJump(): void {
    const target = this.player.jumpTarget;
    if (!target) return;
    const planetIndex = this.player.jumpPlanetIndex ?? 0;
    // Ручной прыжок во время переброски на битву отменяет возврат транспортом.
    if (this.battleTrip && systemKeyFromSeed(target) !== this.battleTrip.battleKey) {
      this.battleTrip = null;
    }
    this.applySystemState(target);
    this.commander.jumpCount = (this.commander.jumpCount + 1) & 0xff;
    this.placeSystem(target, false);
    // После гиперпрыжка корабль выходит из прыжка далеко от выбранной планеты
    // (по умолчанию главной) и базы, носом к ней: по пути возможны встречи с пиратами.
    this.placePlayerAtJumpArrival(target, planetIndex);
    // после гиперпрыжка корабль выходит из прыжка на нулевой скорости
    this.player.flightSpeed = 0;
    this.player.inputSpeed = 0;
    this.player.jumpFrames = 0;
    this.player.jumpTarget = null;
    this.player.jumpPlanetIndex = 0;
    this.player.warpFx = { kind: 'hyper', dir: 'in', elapsed: 0, duration: 54 };
    this.message(`ПРИБЫТИЕ: ${this.currentName.toUpperCase()}`, 180, '#8ef');
    this.sfx('arrive');
    // Сохранение новой системы в командире
    this.commander.systemSeed = [...target];
    this.onJumpArrival();
    // Случайные встречи при входе в систему появляются вокруг игрока — на той же
    // дистанции от планеты/станции, что и его выход из гиперпрыжка, а не у станции.
    this.spawnArrivalTraffic();
  }

  /** Случайная встреча при входе в систему: вокруг игрока, а не рядом со станцией. */
  private spawnArrivalTraffic(): void {
    if (this.isCurrentThargoidZone() || this.activeBattleHere()) return;
    this.spawnTraffic();
  }

  // ------------------------------------------------------------- объекты
  findFreeSlot(): number {
    for (let i = 1; i <= MAX_SHIP_SLOTS; i++) {
      const o = this.objects[i];
      if (!o || !o.active) return i;
    }
    return -1;
  }

  activeShipCount(): number {
    let n = 0;
    for (let i = 1; i <= MAX_SHIP_SLOTS; i++) {
      const o = this.objects[i];
      if (o && o.active && (o.flags & OBJ_ACTIVE_BIT)) n++;
    }
    return n;
  }

  private modelKind(modelId: number): SpaceObjectKind {
    if (modelId === 0) return 'station';
    if (modelId === 1) return 'missile';
    if (modelId === 2) return 'escapepod';
    if (modelId >= 3 && modelId <= 5) return 'cargo';
    if (modelId === 6 || modelId === 7 || modelId === MINING_ASTEROID_MODEL_ID) return 'asteroid';
    return 'ship';
  }

  private makeCaptain(modelId: number, faction: FactionId): string {
    void modelId;
    if (faction === 'thargoids') return 'Таргонид (улей)';
    const first = CAPTAIN_FIRST[this.rng.nextByte() % CAPTAIN_FIRST.length];
    const last = CAPTAIN_LAST[this.rng.nextByte() % CAPTAIN_LAST.length];
    if (faction === 'empire') {
      const rank = this.rng.nextByte() % 2 === 0 ? 'сержант' : 'лейтенант';
      return `${rank} ${last}`;
    }
    if (faction === 'trade') {
      return `капитан ${first} ${last}`;
    }
    return `${first} ${last}`;
  }

  spawnObject(slot: number, modelId: number, opts?: Partial<SpaceObject>): SpaceObject {
    const model = getModel(modelId);
    const kind = this.modelKind(modelId);
    const basis = identityBasis();
    rotateBasis(basis, norm(v3(this.rng.nextByte() - 128, this.rng.nextByte() - 128, this.rng.nextByte() - 128)), (this.rng.nextByte() / 255) * Math.PI);
    const hostility = model.flags & 0x6f;
    const ep = (model.flags & 0x80) ? OBJ_ESCAPE_BIT : 0;
    const launchCount = this.rng.nextByte() & (model.launchMask & 0x07);
    const obj: SpaceObject = {
      slot,
      active: true,
      modelId,
      model,
      kind,
      pos: v3(0, 0, 10),
      basis,
      speed: Math.floor(model.maxSpeed / 2),
      acceleration: 0,
      energy: model.maxEnergy,
      maxEnergy: model.maxEnergy,
      flags: ep | launchCount | OBJ_ACTIVE_BIT,
      hostility,
      target: 0x7e,
      flags2: (kind === 'cargo' || modelId === 2) ? F2_SCOOP_BIT : 0,
      cargoType: 0,
      laserTimer: 60 + (this.rng.nextByte() % 90),
      missileTargetSlot: -1,
      spinRate: 0.15 + (this.rng.nextByte() / 255) * 0.3,
      exploding: false,
      explodeTimer: 0,
      hitFlash: 0,
      radius: modelRadius(model),
      faction: factionOfModel(modelId),
      launchCount,
      ...opts,
    };
    if (kind === 'cargo') {
      obj.cargoType = this.rng.nextByte() & 0x0f;
      if (obj.cargoType > 12) obj.cargoType = 12;
    }
    // Таргоны враждебны всем людям всегда.
    if (obj.faction === 'thargoids' && obj.kind === 'ship') obj.hostility |= OBJ_HOSTILE_BIT;
    if (kind === 'ship') {
      obj.captain = this.makeCaptain(modelId, obj.faction);
    }
    if (model.flags & OBJ_FAST_BIT) obj.hostility |= OBJ_FAST_BIT;
    this.objects[slot] = obj;
    return obj;
  }

  /** Равномерный байт 0..255 для вероятностей встреч. */
  private nextEncounterByte(): number {
    this.encounterRng = (Math.imul(this.encounterRng, 1664525) + 1013904223) >>> 0;
    return (this.encounterRng >>> 24) & 0xff;
  }

  /** Генерация случайной встречи (GenerateSpaceTraffic, упрощённая по миссиям). */
  spawnTraffic(): void {
    // в охранной зоне станции трафик не появляется (в т.ч. сразу после вылета/прыжка)
    if (this.isStationProtected()) return;
    // В зоне таргонов обычный трафик не спавнится: там патруль таргонов.
    if (this.isCurrentThargoidZone()) return;
    if (this.maybeMissionEncounter()) return;
    if (this.maybeWarSpawn()) return;
    const gov = this.commander.government & 7;
    // Пиратская встреча: вероятность тем выше, чем ниже рейтинг планеты
    // (правительство: 0 — анархия … 7 — корпорация).
    if (this.nextEncounterByte() < pirateEncounterChance(gov) * 256) {
      // Пираты появляются только между точкой выхода игрока и охранной
      // зоной полицейского крейсера — внутрь зоны они не заходят.
      // Пока жива одна группа, новая не приходит.
      if (!this.hasActivePirateGroup() && this.pirateSpawnAllowedAt(this.player.pos)) {
        this.spawnGroup();
      }
      return;
    }
    const cargo = this.commander.cargo;
    let C = (cargo[3] + cargo[6]) * 2 + cargo[10];
    C &= 0xff;
    let r = this.rng.nextByte();
    if (r < C) {
      // опасная встреча
      this.encounterClass((r - C) & 0xff, gov);
      return;
    }
    const a = (r - C) & 0xff;
    if (a >= 0x5a) return; // 90 — нет встречи
    if (a >= 0x50) {
      // модель 6 (астероид)
      const slot = this.findFreeSlot();
      if (slot < 0) return;
      const obj = this.spawnObject(slot, 6);
      this.placeObjectInFront(obj, 10 + this.rng.nextByte() % 15);
      obj.flags &= ~OBJ_ACTIVE_BIT;
      return;
    }
    this.encounterClass(a, gov);
  }

  private encounterClass(a: number, gov: number): void {
    const B = a & 0xff;
    let E = B & 7;
    const anarchy = gov === PIRATE_GOVERNMENT;
    if (!anarchy) {
      E = (E + 1) & 0xff;
      if (gov >= E) return; // правительство не позволяет встречу
    }
    if ((B & 0x08) === 0) {
      // обычный трафик
      const r2 = this.rng.nextByte();
      const idx = r2 & 7;
      if (idx >= E) {
        // В спокойных системах вместо пиратской группы появляется мирный
        // транспорт (пиратские встречи считаются отдельно по рейтингу планеты).
        if (!anarchy) this.spawnPeaceful();
        return;
      }
      const slot = this.findFreeSlot();
      if (slot < 0) return;
      // RLC B три раза: старший бит B переходит в младшие
      let C = B;
      for (let i = 0; i < 3; i++) C = ((C << 1) | (C >> 7)) & 0xff;
      const cls = C & 7;
      let modelId: number;
      if (cls < 2) {
        modelId = ((C << 1) & 0xff) & 1 ? 8 : 7; // 7/8 (мирные/полиция)
      } else {
        modelId = 9 + Math.floor((cls - 1) / 4);
        if (modelId > 22) modelId = 22;
      }
      this.spawnEncounterShip(slot, modelId);
      return;
    }
    // Боевая ветвь: одиночные враждебные корабли больше не спавнятся здесь —
    // пиратские встречи задаются в spawnTraffic по рейтингу планеты.
    if (anarchy) return;
  }

  /** Мирный транспорт для систем с правительством выше анархии (торговцы/полиция). */
  private spawnPeaceful(): void {
    const slot = this.findFreeSlot();
    if (slot < 0) return;
    const r = this.rng.nextByte();
    let modelId: number;
    if (r < 18) modelId = 8; // Viper — патруль Империи
    else if (r < 70) modelId = 9; // Cobra Mk III
    else if (r < 100) modelId = 10; // Python
    else if (r < 120) modelId = 17; // Adder
    else if (r < 135) modelId = ED_SHIP_IDS.Hauler;
    else if (r < 150) modelId = ED_SHIP_IDS.Type6Transporter;
    else if (r < 165) modelId = ED_SHIP_IDS.CobraMkIV;
    else if (r < 178) modelId = ED_SHIP_IDS.DiamondbackScout;
    else if (r < 190) modelId = ED_SHIP_IDS.DiamondbackExplorer;
    else if (r < 202) modelId = ED_SHIP_IDS.AspScout;
    else if (r < 212) modelId = ED_SHIP_IDS.Keelback;
    else if (r < 222) modelId = ED_SHIP_IDS.ViperMkIV;
    else if (r < 232) modelId = ED_SHIP_IDS.Vulture;
    else if (r < 240) modelId = ED_SHIP_IDS.FederalDropship;
    else if (r < 248) modelId = ED_SHIP_IDS.AllianceChieftain;
    else if (r >= 250) {
      const custom = this.pickCustomShipModel(['trade', 'empire']);
      modelId = custom !== null ? custom : ED_SHIP_IDS.Anaconda;
    } else modelId = ED_SHIP_IDS.Anaconda;
    this.spawnEncounterShip(slot, modelId);
  }

  private spawnEncounterShip(slot: number, modelId: number): void {
    const variant = this.chooseEncounterVariant(modelId);
    const obj = this.spawnObject(slot, variant);
    this.placeObjectInFront(obj, 8 + (this.rng.nextByte() % 16));
    this.beginJumpIn(obj);
    if (variant !== 15) {
      const r = this.rng.nextByte();
      if (r < 51) obj.target |= 0x01; // возможность ECM
    } else {
      obj.target |= 0x01;
    }
  }

  private chooseEncounterVariant(modelId: number): number {
    if (this.rng.nextByte() >= 80) return modelId;
    switch (modelId) {
      case 13: return 20;
      case 14: return 19;
      case 15: return 21;
      case 16: return 22;
      default: return modelId;
    }
  }

  /** Есть ли в сцене живая группа нападающих пиратов (одна группа за раз). */
  hasActivePirateGroup(): boolean {
    for (let i = 1; i <= MAX_SHIP_SLOTS; i++) {
      const o = this.objects[i];
      if (o && o.active && !o.exploding && o.pirateGroup) return true;
    }
    return false;
  }

  /** Пиратская группа: одна матка-носитель. Новая группа не появляется,
   *  пока жива предыдущая (матка или её рейдеры). */
  private spawnGroup(): void {
    if (this.hasActivePirateGroup()) return;
    const slot = this.findFreeSlot();
    if (slot < 0) return;
    const carrier = this.spawnObject(slot, PIRATE_CARRIER_MODEL_ID, {
      faction: 'pirates',
      pirateGroup: true,
      pirateCarrier: true,
    });
    carrier.hostility |= OBJ_HOSTILE_BIT;
    carrier.speed = 0;
    carrier.acceleration = 0;
    carrier.laserTimer = 99999;
    carrier.raiderTotal = PIRATE_RAIDER_MIN
      + (this.rng.nextByte() % (PIRATE_RAIDER_MAX - PIRATE_RAIDER_MIN + 1));
    carrier.raidersLaunched = 0;
    carrier.raiderLaunchTimer = PIRATE_CARRIER_FIRST_LAUNCH
      + (this.rng.nextByte() % PIRATE_CARRIER_LAUNCH_JITTER);
    const distSpan = PIRATE_CARRIER_ARRIVAL_MAX - PIRATE_CARRIER_ARRIVAL_MIN;
    // Пираты появляются только в разрешённой зоне: вне охранной зоны
    // крейсера и не дальше точки выхода игрока из гиперпрыжка.
    if (!this.placePirateInFront(carrier, PIRATE_CARRIER_ARRIVAL_MIN + (this.rng.nextByte() / 255) * distSpan)) {
      this.objects[slot] = null;
      return;
    }
    this.beginJumpIn(carrier, 'hyper');
    this.message('ПИРАТСКАЯ МАТКА! ОБНАРУЖЕН НОСИТЕЛЬ РЕЙДЕРОВ', 180, '#f88');
  }

  /** Есть ли в сцене живой рейдер, выпущенный пиратской маткой. */
  private pirateRaidersAlive(): number {
    let alive = 0;
    for (let i = 1; i <= MAX_SHIP_SLOTS; i++) {
      const o = this.objects[i];
      if (o && o.active && !o.exploding && o.pirateRaider) alive++;
    }
    return alive;
  }

  /** Поведение пиратской матки: стоит на месте, доворачивается к игроку,
   *  выпускает рейдеров по одному из носовых ангаров; когда все рейдеры
   *  выпущены и уничтожены — уходит в гиперпрыжок. */
  private updatePirateCarrier(obj: SpaceObject, _slot: number): void {
    const p = this.player;
    if (!p.dead) {
      const dir = sub(p.pos, obj.pos);
      if (len(dir) > 0.1) {
        steerBasisToward(obj.basis, norm(dir), 0.01);
        orthonormalize(obj.basis);
      }
    }
    const total = obj.raiderTotal ?? 0;
    const launched = obj.raidersLaunched ?? 0;
    if (launched < total) {
      obj.raiderLaunchTimer = (obj.raiderLaunchTimer ?? 0) - 1;
      if (obj.raiderLaunchTimer <= 0) {
        if (this.launchRaider(obj)) {
          obj.raidersLaunched = launched + 1;
          obj.raiderLaunchTimer = PIRATE_CARRIER_LAUNCH_INTERVAL
            + (this.rng.nextByte() % PIRATE_CARRIER_LAUNCH_JITTER);
        } else {
          obj.raiderLaunchTimer = 8; // нет свободного слота — попробуем позже
        }
      }
      return;
    }
    // Все рейдеры выпущены; как только живых не осталось — матка уходит в гипер.
    if (this.pirateRaidersAlive() === 0) {
      obj.jumpAnim = { kind: 'hyper', dir: 'out', elapsed: 0, duration: 48 };
      this.message('ПИРАТСКАЯ МАТКА УХОДИТ В ГИПЕРПРОСТРАНСТВО', 180, '#f88');
      this.sfx('jump');
    }
  }

  /** Выпустить очередного рейдера из носового ангара матки. */
  private launchRaider(carrier: SpaceObject): boolean {
    const slot = this.findFreeSlot();
    if (slot < 0) return false;
    // Рейдеры: в основном Sidewinder/Adder, изредка — более тяжёлые Mamba/Krait MkII.
    const roll = this.rng.nextByte();
    const modelId = roll < 110 ? 16 : roll < 220 ? 17 : roll < 240 ? ED_SHIP_IDS.Mamba : ED_SHIP_IDS.KraitMkII;
    const raider = this.spawnObject(slot, modelId, {
      faction: 'pirates',
      pirateGroup: true,
      pirateRaider: true,
    });
    const bays = carrier.model.hangarBays;
    const bay = bays && bays.length > 0
      ? bays[(carrier.raidersLaunched ?? 0) % bays.length]
      : v3(0, 0.3, 0.8);
    let pos = add(carrier.pos, vecToWorld(carrier.basis, bay));
    if (!this.pirateSpawnAllowedAt(pos)) pos = { ...carrier.pos };
    raider.pos = pos;
    raider.basis = cloneBasis(carrier.basis);
    const toTarget = sub(this.player.pos, raider.pos);
    if (len(toTarget) > 1e-4) {
      steerBasisToward(raider.basis, norm(toTarget), Math.PI);
      orthonormalize(raider.basis);
    }
    raider.speed = 26;
    raider.acceleration = 1;
    raider.hostility |= OBJ_HOSTILE_BIT;
    raider.laserTimer = 20 + (this.rng.nextByte() % 30);
    if ((carrier.raidersLaunched ?? 0) === 0) {
      this.message('ПИРАТСКАЯ МАТКА ВЫПУСКАЕТ РЕЙДЕРОВ!', 160, '#f88');
      this.sfx('launch');
    }
    return true;
  }

  /** Поставить пирата впереди игрока (при необходимости — в любом направлении),
   *  но только в разрешённой зоне появления. */
  private placePirateInFront(obj: SpaceObject, distance: number): boolean {
    const pb = this.player.basis;
    for (let attempt = 0; attempt < 16; attempt++) {
      const ang = (this.rng.nextByte() / 255) * Math.PI * 2;
      const el = ((this.rng.nextByte() / 255) - 0.5) * Math.PI * 0.6;
      const lateral = v3(Math.cos(ang) * Math.cos(el), Math.sin(el), Math.sin(ang) * Math.cos(el));
      // Первые попытки — впереди по курсу, затем любое направление вокруг игрока.
      const dir = attempt < 8
        ? norm(add(pb.f, scale(vecToWorld(pb, lateral), 0.55)))
        : norm(vecToWorld(pb, lateral));
      const pos = add(this.player.pos, scale(dir, distance + attempt * 2));
      if (!this.pirateSpawnAllowedAt(pos)) continue;
      obj.pos = pos;
      const toPlayer = norm(sub(this.player.pos, obj.pos));
      steerBasisToward(obj.basis, toPlayer, Math.PI);
      orthonormalize(obj.basis);
      return true;
    }
    return false;
  }

  /**
   * Корабли не появляются из ниоткуда: перед началом поведения они выходят
   * из гиперперехода или J-режима (анимация масштаба/вспышки/шлейфа).
   */
  private beginJumpIn(obj: SpaceObject, kind?: 'hyper' | 'j'): void {
    if (obj.kind !== 'ship') return;
    const k = kind ?? (this.rng.nextByte() < 170 ? 'hyper' : 'j');
    obj.jumpAnim = { kind: k, dir: 'in', elapsed: 0, duration: 46 + (this.rng.nextByte() % 16) };
  }

  placeObjectInFront(obj: SpaceObject, distance: number): void {
    const pb = this.player.basis;
    const ang = (this.rng.nextByte() / 255) * Math.PI * 2;
    const el = ((this.rng.nextByte() / 255) - 0.5) * Math.PI * 0.6;
    const lateral = v3(Math.cos(ang) * Math.cos(el), Math.sin(el), Math.sin(ang) * Math.cos(el));
    const dir = norm(add(pb.f, scale(vecToWorld(pb, lateral), 0.55)));
    obj.pos = add(this.player.pos, scale(dir, distance));
    // повернём корабль примерно к игроку
    const toPlayer = norm(sub(this.player.pos, obj.pos));
    steerBasisToward(obj.basis, toPlayer, Math.PI);
    orthonormalize(obj.basis);
    if (obj.kind === 'asteroid') {
      obj.energy = obj.model.maxEnergy;
    }
  }

  spawnMissile(targetSlot: number): void {
    if (this.commander.missiles <= 0) return;
    const slot = this.objects[MISSILE_SLOT] && this.objects[MISSILE_SLOT]!.active ? this.findFreeSlot() : MISSILE_SLOT;
    if (slot < 0) {
      this.message('НЕТ СВОБОДНОГО СЛОТА ДЛЯ РАКЕТЫ', 120, '#f88');
      return;
    }
    this.commander.missiles -= 1;
    const pb = this.player.basis;
    const pos = add(this.player.pos, vecToWorld(pb, v3(0, 0.1, 0.5)));
    const obj = this.spawnObject(slot, 1, {
      pos,
      basis: cloneBasis(pb),
      speed: Math.max(20, this.player.flightSpeed + 20),
      flags: OBJ_ACTIVE_BIT | F2_MISSILE_BIT,
      flags2: F2_MISSILE_BIT,
      target: 0,
      hostility: OBJ_HOSTILE_BIT,
      missileTargetSlot: targetSlot,
      kind: 'missile',
      spinRate: 0,
    });
    obj.flags = OBJ_ACTIVE_BIT;
    this.player.aimState = 0;
    this.player.missileTarget = 0;
    this.sfx('missile');
    this.message('РАКЕТА ЗАПУЩЕНА', 100, '#8ef');
  }

  private spawnEnemyMissile(from: SpaceObject): void {
    const slot = this.findFreeSlot();
    if (slot < 0) return;
    const obj = this.spawnObject(slot, 1, {
      pos: add(from.pos, scale(from.basis.f, 0.4)),
      basis: cloneBasis(from.basis),
      speed: from.speed + 12,
      flags: OBJ_ACTIVE_BIT,
      flags2: F2_MISSILE_BIT,
      target: 0,
      hostility: OBJ_HOSTILE_BIT,
      missileTargetSlot: -1,
      kind: 'missile',
      spinRate: 0,
    });
    obj.flags = OBJ_ACTIVE_BIT;
    this.message('ПУСК РАКЕТЫ!', 120, '#f88');
    this.sfx('missile');
  }

  // ------------------------------------------------------------- ввод полёта
  private integrateControls(input: InputFrame): void {
    const p = this.player;
    if (p.controlsLocked || p.dead) {
      // при блокировке управление не интегрируется, но оси затухают
      p.thrustAccel = 0;
      return;
    }
    const yawInput = input.yaw * (this.config.invertYaw ? -1 : 1);
    const pitchInput = input.pitch * (this.config.invertPitch ? -1 : 1);
    const yawStep = 0x00ff;
    const pitchStep = 0x0066;
    const brakeYaw = 0x003c;
    const brakePitch = 0x0024;

    p.inputYaw = this.stepAxis(p.inputYaw, yawInput, yawStep, brakeYaw);
    p.inputPitch = this.stepAxis(p.inputPitch, pitchInput, pitchStep, brakePitch);

    // скорость
    if (input.accelerate > 0 && input.brake <= 0) {
      let s = p.inputSpeed + 0x00a0;
      if (s >= 0x2000) s -= 0x00a0;
      p.inputSpeed = s;
      // Тяга для пламени сопел: аналоговый ввод (геймпад/тач) плавно 0..2,
      // клавиатура (accelerate = 1) — полный форсаж 2.
      p.thrustAccel = Math.max(0.4, Math.min(2, input.accelerate * 2));
    } else if (input.brake > 0 && input.accelerate <= 0) {
      p.inputSpeed = Math.max(0, p.inputSpeed - 0x00a0);
      p.thrustAccel = 0;
    } else {
      p.thrustAccel = 0;
    }

    const yawHigh = (p.inputYaw >> 8) & 0xff;
    p.flightYaw = (yawHigh & 0x80) ? -(yawHigh & 0x7f) : (yawHigh & 0x7f);
    const pitchHigh = (p.inputPitch >> 8) & 0xff;
    p.flightPitch = (pitchHigh & 0x80) ? -(pitchHigh & 0x7f) : (pitchHigh & 0x7f);
    p.flightSpeed = (p.inputSpeed >> 8) & 0x1f;
  }

  private stepAxis(current: number, input: number, step: number, brake: number): number {
    const neg = current & 0x8000;
    let mag = current & 0x7fff;
    if (input > 0.1) {
      if (mag === 0) return step;
      if (!neg) {
        mag += step;
        if (mag >= 0x1000) mag -= step;
        return mag;
      }
      // смена направления
      if (this.config.stop) return 0;
      mag -= step;
      if (mag <= 0) return 0;
      return 0x8000 | mag;
    }
    if (input < -0.1) {
      if (mag === 0) return 0x8000 | step;
      if (neg) {
        mag += step;
        if (mag >= 0x1000) mag -= step;
        return 0x8000 | mag;
      }
      if (this.config.stop) return 0;
      mag -= step;
      if (mag <= 0) return 0;
      return mag;
    }
    // ось отпущена
    if (this.config.brake) {
      mag -= brake;
      if (mag <= 0) return 0;
      return neg | mag;
    }
    return current;
  }

  private updateCamera(): void {
    const p = this.player;
    const pitch = p.flightPitch;
    const yaw = p.flightYaw;
    const theta = pitch / 256;
    const phi = yaw / 256;
    if (theta !== 0) {
      // тангаж вокруг правой оси r: d' = d + θ f ; f' = f - θ d
      const d = p.basis.d;
      const f = p.basis.f;
      p.basis.d = norm(add(d, scale(f, theta)));
      p.basis.f = norm(sub(f, scale(d, theta)));
    }
    if (phi !== 0) {
      // рыскание вокруг оси «вниз» d: f' = f + φ r ; r' = r - φ f
      // (горизонт остаётся ровным, камера поворачивается влево/вправо)
      const r = p.basis.r;
      const f = p.basis.f;
      p.basis.f = norm(add(f, scale(r, phi)));
      p.basis.r = norm(sub(r, scale(f, phi)));
    }
    orthonormalize(p.basis);
  }

  // ------------------------------------------------------------- основной шаг
  /** Один фиксированный шаг 1/60 c. */
  step(input: InputFrame): void {
    this.frame++;
    this.elapsed += 1 / 60;
    if (this.hudMessageFrames > 0) this.hudMessageFrames--;
    if (this.docked.messageFrames > 0) this.docked.messageFrames--;
    for (const m of this.messages) m.frames--;
    this.messages = this.messages.filter((m) => m.frames > 0);

    if (this.mode === 'title') {
      this.updateTitle();
      return;
    }
    if (this.mode === 'gameover') {
      this.gameoverTimer++;
      this.updateEffects();
      return;
    }
    if (this.mode === 'station') {
      this.updateStationMode();
      return;
    }
    // полёт
    this.updateFlight(input);
    // оверлеи
    if (input.setOverlay !== undefined) this.overlay = input.setOverlay;
    if (input.closeOverlay) this.overlay = null;
  }

  private updateTitle(): void {
    if (this.titleObject) {
      rotateBasis(this.titleObject.basis, v3(0, 1, 0), 0.012);
      rotateBasis(this.titleObject.basis, v3(1, 0, 0), 0.004);
      orthonormalize(this.titleObject.basis);
    }
    this.updateEffects();
  }

  private updateStationMode(): void {
    this.updateEffects();
  }

  private updateObjectsVisual(): void {
    // во время туннелей/гибели объекты только визуально вращаются
    for (const o of this.objects) {
      if (o && o.active && o.kind === 'station' && o.spinRate) {
        rotateBasis(o.basis, o.basis.f, o.spinRate * 0.016);
      }
    }
  }

  private updateEffects(): void {
    for (const e of this.explosions) e.age++;
    this.explosions = this.explosions.filter((e) => e.age < e.duration);
    // Непрерывный луч игрока живёт по своему таймеру (updatePlayerBeam),
    // остальные лучи — короткие вспышки.
    for (const b of this.beams) {
      if (b.kind !== 'beam') b.age++;
    }
    this.beams = this.beams.filter((b) => b.kind === 'beam' || b.age < b.duration);
    for (const f of this.fragments) {
      f.pos = add(f.pos, f.vel);
      f.vel = scale(f.vel, 0.965);
      f.age++;
    }
    this.fragments = this.fragments.filter((f) => f.age < f.duration);
    const fx = this.player.warpFx;
    if (fx) {
      fx.elapsed++;
      if (fx.elapsed >= fx.duration) this.player.warpFx = null;
    }
    if (this.policeCruiser && this.policeCruiser.hitFlash > 0) this.policeCruiser.hitFlash--;
  }

  private updateFlight(input: InputFrame): void {
    const p = this.player;
    this.collisionAlarmActive = false;
    this.collisionAlarmLabel = '';
    if (p.dead) {
      p.deadTimer++;
      this.updateEffects();
      this.updateObjectsVisual();
      if (p.deadTimer > 150) {
        this.mode = 'gameover';
        this.gameoverTimer = 0;
        this.overlay = null;
        this.sfx('gameover');
      }
      return;
    }

    // Автоматическая стыковка с шахтой (управляет компьютер шахты).
    if (this.mineDock) {
      this.cancelPlayerBeam();
      this.updateMineDocking();
      this.updateEffects();
      return;
    }

    // Кат-сцена переброски военным транспортом: мир заморожен, камера кинематографическая.
    if (this.cutscene) {
      this.cancelPlayerBeam();
      this.updateCutscene();
      this.updateEffects();
      return;
    }

    // Окно предложения участия в битве: полёт приостановлен до ответа игрока.
    if (this.battleOffer) {
      this.cancelPlayerBeam();
      this.updateEffects();
      this.updateObjectsVisual();
      return;
    }

    // Окно предложения стыковки с шахтой: полёт приостановлен до ответа игрока.
    if (this.mineDockOffer) {
      this.cancelPlayerBeam();
      this.updateEffects();
      this.updateObjectsVisual();
      return;
    }

    // Туннели старта/посадки
    if (p.tunnelPhase !== 0) {
      this.cancelPlayerBeam();
      if (p.jActive) {
        p.jActive = false;
        p.warpFx = { kind: 'j', dir: 'out', elapsed: 0, duration: 34 };
      }
      p.tunnelFrames--;
      this.updateEffects();
      this.updateObjectsVisual();
      if (p.tunnelFrames <= 0) {
        if (p.tunnelPhase === 2) {
          this.finishDocking();
        } else {
          p.tunnelPhase = 0;
          p.controlsLocked = false;
          // старт: скорость 12
          p.flightSpeed = 12;
          p.inputSpeed = 0x0c00;
          this.sfx('launchDone');
          if (this.firstLaunchBattleArmed) {
            this.firstLaunchBattleArmed = false;
            this.firstLaunchBattleDone = true;
            this.triggerFirstLaunchBattle();
          }
        }
      }
      return;
    }

    if (this.overlay) {
      // на оверлеях время в полёте останавливается (как на информационных экранах)
      this.cancelPlayerBeam();
      if (p.jActive) {
        p.jActive = false;
        p.warpFx = { kind: 'j', dir: 'out', elapsed: 0, duration: 34 };
      }
      this.updateEffects();
      return;
    }

    // J-двигатель: читаем команду и снимаем флаг за кадра (как HandleFastTravelStep)
    const jWasActive = p.jActive;
    this.fastTravelActive = false;
    this.handleFastTravelStep(input.fastTravel === true);
    p.jActive = this.fastTravelActive;
    if (p.jActive && !jWasActive) {
      p.warpFx = { kind: 'j', dir: 'in', elapsed: 0, duration: 42 };
      this.sfx('jEnter');
    } else if (!p.jActive && jWasActive) {
      p.warpFx = { kind: 'j', dir: 'out', elapsed: 0, duration: 34 };
      this.sfx('jExit');
    }

    // Отсчёт гиперпрыжка идёт независимо от блокировки управления
    this.updateJumpCountdown();
    if (p.jumpFrames > 0) {
      // во время отсчёта камера и мир замирают (как в оригинале при гиперпрыжке)
      this.cancelPlayerBeam();
      this.updateEffects();
      this.updateObjectsVisual();
      return;
    }

    // Обработка однократных команд
    this.handleFlightCommands(input);
    this.updatePlayerBeam();

    // Интегрирование управления
    this.integrateControls(input);
    this.updateCamera();

    // Перемещение игрока вперёд: 2*(Speed+1)/256 * FLIGHT_SPEED_SCALE
    const move = ((2 * (p.flightSpeed + 1)) / 256) * FLIGHT_SPEED_SCALE;
    p.pos = add(p.pos, scale(p.basis.f, move));

    // Сигнализация угрозы столкновения и предложение стыковки с шахтой.
    this.updateCollisionAlarm();
    this.updateMineDockPrompt();
    if (this.mineDockOffer) {
      this.cancelPlayerBeam();
      this.updateEffects();
      this.updateObjectsVisual();
      return;
    }

    // Восстановление энергии/щитов и урон
    this.updatePlayerEnergy();

    this.updateCelestial();
    this.updateObjects(input);
    if (this.mode === 'flight' && !this.cutscene && !this.player.dead) {
      this.spawnJobAsteroidIfNeeded();
      if (!this.player.controlsLocked) this.updateMiningDefenses();
    }
    this.handleCruiserCollision();
    this.updateCruiser();
    this.updateSpawning();
    this.updateWar();
    if (this.cutscene || this.battleOffer) {
      this.updateEffects();
      return;
    }
    this.updateStationTraffic();
    this.updateMissilesAndBeams();
    this.checkDocking();
    this.updateCombatFeedback();

    if (p.dead) {
      this.handlePlayerDeath();
    }
    this.updateEffects();
  }

  private handleFlightCommands(input: InputFrame): void {
    const p = this.player;
    if (p.controlsLocked) return;

    if (input.view !== undefined) {
      this.view = ((input.view % VIEW_COUNT) + VIEW_COUNT) % VIEW_COUNT;
      this.sfx('beep');
    }
    if (input.fire) this.firePlayerLaser();
    if (input.target) this.cycleMissileTarget();
    if (input.launchMissile) this.fireMissile();
    if (input.disarmMissile) {
      p.aimState = 0;
      p.missileTarget = 0;
      this.message('ЦЕЛЬ СНЯТА', 80);
      this.sfx('beep');
    }
    if (input.ecm) this.activateEcm();
    if (input.energyBomb) this.useEnergyBomb();
    if (input.escapePod) this.useEscapePod();
    if (input.autoDock) this.tryAutoDock();
    if (input.cloak) this.toggleCloak();
    if (input.jump) this.openJumpPlanetSelect();
    if (input.galacticJump) this.startGalacticJump();

  }

  /** Отсчёт гиперпрыжка; выполняется даже при заблокированном управлении. */
  private updateJumpCountdown(): void {
    const p = this.player;
    if (p.jumpFrames <= 0) return;
    p.jumpFrames--;
    p.controlsLocked = true;
    this.view = 0;
    if (p.jumpFrames <= 0) {
      p.controlsLocked = false;
      this.completeJump();
    }
  }

  private updatePlayerEnergy(): void {
    const p = this.player;
    if (p.controlsLocked) return;
    // Восстановление: 1 + (256-EnergyUnit) проходов, если установлен энергоблок
    let recoveries = 1;
    if (this.commander.energyUnit) recoveries += 256 - this.commander.energyUnit;
    for (let i = 0; i < recoveries; i++) this.recoverOne();

    // Урон щитам
    if (p.damageFront > 0) {
      this.applyShieldDamage('front', p.damageFront);
      p.damageFront = 0;
    }
    if (p.damageRear > 0) {
      this.applyShieldDamage('rear', p.damageRear);
      p.damageRear = 0;
    }
    // Расход энергии
    let drain = p.energyDrain;
    if (p.cloakActive) drain += 1;
    if (drain > 0) {
      this.drainEnergy(drain, 4);
    }
    p.energyDrain = 0;
    // Охлаждение лазера
    p.laserHeat = Math.max(0, p.laserHeat - 2);
    if (p.energy[0] + p.energy[1] + p.energy[2] + p.energy[3] <= 0) {
      p.dead = true;
      this.gameoverReason = 'Энергия исчерпана';
    }
    // Топливо/солнце
    this.updateSunInteractions();
  }

  private recoverOne(): void {
    const p = this.player;
    for (let i = 3; i >= 0; i--) {
      if (p.energy[i] < 160) {
        p.energy[i] += 1;
        return;
      }
    }
    if (p.frontShield < 160) p.frontShield += 1;
    else if (p.rearShield < 160) p.rearShield += 1;
  }

  private applyShieldDamage(side: 'front' | 'rear', amount: number): void {
    const p = this.player;
    let dmg = amount;
    if (side === 'front') {
      const rep = 4;
      for (let i = 0; i < rep && dmg > 0; i++) {
        if (p.frontShield >= dmg) {
          p.frontShield -= dmg;
          dmg = 0;
        } else {
          dmg -= p.frontShield;
          p.frontShield = 0;
          this.drainEnergy(dmg, 4);
          dmg = 0;
        }
      }
      if (amount >= 0x46) this.damageEquipment();
    } else {
      const rep = 4;
      for (let i = 0; i < rep && dmg > 0; i++) {
        if (p.rearShield >= dmg) {
          p.rearShield -= dmg;
          dmg = 0;
        } else {
          dmg -= p.rearShield;
          p.rearShield = 0;
          this.drainEnergy(dmg, 4);
          dmg = 0;
        }
      }
      if (amount >= 0x46) this.damageEquipment();
    }
  }

  private drainEnergy(amount: number, steps: number): void {
    const p = this.player;
    if (amount <= 0) return;
    let remainingSteps = steps;
    let i = 0;
    while (remainingSteps > 0) {
      if (i > 3) {
        p.dead = true;
        this.gameoverReason = 'Энергия исчерпана';
        return;
      }
      if (p.energy[i] >= amount) {
        p.energy[i] -= amount;
        remainingSteps--;
      } else {
        p.energy[i] = 0;
        i++;
        // счётчик шагов не уменьшается при опустошении банка (по исходнику)
        // защита от зацикливания
        if (p.energy[0] + p.energy[1] + p.energy[2] + p.energy[3] <= 0) {
          p.dead = true;
          this.gameoverReason = 'Энергия исчерпана';
          return;
        }
      }
    }
  }

  private damageEquipment(): void {
    // При сильном уроне повреждается случайное устройство (упрощённо)
    const c = this.commander;
    const items: Array<() => void> = [
      () => { if (c.ecm) c.ecm = 0; },
      () => { if (c.fuelScoops) c.fuelScoops = 0; },
      () => { if (c.dockComputer) c.dockComputer = 0; },
      () => { if (c.energyBomb) c.energyBomb = 0; },
    ];
    const fn = items[this.rng.nextByte() % items.length];
    fn();
    this.message('ПОВРЕЖДЕНИЕ ОБОРУДОВАНИЯ!', 120, '#f88');
  }

  private updateSunInteractions(): void {
    const p = this.player;
    const sun = this.celestial.find((b) => b.kind === 'sun');
    if (sun) {
      const d = len(sub(p.pos, sun.pos));
      if (d < sun.radius * 0.7) {
        p.damageFront += 20;
        p.laserHeat = Math.min(160, p.laserHeat + 10);
      } else if (d < sun.radius * 1.6) {
        if (this.commander.fuelScoops) {
          p.fuelScoopTimer++;
          if (p.fuelScoopTimer >= 20) {
            p.fuelScoopTimer = 0;
            if (this.commander.fuel < MAX_FUEL) {
              this.commander.fuel += 1;
              this.message('ТОПЛИВНЫЙ КОВШ: +0.1 СВ. ГОДА', 80, '#8f8');
              this.sfx('scoop');
            }
          }
        } else {
          p.laserHeat = Math.min(160, p.laserHeat + 1);
        }
      }
    }
    // Столкновение с любой планетой системы уничтожает корабль.
    for (const b of this.celestial) {
      if (b.kind !== 'planet') continue;
      if (len(sub(p.pos, b.pos)) < b.radius * 0.9) {
        p.dead = true;
        this.gameoverReason = 'Столкновение с планетой';
        break;
      }
    }
  }

  private updateCelestial(): void {
    // Светила неподвижны в мировых координатах; при уходе игрока далеко —
    // оставляем их для фона (не удаляем).
  }

  // ------------------------------------------------------------- цели/оружие
  /** Глаз камеры: позиция игрока (вид от первого лица/со станции) или смещение для третьего лица. */
  getCameraEye(): Vec3 {
    if (this.cutscene) return this.cutsceneCamera().eye;
    if (this.mode === 'title') return { x: 0, y: 0, z: 0 };
    if (this.mode === 'flight' && this.view === VIEW_THIRD_PERSON) {
      const p = this.player;
      return add(
        p.pos,
        add(scale(p.basis.f, -THIRD_PERSON_BACK), scale(p.basis.d, -THIRD_PERSON_UP)),
      );
    }
    return this.player.pos;
  }

  /** Какая сторона корабля стреляет в текущем виде (третье лицо — передний лазер). */
  getViewLaserIndex(): number {
    return this.view === VIEW_THIRD_PERSON ? VIEW_FRONT : this.view;
  }

  /** Объект корабля игрока для рендера от третьего лица. */
  getPlayerShipObject(): SpaceObject {
    const p = this.player;
    const modelId = getSelectedPlayerShipModelId();
    const model = getModel(modelId);
    return {
      slot: -1,
      active: true,
      modelId,
      model,
      kind: 'ship',
      pos: p.pos,
      basis: p.basis,
      speed: p.flightSpeed,
      acceleration: p.thrustAccel ?? 0,
      energy: 0,
      maxEnergy: model.maxEnergy,
      flags: OBJ_ACTIVE_BIT,
      hostility: 0,
      target: 0,
      flags2: 0,
      cargoType: 0,
      laserTimer: 0,
      missileTargetSlot: -1,
      spinRate: 0,
      exploding: false,
      explodeTimer: 0,
      hitFlash: 0,
      radius: modelRadius(model),
      faction: 'trade',
      launchCount: 0,
    };
  }

  private viewBasis(): Basis {
    const b = this.player.basis;
    switch (this.view) {
      case VIEW_REAR: return { r: scale(b.r, -1), d: b.d, f: scale(b.f, -1) };
      case VIEW_LEFT: return { r: b.f, d: b.d, f: scale(b.r, -1) };
      case VIEW_RIGHT: return { r: scale(b.f, -1), d: b.d, f: b.r };
      case VIEW_THIRD_PERSON: {
        // Камера поднята вверх и отодвинута назад, смотрит вперёд с лёгким
        // наклоном вниз на точку перед кораблём: корабль виден сверху сзади.
        const eye = this.getCameraEye();
        const look = add(this.player.pos, scale(b.f, THIRD_PERSON_LOOK_AHEAD));
        const f = norm(sub(look, eye));
        const r = norm(cross(b.d, f));
        const d = norm(cross(f, r));
        return { r, d, f };
      }
      default: return b;
    }
  }

  getViewBasis(): Basis {
    if (this.cutscene) return this.cutsceneCamera().basis;
    return this.viewBasis();
  }

  /** Найти объект под прицелом в текущем виде (для лазера и захвата). */
  findAimTarget(maxRange: number, cone = 0.12): { slot: number; obj: SpaceObject; t: number } | null {
    const vb = this.viewBasis();
    const origin = this.view === VIEW_THIRD_PERSON ? this.getCameraEye() : this.player.pos;
    let best: { slot: number; obj: SpaceObject; t: number; score: number } | null = null;
    const consider = (slot: number, obj: SpaceObject): void => {
      if (!obj.active) return;
      if (obj.kind === 'missile') return;
      if (obj.special === 'jobFragment') return;
      const rel = sub(obj.pos, origin);
      const z = dot(rel, vb.f);
      if (z <= 0.15 || z > maxRange) return;
      const x = dot(rel, vb.r);
      const y = dot(rel, vb.d);
      const rad = Math.max(obj.radius, 0.25);
      const perp = Math.hypot(x, y);
      const angular = perp / z;
      const allowed = Math.atan(rad / z) + cone;
      if (Math.atan(angular) > allowed) return;
      // ближайший по глубине
      if (!best || z < best.t) {
        best = { slot, obj, t: z, score: angular };
      }
    };
    for (let i = 0; i <= MAX_SHIP_SLOTS; i++) {
      const obj = this.objects[i];
      if (!obj) continue;
      consider(i, obj);
    }
    // Крейсер тоже можно взять в прицел (попадания не наносят урона, но злят его).
    if (this.policeCruiser) {
      const c = this.policeCruiser;
      if (c.active && !c.exploding) consider(CRUISER_TARGET_SLOT, c);
    }
    // Стационарные объекты (астероиды с шахтой) тоже можно взять в прицел.
    for (let i = 0; i < this.stationaryObjects.length; i++) {
      const o = this.stationaryObjects[i];
      if (o && o.active && !o.exploding) consider(stationaryTargetSlot(i), o);
    }
    return best;
  }

  /** Прервать непрерывный луч игрока и убрать его из списка лучей. */
  private cancelPlayerBeam(): void {
    if (!this.playerBeam) return;
    const beam = this.playerBeam.beam;
    this.beams = this.beams.filter((b) => b !== beam);
    this.playerBeam = null;
  }

  /** Лучевой и супер лазер — непрерывный мощный луч; остальные — импульсные. */
  private isBeamLaserType(type: number): boolean {
    return type === 2 || type === 0x42;
  }

  /** Индекс очередной точки турели/орудия модели (hardpoints) по кругу; -1 — точек нет. */
  private nextHardpointIndex(obj: SpaceObject): number {
    const hp = obj.model.hardpoints;
    if (!hp || hp.length === 0) return -1;
    const cur = obj.laserMountIndex ?? 0;
    const idx = ((cur % hp.length) + hp.length) % hp.length;
    obj.laserMountIndex = (idx + 1) % hp.length;
    return idx;
  }

  /** Мировая позиция точки hardpoints по индексу (null, если точек нет). */
  private hardpointWorld(obj: SpaceObject, index: number): Vec3 | null {
    const hp = obj.model.hardpoints;
    if (!hp || hp.length === 0 || index < 0) return null;
    const point = hp[index % hp.length];
    return add(obj.pos, vecToWorld(obj.basis, point));
  }

  /** Точки турелей/орудий выбранной модели корабля игрока (или пустой список). */
  private playerHardpoints(): Vec3[] {
    return getModel(getSelectedPlayerShipModelId()).hardpoints ?? [];
  }

  /** Индекс очередной точки турели/орудия корабля игрока по кругу; -1 — точек нет. */
  private nextPlayerMountIndex(): number {
    const hp = this.playerHardpoints();
    if (hp.length === 0) return -1;
    const cur = this.player.laserMountIndex ?? 0;
    const idx = ((cur % hp.length) + hp.length) % hp.length;
    this.player.laserMountIndex = (idx + 1) % hp.length;
    return idx;
  }

  /** Мировая позиция точки турели/орудия корабля игрока (null, если точек нет). */
  private playerHardpointWorld(index: number): Vec3 | null {
    const hp = this.playerHardpoints();
    if (hp.length === 0 || index < 0) return null;
    return add(this.player.pos, vecToWorld(this.player.basis, hp[index % hp.length]));
  }

  /** Точка вылета луча относительно текущего вида (в экранных осях).
   *  В виде от третьего лица камера наклонена вниз, и оси вида не совпадают
   *  с осями корабля: вылет считаем в осях корпуса, иначе луч начинается
   *  под/внутри корпуса и просвечивает через него. */
  private laserMuzzle(vb: Basis, side: number, beam: boolean): Vec3 {
    const p = this.player;
    const axes = this.view === VIEW_THIRD_PERSON ? p.basis : vb;
    const rightOffset = beam ? 0 : side * PULSE_MOUNT_OFFSET;
    return add(
      p.pos,
      add(
        add(scale(axes.r, rightOffset), scale(axes.d, PULSE_MOUNT_DOWN)),
        scale(axes.f, PULSE_MUZZLE_FORWARD),
      ),
    );
  }

  /** Конечная точка луча: цель, точка под прицелом (третье лицо) или дистанция по курсу. */
  private laserEndPoint(vb: Basis, start: Vec3, target: SpaceObject | null, distance: number): Vec3 {
    if (target) return { ...target.pos };
    if (this.view === VIEW_THIRD_PERSON) {
      const aimPoint = add(this.getCameraEye(), scale(vb.f, 30));
      return add(start, scale(norm(sub(aimPoint, start)), distance));
    }
    // Из кабины свободный луч сходится точно в прицел (центр экрана).
    return add(this.player.pos, scale(vb.f, distance));
  }

  private firePlayerLaser(): void {
    const p = this.player;
    if (p.controlsLocked) return;
    if (p.laserHeat >= 0x90) {
      this.message('ЛАЗЕР ПЕРЕГРЕТ', 60, '#f88');
      return;
    }
    if (this.playerBeam) return;
    const laserType = this.commander.lasers[this.getViewLaserIndex()] ?? 0;
    if (!laserType) return;
    // расход
    p.energyDrain += 1;
    p.laserHeat = Math.min(160, p.laserHeat + 8 + (this.isBeamLaserType(laserType) ? 2 : 0));
    this.sfx('laser');
    const vb = this.viewBasis();
    const target = this.findAimTarget(BEAM_LASER_RANGE, 0.1);

    if (this.isBeamLaserType(laserType)) {
      // Лучевой лазер: мощный луч из очередной турели, держится 2 секунды и ведёт цель.
      const mountIndex = this.nextPlayerMountIndex();
      const start = this.playerHardpointWorld(mountIndex) ?? this.laserMuzzle(vb, 0, true);
      const end = this.laserEndPoint(vb, start, target?.obj ?? null, 14);
      const beam: LaserBeam = {
        from: start,
        to: end,
        age: 0,
        duration: BEAM_LASER_DURATION,
        color: [0.5, 0.88, 1.0],
        kind: 'beam',
        side: 0,
        impact: !!target,
        targetSlot: target?.slot,
      };
      this.beams.push(beam);
      this.playerBeam = {
        beam,
        framesLeft: BEAM_LASER_DURATION,
        tickTimer: 0,
        power: laserType === 0x42 ? SUPER_BEAM_TICK_POWER : BEAM_LASER_TICK_POWER,
        targetSlot: target ? target.slot : -1,
        targetRef: target ? target.obj : null,
        mountIndex,
      };
      return;
    }

    // Импульсный лазер: выстрелы по очереди из точек турелей модели (hardpoints),
    // а у моделей без них — по очереди с левого и правого ствола.
    const mountIndex = this.nextPlayerMountIndex();
    const mount = this.playerHardpointWorld(mountIndex);
    let side = 0;
    let start: Vec3;
    if (mount) {
      start = mount;
    } else {
      side = p.laserSide >= 0 ? 1 : -1;
      p.laserSide = -side;
      start = this.laserMuzzle(vb, side, false);
    }
    const power = laserType < 3 ? 15 : laserType === 3 ? 23 : 50;
    const end = this.laserEndPoint(vb, start, target?.obj ?? null, 12);
    this.beams.push({
      from: start,
      to: end,
      age: 0,
      duration: PULSE_LASER_DURATION,
      color: [1, 0.3, 0.3],
      kind: 'pulse',
      side,
      impact: !!target,
    });
    if (target) {
      this.hitObject(target.slot, power, 'laser');
    }
  }

  /** Ведение непрерывного луча игрока: привязка к цели, тики урона, окончание через 2 с. */
  private updatePlayerBeam(): void {
    const pb = this.playerBeam;
    if (!pb) return;
    const beam = pb.beam;
    const vb = this.viewBasis();
    const start = this.playerHardpointWorld(pb.mountIndex) ?? this.laserMuzzle(vb, 0, true);
    beam.from = start;
    let targetObj: SpaceObject | null = null;
    if (pb.targetSlot === CRUISER_TARGET_SLOT) {
      const c = this.policeCruiser;
      if (c && c.active && !c.exploding && c === pb.targetRef) targetObj = c;
    } else if (pb.targetSlot <= STATIONARY_SLOT_BASE) {
      const idx = stationaryIndexFromSlot(pb.targetSlot);
      const o = idx >= 0 ? this.stationaryObjects[idx] : null;
      if (o && o.active && !o.exploding && o === pb.targetRef) targetObj = o;
    } else if (pb.targetSlot >= 0 && this.objects[pb.targetSlot] === pb.targetRef) {
      targetObj = pb.targetRef;
    }
    // Цель держим только если она жива, в пределах дальности и впереди по текущему виду:
    // луч не должен бить по кораблю, ушедшему за спину или за камеру.
    const rel = targetObj ? sub(targetObj.pos, start) : null;
    const inFront = !!rel && dot(rel, vb.f) > 0.15;
    if (
      targetObj && targetObj.active && !targetObj.exploding && inFront
      && len(rel!) <= BEAM_LASER_RANGE
    ) {
      beam.to = { ...targetObj.pos };
      beam.impact = true;
      beam.targetSlot = pb.targetSlot;
    } else {
      // Цель потеряна — луч продолжает идти по курсу до конца своих двух секунд.
      pb.targetSlot = -1;
      pb.targetRef = null;
      beam.targetSlot = undefined;
      beam.impact = false;
      beam.to = this.laserEndPoint(vb, start, null, 14);
    }
    // Нагрев при удержании луча: +3/кадр против охлаждения -2/кадр (net +1).
    this.player.laserHeat = Math.min(160, this.player.laserHeat + 3);
    pb.framesLeft--;
    beam.age = BEAM_LASER_DURATION - pb.framesLeft;
    if (pb.targetSlot >= 0 || pb.targetSlot === CRUISER_TARGET_SLOT || pb.targetSlot <= STATIONARY_SLOT_BASE) {
      pb.tickTimer--;
      if (pb.tickTimer <= 0) {
        pb.tickTimer = BEAM_LASER_TICK_FRAMES;
        const slot = pb.targetSlot;
        this.hitObject(slot, pb.power, 'laser');
      }
    }
    if (pb.framesLeft <= 0) {
      this.beams = this.beams.filter((b) => b !== beam);
      this.playerBeam = null;
    }
  }

  /** Осколки, выбитые попаданием из цели: разлетаются и через время исчезают. */
  private spawnHitFragments(
    obj: SpaceObject,
    power: number,
    source: 'laser' | 'missile' | 'bomb',
    byPlayer: boolean,
  ): void {
    const baseCount = source === 'laser' ? 5 : source === 'missile' ? 10 : 14;
    const count = baseCount + Math.min(4, Math.floor(power / 12));
    // Осколки от выстрелов игрока немного отлетают в сторону камеры, от чужих —
    // просто в стороны от корпуса (не притягиваются к игроку через полсистемы).
    const p = this.player;
    const toPlayer = sub(p.pos, obj.pos);
    const tl = len(toPlayer);
    const bias = byPlayer && tl > 1e-4 ? scale(toPlayer, 1 / tl) : { x: 0, y: 0, z: 0 };
    const radius = Math.max(0.15, Math.min(1.5, obj.radius));
    const warm = source === 'laser' ? [1, 0.62, 0.28] as [number, number, number] : [1, 0.5, 0.2] as [number, number, number];
    // Ограничение общего числа осколков в больших битвах.
    const MAX_FRAGMENTS = 420;
    if (this.fragments.length + count > MAX_FRAGMENTS) {
      this.fragments.splice(0, this.fragments.length + count - MAX_FRAGMENTS);
    }
    for (let i = 0; i < count; i++) {
      const rx = (this.fxRng.nextByte() / 127.5 - 1);
      const ry = (this.fxRng.nextByte() / 127.5 - 1);
      const rz = (this.fxRng.nextByte() / 127.5 - 1);
      const rdir = norm(v3(rx, ry, rz));
      const speed = 0.045 + (this.fxRng.nextByte() / 255) * 0.16;
      const along = 0.02 + (this.fxRng.nextByte() / 255) * 0.05;
      const offset = radius * (0.25 + (this.fxRng.nextByte() / 255) * 0.75);
      const spark = this.fxRng.nextByte() / 255;
      this.fragments.push({
        pos: add(obj.pos, scale(rdir, offset)),
        vel: add(scale(bias, along), scale(rdir, speed)),
        age: 0,
        duration: 20 + Math.floor(this.fxRng.nextByte() % 22),
        size: 0.028 + spark * 0.055,
        color: spark > 0.55 ? [1, 0.92, 0.7] : warm,
        seed: (this.fxRng.nextByte() % 628) / 100,
        spin: ((this.fxRng.nextByte() % 2) === 0 ? -1 : 1) * (0.12 + spark * 0.35),
      });
    }
  }

  /** Шанс выстрела корабля битвы: в битве уравнен по ролям для баланса. */
  private battleLaserChance(obj: SpaceObject): number {
    if (obj.battleRole === 'capital') return 175;
    if (obj.battleRole === 'trader') return 150;
    return 160;
  }

  /** Множитель входящего урона: таргоны крепче, в битве — баланс по ролям. */
  private damageMultiplier(obj: SpaceObject): number {
    if (obj.kind !== 'ship') return 1;
    if (obj.battleRole === 'capital') {
      return obj.faction === 'thargoids' ? BATTLE_ARMOR.thargoidCapital : BATTLE_ARMOR.humanCapital;
    }
    if (obj.faction === 'thargoids') {
      return obj.battleSide === 'thargoids' ? BATTLE_ARMOR.thargoidRegular : THARGOID_DAMAGE_ARMOR;
    }
    if (obj.battleRole === 'fighter') return BATTLE_ARMOR.humanFighter;
    if (obj.battleRole === 'trader') return BATTLE_ARMOR.humanTrader;
    return 1;
  }

  /** Попадание по крейсеру: броня не пробивается, но крейсер переходит в боевой режим. */
  private hitCruiser(power: number, source: 'laser' | 'missile' | 'bomb', byPlayer: boolean): void {
    const c = this.policeCruiser;
    if (!c || !c.active || c.exploding) return;
    c.hitFlash = 8;
    this.spawnHitFragments(c, Math.min(15, power), source, byPlayer);
    this.sfx('hit');
    if (byPlayer) {
      this.message('КРЕЙСЕР НЕ ПОВРЕЖДЁН', 70, '#9cf');
      this.engageCruiser(-1, null, true);
    }
  }

  /** Попадание по стационарному астероиду с шахтой: он неразрушим, но
   *  открывает ответный огонь из системы защиты по напавшему. */
  private hitStationary(
    slot: number,
    power: number,
    source: 'laser' | 'missile' | 'bomb',
    byPlayer: boolean,
    attacker: SpaceObject | null = null,
  ): void {
    const idx = stationaryIndexFromSlot(slot);
    const o = idx >= 0 ? this.stationaryObjects[idx] : null;
    if (!o || !o.active || o.exploding) return;
    o.hitFlash = 8;
    // Астероид с шахтой не получает урона и не разрушается.
    o.energy = o.maxEnergy;
    this.spawnHitFragments(o, Math.min(24, power), source, byPlayer);
    this.sfx('hit');
    if (byPlayer) {
      this.engageMiningDefense(idx, -1, null);
    } else if (attacker) {
      this.engageMiningDefense(idx, attacker.slot, attacker);
    }
  }

  /** Включить систему защиты шахты: цель -1 (игрок) или слот корабля. */
  private engageMiningDefense(idx: number, targetSlot: number, targetRef: SpaceObject | null): void {
    const o = this.stationaryObjects[idx];
    if (!o || !o.active || o.exploding) return;
    o.defenseTargetSlot = targetSlot;
    o.defenseTargetRef = targetRef;
    if (!o.defenseWarned) {
      o.defenseWarned = true;
      const title = (o.customTitle ?? 'ШАХТА').toUpperCase();
      this.message(`${title}: ОБОРОНА ОТКРЫВАЕТ ОГОНЬ!`, 120, '#f88');
    }
  }

  /** Вражеский корабль для системы защиты шахты (пираты/таргоны). */
  private isMineDefenseEnemy(obj: SpaceObject): boolean {
    if (!obj.active || obj.exploding || obj.kind !== 'ship') return false;
    return obj.faction === 'pirates' || obj.faction === 'thargoids';
  }

  /** Ближайший вражеский корабль в радиусе действия обороны шахты. */
  private findMiningDefenseEnemy(o: SpaceObject): { slot: number; ref: SpaceObject; pos: Vec3 } | null {
    let best: { slot: number; ref: SpaceObject; pos: Vec3; dist: number } | null = null;
    for (let i = 1; i <= MAX_SHIP_SLOTS; i++) {
      const t = this.objects[i];
      if (!t || !this.isMineDefenseEnemy(t)) continue;
      const d = len(sub(t.pos, o.pos));
      if (d > MINE_DEFENSE_RANGE) continue;
      if (!best || d < best.dist) best = { slot: i, ref: t, pos: t.pos, dist: d };
    }
    return best ? { slot: best.slot, ref: best.ref, pos: best.pos } : null;
  }

  /** Выбор шахты для атаки вражеским кораблём: ближайший астероид с шахтой
   *  в радиусе, если он ближе игрока. */
  private pickMiningAsteroidForPirate(obj: SpaceObject): number {
    let best = -1;
    let bestD = MINE_PIRATE_ATTACK_RANGE;
    for (let i = 0; i < this.stationaryObjects.length; i++) {
      const a = this.stationaryObjects[i];
      if (!a || !a.active || a.exploding || a.special !== 'miningAsteroid') continue;
      const d = len(sub(a.pos, obj.pos));
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best < 0) return -1;
    const dp = len(sub(this.player.pos, obj.pos));
    if (!this.player.dead && dp < bestD) return -1;
    return best;
  }

  /** Оборона шахт: 4 лазерные турели доворачиваются к напавшему и стреляют,
   *  пока цель жива и в радиусе действия. */
  private updateMiningDefenses(): void {
    const p = this.player;
    for (let idx = 0; idx < this.stationaryObjects.length; idx++) {
      const o = this.stationaryObjects[idx];
      if (!o || !o.active || o.exploding || o.special !== 'miningAsteroid') continue;
      const mounts = o.model.hardpoints ?? [];
      if (mounts.length === 0) continue;
      if (!o.turretDirs || o.turretDirs.length !== mounts.length) {
        o.turretDirs = mounts.map((hp) => {
          const horiz = Math.hypot(hp.x, hp.z) || 1;
          return norm(v3(hp.x, -0.3 * horiz, hp.z));
        });
      }
      let targetPos: Vec3 | null = null;
      let targetSlot: number | null = null;
      if (o.defenseTargetSlot !== undefined) {
        if (o.defenseTargetSlot === -1) {
          if (!p.dead) {
            targetPos = p.pos;
            targetSlot = -1;
          }
        } else {
          const t = this.objects[o.defenseTargetSlot];
          if (t && t.active && !t.exploding && t === o.defenseTargetRef) {
            targetPos = t.pos;
            targetSlot = o.defenseTargetSlot;
          }
        }
        // Цель потеряна или ушла из радиуса — ищем другой вражеский корабль.
        if (targetPos && len(sub(targetPos, o.pos)) > MINE_DEFENSE_RANGE) {
          targetPos = null;
          targetSlot = null;
        }
        if (!targetPos) {
          const alt = this.findMiningDefenseEnemy(o);
          if (alt) {
            o.defenseTargetSlot = alt.slot;
            o.defenseTargetRef = alt.ref;
            targetPos = alt.pos;
            targetSlot = alt.slot;
          } else {
            o.defenseTargetSlot = undefined;
            o.defenseTargetRef = null;
            o.defenseWarned = false;
          }
        }
      }
      if (!targetPos || targetSlot === null) {
        // Нет цели — турели плавно возвращаются в исходное положение.
        for (let k = 0; k < mounts.length; k++) {
          const hp = mounts[k];
          const horiz = Math.hypot(hp.x, hp.z) || 1;
          const rest = norm(v3(hp.x, -0.3 * horiz, hp.z));
          o.turretDirs[k] = this.rotateVecToward(o.turretDirs[k], rest, MINE_DEFENSE_TURRET_TURN);
        }
        continue;
      }
      for (let k = 0; k < mounts.length; k++) {
        const pivotWorld = add(o.pos, vecToWorld(o.basis, mounts[k]));
        const desiredLocal = worldToLocal(o.basis, norm(sub(targetPos, pivotWorld)));
        o.turretDirs[k] = this.rotateVecToward(o.turretDirs[k], desiredLocal, MINE_DEFENSE_TURRET_TURN);
      }
      if (o.defenseTimer === undefined) o.defenseTimer = 0;
      if (o.defenseTimer > 0) {
        o.defenseTimer--;
        continue;
      }
      const li = (o.defenseLaserIndex ?? 0) % mounts.length;
      const pivot = mounts[li];
      const pivotWorld = add(o.pos, vecToWorld(o.basis, pivot));
      const desired = worldToLocal(o.basis, norm(sub(targetPos, pivotWorld)));
      const dir = norm(o.turretDirs[li]);
      if (dot(dir, desired) < 0.985) continue; // ждём доворота
      o.defenseLaserIndex = (li + 1) % mounts.length;
      o.defenseTimer = MINE_DEFENSE_FIRE_INTERVAL + (this.rng.nextByte() % 6);
      const barrel = Math.max(0.12, o.radius * 0.15);
      const from = add(pivotWorld, vecToWorld(o.basis, scale(dir, barrel)));
      if (targetSlot === -1) {
        const to = add(p.pos, vecToWorld(p.basis, v3(0, 0, 0.1)));
        this.beams.push({ from, to, age: 0, duration: 7, color: [0.55, 0.8, 1] });
        this.sfx('enemyLaser');
        if (p.cloakActive) continue;
        const rel = sub(o.pos, p.pos);
        const local = worldToLocal(p.basis, rel);
        if (local.z > 0) p.damageFront += MINE_DEFENSE_LASER_DAMAGE;
        else p.damageRear += MINE_DEFENSE_LASER_DAMAGE;
      } else {
        const t = this.objects[targetSlot];
        if (!t || !t.active || t.exploding) continue;
        this.beams.push({ from, to: { ...t.pos }, age: 0, duration: 7, color: [0.55, 0.8, 1] });
        this.sfx('enemyLaser');
        this.hitObject(targetSlot, MINE_DEFENSE_LASER_DAMAGE, 'laser', false, undefined, o);
      }
    }
  }

  // ---------------------------------------------------- стыковка с шахтой
  /** Проверка приближения к шахте: предложить стыковку. */
  private updateMineDockPrompt(): void {
    const p = this.player;
    if (
      this.mode !== 'flight' || p.dead || p.controlsLocked || p.tunnelPhase !== 0
      || p.jumpFrames > 0 || p.jActive || this.fastTravelActive
      || this.overlay || this.cutscene || this.battleOffer || this.mineDockOffer || this.mineDock
    ) return;
    // Сброс отказа, когда игрок отлетел от шахты.
    if (this.mineOfferDeclined !== null) {
      const prev = this.stationaryObjects[this.mineOfferDeclined];
      if (!prev || !prev.active || len(sub(prev.pos, p.pos)) > MINE_DOCK_RELEASE_RANGE) {
        this.mineOfferDeclined = null;
      }
    }
    let best: { index: number; o: SpaceObject; dist: number } | null = null;
    for (let i = 0; i < this.stationaryObjects.length; i++) {
      const o = this.stationaryObjects[i];
      if (!o || !o.active || o.exploding || o.special !== 'miningAsteroid') continue;
      // Атакующая игрока шахта стыковку не предлагает.
      if (o.defenseTargetSlot === -1) continue;
      const rel = sub(o.pos, p.pos);
      const d = len(rel);
      if (d > MINE_DOCK_PROMPT_RANGE) continue;
      // Слишком близко (уже столкновение) — не предлагаем; и только спереди по курсу.
      if (d <= o.radius + 1.0) continue;
      if (dot(rel, p.basis.f) <= 0) continue;
      if (!best || d < best.dist) best = { index: i, o, dist: d };
    }
    if (!best) return;
    if (this.mineOfferDeclined === best.index) return;
    const o = best.o;
    const asteroidName = o.asteroidName ?? '—';
    this.mineDockOffer = {
      asteroidIndex: best.index,
      mineName: o.customTitle ?? `Шахта «${asteroidName}»`,
      asteroidName,
      resource: o.resource ?? 'Минералы',
    };
    this.sfx('beep');
  }

  /** Игрок согласился на стыковку с шахтой: автопилот шахты ведёт корабль в ангар. */
  acceptMineDockOffer(): void {
    const offer = this.mineDockOffer;
    if (!offer) return;
    this.mineDockOffer = null;
    const o = this.stationaryObjects[offer.asteroidIndex];
    if (!o || !o.active || o.exploding) return;
    const p = this.player;
    this.cancelPlayerBeam();
    const outDir = len(sub(p.pos, o.pos)) > 1e-4 ? norm(sub(p.pos, o.pos)) : { x: 0, y: 0, z: 1 };
    const approachPoint = add(o.pos, scale(outDir, o.radius + 3.0));
    const dockPoint = add(o.pos, scale(outDir, o.radius * 0.9));
    this.mineDock = {
      asteroidIndex: offer.asteroidIndex,
      elapsed: 0,
      duration: MINE_AUTODOCK_FRAMES,
      startPos: { ...p.pos },
      startBasis: cloneBasis(p.basis),
      outDir,
      approachPoint,
      dockPoint,
    };
    this.mineDockOutDir = { ...outDir };
    p.controlsLocked = true;
    p.flightSpeed = 0;
    p.inputSpeed = 0;
    p.inputYaw = 0;
    p.inputPitch = 0;
    p.flightYaw = 0;
    p.flightPitch = 0;
    p.jActive = false;
    this.fastTravelActive = false;
    this.message(`КОМПЬЮТЕР ШАХТЫ: АВТОМАТИЧЕСКАЯ СТЫКОВКА (${offer.mineName.toUpperCase()})`, 180, '#8ef');
    this.sfx('beep');
  }

  /** Игрок отказался от стыковки: не спрашивать, пока он не отлетит от шахты. */
  declineMineDockOffer(): void {
    const offer = this.mineDockOffer;
    if (!offer) return;
    this.mineDockOffer = null;
    this.mineOfferDeclined = offer.asteroidIndex;
    this.message('СТЫКОВКА ОТМЕНЕНА', 100, '#8ea3c9');
    this.sfx('beep');
  }

  /** Кадр автоматической стыковки: подлёт к шахте и вход в ангар. */
  private updateMineDocking(): void {
    const d = this.mineDock;
    if (!d) return;
    const o = this.stationaryObjects[d.asteroidIndex];
    if (!o || !o.active) {
      this.mineDock = null;
      this.player.controlsLocked = false;
      return;
    }
    const p = this.player;
    d.elapsed++;
    const t = Math.min(1, d.elapsed / Math.max(1, d.duration));
    const phaseEnd = 0.72;
    const startDist = len(sub(d.startPos, o.pos));
    const approachDist = len(sub(d.approachPoint, o.pos));
    if (startDist > approachDist + 1e-3) {
      if (t < phaseEnd) {
        const u = t / phaseEnd;
        const k = u * u * (3 - 2 * u);
        p.pos = add(d.startPos, scale(sub(d.approachPoint, d.startPos), k));
      } else {
        const u = (t - phaseEnd) / (1 - phaseEnd);
        const k = u * u * (3 - 2 * u);
        p.pos = add(d.approachPoint, scale(sub(d.dockPoint, d.approachPoint), k));
      }
    } else {
      // Игрок уже ближе точки подхода (крупный астероид/близкий старт) —
      // ведём сразу к ангару, не отводя корабль назад.
      const k = t * t * (3 - 2 * t);
      p.pos = add(d.startPos, scale(sub(d.dockPoint, d.startPos), k));
    }
    const toCenter = sub(o.pos, p.pos);
    if (len(toCenter) > 0.15) {
      const desiredF = norm(toCenter);
      steerBasisToward(p.basis, desiredF, 0.09);
      orthonormalize(p.basis);
    }
    if (d.elapsed >= d.duration) this.finishMineDocking(d.asteroidIndex);
  }

  private finishMineDocking(index: number): void {
    this.mineDock = null;
    const p = this.player;
    p.controlsLocked = false;
    p.jActive = false;
    this.pauseFlight();
    this.overlay = null;
    this.mode = 'station';
    this.dockedMineIndex = index;
    this.mineOfferDeclined = null;
    this.docked = {
      tab: 'main', selected: 0, quantityText: '', message: 'СТЫКОВКА С ШАХТОЙ ЗАВЕРШЕНА', messageFrames: 180,
      laserType: 0, direction: 0, marketSide: 'buy',
    };
    this.sfx('docked');
  }

  /** Выход из ангара шахты: корабль появляется у её поверхности. */
  private launchFromMine(silent = false): void {
    const idx = this.dockedMineIndex;
    const o = idx !== null ? this.stationaryObjects[idx] : null;
    this.dockedMineIndex = null;
    this.mode = 'flight';
    this.overlay = null;
    this.mineDock = null;
    this.mineDockOffer = null;
    this.cancelPlayerBeam();
    this.pauseFlight();
    const p = this.player;
    p.dead = false;
    p.tunnelPhase = 0;
    p.tunnelFrames = 0;
    p.controlsLocked = false;
    p.stationZone = false;
    p.jActive = false;
    p.warpFx = null;
    p.ecmTimer = 0;
    if (o && o.active) {
      const outDir = this.mineDockOutDir && len(this.mineDockOutDir) > 0.1
        ? norm(this.mineDockOutDir)
        : norm(vecToWorld(o.basis, o.model.hangarBays?.[0] ?? v3(0, 0, 1)));
      const surface = add(o.pos, scale(outDir, o.radius * 0.92));
      p.pos = add(surface, scale(outDir, 2.2));
      const f = outDir;
      const up = Math.abs(f.y) > 0.95 ? v3(1, 0, 0) : v3(0, 1, 0);
      let r = cross(up, f);
      if (len(r) < 1e-5) r = v3(1, 0, 0);
      r = norm(r);
      p.basis = { r, d: norm(cross(f, r)), f };
      p.flightSpeed = 8;
      p.inputSpeed = 8 << 8;
      this.mineOfferDeclined = idx;
      // Шахта не стреляет в только что выпущенного игрока.
      if (o.defenseTargetSlot === -1) {
        o.defenseTargetSlot = undefined;
        o.defenseTargetRef = null;
        o.defenseWarned = false;
      }
    } else {
      p.pos = v3(0, 0, 0);
      p.basis = identityBasis();
      p.flightSpeed = 0;
      p.inputSpeed = 0;
    }
    if (!silent) {
      this.message('УДАЧНОГО ПОЛЁТА, КОМАНДОР!', 180, '#8ef');
      this.sfx('launch');
    }
  }

  /** Информация о шахте, в ангаре которой находится игрок. */
  getMineHangarInfo(): { mineName: string; asteroidName: string; resource: string; description: string } | null {
    if (this.dockedMineIndex === null) return null;
    const o = this.stationaryObjects[this.dockedMineIndex];
    if (!o || !o.active) return null;
    const asteroidName = (o.asteroidName
      ?? (o.customTitle ?? '').replace(/^Шахта «/, '').replace(/»$/, '')) || '—';
    return {
      mineName: o.customTitle ?? `Шахта «${asteroidName}»`,
      asteroidName: asteroidName || '—',
      resource: o.resource ?? 'Минералы',
      description: o.customDescription ?? o.model.description,
    };
  }

  /** Доступный контракт шахты на перевозку добываемого ресурса. */
  getMineDeliveryOffer(): MineDeliveryOffer | null {
    const info = this.getMineHangarInfo();
    if (!info || this.dockedMineIndex === null) return null;
    const systems = this.getGalaxySystems()
      .filter((s) => this.systemOwner(s.x, s.y) !== 'thargoids')
      .map((s) => ({ seed: s.seed, name: s.name, x: s.x, y: s.y }));
    return generateMineDeliveryOffer({
      systemSeed: this.commander.systemSeed,
      galaxyIndex: this.galaxyIndex,
      asteroidIndex: this.dockedMineIndex,
      mineName: info.mineName,
      asteroidName: info.asteroidName,
      resource: info.resource,
      systems,
    });
  }

  /** Занято под контракт шахты (тонн). */
  mineCargoTons(): number {
    return this.mineDelivery ? this.mineDelivery.tons : 0;
  }

  /** Взять контракт шахты на перевозку добытого ресурса за оплату. */
  acceptMineDelivery(): { ok: boolean; message?: string; error?: string } {
    if (this.mode !== 'station' || this.dockedMineIndex === null) {
      return { ok: false, error: 'Контракты шахты доступны только в ангаре шахты' };
    }
    if (this.mineDelivery) return { ok: false, error: 'Уже есть активный контракт шахты' };
    const offer = this.getMineDeliveryOffer();
    if (!offer) return { ok: false, error: 'Нет доступного контракта' };
    const c = this.commander;
    if (c.freeCargo < offer.tons) return { ok: false, error: `Не хватает места в трюме: нужно ${offer.tons} т` };
    c.freeCargo -= offer.tons;
    this.mineDelivery = cloneMineDelivery(offer);
    const msg = `КОНТРАКТ ПРИНЯТ: ${offer.tons} т «${offer.resource}» → система ${offer.destName}`;
    this.docked.message = msg;
    this.docked.messageFrames = 260;
    this.message(msg, 220, '#8ef');
    this.sfx('ok');
    return { ok: true, message: msg };
  }

  /** Отменить контракт шахты (груз возвращается в трюм). */
  abandonMineDelivery(): { ok: boolean; message?: string; error?: string } {
    const d = this.mineDelivery;
    if (!d) return { ok: false, error: 'Нет активного контракта шахты' };
    const cap = cargoCapacity(this.commander);
    const maxFree = Math.max(0, cap - cargoUsed(this.commander));
    this.commander.freeCargo = Math.min(255, Math.min(maxFree, this.commander.freeCargo + d.tons));
    this.mineDelivery = null;
    const msg = 'КОНТРАКТ ШАХТЫ ОТМЕНЁН';
    if (this.mode === 'station') {
      this.docked.message = msg;
      this.docked.messageFrames = 220;
    }
    this.message(msg, 160, '#ffd166');
    this.sfx('beep');
    return { ok: true, message: msg };
  }

  /** Доставка ресурса шахты на станцию целевой системы. */
  private checkMineDeliveryOnDock(): void {
    const d = this.mineDelivery;
    if (!d) return;
    if (!this.sameSeed(this.commander.systemSeed, d.destSeed)) return;
    const cap = cargoCapacity(this.commander);
    const maxFree = Math.max(0, cap - cargoUsed(this.commander));
    this.commander.freeCargo = Math.min(255, Math.min(maxFree, this.commander.freeCargo + d.tons));
    this.addCash(d.reward);
    this.mineDelivery = null;
    const msg = `ГРУЗ ДОСТАВЛЕН: ${d.resource} (${d.tons} т) · +${formatCredits(d.reward)}`;
    this.message(msg, 280, '#8f8');
    if (this.mode === 'station') {
      this.docked.message = msg;
      this.docked.messageFrames = 320;
    }
    this.sfx('ok');
  }

  // ------------------------------------------- сигнализация столкновений
  /**
   * Оценка угрозы столкновения с опасными объектами (станция, корабли,
   * астероиды, шахты, крейсер, ракеты, планета, светило): прогноз
   * сближения по относительной скорости на несколько секунд вперёд.
   */
  private updateCollisionAlarm(): void {
    const p = this.player;
    if (
      p.dead || p.tunnelPhase !== 0 || p.controlsLocked || p.jumpFrames > 0
      || p.jActive || this.fastTravelActive || this.mode !== 'flight'
    ) {
      this.collisionAlarmActive = false;
      this.collisionAlarmLabel = '';
      this.collisionAlarmFrames = 0;
      this.collisionAlarmSfxTimer = 0;
      return;
    }
    const pMove = ((2 * (p.flightSpeed + 1)) / 256) * FLIGHT_SPEED_SCALE;
    const pVel = scale(p.basis.f, pMove);
    const horizon = COLLISION_ALARM_FRAMES;
    let bestT = Infinity;
    let bestLabel = '';
    const consider = (pos: Vec3, vel: Vec3, radius: number, label: string): void => {
      const rel = sub(pos, p.pos);
      const relVel = sub(vel, pVel);
      const v2 = dot(relVel, relVel);
      const t = v2 < 1e-10 ? 0 : -dot(rel, relVel) / v2;
      // Объект уже позади (расходимся) — угрозы нет.
      if (t < 0) return;
      const tc = Math.min(t, horizon);
      const closest = add(rel, scale(relVel, tc));
      if (len(closest) <= radius + 0.12) {
        const tt = Math.max(0, tc);
        if (tt < bestT) { bestT = tt; bestLabel = label; }
      }
    };
    const still = v3(0, 0, 0);
    // Светила и планеты.
    for (const b of this.celestial) {
      if (b.kind === 'planet') {
        consider(b.pos, still, b.radius * 0.9 + 0.3, (b.name ?? 'Планета').toUpperCase());
      } else {
        consider(b.pos, still, b.radius * 0.7 + 0.3, 'СВЕТИЛО');
      }
    }
    // Станция / таргонская база.
    const st = this.objects[0];
    if (st && st.active && !st.exploding) {
      const r = Math.max(st.radius, st.model.collision / 256) + 0.2;
      consider(st.pos, still, r, st.customTitle ?? (st.thargoidBase ? 'ТАРГОНСКАЯ БАЗА' : 'СТАНЦИЯ'));
    }
    // Корабли, обычные астероиды, вражеские ракеты.
    for (let i = 1; i <= MAX_SHIP_SLOTS; i++) {
      const o = this.objects[i];
      if (!o || !o.active || o.exploding) continue;
      if (o.kind === 'ship') {
        const vel = o.jumpAnim ? still : scale(o.basis.f, (o.speed / 128) * FLIGHT_SPEED_SCALE);
        const r = Math.max(o.radius, o.model.collision / 256) + 0.15;
        consider(o.pos, vel, r, (o.customTitle ?? o.model.title).toUpperCase());
      } else if (o.kind === 'asteroid') {
        const r = Math.max(o.radius, o.model.collision / 256) + 0.15;
        consider(o.pos, still, r, (o.customTitle ?? o.model.title).toUpperCase());
      } else if (o.kind === 'missile' && o.missileTargetSlot === -1) {
        const vel = scale(o.basis.f, (o.speed / 128) * FLIGHT_SPEED_SCALE);
        consider(o.pos, vel, o.radius + 0.2, 'РАКЕТА');
      }
    }
    // Шахты на астероидах (столкновение уничтожает корабль).
    for (const o of this.stationaryObjects) {
      if (!o || !o.active || o.exploding || o.special !== 'miningAsteroid') continue;
      consider(o.pos, still, o.radius + 0.55 + 0.15, (o.customTitle ?? 'ШАХТА').toUpperCase());
    }
    // Полицейский крейсер.
    if (this.policeCruiser && this.policeCruiser.active) {
      consider(this.policeCruiser.pos, still, this.policeCruiser.radius + 0.4, 'ПОЛИЦЕЙСКИЙ КРЕЙСЕР');
    }
    this.collisionAlarmActive = bestLabel !== '';
    this.collisionAlarmLabel = bestLabel;
    this.collisionAlarmFrames = bestLabel ? Math.max(0, Math.floor(bestT)) : 0;
    if (this.collisionAlarmActive) {
      if (this.collisionAlarmSfxTimer <= 0) {
        this.sfx('alarm');
        this.collisionAlarmSfxTimer = COLLISION_ALARM_SFX_INTERVAL;
      } else {
        this.collisionAlarmSfxTimer--;
      }
    } else {
      this.collisionAlarmSfxTimer = 0;
    }
  }

  private hitObject(
    slot: number,
    power: number,
    source: 'laser' | 'missile' | 'bomb',
    byPlayer = true,
    attackerSide?: 'human' | 'thargoids',
    attacker: SpaceObject | null = null,
  ): void {
    if (slot === CRUISER_TARGET_SLOT) {
      this.hitCruiser(power, source, byPlayer);
      return;
    }
    if (slot <= STATIONARY_SLOT_BASE) {
      this.hitStationary(slot, power, source, byPlayer, attacker);
      return;
    }
    const obj = this.objects[slot];
    if (!obj || !obj.active) return;
    // Осколки особого астероида задания не уничтожаются огнём — их нужно подобрать.
    if (obj.special === 'jobFragment') return;
    obj.hitFlash = 8;
    if (obj.special === 'jobAsteroid') {
      // Особый астероид задания: обычный урон, без агрессии и без спецфлагов станции.
      if (obj.exploding) return;
      obj.energy = Math.max(0, obj.energy - power);
      this.spawnHitFragments(obj, power, source, byPlayer);
      this.sfx('hit');
      if (obj.energy <= 0) this.destroyObject(slot, source, byPlayer, attackerSide);
      return;
    }
    if (obj.kind === 'station' && obj.thargoidBase) {
      // Таргонская база разрушаема: наносим урон и взрываем при нуле энергии.
      if (obj.exploding) return;
      obj.energy = Math.max(0, obj.energy - power);
      this.spawnHitFragments(obj, power, source, byPlayer);
      this.sfx('hit');
      if (obj.energy <= 0) {
        this.destroyObject(slot, source, byPlayer, attackerSide);
      }
      return;
    }
    if (obj.kind === 'station' || obj.flags2 & F2_SPECIAL_BIT) {
      if (obj.kind === 'station') {
        this.message('СТАНЦИЯ НЕ ПОВРЕЖДЕНА', 80, '#f88');
        // Атака станции: крейсер и защитники поднимаются по тревоге, а
        // гражданский трафик перестаёт вылетать со станции.
        this.stationAttackTimer = STATION_ATTACK_COOLDOWN;
        if (byPlayer) {
          if (this.policeCruiser && this.policeCruiser.active) {
            // Крейсер переходит в боевой режим и шлёт полицию тройками.
            this.engageCruiser(-1, null, true);
          } else if (source === 'laser' && this.isStationProtected() && !(obj.hostility & OBJ_HOSTILE_BIT)) {
            // без крейсера (пиратская/таргонидская станция) — старый вылет со станции
            this.summonPolice(-1);
          }
        }
      }
      return;
    }
    if (obj.energy === 0xff || obj.exploding) return;
    const wasHostile = (obj.hostility & OBJ_HOSTILE_BIT) !== 0;
    // Броня: таргоны крепче, а в битве прочность сбалансирована по ролям.
    const armor = this.damageMultiplier(obj);
    const effectivePower = armor < 1 ? Math.max(1, Math.round(power * armor)) : power;
    // Энергия корабля — байт 0..255 (255 — служебное «неуязвим»): считаем
    // урон без ложного срабатывания на энергиях больше 128.
    obj.energy = Math.max(0, obj.energy - effectivePower);
    this.spawnHitFragments(obj, effectivePower, source, byPlayer);
    // агрессия: атакованный корабль становится враждебным (но союзный
    // имперский корабль в битве не должен становиться врагом игроку из-за
    // огня таргонов)
    if (byPlayer || obj.battleSide !== 'human') obj.hostility |= OBJ_HOSTILE_BIT;
    if (byPlayer) {
      if (obj.faction === 'trade' || obj.faction === 'empire') {
        if (source === 'laser') {
          this.commander.legalStatus = Math.min(255, this.commander.legalStatus + 1);
        }
      }
      // Огонь по мирному кораблю (не пират, не таргон) — крейсер переходит в бой с игроком.
      const peaceful = obj.kind === 'ship'
        && obj.faction !== 'pirates'
        && obj.faction !== 'thargoids';
      if (peaceful) {
        if (this.policeCruiser && this.policeCruiser.active) {
          this.engageCruiser(-1, null, true);
        } else if (
          source === 'laser' &&
          !wasHostile &&
          this.isStationProtected()
        ) {
          // без крейсера — старый вылет защиты станции в её зоне
          this.summonPolice(-1);
        }
      }
    }
    if (obj.energy <= 0) {
      // энергия исчерпана — уничтожение
      this.destroyObject(slot, source, byPlayer, attackerSide);
    }
  }

  destroyObject(
    slot: number,
    source: 'laser' | 'missile' | 'bomb',
    byPlayer = true,
    attackerSide?: 'human' | 'thargoids',
  ): void {
    void source;
    const obj = this.objects[slot];
    if (!obj || !obj.active) return;
    if (obj.kind === 'station' && !obj.thargoidBase) return;
    const isThargoidBase = obj.kind === 'station' && !!obj.thargoidBase;
    obj.energy = 0;
    obj.flags |= OBJ_DESTROY_BIT;
    obj.exploding = true;
    obj.explodeTimer = 30;
    obj.flags &= ~OBJ_ACTIVE_BIT;
    this.explosions.push({
      pos: { ...obj.pos },
      age: 0,
      duration: 45,
      radius: 0.1,
      maxRadius: Math.max(0.6, obj.radius * (isThargoidBase ? 4 : 1.8)),
    });
    this.sfx('explosion');
    if (isThargoidBase) {
      // Глобальное событие: база уничтожена (запоминаем систему).
      this.destroyedThargoidBases.add(this.commander.systemSeed.join(','));
      if (this.activeBattleHere() && this.war.battle && (byPlayer || attackerSide === 'human')) {
        this.war.battle.humanScore += 3;
      }
      if (byPlayer) {
        this.addCash(THARGOID_BASE_REWARD);
        this.message('ТАРГОНСКАЯ БАЗА УНИЧТОЖЕНА! +5000 CR', 300, '#8f8');
        this.sfx('ok');
      }
      // Оставшиеся патрульные корабли теряют орбиту и атакуют игрока.
      for (const o of this.objects) {
        if (o && o.patrol) o.patrol = undefined;
      }
      if (this.player.stationZone) this.player.stationZone = false;
    }
    // награда и рейтинг (только за победы самого игрока; полиция награды не приносит)
    if (obj.kind === 'ship') {
      if (this.activeBattleHere() && this.war.battle) {
        const battle = this.war.battle;
        if (byPlayer) {
          // Вклад игрока в исход битвы за систему.
          if (obj.faction === 'thargoids') battle.humanScore += 1;
          else if (obj.faction === 'empire' || obj.faction === 'trade') battle.thargoidScore += 1;
        } else if (attackerSide === 'human' && obj.faction === 'thargoids') {
          battle.humanScore += 1;
        } else if (attackerSide === 'thargoids' && (obj.faction === 'empire' || obj.faction === 'trade')) {
          battle.thargoidScore += 1;
        }
      }
      if (byPlayer) {
        const bounty = obj.model.bounty;
        if (bounty) {
          this.addCash(bounty * 10);
          this.message(`ПРЕМИЯ: ${(bounty / 10).toFixed(1)} CR`, 120, '#8f8');
        }
        this.addRating(Math.floor(obj.model.rating / 2));
        if (obj.faction === 'empire' || obj.faction === 'trade') {
          this.commander.legalStatus = Math.min(255, this.commander.legalStatus + 2);
        }
      }
      // груз из уничтоженного корабля
      if (obj.model.cargo && this.rng.nextByte() < 180) {
        this.spawnCargoDrop(obj.pos, obj.model.cargo);
      }
    } else if (obj.kind === 'asteroid') {
      if (obj.special === 'jobAsteroid') {
        this.onJobAsteroidDestroyed(obj);
      } else {
        this.spawnCargoDrop(obj.pos, 5); // минералы
      }
    }
    // снять цели ракет
    for (let i = 0; i < OBJECT_SLOT_COUNT; i++) {
      const o = this.objects[i];
      if (o && o.missileTargetSlot === slot) {
        o.missileTargetSlot = -1;
        o.active = false;
      }
    }
    if (this.player.aimState === 2 && this.player.missileTarget === slot) {
      this.player.aimState = 0;
      this.player.missileTarget = 0;
    }
    this.onObjectDestroyed(obj);
  }

  addCash(tenths: number): void {
    const c = this.commander;
    let total = c.cashHigh * 10000 + c.cashLow + tenths;
    if (total < 0) total = 0;
    c.cashHigh = Math.floor(total / 10000) & 0xffff;
    c.cashLow = total % 10000;
  }

  private spawnCargoDrop(pos: Vec3, cargoModelOrType: number): void {
    const slot = this.findFreeSlot();
    if (slot < 0) return;
    // cargoModelOrType: для кораблей FModel.Cargo — код груза (1..15?), иначе модель
    let modelId: number;
    let cargoType: number;
    if (cargoModelOrType >= 3 && cargoModelOrType <= 5) {
      modelId = cargoModelOrType;
      cargoType = modelId === 5 ? 12 : (this.rng.nextByte() & 0x0f);
    } else {
      modelId = 4;
      cargoType = Math.max(0, Math.min(12, (cargoModelOrType & 0x0f) - 1));
    }
    const obj = this.spawnObject(slot, modelId, {
      pos: { ...pos },
      flags2: F2_SCOOP_BIT,
      kind: 'cargo',
      cargoType: Math.max(0, Math.min(16, cargoType)),
      flags: OBJ_ACTIVE_BIT | OBJ_LASER_BIT,
    });
    // немного скорости в сторону
    obj.speed = 4 + (this.rng.nextByte() & 7);
    obj.basis = identityBasis();
    rotateBasis(obj.basis, norm(sub(this.player.pos, pos)), Math.PI);
  }

  private cycleMissileTarget(): void {
    const p = this.player;
    if (p.aimState === 2 && p.missileTarget) {
      p.aimState = 0;
      p.missileTarget = 0;
      this.message('ЦЕЛЬ СНЯТА', 80);
      this.sfx('beep');
      return;
    }
    const t = this.findAimTarget(40, 0.25);
    if (t) {
      p.aimState = 2;
      p.missileTarget = t.slot;
      this.message(`ЦЕЛЬ ЗАХВАЧЕНА: ${t.obj.model.title.toUpperCase()}`, 120, '#ff8');
      this.sfx('lock');
    } else {
      p.aimState = 1;
      p.missileTarget = 0;
      this.message('ПОИСК ЦЕЛИ...', 80);
      this.sfx('beep');
    }
  }

  private fireMissile(): void {
    const p = this.player;
    if (this.commander.missiles <= 0) {
      this.message('РАКЕТ НЕТ', 80, '#f88');
      return;
    }
    if (p.aimState !== 2 || !p.missileTarget) {
      this.message('ЦЕЛЬ НЕ ЗАХВАЧЕНА', 80, '#f88');
      this.sfx('error');
      return;
    }
    this.spawnMissile(p.missileTarget);
  }

  private activateEcm(): void {
    const c = this.commander;
    if (!c.ecm) {
      this.message('E.C.M. НЕ УСТАНОВЛЕНА', 80, '#f88');
      return;
    }
    if (this.player.ecmTimer > 0) return;
    this.player.ecmTimer = 120;
    this.player.energyDrain += 1;
    c.ecm |= 0x80;
    this.sfx('ecm');
    this.message('E.C.M. АКТИВНА', 80, '#8ef');
    // уничтожаем вражеские ракеты в радиусе
    for (let i = 0; i < OBJECT_SLOT_COUNT; i++) {
      const o = this.objects[i];
      if (o && o.active && o.kind === 'missile' && o.missileTargetSlot === -1) {
        if (len(sub(o.pos, this.player.pos)) < 20) {
          this.destroyMissile(i);
        }
      }
    }
  }

  private useEnergyBomb(): void {
    const c = this.commander;
    if (!c.energyBomb) {
      this.message('ЭНЕРГЕТИЧЕСКАЯ БОМБА НЕ УСТАНОВЛЕНА', 80, '#f88');
      return;
    }
    c.energyBomb = 0;
    this.sfx('bomb');
    this.message('ЭНЕРГЕТИЧЕСКАЯ БОМБА!', 120, '#ff8');
    for (let i = 1; i <= MAX_SHIP_SLOTS; i++) {
      const o = this.objects[i];
      if (o && o.active && o.kind !== 'station' && o.special !== 'jobAsteroid' && o.special !== 'jobFragment') {
        const d = len(sub(o.pos, this.player.pos));
        if (d < 40) this.destroyObject(i, 'bomb');
      }
    }
    // штраф за уничтожение мирных
    this.commander.legalStatus = Math.min(255, this.commander.legalStatus + 3);
    if (this.isStationProtected()) this.summonPolice(-1);
  }

  private useEscapePod(): void {
    if (!this.commander.escapePod) {
      this.message('СПАСАТЕЛЬНАЯ КАПСУЛА НЕ УСТАНОВЛЕНА', 80, '#f88');
      return;
    }
    const st = this.objects[0];
    if (!st || !st.active || st.thargoidBase) {
      this.message('НЕТ СТАНЦИИ ДЛЯ СТЫКОВКИ', 100, '#f88');
      this.sfx('error');
      return;
    }
    this.commander.escapePod = 0;
    if (this.activeJob && this.activeJob.kind === 'cargo') {
      this.removeJobObjects();
      this.activeJob = null;
      this.message('ЗАДАНИЕ НА ПЕРЕВОЗКУ ГРУЗА ПРОВАЛЕНО', 200, '#f88');
    }
    this.sfx('escape');
    this.message('СПАСАТЕЛЬНАЯ КАПСУЛА ЗАПУЩЕНА', 150, '#8ef');
    // ClearCargo: капсула очищает тоннажные товары и снимает признак миссионного груза
    const c = this.commander;
    for (let i = 0; i < 17; i++) {
      if (i < 13 || i === 16) c.cargo[i] = 0;
    }
    c.freeCargo = cargoCapacity(c);
    c.missionFlags &= ~MS_CARGO_BIT;
    c.mission1 = 0;
    this.missionDestSeed = null;
    this.missionDestName = '';
    this.dockWithStation();
  }

  private tryAutoDock(): void {
    if (!this.commander.dockComputer) {
      this.message('СТЫКОВОЧНЫЙ КОМПЬЮТЕР НЕ УСТАНОВЛЕН', 100, '#f88');
      return;
    }
    const station = this.objects[0];
    if (!station || !station.active) {
      this.message('СТАНЦИЯ НЕ НАЙДЕНА', 100, '#f88');
      return;
    }
    if (station.thargoidBase) {
      this.message('ТАРГОНСКАЯ БАЗА: СТЫКОВКА НЕВОЗМОЖНА', 120, '#f88');
      this.sfx('error');
      return;
    }
    const d = len(sub(this.player.pos, station.pos));
    if (d > 25) {
      this.message('СТАНЦИЯ СЛИШКОМ ДАЛЕКО', 100, '#f88');
      return;
    }
    this.message('АВТОСТЫКОВКА...', 150, '#8ef');
    this.dockWithStation();
  }

  private toggleCloak(): void {
    const c = this.commander;
    if (!(c.missionFlags & 0x40)) {
      this.message('УСТРОЙСТВО МАСКИРОВКИ НЕ УСТАНОВЛЕНО', 100, '#f88');
      return;
    }
    if (!this.player.cloakActive) {
      const e = this.player.energy;
      if (e[0] + e[1] + e[2] + e[3] < 40) {
        this.message('НЕДОСТАТОЧНО ЭНЕРГИИ', 80, '#f88');
        return;
      }
    }
    this.player.cloakActive = !this.player.cloakActive;
    this.sfx('cloak');
    this.message(this.player.cloakActive ? 'МАСКИРОВКА ВКЛЮЧЕНА' : 'МАСКИРОВКА ВЫКЛЮЧЕНА', 100, '#8ef');
  }

  /**
   * Есть ли в сцене обычный корабль (аналог CombatState.ShipsPresent).
   * Обычные астероиды не считаются: J-двигатель они не выключают.
   */
  ordinaryShipsPresent(): boolean {
    for (let i = 1; i <= MAX_SHIP_SLOTS; i++) {
      const o = this.objects[i];
      if (!o || !o.active || o.exploding) continue;
      if (o.kind === 'ship' || o.kind === 'missile') return true;
    }
    return false;
  }

  /** Блокирует ли J-двигатель большой астероид с шахтой рядом с кораблём —
   *  так же, как присутствие корабля в сцене (не только строго на курсе). */
  miningAsteroidBlocksJ(): boolean {
    const p = this.player;
    for (const o of this.stationaryObjects) {
      if (!o.active || o.exploding || o.special !== 'miningAsteroid') continue;
      if (len(sub(o.pos, p.pos)) <= J_MINING_BLOCK_RANGE + o.radius) return true;
    }
    return false;
  }

  /** Близость станции, солнца или планеты запрещает быстрый перенос (SunNear/PlanetNear/StationFar). */
  private isNearCelestial(): boolean {
    const p = this.player;
    const station = this.objects[0];
    if (station && station.active && len(sub(station.pos, p.pos)) < STATION_ZONE_RADIUS) return true;
    for (const b of this.celestial) {
      if (len(sub(b.pos, p.pos)) < b.radius * 2.5) return true;
    }
    return false;
  }

  /**
   * Game.Universe.HandleFastTravelStep: J-двигатель с околосветовой скоростью.
   * Пока клавиша удерживается и в сцене нет обычных кораблей (в поле радара пусто),
   * каждый кадр сдвигает светила, планету и станцию на 32 единицы по глубине
   * (эквивалентно рывку игрока вперёд на 32), очищает окружение и сбрасывает фазу
   * миссии 2; через раз выставляет SpawnCounter=1, чтобы вскоре появились корабли.
   * Когда корабль появляется в сканере, перенос блокируется (ShipsPresent != 0).
   */
  private handleFastTravelStep(pressed: boolean): void {
    if (!pressed) return;
    const p = this.player;
    if (p.dead || p.controlsLocked) return;
    // В обычном пространстве нужны: станция далеко, светила не рядом
    if (this.isNearCelestial()) return;
    // В сцене не должно быть обычных кораблей
    if (this.ordinaryShipsPresent()) return;
    // Большой астероид с шахтой рядом блокирует J-двигатель, как корабль
    if (this.miningAsteroidBlocksJ()) return;

    // ClearNearbyShipSlots: снимаем враждебность станции, очищаем 7 слотов; MissionPhase = 0
    const station = this.objects[0];
    if (station) station.hostility &= ~OBJ_HOSTILE_BIT;
    for (let i = 1; i <= MAX_SHIP_SLOTS; i++) {
      const o = this.objects[i];
      // Объекты активного станционного задания (астероид и его осколки) J-двигатель не стирает.
      if (o && (o.special === 'jobAsteroid' || o.special === 'jobFragment')) continue;
      this.objects[i] = null;
    }
    this.missionPhase = 0;

    // FastSpawnPhase: RRCA над операндом #55/#AA; при выносе бита 0 (из #AA) — SpawnCounter = 1
    const carry = this.fastSpawnPhase & 1;
    this.fastSpawnPhase = ((this.fastSpawnPhase >> 1) | (carry << 7)) & 0xff;
    if (!carry) this.spawnCounter = 1;

    // MoveCoordinateDepthBy32 для Sun, Planet и Station: все они уходят на 32 назад,
    // что эквивалентно перемещению игрока на 32 вперёд по курсу.
    p.pos = add(p.pos, scale(p.basis.f, J_DRIVE_STEP));

    // FastTravel = 1: один кадр звёздного шлейфа (проходы на скоростях 30 и 16)
    this.fastTravelActive = true;
    this.sfx('fastTravel');
  }

  /** Выстрел корабля по другому кораблю или по шахте на астероиде. */
  private policeFire(obj: SpaceObject, targetSlot: number): void {
    const hostileColor: [number, number, number] = obj.faction === 'pirates' || obj.faction === 'thargoids'
      ? [1, 0.55, 0.2]
      : [0.45, 0.75, 1];
    if (targetSlot <= STATIONARY_SLOT_BASE) {
      const idx = stationaryIndexFromSlot(targetSlot);
      const a = idx >= 0 ? this.stationaryObjects[idx] : null;
      if (!a || !a.active) return;
      const mountIndex = this.nextHardpointIndex(obj);
      this.beams.push({
        from: this.hardpointWorld(obj, mountIndex) ?? add(obj.pos, scale(obj.basis.f, 0.3)),
        to: { ...a.pos },
        age: 0,
        duration: 7,
        color: hostileColor,
      });
      this.sfx('enemyLaser');
      this.hitStationary(targetSlot, 10, 'laser', false, obj);
      return;
    }
    const t = this.objects[targetSlot];
    if (!t || !t.active) return;
    const mountIndex = this.nextHardpointIndex(obj);
    this.beams.push({
      from: this.hardpointWorld(obj, mountIndex) ?? add(obj.pos, scale(obj.basis.f, 0.3)),
      to: { ...t.pos },
      age: 0,
      duration: 7,
      color: hostileColor,
    });
    this.sfx('enemyLaser');
    this.hitObject(targetSlot, 10, 'laser', false, undefined, obj);
  }

  private allocatePoliceSlot(attackerSlot: number): number {
    const free = this.findFreeSlot();
    if (free >= 0) return free;
    // Все слоты заняты — освобождаем ближайший обычный объект, чтобы полиция вылетела сразу.
    for (let i = 1; i <= MAX_SHIP_SLOTS; i++) {
      const o = this.objects[i];
      if (!o) return i;
      if (i === attackerSlot) continue;
      if (o.policeTarget !== undefined) continue;
      if (o.kind === 'missile') continue;
      if (o.flags2 & F2_MISSION_BIT) continue;
      if (o.flags2 & F2_SPECIAL_BIT) continue;
      if (o.special === 'jobAsteroid' || o.special === 'jobFragment') continue;
      this.objects[i] = null;
      return i;
    }
    return -1;
  }

  /**
   * Выпуск очередной тройки защитников (Viper) с крейсера или станции.
   * attackerSlot = -1 — нарушитель игрок; >= 0 — слот атаковавшего корабля.
   * wave = true — подкрепление после уничтожения предыдущей тройки.
   */
  private launchPoliceSquad(attackerSlot: number, wave = false): boolean {
    const station = this.objects[0];
    if (!station || !station.active) return false;
    let existing = 0;
    for (let i = 1; i <= MAX_SHIP_SLOTS; i++) {
      const o = this.objects[i];
      if (o && o.active && !o.exploding && o.policeTarget === attackerSlot) existing++;
    }
    const need = Math.max(0, CRUISER_SQUAD_SIZE - existing);
    if (need === 0) return false;
    const targetPos = attackerSlot >= 0
      ? (this.objects[attackerSlot]?.pos ?? this.player.pos)
      : this.player.pos;
    let launched = 0;
    const stationFaction = station.faction;
    // Империя посылает полицию (Viper), пиратская станция — своих пиратов,
    // таргонидская — таргонидов.
    const defenderModel = stationFaction === 'pirates' ? 12
      : stationFaction === 'thargoids' ? 15
        : 8;
    // У имперской станции полиция вылетает из полицейского крейсера-носителя,
    // если он есть; иначе (или у других фракций) — из станции.
    const cruiser = stationFaction === 'empire' && this.policeCruiser && this.policeCruiser.active
      ? this.policeCruiser
      : null;
    // Точки вылета — проём нижнего шлюза-ангара крейсера (из модели).
    const cruiserBays: Vec3[] = (cruiser?.model.hangarBays && cruiser.model.hangarBays.length > 0)
      ? cruiser.model.hangarBays
      : [v3(0, 0.6, 0.4), v3(-0.3, 0.6, 0.1), v3(0.3, 0.6, 0.1)];
    for (let k = 0; k < need; k++) {
      const slot = this.allocatePoliceSlot(attackerSlot);
      if (slot < 0) break;
      const police = this.spawnObject(slot, defenderModel, { kind: 'ship', faction: stationFaction });
      police.hostility |= OBJ_HOSTILE_BIT;
      police.policeTarget = attackerSlot;
      police.laserTimer = 3 + k * 4;
      if (cruiser) {
        // Старт из-под корпуса крейсера (палуба запуска) с разворотом на цель.
        const bay = cruiserBays[k % cruiserBays.length];
        police.pos = add(cruiser.pos, vecToWorld(cruiser.basis, bay));
        police.basis = cloneBasis(cruiser.basis);
        steerBasisToward(police.basis, norm(sub(targetPos, police.pos)), Math.PI);
        orthonormalize(police.basis);
        police.speed = 24;
      } else {
        // Стартуем из-за станции со стороны, противоположной нарушителю-игроку,
        // чтобы полиция не появлялась вплотную к игроку.
        const dir = attackerSlot === -1
          ? norm(sub(station.pos, this.player.pos))
          : norm(sub(targetPos, station.pos));
        const side = norm(cross(dir, station.basis.d));
        police.pos = add(
          station.pos,
          add(scale(dir, 1.6 + k * 0.4), scale(side, (k - 1) * 0.55)),
        );
        police.basis = cloneBasis(station.basis);
        steerBasisToward(police.basis, norm(sub(targetPos, police.pos)), Math.PI);
        orthonormalize(police.basis);
        police.speed = 22;
      }
      launched++;
    }
    if (launched > 0) {
      if (wave) {
        this.message(`ПОЛИЦИЯ: НОВАЯ ТРОЙКА ВЫЛЕТЕЛА (${launched})`, 140, '#ffd166');
      } else {
        const defenders = stationFaction === 'pirates' ? 'ПИРАТЫ'
          : stationFaction === 'thargoids' ? 'ТАРГОНИДЫ'
            : 'ПОЛИЦИЯ';
        this.message(
          attackerSlot === -1
            ? `${defenders} ВЫЛЕТЕЛИ! НАРУШИТЕЛЬ АТАКОВАН`
            : `${defenders} ВЫЛЕТЕЛИ НА ЗАЩИТУ СТАНЦИИ!`,
          180,
          '#ffd166',
        );
      }
      this.sfx('launch');
    }
    return launched > 0;
  }

  /**
   * Немедленный вылет полиции (Viper).
   * attackerSlot = -1 — нарушитель игрок; >= 0 — слот атаковавшего корабля.
   */
  summonPolice(attackerSlot: number): void {
    const station = this.objects[0];
    if (!station || !station.active) return;
    this.launchPoliceSquad(attackerSlot);
    if (this.policeCruiser && this.policeCruiser.active) {
      const ref = attackerSlot >= 0 ? (this.objects[attackerSlot] ?? null) : null;
      this.engageCruiser(attackerSlot, ref, false);
    }
  }

  /** Позиция нарушителя в боевом режиме (null — цель потеряна). */
  private cruiserTargetPos(): Vec3 | null {
    const slot = this.cruiserEngagedSlot;
    if (slot === null) return null;
    if (slot === -1) return this.player.dead ? null : this.player.pos;
    const o = this.objects[slot];
    if (!o || !o.active || o.exploding || o !== this.cruiserEngagedRef) return null;
    return o.pos;
  }

  /** Отпустить полицию, нацеленную на данного нарушителя. */
  private releasePoliceSquad(slot: number): void {
    for (let i = 1; i <= MAX_SHIP_SLOTS; i++) {
      const o = this.objects[i];
      if (o && o.active && o.policeTarget === slot) {
        o.policeTarget = undefined;
        // Снимаем и OBJ_ANGER_BIT: иначе отпущенная полиция снова становится
        // враждебной игроку по рейтингу и бой фактически не прекращается.
        o.hostility &= ~(OBJ_HOSTILE_BIT | OBJ_ANGER_BIT);
      }
    }
  }

  /**
   * Боевой режим крейсера: нарушитель (-1 — игрок, >=0 — слот корабля).
   * Крейсер стреляет по нему, пока не уничтожит или нарушитель не уйдёт за
   * пределы видимости; полиция вылетает тройками.
   */
  private engageCruiser(attackerSlot: number, ref: SpaceObject | null, launch: boolean): void {
    const c = this.policeCruiser;
    if (!c || !c.active) return;
    const targetPos = attackerSlot === -1
      ? (this.player.dead ? null : this.player.pos)
      : (ref && ref.active && !ref.exploding ? ref.pos : null);
    if (!targetPos) return;
    // Вне пределов видимости крейсер нарушителя не видит и в бой не вступает.
    if (len(sub(targetPos, c.pos)) > CRUISER_VISIBILITY_RANGE) return;
    const sameTarget = this.cruiserEngagedSlot === attackerSlot
      && (attackerSlot === -1 || this.cruiserEngagedRef === ref);
    if (sameTarget) return;
    if (this.cruiserEngagedSlot !== null) this.releasePoliceSquad(this.cruiserEngagedSlot);
    this.cruiserEngagedSlot = attackerSlot;
    this.cruiserEngagedRef = attackerSlot === -1 ? null : ref;
    this.cruiserWarned = false;
    this.cruiserFireTimer = 0;
    if (launch) this.launchPoliceSquad(attackerSlot);
  }

  /** Выйти из боевого режима: снять цель и отпустить полицию текущей тройки. */
  private endCruiserCombat(reason: 'destroyed' | 'out' | 'lost' | 'other' = 'other'): void {
    const slot = this.cruiserEngagedSlot;
    if (slot === null) {
      this.cruiserEngagedRef = null;
      return;
    }
    this.releasePoliceSquad(slot);
    this.cruiserEngagedSlot = null;
    this.cruiserEngagedRef = null;
    this.cruiserWarned = false;
    this.cruiserFireTimer = 0;
    if (reason === 'out') {
      this.message('НАРУШИТЕЛЬ ВНЕ ЗОНЫ ВИДИМОСТИ — КРЕЙСЕР ПРЕКРАЩАЕТ ОГОНЬ', 140, '#8ef');
    } else if (reason === 'destroyed') {
      this.message('КРЕЙСЕР: НАРУШИТЕЛЬ УНИЧТОЖЕН', 140, '#8ef');
    }
  }

  /** Поддержание тройки: как только вся тройка уничтожена, вылетает новая. */
  private ensureCruiserSquad(): void {
    const slot = this.cruiserEngagedSlot;
    if (slot === null) return;
    let alive = 0;
    for (let i = 1; i <= MAX_SHIP_SLOTS; i++) {
      const o = this.objects[i];
      if (o && o.active && !o.exploding && o.policeTarget === slot) alive++;
    }
    if (alive === 0) this.launchPoliceSquad(slot, true);
  }

  /** Ближайший «кто-то» (игрок или чужой корабль, кроме полиции) вплотную к крейсеру. */
  private findCloseIntruder(c: SpaceObject): { slot: number; ref: SpaceObject | null } | null {
    const p = this.player;
    if (!p.dead) {
      const d = len(sub(p.pos, c.pos));
      if (d < CRUISER_CLOSE_RANGE && d > 0.2) return { slot: -1, ref: null };
    }
    let best: { slot: number; ref: SpaceObject } | null = null;
    let bestD = CRUISER_CLOSE_RANGE;
    for (let i = 1; i <= MAX_SHIP_SLOTS; i++) {
      const o = this.objects[i];
      if (!o || !o.active || o.exploding) continue;
      if (o.kind !== 'ship') continue;
      if (o.policeTarget !== undefined) continue;
      // Гражданский трафик станции и корабли в гиперпереходе не нарушители.
      if (o.stationTraffic || o.jumpAnim) continue;
      // Имперские Viper — свои (полиция/патруль), не нарушители.
      if (o.modelId === 8 && o.faction === 'empire') continue;
      const d = len(sub(o.pos, c.pos));
      if (d < bestD && d > 0.2 && o !== c) {
        bestD = d;
        best = { slot: i, ref: o };
      }
    }
    return best;
  }

  // ------------------------------------------------------------- объекты шаг
  private updateObjects(_input: InputFrame): void {
    const p = this.player;
    const pb = p.basis;
    // Обновление объектов всех слотов
    const toRemove: number[] = [];
    for (let i = 0; i < OBJECT_SLOT_COUNT; i++) {
      const obj = this.objects[i];
      if (!obj || !obj.active) continue;
      if (obj.exploding) {
        obj.explodeTimer--;
        if (obj.explodeTimer <= 0) {
          obj.active = false;
          this.objects[i] = null;
        }
        continue;
      }
      // Взрыв/удаление
      if (obj.hitFlash > 0) obj.hitFlash--;

      // Анимация выхода/входа из гиперперехода или J-режима:
      // во время неё корабль не движется, не стреляет и не сталкивается.
      if (obj.jumpAnim) {
        obj.jumpAnim.elapsed++;
        if (obj.jumpAnim.elapsed >= obj.jumpAnim.duration) {
          if (obj.jumpAnim.dir === 'out') {
            obj.active = false;
            obj.jumpAnim = undefined;
            this.objects[i] = null;
            continue;
          }
          obj.jumpAnim = undefined;
          if (obj.stationTraffic === 'inbound' && obj.trafficStage === 'jumpin') {
            obj.trafficStage = 'approach';
          }
        }
        continue;
      }

      // Гражданский трафик станции (пока корабль не атакован) — собственный автомат состояний
      if (obj.kind === 'ship' && obj.stationTraffic && !(obj.hostility & OBJ_HOSTILE_BIT)) {
        this.updateStationTrafficShip(obj, i);
        continue;
      }

      if (obj.kind === 'station') {
        // станция вращается вокруг оси стыковки (локальный f) и остаётся на месте
        if (obj.spinRate) rotateBasis(obj.basis, obj.basis.f, obj.spinRate * 0.016);
        // Империя враждебна преступнику (правовой статус >= порога)
        if (obj.faction === 'empire' && this.commander.legalStatus >= CRIMINAL_LEGAL_STATUS) {
          obj.hostility |= OBJ_HOSTILE_BIT;
        }
      }

      if (obj.kind === 'missile') {
        this.updateMissile(obj, i);
        continue;
      }

      // Движение кораблей/астероидов/груза
      if (obj.kind === 'ship' || obj.kind === 'asteroid') {
        let hostile = (obj.hostility & OBJ_HOSTILE_BIT) !== 0;
        if (!hostile && (obj.hostility & OBJ_ANGER_BIT) && (this.commander.rating & 0xff) >= 0x28) {
          hostile = true;
          obj.hostility |= OBJ_HOSTILE_BIT;
        }
        // Отношение фракции к игроку: Империя враждебна преступнику, таргоны — всем,
        // пираты становятся враждебными по ситуации (бит враждебности уже выставлен).
        if (!hostile && obj.kind === 'ship') {
          const attitude = factionAttitude(obj.faction, {
            legalStatus: this.commander.legalStatus,
            situationHostile: (obj.hostility & OBJ_HOSTILE_BIT) !== 0,
          });
          if (attitude === 'hostile') {
            hostile = true;
            obj.hostility |= OBJ_HOSTILE_BIT;
          }
        }
        const battleSide = obj.battleSide;
        // Пиратская матка не ведёт обычный бой: стоит и выпускает рейдеров.
        if (obj.kind === 'ship' && obj.pirateCarrier) {
          this.updatePirateCarrier(obj, i);
          obj.speed = 0;
          obj.acceleration = 0;
        }
        if (!(obj.kind === 'ship' && obj.pirateCarrier) && (hostile || battleSide)) {
          const pat = obj.patrol;
          const battleEngaged = !!battleSide && this.activeBattleHere();
          const patrolActive = !!pat && !battleEngaged && len(sub(p.pos, pat.center)) > THARGOID_PATROL_AGGRO_RANGE;
          if (patrolActive && pat) {
            // Патрулирование вокруг таргонской базы: пока игрок далеко,
            // корабли ходят по круговой орбите.
            pat.angle = (pat.angle + pat.speed) % (Math.PI * 2);
            const orbit = {
              x: pat.center.x + Math.cos(pat.angle) * pat.radius,
              y: pat.center.y + pat.height,
              z: pat.center.z + Math.sin(pat.angle) * pat.radius,
            };
            const desired = norm(sub(orbit, obj.pos));
            steerBasisToward(obj.basis, desired, 0.05);
            obj.speed = 10;
            obj.acceleration = 0;
            obj.laserTimer = Math.max(obj.laserTimer, 20);
          } else {
          const isPolice = obj.policeTarget !== undefined;
          let targetPos: Vec3 | null = p.pos;
          let targetIsPlayer = true;
          let targetSlot = -1;
          const isBattle = !!battleSide;
          if (isBattle) {
            // Корабли битвы ищут врага по фракции (таргоны — ещё и игрока).
            const pick = this.pickBattleTarget(obj, i);
            if (pick) {
              targetSlot = pick.slot;
              targetPos = pick.slot === -1 ? p.pos : pick.pos;
              targetIsPlayer = pick.slot === -1;
            } else {
              targetPos = null;
              targetIsPlayer = false;
            }
          } else if (isPolice && obj.policeTarget! >= 0) {
            const t = this.objects[obj.policeTarget!];
            if (t && t.active && !t.exploding) {
              targetPos = t.pos;
              targetIsPlayer = false;
              targetSlot = obj.policeTarget!;
            } else {
              targetPos = null;
              targetIsPlayer = false;
            }
          } else if (
            !isBattle && !isPolice
            && (obj.faction === 'pirates' || obj.faction === 'thargoids')
          ) {
            // Пираты и другие вражеские корабли могут напасть на шахту, если она рядом.
            const mineIdx = this.pickMiningAsteroidForPirate(obj);
            if (mineIdx >= 0) {
              const a = this.stationaryObjects[mineIdx];
              targetPos = a.pos;
              targetIsPlayer = false;
              targetSlot = stationaryTargetSlot(mineIdx);
            }
          }
          if (!targetPos) {
            // цель уничтожена — прекращаем атаку (для полиции; эскадры просто ждут новую)
            if (isPolice) {
              obj.policeTarget = undefined;
              obj.hostility &= ~(OBJ_HOSTILE_BIT | OBJ_ANGER_BIT);
            }
            obj.acceleration = 0;
          } else if (targetIsPlayer && this.isStationProtected() && !isPolice) {
            // в охранной зоне станции противники не нападают и отходят от базы,
            // не заходя на игрока (без тарана)
            const station = this.objects[0];
            if (station && station.active && obj.kind === 'ship') {
              const awayStation = norm(sub(obj.pos, station.pos));
              const toPlayer = norm(sub(p.pos, obj.pos));
              const distPlayer = len(sub(p.pos, obj.pos));
              let desired = awayStation;
              let turnRate = 0.035;
              let throttle = 1;
              if (distPlayer < 6) {
                const axis = p.basis.d;
                let sideVec = cross(toPlayer, axis);
                if (len(sideVec) < 1e-3) sideVec = cross(toPlayer, obj.basis.r);
                const side = len(sideVec) > 1e-3 ? norm(sideVec) : obj.basis.r;
                desired = norm(add(scale(toPlayer, -1.0), add(scale(awayStation, 0.4), scale(side, 1.0))));
                turnRate = 0.06;
                // прижимающийся вплотную — тормозим, иначе уходим на скорости
                throttle = distPlayer < 1.6 ? -1 : 1;
              }
              const aligned = steerBasisToward(obj.basis, desired, turnRate);
              obj.acceleration = aligned ? throttle : Math.min(throttle, 1);
            } else {
              obj.acceleration = 0;
            }
            obj.laserTimer = 30;
          } else {
            const dist = len(sub(targetPos, obj.pos));
            const dirToTarget = norm(sub(targetPos, obj.pos));
            const facingTarget = dot(obj.basis.f, dirToTarget);
            const isCapital = isBattle && obj.battleRole === 'capital';
            // Турели линейных кораблей плавно доворачиваются вслед за целью.
            if (isBattle && obj.turretDirs && obj.model.hardpoints && obj.turretDirs.length === obj.model.hardpoints.length) {
              for (let ti = 0; ti < obj.turretDirs.length; ti++) {
                const pivotWorld = add(obj.pos, vecToWorld(obj.basis, obj.model.hardpoints[ti]));
                const desiredLocal = worldToLocal(obj.basis, norm(sub(targetPos, pivotWorld)));
                obj.turretDirs[ti] = this.rotateVecToward(obj.turretDirs[ti], desiredLocal, CRUISER_TURRET_TURN);
              }
            }
            if (isCapital) {
              // Линейный корабль не крутится за целью и не уходит с позиции:
              // стоит в линии и ведёт огонь из вращающихся турелей на большой дистанции.
              obj.speed = BATTLE_CAPITAL_SPEED;
              obj.acceleration = 0;
              if (obj.laserTimer > 0) obj.laserTimer--;
              if (obj.laserTimer <= 0) {
                if (!targetIsPlayer && dist <= BATTLE_CAPITAL_RANGE) {
                  if (this.rng.nextByte() < this.battleLaserChance(obj) && this.battleFire(obj, targetSlot)) {
                    obj.laserTimer = 8 + (this.rng.nextByte() % 12);
                  } else {
                    obj.laserTimer = 1;
                  }
                } else if (targetIsPlayer && dist <= 60 && facingTarget > 0.95) {
                  this.enemyFire(obj, i);
                  obj.laserTimer = 12 + (this.rng.nextByte() % 12);
                }
              }
            } else {
            // Таран — только в крайнем случае: нет лазера или почти кончилась энергия.
            const desperate = obj.model.laserChance <= 0 || obj.energy <= 15;
            // Плавный разворот: реальный предел угловой скорости корабля.
            const turnRate = Math.min(0.045, 0.012 + obj.model.maxSpeed * 0.00035);
            const engageDist = isBattle ? BATTLE_FIGHTER_ENGAGE : 14;
            const fireRange = isBattle ? BATTLE_FIGHTER_RANGE : 14;
            let desiredDir = dirToTarget;
            let throttle = 1;
            if (!desperate) {
              // боковое направление для захода с промахом, не в лоб
              const axis = targetIsPlayer ? p.basis.d : obj.basis.d;
              let sideVec = cross(dirToTarget, axis);
              if (len(sideVec) < 1e-3) sideVec = cross(dirToTarget, obj.basis.r);
              const sideLen = len(sideVec);
              // выбор стороны обхода закрепляем за кораблём, чтобы он не дёргался
              const sideSign = ((obj.slot ?? 0) & 1) === 0 ? 1 : -1;
              const side = sideLen > 1e-3 ? scale(sideVec, sideSign / sideLen) : scale(obj.basis.r, sideSign);
              // В битве корабли проходят на большом расстоянии друг от друга.
              const passOffset = isBattle
                ? BATTLE_PASS_OFFSET + (targetSlot >= 0 ? (this.objects[targetSlot]?.radius ?? 0.5) : 0.5)
                : 1.1 + obj.model.collision / 256;
              if (isBattle) {
                // В битве: сначала сближение с целью, затем заход с промахом
                // (иначе корабль может вечно кружить чуть дальше дальности огня).
                if (dist > engageDist) {
                  desiredDir = dirToTarget;
                  throttle = dist > BATTLE_FIGHTER_ENGAGE * 1.4 ? 2 : 1;
                } else if (facingTarget > 0.3 && dist > 2.0) {
                  const aim = add(targetPos, scale(side, passOffset));
                  desiredDir = norm(sub(aim, obj.pos));
                  throttle = 1;
                } else {
                  desiredDir = obj.basis.f;
                  throttle = 1;
                }
              } else if (facingTarget > 0.3 && dist > 2.0) {
                // Атакующий заход: целимся не в лоб, а в точку пролёта рядом с целью.
                // Корабль идёт по прямой на скорости и проносится мимо, не врезаясь.
                const aim = add(targetPos, scale(side, passOffset));
                desiredDir = norm(sub(aim, obj.pos));
                throttle = dist > 12 ? 2 : 1;
              } else if (dist > engageDist) {
                // цель позади и есть запас дистанции — плавно разворачиваемся на новый заход
                desiredDir = dirToTarget;
                throttle = 1;
              } else {
                // после пролёта: уходим по прямой, сохраняя скорость, пока не наберём дистанцию
                desiredDir = obj.basis.f;
                throttle = 1;
              }
              if (isBattle) {
                // Расталкивание: держимся на расстоянии от соседних кораблей.
                let sep = v3(0, 0, 0);
                for (let j = 1; j <= MAX_SHIP_SLOTS; j++) {
                  if (j === i) continue;
                  const o = this.objects[j];
                  if (!o || !o.active || o.exploding || o.kind !== 'ship' || !o.battleSide) continue;
                  const off = sub(obj.pos, o.pos);
                  const d = len(off);
                  const sameSide = o.battleSide === obj.battleSide;
                  const minSep = o.battleRole === 'capital'
                    ? BATTLE_MIN_SEPARATION * 1.8
                    : (sameSide ? BATTLE_MIN_SEPARATION : 8);
                  if (d > 0.01 && d < minSep) {
                    sep = add(sep, scale(off, ((minSep - d) / minSep) / d));
                  }
                }
                if (len(sep) > 0.001) desiredDir = norm(add(desiredDir, scale(norm(sep), 1.4)));
              }
            } else {
              throttle = 2;
            }
            const aligned = steerBasisToward(obj.basis, desiredDir, turnRate);
            // ускорение: при торможении/отвороте не разгоняемся вопреки команде
            obj.acceleration = aligned ? throttle : Math.min(throttle, 1);
            if (obj.target & 0x80) obj.acceleration = 2;
            // огонь только при фактическом совпадении курса с целью (без рывкового доворота)
            if (obj.laserTimer > 0) obj.laserTimer--;
            if (obj.laserTimer <= 0 && dist < fireRange && dist > 0.8 && obj.model.laserChance > 0) {
              if (facingTarget > 0.95) {
                const fireChance = isBattle ? this.battleLaserChance(obj) : obj.model.laserChance;
                if (this.rng.nextByte() < fireChance) {
                  if (targetIsPlayer) {
                    this.enemyFire(obj, i);
                    obj.laserTimer = 8 + (this.rng.nextByte() % 14);
                  } else if (isBattle) {
                    if (this.battleFire(obj, targetSlot)) obj.laserTimer = 8 + (this.rng.nextByte() % 14);
                    else obj.laserTimer = 1;
                  } else {
                    this.policeFire(obj, targetSlot);
                    obj.laserTimer = 8 + (this.rng.nextByte() % 14);
                  }
                }
              }
            }
            // ракета от врага
            if (targetIsPlayer && obj.model.launchMask && dist > 3 && dist < 14 && winChance(this.rng, 1, 400) && obj.launchCount > 0) {
              obj.launchCount--;
              this.spawnEnemyMissile(obj);
            }
            }
          }
          }
        } else {
          obj.acceleration = 0;
        }
        // скорость
        const collectBoost = this.battleFlow?.phase === 'collect' && obj.battleRole === 'fighter'
          ? BATTLE_COLLECT_SPEED_MULT
          : 1;
        const maxSpeed = obj.model.maxSpeed * ((obj.hostility & OBJ_FAST_BIT) || (obj.model.flags & OBJ_FAST_BIT) ? 4 : 1) * collectBoost;
        obj.speed = Math.max(0, Math.min(maxSpeed, obj.speed + obj.acceleration));
        if (obj.kind === 'asteroid' && !hostile) {
          rotateBasis(obj.basis, obj.basis.r, obj.spinRate * 0.01);
        } else if (hostile) {
          // лёгкий доворот
        }
        obj.pos = add(obj.pos, scale(obj.basis.f, (obj.speed / 128) * FLIGHT_SPEED_SCALE));
      } else if (obj.kind === 'cargo' || obj.kind === 'escapepod') {
        obj.pos = add(obj.pos, scale(obj.basis.f, (obj.speed / 128) * FLIGHT_SPEED_SCALE));
        obj.speed = Math.max(0, obj.speed - 0.02);
        rotateBasis(obj.basis, obj.basis.d, 0.01);
      }

      // Удаление далёких объектов (порог оригинала: 96/256); станция не удаляется.
      // Корабли эскадр во время битвы не удаляем, даже если они далеко от игрока.
      if (
        obj.kind !== 'station' &&
        !(obj.battleFleet && this.activeBattleHere()) &&
        obj.special !== 'jobAsteroid' && obj.special !== 'jobFragment'
      ) {
        const localAfter = worldToLocal(pb, sub(obj.pos, p.pos));
        const special = (obj.flags2 & F2_SPECIAL_BIT) !== 0;
        const zLimit = special ? 256 : 96;
        if (Math.abs(localAfter.z) > zLimit || Math.abs(localAfter.x) > 256 || Math.abs(localAfter.y) > 256) {
          toRemove.push(i);
          continue;
        }
      }

      // Столкновение/подбор/стыковка
      this.handleCollisions(obj, i);
    }
    // Столкновение со стационарными астероидами с шахтой.
    this.handleStationaryCollisions(toRemove);
    for (const i of toRemove) {
      if (i === 0) continue; // станцию не удаляем
      this.objects[i] = null;
    }
  }

  /** Столкновение игрока с астероидом с шахтой: корабль уничтожается,
   *  сам астероид неразрушим. */
  private handleStationaryCollisions(_toRemove: number[]): void {
    const p = this.player;
    if (p.dead) return;
    for (let i = 0; i < this.stationaryObjects.length; i++) {
      const o = this.stationaryObjects[i];
      if (!o || !o.active) continue;
      const rel = sub(o.pos, p.pos);
      // Корпус игрока — сфера ~0.55: касание глыбы уничтожает корабль.
      if (len(rel) > o.radius + 0.55) continue;
      p.dead = true;
      p.deadTimer = 0;
      this.gameoverReason = 'Столкновение с астероидом с шахтой';
      this.sfx('explosion');
      this.message('СТОЛКНОВЕНИЕ С АСТЕРОИДОМ С ШАХТОЙ! КОРАБЛЬ УНИЧТОЖЕН', 160, '#f88');
      return;
    }
  }

  private enemyFire(obj: SpaceObject, attackerSlot = -1): void {
    const p = this.player;
    // Нападение на игрока в охранной зоне станции: немедленно вылетает полиция
    if (obj.policeTarget === undefined && this.isStationProtected()) {
      this.summonPolice(attackerSlot);
    }
    const mountIndex = this.nextHardpointIndex(obj);
    const from = this.hardpointWorld(obj, mountIndex) ?? add(obj.pos, scale(obj.basis.f, 0.3 * 1));
    const to = add(p.pos, vecToWorld(p.basis, v3(0, 0, 0.1)));
    this.beams.push({ from, to, age: 0, duration: 7, color: [1, 0.55, 0.2] });
    this.sfx('enemyLaser');
    // направление: спереди или сзади относительно корабля игрока
    const local = worldToLocal(p.basis, sub(obj.pos, p.pos));
    const dmg = 7;
    if (local.z > 0) p.damageFront += dmg;
    else p.damageRear += dmg;
    // если игрок под маскировкой — промах
    if (p.cloakActive) {
      p.damageFront = Math.max(0, p.damageFront - dmg);
      p.damageRear = Math.max(0, p.damageRear - dmg);
      this.message('МАСКИРОВКА: ПРОМАХ', 60, '#8ef');
    }
  }

  private updateMissile(obj: SpaceObject, slot: number): void {
    const p = this.player;
    let targetPos: Vec3 | null = null;
    let targetObj: SpaceObject | null = null;
    if (obj.missileTargetSlot === -1) {
      targetPos = p.pos;
    } else if (obj.missileTargetSlot === CRUISER_TARGET_SLOT) {
      const c = this.policeCruiser;
      if (c && c.active && !c.exploding) {
        targetObj = c;
        targetPos = c.pos;
      } else {
        obj.active = false;
        this.objects[slot] = null;
        return;
      }
    } else if (obj.missileTargetSlot <= STATIONARY_SLOT_BASE) {
      const idx = stationaryIndexFromSlot(obj.missileTargetSlot);
      const o = idx >= 0 ? this.stationaryObjects[idx] : null;
      if (o && o.active && !o.exploding) {
        targetObj = o;
        targetPos = o.pos;
      } else {
        obj.active = false;
        this.objects[slot] = null;
        return;
      }
    } else {
      const t = this.objects[obj.missileTargetSlot];
      if (t && t.active) {
        targetObj = t;
        targetPos = t.pos;
      } else {
        // цель потеряна — ракета самоуничтожается
        obj.active = false;
        this.objects[slot] = null;
        return;
      }
    }
    // ECM противника/игрока: если у цели активна ECM — шанс уничтожения
    if (targetObj && (targetObj.target & 0x01) && winChance(this.rng, 1, 200)) {
      this.destroyMissile(slot);
      return;
    }
    const dist = len(sub(targetPos, p.pos));
    const dir = norm(sub(targetPos, obj.pos));
    steerBasisToward(obj.basis, dir, 0.06);
    obj.speed = Math.min(60, obj.speed + 1.2);
    obj.pos = add(obj.pos, scale(obj.basis.f, (obj.speed / 128) * FLIGHT_SPEED_SCALE));
    const toTarget = len(sub(targetPos, obj.pos));
    if (toTarget < Math.max(0.35, targetObj ? targetObj.radius + 0.15 : 0.35)) {
      if (obj.missileTargetSlot === -1) {
        // ракета попала в игрока
        const local = worldToLocal(p.basis, sub(obj.pos, p.pos));
        if (local.z > 0) p.damageFront += 90;
        else p.damageRear += 90;
        this.explosions.push({ pos: { ...obj.pos }, age: 0, duration: 35, radius: 0.1, maxRadius: 1.2 });
        this.sfx('explosion');
        obj.active = false;
        this.objects[slot] = null;
      } else if (obj.missileTargetSlot === CRUISER_TARGET_SLOT) {
        // Ракета по крейсеру: взрыв без урона, крейсер переходит в боевой режим.
        this.explosions.push({ pos: { ...obj.pos }, age: 0, duration: 30, radius: 0.1, maxRadius: 1.2 });
        this.hitCruiser(90, 'missile', true);
        this.destroyMissile(slot);
      } else if (obj.missileTargetSlot <= STATIONARY_SLOT_BASE) {
        this.explosions.push({ pos: { ...obj.pos }, age: 0, duration: 30, radius: 0.1, maxRadius: 1.2 });
        this.hitStationary(obj.missileTargetSlot, 90, 'missile', true);
        this.destroyMissile(slot);
      } else {
        if (targetObj && targetObj.kind === 'station') {
          if (targetObj.thargoidBase) {
            // Ракета бьёт по таргонской базе и разрушает её.
            this.hitObject(obj.missileTargetSlot, 90, 'missile');
            this.explosions.push({ pos: { ...obj.pos }, age: 0, duration: 30, radius: 0.1, maxRadius: 1.2 });
          } else {
            // Ракета попала в станцию — та же тревога, что и от лазера.
            this.stationAttackTimer = STATION_ATTACK_COOLDOWN;
            this.message('СТАНЦИЯ НЕ ПОВРЕЖДЕНА', 80, '#f88');
            if (this.policeCruiser && this.policeCruiser.active) {
              this.engageCruiser(-1, null, true);
            } else if (this.isStationProtected() && !(targetObj.hostility & OBJ_HOSTILE_BIT)) {
              this.summonPolice(-1);
            }
          }
        } else {
          if (
            targetObj && targetObj.kind === 'ship'
            && targetObj.faction !== 'pirates' && targetObj.faction !== 'thargoids'
            && this.policeCruiser && this.policeCruiser.active
          ) {
            this.engageCruiser(-1, null, true);
          }
          this.destroyObject(obj.missileTargetSlot, 'missile');
        }
        this.destroyMissile(slot);
      }
    }
    if (obj.missileTargetSlot === -1 && !p.cloakActive && winChance(this.rng, 1, 90)) {
      // уклонение невозможно; ракета просто летит
    }
    void dist;
  }

  private destroyMissile(slot: number): void {
    const obj = this.objects[slot];
    if (!obj) return;
    this.explosions.push({ pos: { ...obj.pos }, age: 0, duration: 20, radius: 0.05, maxRadius: 0.5 });
    obj.active = false;
    this.objects[slot] = null;
    this.sfx('explosion');
  }

  /** Локальные позиции четырёх орудийных турелей на корпусе крейсера. */
  private cruiserLaserMounts(c: SpaceObject): Vec3[] {
    const hp = c.model.hardpoints;
    if (hp && hp.length > 0) return hp;
    const r = c.radius;
    return [
      { x: -0.24 * r, y: -0.07 * r, z: 0.27 * r },
      { x: 0.24 * r, y: -0.07 * r, z: 0.27 * r },
      { x: -0.34 * r, y: -0.05 * r, z: -0.42 * r },
      { x: 0.34 * r, y: -0.05 * r, z: -0.42 * r },
    ];
  }

  /** Есть ли у корабля в слоте враждебная Империи фракция (пираты/таргоны). */
  private isCruiserEnemy(obj: SpaceObject): boolean {
    if (!obj.active || obj.exploding) return false;
    if (obj.kind !== 'ship') return false;
    return obj.faction === 'pirates' || obj.faction === 'thargoids';
  }

  /**
   * Полицейский крейсер: турели (4 шт.) вращаются вслед за целью и стреляют
   * по очереди. В боевом режиме (атака станции/мирных кораблей, выстрел по
   * крейсеру, слишком близкий подход) стреляет по нарушителю, пока не
   * уничтожит его или он не уйдёт за пределы видимости, и выпускает полицию
   * тройками, заменяя уничтоженную тройку новой.
   */
  private updateCruiser(): void {
    const c = this.policeCruiser;
    const p = this.player;
    if (!c || !c.active) {
      if (this.cruiserEngagedSlot !== null) this.endCruiserCombat('other');
      return;
    }
    if (p.controlsLocked) return;
    if (p.dead) {
      if (this.cruiserEngagedSlot !== null) this.endCruiserCombat('lost');
      return;
    }

    // 1. Поддержание боевого режима: нарушитель должен быть жив и в зоне видимости.
    if (this.cruiserEngagedSlot !== null) {
      const targetPos = this.cruiserTargetPos();
      if (!targetPos) {
        // Различаем гибель цели и потерю её из вида (удаление/превращение игрока).
        const slot = this.cruiserEngagedSlot;
        const gone = slot >= 0 ? this.objects[slot] : null;
        if (slot >= 0 && gone && gone === this.cruiserEngagedRef && gone.exploding) {
          this.endCruiserCombat('destroyed');
        } else {
          this.endCruiserCombat('lost');
        }
      } else if (len(sub(targetPos, c.pos)) > CRUISER_VISIBILITY_RANGE) {
        this.endCruiserCombat('out');
      } else {
        this.ensureCruiserSquad();
      }
    }
    // 2. Не в бою: слишком близкий подход кого-либо переводит крейсер в боевой режим.
    if (this.cruiserEngagedSlot === null) {
      const intruder = this.findCloseIntruder(c);
      if (intruder) this.engageCruiser(intruder.slot, intruder.ref, true);
    }

    let targetSlot: number | null = null; // -1 — игрок, >=0 — слот корабля
    if (this.cruiserEngagedSlot !== null) {
      targetSlot = this.cruiserEngagedSlot;
    } else {
      // Ближайший пират/таргон в радиусе действия (разовая цель, без боевого режима).
      let bestDist = CRUISER_ENEMY_RANGE;
      for (let i = 1; i <= MAX_SHIP_SLOTS; i++) {
        const o = this.objects[i];
        if (!o || !this.isCruiserEnemy(o)) continue;
        const d = len(sub(o.pos, c.pos));
        if (d < bestDist) {
          bestDist = d;
          targetSlot = i;
        }
      }
    }

    // Турели всегда доворачиваются: к цели, а без цели — обратно наружу.
    const mounts = this.cruiserLaserMounts(c);
    const targetPos: Vec3 | null = targetSlot === -1
      ? p.pos
      : targetSlot !== null
        ? (this.objects[targetSlot]?.pos ?? null)
        : null;
    if (!c.turretDirs || c.turretDirs.length !== mounts.length) {
      c.turretDirs = mounts.map((h) => norm({ x: h.x >= 0 ? 1 : -1, y: -0.25, z: 0 }));
    }
    for (let i = 0; i < mounts.length; i++) {
      const pivotWorld = add(c.pos, vecToWorld(c.basis, mounts[i]));
      let desiredLocal: Vec3;
      if (targetPos) {
        desiredLocal = worldToLocal(c.basis, norm(sub(targetPos, pivotWorld)));
      } else {
        desiredLocal = norm({ x: mounts[i].x >= 0 ? 1 : -1, y: -0.25, z: 0 });
      }
      c.turretDirs[i] = this.rotateVecToward(c.turretDirs[i], desiredLocal, CRUISER_TURRET_TURN);
    }

    if (targetSlot === null || !targetPos) {
      this.cruiserFireTimer = 0;
      this.cruiserWarned = false;
      return;
    }
    if (targetSlot === -1 && !this.cruiserWarned) {
      this.cruiserWarned = true;
      this.message('КРЕЙСЕР ОТКРЫВАЕТ ОГОНЬ!', 140, '#f88');
    }
    if (this.cruiserFireTimer > 0) {
      this.cruiserFireTimer--;
      return;
    }
    // Очередная турель стреляет, только когда ствол уже наведён на цель.
    const idx = this.cruiserLaserIndex % mounts.length;
    const pivot = mounts[idx];
    const pivotWorld = add(c.pos, vecToWorld(c.basis, pivot));
    const desired = worldToLocal(c.basis, norm(sub(targetPos, pivotWorld)));
    const dir = norm(c.turretDirs[idx]);
    if (dot(dir, desired) < 0.985) return; // ждём доворота
    this.cruiserLaserIndex = (this.cruiserLaserIndex + 1) % mounts.length;
    const from = add(pivotWorld, vecToWorld(c.basis, scale(dir, CRUISER_TURRET_LENGTH)));
    this.cruiserFireTimer = CRUISER_FIRE_INTERVAL + (this.rng.nextByte() % 6);

    if (targetSlot === -1) {
      // Огонь по игроку
      const to = add(p.pos, vecToWorld(p.basis, v3(0, 0, 0.1)));
      this.beams.push({ from, to, age: 0, duration: 7, color: [0.5, 0.78, 1] });
      this.sfx('enemyLaser');
      if (p.cloakActive) return;
      const local = worldToLocal(p.basis, sub(c.pos, p.pos));
      if (local.z > 0) p.damageFront += CRUISER_LASER_DAMAGE;
      else p.damageRear += CRUISER_LASER_DAMAGE;
    } else {
      // Огонь по нарушителю-кораблю / пирату / таргону
      const t = this.objects[targetSlot];
      if (!t || !t.active) return;
      this.beams.push({ from, to: { ...t.pos }, age: 0, duration: 7, color: [0.45, 0.75, 1] });
      this.sfx('enemyLaser');
      this.hitObject(targetSlot, 10, 'laser', false);
    }
  }

  /**
   * Столкновение игрока с полицейским крейсером: корпус — клин с остриём к
   * +Z; проверяем точку в локальных координатах (сужение к носу).
   */
  private handleCruiserCollision(): void {
    const c = this.policeCruiser;
    const p = this.player;
    if (!c || !c.active || p.dead || p.controlsLocked || p.jActive) return;
    const local = worldToLocal(c.basis, sub(p.pos, c.pos));
    const verts = c.model.vertices;
    let maxAbsX = 0;
    let bowZ = -Infinity;
    for (const v of verts) {
      maxAbsX = Math.max(maxAbsX, Math.abs(v.x));
      if (v.z > bowZ) bowZ = v.z;
    }
    let sternZ = Infinity;
    for (const v of verts) {
      if (Math.abs(v.x) >= maxAbsX - 0.05) sternZ = Math.min(sternZ, v.z);
    }
    let halfH = 0;
    for (const v of verts) {
      if (v.z <= sternZ + 0.1) halfH = Math.max(halfH, Math.abs(v.y));
    }
    if (!Number.isFinite(sternZ) || !Number.isFinite(bowZ) || bowZ <= sternZ) return;
    if (local.z < sternZ || local.z > bowZ) return;
    const t = (bowZ - local.z) / (bowZ - sternZ); // 0 у носа, 1 у кормы
    if (Math.abs(local.x) >= maxAbsX * t || Math.abs(local.y) >= Math.max(0.2, halfH) * t) return;
    // Выталкиваем игрока из корпуса и наносим урон.
    const away = len(sub(p.pos, c.pos)) > 1e-4 ? norm(sub(p.pos, c.pos)) : p.basis.f;
    p.pos = add(p.pos, scale(away, 1.2));
    p.damageFront += 18;
    this.sfx('hit');
    this.message('СТОЛКНОВЕНИЕ С КРЕЙСЕРОМ!', 80, '#f88');
    p.flightSpeed = Math.max(1, Math.floor(p.flightSpeed / 2));
    p.inputSpeed = p.flightSpeed << 8;
  }

  private handleCollisions(obj: SpaceObject, slot: number): void {
    const p = this.player;
    const rel = sub(obj.pos, p.pos);
    const local = worldToLocal(p.basis, rel);
    const threshold = obj.model.collision / 256;
    const abs = v3(Math.abs(local.x), Math.abs(local.y), Math.abs(local.z));
    if (abs.x >= threshold || abs.y >= threshold || abs.z >= threshold) return;
    if (p.dead) return;

    if (obj.kind === 'station') {
      if (obj.thargoidBase) {
        // На таргонскую базу нельзя сесть — только столкновение с корпусом.
        this.bumpThargoidBase(obj);
        return;
      }
      this.tryManualDock(obj, local);
      return;
    }
    if (obj.kind === 'cargo' || obj.kind === 'escapepod') {
      // подбор ковшом (специальные контейнеры миссий не требуют места в трюме;
      // осколки особого астероида задания подбираются и без топливного ковша)
      const canPick = this.commander.fuelScoops || obj.special === 'jobFragment';
      if (canPick && (this.commander.freeCargo > 0 || !!obj.special)) {
        this.scoopCargo(obj);
        obj.active = false;
        this.objects[slot] = null;
        return;
      }
      // иначе удар
    }
    if (obj.kind === 'ship' || obj.kind === 'asteroid') {
      // столкновение
      const dmg = (obj.model.rating & 0xff) | obj.model.collision;
      if (local.z > 0) p.damageFront += dmg;
      else p.damageRear += dmg;
      this.sfx('blast');
      this.message('СТОЛКНОВЕНИЕ!', 80, '#f88');
      this.destroyObject(slot, 'bomb');
    }
  }

  /** Столкновение игрока с таргонской базой: отбрасывание и урон, стыковка невозможна. */
  private bumpThargoidBase(base: SpaceObject): void {
    const p = this.player;
    const rel = sub(p.pos, base.pos);
    const dist = len(rel);
    const away = dist > 1e-4 ? norm(rel) : p.basis.f;
    p.pos = add(base.pos, scale(away, Math.max(base.radius + 0.35, dist)));
    p.damageFront += 12;
    this.sfx('hit');
    this.message('ТАРГОНСКАЯ БАЗА: СТЫКОВКА НЕВОЗМОЖНА', 120, '#f88');
    p.flightSpeed = Math.max(1, Math.floor(p.flightSpeed / 2));
    p.inputSpeed = p.flightSpeed << 8;
  }

  private scoopCargo(obj: SpaceObject): void {
    const c = this.commander;
    // Специальные контейнеры миссий: не занимают трюм
    if (obj.special === 'cloak') {
      this.missionPhase = 0;
      c.missionFlags |= MS_CLOAK_BIT;
      this.message(MISSION_TEXT.mission2Got, 260, '#c9a2ff');
      if (!(c.missionFlags & MS_MARK3_BIT)) {
        c.missionFlags |= MS_MARK3_BIT;
        c.mission3 = 1;
      }
      this.sfx('ok');
      return;
    }
    if (obj.special === 'alien') {
      c.alienComputer = (c.alienComputer + 1) & 0xff; // ALIEN_OWN_BIT = бит 0
      this.message(MISSION_TEXT.mission5Got, 240, '#8f8');
      this.sfx('ok');
      return;
    }
    if (obj.special === 'jobFragment') {
      const job = this.activeJob;
      this.sfx('scoop');
      if (!job || job.kind !== 'asteroid') {
        this.message('ОСКОЛОК НЕ НУЖЕН', 80, '#ffd166');
        return;
      }
      const required = job.fragmentsRequired ?? 3;
      job.fragmentsCollected = Math.min(required, (job.fragmentsCollected ?? 0) + 1);
      if (job.fragmentsCollected >= required) {
        this.message(
          `ВСЕ ОСКОЛКИ СОБРАНЫ (${required}/${required}) — ДОСТАВЬТЕ ИХ НА СТАНЦИЮ «${job.originName.toUpperCase()}»`,
          300, '#8f8',
        );
        this.sfx('ok');
      } else {
        this.message(`ОСКОЛОК ПОДОБРАН (${job.fragmentsCollected}/${required})`, 160, '#8f8');
      }
      return;
    }
    let idx = obj.cargoType;
    if (idx < 0 || idx > 16) idx = this.rng.nextByte() % 12;
    if (idx === 16) idx = 12;
    if (c.cargo[idx] >= 255) {
      this.message('ТРЮМ ПЕРЕПОЛНЕН', 80, '#f88');
      return;
    }
    if (idx < 13 || idx === 16) {
      if (c.freeCargo <= 0) {
        this.message('ТРЮМ ПЕРЕПОЛНЕН', 80, '#f88');
        return;
      }
      c.freeCargo--;
    }
    // MINERAL LIFE: колонизация проверяется до увеличения количества минералов
    if (idx === 12) this.tryColonizeMinerals(idx);
    c.cargo[idx] += 1;
    this.sfx('scoop');
    this.message(`ПОДОБРАНО: ${this.goodName(idx).toUpperCase()}`, 100, '#8f8');
  }

  goodName(idx: number): string {
    const names = [
      'Продовольствие', 'Текстиль', 'Радиоактивные материалы', 'Рабы', 'Алкоголь и вина',
      'Предметы роскоши', 'Наркотики', 'Компьютеры', 'Промышленное оборудование', 'Сплавы',
      'Огнестрельное оружие', 'Меха', 'Минералы', 'Золото', 'Платина', 'Драгоценные камни',
      'Инопланетные предметы',
    ];
    return names[idx] ?? 'Груз';
  }

  private tryManualDock(station: SpaceObject, _local: Vec3): void {
    if (station.thargoidBase) return;
    const p = this.player;
    // Ось стыковки станции — её локальный +Z (порт направлен на игрока при входе в систему)
    const dockAxis = station.basis.f;
    const toStation = norm(sub(station.pos, p.pos));
    const alignment = dot(p.basis.f, toStation);
    const portFacing = dot(norm(sub(p.pos, station.pos)), dockAxis);
    // мягкая стыковка: игрок смотрит на станцию, скорость не слишком велика, порт соосен
    const speed = p.flightSpeed;
    if (alignment > 0.94 && portFacing > 0.6 && speed <= 20) {
      this.dockWithStation();
      return;
    }
    // иначе — урон/авария
    p.damageFront += 12 + 2 * speed;
    this.sfx('hit');
    this.message('НЕУДАЧНАЯ СТЫКОВКА!', 100, '#f88');
    // отбрасываем игрока назад
    p.pos = add(p.pos, scale(toStation, -0.4 * CORIOLIS_SCALE));
    p.flightSpeed = Math.max(1, Math.floor(p.flightSpeed / 2));
    p.inputSpeed = p.flightSpeed << 8;
    if (speed > 20 || p.flightSpeed > 18) {
      p.dead = true;
      this.gameoverReason = 'Авария при стыковке';
    }
  }

  private checkDocking(): void {
    const station = this.objects[0];
    if (!station || !station.active) {
      this.player.stationZone = false;
      return;
    }
    const d = len(sub(station.pos, this.player.pos));
    this.player.stationZone = d < STATION_ZONE_RADIUS && !station.thargoidBase;
  }

  /** Охранная зона станции: игрок рядом со станцией или в туннеле старта/посадки. */
  isStationProtected(): boolean {
    if (this.player.tunnelPhase !== 0) return true;
    const station = this.objects[0];
    if (!station || !station.active) return false;
    if (station.thargoidBase || station.faction === 'thargoids') return false;
    return len(sub(station.pos, this.player.pos)) < STATION_ZONE_RADIUS;
  }

  /** Охранная зона полицейского крейсера: вокруг станции, покрывает его стоянку
   *  и радиус видимости (диск радиуса CRUISER_GUARD_RADIUS вокруг станции). */
  isInCruiserGuardZone(pos: Vec3): boolean {
    const station = this.objects[0];
    if (!station || !station.active || station.thargoidBase) return false;
    const cruiser = this.policeCruiser;
    if (!cruiser || !cruiser.active) return false;
    return len(sub(pos, station.pos)) <= CRUISER_GUARD_RADIUS;
  }

  /** Разрешено ли появление пиратов в точке: вне охранной зоны крейсера и
   *  только между точкой выхода игрока из гиперпрыжка и охранной зоной. */
  pirateSpawnAllowedAt(pos: Vec3): boolean {
    const station = this.objects[0];
    if (!station || !station.active) return true;
    if (this.isInCruiserGuardZone(pos)) return false;
    const exit = this.jumpExitPos;
    if (exit) {
      const exitDist = len(sub(exit, station.pos));
      if (len(sub(pos, station.pos)) > exitDist) return false;
    }
    return true;
  }

  private updateCombatFeedback(): void {
    // Сообщение о низкой энергии
    const p = this.player;
    const totalE = p.energy[0] + p.energy[1] + p.energy[2] + p.energy[3];
    if (totalE < 60 && this.frame % 60 === 0) {
      this.message('ЭНЕРГИЯ НА ИСХОДЕ', 80, '#f88');
    }
    if (p.frontShield < 30 || p.rearShield < 30) {
      if (this.frame % 90 === 0) this.message('ЩИТЫ НА ИСХОДЕ', 80, '#f88');
    }
    if (p.inputYaw !== 0 || p.inputPitch !== 0) {
      // ничего
    }
  }

  // ------------------------------------------------------------- трафик станции
  /** Случайная пользовательская модель подходящей фракции (или null). */
  private pickCustomShipModel(factions: readonly string[]): number | null {
    const pool = allModels().filter((m) => isCustomModel(m.id) && m.custom && factions.includes(m.custom.faction));
    if (pool.length === 0) return null;
    return pool[this.rng.nextByte() % pool.length].id;
  }

  private pickStationTrafficModel(): number {
    const r = this.rng.nextByte();
    const station = this.objects[0];
    const stationFaction = station?.faction ?? factionOfSystem(this.currentSystem.government);
    if (stationFaction === 'pirates') {
      // Пиратская станция: свои корабли (нейтральны, пока их не тронуть)
      if (r < 60) return 16; // Sidewinder
      if (r < 130) return 12; // CobraPirate
      if (r < 185) return 11; // PythonPirate
      if (r < 225) return 14; // FerDeLance
      if (r < 242) return ED_SHIP_IDS.Mamba;
      if (r < 252) return ED_SHIP_IDS.KraitMkII;
      const customPirate = this.pickCustomShipModel(['pirates']);
      if (customPirate !== null) return customPirate;
      return ED_SHIP_IDS.KraitMkII;
    }
    const econ = this.currentSystem.economy & 7;
    const agricultural = econ >= 4;
    if (r < 22) return 8; // Viper — патруль/эскорт Империи
    if (agricultural) {
      if (r < 100) return 9; // торговая Cobra Mk III
      if (r < 150) return 17; // Adder
      if (r < 175) return 10; // Python
      if (r < 185) return ED_SHIP_IDS.Hauler;
      if (r < 195) return ED_SHIP_IDS.Type6Transporter;
      if (r < 205) return ED_SHIP_IDS.Dolphin;
      if (r < 215) return ED_SHIP_IDS.Keelback;
      if (r < 225) return ED_SHIP_IDS.Orca;
      if (r < 235) return ED_SHIP_IDS.BelugaLiner;
      if (r < 245) return ED_SHIP_IDS.CobraMkIV;
      if (r < 252) return ED_SHIP_IDS.Type7Transporter;
      const customTrade = this.pickCustomShipModel(['trade', 'empire']);
      return customTrade ?? ED_SHIP_IDS.Type9Heavy;
    }
    if (r < 100) return 9;
    if (r < 160) return 10;
    if (r < 190) return 17;
    if (r < 205) return ED_SHIP_IDS.Type6Transporter;
    if (r < 218) return ED_SHIP_IDS.Type7Transporter;
    if (r < 230) return ED_SHIP_IDS.Type9Heavy;
    if (r < 240) return ED_SHIP_IDS.Anaconda;
    if (r < 246) return ED_SHIP_IDS.Keelback;
    if (r < 252) return ED_SHIP_IDS.CobraMkIV;
    const customAny = this.pickCustomShipModel(['trade', 'empire']);
    return customAny ?? ED_SHIP_IDS.KraitPhantom;
  }

  /**
   * Создать гражданский корабль у станции: 'inbound' приходит из прыжка и
   * садится на станцию, 'outbound' выходит из станции и уходит в прыжок.
   */
  spawnStationTraffic(inbound?: boolean): SpaceObject | null {
    const station = this.objects[0];
    if (!station || !station.active) return null;
    // У станции таргонидов гражданского трафика нет.
    if (station.faction === 'thargoids') return null;
    // Под атакой станция не выпускает гражданские корабли.
    if (this.stationAttackTimer > 0) return null;
    const slot = this.findFreeSlot();
    if (slot < 0) return null;
    // бит 2 генератора распределён равномерно (младшие биты смещены)
    const incoming = inbound ?? ((this.rng.nextByte() & 4) === 0);
    const modelId = this.pickStationTrafficModel();
    const obj = this.spawnObject(slot, modelId, {
      hostility: 0,
      target: 0,
      laserTimer: 99999,
      flags2: 0,
    });
    obj.hostility = 0;
    const port = add(station.pos, scale(station.basis.f, station.radius + 0.35));
    if (incoming) {
      // Входящий корабль выходит из прыжка далеко от станции — на том же удалении,
      // что и игрок после гиперпрыжка (1200–3000), а не рядом со станцией.
      const baseAng = (this.rng.nextByte() / 255) * Math.PI * 2;
      const el = ((this.rng.nextByte() / 255) - 0.5) * Math.PI * 0.5;
      const dist = TRAFFIC_JUMP_IN_MIN_DISTANCE
        + (this.rng.nextByte() / 255) * (TRAFFIC_JUMP_IN_MAX_DISTANCE - TRAFFIC_JUMP_IN_MIN_DISTANCE);
      let pos = station.pos;
      for (let attempt = 0; attempt < 12; attempt++) {
        const ang = baseAng + attempt * 0.7;
        const dir = v3(Math.cos(ang) * Math.cos(el), Math.sin(el), Math.sin(ang) * Math.cos(el));
        const cand = add(station.pos, scale(dir, dist));
        if (attempt === 11) { pos = cand; break; }
        let clear = true;
        for (const b of this.celestial) {
          if (len(sub(cand, b.pos)) < b.radius * 2.5 + 4) { clear = false; break; }
        }
        if (clear) {
          for (const a of this.stationaryObjects) {
            if (!a.active) continue;
            if (len(sub(cand, a.pos)) < a.radius + J_MINING_CLEARANCE + 3) { clear = false; break; }
          }
        }
        if (clear) { pos = cand; break; }
      }
      obj.pos = pos;
      obj.basis = identityBasis();
      steerBasisToward(obj.basis, norm(sub(port, obj.pos)), Math.PI);
      orthonormalize(obj.basis);
      obj.speed = 14 + (this.rng.nextByte() % 7);
      obj.stationTraffic = 'inbound';
      obj.trafficStage = 'jumpin';
      const kind = this.rng.nextByte() < 165 ? 'hyper' : 'j';
      obj.jumpAnim = { kind, dir: 'in', elapsed: 0, duration: 46 + (this.rng.nextByte() % 16) };
    } else {
      const outDir = norm(add(station.basis.f, v3(
        ((this.rng.nextByte() / 255) - 0.5) * 0.9,
        ((this.rng.nextByte() / 255) - 0.5) * 0.5,
        ((this.rng.nextByte() / 255) - 0.5) * 0.9,
      )));
      // Старт из шлюза: корабль появляется у входа в тоннель и выходит через него.
      obj.pos = add(port, scale(station.basis.f, -0.55));
      obj.basis = identityBasis();
      steerBasisToward(obj.basis, outDir, Math.PI);
      orthonormalize(obj.basis);
      obj.speed = 12;
      obj.stationTraffic = 'outbound';
      obj.trafficStage = 'launch';
      obj.trafficTimer = TRAFFIC_LAUNCH_FRAMES;
      obj.trafficJumpDist = 22 + (this.rng.nextByte() % 12);
    }
    return obj;
  }

  /** Автомат состояний гражданского корабля: прилёт → посадка / вылет → прыжок. */
  private updateStationTrafficShip(obj: SpaceObject, i: number): void {
    const station = this.objects[0];
    if (!station || !station.active) {
      obj.active = false;
      this.objects[i] = null;
      return;
    }
    // Входящий корабль выходит из прыжка далеко от станции (как игрок) и летит к ней —
    // не убираем его, пока он в пути; остальные корабли убираются за 110 от игрока.
    const despawnDistance = obj.stationTraffic === 'inbound'
      ? TRAFFIC_JUMP_IN_MAX_DISTANCE + STATION_TRAFFIC_RADIUS + 300
      : 110;
    if (len(sub(obj.pos, this.player.pos)) > despawnDistance) {
      obj.active = false;
      this.objects[i] = null;
      return;
    }
    switch (obj.trafficStage) {
      case 'jumpin':
        return;
      case 'launch': {
        obj.trafficTimer = (obj.trafficTimer ?? 0) - 1;
        obj.pos = add(obj.pos, scale(obj.basis.f, 0.4 / TRAFFIC_LAUNCH_FRAMES));
        if (obj.trafficTimer <= 0) obj.trafficStage = 'depart';
        return;
      }
      case 'dock': {
        obj.trafficTimer = (obj.trafficTimer ?? 0) - 1;
        const station2 = this.objects[0];
        if (station2) {
          const axis2 = station2.basis.f;
          const port2 = stationPortPoint(station2.pos, axis2, station2.radius);
          const t = 1 - Math.max(0, obj.trafficTimer ?? 0) / TRAFFIC_DOCK_FRAMES;
          // Втягиваемся в шлюз вдоль оси стыковки, пока корабль сжимается.
          obj.pos = add(port2, scale(axis2, -0.85 * t));
        }
        if (obj.trafficTimer <= 0) {
          obj.active = false;
          this.objects[i] = null;
        }
        return;
      }
      case 'approach': {
        const axis = station.basis.f;
        const port = stationPortPoint(station.pos, axis, station.radius);
        const distPort = len(sub(port, obj.pos));
        const turn = Math.min(0.05, 0.02 + obj.model.maxSpeed * 0.0003);
        // Целевая скорость пропорциональна оставшейся дистанции: вдали от станции
        // (выход из прыжка за 1200–3000) — быстрый крейсерский ход, у порта плавное торможение.
        const approachSpeed = (d: number): number =>
          Math.max(2.5, Math.min(TRAFFIC_APPROACH_MAX_SPEED, d * TRAFFIC_APPROACH_SPEED_GAIN));
        if (!obj.trafficFinal) {
          // Маршрут: к воротам перед шлюзом напрямую или в обход станции.
          const route = stationApproachTarget(station.pos, axis, station.radius, obj.pos);
          const toTarget = sub(route.target, obj.pos);
          const distTarget = len(toTarget);
          steerBasisToward(obj.basis, norm(toTarget), turn);
          const targetSpeed = approachSpeed(distPort);
          const maxStep = targetSpeed < obj.speed ? 4 : 0.8;
          obj.speed = obj.speed + Math.max(-maxStep, Math.min(maxStep, targetSpeed - obj.speed));
          // трафик у станции движется в обычном темпе (без общего замедления)
          obj.pos = add(obj.pos, scale(obj.basis.f, (obj.speed / 128) * FLIGHT_SPEED_SCALE * 2.2));
          if (route.direct && distTarget < 1.0) obj.trafficFinal = true;
          return;
        }
        // Заход в шлюз: только по оси стыковки через порт (не в грани).
        if (distPort < 0.5) {
          obj.trafficStage = 'dock';
          obj.trafficTimer = TRAFFIC_DOCK_FRAMES;
          obj.trafficFinal = false;
          obj.speed = 0;
          obj.pos = { ...port };
          return;
        }
        steerBasisToward(obj.basis, norm(sub(port, obj.pos)), turn);
        // Торможение при подлёте: чем ближе к порту, тем меньше скорость.
        const targetSpeed = approachSpeed(distPort);
        const maxStep = targetSpeed < obj.speed ? 4 : 0.8;
        obj.speed = obj.speed + Math.max(-maxStep, Math.min(maxStep, targetSpeed - obj.speed));
        obj.pos = add(obj.pos, scale(obj.basis.f, (obj.speed / 128) * FLIGHT_SPEED_SCALE * 2.2));
        // Подтягиваем центр корабля к оси шлюза: проём узкий, заходить нужно точно.
        const rel = sub(obj.pos, station.pos);
        const along = dot(rel, axis);
        if (along > 0.2) {
          const lateral = sub(rel, scale(axis, along));
          obj.pos = sub(obj.pos, scale(lateral, 0.18));
        }
        return;
      }
      case 'depart': {
        obj.speed = Math.min(30, obj.speed + 0.2);
        obj.pos = add(obj.pos, scale(obj.basis.f, (obj.speed / 128) * FLIGHT_SPEED_SCALE * 2.2));
        const distStation = len(sub(obj.pos, station.pos));
        if (distStation > (obj.trafficJumpDist ?? 30)) {
          obj.trafficStage = 'jumpout';
          const kind = this.rng.nextByte() < 150 ? 'hyper' : 'j';
          obj.jumpAnim = { kind, dir: 'out', elapsed: 0, duration: 48 };
        }
        return;
      }
      default:
        return;
    }
  }

  /** Периодическое появление гражданских кораблей у станции; частота зависит от богатства планеты. */
  private updateStationTraffic(): void {
    const station = this.objects[0];
    if (!station || !station.active) return;
    if (station.faction === 'thargoids') return;
    if (this.stationAttackTimer > 0) {
      this.stationAttackTimer--;
      return;
    }
    const dist = len(sub(station.pos, this.player.pos));
    if (dist > STATION_TRAFFIC_RADIUS) return;
    if (this.stationTrafficTimer > 0) this.stationTrafficTimer--;
    if (this.stationTrafficTimer > 0) return;
    const cfg = stationTrafficConfig(this.currentSystem.economy);
    this.stationTrafficTimer = cfg.interval + (this.rng.nextByte() % Math.max(1, cfg.interval >> 1));
    let count = 0;
    for (let i = 1; i <= MAX_SHIP_SLOTS; i++) {
      const o = this.objects[i];
      if (o && o.active && o.stationTraffic) count++;
    }
    if (count >= cfg.maxShips) return;
    this.spawnStationTraffic();
  }

  private updateSpawning(): void {
    // CombatState.SpawnCounter — 8-битный счётчик по кругу: DEC A каждый кадр,
    // попытка появления только при переходе в 0 (0 -> 255). Итого раз в ~256 кадров.
    if (this.spawnCounter > 0) {
      this.spawnCounter--;
    } else {
      this.spawnCounter = 255;
      return;
    }
    if (this.spawnCounter !== 0) return;
    if (this.isStationProtected()) return;
    if (this.activeShipCount() >= 4) return;
    if (this.commander.systemSeed.length < 6) return;
    // специальные системы не трогаем
    this.spawnTraffic();
  }

  /** Идёт ли сейчас битва за текущую систему. */
  activeBattleHere(): boolean {
    return !!this.war.battle && this.war.battle.key === systemKeyFromSeed(this.commander.systemSeed);
  }

  /** Если в текущей системе идёт битва — выставляет эскадры обеих сторон. */
  private spawnBattleAttackersIfNeeded(): void {
    if (this.activeBattleHere()) this.spawnBattleFleets();
  }

  /** Линейная формация капитальных кораблей поперёк линии боя. */
  private battleCapitalLine(anchor: Vec3, forward: Vec3, side: Vec3, count: number): Vec3[] {
    const out: Vec3[] = [];
    for (let i = 0; i < count; i++) {
      const lateral = (i - (count - 1) / 2) * BATTLE_CAPITAL_SPACING;
      const depth = (i % 2 === 0 ? -1 : 1) * 10;
      out.push(add(anchor, add(scale(side, lateral), scale(forward, depth))));
    }
    return out;
  }

  /**
   * Позиции в плоскости строя (поперёк линии боя) с гарантированным
   * минимальным интервалом: сетка с шагом minSep, заполняемая кольцами.
   */
  private battleSpreadPositions(
    anchor: Vec3,
    forward: Vec3,
    side: Vec3,
    count: number,
    spread: number,
    minSep: number,
    existing: Vec3[],
  ): Vec3[] {
    // Ось «вверх» строго перпендикулярна линии боя, чтобы строй был плоскостью.
    let up = cross(forward, side);
    if (len(up) < 1e-3) up = v3(0, 1, 0);
    up = norm(up);
    const step = minSep * 1.05;
    const placed: Vec3[] = [];
    const all = [...existing];
    const maxRing = Math.max(1, Math.ceil(spread / step));
    for (let ring = 0; ring <= maxRing + 4 && placed.length < count; ring++) {
      const cells: Array<[number, number]> = [];
      if (ring === 0) {
        cells.push([0, 0]);
      } else {
        for (let ix = -ring; ix <= ring; ix++) {
          for (let iy = -ring; iy <= ring; iy++) {
            if (Math.max(Math.abs(ix), Math.abs(iy)) !== ring) continue;
            cells.push([ix, iy]);
          }
        }
        // случайный сдвиг старта, чтобы строй не был перекошен в один угол
        const shift = this.rng.nextByte() % cells.length;
        cells.splice(0, cells.length, ...cells.slice(shift).concat(cells.slice(0, shift)));
      }
      for (const [ix, iy] of cells) {
        if (placed.length >= count) break;
        const p = add(anchor, add(scale(side, ix * step), scale(up, iy * step)));
        let ok = true;
        for (const q of all) {
          if (len(sub(q, p)) < minSep) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
        placed.push(p);
        all.push(p);
      }
    }
    while (placed.length < count) {
      const k = placed.length + 1;
      placed.push(add(anchor, add(scale(side, k * step), scale(up, step * 0.5))));
    }
    return placed;
  }

  /** Поставить корабль эскадры в точку строя, развернуть к противнику и обнулить поведение. */
  private positionBattleShip(obj: SpaceObject, pos: Vec3, lookAt: Vec3): void {
    obj.pos = { ...pos };
    obj.battleFleet = true;
    obj.patrol = undefined;
    obj.basis = identityBasis();
    steerBasisToward(obj.basis, norm(sub(lookAt, pos)), Math.PI);
    orthonormalize(obj.basis);
    obj.speed = obj.battleRole === 'capital'
      ? BATTLE_CAPITAL_SPEED
      : Math.max(6, Math.floor(obj.model.maxSpeed / 2));
    obj.acceleration = 0;
    obj.laserTimer = 12 + (this.rng.nextByte() % 30);
    if (obj.model.hardpoints && obj.model.hardpoints.length > 0) {
      obj.turretDirs = obj.model.hardpoints.map((h) => norm({ x: h.x >= 0 ? 1 : -1, y: -0.4, z: 0 }));
    }
  }

  /** Создать корабль эскадры битвы: выходит из гиперперехода и нацелен на врага. */
  private spawnBattleShip(
    modelId: number,
    faction: FactionId,
    side: 'human' | 'thargoids',
    role: 'capital' | 'fighter' | 'trader' | 'thargoid',
    pos: Vec3,
    lookAt: Vec3,
  ): SpaceObject | null {
    const slot = this.findFreeSlot();
    if (slot < 0) return null;
    const obj = this.spawnObject(slot, modelId, {
      faction,
      pos: { ...pos },
      speed: 0,
      hostility: side === 'thargoids' ? OBJ_HOSTILE_BIT : 0,
      target: 0,
    });
    obj.battleSide = side;
    obj.battleRole = role;
    obj.battleFleet = true;
    obj.launchCount = 0;
    // Мелкие таргоны в битве не должны быть картонными: поднимаем их запас
    // энергии (255 — служебное значение «неуязвим», поэтому не выше 250).
    if (faction === 'thargoids' && obj.maxEnergy < 180) {
      obj.maxEnergy = 180;
      obj.energy = 180;
    }
    this.positionBattleShip(obj, pos, lookAt);
    this.beginJumpIn(obj);
    return obj;
  }

  /**
   * Собрать эскадры битвы: имперский флот (2–4 линейных корабля, 10–15
   * истребителей, 1–5 торговцев) против примерно равного числа таргонов
   * (2–4 линкора и остальные корабли). Эскадры строятся далеко от базы
   * и с большими интервалами между кораблями.
   */
  private spawnBattleFleets(): void {
    const b = this.war.battle;
    if (!b || !this.activeBattleHere()) return;
    if (this.battleFleetKey === b.key) return;
    this.battleFleetKey = b.key;

    // Уже присутствующих таргонов (патруль у базы) втягиваем в битву и
    // перестраиваем в эскадру далеко от базы.
    const existingThargoidShips: SpaceObject[] = [];
    for (let i = 1; i <= MAX_SHIP_SLOTS; i++) {
      const o = this.objects[i];
      if (o && o.active && !o.exploding && o.kind === 'ship' && o.faction === 'thargoids') {
        if (!o.battleSide) {
          o.battleSide = 'thargoids';
          o.battleRole = 'thargoid';
        }
        o.battleFleet = true;
        o.patrol = undefined;
        o.hostility |= OBJ_HOSTILE_BIT;
        existingThargoidShips.push(o);
      }
    }
    const existingThargoids = existingThargoidShips.length;

    const station = this.objects[0];
    const basePos = station && station.active ? station.pos : this.player.pos;
    const planet = this.getPrimaryPlanet();
    let forward = sub(this.player.pos, basePos);
    if (len(forward) < 20) forward = planet ? scale(planet.pos, -1) : v3(0, 0, 1);
    forward = norm(forward);
    let sideDir = cross(v3(0, 1, 0), forward);
    if (len(sideDir) < 1e-3) sideDir = v3(1, 0, 0);
    sideDir = norm(sideDir);

    // Эскадры по разные стороны от базы, далеко от неё.
    const humanAnchor = add(basePos, scale(forward, BATTLE_HUMAN_ANCHOR_DIST));
    const thargoidAnchor = add(basePos, scale(forward, BATTLE_THARGOID_ANCHOR_DIST));
    const humanSystem = b.defender === 'human';

    const span = (min: number, max: number): number => min + (this.rng.nextByte() % (max - min + 1));
    const capitals = span(BATTLE_CAPITAL_MIN, BATTLE_CAPITAL_MAX);
    const fighters = span(BATTLE_FIGHTER_MIN, BATTLE_FIGHTER_MAX);
    const traders = span(BATTLE_TRADER_MIN, BATTLE_TRADER_MAX);

    // --- Имперская эскадра
    let spawnedHumans = 0;
    let spawnedCapitals = 0;
    let spawnedFighters = 0;
    const humanPlaced: Vec3[] = [];
    const capPositions = this.battleCapitalLine(humanAnchor, forward, sideDir, capitals);
    for (let i = 0; i < capitals; i++) {
      humanPlaced.push(capPositions[i]);
      if (this.spawnBattleShip(IMPERIAL_BATTLESHIP_MODEL_ID, 'empire', 'human', 'capital', capPositions[i], thargoidAnchor)) {
        spawnedHumans++;
        spawnedCapitals++;
      }
    }
    const fighterPositions = this.battleSpreadPositions(
      humanAnchor, forward, sideDir, fighters, BATTLE_FLEET_SPREAD, BATTLE_FIGHTER_SEPARATION, humanPlaced,
    );
    for (let i = 0; i < fighters; i++) {
      humanPlaced.push(fighterPositions[i]);
      if (this.spawnBattleShip(IMPERIAL_FIGHTER_MODEL_ID, 'empire', 'human', 'fighter', fighterPositions[i], thargoidAnchor)) {
        spawnedHumans++;
        spawnedFighters++;
      }
    }
    const traderPositions = this.battleSpreadPositions(
      humanAnchor, forward, sideDir, traders, BATTLE_FLEET_SPREAD, BATTLE_FIGHTER_SEPARATION + 4, humanPlaced,
    );
    for (let i = 0; i < traders; i++) {
      if (this.spawnBattleShip(9, 'trade', 'human', 'trader', traderPositions[i], thargoidAnchor)) spawnedHumans++;
    }

    // --- Таргонская эскадра
    const humanTotal = spawnedHumans + (this.player.dead ? 0 : 1);
    const thargCapitals = span(BATTLE_CAPITAL_MIN, BATTLE_CAPITAL_MAX);
    let spawnedThargoids = 0;
    let spawnedThargCapitals = 0;
    const thargPlaced: Vec3[] = [];
    const thargCapPositions = this.battleCapitalLine(thargoidAnchor, scale(forward, -1), sideDir, thargCapitals);
    for (let i = 0; i < thargCapitals; i++) {
      thargPlaced.push(thargCapPositions[i]);
      if (this.spawnBattleShip(THARGOID_CAPITAL_MODEL_ID, 'thargoids', 'thargoids', 'capital', thargCapPositions[i], humanAnchor)) {
        spawnedThargoids++;
        spawnedThargCapitals++;
      }
    }
    const needRegular = Math.max(0, humanTotal - existingThargoids - spawnedThargCapitals);
    const regularTotal = existingThargoids + needRegular;
    const regularPositions = this.battleSpreadPositions(
      thargoidAnchor, scale(forward, -1), sideDir, regularTotal, BATTLE_FLEET_SPREAD, BATTLE_FIGHTER_SEPARATION, thargPlaced,
    );
    let regIdx = 0;
    for (const o of existingThargoidShips) {
      o.battleSide = 'thargoids';
      o.battleRole = 'thargoid';
      this.positionBattleShip(o, regularPositions[regIdx++], humanAnchor);
      this.beginJumpIn(o);
    }
    for (let i = 0; i < needRegular; i++) {
      const modelId = this.rng.nextByte() < 140 ? 15 : 18;
      if (this.spawnBattleShip(modelId, 'thargoids', 'thargoids', 'thargoid', regularPositions[regIdx++], humanAnchor)) {
        spawnedThargoids++;
      }
    }

    // Сценарий битвы: сначала бой, затем (если есть) база, сбор истребителей и уход.
    this.battleFlow = {
      key: b.key,
      phase: 'fight',
      timer: 0,
      humanCapitalsTotal: spawnedCapitals,
      totalFighters: spawnedFighters,
      collectedFighters: 0,
    };
    if (spawnedHumans > 0 || spawnedThargoids > 0) {
      this.message(
        humanSystem ? 'ТАРГОНЫ АТАКУЮТ СИСТЕМУ!' : 'ИМПЕРСКИЙ ФЛОТ АТАКУЕТ СИСТЕМУ!',
        180,
        humanSystem ? '#f88' : '#8ef',
      );
    }
  }

  /** Выбрать ближайшую цель для корабля битвы: вражеский корабль, для таргонов — и игрок. */
  private pickBattleTarget(obj: SpaceObject, mySlot: number): { slot: number; pos: Vec3 } | null {
    const side = obj.battleSide;
    if (!side) return null;
    let best: { slot: number; pos: Vec3; dist: number } | null = null;
    for (let i = 1; i <= MAX_SHIP_SLOTS; i++) {
      if (i === mySlot) continue;
      const o = this.objects[i];
      if (!o || !o.active || o.exploding || o.kind !== 'ship') continue;
      if (side === 'human') {
        if (o.faction !== 'thargoids') continue;
      } else {
        if (o.battleSide !== 'human') continue;
      }
      const d = len(sub(o.pos, obj.pos));
      if (!best || d < best.dist) best = { slot: i, pos: o.pos, dist: d };
    }
    if (side === 'thargoids' && !this.player.dead) {
      const d = len(sub(this.player.pos, obj.pos));
      if (!best || d < best.dist) best = { slot: -1, pos: this.player.pos, dist: d };
    }
    return best ? { slot: best.slot, pos: best.pos } : null;
  }

  /** Выстрел корабля битвы по другому кораблю (для линкора — из наведённой турели). */
  private battleFire(obj: SpaceObject, targetSlot: number): boolean {
    const t = this.objects[targetSlot];
    if (!t || !t.active || t.exploding) return false;
    let from: Vec3 = add(obj.pos, scale(obj.basis.f, 0.3));
    const hp = obj.model.hardpoints;
    if (obj.turretDirs && hp && hp.length > 0 && obj.turretDirs.length === hp.length) {
      // Турели стреляют по очереди: начинаем с очередной и берём первую наведённую.
      let fired = false;
      const start = ((obj.laserMountIndex ?? 0) % hp.length + hp.length) % hp.length;
      for (let k = 0; k < hp.length; k++) {
        const idx = (start + k) % hp.length;
        const pivotWorld = add(obj.pos, vecToWorld(obj.basis, hp[idx]));
        const desired = worldToLocal(obj.basis, norm(sub(t.pos, pivotWorld)));
        const dir = norm(obj.turretDirs[idx]);
        if (dot(dir, desired) >= 0.94) {
          from = add(pivotWorld, vecToWorld(obj.basis, scale(dir, CRUISER_TURRET_LENGTH)));
          obj.laserMountIndex = (idx + 1) % hp.length;
          fired = true;
          break;
        }
      }
      if (!fired) return false;
    } else if (hp && hp.length > 0) {
      const mountIndex = this.nextHardpointIndex(obj);
      from = this.hardpointWorld(obj, mountIndex) ?? add(obj.pos, scale(obj.basis.f, 0.3));
    } else {
      from = add(obj.pos, scale(obj.basis.f, 0.3));
    }
    const color: [number, number, number] = obj.faction === 'thargoids' ? [1, 0.55, 0.2] : [0.45, 0.75, 1];
    this.beams.push({ from, to: { ...t.pos }, age: 0, duration: 7, color });
    this.sfx('enemyLaser');
    const dmg = obj.battleRole === 'capital' ? 14 : 8;
    this.hitObject(targetSlot, dmg, 'laser', false, obj.battleSide, obj);
    return true;
  }

  /** Живые корабли стороны битвы (можно сузить ролью). */
  private liveBattleShips(
    side: 'human' | 'thargoids',
    role?: 'capital' | 'fighter' | 'trader' | 'thargoid',
  ): SpaceObject[] {
    const out: SpaceObject[] = [];
    for (let i = 1; i <= MAX_SHIP_SLOTS; i++) {
      const o = this.objects[i];
      if (!o || !o.active || o.exploding || o.kind !== 'ship') continue;
      if (o.battleSide !== side) continue;
      if (role && o.battleRole !== role) continue;
      out.push(o);
    }
    return out;
  }

  private removeBattleShip(obj: SpaceObject): void {
    const idx = this.objects.indexOf(obj);
    if (idx >= 0) this.objects[idx] = null;
    obj.active = false;
  }

  private battleBaseHere(): SpaceObject | null {
    const base = this.objects[0];
    if (base && base.active && !base.exploding && base.thargoidBase && base.energy > 0) return base;
    return null;
  }

  /** Навести турели корабля на точку (плавный доворот). */
  private aimTurretsAt(obj: SpaceObject, targetPos: Vec3, turn = CRUISER_TURRET_TURN): void {
    const hp = obj.model.hardpoints;
    if (!obj.turretDirs || !hp || obj.turretDirs.length !== hp.length) return;
    for (let i = 0; i < hp.length; i++) {
      const pivotWorld = add(obj.pos, vecToWorld(obj.basis, hp[i]));
      const desiredLocal = worldToLocal(obj.basis, norm(sub(targetPos, pivotWorld)));
      obj.turretDirs[i] = this.rotateVecToward(obj.turretDirs[i], desiredLocal, turn);
    }
  }

  /**
   * Сценарий активной битвы: бой → уничтожение таргонской базы (если есть) →
   * сбор истребителей линейными кораблями → уход флота в гипер → возврат игрока.
   * Поражение (все имперские линейные корабли уничтожены) — немедленная
   * эвакуация игрока.
   */
  private updateBattleFlow(flow: BattleFlow): void {
    const b = this.war.battle;
    if (!b || b.key !== flow.key) {
      this.battleFlow = null;
      return;
    }
    flow.timer++;
    const humanCapitals = this.liveBattleShips('human', 'capital');
    // В фазе ухода линкоры уже ушли в гипер — это не поражение.
    if (flow.phase !== 'depart' && flow.humanCapitalsTotal > 0 && humanCapitals.length === 0) {
      this.message('ВСЕ ЛИНЕЙНЫЕ КОРАБЛИ УНИЧТОЖЕНЫ — ЭВАКУАЦИЯ', 240, '#f88');
      this.finishWarBattle('thargoids');
      return;
    }
    switch (flow.phase) {
      case 'fight': {
        const enemies = this.liveBattleShips('thargoids');
        if (enemies.length > 0) return;
        if (this.battleBaseHere()) {
          flow.phase = 'base';
          flow.timer = 0;
          this.message('ФЛОТ АТАКУЕТ ТАРГОНСКУЮ БАЗУ!', 200, '#ffd166');
          return;
        }
        this.beginBattleCollect(flow);
        return;
      }
      case 'base':
        this.updateBattleBase(flow, humanCapitals);
        return;
      case 'collect':
        this.updateBattleCollect(flow, humanCapitals);
        return;
      case 'depart':
        this.updateBattleDepart(flow);
        return;
    }
  }

  private beginBattleCollect(flow: BattleFlow): void {
    flow.phase = 'collect';
    flow.timer = 0;
    flow.collectedFighters = 0;
    this.message('СБОР ИСТРЕБИТЕЛЕЙ...', 180, '#8ef');
  }

  private updateBattleBase(flow: BattleFlow, humanCapitals: SpaceObject[]): void {
    const base = this.battleBaseHere();
    if (!base) {
      this.message('ТАРГОНСКАЯ БАЗА УНИЧТОЖЕНА', 200, '#8ef');
      this.beginBattleCollect(flow);
      return;
    }
    for (const c of humanCapitals) {
      c.acceleration = 0;
      c.speed = Math.max(0, c.speed - 0.3);
      this.aimTurretsAt(c, base.pos, 0.1);
    }
    if (flow.timer % 4 !== 0 || humanCapitals.length === 0) return;
    const start = Math.floor(flow.timer / 4) % humanCapitals.length;
    for (let k = 0; k < humanCapitals.length; k++) {
      const c = humanCapitals[(start + k) % humanCapitals.length];
      if (this.battleFire(c, 0)) break;
    }
  }

  private updateBattleCollect(flow: BattleFlow, humanCapitals: SpaceObject[]): void {
    for (const o of this.liveBattleShips('human')) {
      if (o.battleRole === 'capital' || o.battleRole === 'trader') {
        o.acceleration = 0;
        o.speed = Math.max(0, o.speed - 0.3);
      }
    }
    const fighters = this.liveBattleShips('human', 'fighter');
    if (fighters.length === 0 || flow.timer > BATTLE_COLLECT_TIMEOUT) {
      for (const f of fighters) this.removeBattleShip(f);
      flow.collectedFighters += fighters.length;
      this.beginBattleDepart(flow);
      return;
    }
    for (const f of fighters) {
      if (humanCapitals.length === 0) break;
      let best = humanCapitals[0];
      let bestD = len(sub(best.pos, f.pos));
      for (const c of humanCapitals) {
        const d = len(sub(c.pos, f.pos));
        if (d < bestD) {
          best = c;
          bestD = d;
        }
      }
      if (bestD < Math.max(2.5, best.radius * 0.9)) {
        this.removeBattleShip(f);
        flow.collectedFighters++;
        continue;
      }
      steerBasisToward(f.basis, norm(sub(best.pos, f.pos)), 0.1);
      f.speed = f.model.maxSpeed * BATTLE_COLLECT_SPEED_MULT;
    }
  }

  private beginBattleDepart(flow: BattleFlow): void {
    flow.phase = 'depart';
    flow.timer = 0;
    this.message('ФЛОТ ПОКИДАЕТ СИСТЕМУ', 180, '#8ef');
    for (const o of this.liveBattleShips('human')) {
      if (o.jumpAnim) continue;
      o.jumpAnim = { kind: 'hyper', dir: 'out', elapsed: 0, duration: 48 };
    }
  }

  private updateBattleDepart(flow: BattleFlow): void {
    const remaining = this.liveBattleShips('human');
    if (remaining.length === 0 || flow.timer > 100) {
      for (const o of remaining) {
        const idx = this.objects.indexOf(o);
        if (idx >= 0) this.objects[idx] = null;
        o.active = false;
      }
      // Транспорт увозит игрока только после того, как флот ушёл в гипер.
      this.finishWarBattle('human');
    }
  }

  /** Для теста: после первого вылета со станции начать битву и предложить участие. */
  private triggerFirstLaunchBattle(): void {
    if (this.war.battle) {
      this.offerBattleIfNeeded();
      return;
    }
    this.startWarBattle({ avoidCurrent: true });
  }

  /** Запуск очередной битвы за одну из пограничных систем (со стороны людей или таргонов). */
  private startWarBattle(opts?: { avoidCurrent?: boolean }): void {
    const systems = this.getGalaxySystems();
    const border = this.getWarBorder();
    const curKey = systemKeyFromSeed(this.commander.systemSeed);
    let pick: ReturnType<typeof pickBattleSystem> = null;
    let fallback: ReturnType<typeof pickBattleSystem> = null;
    for (let attempt = 0; attempt < 8; attempt++) {
      const p = pickBattleSystem(systems, border, this.war.ownership, () => this.rng.nextByte());
      if (!p) break;
      if (!fallback) fallback = p;
      const pKey = systemKey(p.x, p.y);
      if (pKey === this.war.lastBattleKey) continue;
      if (opts?.avoidCurrent && pKey === curKey) continue;
      pick = p;
      break;
    }
    if (!pick) pick = fallback;
    if (!pick) {
      this.war.nextBattleTimer = WAR_BATTLE_INTERVAL_FRAMES;
      return;
    }
    const key = systemKey(pick.x, pick.y);
    this.war.battle = {
      key,
      seed: [...pick.seed],
      name: pick.name,
      x: pick.x,
      y: pick.y,
      attacker: pick.attacker,
      defender: pick.defender,
      framesLeft: WAR_BATTLE_DURATION_FRAMES,
      totalFrames: WAR_BATTLE_DURATION_FRAMES,
      humanScore: 0,
      thargoidScore: 0,
    };
    this.war.nextBattleTimer = WAR_BATTLE_INTERVAL_FRAMES;
    const nm = prettySystemName(pick.name).toUpperCase();
    this.message(`БИТВА ЗА СИСТЕМУ ${nm}!`, 300, '#ffd166');
    this.sfx('beep');
    if (this.mode === 'flight' && this.activeBattleHere()) {
      this.spawnBattleFleets();
    } else {
      this.offerBattleIfNeeded();
    }
  }

  /** Показать окно предложения участия в текущей битве (если игрок не в её системе). */
  private offerBattleIfNeeded(): void {
    const b = this.war.battle;
    if (!b || this.battleOffer || this.cutscene) return;
    if (this.mode !== 'flight' || this.overlay || this.player.dead) return;
    if (this.activeBattleHere()) return;
    const name = prettySystemName(b.name);
    const side = b.defender === 'human'
      ? `Таргоны атакуют планету ${name}.`
      : `Силы людей штурмуют планету ${name}, занятую таргонами.`;
    this.battleOffer = {
      key: b.key,
      seed: [...b.seed],
      name,
      x: b.x,
      y: b.y,
      title: `БИТВА ЗА ПЛАНЕТУ ${name.toUpperCase()}`,
      text: `${side} Военный транспорт доставит ваш корабль к месту боя и вернёт обратно после сражения. Участвовать?`,
    };
    this.sfx('beep');
  }

  /** Игрок согласился участвовать в битве: военный транспорт забирает корабль. */
  acceptBattleOffer(): void {
    const offer = this.battleOffer;
    const b = this.war.battle;
    this.battleOffer = null;
    if (!offer || !b || b.key !== offer.key) return;
    const p = this.player;
    this.battleTrip = {
      originSeed: [...this.commander.systemSeed],
      originName: this.currentName,
      originPos: { ...p.pos },
      originBasis: cloneBasis(p.basis),
      originFlightSpeed: p.flightSpeed,
      originInputSpeed: p.inputSpeed,
      originFlightYaw: p.flightYaw,
      originFlightPitch: p.flightPitch,
      originTargetSeed: this.targetSeed ? [...this.targetSeed] : null,
      originTargetName: this.targetName,
      originTargetDistance: this.targetDistance,
      originTargetX: this.targetX,
      originTargetY: this.targetY,
      battleKey: b.key,
      battleSeed: [...b.seed],
      battleName: prettySystemName(b.name),
    };
    this.startTransportCutscene('battleOut', p.pos, p.basis);
    this.sfx('ok');
  }

  /** Игрок отказался: битва идёт без него (обычный ход войны). */
  declineBattleOffer(): void {
    if (!this.battleOffer) return;
    this.battleOffer = null;
    this.message('БИТВА ПРОЙДЁТ БЕЗ ВАС', 180, '#8ea3c9');
    this.sfx('beep');
  }

  private cutsceneHoverPos(basePos: Vec3, basis: Basis, transportRadius: number): Vec3 {
    return add(basePos, scale(basis.d, -(transportRadius + 1.8)));
  }

  private cutsceneStartPos(hoverPos: Vec3, basis: Basis): Vec3 {
    return add(hoverPos, add(scale(basis.f, -30), scale(basis.d, -4)));
  }

  private makeTransportObject(pos: Vec3, basis: Basis): SpaceObject {
    const model = getModel(MILITARY_TRANSPORT_MODEL_ID);
    return {
      slot: -1,
      active: true,
      modelId: MILITARY_TRANSPORT_MODEL_ID,
      model,
      kind: 'ship',
      pos: { ...pos },
      basis: cloneBasis(basis),
      speed: 0,
      acceleration: 0,
      energy: 255,
      maxEnergy: 255,
      flags: OBJ_ACTIVE_BIT,
      hostility: 0,
      target: 0,
      flags2: 0,
      cargoType: 0,
      laserTimer: 99999,
      missileTargetSlot: -1,
      spinRate: 0,
      exploding: false,
      explodeTimer: 0,
      hitFlash: 0,
      radius: modelRadius(model),
      faction: 'empire',
      launchCount: 0,
      noDamage: true,
      customTitle: 'Военный транспорт',
      captain: 'Военный транспорт Империи',
    };
  }

  /** Запустить кат-сцену переброски: транспорт подлетает, забирает корабль и прыгает. */
  private startTransportCutscene(
    purpose: 'battleOut' | 'battleBack',
    basePos: Vec3,
    baseBasis: Basis,
  ): void {
    const trip = this.battleTrip;
    if (!trip) return;
    this.cancelPlayerBeam();
    const model = getModel(MILITARY_TRANSPORT_MODEL_ID);
    const radius = modelRadius(model);
    const b = cloneBasis(baseBasis);
    const hoverPos = this.cutsceneHoverPos(basePos, b, radius);
    const startPos = this.cutsceneStartPos(hoverPos, b);
    this.cutscene = {
      purpose,
      stage: 'pickup',
      timer: 0,
      transport: this.makeTransportObject(startPos, b),
      shipStowed: false,
      basePos: { ...basePos },
      baseBasis: b,
      hoverPos,
      startPos,
      warpFired: false,
      battleName: trip.battleName,
      originName: trip.originName,
    };
    this.player.controlsLocked = true;
    this.player.jActive = false;
    this.player.flightSpeed = 0;
    this.player.inputSpeed = 0;
    this.player.inputYaw = 0;
    this.player.inputPitch = 0;
    this.player.jumpFrames = 0;
    this.player.jumpTarget = null;
    this.player.warpFx = null;
    this.overlay = null;
  }

  private updateCutscene(): void {
    const cs = this.cutscene;
    if (!cs) return;
    cs.timer++;
    const t = cs.timer;
    const tr = cs.transport;
    const bay = add(cs.hoverPos, scale(cs.baseBasis.d, tr.radius * 0.3));
    if (cs.stage === 'pickup') {
      const approachEnd = CUTSCENE_APPROACH_FRAMES;
      const loadEnd = approachEnd + CUTSCENE_LOAD_FRAMES;
      const departEnd = loadEnd + CUTSCENE_DEPART_FRAMES;
      if (t <= approachEnd) {
        const u = 1 - (1 - t / approachEnd) ** 2;
        tr.pos = lerpVec(cs.startPos, cs.hoverPos, u);
      } else if (t <= loadEnd) {
        tr.pos = { ...cs.hoverPos };
        const u = easeInOutStep((t - approachEnd) / CUTSCENE_LOAD_FRAMES);
        this.player.pos = lerpVec(cs.basePos, bay, u);
        this.player.basis = cloneBasis(cs.baseBasis);
        if (t >= loadEnd - 6) cs.shipStowed = true;
      } else {
        cs.shipStowed = true;
        const u = (t - loadEnd) / CUTSCENE_DEPART_FRAMES;
        const uu = u * u;
        tr.pos = add(cs.hoverPos, add(scale(cs.baseBasis.f, uu * 95), scale(cs.baseBasis.d, -uu * 8)));
        if (!cs.warpFired && u >= 0.45) {
          cs.warpFired = true;
          this.player.warpFx = { kind: 'hyper', dir: 'out', elapsed: 0, duration: 48 };
        }
        if (t >= departEnd) this.switchCutsceneToDelivery();
      }
      return;
    }
    const approachEnd = CUTSCENE_RELEASE_FRAMES + 25; // 60: подлёт к точке высадки
    const releaseEnd = approachEnd + CUTSCENE_RELEASE_FRAMES; // 95: высадка корабля
    const departEnd = releaseEnd + CUTSCENE_DEPART_FRAMES; // 150: отлёт транспорта
    if (t <= approachEnd) {
      const u = 1 - (1 - t / approachEnd) ** 2;
      tr.pos = lerpVec(cs.startPos, cs.hoverPos, u);
      if (cs.shipStowed) this.player.pos = { ...cs.basePos };
    } else if (t <= releaseEnd) {
      tr.pos = { ...cs.hoverPos };
      cs.shipStowed = false;
      const u = easeInOutStep((t - approachEnd) / CUTSCENE_RELEASE_FRAMES);
      this.player.pos = lerpVec(bay, cs.basePos, u);
      this.player.basis = cloneBasis(cs.baseBasis);
    } else {
      tr.pos = { ...cs.hoverPos };
      const u = (t - releaseEnd) / CUTSCENE_DEPART_FRAMES;
      const uu = u * u;
      tr.pos = add(cs.hoverPos, add(scale(cs.baseBasis.f, uu * 95), scale(cs.baseBasis.d, -uu * 8)));
      if (!cs.warpFired && u >= 0.45) {
        cs.warpFired = true;
        this.player.warpFx = { kind: 'hyper', dir: 'in', elapsed: 0, duration: 44 };
      }
      if (t >= departEnd) this.finishCutscene();
    }
  }

  /** Переход кат-сцены из исходной системы в систему битвы (или обратно). */
  private switchCutsceneToDelivery(): void {
    const cs = this.cutscene;
    const trip = this.battleTrip;
    if (!cs || !trip) {
      this.cutscene = null;
      return;
    }
    if (cs.purpose === 'battleOut') {
      this.applySystemState(trip.battleSeed);
      this.placeSystem(trip.battleSeed, false, { battleArrival: true });
    } else {
      this.applySystemState(trip.originSeed);
      this.placeSystem(trip.originSeed, false);
      this.player.pos = { ...trip.originPos };
      this.player.basis = cloneBasis(trip.originBasis);
      // Встречи после возвращения — вокруг игрока, на его месте, а не у станции.
      this.spawnArrivalTraffic();
    }
    this.player.controlsLocked = true;
    this.player.flightSpeed = 0;
    this.player.inputSpeed = 0;
    this.player.inputYaw = 0;
    this.player.inputPitch = 0;
    this.player.flightYaw = 0;
    this.player.flightPitch = 0;
    this.player.jActive = false;
    this.player.jumpFrames = 0;
    this.player.jumpTarget = null;
    this.player.stationZone = false;
    cs.stage = 'delivery';
    cs.timer = 0;
    cs.shipStowed = true;
    cs.warpFired = false;
    cs.basePos = { ...this.player.pos };
    cs.baseBasis = cloneBasis(this.player.basis);
    cs.hoverPos = this.cutsceneHoverPos(cs.basePos, cs.baseBasis, cs.transport.radius);
    cs.startPos = this.cutsceneStartPos(cs.hoverPos, cs.baseBasis);
    cs.transport.pos = { ...cs.startPos };
    cs.transport.basis = cloneBasis(cs.baseBasis);
    this.player.warpFx = { kind: 'hyper', dir: 'in', elapsed: 0, duration: 46 };
  }

  private finishCutscene(): void {
    const cs = this.cutscene;
    if (!cs) return;
    const trip = this.battleTrip;
    const purpose = cs.purpose;
    this.player.pos = { ...cs.basePos };
    this.player.basis = cloneBasis(cs.baseBasis);
    this.player.controlsLocked = false;
    this.player.jActive = false;
    this.player.tunnelPhase = 0;
    this.player.inputYaw = 0;
    this.player.inputPitch = 0;
    this.player.flightYaw = 0;
    this.player.flightPitch = 0;
    if (purpose === 'battleOut') {
      this.player.flightSpeed = 0;
      this.player.inputSpeed = 0;
      this.message(`БОЙ ЗА СИСТЕМУ ${cs.battleName.toUpperCase()}`, 220, '#ffd166');
      this.sfx('arrive');
    } else {
      this.player.flightSpeed = trip?.originFlightSpeed ?? 0;
      this.player.inputSpeed = trip?.originInputSpeed ?? 0;
      this.player.flightYaw = trip?.originFlightYaw ?? 0;
      this.player.flightPitch = trip?.originFlightPitch ?? 0;
      if (trip) {
        this.targetSeed = trip.originTargetSeed ? [...trip.originTargetSeed] : null;
        this.targetName = trip.originTargetName;
        this.targetDistance = trip.originTargetDistance;
        this.targetX = trip.originTargetX;
        this.targetY = trip.originTargetY;
      }
      this.battleTrip = null;
      this.message(`ВОЗВРАЩЕНИЕ: ${this.currentName.toUpperCase()}`, 220, '#8ef');
      if (this.pendingBattleResult) {
        this.message(this.pendingBattleResult.text, 300, this.pendingBattleResult.color);
        this.pendingBattleResult = null;
      }
      this.sfx('arrive');
    }
    this.cutscene = null;
  }

  /** Камера кат-сцены: вид сбоку-сверху на корабль игрока и военный транспорт. */
  private cutsceneCamera(): { eye: Vec3; basis: Basis } {
    const cs = this.cutscene!;
    const b = cs.baseBasis;
    const anchor = cs.basePos;
    const drift = Math.sin(cs.timer * 0.018) * 1.4;
    const eye = add(anchor, add(scale(b.r, 16 + drift), add(scale(b.d, -6.5), scale(b.f, -3.5))));
    const look = lerpVec(anchor, cs.hoverPos, 0.55);
    const f = norm(sub(look, eye));
    let r = cross(v3(0, 1, 0), f);
    if (len(r) < 1e-3) r = b.r;
    r = norm(r);
    const d = norm(cross(f, r));
    return { eye, basis: { r, d, f } };
  }

  /** Продвижение войны: таймер, ход битвы и её исход. Вызывается каждый кадр полёта. */
  private updateWar(): void {
    const war = this.war;
    if (war.battle) {
      const b = war.battle;
      const flow = this.battleFlow && this.battleFlow.key === b.key ? this.battleFlow : null;
      if (flow) {
        // Активная битва с эскадрами: исход определяется событиями
        // (уничтожение флота/базы или потеря всех линейных кораблей).
        this.updateBattleFlow(flow);
        return;
      }
      b.framesLeft--;
      if (b.framesLeft <= 0) this.finishWarBattle();
      return;
    }
    if (war.nextBattleTimer > 0) war.nextBattleTimer--;
    if (war.nextBattleTimer <= 0) this.startWarBattle();
  }

  private finishWarBattle(forcedWinner?: GalaxyZone): void {
    const war = this.war;
    const b = war.battle;
    if (!b) return;
    const winner = forcedWinner ?? resolveBattleOutcome(b, () => this.rng.nextByte());
    const name = prettySystemName(b.name).toUpperCase();
    const prevOwner = b.defender;
    war.battle = null;
    war.battlesFought++;
    war.lastBattleKey = b.key;
    war.nextBattleTimer = WAR_BATTLE_INTERVAL_FRAMES;
    let resultText: string;
    let resultColor: string;
    if (winner !== prevOwner) {
      war.ownership[b.key] = winner;
      resultText = winner === 'human'
        ? `БИТВА ЗА ${name}: ПОБЕДА ЛЮДЕЙ — СИСТЕМА ПЕРЕШЛА К ЛЮДЯМ`
        : `БИТВА ЗА ${name}: ПОБЕДА ТАРГОНОВ — СИСТЕМА ПЕРЕШЛА К ТАРГОНАМ`;
      resultColor = winner === 'human' ? '#8ef' : '#f88';
    } else {
      resultText = prevOwner === 'human'
        ? `БИТВА ЗА ${name}: ЛЮДИ УДЕРЖАЛИ СИСТЕМУ`
        : `БИТВА ЗА ${name}: ТАРГОНЫ УДЕРЖАЛИ СИСТЕМУ`;
      resultColor = prevOwner === 'human' ? '#8ef' : '#f88';
    }
    this.message(resultText, 300, resultColor);
    this.sfx('ok');
    this.battleFleetKey = null;
    this.battleFlow = null;
    // Эскадры покидают поле боя: уцелевшие человеческие корабли уходят в
    // гиперпрыжок; если таргоны победили — их корабли остаются в системе.
    for (const o of this.objects) {
      if (!o || !o.active || o.kind !== 'ship' || !o.battleSide) continue;
      const isThargoid = o.faction === 'thargoids';
      o.battleSide = undefined;
      o.battleRole = undefined;
      o.battleFleet = undefined;
      if (isThargoid && winner === 'thargoids') {
        o.hostility |= OBJ_HOSTILE_BIT;
        continue;
      }
      if (!o.exploding && !o.jumpAnim) {
        o.jumpAnim = { kind: 'hyper', dir: 'out', elapsed: 0, duration: 48 };
      }
    }
    // Игрок участвовал в этой битве — транспорт возвращает его в исходную систему.
    if (this.battleTrip && this.battleTrip.battleKey === b.key && this.mode === 'flight' && !this.player.dead) {
      this.pendingBattleResult = { text: resultText, color: resultColor };
      this.startTransportCutscene('battleBack', this.player.pos, this.player.basis);
    }
  }

  private updateMissilesAndBeams(): void {
    const p = this.player;
    // ECM таймер
    if (p.ecmTimer > 0) {
      p.ecmTimer--;
      if (p.ecmTimer === 0) {
        this.commander.ecm &= 0x7f;
      }
    }
    // Ракеты врагов против ECM игрока
    if (p.ecmTimer > 0) {
      for (let i = 0; i < OBJECT_SLOT_COUNT; i++) {
        const o = this.objects[i];
        if (o && o.active && o.kind === 'missile' && o.missileTargetSlot === -1) {
          if (len(sub(o.pos, p.pos)) < 18 && winChance(this.rng, 1, 8)) {
            this.destroyMissile(i);
            this.message('РАКЕТА УНИЧТОЖЕНА E.C.M.', 100, '#8ef');
          }
        }
      }
    }
  }

  private handlePlayerDeath(): void {
    const p = this.player;
    if (p.deadTimer === 0) {
      this.cancelPlayerBeam();
      this.explosions.push({
        pos: { ...p.pos },
        age: 0,
        duration: 60,
        radius: 0.2,
        maxRadius: 3,
      });
      this.sfx('explosion');
      this.message('КОМАНДИР ПОГИБ', 200, '#f88');
    }
  }

  // ------------------------------------------------------------- методы UI
  closeOverlay(): void {
    this.overlay = null;
  }

  openOverlay(o: Overlay): void {
    if (this.mode !== 'flight' && this.mode !== 'station') return;
    if (o === 'chart' || o === 'localChart') {
      this.openChart();
      return;
    }
    this.overlay = o;
  }

  togglePause(): void {
    if (this.mode !== 'flight') return;
    if (this.overlay === 'pause') this.overlay = null;
    else if (!this.overlay) this.overlay = 'pause';
  }

  setView(v: number): void {
    this.view = ((v % VIEW_COUNT) + VIEW_COUNT) % VIEW_COUNT;
  }

  /**
   * Сводка для тактического экрана в бою за планету: сколько кораблей
   * осталось с каждой стороны, по типам, с цветами фракций. Живые корабли
   * эскадр (battleSide), без игрока и без уже взорванных.
   */
  getBattleTacticalSummary(): BattleTacticalSummary | null {
    if (this.mode !== 'flight') return null;
    const flow = this.battleFlow;
    const b = this.war.battle;
    if (!flow || !b || b.key !== flow.key || !this.activeBattleHere()) return null;
    const humanMap = new Map<string, BattleTacticalRow>();
    const thargMap = new Map<string, BattleTacticalRow>();
    const addRow = (map: Map<string, BattleTacticalRow>, type: string, faction: FactionId) => {
      const row = map.get(type);
      if (row) {
        row.count++;
      } else {
        map.set(type, {
          type,
          count: 1,
          faction,
          color: FACTIONS[faction]?.scannerColor ?? '#9fe0ff',
        });
      }
    };
    for (let i = 1; i <= MAX_SHIP_SLOTS; i++) {
      const o = this.objects[i];
      if (!o || !o.active || o.exploding || o.kind !== 'ship' || !o.battleSide) continue;
      if (o.battleSide === 'human') {
        if (o.battleRole === 'capital') addRow(humanMap, 'Линкор', 'empire');
        else if (o.battleRole === 'fighter') addRow(humanMap, 'Истребитель', 'empire');
        else if (o.battleRole === 'trader') addRow(humanMap, 'Торговец', o.faction === 'trade' ? 'trade' : 'empire');
        else addRow(humanMap, o.model.title, o.faction);
      } else {
        if (o.battleRole === 'capital') addRow(thargMap, 'Линкор', 'thargoids');
        else {
          const type = o.modelId === 15 ? 'Таргон'
            : o.modelId === 18 ? 'Тарглет'
              : o.modelId === 19 ? 'Таргон-6'
                : o.model.title;
          addRow(thargMap, type, 'thargoids');
        }
      }
    }
    // Игрок — такой же участник боя на стороне людей: эскадра таргонов
    // подбирается с учётом его корабля, поэтому он входит в счёт «ЛЮДИ».
    if (!this.player.dead) addRow(humanMap, 'Ваш корабль', 'trade');
    const order = (row: BattleTacticalRow): number => {
      if (row.type === 'Линкор') return 0;
      if (row.type === 'Истребитель') return 1;
      if (row.type === 'Торговец') return 2;
      if (row.type === 'Ваш корабль') return 3;
      return 4;
    };
    const sorted = (map: Map<string, BattleTacticalRow>): BattleTacticalRow[] =>
      [...map.values()].sort((a, b) => {
        const d = order(a) - order(b);
        if (d !== 0) return d;
        if (b.count !== a.count) return b.count - a.count;
        return a.type.localeCompare(b.type, 'ru');
      });
    const humanRows = sorted(humanMap);
    const thargRows = sorted(thargMap);
    return {
      planetName: prettySystemName(b.name).toUpperCase(),
      phase: flow.phase,
      human: {
        side: 'human',
        title: 'ЛЮДИ',
        color: FACTIONS.empire.scannerColor,
        total: humanRows.reduce((sum, r) => sum + r.count, 0),
        rows: humanRows,
      },
      thargoids: {
        side: 'thargoids',
        title: 'ТАРГОНЫ',
        color: FACTIONS.thargoids.scannerColor,
        total: thargRows.reduce((sum, r) => sum + r.count, 0),
        rows: thargRows,
      },
    };
  }

  /** Для рендера списка объектов, включая титульную модель и полицейский крейсер. */
  getRenderObjects(): SpaceObject[] {
    if (this.mode === 'title') {
      return this.titleObject ? [this.titleObject] : [];
    }
    // Во время кат-сцены мир скрыт: в кадре только военный транспорт
    // (корабль игрока добавляет рендер отдельно).
    if (this.cutscene) {
      return this.cutscene.transport.active ? [this.cutscene.transport] : [];
    }
    const list = this.objects.filter((o): o is SpaceObject => !!o && (o.active || o.exploding));
    if (this.policeCruiser && this.policeCruiser.active) list.push(this.policeCruiser);
    for (const o of this.stationaryObjects) {
      if (o.active) list.push(o);
    }
    return list;
  }

  /** Стационарные объекты системы для тактической карты (карта расширяема). */
  getSystemMapObjects(): SystemMapObject[] {
    const out: SystemMapObject[] = [];
    const st = this.objects[0];
    if (st && st.active && !st.exploding) {
      out.push({
        id: 'station',
        kind: 'station',
        title: st.thargoidBase ? 'Таргонская база' : `Станция «${this.currentName}»`,
        pos: st.pos,
        radius: st.radius,
        color: st.thargoidBase ? '#ff7a5c' : FACTIONS[st.faction]?.scannerColor ?? '#6fe3ff',
      });
    }
    const sun = this.celestial.find((b) => b.kind === 'sun');
    const planets = this.getPlanets();
    for (let i = 0; i < planets.length; i++) {
      const b = planets[i];
      const orbit = sun ? len(sub(b.pos, sun.pos)) : 0;
      out.push({
        id: `planet:${i}`,
        kind: 'planet',
        title: b.name ?? planetName(this.currentName, i),
        pos: b.pos,
        radius: b.radius,
        color: '#7fc7ff',
        description: i === 0
          ? `Главная планета системы · удаление от светила ${orbit.toFixed(0)}`
          : `Удаление от светила ${orbit.toFixed(0)}`,
      });
    }
    for (let i = 0; i < this.stationaryObjects.length; i++) {
      const o = this.stationaryObjects[i];
      if (!o.active || o.exploding) continue;
      out.push({
        id: `mining:${i}`,
        kind: 'miningAsteroid',
        title: o.customTitle ?? 'Шахта на астероиде',
        pos: o.pos,
        radius: o.radius,
        color: '#ffb347',
        description: o.customDescription ?? o.model.description,
        resource: o.resource,
      });
    }
    for (const o of this.objects) {
      if (o && o.active && !o.exploding && o.special === 'jobAsteroid') {
        out.push({
          id: `job:${o.slot}`,
          kind: 'jobAsteroid',
          title: o.customTitle ?? 'Особый астероид',
          pos: o.pos,
          radius: o.radius,
          color: '#ffd166',
        });
      }
    }
    return out;
  }

  /** Выбрать цель навигации на карте системы (id из getSystemMapObjects) или сбросить. */
  setNavTarget(id: string | null): boolean {
    if (!id) {
      this.navTargetId = null;
      return true;
    }
    const found = this.getSystemMapObjects().some((o) => o.id === id);
    if (!found) return false;
    this.navTargetId = id;
    return true;
  }

  /** Текущая цель навигации на карте системы (null, если объект исчез или не выбран). */
  getNavTarget(): SystemMapObject | null {
    if (!this.navTargetId) return null;
    const found = this.getSystemMapObjects().find((o) => o.id === this.navTargetId) ?? null;
    if (!found) this.navTargetId = null;
    return found;
  }

  /** Выбрать объект на тактической карте (подсвечивается рамочкой на экране) или сбросить. */
  setSelectedMapObject(id: string | null): boolean {
    if (!id) {
      this.selectedMapObjectId = null;
      return true;
    }
    const found = this.getSystemMapObjects().some((o) => o.id === id);
    if (!found) return false;
    this.selectedMapObjectId = id;
    return true;
  }

  /** Выбранный на карте объект (null, если объект исчез или не выбран). */
  getSelectedMapObject(): SystemMapObject | null {
    if (!this.selectedMapObjectId) return null;
    const found = this.getSystemMapObjects().find((o) => o.id === this.selectedMapObjectId) ?? null;
    if (!found) this.selectedMapObjectId = null;
    return found;
  }

  /** Все системы галактики для карты (ленивый кэш). */
  private galaxyCache: Map<string, GalaxySystem[]> = new Map();

  getGalaxySystems() {
    const key = this.galaxySeed.join(',');
    let arr = this.galaxyCache.get(key);
    if (!arr) {
      arr = generateGalaxy(this.galaxySeed);
      this.galaxyCache.set(key, arr);
    }
    return arr;
  }
}

const CAPTAIN_FIRST = [
  'Алексей', 'Дмитрий', 'Сергей', 'Андрей', 'Иван', 'Михаил', 'Николай', 'Владимир',
  'Елена', 'Анна', 'Ольга', 'Мария', 'Виктор', 'Павел', 'Роман', 'Кирилл',
  'Джеймс', 'Томас', 'Ричард', 'Генри', 'Элеонора', 'Диана',
];
const CAPTAIN_LAST = [
  'Волков', 'Соколов', 'Морозов', 'Орлов', 'Лебедев', 'Зайцев', 'Кузнецов', 'Петров',
  'Смирнов', 'Соловьёв', 'Васильев', 'Зимин', 'Крылов', 'Громов', 'Блэквуд', 'Стерлинг',
  'Харт', 'Кросс', 'Мейсон', 'Рид',
];

function winChance(rng: CombatRng, num: number, den: number): boolean {
  return rng.nextByte() < Math.floor((256 * num) / den);
}

// вспомогательная функция для будущего использования
export function systemSummary(p: SystemProperties): string {
  return `${prettySystemName(p.name)} · ${governmentName(p.government)}`;
}
void ECONOMY_TYPES;
void MAX_MISSILES;
void cashTenths;
void equipmentPrice;
void formatCredits;
void cargoCapacity;
void cargoUsed;
void advanceSystemSeed;
void systemName;
void multiplyHighByteApprox;
