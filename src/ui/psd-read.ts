// Чтение PSD в iframe:проверка CMYK, обход слоёв, подготовка PNG.
import { agPsd, initAgPsd } from './agpsd';
import { FigmaEffectPayload, ImportSettings, LayerPayload, TextPayload } from '../types';
import { psdBlendToFigma } from '../blendmap';
import { canvasToPngBytes, scaledCanvas } from './util';

export interface PsdFileInfo {
  name: string;
  width: number;
  height: number;
  layerCount: number;
  bytes: number;
  isPsb: boolean;
  /** DataURL превью документа (до 300×300) для карточки в dropzone. */
  preview?: string;
}

export interface WarnItem {
  key: string;
  params?: Record<string, string | number>;
}

export interface LayerSize {
  name: string;
  side: number;
  hidden: boolean;
  text: boolean;
  padding: [number, number];
}

export interface PsdStructure {
  layerSizes: LayerSize[];
  width: number;
  height: number;
  layerCount: number;
  isPsb: boolean;
  colorMode: string;
  bitsPerChannel: number;
  adjustmentNames: string[];
  /** DataURL превью документа (до 300×300) для карточки файла в dropzone. */
  preview?: string;
}

export interface PsdReadResult {
  info: PsdFileInfo;
  layers: LayerPayload[];
  skipped: number;
  warnings: WarnItem[];
}

export class PsdReadError extends Error {
  key: string;
  params?: Record<string, string | number>;
  constructor(key: string, params?: Record<string, string | number>) {
    super(key);
    this.key = key;
    this.params = params;
  }
}

function normColor(c: { r: number; g: number; b: number } | undefined | null): { r: number; g: number; b: number } {
  if (!c) return { r: 0, g: 0, b: 0 };
  const div = c.r > 1 || c.g > 1 || c.b > 1 ? 255 : 1;
  return { r: c.r / div, g: c.g / div, b: c.b / div };
}

function cssColor(c: { r: number; g: number; b: number }): string {
  return 'rgba(' + Math.round(c.r * 255) + ',' + Math.round(c.g * 255) + ',' + Math.round(c.b * 255) + ',1)';
}

function offsetOf(d: Record<string, any>): { x: number; y: number } {
  const dist = typeof d.distance === 'number' ? d.distance : 5;
  const angDeg = typeof d.angle === 'number' ? d.angle : 120;
  const a = (angDeg * Math.PI) / 180;
  return { x: Math.round(Math.cos(a) * dist), y: Math.round(Math.sin(a) * dist) };
}

interface EffectPlan {
  figma: FigmaEffectPayload[];
  drop?: { offset: { x: number; y: number }; radius: number; spread: number; color: { r: number; g: number; b: number } };
  glow?: { radius: number; color: { r: number; g: number; b: number } };
  skipped: boolean;
}

const HARD_EFFECTS = ['bevel', 'satin', 'patternOverlay'];

function planEffects(effects: any, keepEffects: boolean): EffectPlan {
  const plan: EffectPlan = { figma: [], skipped: false };
  if (!effects) return plan;
  const ds: any[] = (effects.dropShadow ?? []).filter((x: any) => x && x.enabled !== false);
  const is: any[] = (effects.innerShadow ?? []).filter((x: any) => x && x.enabled !== false);
  const og = effects.outerGlow && effects.outerGlow.enabled !== false ? effects.outerGlow : null;
  const hardPresent =
    HARD_EFFECTS.some((k) => !!effects[k]) ||
    (effects.gradientOverlay ?? []).length > 0 ||
    (effects.solidFill ?? []).length > 0 ||
    !!effects.stroke;
  if (keepEffects) {
    for (const d of ds.slice(0, 4)) {
      plan.figma.push({
        type: 'DROP_SHADOW',
        color: normColor(d.color),
        offset: offsetOf(d),
        radius: typeof d.size === 'number' ? d.size : 5,
        spread: typeof d.spread === 'number' ? d.spread : 0,
      });
    }
    for (const i of is.slice(0, 4)) {
      plan.figma.push({
        type: 'INNER_SHADOW',
        color: normColor(i.color),
        offset: offsetOf(i),
        radius: typeof i.size === 'number' ? i.size : 5,
        spread: typeof i.spread === 'number' ? i.spread : 0,
      });
    }
  } else if (ds.length > 0) {
    const d = ds[0];
    plan.drop = {
      offset: offsetOf(d),
      radius: typeof d.size === 'number' ? d.size : 5,
      spread: typeof d.spread === 'number' ? d.spread : 0,
      color: normColor(d.color),
    };
  }
  if (og) plan.glow = { radius: typeof og.size === 'number' ? og.size : 10, color: normColor(og.color) };
  if (hardPresent || is.length > 0) plan.skipped = true;
  return plan;
}

