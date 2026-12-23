// Корабли Elite Dangerous (38 управляемых кораблей вики), добавленные в игру
// как NPC-модели 30–60. Характеристики сконвертированы из таблиц вики
// (скорость, броня, гнёзда, масса) в единицы Elite 3: скорость / 10,
// энергия ≈ 45 + броня·0.32, шанс лазера ≈ 70 + 9·вес гнёзд, радиус
// и коллизия — по размеру/массе. Геометрия — процедурная (form).

export type EdShipFaction = 'empire' | 'trade' | 'pirates';
export type EdShipRole = 'trader' | 'combat' | 'explorer' | 'liner';
export type EdShipSize = 'small' | 'medium' | 'large';

export interface EdShipForm {
  length: number; width: number; height: number;
  noseW: number; tailW: number; top: number; bot: number;
  wing: 'delta' | 'straight' | 'swept' | 'twin' | 'none';
  span: number; engines: 2 | 4;
  nacelles?: boolean; pods?: boolean; fin?: boolean; bridge?: boolean; canopy: number;
}

export interface EdShipSpec {
  id: number; name: string; title: string; description: string; manufacturer: string;
  faction: EdShipFaction; role: EdShipRole; size: EdShipSize;
  /** Справочные характеристики Elite Dangerous (вики). */
  ed: { speed: number; armour: number; shield: number; hullmass: number; jump: number; cargo: number; cost: number; hardpoints: number[] };
  // Характеристики для Elite 3 (model.*)
  radius: number; collision: number; maxSpeed: number; maxEnergy: number;
  laserChance: number; bounty: number; rating: number; cargoDrop: number; launchMask: number;
  form: EdShipForm;
}

