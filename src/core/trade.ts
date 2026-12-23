// Торговля, рынок и оборудование Elite 3.
// GenerateMarket, CalculateFuelPurchasePrice, покупка/продажа груза,
// установка оборудования и лазеров — по исходникам оригинала.

import tradeData from '../data/trade.json';
import commanderData from '../data/commander.json';

export interface Good {
  id: string;
  en: string;
  ru: string;
  unit: string;
  price: number;
  economy: number;
  stock: number;
  randomMask: number;
}

export interface EquipmentItem {
  id: number;
  key: string;
  name: string;
  priceTenths: number;
}

export const GOODS: Good[] = tradeData.goods;
export const EQUIPMENT: EquipmentItem[] = tradeData.equipment;
export const MAX_FUEL = tradeData.maxFuel;
export const MAX_MISSILES = tradeData.maxMissiles;
export const BASE_CARGO = tradeData.baseCargo;
export const LARGE_CARGO_BONUS = tradeData.largeCargoBonus;

export function isTonnage(goodIndex: number): boolean {
  return goodIndex < 13 || goodIndex === 16;
}

export function isIllegalGood(goodIndex: number): boolean {
  // Рабы (3), наркотики (6) и огнестрельное оружие (10) — незаконный груз
  return goodIndex === 3 || goodIndex === 6 || goodIndex === 10;
}

export interface MarketPrices {
  /** Цены в десятых кредита, 17 товаров */
  prices: number[];
  /** Остатки на станции, 17 товаров */
  stock: number[];
  /** Цена полной заправки в десятых кредита */
  fuelPrice: number;
}

/** Game.Trade.GenerateMarket + CalculateFuelPurchasePrice. */
export function generateMarket(
  economy: number,
  marketRandom: number,
  fuel: number,
  seedNameBits: number,
): MarketPrices {
  const prices: number[] = [];
  const stock: number[] = [];
  const mr = marketRandom & 0xff;

  for (let i = 0; i < 17; i++) {
    const p = GOODS[i];
    const E = p.economy & 0xff;
    const r = mr & p.randomMask;

    // Q = (E & 0x1f) * economy (по модулю 256)
    const q = E & 0x1f ? ((E & 0x1f) * economy) & 0xff : 0;

    // Запас
    let t = (p.stock + r) & 0xff;
    if (E & 0x80) {
      t = (t + q) & 0xff;
    } else {
      t = (t + ((q + 1) & 0xff ? 0 : 0)) & 0xff;
      // A = q; INC A; NEG → -(q+1); ADD A,B
      t = (t - q - 1) & 0xff;
    }
    if (t & 0x80) t = 0;
    else t &= 0x3f;
    stock.push(i === 16 ? 0 : t);

    // Цена
    // r + Price, перенос в E (0/1)
    const sumPR = r + p.price;
    let e = sumPR > 0xff ? 1 : 0;
    const c = sumPR & 0xff;
    let a: number;
    if (E & 0x80) {
      // отрицательный коэффициент: low = c - q
      a = (c - q) & 0xff;
    } else {
      // положительный: low = q + c, перенос в E
      const s = q + c;
      a = s & 0xff;
      if (s > 0xff) e = (e + 1) & 0xff;
    }
    // ScalePrice: дважды ADD A,A; RL B (B=E)
    let lo = a;
    let hi = e;
    for (let k = 0; k < 2; k++) {
      const carry = (lo & 0x80) ? 1 : 0;
      lo = (lo << 1) & 0xff;
      hi = ((hi << 1) | carry) & 0xff;
    }
    prices.push((hi << 8) | lo);
  }

  // Топливо
  const missing = MAX_FUEL - Math.min(fuel, MAX_FUEL);
  let fuelPrice = 0;
  if (missing !== 0) {
    const coeff = (mr | (seedNameBits & 0xff) | 0x80) & 0xff;
    fuelPrice = (missing * coeff) >> 8;
    fuelPrice &= 0xff;
  }

  return { prices, stock, fuelPrice };
}

/** RefreshMarketRandom: новый случайный параметр рынка из байта вариации системы. */
export function refreshMarketRandom(systemY: number, randomByte: number): number {
  return (systemY + randomByte) & 0xff;
}

