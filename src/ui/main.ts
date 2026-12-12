// Оркестрация UI: состояние, язык, вкладки, сбор настроек.
import { Lang, translate } from './i18n';
import { state } from './state';
import { ImportSettings } from '../types';
import { $, setStatus } from './render';

export const COLOR_HEX: Record<string, string> = {
  white: '#FFFFFF',
  light: '#D9D9D9',
  medium: '#8C8C8C',
  dark: '#4A4A4A',
  black: '#000000',
};

export function post(msg: Record<string, unknown>): void {
  parent.postMessage({ pluginMessage: msg }, '*');
}

export function t(key: string, params?: Record<string, string | number>): string {
  return translate(state.lang, key, params);
}

export function setStatusKey(key: string, params?: Record<string, string | number>): void {
  $('status').classList.toggle('error', /^(err\.|exp\.(empty|size|badType|multi)|ast\.(empty|failed|unsupported))/.test(key));
  state.statusKey = key;
  state.statusParams = params;
  setStatus(t(key, params));
}

export function setBusy(v: boolean): void {
  state.busy = v;
  ($('importBtn') as HTMLButtonElement).disabled = v || state.currentFile === null;
  ($('exportBtn') as HTMLButtonElement).disabled = v;
  ($('assetsBtn') as HTMLButtonElement).disabled = v;
}

export function applyLang(): void {
  for (const el of Array.from(document.querySelectorAll('[data-i18n]'))) {
    el.textContent = t(el.getAttribute('data-i18n') as string);
  }
  $('langBtn').textContent = state.lang === 'ru' ? 'EN' : 'RU';
  setStatus(t(state.statusKey, state.statusParams));
  document.documentElement.lang = state.lang;
}

export function switchTab(name: string): void {
  for (const btn of Array.from(document.querySelectorAll('.tab-btn'))) {
    btn.classList.toggle('active', (btn as HTMLElement).dataset.tab === name);
  }
  for (const panel of Array.from(document.querySelectorAll('.panel'))) {
    (panel as HTMLElement).classList.toggle('hidden', (panel as HTMLElement).id !== 'panel-' + name);
  }
  if (name === 'export') post({ type: 'exportValidate' });
}

export function readSettings(): ImportSettings {
  return {
    frameMode: ($('setFrameMode') as HTMLSelectElement).value === 'doc' ? 'doc' : 'bounds',
    keepEffects: ($('setEffects') as HTMLInputElement).checked,
    keepText: ($('setText') as HTMLInputElement).checked,
    importHidden: ($('setHidden') as HTMLInputElement).checked,
    keepBlend: ($('setBlend') as HTMLInputElement).checked,
    bakeMasks: ($('setMasks') as HTMLInputElement).checked,
    scalePct: Number(($('setScale') as HTMLSelectElement).value),
    sectionColor: COLOR_HEX[($('setSectionColor') as HTMLSelectElement).value] ?? null,
    makeAssets: ($('setMakeAssets') as HTMLInputElement).checked,
    assetLayout: ($('setAssetCompact') as HTMLInputElement).checked ? 'compact' : 'grid',
    assetColumns: Math.max(1, Number(($('setColumns') as HTMLInputElement).value) || 4),
    assetGap: Math.max(0, Number(($('setGap') as HTMLInputElement).value) || 0),
  };
}

export function readAssetsOptions(): Record<string, unknown> {
  return {
    layout: ($('astCompact') as HTMLInputElement).checked ? 'compact' : 'grid',
    columns: Math.max(1, Number(($('astColumns') as HTMLInputElement).value) || 4),
    gap: Math.max(0, Number(($('astGap') as HTMLInputElement).value) || 0),
    sectionColor: COLOR_HEX[($('astColor') as HTMLSelectElement).value] ?? null,
  };
}

export function currentLang(): Lang {
  return state.lang;
}