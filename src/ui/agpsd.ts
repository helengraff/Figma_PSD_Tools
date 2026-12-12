// Vendored UMD-бандл ag-psd: инициализация canvas в iframe плагина.
// scripts/build.mjs загружает UMD перед кодом интерфейса.

// UMD-бандл записывает библиотеку в глобальную область (window.agPsd).
// Чтение ленивое: если бандл не зарегистрировал глобал (иной контекст
// бандлинга), падаем с понятной ошибкой в requireAgPsd(), а не на
// «undefined.slice» внутри writePsd/readPsd.
function readGlobalAgPsd(): any {
  return (globalThis as Record<string, unknown>).agPsd;
}

export const agPsd: any = readGlobalAgPsd();

/** Возвращает ag-psd или бросает внятную ошибку вместо TypeError об undefined. */
export function requireAgPsd(): any {
  const lib = agPsd ?? readGlobalAgPsd();
  if (!lib || typeof lib.writePsd !== 'function' || typeof lib.readPsd !== 'function') {
    throw new Error('ag-psd: библиотека не загружена (window.agPsd не определён)');
  }
  return lib;
}

let inited = false;

/** ag-psd требует внешнюю реализацию canvas/imageData - даём browser-ную. */
export function initAgPsd(): void {
  if (inited || typeof document === 'undefined') return;
  const lib = requireAgPsd();
  inited = true;
  lib.initializeCanvas(
    (w: number, h: number) => {
      const c = document.createElement('canvas');
      c.width = Math.max(1, w);
      c.height = Math.max(1, h);
      return c;
    },
    (...args: any[]): ImageData => {
      if (args[0] instanceof Uint8ClampedArray) {
        return new ImageData(args[0] as Uint8ClampedArray<ArrayBuffer>, args[1], args[2]);
      }
      return new ImageData(args[0], args[1]);
    },
  );
}