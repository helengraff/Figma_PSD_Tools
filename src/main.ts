// Main-поток плагина: приём сообщений из UI и работа с API Figma.
import {
  AssetsOptions,
  ExportOptions,
  ImportSettings,
  LayerPayload,
} from './types';
import {
  ImportCtx,
  createRootFrameForImport,
  handleLayerPayload,
  finishImport,
} from './import-figma';
import { validateExportSelection, collectExportPayload } from './export-figma';
import { createAssetsSection, selectionAnchor } from './assets-figma';

figma.showUI(__html__, { width: 440, height: 680, themeColors: true });

interface Session {
  ctx: ImportCtx | null;
  busy: boolean;
  failed: boolean;
}

const session: Session = { ctx: null, busy: false, failed: false };

function post(msg: Record<string, unknown>): void {
  figma.ui.postMessage(msg);
}

// Последовательная обработка сообщений: importEnd и assetsFromImport должны дождаться
// завершения всех importLayer (текстовые слои асинхронно грузят шрифты), иначе leafKeys
// и nodeMap окажутся неполными и секция «Ассеты» будет пустой.
let queue: Promise<void> = Promise.resolve();
figma.ui.onmessage = (msg: { type: string; [key: string]: unknown }) => {
  queue = queue
    .then(() => dispatch(msg))
    .catch((e: unknown) => {
      session.busy = false;
      const importing = msg.type.startsWith('import');
      if (importing) {
        session.failed = true;
        session.ctx = null;
      }
      const reason = e instanceof Error ? e.message : '';
      const fallback = importing ? 'err.import' : msg.type.startsWith('assets') ? 'ast.failed' : 'err.export';
      const message = ['err.emptyDoc', 'ast.empty'].includes(reason) ? reason : fallback;
      post({ type: 'error', message });
    });
};

async function dispatch(msg: { type: string; [key: string]: unknown }): Promise<void> {
  switch (msg.type) {
    case 'importBegin': {
      session.failed = false;
      session.ctx = null;
      const settings = msg.settings as ImportSettings;
      session.ctx = createRootFrameForImport({
        settings,
        docName: String(msg.docName),
        docW: Number(msg.docW),
        docH: Number(msg.docH),
        totalLayers: Number(msg.totalLayers),
      });
      session.busy = true;
      post({ type: 'progress', phase: 'import', done: 0, total: session.ctx.total });
      break;
    }
    case 'importLayer': {
      if (session.failed) break;
      if (!session.busy || !session.ctx) throw new Error('import session missing');
      await handleLayerPayload(session.ctx, msg.layer as LayerPayload);
      post({
        type: 'progress',
        phase: 'import',
        done: session.ctx.done,
        total: session.ctx.total,
      });
      break;
    }
    case 'importEnd': {
      if (session.failed) break;
      if (!session.busy || !session.ctx) throw new Error('import session missing');
      const report = finishImport(session.ctx);
      report.skipped += Number(msg.skipped) || 0;
      session.busy = false;
      post({ type: 'importDone', report });
      break;
    }
    case 'assetsFromImport': {
      const ctx = session.ctx;
      if (!ctx) throw new Error('import session missing');
      // Все верхнеуровневые элементы корневого фрейма (группы, фреймы,
      // прямоугольники, текст) — не только leaf-слои, иначе секция пустеет.
      const nodes: SceneNode[] = [...ctx.root.children];
      // Одиночный корневой контейнер createAssetsSection раскрывает в детей.
      const { section, count } = createAssetsSection(msg.options as AssetsOptions, nodes, ctx.root);
      post({ type: 'assetsDone', count, sectionId: section.id });
      break;
    }
    case 'assetsFromSelection': {
      const sel = figma.currentPage.selection;
      if (!sel.length) {
        post({ type: 'error', message: 'ast.needSelection' });
        break;
      }
      if (sel.some(n => !('clone' in n) || n.type === 'SECTION')) {
        post({ type: 'error', message: 'ast.unsupported' });
        break;
      }
      const nodes: SceneNode[] = [...sel];
      // Секция ставится справа от выделения: source.x + source.width + 80, тот же y.
      const anchor = selectionAnchor(nodes);
      const { section, count } = createAssetsSection(msg.options as AssetsOptions, nodes, anchor);
      post({ type: 'assetsDone', count, sectionId: section.id });
      break;
    }
    case 'exportValidate': {
      post({ type: 'exportValidateResult', ...validateExportSelection() });
      break;
    }
    case 'exportStart': {
      const check = validateExportSelection();
      if (!check.ok) {
        post({ type: 'exportValidateResult', ...check, attempted: true });
        break;
      }
      const node = figma.currentPage.selection[0];
      const payload = await collectExportPayload(node, msg.options as ExportOptions);
      post({ type: 'exportPayload', payload });
      break;
    }
    case 'close': {
      figma.closePlugin();
      break;
    }
    default:
      break;
  }
}