/** Переводит канал цвета PSD (шкала 0..255) в диапазон 0..1, принятый в Figma. */
function to01(v: unknown): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : 0;
  return Math.min(1, Math.max(0, n / 255));
}

/**
 * Извлекает параметры текстового слоя: символы, шрифт (PostScript-имя), размер, цвет, выравнивание.
 * Приоритет — основной стиль слоя (text.style); если он пустой, берём стиль первого styleRun.
 */
function textPayloadOf(layer: any, scale: number): TextPayload {
  const t = layer.text;
  let style: any = t && t.style ? t.style : undefined;
  const styleHasData = !!(style && (style.font || typeof style.fontSize === 'number' || style.fillColor));
  if (!styleHasData && t && t.styleRuns && t.styleRuns.length > 0) {
    style = t.styleRuns[0].style;
  }
  const fontName = style && style.font && typeof style.font.name === 'string' ? style.font.name : null;
  const rawSize = style?.fontSize ?? t.styleRuns?.[0]?.style?.fontSize;
  // Длина локальной оси Y учитывает и поворот матрицы текста.
  const matrix = t.transform;
  const sy = matrix ? Math.hypot(matrix[2], matrix[3]) : 1;
  const scaleY = Number.isFinite(sy) && sy > 0 ? sy : 1;
  const fontSize = Number.isFinite(rawSize) && rawSize > 0
    ? Math.round(rawSize * scaleY) * scale
    : null;
  // fillColor в PSD хранится в шкале 0..255 — переводим в 0..1 для Figma.
  const color = style && style.fillColor
    ? { r: to01(style.fillColor.r), g: to01(style.fillColor.g), b: to01(style.fillColor.b) }
    : null;
  let align: string | null = null;
  const just = t.paragraphStyle?.justification ?? t.paragraphStyleRuns?.[0]?.style?.justification;
  if (just === 'center') align = 'CENTER';
  else if (just === 'right') align = 'RIGHT';
  else if (just === 'justify-left') align = 'JUSTIFIED';
  else if (just === 'left' || just === undefined) align = 'LEFT';
  return { characters: String(t.text ?? ''), fontName, fontSize, color, align };
}

/** Быстрый структурный разбор без пикселей: карточка файла и guards. */
export async function readPsdStructure(file: File): Promise<PsdStructure> {
  initAgPsd();
  const buf = await file.arrayBuffer();
  const dv = new DataView(buf);
  const version = dv.getUint16(4);
  const width = dv.getInt32(14);
  const height = dv.getInt32(18);
  const psd = agPsd.readPsd(buf, { skipLayerImageData: true, skipThumbnail: true });
  let layerCount = 0;
  const adjustmentNames: string[] = [];
  const layerSizes: LayerSize[] = [];
  const walk = (layer: any, parentHidden = false): void => {
    const hidden = parentHidden || !!layer.hidden;
    if (layer.children) {
      for (const child of layer.children) walk(child, hidden);
    } else {
      layerCount++;
      const w = (layer.right ?? 0) - (layer.left ?? 0);
      const h = (layer.bottom ?? 0) - (layer.top ?? 0);
      if (!layer.adjustment && w > 0 && h > 0) {
        const padding = (keep: boolean) => {
          const { drop, glow } = planEffects(layer.effects, keep);
          return (drop ? shadowPad(drop) : 0) + (glow ? glowPad(glow) : 0);
        };
        layerSizes.push({
          name: String(layer.name || '—'), side: Math.max(w, h), hidden,
          text: !!layer.text?.text, padding: [padding(false), padding(true)],
        });
      }
    }
    if (layer.adjustment && typeof layer.adjustment.type === 'string') adjustmentNames.push(layer.name);
  };
  for (const child of psd.children ?? []) walk(child);
  return {
    width,
    height,
    layerCount,
    isPsb: version === 2,
    colorMode: String(psd.colorMode ?? 'RGB'),
    bitsPerChannel: typeof psd.bitsPerChannel === 'number' ? psd.bitsPerChannel : 8,
    adjustmentNames,
    layerSizes,
    preview: buildPreview(psd),
  };
}

