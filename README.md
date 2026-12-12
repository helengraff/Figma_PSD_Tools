# PSD Tool — Figma Plugin

**[🎨 Open in Figma Community](https://figma.com/community/plugin/1713607128561020332)** · 🔒 **100% Local & Private** · ⚡ **Zero External Servers**
![PSD Tool Cover](docs/cover-1920x1080.png)

Import layered `.psd` / `.psb` files into Figma with full layer hierarchy and 2D compact asset extraction, or export Figma frames back into multi-layered `.psd` files — **100% locally** with zero external servers.

## Features

- **PSD / PSB Import:** Preserves layer hierarchy, groups, transparency, blend modes, and exact positioning inside a clean root frame centered in your viewport.
- **Large Layer Support:** Automatically downscales raster layers exceeding Figma's `4096 × 4096 px` image limit while keeping target layer dimensions intact.
- **Live PSD Preview:** Inspect a preview, dimensions, layer count, and file size directly inside the plugin before importing.
- **Smart Asset Extraction & 2D Compact Packing:** Extract layers or nested groups into a dedicated `Assets` section using either a customizable grid or a 2D bin-packing layout that minimizes empty space.
- **Export Figma to PSD:** Export any selected Figma frame, group, or component back into a multi-layered `.psd` file with proper layer ordering, hierarchy, and composite preview thumbnail.
- **Bilingual & Theme-Aware UI:** Built-in English and Russian interface with native Figma light and dark theme support.
- **100% Local & Private:** All parsing and rendering happen locally on your device (`allowedDomains: ["none"]`).

## Project Structure

```text
├── src/
│   ├── main.ts            # Plugin entry point & message routing
│   ├── import-figma.ts    # PSD-to-Figma node & group builder
│   ├── export-figma.ts    # Figma-to-PSD layer & text serializer
│   ├── assets-figma.ts    # Grid & 2D compact asset layout engine
│   ├── blendmap.ts        # Photoshop ↔ Figma blend mode mapping
│   ├── types.ts           # Shared TypeScript definitions
│   └── ui/                # Plugin UI logic, i18n, and ag-psd wrappers
├── ui/
│   ├── ui.template.html   # HTML layout template
│   └── ui.css             # Theme-aware Figma UI styles
├── scripts/
│   └── build.mjs          # esbuild bundler script
├── vendor/
│   └── ag-psd.bundle.js   # Bundled ag-psd parser/writer
├── docs/
│   └── cover-1920x1080.png # Community cover preview
└── manifest.json          # Figma plugin manifest
```

## Development & Build

### Prerequisites
- [Node.js](https://nodejs.org) (v18 or newer)
- [Figma Desktop](https://figma.com)

### Setup & Build
```bash
npm install
npm run typecheck
npm run build
```

This generates `code.js` and `ui/ui.html`.

### Local Testing in Figma
1. Open **Figma Desktop** and open any design file.
2. Go to **Plugins → Development → Import plugin from manifest…**
3. Select `manifest.json` from the root of this repository.
4. Run **Plugins → Development → PSD Tool**.

## License

MIT