export interface Commander {
  name: string;
  legalStatus: number;
  rating: number;
  rankState: number;
  jumpCount: number;
  jumpFlags: number;
  galaxy: number;
  cashHigh: number;
  cashLow: number;
  marketRandom: number;
  cargo: number[];
  freeCargo: number;
  lasers: [number, number, number, number]; // front, rear, left, right
  mission1: number;
  fuel: number;
  missiles: number;
  largeCargo: number;
  ecm: number;
  alienComputer: number;
  mineralLife: number;
  fuelScoops: number;
  escapePod: number;
  energyBomb: number;
  energyUnit: number;
  dockComputer: number;
  galacticDrive: number;
  shipUpgrade: number;
  invasion: number;
  galaxySeed: number[];
  systemSeed: number[];
  technology: number;
  government: number;
  marketStock: number[];
  mission3: number;
  missionFlags: number;
  sunPosition: number[][];
}

export function createCommander(template?: Partial<Commander>): Commander {
  const t = commanderData.newCommander as unknown as Record<string, unknown>;
  const base: Commander = {
    name: (t.name as string) ?? 'JAMESON',
    legalStatus: (t.legalStatus as number) ?? 0,
    rating: (t.rating as number) ?? 0,
    rankState: (t.rankState as number) ?? 0,
    jumpCount: (t.jumpCount as number) ?? 0,
    jumpFlags: (t.jumpFlags as number) ?? 0,
    galaxy: (t.galaxy as number) ?? 0,
    cashHigh: (t.cashHigh as number) ?? 0,
    cashLow: (t.cashLow as number) ?? 1000,
    marketRandom: (t.marketRandom as number) ?? 0,
    cargo: [...((t.cargo as number[]) ?? new Array(17).fill(0))],
    freeCargo: (t.freeCargo as number) ?? 20,
    lasers: [...(((t.lasers as number[]) ?? [1, 0, 0, 0]) as [number, number, number, number])],
    mission1: 0,
    fuel: (t.fuel as number) ?? 70,
    missiles: (t.missiles as number) ?? 3,
    largeCargo: (t.equipment as { largeCargo?: number })?.largeCargo ?? 0,
    ecm: 0,
    alienComputer: 0,
    mineralLife: 0,
    fuelScoops: 0,
    escapePod: 0,
    energyBomb: 0,
    energyUnit: 0,
    dockComputer: 0,
    galacticDrive: 0,
    shipUpgrade: 0,
    invasion: 0,
    galaxySeed: [...((t.galaxySeed as number[]) ?? [0x4a, 0x5a, 0x48, 0x02, 0x53, 0xb7])],
    systemSeed: [...((t.systemSeed as number[]) ?? [0x38, 0xad, 0x9c, 0x14, 0x1d, 0x15])],
    technology: (t.technology as number) ?? 5,
    government: (t.government as number) ?? 3,
    marketStock: [...((t.marketStock as number[]) ?? new Array(17).fill(0))],
    mission3: 0,
    missionFlags: 0,
    sunPosition: [[0x27, 0x08, 0x01], [0x2a, 0x4d, 0x8f], [0xf2, 0x88, 0x05]],
  };
  return { ...base, ...template };
}

export function cloneCommander(c: Commander): Commander {
  return JSON.parse(JSON.stringify(c)) as Commander;
}

/** Деньги в десятых кредита: CashHigh*10000 + CashLow. */
export function cashTenths(c: Commander): number {
  return c.cashHigh * 10000 + c.cashLow;
}

export function setCashTenths(c: Commander, tenths: number): void {
  const v = Math.max(0, Math.round(tenths));
  c.cashHigh = Math.floor(v / 10000) & 0xffff;
  c.cashLow = v % 10000;
}

export function formatCredits(tenths: number): string {
  const v = tenths / 10;
  const whole = Math.floor(v);
  const frac = Math.round((v - whole) * 10);
  return `${whole.toLocaleString('ru-RU')}.${frac} CR`;
}

export function formatCreditsShort(tenths: number): string {
  const v = tenths / 10;
  return v.toFixed(1);
}

export interface TradeResult {
  ok: boolean;
  error?: string;
}

