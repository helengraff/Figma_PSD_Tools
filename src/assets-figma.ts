// Создание секции ассетов и раскладки (grid / compact).
import { AssetsOptions } from './types';
import { applySectionColor } from './import-figma';

const ASSETS_SECTION_NAME = 'Assets';
const SECTION_PADDING = 80;

interface Placed {
  node: SceneNode;
  x: number;
  y: number;
}

function layoutGrid(items: SceneNode[], options: AssetsOptions): Placed[] {
  const cols = Math.max(1, Math.floor(options.columns));
  const gap = Math.max(0, options.gap);
  let cellW = 1;
  let cellH = 1;
  for (const it of items) {
    cellW = Math.max(cellW, it.width);
    cellH = Math.max(cellH, it.height);
  }
  return items.map((node, i) => ({
    node,
    x: (i % cols) * (cellW + gap),
    y: Math.floor(i / cols) * (cellH + gap),
  }));
}

/** Базовый префикс имени: отбрасываем цифры/суффиксы в конце («icon_12» → «icon»). */
function basePrefix(name: string): string {
  const m = name.match(/^(.*?[^\d\s_.\-]+)[\s_.\-]*\d+\s*$/);
  return (m ? m[1] : name).toLowerCase();
}

/** Сортировка: группы по префиксу рядом, внутри — по убыванию высоты/площади. */
function sortForCompact(items: SceneNode[]): SceneNode[] {
  const groups = new Map<string, SceneNode[]>();
  for (const it of items) {
    const key = basePrefix(it.name);
    const arr = groups.get(key);
    if (arr) arr.push(it);
    else groups.set(key, [it]);
  }
  const bySize = (a: SceneNode, b: SceneNode): number =>
    b.height - a.height || b.width * b.height - a.width * a.height;
  for (const arr of groups.values()) arr.sort(bySize);
  // Группы упорядочиваем по суммарной площади (крупные группы — в начало).
  const sorted = Array.from(groups.entries()).sort(
    (a, b) =>
      b[1].reduce((s, n) => s + n.width * n.height, 0) -
      a[1].reduce((s, n) => s + n.width * n.height, 0),
  );
  return sorted.flatMap(([, arr]) => arr);
}

interface Box {
  index: number;
  width: number;
  height: number;
}

interface PlacedBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Компактный упаковщик по образцу эталонного плагина (reference_plugin/code.ts):
 * боксы сортируются по убыванию высоты, для каждого перебираются кандидаты x
 * (левый край 0 и правый край уже размещённых боксов) с выбором наименьшего
 * свободного y. Индексы не выходят за границы массива (в отличие от старого
 * skyline), поэтому ошибка «cannot read property 'y' of undefined» исключена.
 */
function packCompact(sorted: SceneNode[], columns: number, gap: number): Placed[] {
  const boxes: Box[] = sorted.map((node, index) => ({
    index,
    width: Math.max(1, node.width),
    height: Math.max(1, node.height),
  }));
  const area = boxes.reduce((sum, b) => sum + (b.width + gap) * (b.height + gap), 0);
  const ratios = boxes.map((b) => b.width / Math.max(1, b.height)).sort((a, b) => a - b);
  const medianRatio = ratios.length > 0 ? ratios[Math.floor(ratios.length / 2)] : 1;
  const maxW = boxes.reduce((m, b) => Math.max(m, b.width), 1);
  const targetW = Math.max(
    maxW,
    Math.sqrt(area * Math.max(0.25, Math.min(4, medianRatio))) * Math.sqrt(Math.max(1, columns) / 3),
  );
  const positions: Placed[] = new Array(sorted.length);
  const placed: PlacedBox[] = [];
  boxes.sort((a, b) => b.height - a.height || b.width - a.width || a.index - b.index);
  for (const box of boxes) {
    const candidates = Array.from(new Set([0, ...placed.map((p) => p.x + p.width + gap)])).filter(
      (x) => x + box.width <= targetW + 0.001,
    );
    let bestX = 0;
    let bestY = Infinity;
    for (const x of candidates) {
      let y = 0;
      for (const p of placed) {
        if (
          x < p.x + p.width + gap &&
          x + box.width + gap > p.x &&
          y < p.y + p.height + gap &&
          y + box.height + gap > p.y
        ) {
          y = p.y + p.height + gap;
        }
      }
      if (y < bestY || (y === bestY && x < bestX)) {
        bestX = x;
        bestY = y;
      }
    }
    if (!Number.isFinite(bestY)) {
      // Страховка: x=0 всегда проходит фильтр (targetW >= maxW), ветка недостижима.
      bestX = placed.reduce((m, p) => Math.max(m, p.x + p.width + gap), 0);
      bestY = 0;
    }
    positions[box.index] = { node: sorted[box.index], x: bestX, y: bestY };
    placed.push({ x: bestX, y: bestY, width: box.width, height: box.height });
    placed.sort((a, b) => a.y - b.y || a.x - b.x);
  }
  return positions;
}

