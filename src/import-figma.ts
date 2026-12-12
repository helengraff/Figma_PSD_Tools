// Создание нод Figma из данных импортированного PSD (часть 1: контекст, корневой фрейм, шрифты).
import { FigmaEffectPayload, ImportSettings, ImportReport, LayerPayload } from './types';

/** Временная заглушка для группы PSD: заменяется на figma.group в finishImport. */
export interface PlaceholderInfo {
  key: string;
  node: FrameNode;
  parent: BaseNode & ChildrenMixin;
  index: number;
}

export interface ImportCtx {
  settings: ImportSettings;
  docName: string;
  docW: number;
  docH: number;
  root: FrameNode;
  nodeMap: Map<string, SceneNode>;
  placeholders: PlaceholderInfo[];
  leafKeys: string[];
  total: number;
  done: number;
  report: ImportReport;
  fontFallbacks: number;
}

const FONT_FALLBACK: FontName = { family: 'Inter', style: 'Regular' };

export function hexToRgb(hex: string): RGB {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return { r: 1, g: 1, b: 1 };
  const n = parseInt(m[1], 16);
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };
}

export function applySectionColor(node: SectionNode | FrameNode, color: string | null): void {
  if (!color) return;
  try {
    node.fills = [{ type: 'SOLID', color: hexToRgb(color) }];
  } catch {
    // Нода может не поддерживать fill в текущей версии API - игнорируем.
  }
}

export function createRootFrameForImport(msg: {
  settings: ImportSettings;
  docName: string;
  docW: number;
  docH: number;
  totalLayers: number;
}): ImportCtx {
  if (![msg.docW, msg.docH, msg.totalLayers].every(n => Number.isFinite(n) && n > 0)) {
    throw new Error('err.emptyDoc');
  }
  const root = figma.createFrame();
  root.name = msg.docName;
  // Корневой фрейм всегда прозрачный: figma.createFrame() по умолчанию
  // создаёт белую заливку, а applySectionColor её возвращала бы обратно.
  root.fills = [];
  root.clipsContent = true;
  try {
    root.resize(msg.docW, msg.docH);
  } catch (error) {
    root.remove();
    throw error;
  }
  // Центрируем импортированный документ в текущем вьюпорте Figma.
  // Координаты выставляются уже после итоговых width/height и больше нигде не перезаписываются.
  root.x = Math.round(figma.viewport.center.x - root.width / 2);
  root.y = Math.round(figma.viewport.center.y - root.height / 2);
  return {
    settings: msg.settings,
    docName: msg.docName,
    docW: msg.docW,
    docH: msg.docH,
    root,
    nodeMap: new Map(),
    placeholders: [],
    leafKeys: [],
    total: Math.max(msg.totalLayers, 1),
    done: 0,
    report: { imported: 0, rasterized: 0, keptText: 0, converted: 0, skipped: 0, warnings: [], notes: [] },
    fontFallbacks: 0,
  };
}

function toFigmaEffect(p: FigmaEffectPayload): Effect {
  const base = {
    color: { r: p.color.r, g: p.color.g, b: p.color.b, a: 1 },
    offset: p.offset,
    radius: p.radius,
    spread: p.spread,
    visible: true,
    blendMode: 'NORMAL' as BlendMode,
  };
  return p.type === 'INNER_SHADOW'
    ? { ...base, type: 'INNER_SHADOW' }
    : { ...base, type: 'DROP_SHADOW' };
}

/**
 * Загружает шрифт по PostScript-имени из PSD ('Roboto-Bold', 'ArialMT' и т.п.).
 * Разбирает имя на family/style и пробует несколько вариантов; если ничего не найдено —
 * откатывается на Inter Regular и фиксирует замену в отчёте.
 */