/** Покупка груза (BuyQuantity). Количество проверяется целиком; ошибок частичных сделок нет. */
export function buyCargo(
  c: Commander,
  goodIndex: number,
  qty: number,
  prices: number[],
): TradeResult {
  if (qty <= 0 || qty > 99) return { ok: false, error: 'Недопустимое количество' };
  const p = GOODS[goodIndex];
  if (qty > c.marketStock[goodIndex]) return { ok: false, error: 'На складе нет столько товара' };
  const total = prices[goodIndex] * qty;
  if (total > cashTenths(c)) return { ok: false, error: 'Недостаточно кредитов' };
  if (isTonnage(goodIndex)) {
    if (qty > c.freeCargo) return { ok: false, error: 'Не хватает места в трюме' };
  }
  if (c.cargo[goodIndex] + qty > 255) return { ok: false, error: 'Слишком много товара' };
  setCashTenths(c, cashTenths(c) - total);
  c.marketStock[goodIndex] -= qty;
  if (isTonnage(goodIndex)) c.freeCargo -= qty;
  c.cargo[goodIndex] += qty;
  if (isIllegalGood(goodIndex)) {
    c.legalStatus = Math.min(255, c.legalStatus + qty);
  }
  void p;
  return { ok: true };
}

/** Продажа груза (SellQuantity). Цена продажи равна рыночной. */
export function sellCargo(
  c: Commander,
  goodIndex: number,
  qty: number,
  prices: number[],
): TradeResult {
  if (qty <= 0) return { ok: false, error: 'Недопустимое количество' };
  if (qty > c.cargo[goodIndex]) return { ok: false, error: 'В трюме нет столько товара' };
  c.cargo[goodIndex] -= qty;
  if (isTonnage(goodIndex)) c.freeCargo = Math.min(255, c.freeCargo + qty);
  setCashTenths(c, cashTenths(c) + prices[goodIndex] * qty);
  return { ok: true };
}

export function cargoCapacity(c: Commander): number {
  return BASE_CARGO + (c.largeCargo ? LARGE_CARGO_BONUS : 0);
}

export function cargoUsed(c: Commander): number {
  let used = 0;
  for (let i = 0; i < 17; i++) {
    if (isTonnage(i)) used += c.cargo[i];
  }
  return used;
}

/** Доступные пункты меню оборудования по технологии системы. */
export function equipmentAvailable(technology: number): EquipmentItem[] {
  let limit = technology + 3;
  if (limit >= 12) limit = 14;
  const list = EQUIPMENT.filter((e) => e.id >= 1 && e.id <= limit);
  if (technology + 1 >= 15) {
    const special = EQUIPMENT.find((e) => e.id === 15);
    if (special) list.push(special);
  }
  return list;
}

export function equipmentPrice(itemId: number, market: MarketPrices): number {
  if (itemId === 1) return market.fuelPrice;
  const item = EQUIPMENT.find((e) => e.id === itemId);
  return item ? item.priceTenths : 0;
}

/** Описание лазеров: тип 1..4 и 0x42 (супер). */
export function laserName(type: number): string {
  switch (type) {
    case 0: return 'нет';
    case 1: return 'Импульсный лазер';
    case 2: return 'Лучевой лазер';
    case 3: return 'Военный лазер';
    case 4: return 'Добывающий лазер';
    case 0x42: return 'Супер лазер';
    default: return 'неизвестный';
  }
}

export function equipmentName(id: number): string {
  const item = EQUIPMENT.find((e) => e.id === id);
  return item ? item.name : '';
}

export type EquipmentPurchaseResult =
  | { ok: true; needsDirection?: boolean; laserType?: number; message: string }
  | { ok: false; error: string };

/**
 * Покупка оборудования (HandleEquipmentPurchase + InstallPurchasedEquipment).
 * Для лазеров требуется направление (0..3), которое передаётся вторым шагом
 * через installLaser(). Для остальных предметов покупка завершается сразу.
 */
