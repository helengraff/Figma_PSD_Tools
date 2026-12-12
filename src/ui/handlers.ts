// Обработчики сообщений и инициализация UI (точка входа UI-бандла).
import { state } from './state';
import { PsdReadError, WarnItem, readPsdFull, readPsdStructure } from './psd-read';
import { buildAndDownloadPsd } from './psd-write';
import { ExportPayload } from '../types';
import {
  $,
  paintColorSelect,
  renderFileCard,
  renderReport,
  renderWarnings,
  setProgress,
  setStatus,
} from './render';
import {
  applyLang,
  COLOR_HEX,
  post,
  readAssetsOptions,
  readSettings,
  setBusy,
  setStatusKey,
  switchTab,
  t,
} from './main';

async function onFile(file: File): Promise<void> {
  if (state.busy) {
    setStatusKey('status.busy');
    return;
  }
  if (!/\.(psd|psb)$/i.test(file.name)) {
    state.currentFile = null;
    setBusy(false);
    setStatusKey('err.badExt');
    return;
  }
  state.currentFile = file;
  setBusy(true);
  setProgress(null, t('prog.parse'));
  try {
    const st = await readPsdStructure(file);
    if (st.colorMode.toUpperCase() === 'CMYK') {
      state.currentFile = null;
      setProgress(null, '');
      setBusy(false);
      setStatusKey('err.cmyk');
      return;
    }
    if (st.adjustmentNames.length > 0) {
      state.currentFile = null;
      setProgress(null, '');
      setBusy(false);
      setStatusKey('err.adjust', { names: st.adjustmentNames.join(', ') });
      return;
    }
    const warnings: WarnItem[] = [];
    if (st.bitsPerChannel !== 8) warnings.push({ key: 'warn.bitDepth', params: { bits: st.bitsPerChannel } });
    if (st.isPsb) warnings.push({ key: 'warn.psb' });
    if (file.size > 300 * 1024 * 1024) warnings.push({ key: 'warn.bigFile' });
    if (st.layerCount > 500) warnings.push({ key: 'warn.layers' });
    state.lastWarnings = warnings;
    renderFileCard(
      { name: file.name, width: st.width, height: st.height, layerCount: st.layerCount, bytes: file.size, isPsb: st.isPsb, preview: st.preview },
      state.lang,
    );
    renderWarnings(warnings, state.lang);
    setProgress(null, '');
    setBusy(false);
  } catch (e) {
    state.currentFile = null;
    setProgress(null, '');
    setBusy(false);
    setStatus(e instanceof PsdReadError ? t(e.key, e.params) : String(e));
  }
}

async function onImport(): Promise<void> {
  if (!state.currentFile || state.busy) return;
  const settings = readSettings();
  state.lastSettings = settings;
  setBusy(true);
  setProgress(null, t('prog.parse'));
  try {
    const scale = settings.scalePct / 100;
    const result = await readPsdFull(state.currentFile, settings, (phase) => setProgress(null, t(phase)));
    state.lastWarnings = result.warnings;
    setProgress(0, t('prog.import'));
    post({
      type: 'importBegin',
      settings,
      docName: state.currentFile.name.replace(/\.(psd|psb)$/i, ''),
      docW: Math.max(1, Math.round(result.info.width * scale)),
      docH: Math.max(1, Math.round(result.info.height * scale)),
      totalLayers: result.layers.length,
    });
    for (const layer of result.layers) post({ type: 'importLayer', layer });
    post({ type: 'importEnd', skipped: result.skipped });
  } catch (e) {
    setBusy(false);
    setProgress(null, '');
    setStatus(e instanceof PsdReadError ? t(e.key, e.params) : String(e));
  }
}

async function onExportPayload(payload: ExportPayload): Promise<void> {
  try {
    await buildAndDownloadPsd(payload);
    setStatusKey('exp.done');
  } catch (e) {
    setStatus(String(e));
  } finally {
    setBusy(false);
  }
}

