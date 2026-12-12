// Общие типы сообщений и настроек между UI (iframe) и main (sandbox).

export type Lang = 'ru' | 'en';

export interface ImportSettings {
  /** Размер фрейма слоя: границы слоя или размер документа PSD. */
  frameMode: 'bounds' | 'doc';
  /** Тени/свечения переносить в эффекты Figma (иначе запекать в пиксели). */
  keepEffects: boolean;
  /** Текст импортировать редактируемым (иначе растеризовать). */
  keepText: boolean;
  /** Скрытые слои импортировать и делать видимыми. */
  importHidden: boolean;
  /** Сохранять поддерживаемые режимы наложения (иначе NORMAL). */
  keepBlend: boolean;
  /** Запекать маски слоёв в альфа-канал. */
  bakeMasks: boolean;
  /** Масштаб импорта: 100 / 50 / 25. */
  scalePct: number;
  /** Цвет фона секции (#RRGGBB) или null. */
  sectionColor: string | null;
  /** Создать секцию ассетов при импорте. */
  makeAssets: boolean;
  assetLayout: 'grid' | 'compact';
  assetColumns: number;
  assetGap: number;
}

export interface ExportOptions {
  /** Экспортировать текст как текст в PSD (иначе растеризовать). */
  textAsText: boolean;
}

export interface AssetsOptions {
  layout: 'grid' | 'compact';
  columns: number;
  gap: number;
  sectionColor: string | null;
}

export interface FigmaEffectPayload {
  type: 'DROP_SHADOW' | 'INNER_SHADOW';
  color: { r: number; g: number; b: number };
  offset: { x: number; y: number };
  radius: number;
  spread: number;
}

export interface TextPayload {
  characters: string;
  /** PostScript-имя шрифта из PSD или null. */
  fontName: string | null;
  /** PostScript-имя шрифта Figma (для экспорта в PSD); у импорта из PSD не заполняется. */
  postscriptName?: string | null;
  fontSize: number | null;
  color: { r: number; g: number; b: number } | null;
  align: string | null;
}

export interface LayerPayload {
  key: string;
  parentKey: string | null;
  name: string;
  kind: 'group' | 'image' | 'text';
  /** Координаты в системе координат документа (с учётом масштаба). */
  x: number;
  y: number;
  w: number;
  h: number;
  docW: number;
  docH: number;
  opacity: number;
  /** Уже отображённый режим наложения Figma или 'NORMAL'. */
  blendMode: string;
  visible: boolean;
  effects?: FigmaEffectPayload[] | undefined;
  /** PNG-байты для kind='image' и растеризованного текста. */
  png?: Uint8Array | null;
  text?: TextPayload | null;
  /** Видимый leaf-слой (кандидат в ассеты). */
  leaf: boolean;
  /** Пометки для отчёта. */
  notes?: string[];
}

export interface ImportReport {
  imported: number;
  rasterized: number;
  keptText: number;
  converted: number;
  skipped: number;
  warnings: string[];
  notes: string[];
}

export interface ExportNodePayload {
  name: string;
  kind: 'group' | 'image' | 'text';
  x: number;
  y: number;
  w: number;
  h: number;
  opacity: number;
  blendMode: string;
  png?: Uint8Array | null;
  text?: TextPayload | null;
  children?: ExportNodePayload[];
}

export interface ExportPayload {
  compositePng: Uint8Array;
  frameName: string;
  width: number;
  height: number;
  nodes: ExportNodePayload[];
}