async function loadTextFont(ctx: ImportCtx, fontName: string | null): Promise<FontName> {
  if (fontName) {
    const candidates: FontName[] = [];
    // PostScript-имя 'Family-Style' -> { family: 'Family', style: 'Style' }.
    const dash = fontName.lastIndexOf('-');
    if (dash > 0 && dash < fontName.length - 1) {
      candidates.push({ family: fontName.slice(0, dash), style: fontName.slice(dash + 1) });
    }
    candidates.push({ family: fontName, style: 'Regular' });
    for (const style of ['Bold', 'Medium', 'Semibold']) {
      candidates.push({ family: fontName, style });
    }
    for (const candidate of candidates) {
      try {
        await figma.loadFontAsync(candidate);
        return candidate;
      } catch {
        // Это начертание недоступно в Figma — пробуем следующее.
      }
    }
    // Шрифт из PSD не найден — откатываемся на Inter Regular.
    ctx.fontFallbacks++;
  }
  try {
    await figma.loadFontAsync(FONT_FALLBACK);
    return FONT_FALLBACK;
  } catch {
    return FONT_FALLBACK;
  }
}

async function createTextNode(ctx: ImportCtx, layer: LayerPayload): Promise<FrameNode | TextNode> {
  const t = layer.text;
  const font = await loadTextFont(ctx, t ? t.fontName : null);
  const textNode = figma.createText();
  textNode.fontName = font;
  textNode.characters = t && t.characters ? t.characters : ' ';
  const size = t && t.fontSize && t.fontSize > 0 ? t.fontSize : 12;
  textNode.fontSize = Math.min(Math.max(size, 1), 4096);
  if (t && t.color) textNode.fills = [{ type: 'SOLID', color: t.color }];
  if (t && (t.align === 'LEFT' || t.align === 'CENTER' || t.align === 'RIGHT' || t.align === 'JUSTIFIED')) {
    textNode.textAlignHorizontal = t.align;
  }
  textNode.name = layer.name;
  textNode.textAutoResize = 'WIDTH_AND_HEIGHT';
  // Измеряем глифы до добавления эффектов и обрезки родительским фреймом.
  const ink = textNode.absoluteRenderBounds;
  const box = textNode.absoluteBoundingBox;
  const anchor = t?.align === 'RIGHT' ? 1 : t?.align === 'CENTER' ? 0.5 : 0;
  const width = ink ? ink.width : textNode.width;
  const height = ink ? ink.height : textNode.height;
  const insetX = ink && box ? ink.x - box.x : 0;
  const insetY = ink && box ? ink.y - box.y : 0;
  const x = layer.x + (layer.w - width) * anchor - insetX;
  const y = layer.y + (layer.h - height) / 2 - insetY;
  if (ctx.settings.frameMode === 'doc') {
    const wrapper = figma.createFrame();
    wrapper.name = layer.name;
    wrapper.resize(ctx.docW, ctx.docH);
    wrapper.x = 0;
    wrapper.y = 0;
    wrapper.clipsContent = true;
    wrapper.fills = [];
    wrapper.appendChild(textNode);
    textNode.x = x;
    textNode.y = y;
    return wrapper;
  }
  textNode.x = x;
  textNode.y = y;
  return textNode;
}

function createImageNode(ctx: ImportCtx, layer: LayerPayload): FrameNode | null {
  if (!layer.png?.byteLength) return null;
  let img: Image;
  try {
    img = figma.createImage(layer.png);
  } catch {
    return null;
  }
  const frame = figma.createFrame();
  frame.name = layer.name;
  frame.clipsContent = true;
  frame.fills = [];
  if (ctx.settings.frameMode === 'doc') {
    frame.resize(ctx.docW, ctx.docH);
    frame.x = 0;
    frame.y = 0;
  } else {
    frame.resize(Math.max(layer.w, 1), Math.max(layer.h, 1));
    frame.x = layer.x;
    frame.y = layer.y;
  }
  const paint: ImagePaint = { type: 'IMAGE', imageHash: img.hash, scaleMode: 'FILL' };
  if (ctx.settings.frameMode === 'doc') {
    const rect = figma.createRectangle();
    rect.resize(Math.max(layer.w, 1), Math.max(layer.h, 1));
    rect.x = layer.x;
    rect.y = layer.y;
    rect.fills = [paint];
    frame.appendChild(rect);
  } else {
    frame.fills = [paint];
  }
  return frame;
}

