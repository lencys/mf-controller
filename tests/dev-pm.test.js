import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

test("dev-pm can load the host's one-line config without launching the daemon or writing a token", t => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mf-controller-config-")));
    t.after(() => fs.rmSync(root, { force: true, recursive: true }));

    const settings = path.join(root, "machine.json");
    const app = path.join(root, "apps", "navigation");
    fs.mkdirSync(app, { recursive: true });
    fs.mkdirSync(path.join(root, "node_modules"));
    fs.symlinkSync(fileURLToPath(new URL("../", import.meta.url)), path.join(root, "node_modules", "mf-controller"), "dir");
    fs.writeFileSync(path.join(root, "package.json"), '{"type":"module"}');
    fs.writeFileSync(path.join(app, "package.json"), "{}");
    fs.writeFileSync(path.join(root, "prod.json"), '{"imports":{"@demo/menu":"https://assets.example.org/navigation-mf/spa.js"}}');
    fs.writeFileSync(path.join(root, "dev.json"), '{"imports":{"@demo/menu":"http://localhost:4103/src/spa.js"}}');
    fs.writeFileSync(path.join(root, "vite.config.ts"), `
        import { mfController } from "mf-controller/vite";
        export default {
            plugins: [mfController({ workspace: "apps", importMap: "prod.json", devImportMap: "dev.json" })]
        };
    `);
    fs.writeFileSync(path.join(root, "dev-pm.config.mjs"), "export { default } from 'mf-controller/dev-pm';\n");

    const loader = new URL("./utils/load-config.js", import.meta.resolve("@comet/dev-process-manager"));
    const output = execFileSync(process.execPath, ["--input-type=module", "--eval", `
        import { loadConfig } from ${JSON.stringify(loader.href)};
        const { config } = await loadConfig();
        console.log(JSON.stringify(config.scripts));
    `], { cwd: root, encoding: "utf8", env: { ...process.env, MF_DEV_BRIDGE_CONFIG: settings } });

    assert.deepEqual(JSON.parse(output), [{
        name: "@demo/menu",
        alias: "navigation",
        group: ["mf"],
        script: `npm --prefix '${app}' run dev -- --host 127.0.0.1 --port 4103`,
    }]);
    assert.ok(!fs.existsSync(settings));
    assert.ok(!fs.existsSync(path.join(root, ".pm.sock")));
});
