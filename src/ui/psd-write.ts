// Сборка PSD из данных экспорта и загрузка файла.
import { initAgPsd, requireAgPsd } from './agpsd';
import { ExportNodePayload, ExportPayload } from '../types';
import { downloadBlob } from './util';

/**
 * Нормализация бинарных данных, пришедших из main-потока Figma (postMessage)
 * или из canvas API: Uint8Array / Uint8ClampedArray / ArrayBuffer / любой
 * ArrayBufferView приводятся к Uint8Array. Иначе .buffer/.slice на
 * unexpected-типе дают «Cannot read properties of undefined (reading 'slice')».
 */
export function toUint8Array(value: unknown, what: string): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) {
    const v = value as ArrayBufferView;
    return new Uint8Array(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength));
  }
  throw new Error('Некорректные бинарные данные (' + what + ')');
}

export async function buildAndDownloadPsd(payload: ExportPayload): Promise<void> {
  if (!payload || !Array.isArray(payload.nodes)) {
    throw new Error('Экспорт-данные пусты или повреждены (nodes отсутствует)');
  }
  initAgPsd();
  const lib = requireAgPsd();
  const width = Number.isFinite(payload.width) ? Math.max(1, Math.round(payload.width)) : 1;
  const height = Number.isFinite(payload.height) ? Math.max(1, Math.round(payload.height)) : 1;
  const children = await toPsdChildren(payload.nodes);
  const canvas = await pngToCanvas(payload.compositePng, width, height);
  const psd = { width, height, canvas, children };
  const bytes = toUint8Array(lib.writePsd(psd, { generateThumbnail: true }), 'буфер PSD');
  if (bytes.byteLength === 0) throw new Error('Запись PSD вернула пустой буфер');
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const name = typeof payload.frameName === 'string' && payload.frameName ? payload.frameName : 'export';
  downloadBlob(new Blob([buf], { type: 'image/vnd.adobe.photoshop' }), name + '.psd');
}

async function toPsdChildren(nodes: ExportNodePayload[]): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = [];
  if (!Array.isArray(nodes)) return out;
  for (const n of nodes) {
    if (!n || typeof n !== 'object') continue;
    const left = Number.isFinite(n.x) ? n.x : 0;
    const top = Number.isFinite(n.y) ? n.y : 0;
    const opacity = Number.isFinite(n.opacity) ? n.opacity : 1;
    const blendMode = typeof n.blendMode === 'string' ? n.blendMode : 'normal';
    const name = typeof n.name === 'string' ? n.name : 'layer';
    if (n.kind === 'group') {
      out.push({
        name,
        left,
        top,
        children: await toPsdChildren(Array.isArray(n.children) ? n.children : []),
      });
    } else if (n.kind === 'text' && n.text) {
      // Живой текст в ag-psd: без полных параметров слоя Photoshop делает
      // его невидимым. right/bottom задаём явно, hidden/opacity — видимый слой.
      // opacity в ag-psd шкалы 0..1 (пишется как clamp(opacity,0,1)*255) —
      // та же шкала, что у растровых слоёв выше.
      // Photoshop показывает этот растр до пересчёта редактируемого текста.
      const canvas = await pngToCanvas(toUint8Array(n.png, name));
      out.push({
        name, left, top, opacity, blendMode, canvas,
        right: left + canvas.width,
        bottom: top + canvas.height,
        text: buildText(n, left, top),
      });
    } else {
      const png = toUint8Array(n.png, name);
      if (!png.byteLength) throw new Error('Empty PNG');
      const canvas = await pngToCanvas(png);
      out.push({ name, left, top, opacity, blendMode, canvas });
    }
  }
  return out;
}

function buildText(n: ExportNodePayload, left: number, top: number): Record<string, unknown> {
  const t = n.text;
  if (!t) return { text: '' };
  // Figma использует \u2028/\u2029 для переносов строк; PSD понимает только \n.
  const characters = (typeof t.characters === 'string' ? t.characters : '').replace(/[\u2028\u2029]/g, '\n');
  const color = t.color
    ? { r: Math.round(t.color.r * 255), g: Math.round(t.color.g * 255), b: Math.round(t.color.b * 255) }
    : { r: 0, g: 0, b: 0 };
  // fontSize обязан быть > 0, иначе Photoshop делает слой невидимым.
  const fontSize = typeof t.fontSize === 'number' && t.fontSize > 0 ? t.fontSize : 12;
  // PostScript-имя шрифта (например, 'Roboto-Bold' или 'ArialMT') — по нему Photoshop ищет шрифт.
  const style: Record<string, unknown> = {
    font: { name: 'ArialMT' },
    fontSize,
    fillColor: color,
  };
  const para: Record<string, unknown> = { justification: 'left' };
  if (t.align === 'LEFT') para.justification = 'left';
  else if (t.align === 'CENTER') para.justification = 'center';
  else if (t.align === 'RIGHT') para.justification = 'right';
  else if (t.align === 'JUSTIFIED') para.justification = 'justify-left';
  return {
    text: characters,
    // Точка привязки текста в PSD — базовая линия первой строки,
    // а не левый верхний угол: y = top + fontSize.
    transform: [1, 0, 0, 1, left, top + fontSize],
    style,
    gridding: 'none',
    orientation: 'horizontal',
    paragraphStyle: para,
    antiAlias: 'smooth',
  };
}

async function pngToCanvas(png: Uint8Array, width?: number, height?: number): Promise<HTMLCanvasElement> {
  // На случай прихода ArrayBuffer/иного view из postMessage - нормализуем.
  const bytes = toUint8Array(png, 'PNG-данные слоя');
  const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
    type: 'image/png',
  });
  const bmp = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = width ?? bmp.width;
    canvas.height = height ?? bmp.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas 2d context unavailable');
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    bmp.close();
  }
}