export const ED_SHIP_SPECS: readonly EdShipSpec[] = [
  {
    id: 30, name: 'EagleMkII', title: 'Eagle Mk II',
    description: 'Малый истребитель Eagle Mk II (Core Dynamics): быстрый, манёвренный, с тремя малыми гнёздами. Встречается у патрулей и пиратов.',
    manufacturer: 'Core Dynamics', faction: 'empire', role: 'combat', size: 'small',
    ed: { speed: 240, armour: 72, shield: 60, hullmass: 50, jump: 25.4, cargo: 16, cost: 44800, hardpoints: [3, 0, 0, 0, 1] },
    radius: 0.33, collision: 52, maxSpeed: 24, maxEnergy: 68,
    laserChance: 97, bounty: 0, rating: 365, cargoDrop: 0, launchMask: 1,
    form: { length: 1500, width: 320, height: 140, noseW: 0.12, tailW: 0.6, top: -0.8, bot: 0.5, wing: 'delta', span: 820, engines: 2, fin: true, canopy: 1.0 },
  },
  {
    id: 31, name: 'Hauler', title: 'Hauler',
    description: 'Малый грузовой корабль Hauler (Zorgon Peterson): дешёвый и неприхотливый, с грузовым отсеком и парой утилит.',
    manufacturer: 'Zorgon Peterson', faction: 'trade', role: 'trader', size: 'small',
    ed: { speed: 200, armour: 180, shield: 50, hullmass: 14, jump: 37.3, cargo: 22, cost: 52720, hardpoints: [1, 0, 0, 0, 2] },
    radius: 0.31, collision: 69, maxSpeed: 20, maxEnergy: 103,
    laserChance: 80, bounty: 0, rating: 175, cargoDrop: 4, launchMask: 0,
    form: { length: 1400, width: 420, height: 260, noseW: 0.8, tailW: 0.85, top: -1.0, bot: 1.0, wing: 'none', span: 0, engines: 2, bridge: true, canopy: 0.8 },
  },
  {
    id: 32, name: 'ImperialEagle', title: 'Imperial Eagle',
    description: 'Имперский Eagle (Gutamaya): улучшенная версия Eagle с более мощным вооружением и отделкой Империи.',
    manufacturer: 'Gutamaya', faction: 'empire', role: 'combat', size: 'small',
    ed: { speed: 300, armour: 108, shield: 80, hullmass: 50, jump: 25.4, cargo: 16, cost: 110830, hardpoints: [2, 1, 0, 0, 1] },
    radius: 0.33, collision: 57, maxSpeed: 30, maxEnergy: 80,
    laserChance: 106, bounty: 0, rating: 460, cargoDrop: 0, launchMask: 3,
    form: { length: 1650, width: 340, height: 145, noseW: 0.14, tailW: 0.58, top: -0.8, bot: 0.55, wing: 'swept', span: 900, engines: 2, nacelles: true, fin: true, canopy: 1.0 },
  },
  {
    id: 33, name: 'ViperMkIV', title: 'Viper Mk IV',
    description: 'Viper Mk IV (Faulcon DeLacy): утяжелённый вариант Viper с усиленной бронёй и большим трюмом.',
    manufacturer: 'Faulcon DeLacy', faction: 'empire', role: 'combat', size: 'small',
    ed: { speed: 270, armour: 270, shield: 150, hullmass: 190, jump: 27.4, cargo: 50, cost: 437930, hardpoints: [2, 2, 0, 0, 2] },
    radius: 0.43, collision: 83, maxSpeed: 27, maxEnergy: 131,
    laserChance: 124, bounty: 0, rating: 650, cargoDrop: 0, launchMask: 1,
    form: { length: 1700, width: 380, height: 150, noseW: 0.2, tailW: 0.75, top: -0.8, bot: 0.6, wing: 'straight', span: 780, engines: 2, fin: true, canopy: 0.9 },
  },
  {
    id: 34, name: 'DiamondbackScout', title: 'Diamondback Scout',
    description: 'Diamondback Scout (Lakon): разведывательный корабль с хорошим обзором и четырьмя утилитами.',
    manufacturer: 'Lakon', faction: 'trade', role: 'explorer', size: 'small',
    ed: { speed: 280, armour: 216, shield: 120, hullmass: 170, jump: 30.4, cargo: 28, cost: 564330, hardpoints: [2, 2, 0, 0, 4] },
    radius: 0.41, collision: 75, maxSpeed: 28, maxEnergy: 114,
    laserChance: 124, bounty: 0, rating: 650, cargoDrop: 4, launchMask: 0,
    form: { length: 1600, width: 300, height: 170, noseW: 0.25, tailW: 0.7, top: -0.9, bot: 0.7, wing: 'swept', span: 740, engines: 2, fin: true, canopy: 1.0 },
  },
  {
    id: 35, name: 'CobraMkIV', title: 'Cobra Mk IV',
    description: 'Cobra Mk IV (Faulcon DeLacy): многоцелевой корабль с увеличенным трюмом и усиленным корпусом.',
    manufacturer: 'Faulcon DeLacy', faction: 'trade', role: 'trader', size: 'small',
    ed: { speed: 200, armour: 216, shield: 120, hullmass: 210, jump: 24.9, cargo: 88, cost: 747660, hardpoints: [3, 2, 0, 0, 2] },
    radius: 0.44, collision: 75, maxSpeed: 20, maxEnergy: 114,
    laserChance: 133, bounty: 0, rating: 745, cargoDrop: 5, launchMask: 0,
    form: { length: 1700, width: 500, height: 230, noseW: 0.4, tailW: 0.8, top: -0.8, bot: 0.8, wing: 'delta', span: 820, engines: 2, canopy: 1.0 },
  },
  {
    id: 36, name: 'Type6Transporter', title: 'Type-6 Transporter',
    description: 'Type-6 Transporter (Lakon): средний транспортник для перевозки грузов между станциями.',
    manufacturer: 'Lakon', faction: 'trade', role: 'trader', size: 'medium',
    ed: { speed: 220, armour: 324, shield: 90, hullmass: 155, jump: 33, cargo: 112, cost: 1.04595e+06, hardpoints: [2, 0, 0, 0, 3] },
    radius: 0.68, collision: 92, maxSpeed: 22, maxEnergy: 149,
    laserChance: 88, bounty: 0, rating: 270, cargoDrop: 3, launchMask: 0,
    form: { length: 1900, width: 520, height: 360, noseW: 0.85, tailW: 0.85, top: -0.95, bot: 0.95, wing: 'none', span: 0, engines: 2, bridge: true, canopy: 0.8 },
  },
  {
    id: 37, name: 'Dolphin', title: 'Dolphin',
    description: 'Dolphin (Saud Kruger): комфортабельный пассажирский лайнер для небольших групп.',
    manufacturer: 'Saud Kruger', faction: 'trade', role: 'liner', size: 'small',
    ed: { speed: 250, armour: 198, shield: 110, hullmass: 140, jump: 35.2, cargo: 84, cost: 1.33733e+06, hardpoints: [2, 0, 0, 0, 3] },
    radius: 0.39, collision: 72, maxSpeed: 25, maxEnergy: 108,
    laserChance: 88, bounty: 0, rating: 270, cargoDrop: 4, launchMask: 0,
    form: { length: 1500, width: 360, height: 190, noseW: 0.25, tailW: 0.6, top: -0.9, bot: 0.8, wing: 'straight', span: 620, engines: 2, fin: true, canopy: 1.2 },
  },
  {
    id: 38, name: 'DiamondbackExplorer', title: 'Diamondback Explorer',
    description: 'Diamondback Explorer (Lakon): дальний разведчик с рекордной дальностью прыжка.',
    manufacturer: 'Lakon', faction: 'trade', role: 'explorer', size: 'small',
    ed: { speed: 260, armour: 270, shield: 150, hullmass: 260, jump: 41.8, cargo: 56, cost: 1.89476e+06, hardpoints: [0, 2, 1, 0, 4] },
    radius: 0.47, collision: 83, maxSpeed: 26, maxEnergy: 131,
    laserChance: 142, bounty: 0, rating: 840, cargoDrop: 5, launchMask: 0,
    form: { length: 1750, width: 340, height: 190, noseW: 0.2, tailW: 0.65, top: -0.9, bot: 0.75, wing: 'swept', span: 820, engines: 2, fin: true, canopy: 1.0 },
  },
  {
    id: 39, name: 'ImperialCourier', title: 'Imperial Courier',
    description: 'Imperial Courier (Gutamaya): лёгкий имперский курьер, вооружённый тремя средними гнёздами.',
    manufacturer: 'Gutamaya', faction: 'empire', role: 'combat', size: 'small',
    ed: { speed: 280, armour: 144, shield: 200, hullmass: 35, jump: 33.7, cargo: 30, cost: 2.54293e+06, hardpoints: [0, 3, 0, 0, 4] },
    radius: 0.32, collision: 63, maxSpeed: 28, maxEnergy: 91,
    laserChance: 124, bounty: 0, rating: 650, cargoDrop: 0, launchMask: 1,
    form: { length: 1500, width: 360, height: 150, noseW: 0.15, tailW: 0.55, top: -0.8, bot: 0.6, wing: 'swept', span: 860, engines: 2, nacelles: true, fin: true, canopy: 1.0 },
  },
  {
    id: 40, name: 'Keelback', title: 'Keelback',
    description: 'Keelback (Lakon): транспортник с усиленной бронёй и местом под истребитель.',
    manufacturer: 'Lakon', faction: 'trade', role: 'trader', size: 'medium',
    ed: { speed: 200, armour: 486, shield: 135, hullmass: 180, jump: 29, cargo: 96, cost: 3.12615e+06, hardpoints: [2, 2, 0, 0, 3] },
    radius: 0.7, collision: 118, maxSpeed: 20, maxEnergy: 201,
    laserChance: 124, bounty: 0, rating: 650, cargoDrop: 4, launchMask: 0,
    form: { length: 1800, width: 460, height: 320, noseW: 0.75, tailW: 0.85, top: -0.95, bot: 0.95, wing: 'none', span: 0, engines: 2, bridge: true, canopy: 0.8 },
  },
  {
    id: 41, name: 'AspScout', title: 'Asp Scout',
    description: 'Asp Scout (Lakon): разведывательный вариант Asp с акцентом на обзор и дальность.',
    manufacturer: 'Lakon', faction: 'trade', role: 'explorer', size: 'medium',
    ed: { speed: 220, armour: 324, shield: 120, hullmass: 150, jump: 33.2, cargo: 72, cost: 3.96115e+06, hardpoints: [2, 2, 0, 0, 2] },
    radius: 0.68, collision: 92, maxSpeed: 22, maxEnergy: 149,
    laserChance: 124, bounty: 0, rating: 650, cargoDrop: 5, launchMask: 0,
    form: { length: 1700, width: 360, height: 200, noseW: 0.3, tailW: 0.75, top: -0.9, bot: 0.75, wing: 'swept', span: 760, engines: 2, fin: true, canopy: 1.0 },
  },
  {
    id: 42, name: 'Vulture', title: 'Vulture',
    description: 'Vulture (Core Dynamics): тяжёлый истребитель с двумя большими гнёздами и мощными щитами.',
    manufacturer: 'Core Dynamics', faction: 'empire', role: 'combat', size: 'small',
    ed: { speed: 210, armour: 288, shield: 240, hullmass: 230, jump: 22.8, cargo: 56, cost: 4.92562e+06, hardpoints: [0, 0, 2, 0, 4] },
    radius: 0.45, collision: 86, maxSpeed: 21, maxEnergy: 137,
    laserChance: 142, bounty: 0, rating: 840, cargoDrop: 0, launchMask: 1,
    form: { length: 1650, width: 420, height: 190, noseW: 0.35, tailW: 0.8, top: -0.85, bot: 0.7, wing: 'straight', span: 900, engines: 2, fin: true, canopy: 0.9 },
  },
  {
    id: 43, name: 'FederalDropship', title: 'Federal Dropship',
    description: 'Federal Dropship (Core Dynamics): десантный корабль с четырьмя средними гнёздами и большой бронёй.',
    manufacturer: 'Core Dynamics', faction: 'empire', role: 'combat', size: 'medium',
    ed: { speed: 180, armour: 540, shield: 200, hullmass: 580, jump: 19.7, cargo: 164, cost: 1.43142e+07, hardpoints: [0, 4, 1, 0, 4] },
    radius: 0.96, collision: 126, maxSpeed: 18, maxEnergy: 218,
    laserChance: 178, bounty: 0, rating: 1220, cargoDrop: 0, launchMask: 2,
    form: { length: 1950, width: 560, height: 300, noseW: 0.45, tailW: 0.85, top: -0.85, bot: 0.85, wing: 'straight', span: 860, engines: 2, pods: true, fin: true, bridge: true, canopy: 0.9 },
  },
  {
    id: 44, name: 'Type7Transporter', title: 'Type-7 Transporter',
    description: 'Type-7 Transporter (Lakon): тяжёлый транспортник для больших партий груза.',
    manufacturer: 'Lakon', faction: 'trade', role: 'trader', size: 'large',
    ed: { speed: 180, armour: 612, shield: 155, hullmass: 420, jump: 26.7, cargo: 304, cost: 1.74723e+07, hardpoints: [4, 0, 0, 0, 4] },
    radius: 1.45, collision: 138, maxSpeed: 18, maxEnergy: 241,
    laserChance: 106, bounty: 0, rating: 460, cargoDrop: 5, launchMask: 0,
    form: { length: 2200, width: 620, height: 420, noseW: 0.85, tailW: 0.8, top: -0.95, bot: 0.95, wing: 'none', span: 0, engines: 2, bridge: true, canopy: 0.8 },
  },
  {
    id: 45, name: 'AllianceChieftain', title: 'Alliance Chieftain',
    description: 'Alliance Chieftain (Lakon): боевой корабль Альянса с комбинированным вооружением.',
    manufacturer: 'Lakon', faction: 'empire', role: 'combat', size: 'medium',
    ed: { speed: 235, armour: 504, shield: 162, hullmass: 400, jump: 26.4, cargo: 120, cost: 1.93822e+07, hardpoints: [3, 1, 2, 0, 4] },
    radius: 0.85, collision: 121, maxSpeed: 24, maxEnergy: 206,
    laserChance: 187, bounty: 0, rating: 1315, cargoDrop: 0, launchMask: 1,
    form: { length: 1900, width: 520, height: 250, noseW: 0.35, tailW: 0.8, top: -0.85, bot: 0.8, wing: 'swept', span: 900, engines: 2, pods: true, fin: true, canopy: 1.0 },
  },
  {
    id: 46, name: 'FederalAssaultShip', title: 'Federal Assault Ship',
    description: 'Federal Assault Ship (Core Dynamics): штурмовой корабль с двумя большими гнёздами и высокой скоростью.',
    manufacturer: 'Core Dynamics', faction: 'empire', role: 'combat', size: 'medium',
    ed: { speed: 210, armour: 540, shield: 200, hullmass: 480, jump: 23.4, cargo: 96, cost: 1.98142e+07, hardpoints: [0, 2, 2, 0, 4] },
    radius: 0.9, collision: 126, maxSpeed: 21, maxEnergy: 218,
    laserChance: 178, bounty: 0, rating: 1220, cargoDrop: 0, launchMask: 2,
    form: { length: 1900, width: 540, height: 270, noseW: 0.4, tailW: 0.8, top: -0.85, bot: 0.8, wing: 'delta', span: 820, engines: 2, pods: true, fin: true, canopy: 0.9 },
  },
  {
    id: 47, name: 'ImperialClipper', title: 'Imperial Clipper',
    description: 'Imperial Clipper (Gutamaya): изящный имперский корабль с двумя большими гнёздами и хорошей скоростью.',
    manufacturer: 'Gutamaya', faction: 'empire', role: 'combat', size: 'large',
    ed: { speed: 300, armour: 486, shield: 180, hullmass: 400, jump: 27.6, cargo: 248, cost: 2.22969e+07, hardpoints: [0, 2, 2, 0, 4] },
    radius: 1.43, collision: 118, maxSpeed: 30, maxEnergy: 201,
    laserChance: 178, bounty: 0, rating: 1220, cargoDrop: 0, launchMask: 3,
    form: { length: 2200, width: 600, height: 260, noseW: 0.3, tailW: 0.7, top: -0.85, bot: 0.75, wing: 'swept', span: 1150, engines: 2, nacelles: true, fin: true, bridge: true, canopy: 1.1 },
  },
  {
    id: 48, name: 'AllianceCrusader', title: 'Alliance Crusader',
    description: 'Alliance Crusader (Lakon): многоцелевой боевой корабль Альянса с трёхместным экипажем.',
    manufacturer: 'Lakon', faction: 'empire', role: 'combat', size: 'medium',
    ed: { speed: 183, armour: 540, shield: 126, hullmass: 500, jump: 21.8, cargo: 120, cost: 2.2295e+07, hardpoints: [3, 2, 1, 0, 4] },
    radius: 0.91, collision: 126, maxSpeed: 18, maxEnergy: 218,
    laserChance: 169, bounty: 0, rating: 1125, cargoDrop: 0, launchMask: 1,
    form: { length: 2000, width: 560, height: 300, noseW: 0.4, tailW: 0.82, top: -0.85, bot: 0.8, wing: 'swept', span: 920, engines: 2, pods: true, fin: true, bridge: true, canopy: 1.0 },
  },
  {
    id: 49, name: 'AllianceChallenger', title: 'Alliance Challenger',
    description: 'Alliance Challenger (Lakon): сбалансированный боевой корабль с тремя средними гнёздами.',
    manufacturer: 'Lakon', faction: 'empire', role: 'combat', size: 'medium',
    ed: { speed: 204, armour: 540, shield: 208, hullmass: 450, jump: 23.9, cargo: 152, cost: 2.97104e+07, hardpoints: [3, 3, 1, 0, 4] },
    radius: 0.88, collision: 126, maxSpeed: 20, maxEnergy: 218,
    laserChance: 187, bounty: 0, rating: 1315, cargoDrop: 0, launchMask: 2,
    form: { length: 1950, width: 550, height: 280, noseW: 0.38, tailW: 0.8, top: -0.85, bot: 0.8, wing: 'swept', span: 940, engines: 2, pods: true, fin: true, canopy: 1.0 },
  },
  {
    id: 50, name: 'FederalGunship', title: 'Federal Gunship',
    description: 'Federal Gunship (Core Dynamics): тяжёлый gunship с шестью орудийными гнёздами.',
    manufacturer: 'Core Dynamics', faction: 'empire', role: 'combat', size: 'medium',
    ed: { speed: 170, armour: 630, shield: 250, hullmass: 580, jump: 19.5, cargo: 168, cost: 3.58142e+07, hardpoints: [2, 4, 1, 0, 4] },
    radius: 0.96, collision: 141, maxSpeed: 17, maxEnergy: 247,
    laserChance: 196, bounty: 0, rating: 1410, cargoDrop: 0, launchMask: 3,
    form: { length: 2000, width: 580, height: 310, noseW: 0.45, tailW: 0.85, top: -0.85, bot: 0.85, wing: 'straight', span: 900, engines: 2, pods: true, fin: true, bridge: true, canopy: 0.9 },
  },
  {
    id: 51, name: 'KraitPhantom', title: 'Krait Phantom',
    description: 'Krait Phantom (Faulcon DeLacy): дальний разведчик и исследователь с двумя большими гнёздами.',
    manufacturer: 'Faulcon DeLacy', faction: 'trade', role: 'explorer', size: 'medium',
    ed: { speed: 250, armour: 324, shield: 200, hullmass: 270, jump: 38.4, cargo: 190, cost: 3.74722e+07, hardpoints: [0, 2, 2, 0, 4] },
    radius: 0.76, collision: 92, maxSpeed: 25, maxEnergy: 149,
    laserChance: 178, bounty: 0, rating: 1220, cargoDrop: 3, launchMask: 0,
    form: { length: 1850, width: 440, height: 200, noseW: 0.28, tailW: 0.7, top: -0.9, bot: 0.75, wing: 'twin', span: 880, engines: 2, fin: true, canopy: 1.0 },
  },
  {
    id: 52, name: 'KraitMkII', title: 'Krait MkII',
    description: 'Krait MkII (Faulcon DeLacy): многоцелевой боевой корабль, популярный у пиратов.',
    manufacturer: 'Faulcon DeLacy', faction: 'pirates', role: 'combat', size: 'medium',
    ed: { speed: 240, armour: 396, shield: 262, hullmass: 320, jump: 30.8, cargo: 228, cost: 4.46688e+07, hardpoints: [0, 2, 3, 0, 4] },
    radius: 0.79, collision: 103, maxSpeed: 24, maxEnergy: 172,
    laserChance: 214, bounty: 300, rating: 1600, cargoDrop: 1, launchMask: 2,
    form: { length: 1950, width: 520, height: 230, noseW: 0.32, tailW: 0.75, top: -0.9, bot: 0.8, wing: 'twin', span: 960, engines: 2, fin: true, canopy: 1.0 },
  },
  {
    id: 53, name: 'Orca', title: 'Orca',
    description: 'Orca (Saud Kruger): большой пассажирский лайнер с хорошей скоростью и дальностью.',
    manufacturer: 'Saud Kruger', faction: 'trade', role: 'liner', size: 'large',
    ed: { speed: 300, armour: 396, shield: 220, hullmass: 290, jump: 36.2, cargo: 192, cost: 4.85399e+07, hardpoints: [0, 2, 1, 0, 4] },
    radius: 1.34, collision: 103, maxSpeed: 30, maxEnergy: 172,
    laserChance: 142, bounty: 0, rating: 840, cargoDrop: 5, launchMask: 0,
    form: { length: 2300, width: 560, height: 300, noseW: 0.25, tailW: 0.65, top: -0.95, bot: 0.85, wing: 'swept', span: 1100, engines: 2, fin: true, bridge: true, canopy: 1.2 },
  },
  {
    id: 54, name: 'Mamba', title: 'Mamba',
    description: 'Mamba (Zorgon Peterson): быстрый и агрессивный истребитель с огромным гнездом.',
    manufacturer: 'Zorgon Peterson', faction: 'pirates', role: 'combat', size: 'medium',
    ed: { speed: 310, armour: 414, shield: 270, hullmass: 250, jump: 20.9, cargo: 66, cost: 5.5867e+07, hardpoints: [2, 0, 2, 1, 6] },
    radius: 0.75, collision: 106, maxSpeed: 31, maxEnergy: 177,
    laserChance: 214, bounty: 250, rating: 1600, cargoDrop: 1, launchMask: 1,
    form: { length: 1900, width: 460, height: 200, noseW: 0.15, tailW: 0.75, top: -0.8, bot: 0.7, wing: 'delta', span: 980, engines: 2, pods: true, fin: true, canopy: 1.0 },
  },
  {
    id: 55, name: 'Type9Heavy', title: 'Type-9 Heavy',
    description: 'Type-9 Heavy (Lakon): сверхтяжёлый грузовик с огромным трюмом и мощной бронёй.',
    manufacturer: 'Lakon', faction: 'trade', role: 'trader', size: 'large',
    ed: { speed: 130, armour: 864, shield: 240, hullmass: 1000, jump: 20.4, cargo: 532, cost: 7.65558e+07, hardpoints: [2, 3, 0, 0, 4] },
    radius: 1.9, collision: 178, maxSpeed: 14, maxEnergy: 250,
    laserChance: 142, bounty: 0, rating: 840, cargoDrop: 4, launchMask: 0,
    form: { length: 2600, width: 760, height: 520, noseW: 0.9, tailW: 0.85, top: -1.0, bot: 1.0, wing: 'none', span: 0, engines: 4, bridge: true, canopy: 0.8 },
  },
  {
    id: 56, name: 'BelugaLiner', title: 'Beluga Liner',
    description: 'Beluga Liner (Saud Kruger): крупнейший пассажирский лайнер с шестью утилитами.',
    manufacturer: 'Saud Kruger', faction: 'trade', role: 'liner', size: 'large',
    ed: { speed: 200, armour: 504, shield: 280, hullmass: 950, jump: 30.1, cargo: 368, cost: 8.45328e+07, hardpoints: [0, 5, 0, 0, 6] },
    radius: 1.89, collision: 121, maxSpeed: 20, maxEnergy: 206,
    laserChance: 160, bounty: 0, rating: 1030, cargoDrop: 5, launchMask: 0,
    form: { length: 2800, width: 700, height: 420, noseW: 0.3, tailW: 0.7, top: -0.95, bot: 0.9, wing: 'swept', span: 1300, engines: 4, fin: true, bridge: true, canopy: 1.3 },
  },
  {
    id: 57, name: 'Type10Defender', title: 'Type-10 Defender',
    description: 'Type-10 Defender (Lakon): тяжёлый корабль обороны с четырьмя большими гнёздами и восемью утилитами.',
    manufacturer: 'Lakon', faction: 'empire', role: 'combat', size: 'large',
    ed: { speed: 179, armour: 1044, shield: 99, hullmass: 1200, jump: 25.7, cargo: 532, cost: 1.24755e+08, hardpoints: [2, 3, 4, 0, 8] },
    radius: 1.9, collision: 207, maxSpeed: 18, maxEnergy: 250,
    laserChance: 255, bounty: 0, rating: 2360, cargoDrop: 0, launchMask: 1,
    form: { length: 2600, width: 820, height: 520, noseW: 0.85, tailW: 0.85, top: -1.0, bot: 1.0, wing: 'straight', span: 1250, engines: 4, pods: true, fin: true, bridge: true, canopy: 0.8 },
  },
  {
    id: 58, name: 'Anaconda', title: 'Anaconda',
    description: 'Anaconda (Faulcon DeLacy): легендарный тяжёлый многоцелевой корабль с огромным гнездом.',
    manufacturer: 'Faulcon DeLacy', faction: 'trade', role: 'trader', size: 'large',
    ed: { speed: 180, armour: 945, shield: 350, hullmass: 400, jump: 41.4, cargo: 468, cost: 1.46969e+08, hardpoints: [2, 2, 3, 1, 8] },
    radius: 1.43, collision: 191, maxSpeed: 18, maxEnergy: 250,
    laserChance: 255, bounty: 0, rating: 2360, cargoDrop: 4, launchMask: 0,
    form: { length: 2700, width: 700, height: 420, noseW: 0.4, tailW: 0.8, top: -0.9, bot: 0.9, wing: 'delta', span: 1050, engines: 4, pods: true, fin: true, bridge: true, canopy: 0.9 },
  },
  {
    id: 59, name: 'FederalCorvette', title: 'Federal Corvette',
    description: 'Federal Corvette (Core Dynamics): тяжёлый боевой корабль с двумя огромными гнёздами.',
    manufacturer: 'Core Dynamics', faction: 'empire', role: 'combat', size: 'large',
    ed: { speed: 200, armour: 666, shield: 555, hullmass: 900, jump: 21.1, cargo: 616, cost: 1.87969e+08, hardpoints: [2, 2, 1, 2, 8] },
    radius: 1.85, collision: 147, maxSpeed: 20, maxEnergy: 250,
    laserChance: 255, bounty: 0, rating: 2170, cargoDrop: 0, launchMask: 3,
    form: { length: 2600, width: 760, height: 460, noseW: 0.55, tailW: 0.85, top: -0.9, bot: 0.9, wing: 'straight', span: 1080, engines: 4, pods: true, fin: true, bridge: true, canopy: 0.9 },
  },
  {
    id: 60, name: 'ImperialCutter', title: 'Imperial Cutter',
    description: 'Imperial Cutter (Gutamaya): флагман имперского флота с огромным щитом и грузоподъёмностью.',
    manufacturer: 'Gutamaya', faction: 'empire', role: 'combat', size: 'large',
    ed: { speed: 200, armour: 720, shield: 600, hullmass: 1100, jump: 26.7, cargo: 792, cost: 2.08969e+08, hardpoints: [0, 4, 2, 1, 8] },
    radius: 1.9, collision: 155, maxSpeed: 20, maxEnergy: 250,
    laserChance: 255, bounty: 0, rating: 2170, cargoDrop: 0, launchMask: 1,
    form: { length: 2800, width: 760, height: 460, noseW: 0.35, tailW: 0.75, top: -0.9, bot: 0.85, wing: 'swept', span: 1300, engines: 4, nacelles: true, fin: true, bridge: true, canopy: 1.1 },
  },
];

export const ED_SHIP_BY_ID = new Map(ED_SHIP_SPECS.map((s) => [s.id, s]));

export const ED_SHIP_IDS = Object.fromEntries(ED_SHIP_SPECS.map((s) => [s.name, s.id])) as Record<string, number>;
