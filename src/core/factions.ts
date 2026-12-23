// Фракции галактики: владельцы систем и кораблей, отношение к игроку, цвета.

import { isThargoidZone, type GalaxyZone } from './war';
import { ED_SHIP_BY_ID } from './edShips';
import { getModel, isCustomModel } from './models';

export type FactionId = 'empire' | 'trade' | 'pirates' | 'thargoids';

export interface FactionDef {
  id: FactionId;
  /** Полное название фракции. */
  name: string;
  /** Короткое название для компактных подписей. */
  short: string;
  description: string;
  /** Базовый цвет корпуса кораблей (RGB 0..1) для WebGL. */
  color: [number, number, number];
  /** Цвет корпуса станции этой фракции (RGB 0..1). */
  stationColor: [number, number, number];
  /** Цвет метки в сканере и подписей. */
  scannerColor: string;
}

export const FACTIONS: Record<FactionId, FactionDef> = {
  empire: {
    id: 'empire',
    name: 'Галактическая империя',
    short: 'Империя',
    description:
      'Полиция, военный флот и станции всех систем, кроме пиратских планет. ' +
      'Нейтральна, пока игрок не преступник.',
    color: [0.45, 0.7, 1.0],
    stationColor: [0.62, 0.74, 0.9],
    scannerColor: '#7fb8ff',
  },
  trade: {
    id: 'trade',
    name: 'Торговая лига',
    short: 'Лига',
    description: 'Все торговые корабли. Отношение к игроку положительное.',
    color: [0.75, 0.85, 1.0],
    stationColor: [0.62, 0.74, 0.9],
    scannerColor: '#9fe0ff',
  },
  pirates: {
    id: 'pirates',
    name: 'Пираты',
    short: 'Пираты',
    description:
      'Пиратские корабли и станции у пиратских планет. ' +
      'Отношение — от нейтрального до враждебного, по ситуации.',
    color: [1.0, 0.42, 0.35],
    stationColor: [0.85, 0.5, 0.42],
    scannerColor: '#ff7a5c',
  },
  thargoids: {
    id: 'thargoids',
    name: 'Таргоны',
    short: 'Таргоны',
    description: 'Инопланетная раса. Враждебны всем людям.',
    color: [0.62, 1.0, 0.45],
    stationColor: [0.55, 0.9, 0.42],
    scannerColor: '#a6ff7a',
  },
};

export const FACTION_IDS: FactionId[] = ['empire', 'trade', 'pirates', 'thargoids'];

/** Пиратская планета — анархия (правительство 0). */
export const PIRATE_GOVERNMENT = 0;

/** Правовой статус, начиная с которого игрок считается преступником. */
export const CRIMINAL_LEGAL_STATUS = 50;

export function factionName(id: FactionId): string {
  return FACTIONS[id]?.name ?? id;
}

export function factionShort(id: FactionId): string {
  return FACTIONS[id]?.short ?? id;
}

/**
 * Владелец системы и станции: у пиратских планет (анархия) — пираты,
 * у остальных — Галактическая империя.
 */
export function factionOfSystem(government: number): FactionId {
  return (government & 7) === PIRATE_GOVERNMENT ? 'pirates' : 'empire';
}

/**
 * Владелец системы с учётом глобальной войны: правая половина карты
 * (зона таргонов) принадлежит таргонам, остальные — по правительству.
 */
export function factionOfSystemAt(
  government: number,
  x: number,
  y: number,
  owner?: GalaxyZone,
): FactionId {
  const zone = owner ?? (isThargoidZone(x, y) ? 'thargoids' : 'human');
  return zone === 'thargoids' ? 'thargoids' : factionOfSystem(government);
}

/** Базовая фракция модели корабля. */
export function factionOfModel(modelId: number): FactionId {
  if (modelId === 8 || modelId === 23 || modelId === 24 || modelId === 25 || modelId === 26) return 'empire'; // Viper, крейсер, транспорт, линкор и истребитель — Империя
  if (modelId === 9 || modelId === 10 || modelId === 17) return 'trade'; // Cobra Mk III, Python, Adder
  if ([11, 12, 13, 14, 16, 20, 21, 22, 29].includes(modelId)) return 'pirates';
  if ([15, 18, 19, 27].includes(modelId)) return 'thargoids';
  // Корабли Elite Dangerous (модели 30–60): фракция из спецификации.
  const edShip = ED_SHIP_BY_ID.get(modelId);
  if (edShip) return edShip.faction;
  if (isCustomModel(modelId)) return getModel(modelId).custom?.faction ?? 'trade';
  return 'trade'; // груз, капсулы, обломки — человеческая утварь
}

/**
 * Враждебны ли фракции друг другу по своей природе.
 * Таргоны враждебны всем людям; пираты враждебны Империи и Лиге;
 * Империя и Торговая лига — союзники.
 */
export function factionsHostile(a: FactionId, b: FactionId): boolean {
  if (a === b) return false;
  if (a === 'thargoids' || b === 'thargoids') return true;
  if ((a === 'pirates') !== (b === 'pirates')) return true;
  return false;
}

export type Attitude = 'friendly' | 'neutral' | 'hostile';

export interface AttitudeContext {
  /** Правовой статус игрока (0..255). */
  legalStatus: number;
  /** Ситуативная враждебность (например, пират уже пошёл в атаку). */
  situationHostile?: boolean;
}

/**
 * Отношение фракции к игроку:
 * - Галактическая империя — нейтральна, если игрок не преступник
 *   (legalStatus < CRIMINAL_LEGAL_STATUS), иначе враждебна;
 * - Торговая лига — положительное (дружелюбна);
 * - Пираты — от нейтрального до враждебного, по ситуации;
 * - Таргоны — всегда враждебны (ко всем людям).
 */
export function factionAttitude(faction: FactionId, ctx: AttitudeContext): Attitude {
  switch (faction) {
    case 'empire':
      return ctx.legalStatus >= CRIMINAL_LEGAL_STATUS ? 'hostile' : 'neutral';
    case 'trade':
      return 'friendly';
    case 'pirates':
      return ctx.situationHostile ? 'hostile' : 'neutral';
    case 'thargoids':
      return 'hostile';
    default:
      return 'neutral';
  }
}

/** Текстовое описание отношения фракции к игроку для интерфейса. */
export function factionAttitudeText(faction: FactionId, ctx: AttitudeContext): string {
  switch (faction) {
    case 'empire':
      return factionAttitude(faction, ctx) === 'hostile' ? 'Враждебное' : 'Нейтральное';
    case 'trade':
      return 'Дружелюбное';
    case 'pirates':
      return ctx.situationHostile ? 'Враждебное' : 'Нейтральное (по ситуации)';
    case 'thargoids':
      return 'Враждебное';
    default:
      return 'Нейтральное';
  }
}