export async function handleLayerPayload(ctx: ImportCtx, layer: LayerPayload): Promise<void> {
  const parent: BaseNode & ChildrenMixin = layer.parentKey
    ? ((ctx.nodeMap.get(layer.parentKey) as BaseNode & ChildrenMixin) ?? ctx.root)
    : ctx.root;
  let node: FrameNode | TextNode;
  if (layer.kind === 'group') {
    // Папка PSD: временный фрейм-заглушка, в finishImport заменяется на figma.group.
    const ph = figma.createFrame();
    ph.name = layer.name;
    ph.resize(Math.max(ctx.docW, 1), Math.max(ctx.docH, 1));
    ph.x = 0;
    ph.y = 0;
    ph.clipsContent = false;
    ph.fills = [];
    ph.opacity = Math.min(Math.max(layer.opacity, 0), 1);
    try {
      ph.blendMode = layer.blendMode as BlendMode;
    } catch {
      // режим может не поддерживаться типом ноды
    }
    ph.visible = layer.visible;
    parent.appendChild(ph);
    ctx.nodeMap.set(layer.key, ph);
    ctx.placeholders.push({ key: layer.key, node: ph, parent, index: parent.children.indexOf(ph) });
    const gNotes = layer.notes ?? [];
    for (const n of gNotes) {
      if (!ctx.report.notes.includes(n)) ctx.report.notes.push(n);
    }
    ctx.report.imported++;
    ctx.done++;
    return;
  }
  if (layer.kind === 'text' && layer.text) {
    node = await createTextNode(ctx, layer);
  } else {
    const imageNode = createImageNode(ctx, layer);
    if (!imageNode) {
      ctx.report.skipped++;
      if (!ctx.report.warnings.includes('warn.image')) ctx.report.warnings.push('warn.image');
      ctx.done++;
      return;
    }
    node = imageNode;
  }
  node.opacity = Math.min(Math.max(layer.opacity, 0), 1);
  try {
    node.blendMode = layer.blendMode as BlendMode;
  } catch {
    // режим может не поддерживаться типом ноды
  }
  node.visible = layer.visible;
  if (layer.effects && layer.effects.length > 0) {
    try {
      node.effects = layer.effects.map(toFigmaEffect);
    } catch {
      // эффекты могут не поддерживаться типом ноды
    }
  }
  parent.appendChild(node);
  ctx.nodeMap.set(layer.key, node);
  if (layer.leaf && layer.visible) ctx.leafKeys.push(layer.key);
  const notes = layer.notes ?? [];
  for (const n of notes) {
    if (!ctx.report.notes.includes(n)) ctx.report.notes.push(n);
  }
  if (layer.kind === 'text' && layer.text) ctx.report.keptText++;
  else ctx.report.imported++;
  if (notes.includes('rasterized')) ctx.report.rasterized++;
  if (notes.includes('blendConverted')) ctx.report.converted++;
  ctx.done++;
}

export function finishImport(ctx: ImportCtx): ImportReport {
  if (ctx.fontFallbacks > 0) {
    ctx.report.notes.push('fontFallback:' + String(ctx.fontFallbacks));
  }
  // Обрабатываем заглушки от вложенных к внешним: родители добавляются в очередь раньше детей.
  for (let i = ctx.placeholders.length - 1; i >= 0; i--) {
    const p = ctx.placeholders[i];
    const kids = [...p.node.children];
    if (kids.length > 0) {
      for (const k of kids) p.parent.appendChild(k);
      const group = figma.group(kids, p.parent, p.index);
      group.name = p.node.name;
      ctx.nodeMap.set(p.key, group);
      p.node.remove();
    } else {
      // Пустая группа остаётся фреймом 1x1 без клиппинга.
      p.node.resize(1, 1);
      p.node.clipsContent = false;
    }
  }
  ctx.root.name = ctx.docName;
  return ctx.report;
}

export { toFigmaEffect, loadTextFont };