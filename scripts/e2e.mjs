// Браузерная проверка (Playwright-core + системный Chromium).
// Запуск: node scripts/e2e.mjs [url]
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const url = process.argv[2] || 'http://127.0.0.1:4173/';
const shotDir = 'screenshots';
fs.mkdirSync(shotDir, { recursive: true });

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
  headless: true,
  args: [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--enable-webgl',
  ],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.setDefaultTimeout(120000);
const errors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push('console: ' + msg.text());
});
page.on('pageerror', (err) => errors.push('pageerror: ' + err.message));
page.on('response', (res) => { if (res.status() >= 400) errors.push(`http ${res.status()} ${res.url()}`); });

const T = { timeout: 120000 };
const waitFrames = async (n) => {
  const f0 = await page.evaluate(() => window.__ELITE__.game.frame);
  await page.waitForFunction(([f, k]) => window.__ELITE__.game.frame >= f + k, [f0, n], T);
};
const results = [];
const check = (name, cond, extra = '') => {
  results.push({ name, ok: !!cond, extra });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? ' — ' + extra : ''}`);
};

await page.goto(url, { waitUntil: 'networkidle' });
await page.waitForTimeout(500);

// 1. Титульный экран
const title = await page.textContent('.title-main').catch(() => '');
check('титульный экран отрисован', title && title.includes('ELITE'), title?.trim());
const glOk = await page.evaluate(() => {
  const c = document.getElementById('gl');
  return !!(c && c.getContext('webgl2'));
});
check('WebGL2-контекст создан', glOk);
await page.screenshot({ path: `${shotDir}/01-title.png` });

// 2. Новая игра -> станция
await page.click('[data-act="title-new"]');
await page.waitForSelector('.station-name', T);
const stationTitle = await page.textContent('.station-name').catch(() => '');
check('станция после новой игры', !!stationTitle, stationTitle?.trim());
const stationOwner = await page.evaluate(() =>
  Array.from(document.querySelectorAll('.station-sub')).map((el) => el.textContent ?? '').join(' | '));
check('станция принадлежит Галактической империи (фракция)', stationOwner.includes('Галактическая империя'), stationOwner);
// Lave — не приграничная к зоне таргонов система: миссия 1 (беженцы) тут не предлагается
const startOffer = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  return {
    border: g.isCurrentBorderSystem(),
    offer: g.pendingOffer ? g.pendingOffer.id : null,
    panel: !!document.querySelector('.offer-panel'),
  };
});
check('на старте (Lave — не приграничная) миссия 1 не предлагается',
  startOffer.border === false && startOffer.offer !== 'mission1' && !startOffer.panel,
  JSON.stringify(startOffer));
await page.screenshot({ path: `${shotDir}/02-station.png` });

// 2a. Раздел «ЗАДАНИЯ» в главном меню станции: список доступных заданий
await page.click('[data-act="station-jobs"]');
await waitFrames(2);
const jobsUi = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const offers = g.getStationJobs();
  const wrap = document.querySelector('.jobs-wrap');
  const text = wrap ? wrap.textContent ?? '' : '';
  const rows = document.querySelectorAll('.job-row').length;
  return {
    tab: g.docked.tab,
    rows,
    kinds: offers.map((j) => j.kind),
    hasCargo: text.includes('ПЕРЕВОЗКА ОСОБОГО ГРУЗА'),
    hasAsteroid: text.includes('ОСОБЫЙ АСТЕРОИД'),
    hasReward: text.includes('CR'),
  };
});
check('раздел ЗАДАНИЯ открывается и перечисляет задания обоих типов',
  jobsUi.tab === 'jobs' && jobsUi.rows >= 2 && jobsUi.hasCargo && jobsUi.hasAsteroid && jobsUi.hasReward
  && jobsUi.kinds.includes('cargo') && jobsUi.kinds.includes('asteroid'),
  JSON.stringify(jobsUi));
await page.screenshot({ path: `${shotDir}/02b-jobs.png` });
// берём первое (грузовое) задание и отменяем — трюм возвращается
const jobBefore = await page.evaluate(() => ({ free: window.__ELITE__.game.commander.freeCargo }));
await page.click('.job-row [data-act="job-accept"]');
await waitFrames(2);
const jobAccepted = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  return {
    kind: g.activeJob?.kind ?? '',
    free: g.commander.freeCargo,
    activeBlock: !!document.querySelector('.job-active'),
  };
});
check('задание берётся из раздела ЗАДАНИЯ (груз занимает трюм)',
  jobAccepted.kind === 'cargo' && jobAccepted.free < jobBefore.free && jobAccepted.activeBlock,
  JSON.stringify({ ...jobAccepted, beforeFree: jobBefore.free }));
await page.screenshot({ path: `${shotDir}/02c-job-active.png` });
await page.click('[data-act="job-abandon"]');
await waitFrames(2);
const jobAbandoned = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  return { active: g.activeJob, free: g.commander.freeCargo };
});
check('отмена задания в разделе ЗАДАНИЯ возвращает место в трюме',
  jobAbandoned.active === null && jobAbandoned.free === jobBefore.free, JSON.stringify(jobAbandoned));
await page.click('[data-act="station-main"]');
await waitFrames(2);

// 3. Рынок: покупка/продажа
await page.click('[data-act="station-market"]');
await page.waitForSelector('.market-row', T);
const rowCount = await page.locator('.market-row').count();
check('рынок: 17 товаров', rowCount === 17, `строк: ${rowCount}`);
const cashBefore = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  return g.commander.cashHigh * 10000 + g.commander.cashLow;
});
// выберем продовольствие (строка 0) и купим 1
await page.click('.market-row[data-arg="0"]');
await page.click('[data-act="market-buy"]');
await waitFrames(2);
const afterBuy = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  return {
    cash: g.commander.cashHigh * 10000 + g.commander.cashLow,
    cargo0: g.commander.cargo[0],
    free: g.commander.freeCargo,
    msg: g.docked.message,
  };
});
check('покупка груза: деньги списаны, груз принят', afterBuy.cargo0 === 1 && afterBuy.cash < cashBefore && afterBuy.free === 19, JSON.stringify(afterBuy));
await page.click('[data-act="market-sell"]');
await waitFrames(2);
const afterSell = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  return { cargo0: g.commander.cargo[0], free: g.commander.freeCargo, cash: g.commander.cashHigh * 10000 + g.commander.cashLow };
});
check('продажа груза', afterSell.cargo0 === 0 && afterSell.free === 20, JSON.stringify(afterSell));
await page.screenshot({ path: `${shotDir}/03-market.png` });

// 4. Оборудование
await page.click('[data-act="station-main"]');
await waitFrames(2);
await page.click('[data-act="station-equipment"]');
await waitFrames(2);
const eqRows = await page.locator('.market-row').count();
check('магазин оборудования показывает список', eqRows >= 5, `строк: ${eqRows}`);
await page.screenshot({ path: `${shotDir}/04-equipment.png` });
await page.click('[data-act="station-main"]');

// 5. Карта галактики
await page.click('[data-act="overlay-chart"]');
await page.waitForSelector('#chart-canvas', T);
const chartCanvas = await page.locator('#chart-canvas').count();
check('карта галактики открывается', chartCanvas === 1);
const chartData = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  return { systems: g.getGalaxySystems().length, name: g.chart.selectedName, fuel: g.chart.selectedFuel };
});
check('карта: 256 систем, выбрана ближайшая', chartData.systems === 256 && !!chartData.name, JSON.stringify(chartData));
const chartPanelText = await page.textContent('.panel').catch(() => '') ?? '';
check('на карте обозначена красная зона таргонов',
  chartPanelText.includes('зона таргонов') && chartPanelText.includes('Зона людей'),
  chartPanelText.includes('зона таргонов') ? 'легенда зон есть' : 'нет легенды');
const borderInfo = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const border = g.getWarBorder();
  const xs = border.pivots.map((p) => p.x);
  const systems = g.getGalaxySystems();
  const looksHuman = systems.filter((s) => g.systemOwner(s.x, s.y) === 'human').length;
  const looksThargoid = systems.length - looksHuman;
  return {
    pivots: border.pivots.length,
    spread: Math.max(...xs) - Math.min(...xs),
    looksHuman,
    looksThargoid,
    nextBattleTimer: g.war.nextBattleTimer,
  };
});
check('граница зон неровная (ломаная по пограничным системам)',
  borderInfo.pivots >= 4 && borderInfo.spread >= 5
  && borderInfo.looksHuman > 80 && borderInfo.looksThargoid > 80
  && borderInfo.nextBattleTimer > 0,
  JSON.stringify(borderInfo));
// выберем цель подальше: сдвинем курсор
await page.evaluate(() => {
  const g = window.__ELITE__.game;
  g.chart.cursorX = 120; g.chart.cursorY = 150;
  g.selectNearestToCursor();
  g.setTargetFromChart();
  window.__ELITE__.ui.update(true);
});
await page.waitForTimeout(50);
const target = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  return { name: g.targetName, dist: g.targetDistance, can: g.canJumpToTarget() };
});
check('карта: выбор цели и расчёт топлива', !!target.name && target.dist > 0, JSON.stringify(target));
await page.screenshot({ path: `${shotDir}/05-chart.png` });

// 5a. Клик по планетной системе на карте галактики (I) открывает окно с её планетами
const chartClickPoint = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const canvas = document.getElementById('chart-canvas');
  const rect = canvas.getBoundingClientRect();
  const W = canvas.width, H = canvas.height;
  const margin = 26;
  const scale = (Math.min(W, H) - margin * 2) / 256;
  const cur = g.commander.systemSeed;
  const sx = margin + cur[3] * scale;
  const sy = H - margin - cur[1] * scale;
  return { x: rect.left + (sx / W) * rect.width, y: rect.top + (sy / H) * rect.height, name: g.currentName };
});
await page.mouse.click(chartClickPoint.x, chartClickPoint.y);
await page.waitForFunction(() => window.__ELITE__.game.overlay === 'systemPlanets', null, T);
const systemPlanetsGalaxy = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const cards = Array.from(document.querySelectorAll('.planet-card')).map((c) => (c.textContent || '').replace(/\s+/g, ' ').trim());
  const opts = g.getSystemPlanetsWindow();
  return {
    overlay: g.overlay,
    name: g.systemPlanetsName,
    from: g.systemPlanetsFromChart,
    cards: cards.length,
    expected: opts.length,
    names: opts.map((o) => o.name),
    panel: !!document.querySelector('.system-planets-panel'),
    cardsHaveNames: opts.every((o) => cards.some((t) => t.includes(o.name))),
    cardsHaveDesc: cards.every((t) => t.length > 40),
  };
});
check('клик по системе на карте галактики (I) открывает окно с планетами и их описанием',
  systemPlanetsGalaxy.overlay === 'systemPlanets' && systemPlanetsGalaxy.from === 'chart'
  && systemPlanetsGalaxy.panel && systemPlanetsGalaxy.name === chartClickPoint.name
  && systemPlanetsGalaxy.cards === systemPlanetsGalaxy.expected
  && systemPlanetsGalaxy.cards >= 2 && systemPlanetsGalaxy.cards <= 5
  && systemPlanetsGalaxy.cardsHaveNames && systemPlanetsGalaxy.cardsHaveDesc,
  JSON.stringify(systemPlanetsGalaxy));
await page.screenshot({ path: `${shotDir}/05a-system-planets.png` });
await page.keyboard.press('Escape');
await page.waitForFunction(() => window.__ELITE__.game.overlay === 'chart', null, T);
check('окно планет с карты I закрывается обратно на карту галактики', await page.evaluate(() => window.__ELITE__.game.overlay === 'chart'));
await page.keyboard.press('Escape');
await waitFrames(2);

// 5b. То же окно по клику на системе на ближней карте (O)
await page.click('[data-act="overlay-localChart"]');
await page.waitForFunction(() => window.__ELITE__.game.overlay === 'localChart', null, T);
const localClickPoint = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const canvas = document.getElementById('chart-canvas');
  const rect = canvas.getBoundingClientRect();
  const W = canvas.width, H = canvas.height;
  const cur = g.commander.systemSeed;
  const scale = 5.2;
  const ox = W / 2 - cur[3] * scale;
  const oy = H / 2 + cur[1] * scale;
  const sx = ox + cur[3] * scale;
  const sy = oy - cur[1] * scale;
  return { x: rect.left + (sx / W) * rect.width, y: rect.top + (sy / H) * rect.height, name: g.currentName };
});
await page.mouse.click(localClickPoint.x, localClickPoint.y);
await page.waitForFunction(() => window.__ELITE__.game.overlay === 'systemPlanets', null, T);
const systemPlanetsLocal = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const cards = document.querySelectorAll('.planet-card').length;
  const opts = g.getSystemPlanetsWindow();
  return {
    overlay: g.overlay,
    from: g.systemPlanetsFromChart,
    name: g.systemPlanetsName,
    cards,
    expected: opts.length,
    desc: Array.from(document.querySelectorAll('.planet-card .planet-desc')).every((el) => (el.textContent || '').trim().length > 15),
  };
});
check('клик по системе на ближней карте (O) открывает окно с планетами и их описанием',
  systemPlanetsLocal.overlay === 'systemPlanets' && systemPlanetsLocal.from === 'localChart'
  && systemPlanetsLocal.name === localClickPoint.name
  && systemPlanetsLocal.cards === systemPlanetsLocal.expected && systemPlanetsLocal.desc,
  JSON.stringify(systemPlanetsLocal));
await page.keyboard.press('Escape');
await page.waitForFunction(() => window.__ELITE__.game.overlay === 'localChart', null, T);
await page.keyboard.press('Escape');
await waitFrames(2);

// 6. Взлёт
await page.click('[data-act="station-launch"]');
await page.waitForFunction(() => {
  const g = window.__ELITE__.game;
  return g.mode === 'flight' && g.player.tunnelPhase === 0 && !g.player.controlsLocked;
}, null, T);
const flightState = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  return {
    mode: g.mode,
    speed: g.player.flightSpeed,
    objects: g.objects.filter(Boolean).length,
    tunnel: g.player.tunnelPhase,
    station: g.objects[0] ? { x: g.objects[0].pos.x, y: g.objects[0].pos.y, z: g.objects[0].pos.z } : null,
  };
});
check('взлёт из станции: режим полёта', flightState.mode === 'flight', JSON.stringify(flightState));

// 6a. Тестовый триггер: после первого вылета предлагается участие в битве,
// кат-сцена с военным транспортом, бой за планету и возврат обратно.
const battleOffer = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const o = g.battleOffer;
  return o ? {
    key: o.key, name: o.name, title: o.title, text: o.text,
    battleKey: g.war.battle?.key ?? '', origin: g.currentName,
    originSeed: [...g.commander.systemSeed], originPos: { ...g.player.pos },
  } : null;
});
check('после первого вылета предлагается участие в битве',
  !!battleOffer && battleOffer.battleKey === battleOffer.key
  && battleOffer.title.includes('БИТВА ЗА ПЛАНЕТУ')
  && battleOffer.title.includes(battleOffer.name.toUpperCase())
  && battleOffer.text.includes(battleOffer.name),
  JSON.stringify(battleOffer));
const battleOfferDom = await page.textContent('.battle-offer-panel').catch(() => '') ?? '';
check('окно битвы показывает планету и кнопки участия',
  battleOfferDom.includes(battleOffer?.name ?? '@@') && battleOfferDom.includes('Участвовать')
  && battleOfferDom.includes('Отказаться'),
  battleOfferDom.slice(0, 100));
await page.screenshot({ path: `${shotDir}/06a-battle-offer.png` });
const frozenBefore = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  return { frames: g.war.battle.framesLeft, z: g.player.pos.z };
});
await waitFrames(6);
const frozenAfter = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  return { frames: g.war.battle.framesLeft, z: g.player.pos.z };
});
check('пока окно битвы открыто, мир заморожен',
  frozenBefore.frames === frozenAfter.frames && frozenBefore.z === frozenAfter.z,
  JSON.stringify({ frozenBefore, frozenAfter }));

await page.click('[data-act="battle-offer-accept"]');
await page.waitForFunction(() => {
  const g = window.__ELITE__.game;
  return !!g.cutscene && g.cutscene.purpose === 'battleOut' && g.cutscene.stage === 'pickup';
}, null, T);
const cutscenePickup = await page.evaluate(() => {
  const el = window.__ELITE__;
  const g = el.game;
  const t = g.getRenderObjects().find((o) => o.modelId === 24);
  return {
    purpose: g.cutscene.purpose, stage: g.cutscene.stage,
    transport: !!t, faction: t?.faction ?? '', model: t?.model.name ?? '',
    locked: g.player.controlsLocked, caption: document.querySelector('.cutscene-title')?.textContent ?? '',
  };
});
check('кат-сцена: военный транспорт забирает корабль',
  cutscenePickup.transport && cutscenePickup.faction === 'empire'
  && cutscenePickup.model === 'MilitaryTransport' && cutscenePickup.locked
  && cutscenePickup.caption.includes('ПЕРЕБРОСКА'),
  JSON.stringify(cutscenePickup));
await waitFrames(35);
await page.screenshot({ path: `${shotDir}/06a-cutscene-pickup.png` });
await page.waitForFunction(() => {
  const g = window.__ELITE__.game;
  return !!g.cutscene && g.cutscene.stage === 'delivery';
}, null, T);
const arrived = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  return {
    name: g.currentName, seed: [...g.commander.systemSeed], key: g.war.battle?.key ?? '',
    active: g.activeBattleHere(),
    thargoids: g.objects.filter((o) => o && o.faction === 'thargoids').length,
    stage: g.cutscene?.stage ?? '', purpose: g.cutscene?.purpose ?? '',
  };
});
check('кат-сцена переносит корабль в систему битвы',
  arrived.purpose === 'battleOut' && arrived.stage === 'delivery' && arrived.active
  && arrived.name !== battleOffer.origin && arrived.key === battleOffer.key && arrived.thargoids > 0,
  JSON.stringify(arrived));
await waitFrames(25);
await page.screenshot({ path: `${shotDir}/06a-cutscene-delivery.png` });
await page.waitForFunction(() => {
  const g = window.__ELITE__.game;
  return g.cutscene === null && g.mode === 'flight' && !g.player.controlsLocked;
}, null, T);
const inBattle = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  return {
    name: g.currentName, active: g.activeBattleHere(), protectedZone: g.isStationProtected(),
    battleTrip: !!g.battleTrip, frames: g.war.battle?.framesLeft ?? 0,
  };
});
check('после кат-сцены — боевой режим у планеты',
  inBattle.active && inBattle.frames > 0 && inBattle.battleTrip && !inBattle.protectedZone,
  JSON.stringify(inBattle));
const fleetState = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const ships = g.objects.filter((o) => o && o.kind === 'ship');
  const humans = ships.filter((o) => o.battleSide === 'human');
  const caps = humans.filter((o) => o.battleRole === 'capital');
  const fighters = humans.filter((o) => o.battleRole === 'fighter');
  const traders = humans.filter((o) => o.battleRole === 'trader');
  const thargoids = ships.filter((o) => o.faction === 'thargoids');
  const thargCaps = thargoids.filter((o) => o.battleRole === 'capital');
  return {
    humans: humans.length, caps: caps.length, fighters: fighters.length, traders: traders.length,
    thargoids: thargoids.length, thargCaps: thargCaps.length,
    capModel: caps[0]?.modelId ?? 0, fighterModel: fighters[0]?.modelId ?? 0,
    traderModel: traders[0]?.modelId ?? 0, thargCapModel: thargCaps[0]?.modelId ?? 0,
  };
});
check('в битве участвуют эскадры: линкоры, истребители, торговцы и столько же таргонов',
  fleetState.caps >= 2 && fleetState.caps <= 4
  && fleetState.fighters >= 10 && fleetState.fighters <= 15
  && fleetState.traders >= 1 && fleetState.traders <= 5
  && fleetState.capModel === 25 && fleetState.fighterModel === 26 && fleetState.traderModel === 9
  && fleetState.thargCaps >= 2 && fleetState.thargCaps <= 4 && fleetState.thargCapModel === 27
  && Math.abs(fleetState.thargoids - (fleetState.humans + 1)) <= 2,
  JSON.stringify(fleetState));
const tactical = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const sum = g.getBattleTacticalSummary();
  if (!sum) return { ok: false };
  const countLive = (side) => g.objects.filter(
    (o) => o && o.active && !o.exploding && o.kind === 'ship' && o.battleSide === side,
  ).length;
  return {
    ok: true,
    humanTotal: sum.human.total,
    thargTotal: sum.thargoids.total,
    liveHuman: countLive('human'),
    liveTharg: countLive('thargoids'),
    humanRows: sum.human.rows.map((r) => ({ type: r.type, count: r.count, color: r.color })),
    thargRows: sum.thargoids.rows.map((r) => ({ type: r.type, count: r.count, color: r.color })),
    planet: sum.planetName,
  };
});
check('тактический экран боя: стороны, типы, количества и цвета фракций',
  tactical.ok
  && tactical.humanTotal === tactical.liveHuman + 1 && tactical.thargTotal === tactical.liveTharg
  && tactical.humanTotal > 0 && tactical.thargTotal > 0
  && tactical.humanRows.some((r) => r.type === 'Линкор' && r.count >= 1 && r.color === '#7fb8ff')
  && tactical.humanRows.some((r) => r.type === 'Истребитель' && r.count >= 1 && r.color === '#7fb8ff')
  && tactical.humanRows.some((r) => r.type === 'Торговец' && r.count >= 1 && r.color === '#9fe0ff')
  && tactical.humanRows.some((r) => r.type === 'Ваш корабль' && r.count === 1 && r.color === '#9fe0ff')
  && tactical.thargRows.some((r) => r.type === 'Линкор' && r.count >= 1 && r.color === '#a6ff7a')
  && tactical.thargRows.filter((r) => r.type !== 'Линкор').every((r) => r.color === '#a6ff7a' && r.count >= 1)
  && tactical.humanRows.reduce((s, r) => s + r.count, 0) === tactical.humanTotal
  && tactical.thargRows.reduce((s, r) => s + r.count, 0) === tactical.thargTotal,
  JSON.stringify(tactical));
const tacPix = await page.evaluate(() => {
  const c = document.getElementById('hud');
  const ctx = c.getContext('2d');
  const W = c.width, H = c.height;
  const d = ctx.getImageData(0, Math.floor(H * 0.06), Math.min(W, Math.floor(W * 0.36)), Math.floor(H * 0.3)).data;
  let green = 0, blue = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 120) continue;
    const r = d[i], g = d[i + 1], b = d[i + 2];
    if (g > 170 && g > r + 30 && g > b + 30) green++;
    if (b > 170 && b > r + 30 && g > 110) blue++;
  }
  return { green, blue };
});
check('тактический экран отрисован на HUD (синие и зелёные метки)',
  tacPix.green > 100 && tacPix.blue > 100, JSON.stringify(tacPix));
await page.screenshot({ path: `${shotDir}/06a-tactical.png` });
await waitFrames(55);
await page.screenshot({ path: `${shotDir}/06a-battle.png` });
// Завершаем бой: уничтожаем корабли таргонов. Дальше флот сам атакует базу,
// собирает истребители, уходит в гипер, и только затем транспорт увозит игрока.
const hasBase = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  window.__elitePhases = [];
  window.__eliteSawBack = false;
  window.__eliteBaseGone = false;
  const timer = setInterval(() => {
    const ph = g.battleFlow?.phase;
    if (ph && !window.__elitePhases.includes(ph)) window.__elitePhases.push(ph);
    if (g.cutscene && g.cutscene.purpose === 'battleBack') window.__eliteSawBack = true;
    const b = g.objects[0];
    if (b && b.thargoidBase && (b.exploding || b.energy <= 0)) window.__eliteBaseGone = true;
  }, 10);
  for (const o of g.objects) {
    if (o && o.active && !o.exploding && o.kind === 'ship' && o.faction === 'thargoids') {
      g.destroyObject(o.slot, 'laser', false, 'human');
    }
  }
  return !!g.objects[0]?.thargoidBase;
});
if (hasBase) {
  await page.waitForFunction(() => window.__ELITE__.game.battleFlow?.phase === 'base', null, T);
  check('после уничтожения врагов флот атакует таргонскую базу', true);
  await page.screenshot({ path: `${shotDir}/06a-base-attack.png` });
}
// Возврат фиксируем и через наблюдатель: пока идёт медленный скриншот,
// кат-сцена возврата может успеть начаться и закончиться.
await page.waitForFunction(() => {
  const g = window.__ELITE__.game;
  return (g.cutscene && g.cutscene.purpose === 'battleBack') || window.__eliteSawBack === true;
}, null, T);
const battlePhases = await page.evaluate(() => ({
  phases: window.__elitePhases ?? [],
  baseGone: window.__eliteBaseGone === true || !window.__ELITE__.game.objects[0]?.thargoidBase
    || !!window.__ELITE__.game.objects[0]?.exploding || window.__ELITE__.game.objects[0]?.energy <= 0,
  hasBase: false,
}));
check('после боя флот собирает истребители и уходит в гипер, затем транспорт увозит игрока',
  battlePhases.phases.includes('collect') && battlePhases.phases.includes('depart')
  && (!hasBase || (battlePhases.phases.includes('base') && battlePhases.baseGone)),
  JSON.stringify({ ...battlePhases, hasBase }));
const backState = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  return { inCutscene: !!g.cutscene && g.cutscene.purpose === 'battleBack' };
});
if (backState.inCutscene) {
  await waitFrames(40);
  await page.screenshot({ path: `${shotDir}/06a-cutscene-return.png` });
}
await page.waitForFunction(() => {
  const g = window.__ELITE__.game;
  return g.cutscene === null && g.mode === 'flight' && !g.player.controlsLocked;
}, null, T);
const returning = await page.evaluate(() => ({
  purpose: window.__eliteSawBack ? 'battleBack' : '',
  stage: 'done',
  battleEnded: window.__ELITE__.game.war.battle === null,
}));
check('после боя военный транспорт возвращает игрока',
  returning.purpose === 'battleBack' && returning.battleEnded, JSON.stringify(returning));
const returned = await page.evaluate((o) => {
  const g = window.__ELITE__.game;
  return {
    name: g.currentName, seed: [...g.commander.systemSeed], trip: g.battleTrip === null,
    locked: g.player.controlsLocked, station: g.objects[0]?.kind ?? '',
    pos: { ...g.player.pos }, originPos: o.originPos,
  };
}, battleOffer);
// после возвращения корабль снова летит с прежней скоростью, поэтому
// допускаем небольшой сдвиг за кадры между снятием кат-сцены и проверкой
const posBack = Math.hypot(
  returned.pos.x - returned.originPos.x,
  returned.pos.y - returned.originPos.y,
  returned.pos.z - returned.originPos.z,
) < 2;
check('игрок возвращён в исходную систему и на прежнее место',
  returned.name === battleOffer.origin
  && JSON.stringify(returned.seed) === JSON.stringify(battleOffer.originSeed)
  && returned.trip && !returned.locked && returned.station === 'station' && posBack,
  JSON.stringify({ ...returned, posBack }));

const launchZone = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const wasProtected = g.isStationProtected();
  for (let i = 0; i < 50; i++) g.spawnTraffic();
  const spawned = g.objects.filter((o) => o && o.kind !== 'station').length;
  return { wasProtected, spawned };
});
check('на вылете игрок в охранной зоне, враждебный трафик не появляется', launchZone.wasProtected && launchZone.spawned === 0, JSON.stringify(launchZone));
const cruiserState = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const c = g.policeCruiser;
  const st = g.objects[0];
  if (!c || !st) return { ok: false };
  const dx = c.pos.x - st.pos.x, dy = c.pos.y - st.pos.y, dz = c.pos.z - st.pos.z;
  return {
    ok: true, modelId: c.modelId, faction: c.faction, radius: c.radius,
    dist: Math.hypot(dx, dy, dz), stationFaction: st.faction,
    cobraRadius: g.objects[0].model ? 0 : 0,
  };
});
check('полицейский крейсер (модель 23) рядом с имперской станцией',
  cruiserState.ok && cruiserState.modelId === 23 && cruiserState.faction === 'empire'
  && cruiserState.dist > 44 && cruiserState.dist < 52 && cruiserState.radius > 4.5 && cruiserState.radius < 6,
  JSON.stringify(cruiserState));
await page.screenshot({ path: `${shotDir}/06-flight.png` });

// 6c. Тактическая карта системы: мини-карта, астероиды с шахтой, полноэкранная карта и курс
const systemMapState = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const objects = g.getSystemMapObjects();
  const mining = objects.filter((o) => o.kind === 'miningAsteroid');
  const namesOk = mining.every((m) => /^Шахта «.+»$/.test(m.title));
  const resources = new Set(mining.map((m) => m.resource).filter(Boolean));
  const descOk = mining.every((m) => !!m.description && m.description.includes(m.resource));
  const equalSize = mining.length > 0 && g.stationaryObjects.every((o) => Math.abs(o.radius - g.objects[0].radius) < 1e-6);
  return {
    total: objects.length,
    hasStation: objects.some((o) => o.id === 'station' && o.kind === 'station'),
    mining: mining.length,
    stationary: g.stationaryObjects.length,
    nav: g.navTargetId,
    namesOk, descOk, uniqueResources: resources.size, equalSize,
  };
});
check('в системе есть база и 3–6 астероидов с шахтой на карте; у каждой название, ресурс и размер со станцию',
  systemMapState.hasStation && systemMapState.mining === systemMapState.stationary
  && systemMapState.mining >= 3 && systemMapState.mining <= 6
  && systemMapState.namesOk && systemMapState.descOk
  && systemMapState.uniqueResources === systemMapState.mining && systemMapState.equalSize,
  JSON.stringify(systemMapState));
await page.keyboard.press('KeyB');
await waitFrames(3);
const mapOpen = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const panel = document.querySelector('.system-map-panel');
  const canvas = document.getElementById('system-map-canvas');
  const rows = document.querySelectorAll('.system-map-row').length;
  return {
    overlay: g.overlay,
    panel: !!panel,
    canvas: !!canvas,
    rows,
    title: panel ? panel.querySelector('.panel-title')?.textContent ?? '' : '',
  };
});
check('клавиша B разворачивает карту системы на весь экран со списком объектов',
  mapOpen.overlay === 'systemMap' && mapOpen.panel && mapOpen.canvas
  && mapOpen.rows === systemMapState.total && mapOpen.title.includes('КАРТА СИСТЕМЫ'),
  JSON.stringify(mapOpen));
await page.screenshot({ path: `${shotDir}/06c-system-map.png` });
// Планеты системы: 2–5 штук на разных орбитах вокруг солнца, есть в списке карты
const planetsMapState = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const objects = g.getSystemMapObjects();
  const planets = objects.filter((o) => o.kind === 'planet');
  const sun = g.celestial.find((b) => b.kind === 'sun');
  const primary = g.getPrimaryPlanet();
  const orbitDists = planets.map((p) => Math.hypot(p.pos.x - sun.pos.x, p.pos.y - sun.pos.y, p.pos.z - sun.pos.z));
  const distinct = orbitDists.every((d, i) => orbitDists.every((e, j) => i === j || Math.abs(d - e) >= 399.99));
  // Дополнительные планеты — за поясом шахт: минимум втрое дальше (3 × 3000 = 9000) от главной планеты.
  const beyondMines = planets.slice(1).every((p) =>
    Math.hypot(p.pos.x - primary.pos.x, p.pos.y - primary.pos.y, p.pos.z - primary.pos.z) >= 8999.99);
  const rowsText = Array.from(document.querySelectorAll('.system-map-row')).map((r) => r.textContent || '');
  return {
    count: planets.length,
    distinct,
    beyondMines,
    titles: planets.map((p) => p.title),
    expectedTitles: planets.map((_, i) => `${g.currentName} ${i + 1}`),
    rowsHavePlanets: planets.every((p) => rowsText.some((t) => t.includes(p.title))),
  };
});
check('в системе 2–5 планет на разных орбитах за поясом шахт; имена по системе, они есть в списке карты',
  planetsMapState.count >= 2 && planetsMapState.count <= 5 && planetsMapState.distinct
  && planetsMapState.beyondMines
  && JSON.stringify(planetsMapState.titles) === JSON.stringify(planetsMapState.expectedTitles)
  && planetsMapState.rowsHavePlanets,
  JSON.stringify(planetsMapState));
// Выбираем астероид с шахтой в списке и задаём курс (Enter)
const clickedMap = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const row = document.querySelector('.system-map-row[data-arg="mining:0"]');
  if (row) row.click();
  return { selected: window.__ELITE__.ui?.systemMapSelectedId ?? null, nav: g.navTargetId };
});
await waitFrames(2);
const mineInfo = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const m = g.getSelectedMapObject();
  const panel = document.querySelector('.system-map-panel');
  const text = panel ? panel.innerText : '';
  return { title: m?.title ?? '', resource: m?.resource ?? '', hasMineRow: text.includes('Добыча'), hasName: !!m && text.includes(m.title) };
});
check('в панели карты у выбранной шахты показаны название и добываемый ресурс',
  mineInfo.hasMineRow && mineInfo.hasName && !!mineInfo.resource,
  JSON.stringify(mineInfo));
const selectionFrame = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const c = document.getElementById('hud');
  const ctx = c.getContext('2d');
  const img = ctx.getImageData(0, 0, c.width, c.height).data;
  let orange = 0;
  for (let i = 0; i < img.length; i += 4) {
    const r = img[i], gg = img[i + 1], b = img[i + 2], a = img[i + 3];
    if (a > 120 && r > 200 && gg > 110 && gg < 215 && b < 130) orange++;
  }
  return { selected: g.selectedMapObjectId, obj: g.getSelectedMapObject()?.id ?? null, orange };
});
check('выбранный на карте объект показан на экране в рамке',
  selectionFrame.selected === 'mining:0' && selectionFrame.obj === 'mining:0' && selectionFrame.orange > 20,
  JSON.stringify({ ...clickedMap, ...selectionFrame }));
await page.keyboard.press('Enter');
await waitFrames(3);
const courseSet = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const nav = g.getNavTarget();
  return {
    overlay: g.overlay, navTarget: g.navTargetId, navKind: nav ? nav.kind : '', hud: g.hudMessage,
    selected: g.selectedMapObjectId,
  };
});
check('выбор объекта на карте задаёт курс и появляется указатель направления',
  courseSet.overlay === null && courseSet.navTarget === 'mining:0' && courseSet.navKind === 'miningAsteroid'
  && courseSet.selected === 'mining:0' && courseSet.hud.includes('КУРС'),
  JSON.stringify({ ...clickedMap, ...courseSet }));
await page.screenshot({ path: `${shotDir}/06d-system-map-course.png` });
await page.evaluate(() => { const g = window.__ELITE__.game; g.setNavTarget(null); g.setSelectedMapObject(null); });
await waitFrames(2);

// 6c2. Астероид с шахтой: сигнализация столкновения, предложение стыковки,
// автоматическая стыковка, ангар шахты и контракт на перевозку ресурса
const mineSaved = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const ast = g.stationaryObjects[0];
  window.__eliteMineSaved = {
    astPos: { ...ast.pos },
    astBasis: { r: { ...ast.basis.r }, d: { ...ast.basis.d }, f: { ...ast.basis.f } },
    stationPos: { ...g.objects[0].pos },
    celestial: g.celestial.map((c) => ({ ...c, pos: { ...c.pos } })),
    playerPos: { ...g.player.pos },
    playerBasis: { r: { ...g.player.basis.r }, d: { ...g.player.basis.d }, f: { ...g.player.basis.f } },
    flightSpeed: g.player.flightSpeed,
    inputSpeed: g.player.inputSpeed,
    freeCargo: g.commander.freeCargo,
  };
  g.objects.fill(null, 1, 8);
  g.celestial = [];
  g.objects[0].pos = { x: 0, y: 0, z: -1000 };
  g.mineOfferDeclined = 0;
  ast.pos = { x: 0, y: 0, z: 16 };
  ast.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
  g.player.pos = { x: 0, y: 0, z: 0 };
  g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
  g.player.flightSpeed = 16;
  g.player.inputSpeed = 16 << 8;
  g.player.inputYaw = 0;
  g.player.inputPitch = 0;
  g.player.flightYaw = 0;
  g.player.flightPitch = 0;
  return { mineName: ast.customTitle, radius: ast.radius, stationRadius: g.objects[0].radius };
});
await page.waitForFunction(() => {
  const g = window.__ELITE__.game;
  return g.collisionAlarmActive && g.collisionAlarmLabel.includes('ШАХТА');
}, null, T);
const alarmUi = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const c = document.getElementById('hud');
  const ctx = c.getContext('2d');
  const img = ctx.getImageData(0, 0, c.width, Math.floor(c.height * 0.35)).data;
  let red = 0;
  for (let i = 0; i < img.length; i += 4) {
    if (img[i + 3] > 120 && img[i] > 160 && img[i + 1] < 120 && img[i + 2] < 120) red++;
  }
  return { active: g.collisionAlarmActive, label: g.collisionAlarmLabel, red };
});
check('при угрозе столкновения с шахтой срабатывает сигнализация (HUD и баннер)',
  alarmUi.active && alarmUi.label.includes('ШАХТА') && alarmUi.red > 200,
  JSON.stringify({ ...mineSaved, ...alarmUi }));
await page.screenshot({ path: `${shotDir}/06e-collision-alarm.png` });

await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const ast = g.stationaryObjects[0];
  ast.pos = { x: 0, y: 0, z: 5 };
  g.player.pos = { x: 0, y: 0, z: 0 };
  g.player.flightSpeed = 0;
  g.player.inputSpeed = 0;
  g.player.flightYaw = 0;
  g.player.flightPitch = 0;
  g.mineOfferDeclined = null;
  g.mineDockOffer = null;
});
await page.waitForFunction(() => !!window.__ELITE__.game.mineDockOffer, null, T);
const mineOffer = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const panel = document.querySelector('.offer-panel');
  const text = panel ? panel.innerText : '';
  return {
    offer: g.mineDockOffer, panel: !!panel,
    hasAsk: text.includes('СТЫКОВКА С ШАХТОЙ'), hasAccept: !!document.querySelector('[data-act="mine-offer-accept"]'),
  };
});
check('при приближении к астероиду с шахтой он запрашивает согласие на стыковку',
  mineOffer.panel && mineOffer.hasAsk && mineOffer.hasAccept
  && mineOffer.offer.mineName === mineSaved.mineName && mineOffer.offer.resource.length > 0,
  JSON.stringify(mineOffer));
await page.screenshot({ path: `${shotDir}/06f-mine-dock-offer.png` });
await page.click('[data-act="mine-offer-accept"]');
await page.waitForFunction(() => !!window.__ELITE__.game.mineDock, null, T);
const autoDock = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  return { dock: !!g.mineDock, locked: g.player.controlsLocked, mode: g.mode, offer: g.mineDockOffer };
});
check('согласие запускает автоматическую стыковку (управление у компьютера шахты)',
  autoDock.dock && autoDock.locked && autoDock.offer === null, JSON.stringify(autoDock));
await page.waitForFunction(() => window.__ELITE__.game.mode === 'station' && window.__ELITE__.game.dockedMineIndex === 0, null, T);
await waitFrames(2);
const hangar = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const offer = g.getMineDeliveryOffer();
  const info = g.getMineHangarInfo();
  const title = document.querySelector('.panel-title')?.textContent ?? '';
  return {
    mode: g.mode, docked: g.dockedMineIndex, info, title,
    offer: offer ? { resource: offer.resource, tons: offer.tons, reward: offer.reward, destName: offer.destName } : null,
    hasAccept: !!document.querySelector('[data-act="mine-accept-delivery"]'),
  };
});
check('после стыковки игрок попадает в меню ангара шахты с контрактом на перевозку ресурса',
  hangar.mode === 'station' && hangar.docked === 0 && hangar.title.includes('АНГАР ШАХТЫ')
  && !!hangar.offer && hangar.offer.resource === hangar.info.resource && hangar.offer.tons >= 2 && hangar.offer.tons <= 5
  && hangar.offer.reward > 0 && hangar.hasAccept,
  JSON.stringify(hangar));
await page.screenshot({ path: `${shotDir}/06g-mine-hangar.png` });
const cargoBefore = await page.evaluate(() => window.__ELITE__.game.commander.freeCargo);
await page.click('[data-act="mine-accept-delivery"]');
await waitFrames(2);
const contract = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  return {
    id: g.mineDelivery?.id ?? null, tons: g.mineDelivery?.tons ?? 0,
    free: g.commander.freeCargo, hasAbandon: !!document.querySelector('[data-act="mine-abandon-delivery"]'),
  };
});
check('в ангаре шахты можно взять контракт на перевозку добытого ресурса (груз занимает трюм)',
  !!contract.id && contract.tons >= 2 && contract.free === cargoBefore - contract.tons && contract.hasAbandon,
  JSON.stringify({ cargoBefore, ...contract }));
await page.screenshot({ path: `${shotDir}/06h-mine-hangar-contract.png` });
// Выходим из ангара шахты и отменяем контракт; возвращаем сцену как было
await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const saved = window.__eliteMineSaved;
  g.launchFromStation(true);
  const ast = g.stationaryObjects[0];
  ast.pos = saved.astPos;
  ast.basis = saved.astBasis;
  g.objects[0].pos = saved.stationPos;
  g.celestial = saved.celestial;
  g.player.pos = saved.playerPos;
  g.player.basis = saved.playerBasis;
  g.player.flightSpeed = saved.flightSpeed;
  g.player.inputSpeed = saved.inputSpeed;
  g.mineOfferDeclined = 0;
  g.mineDockOffer = null;
  g.mineDock = null;
  g.dockedMineIndex = null;
  g.mineDockOutDir = null;
  delete window.__eliteMineSaved;
});
const launchedFromMine = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const ast = g.stationaryObjects[0];
  const dist = Math.hypot(g.player.pos.x - ast.pos.x, g.player.pos.y - ast.pos.y, g.player.pos.z - ast.pos.z);
  const wasAway = dist > 1;
  if (g.mineDelivery) g.abandonMineDelivery();
  return { mode: g.mode, docked: g.dockedMineIndex, locked: g.player.controlsLocked, wasAway, delivery: g.mineDelivery };
});
check('вылет из ангара шахты возвращает в полёт рядом с астероидом',
  launchedFromMine.mode === 'flight' && launchedFromMine.docked === null
  && !launchedFromMine.locked && launchedFromMine.wasAway && launchedFromMine.delivery === null,
  JSON.stringify(launchedFromMine));
await page.evaluate(() => {
  const g = window.__ELITE__.game;
  g.player.pos = { x: 0, y: 0, z: 0 };
  g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
  g.player.flightSpeed = 0;
  g.player.inputSpeed = 0;
  g.player.flightYaw = 0;
  g.player.flightPitch = 0;
  g.collisionAlarmActive = false;
});
await waitFrames(2);

// 6a2. Крейсер открывает огонь по приблизившемуся игроку (4 лазера по очереди)
await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const c = g.policeCruiser;
  window.__eliteCruiserTest = {
    pos: { ...g.player.pos }, basis: { r: { ...g.player.basis.r }, d: { ...g.player.basis.d }, f: { ...g.player.basis.f } },
    shield: [g.player.frontShield, g.player.rearShield], energy: [...g.player.energy],
  };
  const f = c.basis.f;
  g.player.pos = { x: c.pos.x + f.x * 5.7, y: c.pos.y + f.y * 5.7, z: c.pos.z + f.z * 5.7 };
  g.player.flightSpeed = 0;
  g.player.inputSpeed = 0;
  g.player.frontShield = 160;
  g.player.rearShield = 160;
  g.player.energy = [160, 160, 160, 160];
  g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
});
let maxLaserIdx = 0;
let sawCruiserBeam = false;
for (let i = 0; i < 25; i++) {
  await waitFrames(1);
  const st = await page.evaluate(() => {
    const g = window.__ELITE__.game;
    return {
      idx: g.cruiserLaserIndex,
      beams: g.beams.filter((b) => b.color[2] > 0.9 && b.color[0] < 0.7).length,
      hurt: g.player.frontShield < 160 || g.player.rearShield < 160 || g.player.energy[0] + g.player.energy[1] + g.player.energy[2] + g.player.energy[3] < 640,
      warned: g.messages.some((m) => m.text.includes('КРЕЙСЕР ОТКРЫВАЕТ ОГОНЬ')),
    };
  });
  maxLaserIdx = Math.max(maxLaserIdx, st.idx);
  if (st.beams > 0) sawCruiserBeam = true;
  if (sawCruiserBeam && st.hurt && st.warned) break;
}
const cruiserAggro = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const st = {
    hurt: g.player.frontShield < 160 || g.player.rearShield < 160 || g.player.energy[0] + g.player.energy[1] + g.player.energy[2] + g.player.energy[3] < 640,
    warned: g.messages.some((m) => m.text.includes('КРЕЙСЕР ОТКРЫВАЕТ ОГОНЬ')),
    idx: g.cruiserLaserIndex,
  };
  // возвращаем игрока
  const b = window.__eliteCruiserTest;
  g.player.pos = b.pos;
  g.player.basis = b.basis;
  [g.player.frontShield, g.player.rearShield] = b.shield;
  g.player.energy = b.energy;
  g.player.damageFront = 0;
  g.player.damageRear = 0;
  delete window.__eliteCruiserTest;
  return st;
});
check('крейсер открывает огонь по приблизившемуся игроку',
  cruiserAggro.warned && cruiserAggro.hurt && sawCruiserBeam && maxLaserIdx > 0,
  JSON.stringify({ ...cruiserAggro, sawCruiserBeam, maxLaserIdx }));

// 6a3. Боевой режим: полиция вылетает тройками, после уничтожения тройки — новая;
// при уходе нарушителя за пределы видимости бой прекращается.
const cruiserSquad = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const list = g.objects.filter((o) => o && o.active && !o.exploding && o.modelId === 8 && o.policeTarget === -1);
  return { engaged: g.cruiserEngagedSlot, count: list.length };
});
check('в боевом режиме крейсер выпускает полицию тройкой',
  cruiserSquad.engaged === -1 && cruiserSquad.count === 3, JSON.stringify(cruiserSquad));
const cruiserWave = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const idle = { yaw: 0, pitch: 0, accelerate: 0, brake: 0, fire: false };
  const list = g.objects.filter((o) => o && o.active && !o.exploding && o.modelId === 8 && o.policeTarget === -1);
  for (const o of list) g.destroyObject(o.slot, 'laser', false);
  g.step(idle);
  const fresh = g.objects.filter((o) => o && o.active && !o.exploding && o.modelId === 8 && o.policeTarget === -1);
  return {
    count: fresh.length,
    waveMsg: g.messages.some((m) => m.text.includes('НОВАЯ ТРОЙКА')),
    engaged: g.cruiserEngagedSlot,
  };
});
check('после уничтожения тройки тут же вылетает новая',
  cruiserWave.count === 3 && cruiserWave.waveMsg && cruiserWave.engaged === -1,
  JSON.stringify(cruiserWave));
await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const c = g.policeCruiser;
  window.__eliteBeforeFar = { pos: { ...g.player.pos }, basis: { r: { ...g.player.basis.r }, d: { ...g.player.basis.d }, f: { ...g.player.basis.f } } };
  g.player.pos = { x: c.pos.x + 300, y: c.pos.y, z: c.pos.z };
  g.player.flightSpeed = 0;
  g.player.inputSpeed = 0;
});
await waitFrames(3);
const cruiserDisengage = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const st = {
    engaged: g.cruiserEngagedSlot,
    msg: g.messages.some((m) => m.text.includes('ВНЕ ЗОНЫ ВИДИМОСТИ')),
    squad: g.objects.filter((o) => o && o.active && o.modelId === 8 && o.policeTarget === -1).length,
  };
  const b = window.__eliteBeforeFar;
  g.player.pos = b.pos;
  g.player.basis = b.basis;
  delete window.__eliteBeforeFar;
  return st;
});
check('нарушитель вне зоны видимости — крейсер прекращает огонь и отпускает полицию',
  cruiserDisengage.engaged === null && cruiserDisengage.msg && cruiserDisengage.squad === 0,
  JSON.stringify(cruiserDisengage));

// 6b. Гражданский трафик у станции: прилёт/вылет с анимациями входа/выхода
const stationTraffic = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  g.objects.fill(null, 1, 8);
  const st = g.objects[0];
  const inbound = g.spawnStationTraffic(true);
  const outbound = g.spawnStationTraffic(false);
  const inDist = inbound ? Math.hypot(inbound.pos.x - st.pos.x, inbound.pos.y - st.pos.y, inbound.pos.z - st.pos.z) : 0;
  return {
    inOk: !!inbound && inbound.stationTraffic === 'inbound' && !!inbound.jumpAnim && inbound.jumpAnim.dir === 'in'
      && ['hyper', 'j'].includes(inbound.jumpAnim.kind) && !(inbound.hostility & 4),
    outOk: !!outbound && outbound.stationTraffic === 'outbound' && outbound.trafficStage === 'launch',
    inKind: inbound?.jumpAnim?.kind ?? '',
    inDist,
    inFar: inDist >= 1199 && inDist <= 3001,
  };
});
check('у станции появляется гражданский трафик с анимацией входа/выхода; входящий выходит из прыжка далеко (1200–3000), а не у станции',
  stationTraffic.inOk && stationTraffic.outOk && stationTraffic.inFar, JSON.stringify(stationTraffic));
await waitFrames(4);
await page.screenshot({ path: `${shotDir}/06b-station-traffic.png` });

// 6c. Трафик появляется автоматически по таймеру (богатая система — чаще)
await page.evaluate(() => {
  const g = window.__ELITE__.game;
  g.objects.fill(null, 1, 8);
  g.stationTrafficTimer = 0;
});
await page.waitForFunction(() => window.__ELITE__.game.objects.some((o) => o && o.stationTraffic), null, T);
check('трафик у станции появляется сам по таймеру', await page.evaluate(() =>
  window.__ELITE__.game.objects.some((o) => o && o.stationTraffic)));
await page.evaluate(() => {
  const g = window.__ELITE__.game;
  g.objects.fill(null, 1, 8);
});

// 6d. Боковины моделей: видимость граней по номеру грани, а не по индексу массива faces
await page.evaluate(() => {
  const g = window.__ELITE__.game;
  g.objects.fill(null, 1, 8);
  window.__eliteCelestialBackup = g.celestial;
  window.__eliteStationBackup = g.objects[0];
  window.__eliteCruiserBackup = g.policeCruiser;
  window.__eliteStationaryBackup = g.stationaryObjects;
  g.stationaryObjects = []; // стационарные астероиды не должны попадать в подсчёт треугольников
  g.policeCruiser = null;
  g.celestial = [];
  // Пауза останавливает мир (шаг полёта), но рендер продолжается.
  g.overlay = 'pause';
  g.objects[0] = g.spawnObject(0, 9, {
    pos: { x: 0, y: 0, z: 5 },
    basis: { r: { x: 0, y: 0, z: -1 }, d: { x: 0, y: 1, z: 0 }, f: { x: 1, y: 0, z: 0 } },
    spinRate: 0, speed: 0,
  });
  g.player.pos = { x: 0, y: 0, z: 0 };
  g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
});
await waitFrames(2);
const sideFaces = await page.evaluate(() => {
  const el = window.__ELITE__;
  const g = el.game;
  const o = g.objects[0];
  const model = o.model;
  const b = o.basis;
  const rot = (v) => ({
    x: b.r.x * v.x + b.d.x * v.y + b.f.x * v.z,
    y: b.r.y * v.x + b.d.y * v.y + b.f.y * v.z,
    z: b.r.z * v.x + b.d.z * v.y + b.f.z * v.z,
  });
  let expected = 0;
  let sideVisible = 0;
  for (const f of model.faces) {
    let visible = true;
    if (f.normal) {
      const n = rot(f.normal);
      let cx = 0, cy = 0, cz = 0;
      for (const vi of f.vertices) {
        const w = rot(model.vertices[vi]);
        cx += o.pos.x + w.x; cy += o.pos.y + w.y; cz += o.pos.z + w.z;
      }
      const k = f.vertices.length;
      const toEye = { x: -cx / k, y: -cy / k, z: -cz / k };
      visible = n.x * toEye.x + n.y * toEye.y + n.z * toEye.z > 0;
    }
    if (visible) {
      expected += f.triangles.length;
      if (f.normalIndex === 7 || f.normalIndex === 8) sideVisible++;
    }
  }
  return { triangles: el.gl.stats.triangles, expected, sideVisible };
});
check('боковины модели отрисованы гранями (Cobra, вид сбоку)',
  sideFaces.triangles === sideFaces.expected && sideFaces.expected > 0 && sideFaces.sideVisible === 1,
  JSON.stringify(sideFaces));
await page.evaluate(() => {
  const g = window.__ELITE__.game;
  g.overlay = null;
  g.objects.fill(null, 0, 8);
  if (window.__eliteStationBackup) g.objects[0] = window.__eliteStationBackup;
  g.celestial = window.__eliteCelestialBackup ?? g.celestial;
  g.policeCruiser = window.__eliteCruiserBackup ?? null;
  if (window.__eliteStationaryBackup) g.stationaryObjects = window.__eliteStationaryBackup;
  delete window.__eliteCelestialBackup;
  delete window.__eliteStationBackup;
  delete window.__eliteCruiserBackup;
  delete window.__eliteStationaryBackup;
});
await waitFrames(2);

// 6d2. Полигональная модель (тысячи треугольников) рисуется через статический VBO-путь
const staticPath = await page.evaluate(() => {
  const el = window.__ELITE__;
  const g = el.game;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  el.gl.render(g, dpr);
  const base = { tris: el.gl.stats.triangles, static: el.gl.staticDrawCount };
  const baseModel = g.getPlayerShipObject().model;
  const verts = [], faces = [], normals = [];
  const rings = 40, segs = 50;
  const pt = (r, sidx) => {
    const phi = (r / rings) * Math.PI;
    const th = (sidx % segs) / segs * Math.PI * 2;
    return { x: Math.sin(phi) * Math.cos(th), y: Math.cos(phi) * 0.6, z: Math.sin(phi) * Math.sin(th) * 1.4 };
  };
  for (let r = 0; r < rings; r++) for (let sidx = 0; sidx < segs; sidx++) {
    const a = pt(r, sidx), b = pt(r + 1, sidx), c = pt(r + 1, sidx + 1), d = pt(r, sidx + 1);
    for (const tri of [[a, b, c], [a, c, d]]) {
      const i0 = verts.length;
      verts.push({ ...tri[0] }, { ...tri[1] }, { ...tri[2] });
      const cx = (tri[0].x + tri[1].x + tri[2].x) / 3;
      const cy = (tri[0].y + tri[1].y + tri[2].y) / 3;
      const cz = (tri[0].z + tri[1].z + tri[2].z) / 3;
      const l = Math.hypot(cx, cy, cz) || 1;
      const n = { x: cx / l, y: cy / l, z: cz / l };
      normals.push(n);
      faces.push({
        normalIndex: faces.length, normal: n, triangles: [[i0, i0 + 1, i0 + 2]],
        vertices: [i0, i0 + 1, i0 + 2], explicit: [[i0, i0 + 1, i0 + 2]], twoSided: true,
      });
    }
  }
  const model = {
    ...baseModel, id: 999, title: 'PerfSphere', name: 'PerfSphere',
    vertices: verts, faces, normals, edges: [], vertexCount: verts.length, edgeCount: 0, normalCount: normals.length,
  };
  const ship = g.spawnObject(1, 16, { pos: { x: 0, y: 0, z: 6 }, speed: 0 });
  ship.model = model;
  ship.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
  el.gl.render(g, dpr);
  el.gl.render(g, dpr); // второй кадр: статический VBO уже загружен, в кадре — один draw-вызов
  const after = { tris: el.gl.stats.triangles, static: el.gl.staticDrawCount };
  g.objects[1] = null;
  el.gl.render(g, dpr);
  const cleanup = { static: el.gl.staticDrawCount, tris: el.gl.stats.triangles };
  return { base, after, cleanup, expected: rings * segs * 2 };
});
check('полигональная модель (>1500 треугольников) рисуется статическим VBO-путём',
  staticPath.after.static === 1
  && staticPath.after.tris - staticPath.base.tris === staticPath.expected
  && staticPath.expected === 4000
  && staticPath.cleanup.static === 0
  && staticPath.cleanup.tris === staticPath.base.tris,
  JSON.stringify(staticPath));

// 7. Управление: разгон, рыскание, тангаж
const before = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  return { speed: g.player.flightSpeed, pos: { ...g.player.pos } };
});
await page.keyboard.down('Space');
await waitFrames(30);
await page.keyboard.up('Space');
await page.keyboard.down('ArrowLeft');
await waitFrames(20);
await page.keyboard.up('ArrowLeft');
await page.keyboard.down('ArrowUp');
await waitFrames(15);
await page.keyboard.up('ArrowUp');
await waitFrames(10);
const afterFly = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  return {
    speed: g.player.flightSpeed,
    pos: { ...g.player.pos },
    yaw: g.player.flightYaw,
    fwd: { ...g.player.basis.f },
  };
});
check('разгон увеличивает скорость', afterFly.speed > before.speed, `${before.speed} -> ${afterFly.speed}`);
check('полёт перемещает корабль', Math.hypot(afterFly.pos.x - before.pos.x, afterFly.pos.y - before.pos.y, afterFly.pos.z - before.pos.z) > 0.05);
check('рыскание/тангаж меняют ориентацию', Math.abs(afterFly.fwd.y) > 0.001 || Math.abs(afterFly.fwd.x) > 0.001, `fwd=(${afterFly.fwd.x.toFixed(2)},${afterFly.fwd.y.toFixed(2)},${afterFly.fwd.z.toFixed(2)})`);
await page.screenshot({ path: `${shotDir}/07-flight-maneuver.png` });

// 7a. Эффект движения: частицы пыли летят навстречу и удерживаются вокруг игрока
const fxBefore = await page.evaluate(() => window.__ELITE__.game.player.pos.z);
await waitFrames(3);
const fx = await page.evaluate((z0) => {
  const el = window.__ELITE__;
  const g = el.game;
  const dust = el.scene.dust;
  const eye = g.player.pos;
  const half = 26 + 0.01;
  const inside = dust.every((p) => Math.abs(p.x - eye.x) <= half && Math.abs(p.y - eye.y) <= half && Math.abs(p.z - eye.z) <= half);
  return { count: dust.length, inside, moved: g.player.pos.z !== z0 };
}, fxBefore);
check('частицы пыли созданы и удерживаются вокруг игрока', fx.count > 300 && fx.inside, JSON.stringify(fx));

// 7b. J-двигатель: ускорение по удержанию J, пока в сцене нет кораблей
await page.evaluate(() => {
  const g = window.__ELITE__.game;
  g.objects.fill(null, 1, 8);
  g.objects[0].pos = { x: 0, y: 0, z: -200 };
  g.celestial = g.celestial.map((b) => ({ ...b, pos: { x: 0, y: 500, z: -300 } }));
  g.player.pos = { x: 0, y: 0, z: 0 };
  g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
  g.player.flightSpeed = 0; g.player.inputSpeed = 0;
  g.player.inputYaw = 0; g.player.inputPitch = 0; g.player.flightYaw = 0; g.player.flightPitch = 0;
  g.spawnCounter = 100000;
});
const j0 = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  return { frame: g.frame, z: g.player.pos.z, phase: g.fastSpawnPhase };
});
await page.keyboard.down('KeyJ');
await page.waitForFunction((f) => window.__ELITE__.game.frame > f, j0.frame, T);
const jFx = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  return { jActive: g.player.jActive, fx: g.player.warpFx ? { ...g.player.warpFx } : null };
});
check('вход в J-режим даёт анимацию', jFx.jActive && !!jFx.fx && jFx.fx.kind === 'j' && jFx.fx.dir === 'in', JSON.stringify(jFx));
await page.screenshot({ path: `${shotDir}/07b-jfast.png` });
await page.keyboard.up('KeyJ');
await waitFrames(2);
const j1 = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  return { z: g.player.pos.z, phase: g.fastSpawnPhase, chy: g.fastTravelActive, jActive: g.player.jActive,
    fx: g.player.warpFx ? { ...g.player.warpFx } : null };
});
check('J-двигатель: удержание J даёт рывок на ~32 за кадр', j1.z - j0.z > 20, JSON.stringify({ z0: j0.z, z1: j1.z, phase0: j0.phase, phase1: j1.phase }));
check('выход из J-режима даёт анимацию', j1.jActive === false && !!j1.fx && j1.fx.kind === 'j' && j1.fx.dir === 'out', JSON.stringify(j1.fx));

// J-двигатель блокируется, когда в сцене есть корабль
const jBlocked = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  g.player.pos = { x: 0, y: 0, z: 0 };
  g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
  g.player.flightSpeed = 0; g.player.inputSpeed = 0;
  g.player.inputYaw = 0; g.player.inputPitch = 0; g.player.flightYaw = 0; g.player.flightPitch = 0;
  const ship = g.spawnObject(1, 16, { pos: { x: 0, y: 0, z: 20 }, speed: 0 });
  ship.hostility = 0;
  const z0 = g.player.pos.z;
  g.step({ yaw: 0, pitch: 0, accelerate: 0, brake: 0, fire: false, fastTravel: true });
  const dz = g.player.pos.z - z0;
  const stillThere = !!g.objects[1];
  g.objects.fill(null, 1, 8);
  return { dz, stillThere };
});
check('J-двигатель блокируется кораблём в сцене', jBlocked.dz < 1 && jBlocked.stillThere, JSON.stringify(jBlocked));

// 8. Виды 1-4
await page.keyboard.press('Digit2');
await waitFrames(3);
check('переключение вида (задний)', await page.evaluate(() => window.__ELITE__.game.view === 1));
await page.screenshot({ path: `${shotDir}/08-rear-view.png` });
await page.keyboard.press('Digit1');
await waitFrames(2);

// 8a. Вид из кабины в видах 1-4: непрозрачная металлическая рама, циановые акценты,
// у каждого вида своя геометрия. Снимаем левый/правый/передний виды.
const cockpitViews = [];
for (const [code, view, shot] of [
  ['Digit3', 2, '08c-left-cockpit.png'],
  ['Digit4', 3, '08d-right-cockpit.png'],
  ['Digit1', 0, '08e-front-cockpit.png'],
  ['Digit2', 1, ''],
]) {
  await page.keyboard.press(code);
  await waitFrames(3);
  const state = await page.evaluate(() => {
    const g = window.__ELITE__.game;
    const c = document.getElementById('hud');
    const ctx = c.getContext('2d');
    const W = c.width, H = c.height;
    const corner = Array.from(ctx.getImageData(4, 4, 1, 1).data);
    const img = ctx.getImageData(0, Math.floor(H * 0.08), W, Math.floor(H * 0.9)).data;
    let cyan = 0;
    for (let i = 0; i < img.length; i += 4) {
      if (img[i + 3] > 150 && img[i + 1] > 110 && img[i + 2] > 130 && img[i + 1] > img[i]) cyan++;
    }
    // Хэш области дашборда: у каждого вида своя геометрия приборки.
    const dash = ctx.getImageData(0, Math.floor(H * 0.72), W, Math.floor(H * 0.27)).data;
    let hash = 2166136261;
    for (let i = 0; i < dash.length; i += 41) hash = Math.imul(hash ^ dash[i], 16777619) >>> 0;
    // Приборы встроены в дашборд: в нижней панели есть и яркие шкалы, и тёмный металл.
    let bright = 0;
    for (let i = 0; i < dash.length; i += 4) {
      if (dash[i + 3] > 200 && (dash[i] + dash[i + 1] + dash[i + 2]) > 300) bright++;
    }
    return { view: g.view, corner, cyan, hash, bright };
  });
  cockpitViews.push(state);
  if (shot) await page.screenshot({ path: `${shotDir}/${shot}` });
  check(`кабина в виде ${view + 1}: тёмная рама, циановые акценты, приборы в дашборде`,
    state.view === view && state.corner[3] > 220 && state.corner[0] < 90 && state.corner[1] < 90
    && state.corner[2] < 110 && state.cyan > 20 && state.bright > 300,
    JSON.stringify({ ...state, bright: state.bright }));
}
check('у видов 1–4 разная геометрия кабины и приборной панели',
  new Set(cockpitViews.map((s) => s.hash)).size === 4,
  JSON.stringify(cockpitViews.map((s) => s.hash)));
await page.keyboard.press('Digit1');
await waitFrames(2);

// 8b. Вид от третьего лица (сверху сзади): камера отодвинута, корабль игрока рисуется
const baseTris = await page.evaluate(() => {
  window.__ELITE__.game.setView(0);
  return window.__ELITE__.gl.stats.triangles;
});
await page.keyboard.press('Digit5');
await waitFrames(3);
const thirdPerson = await page.evaluate(() => {
  const el = window.__ELITE__;
  const g = el.game;
  const p = g.player;
  const eye = g.getCameraEye();
  const rel = { x: eye.x - p.pos.x, y: eye.y - p.pos.y, z: eye.z - p.pos.z };
  return {
    view: g.view,
    back: -(rel.x * p.basis.f.x + rel.y * p.basis.f.y + rel.z * p.basis.f.z),
    up: -(rel.x * p.basis.d.x + rel.y * p.basis.d.y + rel.z * p.basis.d.z),
    shipModel: g.getPlayerShipObject().modelId,
    tris: el.gl.stats.triangles,
  };
});
check('вид от третьего лица (клавиша 5): камера сверху сзади, корабль игрока показан',
  thirdPerson.view === 4 && thirdPerson.back > 3 && thirdPerson.up > 1 && thirdPerson.tris > baseTris,
  JSON.stringify({ ...thirdPerson, baseTris }));
const thirdCorner = await page.evaluate(() => {
  const c = document.getElementById('hud');
  return Array.from(c.getContext('2d').getImageData(4, 4, 1, 1).data);
});
const thirdDash = await page.evaluate(() => {
  const c = document.getElementById('hud');
  const ctx = c.getContext('2d');
  const W = c.width, H = c.height;
  const img = ctx.getImageData(0, Math.floor(H * 0.7), W, Math.floor(H * 0.28)).data;
  let lit = 0;
  for (let i = 0; i < img.length; i += 4) {
    if (img[i + 3] > 120 && (img[i] + img[i + 1] + img[i + 2]) > 200) lit++;
  }
  const corner = Array.from(ctx.getImageData(4, 4, 1, 1).data);
  return { corner, lit };
});
check('вид 5 (третье лицо) без рамки кабины — старый HUD с приборами',
  thirdCorner[3] === 0 && thirdDash.lit > 300, JSON.stringify(thirdDash));
await page.screenshot({ path: `${shotDir}/08b-third-person.png` });
// 8b2. Вид 5: луч вылетает из носа в осях корабля, а не из наклонённой камеры;
// HUD-луч, проходящий за корпусом, затирается маской силуэта корпуса.
const beam5 = await page.evaluate(() => {
  const el = window.__ELITE__;
  const g = el.game;
  for (let i = 1; i <= 7; i++) g.objects[i] = null;
  g.player.pos = { x: 0, y: 0, z: 0 };
  g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
  g.player.flightSpeed = 0;
  g.player.inputSpeed = 0;
  g.player.laserHeat = 0;
  g.setView(4);
  g.beams = [];
  g.firePlayerLaser();
  const pulse = g.beams.find((b) => b.kind === 'pulse');
  // Рисуем вражеский луч прямо в центр корабля и проверяем, что корпус его перекрывает.
  g.beams = [{ from: { x: 0, y: 0, z: 8 }, to: { x: 0, y: 0, z: 0 }, age: 0, duration: 7, color: [1, 0.55, 0.2] }];
  el.gl.render(g, Math.min(2, window.devicePixelRatio || 1));
  el.scene.render(g, 0.016);
  const c = document.getElementById('hud');
  const ctx = c.getContext('2d');
  const W = el.scene.W, H = el.scene.H;
  const vb = g.getViewBasis();
  const eye = g.getCameraEye();
  const focal = (H / 2) / Math.tan(24 * Math.PI / 180);
  const proj = (p) => {
    const rel = { x: p.x - eye.x, y: p.y - eye.y, z: p.z - eye.z };
    const z = rel.x * vb.f.x + rel.y * vb.f.y + rel.z * vb.f.z;
    const xc = rel.x * vb.r.x + rel.y * vb.r.y + rel.z * vb.r.z;
    const yc = rel.x * vb.d.x + rel.y * vb.d.y + rel.z * vb.d.z;
    return { x: W / 2 + (focal * xc) / z, y: H / 2 + (focal * yc) / z };
  };
  const dpr = c.width / W;
  const alphaAt = (pt) => ctx.getImageData(Math.round(pt.x * dpr), Math.round(pt.y * dpr), 1, 1).data[3];
  const hullPt = proj({ x: 0, y: 0, z: 0 });
  const beamPt = proj({ x: 0, y: 0, z: 1.5 });
  const maskedHullAlpha = alphaAt(hullPt);
  const visibleBeamAlpha = alphaAt(beamPt);
  g.beams = [];
  return {
    view: g.view,
    from: pulse ? pulse.from : null,
    maskedHullAlpha,
    visibleBeamAlpha,
  };
});
check('вид 5: луч вылетает из носа в осях корабля и не просвечивает через корпус (маска силуэта)',
  beam5.view === 4 && beam5.from
  && Math.abs(beam5.from.x + 0.1) < 1e-6
  && Math.abs(beam5.from.y - 0.045) < 1e-6
  && Math.abs(beam5.from.z - 0.6) < 1e-6
  && beam5.maskedHullAlpha === 0 && beam5.visibleBeamAlpha > 0,
  JSON.stringify(beam5));
await page.keyboard.press('Digit1');
await waitFrames(2);

// 9. Спавн трафика и бой: уводим станцию, чтобы игрок был вне охранной зоны;
// пираты появляются только в анархии, поэтому для теста ставим правительство 0
await page.evaluate(() => {
  const g = window.__ELITE__.game;
  g.objects[0].pos = { x: 0, y: 0, z: -400 };
  g.player.pos = { x: 0, y: 0, z: 0 };
  g.commander.government = 0; // анархия
  for (let i = 1; i <= 7; i++) g.objects[i] = null;
  for (let i = 0; i < 400; i++) {
    g.spawnTraffic();
    if (g.objects.some((o) => o && o.active && o.kind === 'ship')) break;
  }
});
await waitFrames(5);
const spawned = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  return g.objects.filter((o) => o && o.active && o.kind === 'ship').map((o) => ({ id: o.modelId, name: o.model.title, pos: o.pos, hostile: !!(o.hostility & 4) }));
});
check('спавн кораблей работает', spawned.length > 0, `кораблей: ${spawned.length}`);

// 9a2. Пиратская матка: приходит носитель, выпускает рейдеров, уходит в гипер после их уничтожения
const pirateCarrierState = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const idle = { yaw: 0, pitch: 0, accelerate: 0, brake: 0, fire: false };
  for (let i = 1; i <= 7; i++) g.objects[i] = null;
  g.objects[0].pos = { x: 0, y: 0, z: -400 };
  g.jumpExitPos = null;
  g.spawnCounter = 1000000;
  g.player.pos = { x: 0, y: 0, z: 0 };
  g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
  g.player.flightSpeed = 0; g.player.inputSpeed = 0; g.player.inputYaw = 0; g.player.inputPitch = 0;
  g.player.flightYaw = 0; g.player.flightPitch = 0;
  g.player.frontShield = 160; g.player.rearShield = 160; g.player.damageFront = 0; g.player.damageRear = 0;
  g.spawnGroup();
  const carrier = g.objects.find((o) => o && o.pirateCarrier);
  if (!carrier) return { ok: false, reason: 'no carrier' };
  const model = {
    id: carrier.modelId,
    title: carrier.model.title,
    bays: carrier.model.hangarBays ? carrier.model.hangarBays.length : 0,
  };
  const total = carrier.raiderTotal;
  const raiders = new Set();
  for (let i = 0; i < 900; i++) {
    g.player.frontShield = 160; g.player.rearShield = 160;
    g.player.damageFront = 0; g.player.damageRear = 0;
    g.player.dead = false; g.player.deadTimer = 0;
    g.player.pos = { x: carrier.pos.x, y: carrier.pos.y, z: carrier.pos.z - 85 };
    g.step(idle);
    for (const o of g.objects) if (o && o.pirateRaider && o.active && !o.exploding) raiders.add(o.slot);
    if ((carrier.raidersLaunched ?? 0) >= total && raiders.size > 0) break;
  }
  for (const o of g.objects) if (o && o.pirateRaider && !o.exploding) g.destroyObject(o.slot, 'laser', true);
  g.step(idle);
  const jumpOut = !!(carrier.jumpAnim && carrier.jumpAnim.dir === 'out' && carrier.jumpAnim.kind === 'hyper');
  for (let i = 0; i < 60; i++) { g.player.dead = false; g.player.deadTimer = 0; g.step(idle); }
  const gone = !g.objects.some((o) => o && o.pirateCarrier);
  return {
    ok: model.id === 29 && model.title === 'Пиратская матка' && model.bays >= 1
      && total >= 2 && total <= 6 && raiders.size >= 2 && raiders.size <= 6 && raiders.size === total
      && jumpOut && gone,
    model, total, raiders: raiders.size, jumpOut, gone,
  };
});
check('пиратская матка выпускает рейдеров и уходит в гипер, когда они уничтожены',
  pirateCarrierState.ok, JSON.stringify(pirateCarrierState));
await page.evaluate(() => {
  const g = window.__ELITE__.game;
  for (let i = 1; i <= 7; i++) g.objects[i] = null;
  g.explosions = []; g.beams = []; g.fragments = [];
  g.player.pos = { x: 0, y: 0, z: 0 };
  g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
  g.player.dead = false; g.player.deadTimer = 0;
});

// 9b. Бой: корабль в прицеле, лазер и ракета
const combat = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  // очистим слоты и поставим один корабль прямо по курсу
  for (let i = 1; i <= 7; i++) g.objects[i] = null;
  g.player.pos = { x: 0, y: 0, z: 0 };
  g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
  g.view = 0;
  g.player.flightSpeed = 0;
  g.player.inputSpeed = 0;
  g.player.inputYaw = 0;
  g.player.inputPitch = 0;
  g.player.flightYaw = 0;
  g.player.flightPitch = 0;
  const obj = g.spawnObject(1, 16, { pos: { x: 0, y: 0, z: 6 }, speed: 0 });
  obj.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
  obj.hostility |= 4; // враждебен
  const before = obj.energy;
  const aim = g.findAimTarget(30, 0.1);
  return { energy: before, aimSlot: aim ? aim.slot : -1 };
});
check('цель находится в прицеле', combat.aimSlot === 1, JSON.stringify(combat));
// Alt — подписи над кораблями: тип, энергия, капитан
await page.keyboard.down('Alt');
await page.waitForFunction(() => window.__ELITE__.game.labelsVisible === true, null, T);
const labelState = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const o = g.objects[1];
  return { visible: g.labelsVisible, captain: o?.captain ?? '', energy: o?.energy, maxEnergy: o?.maxEnergy, title: o?.model.title, faction: o?.faction };
});
check('Alt показывает подписи кораблей (тип, фракция, энергия, капитан)',
  labelState.visible && !!labelState.captain && labelState.energy !== undefined && !!labelState.title && labelState.faction === 'pirates',
  JSON.stringify(labelState));
await waitFrames(2);
await page.screenshot({ path: `${shotDir}/09a-labels.png` });
await page.keyboard.up('Alt');
await page.waitForFunction(() => window.__ELITE__.game.labelsVisible === false, null, T);
check('отпускание Alt скрывает подписи', await page.evaluate(() => !window.__ELITE__.game.labelsVisible));
await waitFrames(2);
const scanPix = await page.evaluate(() => {
  const c = document.getElementById('hud');
  const ctx = c.getContext('2d');
  const W = c.width, H = c.height;
  const sx = Math.round(W * 0.35), sy = Math.round(H * 0.75);
  const sw = Math.round(W * 0.3), sh = Math.round(H * 0.25);
  const data = ctx.getImageData(sx, sy, sw, sh).data;
  let red = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] > 180 && data[i + 1] < 150 && data[i + 2] < 150 && data[i + 3] > 80) red++;
  }
  return { red };
});
check('сканер отображает метку корабля', scanPix.red > 5, `красных пикселей: ${scanPix.red}`);
// Перед выстрелом возвращаем цель точно по курсу (за время скриншота ИИ успел сместиться)
await page.evaluate(() => {
  const g = window.__ELITE__.game;
  g.player.pos = { x: 0, y: 0, z: 0 };
  g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
  g.player.flightSpeed = 0;
  g.player.inputSpeed = 0;
  g.player.inputYaw = 0;
  g.player.inputPitch = 0;
  g.player.flightYaw = 0;
  g.player.flightPitch = 0;
  g.player.laserHeat = 0;
  const o = g.objects[1];
  if (o) {
    o.pos = { x: 0, y: 0, z: 6 };
    o.speed = 0;
    o.energy = o.maxEnergy;
    o.active = true;
    o.exploding = false;
  }
  g.beams = [];
});
await waitFrames(2);
await page.keyboard.press('KeyA');
await page.waitForFunction(() => {
  const g = window.__ELITE__.game;
  const o = g.objects[1];
  return !o || !o.active || o.energy < o.maxEnergy;
}, null, T);
const afterLaser = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const o = g.objects[1];
  return {
    energy: o ? o.energy : -1, beams: g.beams.length, heat: g.player.laserHeat,
    fragments: g.fragments.length, pulseKind: g.beams.some((b) => b.kind === 'pulse'),
  };
});
check('лазер наносит урон цели', afterLaser.energy < combat.energy || afterLaser.energy > 200, JSON.stringify(afterLaser));
check('попадание импульсного лазера выбивает осколки', afterLaser.fragments > 0 && afterLaser.pulseKind, JSON.stringify(afterLaser));
await page.screenshot({ path: `${shotDir}/09b-combat.png` });

// 9b2. Лучевой лазер (тип 2): непрерывный луч по центру на 2 секунды
const beamLaser = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const idle = { yaw: 0, pitch: 0, accelerate: 0, brake: 0, fire: false };
  g.player.pos = { x: 0, y: 0, z: 0 };
  g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
  g.player.flightSpeed = 0; g.player.inputSpeed = 0; g.player.inputYaw = 0; g.player.inputPitch = 0;
  g.player.flightYaw = 0; g.player.flightPitch = 0; g.player.laserHeat = 0;
  g.playerBeam = null; g.beams = []; g.fragments = [];
  const o = g.spawnObject(1, 16, { pos: { x: 0, y: 0, z: 8 }, speed: 0 });
  o.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: -1 } };
  o.energy = 400; o.maxEnergy = 400; o.hostility |= 4; o.laserTimer = 99999;
  g.commander.lasers[0] = 2;
  g.step({ ...idle, fire: true });
  const beam = g.beams.find((b) => b.kind === 'beam');
  const firstEnergy = o.energy;
  for (let i = 0; i < 26; i++) {
    o.pos = { x: 0, y: 0, z: 8 };
    g.step(idle);
  }
  const res = {
    hasBeam: !!g.playerBeam, kind: beam ? beam.kind : '', duration: beam ? beam.duration : 0,
    side: beam ? beam.side : 9, tickDamage: firstEnergy - o.energy, fragments: g.fragments.length,
    framesLeft: g.playerBeam ? g.playerBeam.framesLeft : 0,
  };
  g.commander.lasers[0] = 1;
  g.playerBeam = null; g.beams = []; g.fragments = [];
  return res;
});
check('лучевой лазер: мощный луч по центру держится 2 секунды и бьёт тиками',
  beamLaser.hasBeam && beamLaser.kind === 'beam' && beamLaser.duration === 120 && beamLaser.side === 0
  && beamLaser.tickDamage > 15 && beamLaser.framesLeft < 120 && beamLaser.framesLeft > 60 && beamLaser.fragments > 0,
  JSON.stringify(beamLaser));

// захват цели и пуск ракеты
const lock = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  for (let i = 1; i <= 7; i++) g.objects[i] = null;
  g.player.flightSpeed = 0;
  g.player.inputSpeed = 0;
  const o = g.spawnObject(1, 13, { pos: { x: 0, y: 0, z: 8 }, speed: 0 });
  o.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
  o.hostility |= 4;
  g.player.aimState = 0;
  return { missiles: g.commander.missiles };
});
await page.keyboard.press('KeyT');
await page.waitForFunction(() => window.__ELITE__.game.player.aimState === 2, null, T);
const lockState = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  return { aim: g.player.aimState, target: g.player.missileTarget };
});
check('захват цели ракеты (T)', lockState.aim === 2 && lockState.target === 1, JSON.stringify(lockState));
await page.keyboard.press('KeyF');
await page.waitForFunction((m) => window.__ELITE__.game.commander.missiles < m, lock.missiles, T);
const afterMissile = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  return { missiles: g.commander.missiles, active: g.objects.filter((o) => o && o.active).length };
});
check('пуск ракеты (F) расходует ракету', afterMissile.missiles === lock.missiles - 1, JSON.stringify(afterMissile));
await waitFrames(12);
await page.screenshot({ path: `${shotDir}/09c-missile.png` });

// 9d. Охранная зона: огонь по мирному кораблю у станции вызывает полицию
const zoneCheck = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  g.objects[0].pos = { x: 0, y: 0, z: -3.75 };
  g.objects[0].hostility = 0;
  g.player.pos = { x: 0, y: 0, z: 0 };
  g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
  g.player.flightSpeed = 0;
  g.player.inputSpeed = 0;
  g.view = 0;
  for (let i = 1; i <= 7; i++) g.objects[i] = null;
  const tr = g.spawnObject(1, 9, { pos: { x: 0, y: 0, z: 6 }, speed: 0 });
  tr.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: -1 } };
  tr.hostility = 0;
  tr.faction = 'trade';
  return { protected: g.isStationProtected() };
});
check('игрок в охранной зоне станции', zoneCheck.protected === true);
await page.keyboard.press('KeyA');
await waitFrames(3);
const policeCount = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const list = g.objects.filter((o) => o && o.active && o.modelId === 8 && o.policeTarget === -1);
  const c = g.policeCruiser;
  const nearCruiser = c ? list.filter((o) => {
    const dx = o.pos.x - c.pos.x, dy = o.pos.y - c.pos.y, dz = o.pos.z - c.pos.z;
    return Math.hypot(dx, dy, dz) < 4;
  }).length : 0;
  return { count: list.length, nearCruiser, hasCruiser: !!c };
});
check('огонь по мирному кораблю у станции вызывает вылет полиции с крейсера',
  policeCount.count > 0 && policeCount.hasCruiser && policeCount.nearCruiser === policeCount.count,
  JSON.stringify(policeCount));
await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const c = g.policeCruiser;
  window.__eliteZonePlayer = { pos: { ...g.player.pos }, basis: { r: { ...g.player.basis.r }, d: { ...g.player.basis.d }, f: { ...g.player.basis.f } } };
  g.player.pos = { x: c.pos.x + 300, y: c.pos.y, z: c.pos.z };
  g.player.flightSpeed = 0;
  g.player.inputSpeed = 0;
});
await waitFrames(3);
await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const b = window.__eliteZonePlayer;
  g.player.pos = b.pos;
  g.player.basis = b.basis;
  delete window.__eliteZonePlayer;
  for (let i = 1; i <= 7; i++) g.objects[i] = null;
  g.player.frontShield = 160;
  g.player.rearShield = 160;
  g.player.energy = [160, 160, 160, 160];
  g.player.damageFront = 0;
  g.player.damageRear = 0;
});

// 10. Статус, пауза
await page.keyboard.press('KeyL');
await page.waitForFunction(() => window.__ELITE__.game.overlay === 'status', null, T);
const statusTitle = await page.textContent('.panel-title').catch(() => '');
check('экран статуса открывается', statusTitle.includes('СТАТУС'), statusTitle?.trim());
const statusText = await page.textContent('.panel').catch(() => '') ?? '';
check('в статусе показаны фракции и отношения',
  statusText.includes('Фракции') && statusText.includes('Галактическая империя') && statusText.includes('Торговая лига') && statusText.includes('Таргоны'),
  statusText.includes('Фракции') ? 'блок «Фракции» есть' : 'нет блока');
await page.screenshot({ path: `${shotDir}/09-status.png` });
await page.keyboard.press('Escape');
await waitFrames(2);
await page.keyboard.press('Escape');
await page.waitForFunction(() => window.__ELITE__.game.overlay === 'pause', null, T);
const pauseTitle = await page.textContent('.panel-title').catch(() => '');
check('пауза открывается по Esc', pauseTitle.includes('ПАУЗА'), pauseTitle?.trim());
await page.screenshot({ path: `${shotDir}/10-pause.png` });
await page.keyboard.press('Escape');
await waitFrames(2);

// 11. Гиперпрыжок: проверим старт и завершение
const jumpPrep = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const cur = g.commander.systemSeed;
  g.commander.fuel = 70;
  // ищем систему в пределах бака
  const systems = g.getGalaxySystems();
  let chosen = null;
  for (const s of systems) {
    const dx = s.x - cur[3], dy = s.y - cur[1];
    const cost = 4 * Math.floor(Math.sqrt(dx * dx + Math.floor(dy / 2) * Math.floor(dy / 2)));
    if (cost > 0 && cost <= 60) { chosen = s; break; }
  }
  if (chosen) {
    g.targetSeed = chosen.seed;
    g.targetName = chosen.name;
    g.targetDistance = 0;
  }
  const can = g.canJumpToTarget();
  if (can.ok) g.startJump();
  return { can, frames: g.player.jumpFrames, chosen: chosen?.name };
});
check('гиперпрыжок запускается', jumpPrep.frames > 0, JSON.stringify(jumpPrep));
await waitFrames(20);
await page.screenshot({ path: `${shotDir}/11-jump.png` });
const preJumpName = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  g.player.jumpFrames = 1;
  return g.currentName;
});
await page.waitForFunction((prev) => {
  const g = window.__ELITE__.game;
  return g.player.jumpFrames === 0 && g.currentName !== prev;
}, preJumpName, T);
const afterJump = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  return { name: g.currentName, sys: g.currentSystem.name, mode: g.mode, frames: g.player.jumpFrames };
});
check('гиперпрыжок завершается прибытием', afterJump.frames === 0 && afterJump.mode === 'flight', JSON.stringify(afterJump));
const jumpArrival = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const st = g.objects[0];
  const p = g.player;
  const dx = p.pos.x - st.pos.x, dy = p.pos.y - st.pos.y, dz = p.pos.z - st.pos.z;
  const dist = Math.hypot(dx, dy, dz);
  const planet = g.celestial.find((b) => b.kind === 'planet');
  const planetDist = planet
    ? Math.hypot(p.pos.x - planet.pos.x, p.pos.y - planet.pos.y, p.pos.z - planet.pos.z)
    : 0;
  const fl = Math.hypot(dx, dy, dz) || 1;
  const facing = (p.basis.f.x * (-dx) + p.basis.f.y * (-dy) + p.basis.f.z * (-dz)) / fl;
  return {
    dist, planetDist, facing, protected: g.isStationProtected(), mining: g.stationaryObjects.length,
    hasStation: g.getSystemMapObjects().some((o) => o.id === 'station'),
  };
});
check('после гиперпрыжка корабль далеко от планеты (1200–3000), носом к базе, вокруг 3–6 астероидов с шахтой',
  jumpArrival.planetDist >= 1199 && jumpArrival.planetDist <= 3001 && jumpArrival.dist > 1000
  && jumpArrival.facing > 0.95 && !jumpArrival.protected
  && jumpArrival.mining >= 3 && jumpArrival.mining <= 6 && jumpArrival.hasStation,
  JSON.stringify(jumpArrival));
await page.screenshot({ path: `${shotDir}/12-after-jump.png` });

// 11a. Дополнительное окно выбора планеты в системе-цели гиперпрыжка
const jumpWindowPrep = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  g.battleOffer = null;
  g.overlay = null;
  g.commander.fuel = 70;
  const systems = g.getGalaxySystems();
  const cur = g.commander.systemSeed;
  let chosen = null;
  for (const s of systems) {
    const dx = s.x - cur[3], dy = Math.floor((s.y - cur[1]) / 2);
    const cost = 4 * Math.floor(Math.sqrt(dx * dx + dy * dy));
    if (cost > 0 && cost <= 40) { chosen = s; break; }
  }
  const raw = chosen.name;
  const pretty = raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
  g.targetSeed = [...chosen.seed];
  g.targetName = pretty;
  g.targetDistance = 0;
  return { target: pretty, fuel: g.commander.fuel };
});
await page.keyboard.press('KeyI');
await page.waitForFunction(() => window.__ELITE__.game.overlay === 'chart', null, T);
await page.keyboard.press('KeyH');
await page.waitForFunction(() => window.__ELITE__.game.overlay === 'jumpPlanet', null, T);
const jumpPlanetUi = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const opts = g.getJumpPlanetOptions();
  const rows = Array.from(document.querySelectorAll('.jump-planet-row')).map((r) => ({
    arg: r.getAttribute('data-arg'),
    text: (r.textContent || '').replace(/\s+/g, ' ').trim(),
  }));
  return {
    overlay: g.overlay,
    target: g.targetName,
    options: opts.map((o) => o.name),
    expected: opts.map((_, i) => `${g.targetName} ${i + 1}`),
    rows: rows.length,
    panel: !!document.querySelector('.jump-planet-panel'),
    title: document.querySelector('.jump-planet-panel .panel-title')?.textContent ?? '',
  };
});
check('окно выбора планеты показывает планеты системы-цели (имена по системе)',
  jumpPlanetUi.overlay === 'jumpPlanet' && jumpPlanetUi.panel
  && jumpPlanetUi.rows >= 2 && jumpPlanetUi.rows <= 5
  && JSON.stringify(jumpPlanetUi.options) === JSON.stringify(jumpPlanetUi.expected)
  && jumpPlanetUi.title.includes('ВЫБЕРИТЕ ПЛАНЕТУ'),
  JSON.stringify(jumpPlanetUi));
await page.screenshot({ path: `${shotDir}/11a-jump-planet.png` });
await page.click('.jump-planet-row[data-arg="1"]');
await page.waitForFunction(() => window.__ELITE__.game.jumpSelectIndex === 1, null, T);
const jumpPlanetChosen = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const row = document.querySelector('.jump-planet-row[data-arg="1"]');
  return { index: g.jumpSelectIndex, selectedClass: !!row && row.classList.contains('selected'), target: g.targetName };
});
check('планета в окне выбирается (вторая планета — не главная)',
  jumpPlanetChosen.index === 1 && jumpPlanetChosen.selectedClass, JSON.stringify(jumpPlanetChosen));
await page.keyboard.press('Enter');
await page.waitForFunction(() => window.__ELITE__.game.player.jumpFrames > 0, null, T);
const jumpPlanetStarted = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  return { overlay: g.overlay, frames: g.player.jumpFrames, planetIndex: g.player.jumpPlanetIndex, target: g.targetName };
});
check('подтверждение в окне запускает гиперпрыжок к выбранной планете',
  jumpPlanetStarted.overlay === null && jumpPlanetStarted.frames > 0
  && jumpPlanetStarted.planetIndex === 1, JSON.stringify(jumpPlanetStarted));
const preChosenJump = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  g.player.jumpFrames = 1;
  return { name: g.currentName, target: g.targetName };
});
await page.waitForFunction((prev) => {
  const g = window.__ELITE__.game;
  return g.player.jumpFrames === 0 && g.currentName === prev.target && g.currentName !== prev.name;
}, preChosenJump, T);
const chosenArrival = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const p = g.player;
  const chosen = g.getPlanets()[1];
  const primary = g.getPrimaryPlanet();
  const st = g.objects[0];
  const dChosen = Math.hypot(p.pos.x - chosen.pos.x, p.pos.y - chosen.pos.y, p.pos.z - chosen.pos.z);
  const dPrimary = Math.hypot(p.pos.x - primary.pos.x, p.pos.y - primary.pos.y, p.pos.z - primary.pos.z);
  const dx = p.pos.x - st.pos.x, dy = p.pos.y - st.pos.y, dz = p.pos.z - st.pos.z;
  const dist = Math.hypot(dx, dy, dz) || 1;
  const facing = (p.basis.f.x * (-dx) + p.basis.f.y * (-dy) + p.basis.f.z * (-dz)) / dist;
  return { name: g.currentName, dChosen, dPrimary, facing, planetIndex: g.player.jumpPlanetIndex };
});
check('после прыжка корабль выходит у выбранной планеты (1200–3000), а не у главной',
  chosenArrival.dChosen >= 1199 && chosenArrival.dChosen <= 3001
  && chosenArrival.dPrimary > 6000 && chosenArrival.facing > 0.95,
  JSON.stringify(chosenArrival));
await page.screenshot({ path: `${shotDir}/11b-after-chosen-jump.png` });

// 11b. Стыковка
const dockPrep = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const st = g.objects[0];
  if (st) { st.pos = { x: 0, y: 0, z: -3.75 }; }
  g.dockWithStation();
  return { tunnel: g.player.tunnelPhase };
});
check('посадка запускает туннель', dockPrep.tunnel === 2);
await page.waitForFunction(() => window.__ELITE__.game.mode === 'station', null, T);
const docked = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  return { mode: g.mode, tunnel: g.player.tunnelPhase };
});
check('после туннеля — станция', docked.mode === 'station', JSON.stringify(docked));
// Переносим игрока на станцию в приграничной к зоне таргонов системе:
// только там предлагается миссия 1 (беженцы).
const borderOffer = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  const border = g.getWarBorder();
  const sys = g.getGalaxySystems().find(
    (s) => Math.abs(s.x - border.borderXAt(s.y)) <= 26 && g.systemOwner(s.x, s.y) === 'human',
  );
  if (!sys) return { ok: false };
  g.mode = 'flight';
  g.overlay = null;
  g.player.tunnelPhase = 0;
  g.player.controlsLocked = false;
  g.player.jumpFrames = 0;
  g.player.jumpTarget = [...sys.seed];
  g.completeJump();
  if (g.battleOffer) g.battleOffer = null;
  const st = g.objects[0];
  if (st) st.pos = { x: 0, y: 0, z: -3.75 };
  g.dockWithStation();
  return { ok: true, border: g.isCurrentBorderSystem(), name: g.currentName };
});
check('перенос в приграничную систему для миссии 1', borderOffer.ok && borderOffer.border, JSON.stringify(borderOffer));
await page.waitForFunction(() => window.__ELITE__.game.mode === 'station' && !!window.__ELITE__.game.pendingOffer, null, T);
const borderStation = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  return { border: g.isCurrentBorderSystem(), offer: g.pendingOffer ? g.pendingOffer.id : null };
});
check('в приграничной системе станция предлагает миссию 1 (беженцы)',
  borderStation.border && borderStation.offer === 'mission1', JSON.stringify(borderStation));
const offer2 = await page.textContent('.offer-panel .panel-title').catch(() => '');
check('окно предложения миссии 1 на приграничной станции', offer2.includes('БЕЖЕНЦЫ'), offer2?.trim());
if (offer2.includes('БЕЖЕНЦЫ')) {
  await page.click('[data-act="offer-decline"]');
  await waitFrames(2);
}
check('отказ от миссии закрывает окно', await page.evaluate(() => window.__ELITE__.game.pendingOffer === null));
await page.evaluate(() => { window.__ELITE__.game.considerStationOffers(); });
await waitFrames(2);
await page.click('[data-act="offer-accept"]');
await waitFrames(2);
const missionState = await page.evaluate(() => {
  const g = window.__ELITE__.game;
  return {
    mission1: g.commander.mission1,
    cargoBit: !!(g.commander.missionFlags & 0x20),
    free: g.commander.freeCargo,
    dest: g.missionDestName,
  };
});
check('приём миссии 1: трюм занят беженцами', missionState.mission1 === 1 && missionState.cargoBit && missionState.free === 0 && missionState.dest.length > 0, JSON.stringify(missionState));
const missionBox = await page.textContent('.mission-box').catch(() => '');
check('сводка заданий показывает беженцев', missionBox.includes('Беженцы на борту'), missionBox?.trim().slice(0, 90));
await page.screenshot({ path: `${shotDir}/13-docked.png` });

// 11c. Отдельная страница-каталог всех моделей (objects.html)
const catalogUrl = new URL('objects.html', url).href;
const catalogPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
catalogPage.setDefaultTimeout(30000);
catalogPage.on('console', (msg) => { if (msg.type() === 'error') errors.push('catalog console: ' + msg.text()); });
catalogPage.on('pageerror', (err) => errors.push('catalog pageerror: ' + err.message));
catalogPage.on('response', (res) => { if (res.status() >= 400) errors.push(`catalog http ${res.status()} ${res.url()}`); });
await catalogPage.goto(catalogUrl, { waitUntil: 'networkidle' });
await catalogPage.waitForSelector('.cat-item');
const catalogSingle = await catalogPage.evaluate(() => {
  const c = document.getElementById('cat-canvas');
  const ctx = c.getContext('2d');
  const data = ctx.getImageData(0, 0, c.width, c.height).data;
  let lit = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] + data[i + 1] + data[i + 2] > 150) lit++;
  }
  const dims = Array.from(document.querySelectorAll('.cat-dim-main')).map((d) => d.textContent.replace(/\s+/g, ' ').trim());
  return {
    items: document.querySelectorAll('.cat-item').length,
    title: document.querySelector('.cat-card h2')?.textContent?.trim() ?? '',
    groups: Array.from(document.querySelectorAll('.cat-group-title')).map((g) => g.textContent.replace(/\s+/g, ' ').trim()),
    dims,
    lit,
    canvasW: c.width,
    canvasH: c.height,
  };
});
check('каталог: отдельная страница со всеми 61 моделями и габаритами (по одной)',
  catalogSingle.items === 61 && catalogSingle.title === 'Торговая Cobra Mk III'
  && catalogSingle.groups.some((g) => g.startsWith('Корабли Elite 3'))
  && catalogSingle.groups.some((g) => g.startsWith('Корабли Elite Dangerous'))
  && catalogSingle.dims.length === 3
  && catalogSingle.dims[0].includes('0.508') && catalogSingle.dims[1].includes('1.00') && catalogSingle.dims[2].includes('0.195')
  && catalogSingle.lit > 500 && catalogSingle.canvasW > 100 && catalogSingle.canvasH > 100,
  JSON.stringify(catalogSingle));
await catalogPage.screenshot({ path: `${shotDir}/14-catalog-single.png` });
await catalogPage.click('.cat-item[data-entry-id="58"]');
await catalogPage.waitForFunction(() => document.querySelector('.cat-card h2')?.textContent?.trim() === 'Anaconda');
const catalogAnaconda = await catalogPage.evaluate(() => ({
  title: document.querySelector('.cat-card h2')?.textContent?.trim() ?? '',
  dims: Array.from(document.querySelectorAll('.cat-dim-main')).map((d) => d.textContent.replace(/\s+/g, ' ').trim()),
  edBlock: document.querySelector('.cat-card')?.textContent?.includes('Elite Dangerous · справочно') ?? false,
  manufacturer: document.querySelector('.cat-card')?.textContent?.includes('Faulcon DeLacy') ?? false,
}));
check('каталог: выбор корабля (Anaconda) показывает размеры и справочные характеристики',
  catalogAnaconda.title === 'Anaconda' && catalogAnaconda.dims.length === 3
  && catalogAnaconda.dims[0].includes('2.55') && catalogAnaconda.edBlock && catalogAnaconda.manufacturer,
  JSON.stringify(catalogAnaconda));
await catalogPage.fill('#cat-search', 'Anaconda');
await catalogPage.waitForFunction(() => document.querySelectorAll('.cat-item').length === 1);
const catalogSearch = await catalogPage.evaluate(() => ({
  count: document.querySelectorAll('.cat-item').length,
  title: document.querySelector('.cat-item .cat-item-title')?.textContent?.trim() ?? '',
}));
check('каталог: поиск фильтрует список моделей', catalogSearch.count === 1 && catalogSearch.title === 'Anaconda', JSON.stringify(catalogSearch));
await catalogPage.fill('#cat-search', '');
await catalogPage.click('#tab-all');
await catalogPage.waitForFunction(() => document.getElementById('catalog-root')?.classList.contains('mode-all'));
await catalogPage.waitForTimeout(150);
const catalogAll = await catalogPage.evaluate(() => {
  const c = document.getElementById('cat-canvas');
  const ctx = c.getContext('2d');
  const data = ctx.getImageData(0, 0, c.width, c.height).data;
  let lit = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] + data[i + 1] + data[i + 2] > 150) lit++;
  }
  const rows = Array.from(document.querySelectorAll('.cat-all-item')).map((r) => r.textContent.replace(/\s+/g, ' ').trim());
  return {
    mode: document.getElementById('catalog-root')?.className ?? '',
    legend: rows.length,
    first: rows[0] ?? '',
    last: rows[rows.length - 1] ?? '',
    lit,
  };
});
check('каталог: режим «Все вместе» показывает все модели в одном масштабе с нумерацией по размеру',
  catalogAll.mode.includes('mode-all') && catalogAll.legend === 61 && catalogAll.lit > 500
  && catalogAll.first.startsWith('1 Линейный корабль') && catalogAll.last.startsWith('61 Грузовой контейнер'),
  JSON.stringify(catalogAll));
await catalogPage.screenshot({ path: `${shotDir}/14-catalog-all.png` });
await catalogPage.click('.cat-all-item[data-entry-id="25"]');
await catalogPage.waitForFunction(() => document.querySelector('.cat-card h2')?.textContent?.trim() === 'Линейный корабль');
const catalogFromAll = await catalogPage.evaluate(() => ({
  mode: document.getElementById('catalog-root')?.className ?? '',
  title: document.querySelector('.cat-card h2')?.textContent?.trim() ?? '',
}));
check('каталог: клик по модели на общем стенде открывает её отдельно',
  catalogFromAll.mode.includes('mode-single') && catalogFromAll.title === 'Линейный корабль',
  JSON.stringify(catalogFromAll));
await catalogPage.close();

// 11d. Редактор моделей (editor.html): импорт OBJ/STL, точки-сопла, характеристики, сохранение, выбор корабля
const editorCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const edPage = await editorCtx.newPage();
edPage.setDefaultTimeout(60000);
edPage.on('console', (msg) => { if (msg.type() === 'error') errors.push('editor console: ' + msg.text()); });
edPage.on('pageerror', (err) => errors.push('editor pageerror: ' + err.message));
edPage.on('response', (res) => { if (res.status() >= 400) errors.push(`editor http ${res.status()} ${res.url()}`); });
await edPage.goto(new URL('editor.html', url).href, { waitUntil: 'networkidle' });
await edPage.waitForSelector('#ed-canvas');
const objCube = [
  'v -1 -1 1', 'v 1 -1 1', 'v 1 1 1', 'v -1 1 1',
  'v -1 -1 -1', 'v 1 -1 -1', 'v 1 1 -1', 'v -1 1 -1',
  'f 1 2 3 4', 'f 5 8 7 6', 'f 1 5 6 2', 'f 2 6 7 3', 'f 3 7 8 4', 'f 4 8 5 1', '',
].join('\n');
await edPage.setInputFiles('#ed-file', { name: 'testcube.obj', mimeType: 'text/plain', buffer: Buffer.from(objCube) });
await edPage.waitForFunction(() => window.__EDITOR__?.editing);
const edLoaded = await edPage.evaluate(() => {
  const e = window.__EDITOR__.editing;
  return {
    id: e.id, title: e.title, verts: e.vertices.length, faces: e.faces.length,
    dims: document.getElementById('ed-stats')?.textContent?.includes('Длина (Z)') ?? false,
    formVisible: !document.getElementById('ed-form-wrap')?.classList.contains('ed-form-hidden'),
    radius: Number(document.getElementById('ed-radius')?.value),
  };
});
check('редактор: импорт OBJ строит модель с вершинами, гранями и габаритами',
  edLoaded.id >= 1000 && edLoaded.verts === 8 && edLoaded.faces === 12
  && edLoaded.dims && edLoaded.formVisible && edLoaded.radius > 0,
  JSON.stringify(edLoaded));
await edPage.waitForTimeout(200);
const edPreview = await edPage.evaluate(() => {
  const c = document.getElementById('ed-preview-canvas');
  const r = c.getBoundingClientRect();
  const wrap = document.getElementById('ed-canvas-wrap').getBoundingClientRect();
  const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let lit = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] + data[i + 1] + data[i + 2] > 260) lit++;
  }
  return {
    w: c.width, h: c.height, lit,
    title: document.querySelector('.ed-preview-title')?.textContent ?? '',
    inTopLeft: r.left - wrap.left < 40 && r.top - wrap.top < 40,
    aspect: r.width / Math.max(1, r.height),
  };
});
check('редактор: мини-окно «Вид 5 · в игре» в левом верхнем углу показывает модель',
  edPreview.w > 100 && edPreview.h > 60 && edPreview.lit > 40
  && edPreview.title.includes('ВИД 5') && edPreview.inTopLeft
  && edPreview.aspect > 1.5 && edPreview.aspect < 2.0,
  JSON.stringify(edPreview));
await edPage.screenshot({ path: `${shotDir}/15-editor.png` });
// Ставим сопло кликом по модели (режим точек) и добавляем турель программно через API.
await edPage.uncheck('#ed-autorotate');
await edPage.click('#ed-mode-marker');
await edPage.selectOption('#ed-marker-type', 'exhaust');
const edCanvasBox = await edPage.locator('#ed-canvas').boundingBox();
await edPage.mouse.click(edCanvasBox.x + edCanvasBox.width / 2, edCanvasBox.y + edCanvasBox.height / 2);
await edPage.waitForFunction(() => (window.__EDITOR__.editing?.exhausts?.length ?? 0) >= 1);
const edExhaust = await edPage.evaluate(() => {
  const e = window.__EDITOR__.editing.exhausts[0];
  return { count: window.__EDITOR__.editing.exhausts.length, pos: e.pos, dir: e.dir, rows: document.querySelectorAll('[data-kind="exhaust"]').length };
});
check('редактор: клик в режиме точек ставит сопло на поверхность модели',
  edExhaust.count === 1 && edExhaust.rows === 1
  && Number.isFinite(edExhaust.pos.x) && Number.isFinite(edExhaust.dir.x),
  JSON.stringify(edExhaust));
// Принудительная перерисовка вьюпорта (rAF в фоновой вкладке может тормозиться).
await edPage.evaluate(() => window.__EDITOR__.forceRender());
const edSphere = await edPage.evaluate(([cx, cy]) => {
  const c = document.getElementById('ed-canvas');
  const ctx = c.getContext('2d');
  const dpr = c.width / c.getBoundingClientRect().width;
  const px = Math.round(cx * dpr), py = Math.round(cy * dpr);
  const R = Math.round(14 * dpr);
  const d = ctx.getImageData(px - R, py - R, R * 2, R * 2).data;
  let warm = 0, highlight = 0, maxSum = 0;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2], a = d[i + 3];
    if (a < 200) continue;
    // Тёплый оранжевый корпус сферы и почти белый блик в её верхней части.
    if (r > 200 && r > g + 15 && b < 200) warm++;
    if (r > 235 && g > 195 && b > 140) highlight++;
    maxSum = Math.max(maxSum, r + g + b);
  }
  return { warm, highlight, maxSum };
}, [edCanvasBox.width / 2, edCanvasBox.height / 2]);
check('редактор: установка сопла рисуется маленькой сферой (объёмный маркер с бликом)',
  edSphere.warm >= 40 && edSphere.highlight >= 1 && edSphere.maxSum >= 600,
  JSON.stringify(edSphere));
await edPage.screenshot({ path: `${shotDir}/16-editor-exhaust-sphere.png` });
// Характеристики: заполняем и сохраняем
await edPage.fill('#ed-title', 'Test Cube');
await edPage.fill('#ed-name', 'TestCube');
await edPage.fill('#ed-desc', 'Корабль из теста e2e');
await edPage.selectOption('#ed-faction', 'empire');
await edPage.selectOption('#ed-role', 'combat');
await edPage.fill('#ed-speed', '33');
await edPage.fill('#ed-energy', '150');
await edPage.fill('#ed-collision', '0.75');
await edPage.click('#ed-save');
await edPage.waitForFunction(() => document.getElementById('ed-status')?.textContent?.includes('Сохранено'));
const edSaved = await edPage.evaluate(() => {
  const e = window.__EDITOR__.editing;
  return {
    status: document.getElementById('ed-status')?.textContent ?? '',
    title: e.title, faction: e.custom.faction, role: e.custom.role,
    speed: e.maxSpeed, energy: e.maxEnergy, collision: e.collision,
    models: Array.from(document.querySelectorAll('.ed-model-item')).map((x) => x.textContent.replace(/\s+/g, ' ').trim()),
  };
});
check('редактор: характеристики и точки сохраняются в модель и список «Мои модели»',
  edSaved.title === 'Test Cube' && edSaved.faction === 'empire' && edSaved.role === 'combat'
  && edSaved.speed === 33 && edSaved.energy === 150 && edSaved.collision === 192
  && edSaved.models.some((t) => t.includes('Test Cube')),
  JSON.stringify(edSaved));
// Ориентация модели: верх/нос (модель «стоит на попа» → выпрямляем)
const boxObj = [
  'v 0 -1 -2', 'v 6 -1 -2', 'v 6 1 -2', 'v 0 1 -2',
  'v 0 -1 0', 'v 6 -1 0', 'v 6 1 0', 'v 0 1 0',
  'f 5 6 7 8', 'f 1 4 3 2', 'f 1 5 8 4', 'f 2 3 7 6', 'f 4 8 7 3', 'f 1 2 6 5', '',
].join('\n');
await edPage.selectOption('#ed-orientation', 'identity');
await edPage.setInputFiles('#ed-file', { name: 'box.obj', mimeType: 'text/plain', buffer: Buffer.from(boxObj) });
await edPage.waitForFunction(() => window.__EDITOR__?.editing?.title === 'box');
const orientBefore = await edPage.evaluate(() => {
  const e = window.__EDITOR__.editing;
  const xs = e.vertices.map((v) => v.x), ys = e.vertices.map((v) => v.y), zs = e.vertices.map((v) => v.z);
  const ext = (a) => Math.max(...a) - Math.min(...a);
  return { w: ext(xs), h: ext(ys), l: ext(zs), hasPanel: !!document.getElementById('ed-up-axis'), badge: !!document.querySelector('.ed-up-badge') };
});
await edPage.selectOption('#ed-up-axis', '+Z');
await edPage.selectOption('#ed-fwd-axis', '+X');
await edPage.click('#ed-apply-orient');
await edPage.waitForFunction(() => document.getElementById('ed-status')?.textContent?.includes('Ориентация применена'));
const orientAfter = await edPage.evaluate(() => {
  const e = window.__EDITOR__.editing;
  const xs = e.vertices.map((v) => v.x), ys = e.vertices.map((v) => v.y), zs = e.vertices.map((v) => v.z);
  const ext = (a) => Math.max(...a) - Math.min(...a);
  return {
    w: ext(xs), h: ext(ys), l: ext(zs),
    status: document.getElementById('ed-status')?.textContent ?? '',
    up: document.getElementById('ed-up-axis')?.value, fwd: document.getElementById('ed-fwd-axis')?.value,
  };
});
check('редактор: ориентация «верх +Z, нос +X» выпрямляет модель (длина по Z = прежней ширине X)',
  orientBefore.hasPanel && orientBefore.badge
  && orientBefore.w > orientBefore.l * 2
  && orientAfter.l > orientAfter.w * 2
  && Math.abs(orientAfter.l - orientBefore.w) < 1e-3
  && Math.abs(orientAfter.w - orientBefore.h) < 1e-3
  && orientAfter.up === '-Y' && orientAfter.fwd === '+Z',
  JSON.stringify({ orientBefore, orientAfter }));
await edPage.selectOption('#ed-up-axis', '+Z');
await edPage.selectOption('#ed-fwd-axis', '-Z');
await edPage.click('#ed-apply-orient');
await edPage.waitForFunction(() => document.getElementById('ed-status')?.textContent?.includes('одной оси'));
check('редактор: верх и нос вдоль одной оси отклоняются с сообщением',
  await edPage.evaluate(() => document.getElementById('ed-status')?.textContent?.includes('одной оси')),
  await edPage.evaluate(() => document.getElementById('ed-status')?.textContent ?? ''));

// STL (бинарный) тоже импортируется в редакторе
const stlBuf = Buffer.alloc(84 + 50);
stlBuf.writeUInt32LE(1, 80);
// треугольник: нормаль (84..95), вершины (96..131), attribute (132..133)
stlBuf.writeFloatLE(0, 96); stlBuf.writeFloatLE(0, 100); stlBuf.writeFloatLE(0, 104);
stlBuf.writeFloatLE(2, 108); stlBuf.writeFloatLE(0, 112); stlBuf.writeFloatLE(0, 116);
stlBuf.writeFloatLE(0, 120); stlBuf.writeFloatLE(2, 124); stlBuf.writeFloatLE(0, 128);
await edPage.setInputFiles('#ed-file', { name: 'tri.stl', mimeType: 'application/octet-stream', buffer: stlBuf });
await edPage.waitForFunction(() => window.__EDITOR__?.editing?.faces?.length === 1);
const edStl = await edPage.evaluate(() => ({ title: window.__EDITOR__.editing.title, faces: window.__EDITOR__.editing.faces.length }));
check('редактор: бинарный STL импортируется как модель', edStl.title === 'tri' && edStl.faces === 1, JSON.stringify(edStl));
// Возвращаемся к сохранённой модели и делаем её кораблём игрока
await edPage.click('.ed-model-item');
await edPage.waitForFunction(() => window.__EDITOR__?.editing?.title === 'Test Cube');
await edPage.click('#ed-play');
await edPage.waitForFunction(() => document.getElementById('ed-status')?.textContent?.includes('Корабль игрока'));
const edPlay = await edPage.evaluate(() => ({
  ls: localStorage.getItem('elite3web_player_ship_v1'),
  status: document.getElementById('ed-status')?.textContent ?? '',
}));
check('редактор: «сделать кораблём игрока» запоминает выбранную модель',
  edPlay.ls === String(edLoaded.id), JSON.stringify(edPlay));
// 11e. Редактирование существующих объектов: выбор встроенного объекта и замена его модели
const edBuiltinBefore = await edPage.evaluate(() => ({
  count: document.querySelectorAll('.ed-builtin-item').length,
  total: window.__EDITOR__.builtInCount(),
  target: document.getElementById('ed-import-target')?.textContent ?? '',
}));
check('редактор: список существующих объектов (61 встроенная модель) и подсказка импорта',
  edBuiltinBefore.count === 61 && edBuiltinBefore.total === 61, JSON.stringify(edBuiltinBefore));
await edPage.fill('#ed-builtin-search', 'Cobra');
const edBuiltinSearch = await edPage.evaluate(() => ({
  count: document.querySelectorAll('.ed-builtin-item').length,
  titles: Array.from(document.querySelectorAll('.ed-builtin-item .ed-model-title')).map((x) => x.textContent.replace(/\s+/g, ' ').trim()),
}));
check('редактор: поиск по существующим объектам фильтрует список',
  edBuiltinSearch.count > 0 && edBuiltinSearch.count < 61
  && edBuiltinSearch.titles.some((t) => t.includes('Cobra')),
  JSON.stringify(edBuiltinSearch));
await edPage.fill('#ed-builtin-search', '');
await edPage.click('.ed-builtin-item[data-builtin-id="0"]');
await edPage.waitForFunction(() => window.__EDITOR__?.editing?.id === 0);
const edBuiltinOpen = await edPage.evaluate(() => {
  const e = window.__EDITOR__.editing;
  return {
    id: e.id, title: e.title, verts: e.vertices.length, faces: e.faces.length, speed: e.maxSpeed,
    custom: !!e.custom,
    importTarget: document.getElementById('ed-import-target')?.textContent ?? '',
    saveLabel: document.getElementById('ed-save')?.textContent ?? '',
    factionDisabled: document.getElementById('ed-faction')?.disabled ?? false,
    status: document.getElementById('ed-status')?.textContent ?? '',
  };
});
check('редактор: клик по существующему объекту открывает его для редактирования',
  edBuiltinOpen.id === 0 && edBuiltinOpen.verts > 0 && edBuiltinOpen.faces > 0 && !edBuiltinOpen.custom
  && edBuiltinOpen.importTarget.includes('заменит модель объекта')
  && edBuiltinOpen.saveLabel.includes('изменения объекта') && edBuiltinOpen.factionDisabled,
  JSON.stringify(edBuiltinOpen));
const stationVertsBefore = edBuiltinOpen.verts;
await edPage.setInputFiles('#ed-file', { name: 'station-new.obj', mimeType: 'text/plain', buffer: Buffer.from(objCube) });
await edPage.waitForFunction(() => window.__EDITOR__?.editing?.vertices?.length === 8);
const edBuiltinReplaced = await edPage.evaluate(() => {
  const e = window.__EDITOR__.editing;
  return {
    id: e.id, title: e.title, verts: e.vertices.length, faces: e.faces.length, speed: e.maxSpeed,
    custom: !!e.custom,
    importStatus: document.getElementById('ed-import-status')?.textContent ?? '',
    status: document.getElementById('ed-status')?.textContent ?? '',
    hardpoints: (e.hardpoints ?? []).length, exhausts: (e.exhausts ?? []).length,
  };
});
check('редактор: загрузка OBJ в существующий объект заменяет геометрию, сохраняя id и характеристики',
  edBuiltinReplaced.id === 0 && edBuiltinReplaced.title === edBuiltinOpen.title
  && edBuiltinReplaced.verts === 8 && edBuiltinReplaced.faces === 12
  && edBuiltinReplaced.speed === edBuiltinOpen.speed && !edBuiltinReplaced.custom
  && edBuiltinReplaced.importStatus.includes('Загружено в объект')
  && edBuiltinReplaced.hardpoints === 0 && edBuiltinReplaced.exhausts === 0,
  JSON.stringify(edBuiltinReplaced));
await edPage.screenshot({ path: `${shotDir}/17-editor-existing-object.png` });
await edPage.click('#ed-save');
await edPage.waitForFunction(() => document.getElementById('ed-status')?.textContent?.includes('Изменения объекта'));
const edBuiltinSaved = await edPage.evaluate(() => ({
  status: document.getElementById('ed-status')?.textContent ?? '',
  overridden: window.__EDITOR__.isOverridden(0),
  badge: document.querySelector('.ed-builtin-item[data-builtin-id="0"] .ed-builtin-badge')?.textContent ?? '',
  builtInCount: window.__EDITOR__.builtInCount(),
}));
check('редактор: сохранение замены встроенного объекта (бейдж «изменён», без дублей)',
  edBuiltinSaved.overridden && edBuiltinSaved.badge === 'изменён' && edBuiltinSaved.builtInCount === 61,
  JSON.stringify(edBuiltinSaved));
await edPage.reload({ waitUntil: 'networkidle' });
await edPage.waitForSelector('#ed-canvas');
await edPage.waitForFunction(() => document.querySelectorAll('.ed-builtin-item').length === 61);
await edPage.click('.ed-builtin-item[data-builtin-id="0"]');
await edPage.waitForFunction(() => window.__EDITOR__?.editing?.id === 0);
const edBuiltinReloaded = await edPage.evaluate(() => ({
  verts: window.__EDITOR__.editing.vertices.length,
  faces: window.__EDITOR__.editing.faces.length,
  overridden: window.__EDITOR__.isOverridden(0),
  badge: document.querySelector('.ed-builtin-item[data-builtin-id="0"] .ed-builtin-badge')?.textContent ?? '',
}));
check('редактор: замена встроенного объекта сохраняется между перезагрузками страницы',
  edBuiltinReloaded.verts === 8 && edBuiltinReloaded.faces === 12
  && edBuiltinReloaded.overridden && edBuiltinReloaded.badge === 'изменён',
  JSON.stringify(edBuiltinReloaded));
await edPage.click('#ed-delete');
await edPage.waitForFunction(() => document.getElementById('ed-status')?.textContent?.includes('сброшены'));
const edBuiltinReset = await edPage.evaluate(() => ({
  verts: window.__EDITOR__.editing.vertices.length,
  id: window.__EDITOR__.editing.id,
  overridden: window.__EDITOR__.isOverridden(0),
  badge: document.querySelector('.ed-builtin-item[data-builtin-id="0"] .ed-builtin-badge')?.textContent ?? '',
  status: document.getElementById('ed-status')?.textContent ?? '',
}));
check('редактор: «Сбросить к встроенной» возвращает исходную модель объекта',
  edBuiltinReset.id === 0 && edBuiltinReset.verts === stationVertsBefore
  && !edBuiltinReset.overridden && edBuiltinReset.badge === '',
  JSON.stringify(edBuiltinReset));
// Каталог в том же контексте видит модель в «Мои модели»
const edCatalog = await editorCtx.newPage();
edCatalog.on('pageerror', (err) => errors.push('editor-catalog pageerror: ' + err.message));
await edCatalog.goto(new URL('objects.html', url).href, { waitUntil: 'networkidle' });
await edCatalog.waitForFunction(() => Array.from(document.querySelectorAll('.cat-group-title')).some((g) => g.textContent.includes('Мои модели')), null, T);
const edCatalogState = await edCatalog.evaluate(() => ({
  groups: Array.from(document.querySelectorAll('.cat-group-title')).map((g) => g.textContent.replace(/\s+/g, ' ').trim()),
  hasCustom: Array.from(document.querySelectorAll('.cat-item-title')).some((t) => t.textContent === 'Test Cube'),
}));
check('каталог показывает сохранённую модель в разделе «Мои модели»',
  edCatalogState.groups.some((g) => g.startsWith('Мои модели')) && edCatalogState.hasCustom,
  JSON.stringify(edCatalogState));
// Игра в том же контексте на титуле использует выбранный корабль
const edGame = await editorCtx.newPage();
edGame.on('pageerror', (err) => errors.push('editor-game pageerror: ' + err.message));
edGame.on('console', (msg) => { if (msg.type() === 'error') errors.push('editor-game console: ' + msg.text()); });
await edGame.goto(url, { waitUntil: 'networkidle' });
await edGame.waitForSelector('.title-main', T);
await edGame.waitForFunction(() => window.__ELITE__?.game?.titleObject?.modelId >= 1000, null, T);
const edGameState = await edGame.evaluate(() => ({
  titleModel: window.__ELITE__.game.titleObject.modelId,
  titleTitle: window.__ELITE__.game.titleObject.model.title,
}));
check('игра на титуле использует выбранный в редакторе корабль',
  edGameState.titleModel === edLoaded.id && edGameState.titleTitle === 'Test Cube',
  JSON.stringify(edGameState));
await edGame.close();
await edCatalog.close();
await edPage.close();
await editorCtx.close();

// 12. Ошибки консоли
check('нет ошибок в консоли', errors.length === 0, errors.join(' | '));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\nИтого: ${results.length - failed.length}/${results.length} проверок пройдено`);
if (failed.length) {
  process.exitCode = 1;
}
