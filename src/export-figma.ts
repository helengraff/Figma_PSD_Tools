// Валидация выделения и сбор данных для экспорта в PSD.
import { ExportNodePayload, ExportOptions, ExportPayload, TextPayload } from './types';
import { figmaBlendToPsd } from './blendmap';

const EXPORT_TYPES: string[] = ['FRAME', 'GROUP', 'COMPONENT', 'INSTANCE'];

export interface ExportValidation {
  ok: boolean;
  reason?: string;
  count?: number;
  nodeName?: string;
  nodeType?: string;
  width?: number;
  height?: number;
}

export function validateExportSelection(): ExportValidation {
  const sel = figma.currentPage.selection;
  if (sel.length === 0) return { ok: false, reason: 'noSelection' };
  if (sel.length > 1) return { ok: false, reason: 'multi', count: sel.length };
  const node = sel[0];
  if (EXPORT_TYPES.indexOf(node.type) === -1) {
    return { ok: false, reason: 'badType', nodeType: node.type };
  }
  if (!node.visible || !hasChildren(node) ||
      (!node.children.some(child => child.visible) && !visibleFillsOf(node).length)) {
    return { ok: false, reason: 'empty' };
  }
  if (!node.absoluteBoundingBox || node.width < 1 || node.height < 1 ||
      node.width > 30000 || node.height > 30000) {
    return { ok: false, reason: 'size' };
  }
  return { ok: true, nodeName: node.name, nodeType: node.type, width: node.width, height: node.height };
}

function isTextLike(node: SceneNode): node is TextNode {
  return node.type === 'TEXT';
}

function hasChildren(node: SceneNode): node is SceneNode & ChildrenMixin {
  return 'children' in node && Array.isArray((node as BaseNode & ChildrenMixin).children);
}

/**
 * Безопасное чтение fills: у GroupNode и части других типов ноды свойства fills
 * нет (undefined), поэтому прямой доступ/.slice() выбрасывает
 * «Cannot read properties of undefined (reading 'slice')».
 */
function fillsOf(node: SceneNode): Paint[] {
  const fills = (node as unknown as { fills?: unknown }).fills;
  return Array.isArray(fills) ? (fills as Paint[]).slice() : [];
}

/** Безопасное чтение effects (по той же причине, что и fillsOf). */
function effectsOf(node: SceneNode): Effect[] {
  const effects = (node as unknown as { effects?: unknown }).effects;
  return Array.isArray(effects) ? (effects as Effect[]).slice() : [];
}

function canExportAsText(node: TextNode): boolean {
  const rangeFills = node.getRangeFills(0, node.characters.length);
  return (
    node.fontName !== figma.mixed &&
    node.fontSize !== figma.mixed &&
    node.characters.trim().length > 0 &&
    effectsOf(node).length === 0 &&
    rangeFills !== figma.mixed &&
    rangeFills.length === 1
  );
}

/**
 * PostScript-имя шрифта для PSD: в рантайме Figma поле может отсутствовать
 * в типизации, но иногда присутствует — берём его, иначе выводим
 * «family-style» (совпадает с PostScript-именами большинства шрифтов).
 */
function postscriptNameOf(font: FontName): string | null {
  const withPs = font as FontName & { postscriptName?: unknown };
  if (typeof withPs.postscriptName === 'string' && withPs.postscriptName) return withPs.postscriptName;
  if (font.family) return font.style ? font.family + '-' + font.style : font.family;
  return null;
}

function textPayloadOf(node: TextNode): TextPayload {
  const font = node.fontName as FontName;
  let color: { r: number; g: number; b: number } | null = null;
  const fills = fillsOf(node);
  const fill = fills[0];
  if (fill && fill.type === 'SOLID') color = fill.color;
  let align: string | null = null;
  const ta = node.textAlignHorizontal;
  if (ta === 'LEFT' || ta === 'CENTER' || ta === 'RIGHT' || ta === 'JUSTIFIED') {
    align = ta;
  }
  // Реальный размер шрифта: Number(...) страхует от строковых/смешанных значений API.
  const rawSize: unknown = node.fontSize;
  const size = typeof rawSize === 'number' ? Number(rawSize) : Number.NaN;
  const fontSize = Number.isFinite(size) && size > 0 ? size : null;
  return {
    characters: node.characters,
    fontName: font.family,
    postscriptName: postscriptNameOf(font),
    fontSize,
    color,
    align,
  };
}

/** Видимые заливки ноды (для проверки «у фрейма есть свой фон»). */
function visibleFillsOf(node: SceneNode): Paint[] {
  return fillsOf(node).filter((f) => (f as { visible?: boolean }).visible !== false);
}

/** exportAsync рендерит ноду с учётом absoluteRenderBounds (тени/эффекты включительно). */
async function exportPng(node: SceneNode, useAbsoluteBounds = false): Promise<Uint8Array> {
  const raw = await node.exportAsync({ format: 'PNG', useAbsoluteBounds, constraint: { type: 'SCALE', value: 1 } });
  // exportAsync обязан вернуть Uint8Array, но на всякий случай нормализуем:
  // UI ожидает именно Uint8Array при разборе payload (иначе .buffer/.slice падает).
  return raw instanceof Uint8Array ? raw : new Uint8Array(raw as unknown as ArrayBuffer);
}

