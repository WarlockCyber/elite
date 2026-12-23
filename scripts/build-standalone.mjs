// Сборка автономной версии игры для запуска без сервера и npm:
// открывается двойным кликом по standalone/index.html, standalone/objects.html или standalone/editor.html
// (протокол file://). Берёт результат `vite build` (dist/) и переупаковывает его
// в обычные файлы: HTML-страницы, CSS и classic-скрипты (без type="module") +
// ресурсы в assets/. ES-модули с file:// браузеры блокируют, поэтому каждая
// страница собирается esbuild в один IIFE-бандл, а URL ресурсов (import.meta.url)
// переводятся на document.baseURI (assets/ рядом с HTML).

import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';

const root = resolve(new URL('..', import.meta.url).pathname);
const dist = join(root, 'dist');
const out = join(root, 'standalone');

const PAGES = [
  { html: 'index.html', bundle: 'index-classic.js' },
  { html: 'objects.html', bundle: 'objects-classic.js' },
  { html: 'editor.html', bundle: 'editor-classic.js' },
];

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'assets'), { recursive: true });
cpSync(join(dist, 'assets'), join(out, 'assets'), { recursive: true });

let builtPages = 0;
for (const page of PAGES) {
  const srcHtmlPath = join(dist, page.html);
  let html;
  try {
    html = readFileSync(srcHtmlPath, 'utf8');
  } catch {
    console.warn(`нет ${page.html} в dist/ — пропускаю`);
    continue;
  }
  const scriptMatch = html.match(/<script[^>]*type="module"[^>]*src="\.\/assets\/([^"]+\.js)"[^>]*><\/script>/);
  if (!scriptMatch) {
    console.error(`Не найден module-скрипт в dist/${page.html} — сначала выполните vite build`);
    process.exit(1);
  }
  const entryPath = join(dist, 'assets', scriptMatch[1]);
  const result = await build({
    entryPoints: [entryPath],
    bundle: true,
    format: 'iife',
    write: false,
    platform: 'browser',
    target: 'es2022',
    logLevel: 'silent',
    define: { 'import.meta.url': '__ASSET_BASE__' },
    banner: { js: 'const __ASSET_BASE__ = new URL("assets/", document.baseURI).href;' },
  });
  let js = result.outputFiles[0].text;
  if (js.includes('import.meta')) {
    console.error('В бандле остался import.meta — classic-скрипт не запустится');
    process.exit(1);
  }
  js = js.replace(/new URL\("([^"]+)",\s*__ASSET_BASE__\)/g, 'new URL("assets/$1", document.baseURI)');
  writeFileSync(join(out, 'assets', page.bundle), js, 'utf8');

  let standaloneHtml = html
    .replace(/<link[^>]*rel="modulepreload"[^>]*>\s*/g, '')
    .replace(scriptMatch[0], `<script defer src="./assets/${page.bundle}"></script>`);
  // CSS-ссылки оставляем на скопированные assets/*.css (без crossorigin).
  standaloneHtml = standaloneHtml.replace(
    /<link[^>]*rel="stylesheet"[^>]*href="\.\/assets\/([^"]+\.css)"[^>]*\/?>/g,
    '<link rel="stylesheet" href="./assets/$1" />',
  );
  writeFileSync(join(out, page.html), standaloneHtml, 'utf8');
  builtPages++;
}

if (builtPages === 0) {
  console.error('Не собрана ни одна standalone-страница');
  process.exit(1);
}
const files = readdirSync(join(out, 'assets'));
console.log(`standalone/ готов: ${builtPages} страниц(ы), ${files.length} файлов в standalone/assets`);
console.log('Запуск без npm и сервера: откройте standalone/index.html (игру), standalone/objects.html (каталог) или standalone/editor.html (редактор) в браузере (file://).');
