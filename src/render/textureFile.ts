// Текстура корпусов из файла: если в src/assets/textures/ лежит hull.png
// (или .jpg/.jpeg/.webp), она заменяет процедурный металл у кораблей и станции.
// Без файла работает процедурный шейдер.

const TEXTURE_FILES = import.meta.glob('../assets/textures/*.{png,jpg,jpeg,webp}', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

const TEXTURE_EXTENSIONS = ['png', 'webp', 'jpg', 'jpeg'];

// Прямой URL текстуры (переопределяет поиск файла), например './textures/hull.png'.
export const TEXTURE_SOURCES: { hull?: string } = {};

/** URL текстуры корпуса: TEXTURE_SOURCES.hull или src/assets/textures/hull.<ext>. */
export function findHullTextureUrl(): string | null {
  const direct = TEXTURE_SOURCES.hull;
  if (direct) return direct;
  for (const ext of TEXTURE_EXTENSIONS) {
    const want = `hull.${ext}`;
    for (const [path, url] of Object.entries(TEXTURE_FILES)) {
      if (path.toLowerCase().endsWith('/' + want)) return url;
    }
  }
  return null;
}