function shadowPad(drop: NonNullable<EffectPlan['drop']>): number {
  return Math.ceil(Math.abs(drop.offset.x) + Math.abs(drop.offset.y) + drop.radius * 2 + drop.spread);
}

function glowPad(glow: NonNullable<EffectPlan['glow']>): number {
  return Math.ceil(glow.radius * 2 + 2);
}

function bakeDropShadow(
  src: HTMLCanvasElement,
  drop: { offset: { x: number; y: number }; radius: number; spread: number; color: { r: number; g: number; b: number } },
): { canvas: HTMLCanvasElement; pad: number } {
  const pad = shadowPad(drop);
  const out = document.createElement('canvas');
  out.width = src.width + pad * 2;
  out.height = src.height + pad * 2;
  const ctx = out.getContext('2d');
  if (ctx) {
    ctx.shadowColor = cssColor(drop.color);
    ctx.shadowOffsetX = drop.offset.x;
    ctx.shadowOffsetY = drop.offset.y;
    ctx.shadowBlur = drop.radius;
    ctx.drawImage(src, pad, pad);
  }
  return { canvas: out, pad };
}

function bakeGlow(
  src: HTMLCanvasElement,
  glow: { radius: number; color: { r: number; g: number; b: number } },
): { canvas: HTMLCanvasElement; pad: number } {
  const pad = glowPad(glow);
  const w = src.width + pad * 2;
  const h = src.height + pad * 2;
  const sil = document.createElement('canvas');
  sil.width = w;
  sil.height = h;
  const sctx = sil.getContext('2d');
  if (sctx) {
    sctx.fillStyle = cssColor(glow.color);
    sctx.fillRect(0, 0, w, h);
    sctx.globalCompositeOperation = 'destination-in';
    sctx.drawImage(src, pad, pad);
    sctx.globalCompositeOperation = 'source-over';
  }
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const octx = out.getContext('2d');
  if (octx) {
    octx.shadowColor = cssColor(glow.color);
    octx.shadowBlur = glow.radius;
    octx.drawImage(sil, 0, 0);
    octx.shadowColor = 'rgba(0,0,0,0)';
    octx.shadowBlur = 0;
    octx.drawImage(sil, 0, 0);
  }
  return { canvas: out, pad };
}

function applyMask(work: HTMLCanvasElement, maskCanvas: HTMLCanvasElement): void {
  const ctx = work.getContext('2d');
  if (!ctx) return;
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(maskCanvas, 0, 0, work.width, work.height);
  ctx.globalCompositeOperation = 'source-over';
}

function subtreeCount(layer: any): number {
  if (!layer.children) return 1;
  let n = 0;
  for (const c of layer.children) n += subtreeCount(c);
  return n;
}

const PREVIEW_MAX = 300;

/** Уменьшает src до max×max с сохранением пропорций. */
function shrinkCanvas(src: HTMLCanvasElement, max: number): HTMLCanvasElement {
  const scale = Math.min(1, max / Math.max(src.width, src.height));
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(src.width * scale));
  out.height = Math.max(1, Math.round(src.height * scale));
  const ctx = out.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, 0, 0, out.width, out.height);
  }
  return out;
}

