// Рендер карточки файла, отчёта и статусов в UI.
import { Lang, translate } from './i18n';
import { LayerSize, PsdFileInfo, WarnItem } from './psd-read';
import { ImportReport, ImportSettings } from '../types';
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

export function renderSizeWarning(layers: LayerSize[], settings: ImportSettings, lang: Lang): void {
  const box = $('fileSizeWarning');
  const scale = settings.scalePct / 100;
  const large = layers.filter(layer => {
    if ((layer.hidden && !settings.importHidden) || (layer.text && settings.keepText)) return false;
    const pad = layer.padding[settings.keepEffects ? 1 : 0];
    return Math.round((layer.side + 2 * pad) * scale) > 4096;
  });
  box.classList.toggle('hidden', !large.length);
  const names = large.slice(0, 3).map(({ name }) => name.length > 26 ? name.slice(0, 25) + '…' : name);
  box.textContent = large.length ? translate(lang, 'warn.largeLayers', {
    count: large.length, names: names.join(', ') + (large.length > names.length ? '…' : ''),
  }) : '';
  box.title = large.map(layer => layer.name).join('\n');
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
  renderList($('repWarnings'), [
    ...warnings.map(w => translate(lang, w.key, w.params)),
    ...report.warnings.map(key => translate(lang, key)),
  ]);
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

// Цвет отмечен образцом, само поле наследует тему Figma.
export function paintColorSelect(select: HTMLSelectElement, hex: string | null): void {
  select.style.setProperty('--sel-color', hex || 'transparent');
}