function boundsOf(list: Placed[]): { w: number; h: number } {
  let w = 1;
  let h = 1;
  for (const p of list) {
    w = Math.max(w, p.x + p.node.width);
    h = Math.max(h, p.y + p.node.height);
  }
  return { w, h };
}

function layoutCompact(items: SceneNode[], options: AssetsOptions): Placed[] {
  const gap = Math.max(0, options.gap);
  const sorted = sortForCompact(items);
  // Для больших наборов компактный поиск O(n²) — по образцу эталона берём сетку.
  if (sorted.length > 150) return layoutGrid(items, options);
  const packed = packCompact(sorted, Math.max(1, Math.floor(options.columns)), gap);
  const grid = layoutGrid(items, options);
  const pb = boundsOf(packed);
  const gb = boundsOf(grid);
  // Не занимаем больше суммарной площади холста, чем обычная сетка (логика эталона).
  return pb.w * pb.h <= gb.w * gb.h ? packed : grid;
}

export interface AnchorBox {
  x: number;
  y: number;
  width: number;
}

export interface AssetsResult {
  section: SectionNode;
  count: number;
}

const CONTAINER_TYPES = ['FRAME', 'GROUP', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE', 'SECTION'];

function isContainer(node: SceneNode): node is SceneNode & ChildrenMixin {
  return CONTAINER_TYPES.indexOf(node.type) !== -1 && 'children' in node;
}

/**
 * Структурный контейнер: GroupNode всегда (в Figma это «папка» без
 * визуального содержания), а также контейнеры без имени — их содержимое
 * должно попадать в Assets отдельными слоями, а не папкой целиком.
 */
function isStructuralContainer(node: SceneNode): node is SceneNode & ChildrenMixin {
  if (!isContainer(node)) return false;
  if (node.type === 'GROUP') return true;
  return node.name.trim().length === 0;
}

/** Рекурсивно разворачивает структурные контейнеры в конечные элементы. */
function flattenAssetNode(node: SceneNode): SceneNode[] {
  if (isStructuralContainer(node) && node.children.length > 0) {
    return node.children.flatMap(flattenAssetNode);
  }
  return [node];
}

/**
 * Если выделен один корневой контейнер (например, импортированный фрейм/группа
 * «nail_polish»), раскладываем его детей, а не контейнер как единый ассет.
 * Вложенные GroupNode/безымянные контейнеры разворачиваются рекурсивно,
 * чтобы в Assets попадали отдельные конечные слои, а не целые папки.
 */
function resolveAssetItems(nodes: SceneNode[]): SceneNode[] {
  const first = nodes[0];
  if (nodes.length === 1 && first && isContainer(first) && first.children.length > 0) {
    return first.children.flatMap(flattenAssetNode);
  }
  return nodes.flatMap(flattenAssetNode);
}

/** Объединяющая рамка выделения в координатах страницы — якорь секции «Ассеты». */
export function selectionAnchor(nodes: SceneNode[]): AnchorBox | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  for (const n of nodes) {
    const b = n.absoluteBoundingBox;
    if (!b) continue;
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.width);
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;
  return { x: minX, y: minY, width: maxX - minX };
}

export function createAssetsSection(
  options: AssetsOptions,
  nodes: SceneNode[],
  anchor: AnchorBox | null,
): AssetsResult {
  const items = resolveAssetItems(nodes.filter(n => n.visible)).filter(n =>
    n.visible && (n.type !== 'GROUP' || n.children.some(child => child.visible)));
  if (!items.length) throw new Error('ast.empty');
  const section = figma.createSection();
  try {
    section.name = ASSETS_SECTION_NAME;
    applySectionColor(section, options.sectionColor);
    const placed =
      options.layout === 'grid' ? layoutGrid(items, options) : layoutCompact(items, options);
    let maxX = 1;
    let maxY = 1;
    // В compact-режиме секция строго по границам элементов + внешний отступ gap.
    // В grid-режиме добавляем SECTION_PADDING сразу, чтобы resize не менял координаты детей.
    const pad = options.layout === 'compact' ? Math.max(0, options.gap) : SECTION_PADDING;
    for (const p of placed) {
      const clone = p.node.clone();
      clone.visible = true;
      section.appendChild(clone);
      // Координаты задаём после appendChild и не трогаем их дальше —
      // resize секции не перемещает детей, перезаписи в (0,0) нет.
      // Clamp к 0: координаты внутри секции не могут быть отрицательными.
      clone.x = Math.max(0, Math.round(p.x));
      clone.y = Math.max(0, Math.round(p.y));
      maxX = Math.max(maxX, p.x + p.node.width);
      maxY = Math.max(maxY, p.y + p.node.height);
    }
    section.resize(maxX + pad, maxY + pad);
    // Секция ставится справа от источника: source.x + source.width + 80, тот же y.
    if (anchor) {
      section.x = Math.round(anchor.x + anchor.width + SECTION_PADDING);
      section.y = Math.round(anchor.y);
    }
    return { section, count: items.length };
  } catch (error) {
    section.remove();
    throw error;
  }
}