export function purchaseEquipment(
  c: Commander,
  itemId: number,
  market: MarketPrices,
): EquipmentPurchaseResult {
  const item = EQUIPMENT.find((e) => e.id === itemId);
  if (!item) return { ok: false, error: 'Нет такого товара' };
  const available = equipmentAvailable(c.technology).some((e) => e.id === itemId);
  if (!available) return { ok: false, error: 'Недоступно в этой системе' };
  const price = equipmentPrice(itemId, market);
  if (price > cashTenths(c)) return { ok: false, error: 'Недостаточно кредитов' };

  if (itemId === 1) {
    // Топливо
    setCashTenths(c, cashTenths(c) - price);
    c.fuel = MAX_FUEL;
    return { ok: true, message: 'Бак заправлен. Топливо: 7.0 св. лет' };
  }
  if (itemId === 2) {
    if (c.missiles >= MAX_MISSILES) return { ok: false, error: 'Уже установлен максимум ракет' };
    setCashTenths(c, cashTenths(c) - price);
    c.missiles += 1;
    return { ok: true, message: `Ракета куплена. Всего: ${c.missiles}` };
  }
  if (itemId === 3) {
    if (c.largeCargo) return { ok: false, error: 'Уже установлено' };
    setCashTenths(c, cashTenths(c) - price);
    c.freeCargo += LARGE_CARGO_BONUS;
    c.largeCargo = 0xff;
    c.mineralLife = 0;
    return { ok: true, message: 'Большой грузовой отсек установлен' };
  }

  // Лазеры: 5 -> тип 1, 6 -> тип 2, 13 -> тип 3, 14 -> тип 4, 15 -> 0x42
  if ([5, 6, 13, 14, 15].includes(itemId)) {
    const laserType = itemId === 5 ? 1 : itemId === 6 ? 2 : itemId === 13 ? 3 : itemId === 14 ? 4 : 0x42;
    setCashTenths(c, cashTenths(c) - price);
    return { ok: true, needsDirection: true, laserType, message: 'Выберите направление' };
  }

  // Устройства (4, 7..12): поле State.Mission1 + itemId
  const field = equipmentField(c, itemId);
  if (!field) return { ok: false, error: 'Нет такого устройства' };
  if (field.value) return { ok: false, error: 'Уже установлено' };
  setCashTenths(c, cashTenths(c) - price);
  field.set(0xff);
  return { ok: true, message: `${item.name} установлен` };
}

/** Установка лазера в выбранное направление с возвратом стоимости старого (ChooseLaserDirection). */
export function installLaser(
  c: Commander,
  laserType: number,
  direction: number,
): EquipmentPurchaseResult {
  if (direction < 0 || direction > 3) return { ok: false, error: 'Неверное направление' };
  const old = c.lasers[direction];
  c.lasers[direction] = laserType;
  if (old) {
    // возврат цены старого лазера: тип 1->5, 2->6, 3->13, 4->14
    const refundItem = old === 1 ? 5 : old === 2 ? 6 : old === 3 ? 13 : old === 4 ? 14 : 0;
    if (refundItem) {
      const item = EQUIPMENT.find((e) => e.id === refundItem);
      if (item) setCashTenths(c, cashTenths(c) + item.priceTenths);
    }
  }
  const dirNames = ['передний', 'задний', 'левый', 'правый'];
  return { ok: true, message: `${laserName(laserType)} установлен: ${dirNames[direction]} лазер` };
}

function equipmentField(
  c: Commander,
  itemId: number,
): { value: number; set: (v: number) => void } | null {
  switch (itemId) {
    case 4: return { get value() { return c.ecm; }, set: (v) => (c.ecm = v) };
    case 7: return { get value() { return c.fuelScoops; }, set: (v) => (c.fuelScoops = v) };
    case 8: return { get value() { return c.escapePod; }, set: (v) => (c.escapePod = v) };
    case 9: return { get value() { return c.energyBomb; }, set: (v) => (c.energyBomb = v) };
    case 10: return { get value() { return c.energyUnit; }, set: (v) => (c.energyUnit = v) };
    case 11: return { get value() { return c.dockComputer; }, set: (v) => (c.dockComputer = v) };
    case 12: return { get value() { return c.galacticDrive; }, set: (v) => (c.galacticDrive = v) };
    default: return null;
  }
}

export function legalStatusName(status: number): string {
  if (status === 0) return 'Законопослушный';
  if (status < 50) return 'Нарушитель';
  return 'Разыскивается';
}

export const RANKS = [
  'Безвреден', 'Почти безвреден', 'Новичок', 'Средний', 'Выше среднего',
  'Компетентный', 'Опасный', 'Смертельный', 'Элита',
];

export function combatRank(ratingLow: number, _rankState: number): string {
  // Пороги рейтинга Elite: 0, 1, 33, 65, 130, 255, 512, 1024, 2048
  const r = ratingLow;
  if (r < 1) return RANKS[0];
  if (r < 33) return RANKS[1];
  if (r < 65) return RANKS[2];
  if (r < 130) return RANKS[3];
  if (r < 255) return RANKS[4];
  if (r < 512) return RANKS[5];
  if (r < 1024) return RANKS[6];
  if (r < 2048) return RANKS[7];
  return RANKS[8];
}