/** Рисуем видимые пиксельные слои на canvas превью (fallback без композита). */
function drawVisibleLayers(psd: any, docW: number, docH: number): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = docW;
  out.height = docH;
  const ctx = out.getContext('2d');
  if (!ctx) return out;
  const walk = (layer: any): void => {
    if (layer.hidden) return;
    if (layer.children) {
      for (const c of layer.children) walk(c);
      return;
    }
    const c: HTMLCanvasElement | undefined = layer.canvas;
    if (!c || c.width === 0 || c.height === 0) return;
    ctx.globalAlpha = typeof layer.opacity === 'number' ? layer.opacity : 1;
    ctx.drawImage(c, layer.left ?? 0, layer.top ?? 0);
    ctx.globalAlpha = 1;
  };
  for (const c of psd.children ?? []) walk(c);
  return out;
}

/**
 * Превью загруженного PSD: композитный psd.canvas из ag-psd,
 * иначе — видимые слои. Результат ужимаем до 300×300 и отдаём DataURL.
 */
function buildPreview(psd: any): string | undefined {
  try {
    let src: HTMLCanvasElement | undefined = psd.canvas;
    if (!src || src.width === 0 || src.height === 0) {
      src = drawVisibleLayers(psd, psd.width, psd.height);
    }
    if (!src || src.width === 0 || src.height === 0) return undefined;
    return shrinkCanvas(src, PREVIEW_MAX).toDataURL('image/png');
  } catch {
    return undefined;
  }
}

