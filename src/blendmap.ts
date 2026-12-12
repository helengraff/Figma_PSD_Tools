// Соответствие режимов наложения Photoshop -> Figma.

const PSD_TO_FIGMA: Record<string, BlendMode> = {
  normal: 'NORMAL',
  multiply: 'MULTIPLY',
  screen: 'SCREEN',
  overlay: 'OVERLAY',
  darken: 'DARKEN',
  lighten: 'LIGHTEN',
  colorDodge: 'COLOR_DODGE',
  colorBurn: 'COLOR_BURN',
  hardLight: 'HARD_LIGHT',
  softLight: 'SOFT_LIGHT',
  difference: 'DIFFERENCE',
  hue: 'HUE',
  saturation: 'SATURATION',
  color: 'COLOR',
  luminosity: 'LUMINOSITY',
};

export interface BlendMapResult {
  mode: BlendMode;
  /** Режим поддерживается Figma и сохранён без изменений. */
  kept: boolean;
}

/** Возвращает режим наложения Figma; неподдерживаемые -> NORMAL с пометкой. */
export function psdBlendToFigma(mode: string | undefined): BlendMapResult {
  if (!mode) return { mode: 'NORMAL', kept: true };
  const mapped = PSD_TO_FIGMA[mode];
  if (mapped) return { mode: mapped, kept: true };
  return { mode: 'NORMAL', kept: false };
}

/** Обратное соответствие для экспорта: Figma -> имя режима PSD. */
export function figmaBlendToPsd(mode: BlendMode | 'PASS_THROUGH' | undefined): string {
  const map: Record<string, string> = {
    NORMAL: 'normal',
    MULTIPLY: 'multiply',
    SCREEN: 'screen',
    OVERLAY: 'overlay',
    DARKEN: 'darken',
    LIGHTEN: 'lighten',
    COLOR_DODGE: 'colorDodge',
    COLOR_BURN: 'colorBurn',
    HARD_LIGHT: 'hardLight',
    SOFT_LIGHT: 'softLight',
    DIFFERENCE: 'difference',
    HUE: 'hue',
    SATURATION: 'saturation',
    COLOR: 'color',
    LUMINOSITY: 'luminosity',
    PASS_THROUGH: 'passThrough',
  };
  if (!mode) return 'normal';
  return map[mode] ?? 'normal';
}