/**
 * Габариты ноды в системе координат документа.
 * Важно: absoluteRenderBounds используется и для нод, и для root - exportAsync
 * рендерит с учётом renderBounds (тени/эффекты), поэтому координаты PNG
 * совпадают с renderBounds, а не с boundingBox.
 */
function renderBoxOf(node: SceneNode): Rect {
  const withRenderBounds = node as SceneNode & { absoluteRenderBounds?: Rect | null };
  const box = withRenderBounds.absoluteRenderBounds ?? node.absoluteBoundingBox;
  if (box) return box;
  const t = node.absoluteTransform;
  return { x: t[0][2], y: t[1][2], width: node.width, height: node.height };
}

export async function collectExportPayload(root: SceneNode, options: ExportOptions): Promise<ExportPayload> {
  // Начало координат PSD-документа - левый верхний угол root.absoluteBoundingBox
  // (размер документа задаётся как root.width/root.height).
  const rootBox = root.absoluteBoundingBox;
  if (!rootBox) throw new Error('У корневого контейнера нет абсолютных границ');
  // Figma композитит маски, эффекты и вложенные группы в границах документа.
  const compositePng = await exportPng(root, true);
  const nodes = await collectChildren(root as SceneNode & ChildrenMixin, options, rootBox);
  // Если у самого root есть видимая заливка - она становится нижним слоем документа.
  if (visibleFillsOf(root).length > 0) {
    nodes.unshift({
      name: root.name + ' — фон',
      kind: 'image',
      x: 0,
      y: 0,
      w: Math.round(rootBox.width),
      h: Math.round(rootBox.height),
      opacity: 'opacity' in root ? (root as FrameNode).opacity : 1,
      blendMode: 'blendMode' in root ? figmaBlendToPsd((root as FrameNode).blendMode) : 'normal',
      png: compositePng,
    });
  }
  return {
    frameName: root.name,
    width: Number.isFinite(root.width) ? Math.round(root.width) : 1,
    height: Number.isFinite(root.height) ? Math.round(root.height) : 1,
    compositePng,
    nodes,
  };
}

async function collectChildren(
  parent: BaseNode & ChildrenMixin,
  options: ExportOptions,
  rootBox: Rect,
): Promise<ExportNodePayload[]> {
  // children может отсутствовать/быть не массивом у нестандартных нод - не падаем.
  const raw = Array.isArray(parent.children) ? parent.children : [];
  const kids = raw.filter((c) => c && c.visible);
  const out: ExportNodePayload[] = [];
  // Порядок слоёв в ag-psd (снизу вверх) совпадает с порядком children в Figma,
  // поэтому обходим прямо, БЕЗ разворота массива.
  for (const kid of kids) {
    out.push(await collectNode(kid, options, rootBox));
  }
  return out;
}

async function collectNode(node: SceneNode, options: ExportOptions, rootBox: Rect): Promise<ExportNodePayload> {
  const blend = 'blendMode' in node ? figmaBlendToPsd((node as FrameNode).blendMode) : 'normal';
  // left/top - АБСОЛЮТНЫЕ координаты относительно корневого контейнера (root),
  // а не локальные внутри родительской группы/фрейма: никакого ox/oy.
  const nodeBox = renderBoxOf(node);
  const base = {
    name: node.name,
    x: Math.round(nodeBox.x - rootBox.x),
    y: Math.round(nodeBox.y - rootBox.y),
    w: Math.round(nodeBox.width),
    h: Math.round(nodeBox.height),
    opacity: 'opacity' in node ? (node as FrameNode).opacity : 1,
    blendMode: blend,
  };
  if (isTextLike(node) && options.textAsText && canExportAsText(node)) {
    // PNG-рендер текста прикладываем как растровую подложку: Photoshop
    // показывает точный рендер сразу при открытии файла, не пересобирая шрифт.
    const png = await exportPng(node);
    return Object.assign(base, { kind: 'text' as const, text: textPayloadOf(node), png });
  }
  if (hasChildren(node)) {
    const kids = node.children.filter((c) => c && c.visible);
    if (kids.length > 0) {
      const children = await collectChildren(node, options, rootBox);
      // Если у фрейма/компонента есть видимая заливка - добавляем её растровым
      // слоем ПЕРВЫМ (самым нижним) слоем внутри папки, иначе фон теряется.
      if (visibleFillsOf(node).length > 0) {
        children.unshift(Object.assign({}, base, { kind: 'image' as const, png: await exportPng(node) }));
      }
      return Object.assign(base, { kind: 'group' as const, children });
    }
    // Контейнер без видимых дочерних нод (картинка может быть в его fills) -
    // экспортируем как обычный растровый слой, а не пустую папку.
  }
  return Object.assign(base, { kind: 'image' as const, png: await exportPng(node) });
}