/** Полный разбор PSD с пикселями по настройкам импорта. */
export async function readPsdFull(
  file: File,
  settings: ImportSettings,
  onPhase: (phase: string) => void,
): Promise<PsdReadResult> {
  initAgPsd();
  const buf = await file.arrayBuffer();
  const dv = new DataView(buf);
  const isPsb = dv.getUint16(4) === 2;
  onPhase('prog.parse');
  const psd = agPsd.readPsd(buf, {});
  const colorMode = String(psd.colorMode ?? 'RGB').toUpperCase();
  if (colorMode === 'CMYK') throw new PsdReadError('err.cmyk');
  const warnings: WarnItem[] = [];
  const bits = typeof psd.bitsPerChannel === 'number' ? psd.bitsPerChannel : 8;
  if (bits !== 8) warnings.push({ key: 'warn.bitDepth', params: { bits } });
  if (isPsb) warnings.push({ key: 'warn.psb' });
  if (file.size > 300 * 1024 * 1024) warnings.push({ key: 'warn.bigFile' });
  let layerCount = 0;
  const countAll = (layer: any): void => {
    if (layer.children) {
      for (const c of layer.children) countAll(c);
    } else {
      layerCount++;
    }
  };
  for (const c of psd.children ?? []) countAll(c);
  if (layerCount > 500) warnings.push({ key: 'warn.layers' });
  const scale = settings.scalePct / 100;
  const docW = Math.max(1, Math.round(psd.width * scale));
  const docH = Math.max(1, Math.round(psd.height * scale));
  const preview = buildPreview(psd);
  onPhase('prog.encode');
  const layers: LayerPayload[] = [];
  let skipped = 0;
  let unsupported = 0;
  let reduced = 0;
  const maxImageSide = 4096;
  const sx = (v: number): number => Math.round(v * scale);
  const walk = async (layer: any, parentKey: string | null, index: number): Promise<void> => {
    const key = (parentKey ? parentKey + '/' : '') + index + '-' + String(layer.name ?? 'layer');
    const hidden = !!layer.hidden;
    if (hidden && !settings.importHidden) {
      skipped += subtreeCount(layer);
      return;
    }
    // Коррекции зависят от нижних слоёв и не имеют самостоятельного растра.
    if (layer.adjustment) {
      skipped++;
      unsupported++;
      return;
    }
    const visible = !hidden;
    const left = typeof layer.left === 'number' ? layer.left : 0;
    const top = typeof layer.top === 'number' ? layer.top : 0;
    const right = typeof layer.right === 'number' ? layer.right : left + (layer.width ?? 0);
    const bottom = typeof layer.bottom === 'number' ? layer.bottom : top + (layer.height ?? 0);
    const base = {
      key,
      parentKey,
      name: String(layer.name ?? 'layer'),
      x: sx(left),
      y: sx(top),
      w: Math.max(1, sx(right - left)),
      h: Math.max(1, sx(bottom - top)),
      docW,
      docH,
      // ag-psd уже отдаёт opacity в диапазоне 0..1 (100% = 1) — не делим повторно.
      opacity: typeof layer.opacity === 'number' ? layer.opacity : 1,
      visible,
    };
    const bm = psdBlendToFigma(layer.blendMode);
    const notes: string[] = [];
    let blendMode: string = bm.mode;
    if (!bm.kept || !settings.keepBlend) {
      if (layer.blendMode && layer.blendMode !== 'normal') notes.push('blendConverted');
      blendMode = 'NORMAL';
    }
    if (layer.children) {
      const groupIndex = layers.length;
      layers.push({ ...base, kind: 'group', leaf: false, blendMode, notes });
      const kids: any[] = layer.children;
      let i = 0;
      for (const child of kids) {
        await walk(child, key, i);
        i++;
      }
      if (layers.length === groupIndex + 1) {
        layers.pop();
        skipped++;
        unsupported++;
      }
      return;
    }
    const isText = !!(layer.text && layer.text.text);
    if (isText && settings.keepText) {
      layers.push({ ...base, kind: 'text', text: textPayloadOf(layer, scale), leaf: true, blendMode, notes });
      return;
    }
    const canvas: HTMLCanvasElement | undefined = layer.canvas;
    if (!canvas || canvas.width === 0 || canvas.height === 0) {
      skipped++;
      unsupported++;
      return;
    }
    try {
      let work = canvas;
      const maskCanvas: HTMLCanvasElement | undefined = layer.mask && layer.mask.canvas;
      if (maskCanvas) {
        if (settings.bakeMasks) applyMask(work, maskCanvas);
        else notes.push('maskIgnored');
      }
      const plan = planEffects(layer.effects, settings.keepEffects);
      let pad = 0;
      if (plan.drop) {
        const baked = bakeDropShadow(work, plan.drop);
        work = baked.canvas;
        pad = baked.pad;
      }
      if (plan.glow) {
        const baked = bakeGlow(work, plan.glow);
        work = baked.canvas;
        pad += baked.pad;
      }
      if (plan.skipped) notes.push('effectsSkipped');
      if (isText) notes.push('rasterized');
      // Ограничиваем только текстуру. Размер и положение узла остаются в масштабе документа.
      const targetWidth = Math.max(1, sx(work.width));
      const targetHeight = Math.max(1, sx(work.height));
      const oversized = Math.max(targetWidth, targetHeight) > maxImageSide;
      const pngScale = oversized ? maxImageSide / Math.max(work.width, work.height) : scale;
      const out = scaledCanvas(work, pngScale);
      const png = await canvasToPngBytes(out);
      if (oversized) reduced++;
      layers.push({
        ...base,
        kind: 'image',
        leaf: true,
        blendMode,
        notes,
        png,
        x: Math.max(0, base.x - sx(pad)),
        y: Math.max(0, base.y - sx(pad)),
        w: targetWidth,
        h: targetHeight,
        effects: plan.figma.length > 0 ? plan.figma : undefined,
      });
    } catch {
      // Ошибка маски, эффекта или кодирования одного растра не блокирует соседей.
      skipped++;
      unsupported++;
    }
  };
  let i = 0;
  for (const child of psd.children ?? []) {
    await walk(child, null, i);
    i++;
  }
  if (unsupported) warnings.push({ key: 'warn.unsupported', params: { count: unsupported } });
  if (reduced) warnings.push({ key: 'warn.reduced', params: { count: reduced } });
  return {
    info: { name: file.name, width: psd.width, height: psd.height, layerCount, bytes: file.size, isPsb, preview },
    layers,
    skipped,
    warnings,
  };
}