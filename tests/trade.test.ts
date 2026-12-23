import { describe, expect, it } from 'vitest';
import {
  buyCargo,
  cargoCapacity,
  cargoUsed,
  cashTenths,
  cloneCommander,
  combatRank,
  createCommander,
  equipmentAvailable,
  formatCredits,
  generateMarket,
  installLaser,
  purchaseEquipment,
  sellCargo,
} from '../src/core/trade';

describe('рынок и торговля', () => {
  it('generateMarket воспроизводит формулы оригинала на простом примере', () => {
    // экономика 2, MarketRandom 0, полный бак
    const m = generateMarket(2, 0, 70, 0);
    // продовольствие: Price 0x13=19, Economy 0x82 (знак «-», модуль 2), Stock 6, Mask 1
    // q = 2*2 = 4; при отрицательном коэффициенте запас = 6+4 = 10;
    // цена = (19-4)*4 = 60 (6.0 CR)
    expect(m.stock[0]).toBe(10);
    expect(m.prices[0]).toBe(60);
    // alien items всегда 0 на складе
    expect(m.stock[16]).toBe(0);
    // цена топлива при полном баке — 0
    expect(m.fuelPrice).toBe(0);
  });

  it('цена топлива зависит от нехватки и коэффициента', () => {
    const m = generateMarket(2, 0, 20, 0);
    // missing=50, coeff = 0 | 0 | 0x80 = 128 → (50*128)>>8 = 25
    expect(m.fuelPrice).toBe(25);
  });

  it('рынок детерминирован по параметрам', () => {
    const a = generateMarket(5, 0x62, 46, 0x4a);
    const b = generateMarket(5, 0x62, 46, 0x4a);
    expect(a).toEqual(b);
  });

  it('покупка и продажа груза проверяют деньги, склад и трюм', () => {
    const c = createCommander();
    const m = generateMarket(2, 0, 70, 0);
    const prices = m.prices;
    c.marketStock = [...m.stock];
    const startCash = cashTenths(c);
    // food: цена 60 десятых, склад 10, тоннаж
    expect(buyCargo(c, 0, 11, prices).ok).toBe(false); // на складе 10
    expect(buyCargo(c, 0, 1, prices).ok).toBe(true);
    expect(c.cargo[0]).toBe(1);
    expect(c.freeCargo).toBe(19);
    expect(c.marketStock[0]).toBe(9);
    expect(cashTenths(c)).toBe(startCash - prices[0]);
    expect(sellCargo(c, 0, 2, prices).ok).toBe(false);
    expect(sellCargo(c, 0, 1, prices).ok).toBe(true);
    expect(c.cargo[0]).toBe(0);
    expect(c.freeCargo).toBe(20);
    expect(cashTenths(c)).toBe(startCash);
  });

  it('незаконный груз повышает правовой статус', () => {
    const c = createCommander();
    const prices = new Array(17).fill(10);
    c.marketStock = new Array(17).fill(20);
    c.freeCargo = 20;
    expect(buyCargo(c, 3, 2, prices).ok).toBe(true); // рабы
    expect(c.legalStatus).toBe(2);
    expect(buyCargo(c, 6, 1, prices).ok).toBe(true); // наркотики
    expect(c.legalStatus).toBe(3);
  });

  it('трюм и большой грузовой отсек', () => {
    const c = createCommander();
    expect(cargoCapacity(c)).toBe(20);
    c.largeCargo = 0xff;
    expect(cargoCapacity(c)).toBe(35);
    c.cargo[0] = 5;
    c.cargo[13] = 7; // кг — не тоннаж
    expect(cargoUsed(c)).toBe(5);
  });

  it('деньги форматируются в кредитах с десятыми', () => {
    expect(formatCredits(1000)).toContain('100');
    expect(formatCredits(740038)).toContain('74');
  });
});

describe('оборудование', () => {
  it('список оборудования зависит от технологии', () => {
    expect(equipmentAvailable(5).map((e) => e.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(equipmentAvailable(10).length).toBeGreaterThanOrEqual(8);
    const high = equipmentAvailable(14).map((e) => e.id);
    expect(high).toContain(14);
    expect(high).toContain(15);
    expect(equipmentAvailable(3).map((e) => e.id)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('покупка топлива, ракет, трюма и устройств', () => {
    const c = createCommander();
    c.cashHigh = 5; // 50000 CR
    c.cashLow = 0;
    const m = generateMarket(2, 0, 20, 0);
    c.technology = 14;
    expect(purchaseEquipment(c, 1, m).ok).toBe(true);
    expect(c.fuel).toBe(70);
    const r1 = purchaseEquipment(c, 2, m);
    expect(r1.ok).toBe(true);
    expect(c.missiles).toBe(4);
    expect(purchaseEquipment(c, 2, m).ok).toBe(false); // лимит 4
    expect(purchaseEquipment(c, 3, m).ok).toBe(true);
    expect(c.largeCargo).toBe(0xff);
    expect(c.freeCargo).toBe(35);
    expect(purchaseEquipment(c, 4, m).ok).toBe(true); // ECM
    expect(c.ecm).toBe(0xff);
    expect(purchaseEquipment(c, 4, m).ok).toBe(false); // уже есть
  });

  it('лазеры: выбор направления и возврат стоимости старого', () => {
    const c = createCommander();
    c.cashHigh = 20;
    c.cashLow = 0;
    const m = generateMarket(2, 0, 70, 0);
    const before = cashTenths(c);
    const res = purchaseEquipment(c, 5, m); // дополнительные импульсные, 4000 десятых
    expect(res.ok).toBe(true);
    if (!res.ok) throw new Error('unreachable');
    expect(res.needsDirection).toBe(true);
    expect(cashTenths(c)).toBe(before - 4000);
    // ставим на заднее направление (был 0)
    const inst = installLaser(c, res.laserType ?? 0, 1);
    expect(inst.ok).toBe(true);
    expect(c.lasers[1]).toBe(1);
    // меняем передний (тип 1) на лучевой (тип 2): вернётся 4000 за старый импульсный
    const c2 = cloneCommander(c);
    const cash2 = cashTenths(c2);
    installLaser(c2, 2, 0);
    expect(c2.lasers[0]).toBe(2);
    expect(cashTenths(c2)).toBe(cash2 + 4000);
  });

  it('боевой рейтинг', () => {
    expect(combatRank(0, 0)).toBe('Безвреден');
    expect(combatRank(2048, 0)).toBe('Элита');
  });
});
