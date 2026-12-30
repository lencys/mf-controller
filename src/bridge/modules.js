import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const devPm = fileURLToPath(new URL("./dev-pm.js", import.meta.resolve("@comet/dev-process-manager")));
const defaultConfigPath = path.join(os.homedir(), ".wja", "mf-dev-bridge.json");
const ansi = /\u001b\[[0-9;]*m/g;

/**
 * Reads per-machine settings outside the Vite config and never sends the token in the browser bundle.
 * @param {object} project Settings resolved relative to the host app.
 * @param {boolean} [ensureToken] Whether the caller runs the HTTP server.
 * @returns {object} Local bridge options.
 */
export function bridgeOptions(project, ensureToken = false) {
    if (!project.enabled || project.bridgeEnabled === false) throw new Error("Bridge disabled in this project.");
    if (!fs.statSync(project.devImportMap, { throwIfNoEntry: false })?.isFile()) {
        throw new Error(`Development import map not found: ${project.devImportMap}`);
    }

    const configPath = path.resolve(project.rootDir, process.env.MF_DEV_BRIDGE_CONFIG || defaultConfigPath);
    const local = fs.existsSync(configPath) ? JSON.parse(fs.readFileSync(configPath, "utf8")) : {};
    const origins = process.env.MF_DEV_BRIDGE_ALLOWED_ORIGINS?.trim()
        ? process.env.MF_DEV_BRIDGE_ALLOWED_ORIGINS.split(",")
        : local.allowedOrigins ?? project.allowedOrigins;
    if (!Array.isArray(origins)) throw new Error("allowedOrigins must be an array of HTTP(S) origins.");
    const allowedOrigins = origins.map(value => {
        const origin = value.trim();
        if (!/^https?:\/\/[^\s/@*?#\\]+\/?$/i.test(origin) || !URL.canParse(origin)) {
            throw new Error(`Invalid bridge origin: ${origin}`);
        }
        return new URL(origin).origin;
    });
    const port = Number(process.env.MF_DEV_BRIDGE_PORT ?? local.port ?? project.port);
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("Invalid bridge port.");

    const workspaceDir = path.resolve(project.rootDir, local.workspaceDir || project.workspaceDir);
    const paths = { ...project.paths, ...local.paths };
    let token = process.env.MF_DEV_BRIDGE_TOKEN?.trim() || local.token?.trim();
    if (ensureToken && !token) {
        token = randomBytes(24).toString("hex");
        fs.mkdirSync(path.dirname(configPath), { recursive: true, mode: 0o700 });
        if (fs.existsSync(configPath)) fs.chmodSync(configPath, 0o600);
        fs.writeFileSync(configPath, JSON.stringify({ ...local, token }, null, 2), { mode: 0o600 });
    }

    return { ...project, workspaceDir, paths, allowedOrigins, port, token, configPath };
}

const shellQuote = value => `'${String(value).replaceAll("'", "'\\''")}'`;

/**
 * Resolves the local projects and ports from the host application's maps.
 * @param {object} options Local bridge settings.
 * @returns {object[]} Projects eligible for local process management.
 */
export function discoverModules(options) {
    const { workspaceDir, rootDir, paths, devImportMap, importMap } = options;
    const development = JSON.parse(fs.readFileSync(devImportMap, "utf8")).imports || {};
    const production = importMap && fs.existsSync(importMap) ? JSON.parse(fs.readFileSync(importMap, "utf8")).imports : {};
    const modules = [];

    for (const [moduleName, value] of Object.entries(development)) {
        // dev-pm treats comma, numeric IDs, "all" and "@mf" as script selectors.
        if (!/^(?:@[\w.-]+\/)?[a-zA-Z0-9_][\w.-]*$/.test(moduleName) || moduleName === "all" || !Number.isNaN(Number(moduleName))) continue;
        if (typeof value !== "string" || !URL.canParse(value)) continue;
        const url = new URL(value);
        if (!["http:", "https:"].includes(url.protocol) || !["localhost", "127.0.0.1"].includes(url.hostname)) continue;
        if (url.username || url.password || !url.port || url.port === "0") continue;

        const productionUrl = production?.[moduleName];
        const mfFolder = productionUrl && URL.canParse(productionUrl, "https://example.invalid")
            ? new URL(productionUrl, "https://example.invalid").pathname.split("/").find(part => part.endsWith("-mf"))
            : "";
        const projectName = (mfFolder || moduleName).replace(/^@[^/]+\//, "").replace(/^mfe-/, "").replace(/-mf$/, "");
        if (!projectName || projectName === "." || projectName === ".." || projectName.includes("\\")) continue;

        const projectPath = Object.hasOwn(paths, moduleName)
            ? path.resolve(rootDir, paths[moduleName])
            : path.resolve(workspaceDir, projectName);
        modules.push({
            moduleName,
            moduleId: encodeURIComponent(moduleName),
            alias: projectName,
            projectName,
            projectPath,
            exists: fs.existsSync(path.join(projectPath, "package.json")),
            devUrl: url.href,
            devOrigin: url.origin,
            devPort: url.port,
            command: `npm --prefix ${shellQuote(projectPath)} run dev -- --host 127.0.0.1 --port ${url.port}`,
        });
    }

    return modules.sort((a, b) => a.moduleName.localeCompare(b.moduleName));
}

/**
 * Builds identical dev-pm entries for standalone projects and existing host configs.
 * @param {object[]} modules Discovered development projects.
 * @returns {object[]} Process definitions for the available local modules.
 */
export function managerScripts(modules) {
    const names = new Set(modules.map(module => module.moduleName));
    return modules.filter(module => module.exists).map(module => ({
        name: module.moduleName,
        alias: names.has(module.alias) ? undefined : module.alias,
        group: ["mf"],
        script: module.command,
    }));
}

/**
 * Reuses an existing manager or creates an isolated config without modifying the host project.
 * @param {object} options Local bridge settings.
 * @param {object[]} modules Registered development projects.
 * @returns {string} Working directory for the manager and its socket.
 */
export function managerDirectory(options, modules) {
    const { rootDir, configPath } = options;
    const files = fs.readdirSync(rootDir);
    if (files.some(file => /^dev-pm\.config\.(?:[cm]?[jt]s|json)$/.test(file))) return rootDir;

    const id = createHash("sha256").update(rootDir).digest("hex").slice(0, 16);
    const directory = path.join(path.dirname(configPath), "mf-controller", id);
    const file = path.join(directory, "dev-pm.config.json");
    const scripts = managerScripts(modules);
    const content = JSON.stringify({ scripts }, null, 2);

    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    if (!fs.existsSync(file) || fs.readFileSync(file, "utf8") !== content) {
        fs.writeFileSync(file, content, { mode: 0o600 });
    }
    return directory;
}

/**
 * Runs the bundled dev-pm CLI, without asking npm to resolve or install a binary.
 * @param {string} directory Directory with dev-pm.config.
 * @param {string[]} args Selected command and names.
 * @param {boolean} [interactive] Whether to attach the terminal.
 * @returns {Promise<{code:number, stdout:string, stderr:string}>} Process result.
 */
export function runDevPm(directory, args, interactive = false) {
    const { MF_DEV_BRIDGE_TOKEN, ...env } = process.env;
    if (!interactive && args[0] === "status" && !fs.existsSync(path.join(directory, ".pm.sock"))) {
        return Promise.resolve({ code: 0, stdout: "", stderr: "" });
    }

    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [devPm, ...args], {
            cwd: directory,
            env: interactive ? env : { ...env, FORCE_COLOR: "0", CLICOLOR: "0", TERM: "dumb" },
            stdio: interactive ? "inherit" : ["ignore", "pipe", "pipe"],
            timeout: interactive ? 0 : 15000,
        });
        let stdout = "";
        let stderr = "";
        child.stdout?.on("data", chunk => { stdout += chunk; });
        child.stderr?.on("data", chunk => { stderr += chunk; });
        child.on("error", reject);
        child.on("close", code => {
            resolve({ code: code ?? -1, stdout: stdout.replace(ansi, ""), stderr: stderr.replace(ansi, "") });
        });
    });
}
