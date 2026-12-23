// Миссии Elite 3: старые задания (беженцы, CLOAKING DEVICE, таргониды),
// MINERAL LIFE, ALIEN COMPUTER, Cobra Mk4 и INVASION с военными заданиями.
// Правила и флаги — по разбору DeadlyKom/DisasmElite (Docs/Manual.md).

import { onesComplementDifference } from './math';

// Биты MissionFlags (FCommander.MissionFlags)
export const MS_MARK1_BIT = 0x01; // первая отметка / миссия 1 выдана
export const MS_MARK2_BIT = 0x02; // вторая отметка / миссия 2 доступна
export const MS_MARK3_BIT = 0x04; // третья отметка / миссия 3 выдана
export const MS_MARK4_BIT = 0x08; // награда за третью миссию / 4-я отметка
export const MS_MARK5_BIT = 0x10;
export const MS_CARGO_BIT = 0x20; // трюм занят беженцами или десантом
export const MS_CLOAK_BIT = 0x40; // получено устройство маскировки
export const MS_ACCEPT_BIT = 0x80; // принята третья миссия

// Коды военного состояния RankState
export const RANK_RSV_BIT = 0x40; // IN RESERVE — запрет поиска секретной базы
export const RANK_NUM_MASK = 0x0e; // номер военного этапа (биты 3..1)
export const RANK_START_CODE = 0x81; // начало вторжения: WA=1, RN=0, NX=1
export const RANK_ELITE_MIN = 0x20;
export const RANK_LT_CODE = 82; // 0x52 — порог повышения после отставки
export const RANK_CAPT_CODE = 0x84;

export const INV_ACTIVE_MIN = 2;

export type WarRegion = 'none' | 'free' | 'resisting' | 'occupied';

/**
 * Метрика области войны: квадрат отклонения Y от 92 плюс квадрат половины X.
 * Соответствует Game.Trade.MissionRegionMetric (центр у X=0, Y=92, запад галактики).
 */
export function missionRegionMetric(x: number, y: number): number {
  const dy = onesComplementDifference(92, y);
  const dx = onesComplementDifference(0, x) >> 1;
  return (dy * dy + dx * dx) & 0xffff;
}

function inWarRegion(
  galaxy: number,
  invasion: number,
  x: number,
  y: number,
  param: number,
): boolean {
  if (galaxy !== 0 || invasion < INV_ACTIVE_MIN) return false;
  const doubled = (invasion * 2) & 0xff;
  const sum = doubled + param;
  const threshold = sum > 0xff ? 255 : sum;
  const r = (threshold > 0 ? threshold - 1 : 0) >> 1;
  return missionRegionMetric(x, y) < r * r;
}

/**
 * Область фронта: только первая галактика (индекс 0) и Invasion >= 2.
 * Внутренний круг — оккупированные системы, кольцо вокруг — полоса сопротивления.
 */
export function warRegion(
  galaxy: number,
  invasion: number,
  x: number,
  y: number,
): WarRegion {
  if (galaxy !== 0 || invasion < INV_ACTIVE_MIN) return 'none';
  if (inWarRegion(galaxy, invasion, x, y, 0)) return 'occupied';
  if (inWarRegion(galaxy, invasion, x, y, 0x3c)) return 'resisting';
  return 'free';
}

/** Системы на главной диагонали (миссии MINERAL LIFE и Cobra Mk4): -8 <= Y-X <= 7. */
export function isDiagonalSystem(x: number, y: number): boolean {
  const d = y - x;
  return d >= -8 && d <= 7;
}

export interface MissionOffer {
  id: string;
  title: string;
  text: string;
  acceptText?: string;
  declineText?: string;
}

