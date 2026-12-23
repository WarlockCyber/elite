// Целочисленная математика оригинала: переносы 8/16-битной арифметики,
// приближённый корень (SquareRoot), деление с дополнительными разрядами (Divide),
// четверть-квадратные произведения и знако-модульные форматы.

export const u8 = (v: number): number => v & 0xff;
export const u16 = (v: number): number => v & 0xffff;

/** Таблица квадратов Q[n] = n*n (используется в приближённых произведениях). */
export const SQUARES: number[] = Array.from({ length: 256 }, (_, i) => i * i);
/** Старшие байты квадратов (для MultiplyHighByteApprox). */
export const SQUARES_HI: number[] = SQUARES.map((q) => (q >> 8) & 0xff);

/**
 * MultiplyBytesApprox: Q[floor((B+C)/2)] - Q[floor(|B-C|/2)],
 * где сумма B+C берётся по 8 бит (ADD A,C без переноса).
 */
export function multiplyBytesApprox(b: number, c: number): number {
  b &= 0xff;
  c &= 0xff;
  const diff = (Math.abs(b - c) >> 1) & 0xff;
  const sum = (b + c) >> 1;
  return (SQUARES[sum] - SQUARES[diff]) & 0xffff;
}

/** MultiplyHighByteApprox: разность старших байтов квадратов (без займа младших). */
export function multiplyHighByteApprox(b: number, c: number): number {
  b &= 0xff;
  c &= 0xff;
  const diff = (Math.abs(b - c) >> 1) & 0xff;
  const sum = (b + c) >> 1;
  return (SQUARES_HI[sum] - SQUARES_HI[diff]) & 0xff;
}

/** OnesComplementDifference: A-B при A>=B, иначе B-A-1. A — уменьшаемое, B — вычитаемое. */
export function onesComplementDifference(a: number, b: number): number {
  a &= 0xff;
  b &= 0xff;
  const r = (a - b) & 0xff;
  return a < b ? (~r & 0xff) : r;
}

/** Умножение байтов (Game.Galaxy.MultiplyBytes): D * A -> 16 бит. */
export function multiplyBytes(d: number, a: number): number {
  return (((d & 0xff) * (a & 0xff)) & 0xffff);
}

/**
 * Game.Math.Divide: BC = floor((HL_in * 65536 + A_in * 256) / DE), HL = остаток.
 * Пошаговая модель Z80-процедуры (16 разрядов, без проверки DE=0).
 */
export function divide(hlIn: number, de: number, aIn: number): { q: number; rem: number } {
  de &= 0xffff;
  let L = hlIn & 0xff;
  let H = (hlIn >> 8) & 0xff;
  let C = 0xfe;
  let B = 0xff;
  let A = aIn & 0xff;
  const hl = (): number => L | (H << 8);
  const setHl = (v: number): void => {
    L = v & 0xff;
    H = (v >> 8) & 0xff;
  };
  for (let guard = 0; guard < 32; guard++) {
    // ADD A,A
    let carry = (A & 0x80) ? 1 : 0;
    A = (A << 1) & 0xff;
    // RL L
    const l7 = (L & 0x80) ? 1 : 0;
    L = ((L << 1) | carry) & 0xff;
    carry = l7;
    // RL H
    const h7 = (H & 0x80) ? 1 : 0;
    H = ((H << 1) | carry) & 0xff;
    carry = h7;

    if (carry) {
      // .Overflow: AND A; SBC HL,DE
      setHl((hl() - de) & 0xffff);
      // .One: SCF; RL C; RL B
      const c7 = (C & 0x80) ? 1 : 0;
      C = ((C << 1) | 1) & 0xff;
      const b7 = (B & 0x80) ? 1 : 0;
      B = ((B << 1) | c7) & 0xff;
      if (!b7) return { q: (B << 8) | C, rem: hl() };
    } else {
      const diff = hl() - de;
      if (diff >= 0) {
        setHl(diff & 0xffff);
        const c7 = (C & 0x80) ? 1 : 0;
        C = ((C << 1) | 1) & 0xff;
        const b7 = (B & 0x80) ? 1 : 0;
        B = ((B << 1) | c7) & 0xff;
        if (!b7) return { q: (B << 8) | C, rem: hl() };
      } else {
        // ADD HL,DE; SLA C; RL B
        const c7 = (C & 0x80) ? 1 : 0;
        C = (C << 1) & 0xff;
        const b7 = (B & 0x80) ? 1 : 0;
        B = ((B << 1) | c7) & 0xff;
        if (!b7) return { q: (B << 8) | C, rem: hl() };
      }
    }
  }
  return { q: (B << 8) | C, rem: hl() };
}

