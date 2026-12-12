// Сборка плагина: code.js (main) + ui/ui.html (ui с инлайновыми js/css).
import { build, context } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';

const WATCH = process.argv.includes('--watch');

const MAIN_OPTS = {
  entryPoints: ['src/main.ts'],
  bundle: true,
  outfile: 'code.js',
  format: 'iife',
  target: 'es2017',
  platform: 'neutral',
  logLevel: 'info',
};

const UI_OPTS = {
  entryPoints: ['src/ui/handlers.ts'],
  bundle: true,
  write: false,
  format: 'iife',
  target: 'es2017',
  platform: 'browser',
  logLevel: 'info',
};

function inlineUi(uiResult) {
  // Keep the browser UMD wrapper outside the ESM module graph.
  const vendor = readFileSync('vendor/ag-psd.bundle.js', 'utf8');
  let js = vendor + '\n;\n' + uiResult.outputFiles[0].text;
  js = js.replace(/<\/script/gi, '<\\/script');
  const css = readFileSync('ui/ui.css', 'utf8');
  const tpl = readFileSync('ui/ui.template.html', 'utf8');
  const out = tpl.replace('/*UI_CSS*/', () => css).replace('/*UI_JS*/', () => js);
  writeFileSync('ui/ui.html', out);
  console.log('built ui/ui.html');
}

async function buildUiOnce() {
  const res = await build(UI_OPTS);
  inlineUi(res);
}

if (WATCH) {
  const mainCtx = await context(MAIN_OPTS);
  const uiCtx = await context(UI_OPTS);
  await Promise.all([mainCtx.watch(), uiCtx.watch()]);
  uiCtx.onEnd(async () => {
    const res = await build(UI_OPTS);
    inlineUi(res);
  });
  console.log('watch mode started');
} else {
  await build(MAIN_OPTS);
  await buildUiOnce();
}