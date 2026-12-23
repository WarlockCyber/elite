// Глобальное событие: война с таргонами.
// Галактика разделена на зону людей и союзников (левая часть) и зону таргонов
// (правая, красная). Линия раздела проходит не ровно, а по системам около
// середины карты (ломаная через пограничные системы). Периодически одна из
// пограничных систем становится ареной битвы: по её итогам система переходит
// к людям или к таргонам.

/** Опорная координата X середины карты (0..255). */
export const THARGOID_ZONE_MIN_X = 128;

/** Минимальное и максимальное число патрульных кораблей-таргонов у базы. */
export const THARGOID_PATROL_MIN = 3;
export const THARGOID_PATROL_MAX = 10;
/** Дистанция от базы, ближе которой патруль переходит в атаку на игрока. */
export const THARGOID_PATROL_AGGRO_RANGE = 38;
/** Энергия таргонской базы (разрушаемая). */
export const THARGOID_BASE_ENERGY = 240;
/** Награда за уничтожение таргонской базы (в десятых кредита). */
export const THARGOID_BASE_REWARD = 50000;

/** Число полос по Y, в каждой из которых выбирается опорная пограничная система. */
export const WAR_BORDER_BANDS = 8;
/** Полуширина пограничной зоны (в координатах X): системы в ней могут переходить из рук в руки. */
export const WAR_BORDER_HALF_WIDTH = 26;
/** Период между битвами за пограничные системы (кадры полёта, 60 с). */
export const WAR_BATTLE_INTERVAL_FRAMES = 3600;
/** Длительность битвы (кадры полёта, 20 с). */
export const WAR_BATTLE_DURATION_FRAMES = 1200;

export type GalaxyZone = 'human' | 'thargoids';

export interface WarSystemLike {
  x: number;
  y: number;
  name: string;
  seed: number[];
}

export interface BorderPivot {
  x: number;
  y: number;
  key: string;
  name: string;
  seed: number[];
}

export interface BorderLine {
  /** Опорные системы ломаной границы, отсортированы по Y. */
  pivots: BorderPivot[];
  /** X границы на высоте y (линейная интерполяция между опорными системами). */
  borderXAt(y: number): number;
}

export interface WarBattle {
  key: string;
  seed: number[];
  name: string;
  x: number;
  y: number;
  /** Кто нападает (противоположная сторона владельца). */
  attacker: GalaxyZone;
  /** Кто обороняет систему на момент начала битвы. */
  defender: GalaxyZone;
  framesLeft: number;
  totalFrames: number;
  /** Вклад игрока: убитые таргоны (за людей) и убитые люди (за таргонов). */
  humanScore: number;
  thargoidScore: number;
}

export interface WarState {
  /** Системы, сменившие владельца по итогам битв: ключ `x,y` → зона. */
  ownership: Record<string, GalaxyZone>;
  battle: WarBattle | null;
  nextBattleTimer: number;
  battlesFought: number;
  lastBattleKey: string | null;
}

export function createWarState(): WarState {
  return {
    ownership: {},
    battle: null,
    nextBattleTimer: WAR_BATTLE_INTERVAL_FRAMES,
    battlesFought: 0,
    lastBattleKey: null,
  };
}

export function systemKey(x: number, y: number): string {
  return `${x},${y}`;
}

export function systemKeyFromSeed(seed: number[]): string {
  return systemKey(seed[3], seed[1]);
}

/**
 * Строит ломаную линию раздела по системам: карта делится на WAR_BORDER_BANDS
 * горизонтальных полос, в каждой выбирается система ближе всего к середине
 * (x = 128). Соединяя эти системы по Y, получаем неровную границу,
 * привязанную к реальным планетным системам.
 */