function sqrtMean(hl: number, de: number, a: number): { hl: number; carry: number } {
  const q = divide(hl, de, a).q;
  const halfQ = q >> 1; // SRL B; RR C
  // POP HL — сохранённый DE; ADD HL,BC
  const sum = de + halfQ;
  return { hl: sum & 0xffff, carry: sum > 0xffff ? 1 : 0 };
}

function sqrtStep(x: number, m: number, carryIn: number): { hl: number; carry: number } {
  // RR H; RR L (циклический сдвиг вправо через перенос)
  const xr = ((x >> 1) | ((carryIn & 1) << 15)) & 0xffff;
  // EX DE,HL: DE = xr; HL = m
  // SRL H; RR L; RRA — A=0 до RRA
  const a = (m & 1) << 7;
  const res = divide(m >> 1, xr, a);
  // SqrtMean: SRL B;RR C; XOR A; POP HL (DE=xr сохранён в SqrtStep); ADD HL,BC
  const halfQ = res.q >> 1;
  const sum = xr + halfQ;
  return { hl: sum & 0xffff, carry: sum > 0xffff ? 1 : 0 };
}

function sqrtCore(m: number): number {
  m &= 0xffff;
  // SRL H; RR L; RRA -> HL = m>>1, A = (m&1)<<7; DE=0x8000; SqrtMean
  const first = sqrtMean(m >> 1, 0x8000, (m & 1) << 7);
  // POP DE (m); SqrtStep с переносом от ADD
  const second = sqrtStep(first.hl, m, first.carry);
  // POP DE (m); SqrtStep с переносом от ADD
  const third = sqrtStep(second.hl, m, second.carry);
  return third.hl;
}

/**
 * Game.Math.SquareRoot: приближённый sqrt(N) в формате 8.8 (H — целая часть).
 * Сохраняет неточность оригинала; результат совпадает с Z80-процедурой.
 */
export function squareRoot(n: number): number {
  n &= 0xffff;
  if (n >= 0x1000) {
    return sqrtCore(n);
  }
  if (n >= 0x100) {
    const m = (n << 4) & 0xffff;
    return (sqrtCore(m) >> 2) & 0xffff;
  }
  const m = (n << 8) & 0xffff;
  return (sqrtCore(m) >> 4) & 0xffff;
}

/** Расстояние в десятых светового года из квадратичной метрики (DistanceMetricToFuel). */
export function distanceMetricToFuel(metric: number): number {
  const h = metric & 0xffff;
  if (h === 0) return 0;
  const root = squareRoot(h);
  const hi = (root >> 8) & 0xff;
  return (hi * 4) & 0xffff;
}

/** Знако-модульный байт -> число (знак в бите 7, модуль 0..127). */
export function signedMagnitudeByte(v: number): number {
  const mag = v & 0x7f;
  return (v & 0x80) ? -mag : mag;
}

/** Число -> знако-модульный байт. */
export function toSignedMagnitudeByte(v: number): number {
  const mag = Math.min(127, Math.round(Math.abs(v)));
  return (v < 0 ? 0x80 : 0) | mag;
}

/** Знако-модульное слово (бит 15 знак, биты 14..0 модуль). */
export function signedMagnitudeWord(v: number): number {
  const mag = v & 0x7fff;
  return (v & 0x8000) ? -mag : mag;
}

/** Число -> знако-модульное слово. */
export function toSignedMagnitudeWord(v: number): number {
  const mag = Math.min(0x7fff, Math.round(Math.abs(v)));
  return (v < 0 ? 0x8000 : 0) | mag;
}

/** Половина суммы знако-модульных слов (AddSigned). */
export function addSigned(hlIn: number, deIn: number): number {
  const signH = hlIn & 0x8000;
  const signD = deIn & 0x8000;
  let h = hlIn & 0x7fff;
  let d = deIn & 0x7fff;
  let sign = signH;
  let mag: number;
  if (signH === signD) {
    mag = (h + d) & 0xffff;
  } else {
    if (h >= d) {
      mag = h - d;
      sign = signH;
    } else {
      mag = d - h;
      sign = signD;
    }
  }
  return sign | ((mag >> 1) & 0x7fff);
}

/** HalfDelta: половина разности HL - DE (инверсия знака DE). */
export function halfDelta(hl: number, de: number): number {
  return addSigned(hl, de ^ 0x8000);
}

export function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}
