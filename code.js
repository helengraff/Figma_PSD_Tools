"use strict";
(() => {
  var __defProp = Object.defineProperty;
  var __defProps = Object.defineProperties;
  var __getOwnPropDescs = Object.getOwnPropertyDescriptors;
  var __getOwnPropSymbols = Object.getOwnPropertySymbols;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __propIsEnum = Object.prototype.propertyIsEnumerable;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __spreadValues = (a, b) => {
    for (var prop in b || (b = {}))
      if (__hasOwnProp.call(b, prop))
        __defNormalProp(a, prop, b[prop]);
    if (__getOwnPropSymbols)
      for (var prop of __getOwnPropSymbols(b)) {
        if (__propIsEnum.call(b, prop))
          __defNormalProp(a, prop, b[prop]);
      }
    return a;
  };
  var __spreadProps = (a, b) => __defProps(a, __getOwnPropDescs(b));

  // src/import-figma.ts
  var FONT_FALLBACK = { family: "Inter", style: "Regular" };
  function hexToRgb(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
    if (!m) return { r: 1, g: 1, b: 1 };
    const n = parseInt(m[1], 16);
    return { r: (n >> 16 & 255) / 255, g: (n >> 8 & 255) / 255, b: (n & 255) / 255 };
  }
  function applySectionColor(node, color) {
    if (!color) return;
    try {
      node.fills = [{ type: "SOLID", color: hexToRgb(color) }];
    } catch (e) {
    }
  }
  function createRootFrameForImport(msg) {
    if (![msg.docW, msg.docH, msg.totalLayers].every((n) => Number.isFinite(n) && n > 0)) {
      throw new Error("err.emptyDoc");
    }
    const root = figma.createFrame();
    root.name = msg.docName;
    root.fills = [];
    root.clipsContent = true;
    try {
      root.resize(msg.docW, msg.docH);
    } catch (error) {
      root.remove();
      throw error;
    }
    root.x = Math.round(figma.viewport.center.x - root.width / 2);
    root.y = Math.round(figma.viewport.center.y - root.height / 2);
    return {
      settings: msg.settings,
      docName: msg.docName,
      docW: msg.docW,
      docH: msg.docH,
      root,
      nodeMap: /* @__PURE__ */ new Map(),
      placeholders: [],
      leafKeys: [],
      total: Math.max(msg.totalLayers, 1),
      done: 0,
      report: { imported: 0, rasterized: 0, keptText: 0, converted: 0, skipped: 0, warnings: [], notes: [] },
      fontFallbacks: 0
    };
  }
  function toFigmaEffect(p) {
    const base = {
      color: { r: p.color.r, g: p.color.g, b: p.color.b, a: 1 },
      offset: p.offset,
      radius: p.radius,
      spread: p.spread,
      visible: true,
      blendMode: "NORMAL"
    };
    return p.type === "INNER_SHADOW" ? __spreadProps(__spreadValues({}, base), { type: "INNER_SHADOW" }) : __spreadProps(__spreadValues({}, base), { type: "DROP_SHADOW" });
  }
  async function loadTextFont(ctx, fontName) {
    if (fontName) {
      const candidates = [];
      const dash = fontName.lastIndexOf("-");
      if (dash > 0 && dash < fontName.length - 1) {
        candidates.push({ family: fontName.slice(0, dash), style: fontName.slice(dash + 1) });
      }
      candidates.push({ family: fontName, style: "Regular" });
      for (const style of ["Bold", "Medium", "Semibold"]) {
        candidates.push({ family: fontName, style });
      }
      for (const candidate of candidates) {
        try {
          await figma.loadFontAsync(candidate);
          return candidate;
        } catch (e) {
        }
      }
      ctx.fontFallbacks++;
    }
    try {
      await figma.loadFontAsync(FONT_FALLBACK);
      return FONT_FALLBACK;
    } catch (e) {
      return FONT_FALLBACK;
    }
  }
  async function createTextNode(ctx, layer) {
    const t = layer.text;
    const font = await loadTextFont(ctx, t ? t.fontName : null);
    const textNode = figma.createText();
    textNode.fontName = font;
    textNode.characters = t && t.characters ? t.characters : " ";
    const size = t && t.fontSize && t.fontSize > 0 ? t.fontSize : 12;
    textNode.fontSize = Math.min(Math.max(size, 1), 4096);
    if (t && t.color) textNode.fills = [{ type: "SOLID", color: t.color }];
    if (t && (t.align === "LEFT" || t.align === "CENTER" || t.align === "RIGHT" || t.align === "JUSTIFIED")) {
      textNode.textAlignHorizontal = t.align;
    }
    textNode.name = layer.name;
    textNode.textAutoResize = "WIDTH_AND_HEIGHT";
    const ink = textNode.absoluteRenderBounds;
    const box = textNode.absoluteBoundingBox;
    const anchor = (t == null ? void 0 : t.align) === "RIGHT" ? 1 : (t == null ? void 0 : t.align) === "CENTER" ? 0.5 : 0;
    const width = ink ? ink.width : textNode.width;
    const height = ink ? ink.height : textNode.height;
    const insetX = ink && box ? ink.x - box.x : 0;
    const insetY = ink && box ? ink.y - box.y : 0;
    const x = layer.x + (layer.w - width) * anchor - insetX;
    const y = layer.y + (layer.h - height) / 2 - insetY;
    if (ctx.settings.frameMode === "doc") {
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
  function createImageNode(ctx, layer) {
    var _a;
    if (!((_a = layer.png) == null ? void 0 : _a.byteLength)) return null;
    let img;
    try {
      img = figma.createImage(layer.png);
    } catch (e) {
      return null;
    }
    const frame = figma.createFrame();
    frame.name = layer.name;
    frame.clipsContent = true;
    frame.fills = [];
    if (ctx.settings.frameMode === "doc") {
      frame.resize(ctx.docW, ctx.docH);
      frame.x = 0;
      frame.y = 0;
    } else {
      frame.resize(Math.max(layer.w, 1), Math.max(layer.h, 1));
      frame.x = layer.x;
      frame.y = layer.y;
    }
    const paint = { type: "IMAGE", imageHash: img.hash, scaleMode: "FILL" };
    if (ctx.settings.frameMode === "doc") {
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
  async function handleLayerPayload(ctx, layer) {
    var _a, _b, _c;
    const parent = layer.parentKey ? (_a = ctx.nodeMap.get(layer.parentKey)) != null ? _a : ctx.root : ctx.root;
    let node;
    if (layer.kind === "group") {
      const ph = figma.createFrame();
      ph.name = layer.name;
      ph.resize(Math.max(ctx.docW, 1), Math.max(ctx.docH, 1));
      ph.x = 0;
      ph.y = 0;
      ph.clipsContent = false;
      ph.fills = [];
      ph.opacity = Math.min(Math.max(layer.opacity, 0), 1);
      try {
        ph.blendMode = layer.blendMode;
      } catch (e) {
      }
      ph.visible = layer.visible;
      parent.appendChild(ph);
      ctx.nodeMap.set(layer.key, ph);
      ctx.placeholders.push({ key: layer.key, node: ph, parent, index: parent.children.indexOf(ph) });
      const gNotes = (_b = layer.notes) != null ? _b : [];
      for (const n of gNotes) {
        if (!ctx.report.notes.includes(n)) ctx.report.notes.push(n);
      }
      ctx.report.imported++;
      ctx.done++;
      return;
    }
    if (layer.kind === "text" && layer.text) {
      node = await createTextNode(ctx, layer);
    } else {
      const imageNode = createImageNode(ctx, layer);
      if (!imageNode) {
        ctx.report.skipped++;
        if (!ctx.report.warnings.includes("warn.image")) ctx.report.warnings.push("warn.image");
        ctx.done++;
        return;
      }
      node = imageNode;
    }
    node.opacity = Math.min(Math.max(layer.opacity, 0), 1);
    try {
      node.blendMode = layer.blendMode;
    } catch (e) {
    }
    node.visible = layer.visible;
    if (layer.effects && layer.effects.length > 0) {
      try {
        node.effects = layer.effects.map(toFigmaEffect);
      } catch (e) {
      }
    }
    parent.appendChild(node);
    ctx.nodeMap.set(layer.key, node);
    if (layer.leaf && layer.visible) ctx.leafKeys.push(layer.key);
    const notes = (_c = layer.notes) != null ? _c : [];
    for (const n of notes) {
      if (!ctx.report.notes.includes(n)) ctx.report.notes.push(n);
    }
    if (layer.kind === "text" && layer.text) ctx.report.keptText++;
    else ctx.report.imported++;
    if (notes.includes("rasterized")) ctx.report.rasterized++;
    if (notes.includes("blendConverted")) ctx.report.converted++;
    ctx.done++;
  }
  function finishImport(ctx) {
    if (ctx.fontFallbacks > 0) {
      ctx.report.notes.push("fontFallback:" + String(ctx.fontFallbacks));
    }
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
        p.node.resize(1, 1);
        p.node.clipsContent = false;
      }
    }
    ctx.root.name = ctx.docName;
    return ctx.report;
  }

  // src/blendmap.ts
  function figmaBlendToPsd(mode) {
    var _a;
    const map = {
      NORMAL: "normal",
      MULTIPLY: "multiply",
      SCREEN: "screen",
      OVERLAY: "overlay",
      DARKEN: "darken",
      LIGHTEN: "lighten",
      COLOR_DODGE: "colorDodge",
      COLOR_BURN: "colorBurn",
      HARD_LIGHT: "hardLight",
      SOFT_LIGHT: "softLight",
      DIFFERENCE: "difference",
      HUE: "hue",
      SATURATION: "saturation",
      COLOR: "color",
      LUMINOSITY: "luminosity",
      PASS_THROUGH: "passThrough"
    };
    if (!mode) return "normal";
    return (_a = map[mode]) != null ? _a : "normal";
  }

  // src/export-figma.ts
  var EXPORT_TYPES = ["FRAME", "GROUP", "COMPONENT", "INSTANCE"];
  function validateExportSelection() {
    const sel = figma.currentPage.selection;
    if (sel.length === 0) return { ok: false, reason: "noSelection" };
    if (sel.length > 1) return { ok: false, reason: "multi", count: sel.length };
    const node = sel[0];
    if (EXPORT_TYPES.indexOf(node.type) === -1) {
      return { ok: false, reason: "badType", nodeType: node.type };
    }
    if (!node.visible || !hasChildren(node) || !node.children.some((child) => child.visible) && !visibleFillsOf(node).length) {
      return { ok: false, reason: "empty" };
    }
    if (!node.absoluteBoundingBox || node.width < 1 || node.height < 1 || node.width > 3e4 || node.height > 3e4) {
      return { ok: false, reason: "size" };
    }
    return { ok: true, nodeName: node.name, nodeType: node.type, width: node.width, height: node.height };
  }
  function isTextLike(node) {
    return node.type === "TEXT";
  }
  function hasChildren(node) {
    return "children" in node && Array.isArray(node.children);
  }
  function fillsOf(node) {
    const fills = node.fills;
    return Array.isArray(fills) ? fills.slice() : [];
  }
  function effectsOf(node) {
    const effects = node.effects;
    return Array.isArray(effects) ? effects.slice() : [];
  }
  function canExportAsText(node) {
    const rangeFills = node.getRangeFills(0, node.characters.length);
    return node.fontName !== figma.mixed && node.fontSize !== figma.mixed && node.characters.trim().length > 0 && effectsOf(node).length === 0 && rangeFills !== figma.mixed && rangeFills.length === 1;
  }
  function postscriptNameOf(font) {
    const withPs = font;
    if (typeof withPs.postscriptName === "string" && withPs.postscriptName) return withPs.postscriptName;
    if (font.family) return font.style ? font.family + "-" + font.style : font.family;
    return null;
  }
  function textPayloadOf(node) {
    const font = node.fontName;
    let color = null;
    const fills = fillsOf(node);
    const fill = fills[0];
    if (fill && fill.type === "SOLID") color = fill.color;
    let align = null;
    const ta = node.textAlignHorizontal;
    if (ta === "LEFT" || ta === "CENTER" || ta === "RIGHT" || ta === "JUSTIFIED") {
      align = ta;
    }
    const rawSize = node.fontSize;
    const size = typeof rawSize === "number" ? Number(rawSize) : Number.NaN;
    const fontSize = Number.isFinite(size) && size > 0 ? size : null;
    return {
      characters: node.characters,
      fontName: font.family,
      postscriptName: postscriptNameOf(font),
      fontSize,
      color,
      align
    };
  }
  function visibleFillsOf(node) {
    return fillsOf(node).filter((f) => f.visible !== false);
  }
  async function exportPng(node, useAbsoluteBounds = false) {
    const raw = await node.exportAsync({ format: "PNG", useAbsoluteBounds, constraint: { type: "SCALE", value: 1 } });
    return raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  }
  function renderBoxOf(node) {
    var _a;
    const withRenderBounds = node;
    const box = (_a = withRenderBounds.absoluteRenderBounds) != null ? _a : node.absoluteBoundingBox;
    if (box) return box;
    const t = node.absoluteTransform;
    return { x: t[0][2], y: t[1][2], width: node.width, height: node.height };
  }
  async function collectExportPayload(root, options) {
    const rootBox = root.absoluteBoundingBox;
    if (!rootBox) throw new Error("\u0423 \u043A\u043E\u0440\u043D\u0435\u0432\u043E\u0433\u043E \u043A\u043E\u043D\u0442\u0435\u0439\u043D\u0435\u0440\u0430 \u043D\u0435\u0442 \u0430\u0431\u0441\u043E\u043B\u044E\u0442\u043D\u044B\u0445 \u0433\u0440\u0430\u043D\u0438\u0446");
    const compositePng = await exportPng(root, true);
    const nodes = await collectChildren(root, options, rootBox);
    if (visibleFillsOf(root).length > 0) {
      nodes.unshift({
        name: root.name + " \u2014 \u0444\u043E\u043D",
        kind: "image",
        x: 0,
        y: 0,
        w: Math.round(rootBox.width),
        h: Math.round(rootBox.height),
        opacity: "opacity" in root ? root.opacity : 1,
        blendMode: "blendMode" in root ? figmaBlendToPsd(root.blendMode) : "normal",
        png: compositePng
      });
    }
    return {
      frameName: root.name,
      width: Number.isFinite(root.width) ? Math.round(root.width) : 1,
      height: Number.isFinite(root.height) ? Math.round(root.height) : 1,
      compositePng,
      nodes
    };
  }
  async function collectChildren(parent, options, rootBox) {
    const raw = Array.isArray(parent.children) ? parent.children : [];
    const kids = raw.filter((c) => c && c.visible);
    const out = [];
    for (const kid of kids) {
      out.push(await collectNode(kid, options, rootBox));
    }
    return out;
  }
  async function collectNode(node, options, rootBox) {
    const blend = "blendMode" in node ? figmaBlendToPsd(node.blendMode) : "normal";
    const nodeBox = renderBoxOf(node);
    const base = {
      name: node.name,
      x: Math.round(nodeBox.x - rootBox.x),
      y: Math.round(nodeBox.y - rootBox.y),
      w: Math.round(nodeBox.width),
      h: Math.round(nodeBox.height),
      opacity: "opacity" in node ? node.opacity : 1,
      blendMode: blend
    };
    if (isTextLike(node) && options.textAsText && canExportAsText(node)) {
      const png = await exportPng(node);
      return Object.assign(base, { kind: "text", text: textPayloadOf(node), png });
    }
    if (hasChildren(node)) {
      const kids = node.children.filter((c) => c && c.visible);
      if (kids.length > 0) {
        const children = await collectChildren(node, options, rootBox);
        if (visibleFillsOf(node).length > 0) {
          children.unshift(Object.assign({}, base, { kind: "image", png: await exportPng(node) }));
        }
        return Object.assign(base, { kind: "group", children });
      }
    }
    return Object.assign(base, { kind: "image", png: await exportPng(node) });
  }

  // src/assets-figma.ts
  var ASSETS_SECTION_NAME = "Assets";
  var SECTION_PADDING = 80;
  function layoutGrid(items, options) {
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
      x: i % cols * (cellW + gap),
      y: Math.floor(i / cols) * (cellH + gap)
    }));
  }
  function basePrefix(name) {
    const m = name.match(/^(.*?[^\d\s_.\-]+)[\s_.\-]*\d+\s*$/);
    return (m ? m[1] : name).toLowerCase();
  }
  function sortForCompact(items) {
    const groups = /* @__PURE__ */ new Map();
    for (const it of items) {
      const key = basePrefix(it.name);
      const arr = groups.get(key);
      if (arr) arr.push(it);
      else groups.set(key, [it]);
    }
    const bySize = (a, b) => b.height - a.height || b.width * b.height - a.width * a.height;
    for (const arr of groups.values()) arr.sort(bySize);
    const sorted = Array.from(groups.entries()).sort(
      (a, b) => b[1].reduce((s, n) => s + n.width * n.height, 0) - a[1].reduce((s, n) => s + n.width * n.height, 0)
    );
    return sorted.flatMap(([, arr]) => arr);
  }
  function packCompact(sorted, columns, gap) {
    const boxes = sorted.map((node, index) => ({
      index,
      width: Math.max(1, node.width),
      height: Math.max(1, node.height)
    }));
    const area = boxes.reduce((sum, b) => sum + (b.width + gap) * (b.height + gap), 0);
    const ratios = boxes.map((b) => b.width / Math.max(1, b.height)).sort((a, b) => a - b);
    const medianRatio = ratios.length > 0 ? ratios[Math.floor(ratios.length / 2)] : 1;
    const maxW = boxes.reduce((m, b) => Math.max(m, b.width), 1);
    const targetW = Math.max(
      maxW,
      Math.sqrt(area * Math.max(0.25, Math.min(4, medianRatio))) * Math.sqrt(Math.max(1, columns) / 3)
    );
    const positions = new Array(sorted.length);
    const placed = [];
    boxes.sort((a, b) => b.height - a.height || b.width - a.width || a.index - b.index);
    for (const box of boxes) {
      const candidates = Array.from(/* @__PURE__ */ new Set([0, ...placed.map((p) => p.x + p.width + gap)])).filter(
        (x) => x + box.width <= targetW + 1e-3
      );
      let bestX = 0;
      let bestY = Infinity;
      for (const x of candidates) {
        let y = 0;
        for (const p of placed) {
          if (x < p.x + p.width + gap && x + box.width + gap > p.x && y < p.y + p.height + gap && y + box.height + gap > p.y) {
            y = p.y + p.height + gap;
          }
        }
        if (y < bestY || y === bestY && x < bestX) {
          bestX = x;
          bestY = y;
        }
      }
      if (!Number.isFinite(bestY)) {
        bestX = placed.reduce((m, p) => Math.max(m, p.x + p.width + gap), 0);
        bestY = 0;
      }
      positions[box.index] = { node: sorted[box.index], x: bestX, y: bestY };
      placed.push({ x: bestX, y: bestY, width: box.width, height: box.height });
      placed.sort((a, b) => a.y - b.y || a.x - b.x);
    }
    return positions;
  }
  function boundsOf(list) {
    let w = 1;
    let h = 1;
    for (const p of list) {
      w = Math.max(w, p.x + p.node.width);
      h = Math.max(h, p.y + p.node.height);
    }
    return { w, h };
  }
  function layoutCompact(items, options) {
    const gap = Math.max(0, options.gap);
    const sorted = sortForCompact(items);
    if (sorted.length > 150) return layoutGrid(items, options);
    const packed = packCompact(sorted, Math.max(1, Math.floor(options.columns)), gap);
    const grid = layoutGrid(items, options);
    const pb = boundsOf(packed);
    const gb = boundsOf(grid);
    return pb.w * pb.h <= gb.w * gb.h ? packed : grid;
  }
  var CONTAINER_TYPES = ["FRAME", "GROUP", "COMPONENT", "COMPONENT_SET", "INSTANCE", "SECTION"];
  function isContainer(node) {
    return CONTAINER_TYPES.indexOf(node.type) !== -1 && "children" in node;
  }
  function isStructuralContainer(node) {
    if (!isContainer(node)) return false;
    if (node.type === "GROUP") return true;
    return node.name.trim().length === 0;
  }
  function flattenAssetNode(node) {
    if (isStructuralContainer(node) && node.children.length > 0) {
      return node.children.flatMap(flattenAssetNode);
    }
    return [node];
  }
  function resolveAssetItems(nodes) {
    const first = nodes[0];
    if (nodes.length === 1 && first && isContainer(first) && first.children.length > 0) {
      return first.children.flatMap(flattenAssetNode);
    }
    return nodes.flatMap(flattenAssetNode);
  }
  function selectionAnchor(nodes) {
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
  function createAssetsSection(options, nodes, anchor) {
    const items = resolveAssetItems(nodes.filter((n) => n.visible)).filter((n) => n.visible && (n.type !== "GROUP" || n.children.some((child) => child.visible)));
    if (!items.length) throw new Error("ast.empty");
    const section = figma.createSection();
    try {
      section.name = ASSETS_SECTION_NAME;
      applySectionColor(section, options.sectionColor);
      const placed = options.layout === "grid" ? layoutGrid(items, options) : layoutCompact(items, options);
      let maxX = 1;
      let maxY = 1;
      const pad = options.layout === "compact" ? Math.max(0, options.gap) : SECTION_PADDING;
      for (const p of placed) {
        const clone = p.node.clone();
        clone.visible = true;
        section.appendChild(clone);
        clone.x = Math.max(0, Math.round(p.x));
        clone.y = Math.max(0, Math.round(p.y));
        maxX = Math.max(maxX, p.x + p.node.width);
        maxY = Math.max(maxY, p.y + p.node.height);
      }
      section.resize(maxX + pad, maxY + pad);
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

  // src/main.ts
  figma.showUI(__html__, { width: 440, height: 680, themeColors: true });
  var session = { ctx: null, busy: false, failed: false };
  function post(msg) {
    figma.ui.postMessage(msg);
  }
  var queue = Promise.resolve();
  figma.ui.onmessage = (msg) => {
    queue = queue.then(() => dispatch(msg)).catch((e) => {
      session.busy = false;
      const importing = msg.type.startsWith("import");
      if (importing) {
        session.failed = true;
        session.ctx = null;
      }
      const reason = e instanceof Error ? e.message : "";
      const fallback = importing ? "err.import" : msg.type.startsWith("assets") ? "ast.failed" : "err.export";
      const message = ["err.emptyDoc", "ast.empty"].includes(reason) ? reason : fallback;
      post({ type: "error", message });
    });
  };
  async function dispatch(msg) {
    switch (msg.type) {
      case "importBegin": {
        session.failed = false;
        session.ctx = null;
        const settings = msg.settings;
        session.ctx = createRootFrameForImport({
          settings,
          docName: String(msg.docName),
          docW: Number(msg.docW),
          docH: Number(msg.docH),
          totalLayers: Number(msg.totalLayers)
        });
        session.busy = true;
        post({ type: "progress", phase: "import", done: 0, total: session.ctx.total });
        break;
      }
      case "importLayer": {
        if (session.failed) break;
        if (!session.busy || !session.ctx) throw new Error("import session missing");
        await handleLayerPayload(session.ctx, msg.layer);
        post({
          type: "progress",
          phase: "import",
          done: session.ctx.done,
          total: session.ctx.total
        });
        break;
      }
      case "importEnd": {
        if (session.failed) break;
        if (!session.busy || !session.ctx) throw new Error("import session missing");
        const report = finishImport(session.ctx);
        report.skipped += Number(msg.skipped) || 0;
        session.busy = false;
        post({ type: "importDone", report });
        break;
      }
      case "assetsFromImport": {
        const ctx = session.ctx;
        if (!ctx) throw new Error("import session missing");
        const nodes = [...ctx.root.children];
        const { section, count } = createAssetsSection(msg.options, nodes, ctx.root);
        post({ type: "assetsDone", count, sectionId: section.id });
        break;
      }
      case "assetsFromSelection": {
        const sel = figma.currentPage.selection;
        if (!sel.length) {
          post({ type: "error", message: "ast.needSelection" });
          break;
        }
        if (sel.some((n) => !("clone" in n) || n.type === "SECTION")) {
          post({ type: "error", message: "ast.unsupported" });
          break;
        }
        const nodes = [...sel];
        const anchor = selectionAnchor(nodes);
        const { section, count } = createAssetsSection(msg.options, nodes, anchor);
        post({ type: "assetsDone", count, sectionId: section.id });
        break;
      }
      case "exportValidate": {
        post(__spreadValues({ type: "exportValidateResult" }, validateExportSelection()));
        break;
      }
      case "exportStart": {
        const check = validateExportSelection();
        if (!check.ok) {
          post(__spreadProps(__spreadValues({ type: "exportValidateResult" }, check), { attempted: true }));
          break;
        }
        const node = figma.currentPage.selection[0];
        const payload = await collectExportPayload(node, msg.options);
        post({ type: "exportPayload", payload });
        break;
      }
      case "close": {
        figma.closePlugin();
        break;
      }
      default:
        break;
    }
  }
})();