export function computeBorderLine(systems: WarSystemLike[]): BorderLine {
  const pivots: BorderPivot[] = [];
  for (let band = 0; band < WAR_BORDER_BANDS; band++) {
    const y0 = (band * 256) / WAR_BORDER_BANDS;
    const y1 = ((band + 1) * 256) / WAR_BORDER_BANDS;
    let best: WarSystemLike | null = null;
    let bestScore = Infinity;
    for (const s of systems) {
      if (s.y < y0 || s.y >= y1) continue;
      // ближе к середине; при равенстве — детерминированно по координатам
      const score = Math.abs(s.x - THARGOID_ZONE_MIN_X) * 1000 + s.y * 10 + s.x;
      if (score < bestScore) {
        bestScore = score;
        best = s;
      }
    }
    if (best) {
      pivots.push({
        x: best.x,
        y: best.y,
        key: systemKey(best.x, best.y),
        name: best.name,
        seed: [...best.seed],
      });
    }
  }
  pivots.sort((a, b) => a.y - b.y || a.x - b.x);
  const borderXAt = (y: number): number => {
    if (pivots.length === 0) return THARGOID_ZONE_MIN_X;
    if (y <= pivots[0].y) return pivots[0].x;
    const last = pivots[pivots.length - 1];
    if (y >= last.y) return last.x;
    for (let i = 0; i + 1 < pivots.length; i++) {
      const a = pivots[i];
      const b = pivots[i + 1];
      if (y >= a.y && y <= b.y) {
        const t = b.y === a.y ? 0 : (y - a.y) / (b.y - a.y);
        return a.x + (b.x - a.x) * t;
      }
    }
    return last.x;
  };
  return { pivots, borderXAt };
}

/** Начальная принадлежность точки (x,y) по ломаной границе. */
export function initialZoneAt(x: number, y: number, border: BorderLine): GalaxyZone {
  const bx = border.borderXAt(y);
  if (x > bx) return 'thargoids';
  if (x < bx) return 'human';
  // точка на самой границе — по исходной половине карты
  return x >= THARGOID_ZONE_MIN_X ? 'thargoids' : 'human';
}

/** Текущий владелец системы с учётом захватов по итогам битв. */
export function ownerOf(
  x: number,
  y: number,
  border: BorderLine,
  ownership: Record<string, GalaxyZone>,
): GalaxyZone {
  const captured = ownership[systemKey(x, y)];
  if (captured) return captured;
  return initialZoneAt(x, y, border);
}

/** Лежит ли система в пограничной полосе (может стать ареной битвы). */
export function isBorderSystem(
  x: number,
  y: number,
  border: BorderLine,
  halfWidth = WAR_BORDER_HALF_WIDTH,
): boolean {
  return Math.abs(x - border.borderXAt(y)) <= halfWidth;
}

export interface BattlePick {
  x: number;
  y: number;
  seed: number[];
  name: string;
  defender: GalaxyZone;
  attacker: GalaxyZone;
}

/**
 * Выбирает пограничную систему для битвы (со стороны людей или таргонов).
 * Возвращает систему и сторону-атакующего (противоположную владельцу).
 */
export function pickBattleSystem(
  systems: WarSystemLike[],
  border: BorderLine,
  ownership: Record<string, GalaxyZone>,
  rngByte: () => number,
): BattlePick | null {
  const borderSystems = systems
    .filter((s) => isBorderSystem(s.x, s.y, border))
    .sort((a, b) => a.y - b.y || a.x - b.x);
  if (borderSystems.length === 0) return null;
  const idx = Math.min(
    borderSystems.length - 1,
    Math.floor((rngByte() / 256) * borderSystems.length),
  );
  const s = borderSystems[idx];
  const defender = ownerOf(s.x, s.y, border, ownership);
  return {
    x: s.x,
    y: s.y,
    seed: [...s.seed],
    name: s.name,
    defender,
    attacker: defender === 'human' ? 'thargoids' : 'human',
  };
}

/**
 * Исход битвы: вклад игрока (убитые таргоны / убитые люди), иначе случайно,
 * с небольшим преимуществом атакующей стороны.
 */
export function resolveBattleOutcome(battle: WarBattle, rngByte: () => number): GalaxyZone {
  if (battle.humanScore > battle.thargoidScore) return 'human';
  if (battle.thargoidScore > battle.humanScore) return 'thargoids';
  return rngByte() < 140 ? battle.attacker : battle.defender;
}

/** Базовая (прямая) половина карты: используется как опорная линия X=128. */
export function isThargoidZone(x: number, y: number): boolean {
  void y;
  return x >= THARGOID_ZONE_MIN_X;
}

export function galaxyZone(x: number, y: number): GalaxyZone {
  return isThargoidZone(x, y) ? 'thargoids' : 'human';
}

/** Человеческое название зоны для интерфейса. */
export function zoneLabel(x: number, y: number, owner?: GalaxyZone): string {
  const zone = owner ?? galaxyZone(x, y);
  return zone === 'thargoids' ? 'Зона таргонов' : 'Зона людей и союзников';
}