window.addEventListener('message', (event: MessageEvent) => {
  const msg = (event.data && event.data.pluginMessage) as Record<string, unknown> | undefined;
  if (!msg || typeof msg.type !== 'string') return;
  switch (msg.type) {
    case 'progress': {
      const total = Number(msg.total) || 1;
      const done = Number(msg.done) || 0;
      setProgress((done / total) * 100, t('prog.import'));
      break;
    }
    case 'importDone': {
      setBusy(false);
      setProgress(null, '');
      renderReport(msg.report as never, state.lang, state.lastWarnings);
      if (state.lastSettings && state.lastSettings.makeAssets) {
        // Настройки ассетов берём из lastSettings (вкладка «Импорт»), а не со скрытой вкладки «Ассеты».
        const s = state.lastSettings;
        post({
          type: 'assetsFromImport',
          options: {
            layout: s.assetLayout,
            columns: s.assetColumns,
            gap: s.assetGap,
            sectionColor: s.sectionColor,
          },
        });
      }
      break;
    }
    case 'assetsDone': {
      setBusy(false);
      setStatusKey('ast.done', { count: Number(msg.count) || 0 });
      break;
    }
    case 'exportValidateResult': {
      if (msg.ok) {
        const w = Number(msg.width) || 0;
        const h = Number(msg.height) || 0;
        const memory = w * h > 64 * 1024 * 1024 ? ' ' + t('exp.memory') : '';
        setStatusKey('exp.ok', { name: String(msg.nodeName), w, h });
        setStatus(t('exp.ok', { name: String(msg.nodeName), w, h }) + memory);
      } else {
        const reason = String(msg.reason);
        if (reason === 'multi') setStatusKey('exp.multi', { count: Number(msg.count) || 0 });
        else if (reason === 'badType') setStatusKey('exp.badType', { type: String(msg.nodeType) });
        else setStatusKey('exp.noSelection');
      }
      break;
    }
    case 'exportPayload': {
      const payload = msg.payload as ExportPayload | undefined;
      if (!payload || !Array.isArray(payload.nodes)) {
        setBusy(false);
        setStatus('Экспорт-данные пусты или повреждены (nodes отсутствует)');
        break;
      }
      void onExportPayload(payload);
      break;
    }
    case 'error': {
      setBusy(false);
      const message = String(msg.message);
      setStatus(message.startsWith('export:') ? t('exp.noSelection') : message);
      break;
    }
    default:
      break;
  }
});

// Единая настройка цвета: оба color-селекта (импорт и ассеты) синхронны и красятся одинаково.
function syncColorSelects(source: HTMLSelectElement): void {
  const value = source.value;
  const hex = COLOR_HEX[value] ?? null;
  const selects = [
    $('setSectionColor') as HTMLSelectElement,
    $('astColor') as HTMLSelectElement,
  ];
  for (const sel of selects) {
    if (sel.value !== value) sel.value = value;
    paintColorSelect(sel, hex);
  }
}

function init(): void {
  applyLang();
  for (const btn of Array.from(document.querySelectorAll('.tab-btn'))) {
    btn.addEventListener('click', () => switchTab((btn as HTMLElement).dataset.tab as string));
  }
  $('langBtn').addEventListener('click', () => {
    state.lang = state.lang === 'ru' ? 'en' : 'ru';
    applyLang();
  });
  const input = $('fileInput') as HTMLInputElement;
  const dropzone = $('dropzone');
  dropzone.addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    if (input.files && input.files[0]) void onFile(input.files[0]);
  });
  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('drag');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('drag');
    const files = e.dataTransfer && e.dataTransfer.files;
    if (files && files[0]) void onFile(files[0]);
  });
  $('importBtn').addEventListener('click', () => void onImport());
  $('exportBtn').addEventListener('click', () => {
    if (state.busy) return;
    setBusy(true);
    setStatusKey('exp.running');
    post({ type: 'exportStart', options: { textAsText: ($('exportTextAsText') as HTMLInputElement).checked } });
  });
  $('assetsBtn').addEventListener('click', () => {
    if (state.busy) return;
    setBusy(true);
    post({ type: 'assetsFromSelection', options: readAssetsOptions() });
  });
  $('closeBtn').addEventListener('click', () => post({ type: 'close' }));
  const colorSelects = [
    $('setSectionColor') as HTMLSelectElement,
    $('astColor') as HTMLSelectElement,
  ];
  for (const sel of colorSelects) {
    sel.addEventListener('change', () => syncColorSelects(sel));
  }
  syncColorSelects(colorSelects[0]);
  setProgress(null, '');
  setStatusKey('status.idle');
}

init();