export const MISSION_TEXT = {
  mission1Title: 'МИССИЯ 1 · БЕЖЕНЦЫ',
  mission1Offer:
    'К вам обращается группа беженцев. Они просят доставить их в безопасную систему. ' +
    'Придётся освободить весь трюм — беженцы займут его целиком. Согласны?',
  mission1Boarded:
    'БЕЖЕНЦЫ НА БОРТУ. Трюм занят полностью. Доставьте их в указанную систему.',
  mission1Delivered:
    'БЕЖЕНЦЫ ВЫСАЖЕНЫ. В благодарность вы получаете 100 г драгоценных камней. ' +
    'Остатки колонии минералов в трюме нейтрализованы.',
  mission2Title: 'МИССИЯ 2 · CLOAKING DEVICE',
  mission2Encounter: 'ВНИМАНИЕ! ОБНАРУЖЕН КОРАБЛЬ С УСТРОЙСТВОМ МАСКИРОВКИ',
  mission2Container: 'КОРАБЛЬ УНИЧТОЖЕН. КОНТЕЙНЕР С УСТРОЙСТВОМ ДРЕЙФУЕТ В КОСМОСЕ',
  mission2Got: 'CLOAKING DEVICE ПОЛУЧЕНО! Клавиша Y включает и выключает маскировку.',
  mission2Lost: 'КОНТЕЙНЕР С CLOAKING DEVICE ПОТЕРЯН',
  mission3Title: 'МИССИЯ 3 · ТАРГОНИДЫ',
  mission3Offer:
    'Галактическое командование предлагает опасное задание: найти и уничтожить ' +
    'таргонидский корабль в особой системе. Согласны?',
  mission3Accepted: 'ЗАДАНИЕ ПРИНЯТО. Особая система отмечена на карте галактики.',
  mission3Special:
    'ОСОБАЯ СИСТЕМА. ОБНАРУЖЕНЫ ТАРГОНИДЫ! Станция враждебна.',
  mission3Complete:
    'ТАРГОНИДЫ УНИЧТОЖЕНЫ. ЖИТЕЛИ ПЛАНЕТЫ НАГРАЖДАЮТ ВАС ВЫСШЕЙ ПОЧЕСТЬЮ. ' +
    'ДА ЗДРАВСТВУЕТ ИМПЕРИЯ!',
  mission4Title: 'МИССИЯ 4 · MINERAL LIFE',
  mission4Colony: 'MINERAL LIFE! Живая колония минералов обнаружена в трюме.',
  mission4Fed: 'MINERAL LIFE ПОКОРМЛЕНА: драгоценные камни израсходованы.',
  mission4Died: 'MINERAL LIFE ПОГИБЛА: минералы превратились в обычные камни.',
  mission5Title: 'МИССИЯ 5 · ALIEN COMPUTER',
  mission5Container: 'ТАРГОНИД УНИЧТОЖЕН. ОБНАРУЖЕН СПЕЦИАЛЬНЫЙ КОНТЕЙНЕР',
  mission5Got: 'ALIEN COMPUTER ПОЛУЧЕН!',
  mission6Title: 'МИССИЯ 6 · COBRA MK4',
  mission6Offer:
    'На этой станции вы можете приобрести модернизированный корабль COBRA MK4 ' +
    'за 256 000 кредитов. Согласны?',
  mission6Bought: 'COBRA MK4 ПРИОБРЕТЕНА! Быстрый полёт — клавиша J.',
  mission7Title: 'МИССИЯ 7 · INVASION',
  mission7Start: 'MAYDAY! GALACTIC 1 INVADED!',
  mission7VolunteerTitle: 'СИЛЫ ИМПЕРИИ',
  mission7VolunteerOffer:
    'Планета сопротивляется вторжению таргонидов. Вступить в силы Империи ' +
    'и получить боевое задание?',
  mission7Enlisted: 'ВЫ ЗАЧИСЛЕНЫ В СИЛЫ ИМПЕРИИ. ЗВАНИЕ: ЛЕЙТЕНАНТ.',
  mission7Task1: 'Задание 7+1: эвакуировать беженцев с воюющей планеты в безопасную систему.',
  mission7Task2: 'Задание 7+2: доставить продовольствие или оружие в полосу сопротивления.',
  mission7Task3: 'Задание 7+3: высадить десант на оккупированной планете (уничтожьте таргонида в занятой системе).',
  mission7Task4: 'Задание 7+4: найти и уничтожить секретную командную базу (X=3, Y=92).',
  mission7TaskDone: 'ЗАДАНИЕ ВЫПОЛНЕНО. ВЫ ПОВЫШЕНЫ В ЗВАНИИ.',
  mission7Complete: 'ВОЙНА ВЫИГРАНА! ГАЛАКТИКА СВОБОДНА.',
};

/** Название воинского звания по коду RankState (упрощённо, по номерам этапов). */
export function warRankName(rankState: number): string {
  if (!(rankState & 0x80)) return '';
  const n = (rankState & RANK_NUM_MASK) >> 1;
  const names = ['Доброволец', 'Лейтенант', 'Капитан', 'Майор', 'Полковник'];
  return names[Math.min(n, names.length - 1)];
}

/** Задание по военному этапу (число в битах 3..1). */
export function warTaskNumber(rankState: number): number {
  return (rankState & RANK_NUM_MASK) >> 1;
}

import type { Commander } from './trade';

/** Живая колония MINERAL LIFE: состояние не заблокировано битом 7 и в трюме не меньше 3 т минералов. */
export function isLiveColony(c: Commander): boolean {
  return c.mineralLife > 0 && !(c.mineralLife & 0x80) && c.cargo[12] >= 3;
}
