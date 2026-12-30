#!/usr/bin/env node
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

const help = `Usage:
  mf-controller bridge [--root DIR]
  mf-controller pm [--root DIR] status|logs [module]
  mf-controller pm [--root DIR] start|stop|restart <module|@mf>
  mf-controller pm [--root DIR] shutdown
  mf-controller --help | --version

Run from the Vite project or specify its directory with --root.
The local bridge uses ~/.wja/mf-dev-bridge.json or MF_DEV_BRIDGE_CONFIG.`;

async function main() {
    const { values, positionals } = parseArgs({
        allowPositionals: true,
        options: {
            root: { type: "string" },
            help: { type: "boolean", short: "h" },
            version: { type: "boolean", short: "v" },
        },
    });
    if (values.version) {
        console.log(JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).version);
        return;
    }
    if (values.help || !positionals.length) {
        console.log(help);
        return;
    }

    const [command, action, selector, extra] = positionals;
    if (command === "pm") {
        const valid = ["status", "logs", "start", "stop", "restart", "shutdown"];
        if (!valid.includes(action) || extra || (action === "shutdown" && selector)) throw new Error(help);
        if (["start", "stop", "restart"].includes(action) && !selector) throw new Error(help);
    } else if (command !== "bridge" || positionals.length !== 1) {
        throw new Error(help);
    }

    const root = path.resolve(values.root ?? process.cwd());
    if (!statSync(root, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`Invalid project directory: ${root}`);

    const { loadProjectConfig } = await import("../config.js");
    const project = await loadProjectConfig(root);
    if (command === "bridge") {
        const { startBridge } = await import("../bridge/index.js");
        await startBridge(project);
        return;
    }

    const { bridgeOptions, discoverModules, managerDirectory, runDevPm } = await import("../bridge/modules.js");
    const options = bridgeOptions(project);
    const directory = managerDirectory(options, discoverModules(options));
    const result = await runDevPm(directory, positionals.slice(1), true);
    process.exitCode = result.code;
}

main().catch(error => {
    console.error(`[mf-controller] ${error.message}`);
    process.exitCode = 1;
});
