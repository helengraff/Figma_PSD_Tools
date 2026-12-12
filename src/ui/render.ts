// Рендер карточки файла, отчёта и статусов в UI.
import { Lang, translate } from './i18n';
import { PsdFileInfo, WarnItem } from './psd-read';
import { ImportReport } from '../types';
import { formatMB } from './util';
import { state } from './state';

export function $(id: string): HTMLElement {
  return document.getElementById(id) as HTMLElement;
}

export function renderFileCard(info: PsdFileInfo, lang: Lang): void {
  $('fileCard').classList.remove('hidden');
  $('fileName').textContent = info.name;
  $('fileMeta').textContent =
    info.width +
    '×' +
    info.height +
    ' px · ' +
    info.layerCount +
    ' ' +
    translate(lang, 'imp.layers') +
    ' · ' +
    formatMB(info.bytes);
  renderDropzonePreview(info);
}

/**
 * После загрузки PSD превью dropzone делится на две колонки:
 * слева — картинка превью с именем и размерами, справа — компактная зона выбора файла.
 */
function renderDropzonePreview(info: PsdFileInfo): void {
  const dropzone = $('dropzone');
  dropzone.classList.add('dropzone-split');
  $('dropPreview').classList.remove('hidden');
  state.psdPreview = info.preview ?? null;
  const img = $('dropPreviewImg') as HTMLImageElement;
  if (info.preview) {
    img.src = info.preview;
    img.classList.remove('hidden');
  } else {
    img.removeAttribute('src');
    img.classList.add('hidden');
  }
  $('dropPreviewName').textContent = info.name;
  $('dropPreviewSize').textContent = info.width + ' × ' + info.height + ' px';
}

export function renderWarnings(warnings: WarnItem[], lang: Lang): void {
  const box = $('fileWarnings');
  box.innerHTML = '';
  for (const w of warnings) {
    const li = document.createElement('li');
    li.textContent = translate(lang, w.key, w.params);
    box.appendChild(li);
  }
  box.classList.toggle('hidden', warnings.length === 0);
}

export function renderReport(report: ImportReport, lang: Lang, warnings: WarnItem[]): void {
  $('reportBox').classList.remove('hidden');
  $('repImported').textContent = String(report.imported);
  $('repKeptText').textContent = String(report.keptText);
  $('repRasterized').textContent = String(report.rasterized);
  $('repConverted').textContent = String(report.converted);
  $('repSkipped').textContent = String(report.skipped);
  renderList($('repWarnings'), warnings.map((w) => translate(lang, w.key, w.params)));
  const notes = report.notes.map((n) => {
    if (n.startsWith('fontFallback:')) {
      return translate(lang, 'note.fontFallback', { count: n.split(':')[1] });
    }
    const key = 'note.' + n;
    return translate(lang, key) === key ? n : translate(lang, key);
  });
  renderList($('repNotes'), notes);
}

function renderList(box: HTMLElement, items: string[]): void {
  box.innerHTML = '';
  for (const item of items) {
    const li = document.createElement('li');
    li.textContent = item;
    box.appendChild(li);
  }
  box.classList.toggle('hidden', items.length === 0);
  const title = box.previousElementSibling;
  if (title instanceof HTMLElement) title.classList.toggle('hidden', items.length === 0);
}

export function setProgress(pct: number | null, label: string): void {
  const wrap = $('progressWrap');
  wrap.classList.toggle('hidden', label === '');
  $('progressLabel').textContent = label;
  const bar = $('progressBar');
  if (pct === null) {
    bar.classList.add('indeterminate');
    bar.style.width = '40%';
  } else {
    bar.classList.remove('indeterminate');
    bar.style.width = Math.round(Math.min(100, Math.max(0, pct))) + '%';
  }
}

export function setStatus(text: string): void {
  $('status').textContent = text;
}

// Покрашивает select в выбранный цвет с контрастным текстом (единый стиль для обоих color-селектов).
export function paintColorSelect(select: HTMLSelectElement, hex: string | null): void {
  if (!hex) {
    select.style.removeProperty('--sel-color');
    select.style.removeProperty('--sel-fg');
    return;
  }
  select.style.setProperty('--sel-color', hex);
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  select.style.setProperty('--sel-fg', lum > 140 ? '#1e1e1e' : '#ffffff');
}