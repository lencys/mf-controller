# MF Controller

[npm](https://www.npmjs.com/package/mf-controller) · [GitHub](https://github.com/lencys/mf-controller) · [MIT license](https://github.com/lencys/mf-controller/blob/main/LICENSE)

Run one microfrontend locally and load the rest from your deployed app. MF Controller is a Vite plugin that overrides URLs in the browser’s native import map.

![Choose an IDE, minimize and restore the panel, pin Notes, check Git and Playwright, then start Notes locally](https://raw.githubusercontent.com/lencys/mf-controller/main/docs/mf-controller.gif)

The demo uses five sample projects and a simulated [local bridge](#local-bridge). In the last step, **Start and enable** switches `@demo/notes` from the CDN to `localhost:4217`.

## Quick start

The host app needs Vite 6, 7 or 8 and Node.js `^20.19.0 || >=22.12.0`. Individual microfrontends can use any build tool that serves browser-ready ES modules at the URLs in the import map.

```sh
npm install -D mf-controller
```

In the host’s `vite.config.ts`, add MF Controller after any plugin that generates the import map.

```ts
import { defineConfig } from 'vite';
import { mfController } from 'mf-controller/vite';

export default defineConfig({
    plugins: [mfController({ bridge: false })]
});
```

If your HTML already has an inline `<script type="importmap">` in `<head>`, keep it. Otherwise, create `src/importMap.json` with the deployed URLs.

```json
{
    "imports": {
        "@demo/notes": "https://cdn.example.org/notes/spa.js",
        "@demo/search": "https://cdn.example.org/search/spa.js"
    }
}
```

Create `src/importMap.dev.json` even if you use an inline map. List the modules you want to run locally.

```json
{
    "imports": {
        "@demo/notes": "http://localhost:4217/src/spa.js"
    }
}
```

1. Start the Notes dev server on port 4217 and open the host app on `localhost`.
2. Click **Open controls**, then turn on the switch next to `@demo/notes`. To edit the URL, click the module name and choose **Apply override**.
3. Close the list and click **Reload**. Notes now loads from port 4217. Search still loads from the CDN.

Import modules by name at runtime with `import(/* @vite-ignore */ moduleName)`. Import maps cannot replace code already bundled by Vite. The module server must allow cross-origin requests from the host.

## Overrides

The panel builds the import map at page load. Click **Reload** to apply pending changes. Overrides replace top-level `imports` only. If a dependency still loads from another URL, check `scopes` in **Import map**.

| Task | Control |
| --- | --- |
| Compare deployed, current and pending URLs | **Import map → Changes**. Pending URLs appear under `afterReload`. |
| Keep edits in one tab | **Settings → Override storage → Only this tab**. Switching back restores your shared overrides. |
| Save URLs and switch states | **Profiles → Save current**. Selecting a profile replaces the current overrides. **Default** clears them. |
| Apply the whole development map | **Add all**. This replaces custom URLs for matching names. |
| Toggle or delete saved overrides | **All** toggles them. **Remove all** deletes them from the current storage. |

Star a module to pin it to the top of the list.

<img src="https://raw.githubusercontent.com/lencys/mf-controller/main/docs/light.png" alt="MF Controller in light mode" width="360"> <img src="https://raw.githubusercontent.com/lencys/mf-controller/main/docs/dark.png" alt="MF Controller in dark mode" width="360">

## Settings

Press `Ctrl + Shift + .` to minimize or restore the panel. In **Settings**, you can change the shortcut, panel position, theme and language (English, Slovak, Czech or German). **Auto** follows the page theme, then the system preference.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/lencys/mf-controller/main/docs/dialogs/settings-dark.png">
  <img src="https://raw.githubusercontent.com/lencys/mf-controller/main/docs/dialogs/settings.png" alt="Settings with IntelliJ IDEA selected, Git information and Testing enabled" width="518">
</picture>

## Local bridge

To control local dev servers from the panel, replace `mfController({ bridge: false })` with `mfController()` and restart Vite. Run the bridge from the host directory in an interactive terminal.

```sh
npx mf-controller bridge
```

Click **Open controls** to open the **Microfrontends** dialog. Paste the token from the terminal into **Bridge token** and click **Connect**. The bridge listens on `127.0.0.1:4873` by default. Allow only trusted origins. Keep the token out of source control and HTML.

To see all six columns, enable **Git information** and **Testing** in **Settings**. Testing requires Playwright in at least one module.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/lencys/mf-controller/main/docs/dialogs/microfrontends-dark.png">
  <img src="https://raw.githubusercontent.com/lencys/mf-controller/main/docs/dialogs/microfrontends.png" alt="Microfrontends showing Module, Override, Override URL, Dev server, Git and Testing for six example projects" width="1088">
</picture>

Use a local HTTP(S) URL with `localhost` or `127.0.0.1` and an explicit, non-default port. The bridge infers the project folder from a `-mf` directory in the deployed URL or from the module name (`@demo/notes` → `../notes`). Override it with `paths`.

```ts
mfController({
    paths: { '@demo/notes': '../notes-app' },
    bridge: { autoStart: true }
})
```

With `autoStart`, skip the manual bridge command. Each project needs a `dev` script that accepts `--host 127.0.0.1 --port <port>`.

- **Start and enable** waits for the module URL to respond, enables the override and reloads the page. A failed start leaves overrides unchanged.
- **Check servers before reload** warns about unreachable local modules. Start the missing servers, disable their overrides or reload anyway.
- **Preferred IDE** selects IntelliJ IDEA, WebStorm, VS Code or the project folder. Click the icon beside a module name to open that project.

### Git

Enable **Git information** in Settings to see the branch, locally changed files, incoming commits (↓) and local commits (↑).

- **Check for updates** fetches tracked branches without changing working files. **Details** shows each project’s result.
- **Update** (↙) appears when a clean branch can fast-forward.
- **Update all** includes projects outside the filter. After confirmation, the bridge fetches each tracked branch and runs `git merge --ff-only` where possible. It skips dirty or diverged branches and projects without an upstream.

Git credentials must already be configured.

### Playwright

Install `@playwright/test` or `playwright` as a direct dependency in at least one module, then restart the bridge to enable **Settings → Testing**.

Run tests in each project. The bridge reads `specs/<project>-scenarios.md` or the sole `*-scenarios.md` file in `specs/`, plus `playwright-report/index.html` and `playwright-report/report.json`.

### Command line

```sh
npx mf-controller pm status
npx mf-controller pm start @demo/notes
npx mf-controller pm logs @demo/notes
npx mf-controller pm restart @demo/notes
npx mf-controller pm stop @demo/notes
```

The CLI reads the Vite development config from the current directory. Use `--root <dir>` to select a different project. The process manager requires Bash and Unix sockets and reuses `dev-pm.config.*` when present. Stopping the bridge leaves servers running. `npx mf-controller pm shutdown` stops the manager and its processes.

## Vite options

Paths are relative to the Vite project root.

| Option | Default | Purpose |
| --- | --- | --- |
| `enabled` | `true` | Set to `false` to leave the HTML untouched. |
| `hosts` | `['localhost', '127.0.0.1']` | Hostnames or exact `host:port` pairs where the panel and overrides are active. |
| `importMap` | `src/importMap.json` | Fallback when the HTML has no inline map. |
| `devImportMap` | `src/importMap.dev.json` | Required map of development URLs. |
| `workspace` | `..` | Directory containing local projects. |
| `paths` | `{}` | Project directories keyed by module name. |
| `indexFile` | `index.html` | Use a separate filename such as `index.preview.html` to preserve the original build entry. |
| `position` | `bottom-right` | Initial corner. Also accepts `bottom-left`, `top-left` and `top-right`. |
| `theme` | `auto` | Initial theme. Also accepts `light` and `dark`. |
| `label` | `MF Controller` | Panel title. |
| `bridge` | `{}` | Set to `false` to disable bridge features. |
| `bridge.autoStart` | `false` | Start the bridge with the Vite dev server. |
| `bridge.port` | `4873` | Port shared by the panel and bridge. |
| `bridge.allowedOrigins` | Derived from `hosts` | Exact origins. Defaults to HTTP on the Vite port for local hosts and HTTPS elsewhere. |

`hosts` controls activation. The generated HTML still contains development URLs. To keep them out of the main build entry, set `indexFile` and serve that file for all preview routes. During development Vite still uses `index.html`. If your CSP requires a nonce, the plugin copies it from a script in `<head>`.

Machine-specific bridge settings live in `~/.wja/mf-dev-bridge.json` (`token`, `workspaceDir`, `paths`, `port`, `allowedOrigins`). Set `MF_DEV_BRIDGE_CONFIG` to choose another file. Environment overrides are `MF_DEV_BRIDGE_TOKEN`, `MF_DEV_BRIDGE_PORT` and `MF_DEV_BRIDGE_ALLOWED_ORIGINS` (comma-separated).

## Migrating from import-map-overrides

Remove the old script and keep the native import map. In `vite-plugin-single-spa`, set `importMaps: { type: 'importmap' }`, `imo: false` and `imoUi: false`. Add `mfController()` last. If you already use `dev-pm.config.mjs`, you can reuse the development map with `export { default } from 'mf-controller/dev-pm'`.

MF Controller reads the existing `import-map-override:<name>` and `import-map-overrides-disabled` keys and emits `import-map-overrides:change`. It does not expose the old global API.

## Run the example from source

```sh
npm ci
npm run dev
```

Open the URL Vite prints. Click **Add all**, then **Reload**. Both module paths change from `/original/` to `/local/`. The example runs without the bridge.

For tests, run `npx playwright install chromium` once, then `npm test`.
