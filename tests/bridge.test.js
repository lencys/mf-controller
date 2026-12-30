import assert from "node:assert/strict";
import childProcess, { execFileSync, spawnSync } from "node:child_process";
import { EventEmitter, once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { resolveProjectConfig } from "../src/config.js";
import { startBridge } from "../src/bridge/index.js";
import { hasPlaywright } from "../src/bridge/projects.js";

const cli = fileURLToPath(new URL("../src/cli/index.js", import.meta.url));

test("CLI handles informational, invalid and incomplete commands without starting a bridge", () => {
    const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });
    assert.match(run("--help").stdout, /mf-controller bridge/);
    assert.match(run("--version").stdout, /^\d+\.\d+\.\d+/);
    assert.equal(run("other").status, 1);
    assert.equal(run("pm", "stop").status, 1);
    assert.equal(run("bridge", "--unknown").status, 1);
    assert.equal(run("bridge", "--root", cli).status, 1);
});

test("Playwright detection requires a direct, installed dependency and never runs module code", t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "mfc-playwright-"));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    const manifest = path.join(directory, "package.json");
    const installed = path.join(directory, "node_modules", "playwright");
    fs.writeFileSync(manifest, '{"dependencies":{"playwright":"1.0.0"}}');
    assert.equal(hasPlaywright(directory), false);
    fs.mkdirSync(installed, { recursive: true });
    fs.writeFileSync(path.join(installed, "package.json"), '{"name":"playwright","version":"1.0.0"}');
    fs.writeFileSync(path.join(installed, "index.js"), 'throw new Error("Must not load package code")');
    assert.equal(hasPlaywright(directory), true);
    fs.writeFileSync(manifest, '{"dependencies":{"playwright-core":"1.0.0"}}');
    assert.equal(hasPlaywright(directory), false);
    fs.writeFileSync(manifest, "{");
    assert.equal(hasPlaywright(directory), false);
});

test("loopback bridge reads host maps and runs only configured local projects", { timeout: 60000 }, async t => {
    const baseDir = fs.mkdtempSync(path.join(process.platform === "darwin" ? "/tmp" : os.tmpdir(), "mfc-"));
    const root = path.join(baseDir, "shell");
    const app = path.join(baseDir, "a developer's project");
    const configPath = path.join(baseDir, "bridge.json");
    const vars = ["CONFIG", "TOKEN", "PORT", "ALLOWED_ORIGINS"].map(key => "MF_DEV_BRIDGE_" + key);
    const previous = vars.map(key => process.env[key]);
    vars.forEach(key => delete process.env[key]);
    process.env.MF_DEV_BRIDGE_CONFIG = configPath;
    let bridge;
    let redirect = false;
    let followed = false;
    const external = http.createServer((request, response) => {
        if (request.url === "/target") followed = true;
        if (redirect && !followed) response.writeHead(302, { location: "/target" });
        response.end("external");
    });
    const runPm = action => spawnSync(process.execPath, [cli, "pm", "--root", root, action], {
        encoding: "utf8",
        timeout: 12000,
    });

    t.after(async () => {
        bridge?.closeAllConnections();
        bridge?.close();
        external.closeAllConnections();
        external.close();
        const manager = path.join(baseDir, "mf-controller");
        if (fs.existsSync(manager) && fs.readdirSync(manager).some(dir => fs.existsSync(path.join(manager, dir, ".pm.sock")))) {
            const result = runPm("shutdown");
            assert.equal(result.status, 0, result.stderr);
        }
        vars.forEach((key, index) => {
            if (previous[index] === undefined) delete process.env[key];
            else process.env[key] = previous[index];
        });
        fs.rmSync(baseDir, { recursive: true, force: true });
    });

    external.listen(0, "127.0.0.1");
    await once(external, "listening");
    const local = http.createServer().listen(0, "127.0.0.1");
    await once(local, "listening");
    const port = local.address().port;
    local.close();
    const origin = "https://preview.example.org";
    const jsonFile = (name, value) => fs.writeFileSync(name, JSON.stringify(value));
    fs.mkdirSync(path.join(root, "src"), { recursive: true });
    fs.mkdirSync(path.join(app, "specs"), { recursive: true });
    fs.mkdirSync(path.join(app, "playwright-report"), { recursive: true });
    fs.mkdirSync(path.join(baseDir, "external"));
    jsonFile(path.join(baseDir, "external", "package.json"), {});
    // Workspace Playwright is also resolvable by external, which has no direct dependency.
    const hoisted = path.join(baseDir, "node_modules", "@playwright", "test");
    fs.mkdirSync(hoisted, { recursive: true });
    jsonFile(path.join(hoisted, "package.json"), { name: "@playwright/test", version: "1.0.0" });
    fs.mkdirSync(path.join(baseDir, "external", "specs"));
    fs.writeFileSync(path.join(baseDir, "external", "specs", "external-scenarios.md"), "Stale scenario");
    fs.mkdirSync(path.join(baseDir, "external", "playwright-report"));
    fs.writeFileSync(path.join(baseDir, "external", "playwright-report", "index.html"), "Stale report");
    jsonFile(path.join(app, "package.json"), {
        scripts: { dev: "node server.mjs" },
        devDependencies: { "@playwright/test": "1.0.0" },
    });
    fs.writeFileSync(path.join(app, "server.mjs"), `
        import http from "node:http";
        const port = Number(process.argv[process.argv.indexOf("--port") + 1]);
        http.createServer((_, response) => response.end(String(process.pid))).listen(port, "127.0.0.1");
    `);
    jsonFile(path.join(root, "src", "importMap.json"), { imports: { "@sample/menu": "https://cdn.example.org/navigation-mf/spa.js" } });
    jsonFile(path.join(root, "src", "importMap.dev.json"), { imports: {
        "@sample/menu": `http://127.0.0.1:${port}/src/spa.js`,
        "mfe-external": `http://localhost:${external.address().port}/src/spa.js`,
        "prod": "https://cdn.example.org/app.js",
        "all": `http://localhost:${port}/`,
        "bad,other": `http://localhost:${port}/`,
        "badPort": "http://localhost:port/src/spa.js",
    } });
    fs.writeFileSync(path.join(app, "specs", "navigation-scenarios.md"), "# Test\n<script>Alert</script>");
    fs.writeFileSync(path.join(app, "playwright-report", "index.html"), "<h1>Test report</h1>");
    fs.symlinkSync(configPath, path.join(app, "playwright-report", "secret.json"));
    jsonFile(path.join(app, "playwright-report", "report.json"), { stats: { expected: 3, unexpected: 2, skipped: 1 } });
    const git = (...args) => execFileSync("git", [
        "-c", "core.hooksPath=/dev/null", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.org",
        "-c", "commit.gpgsign=false", ...args,
    ], { cwd: app, encoding: "utf8" }).trim();
    git("init", "-q", "-b", "fixture");
    git("add", "package.json", "server.mjs", "playwright-report", "specs");
    git("commit", "-qm", "Fixture");
    const commit = git("rev-parse", "HEAD").slice(0, 8);
    fs.appendFileSync(path.join(app, "server.mjs"), "\n");
    fs.writeFileSync(path.join(app, "new file.txt"), "new");

    jsonFile(configPath, { port: 0, paths: { "@sample/menu": app } });
    const settings = resolveProjectConfig(root, { hosts: ["preview.example.org"] });
    await assert.rejects(startBridge({ ...settings, allowedOrigins: ["*"] }), /Invalid bridge origin/);
    await assert.rejects(startBridge({ ...settings, devImportMap: path.join(root, "missing.json") }), /import map not found/);
    assert.ok(!JSON.parse(fs.readFileSync(configPath, "utf8")).token);
    bridge = await startBridge({ ...settings, allowedOrigins: [origin + ":443/"] });
    assert.equal(bridge.address().address, "127.0.0.1");
    const token = JSON.parse(fs.readFileSync(configPath, "utf8")).token;
    assert.ok(token.length >= 32);
    if (process.platform !== "win32") assert.equal(fs.statSync(configPath).mode & 0o077, 0);
    const base = `http://127.0.0.1:${bridge.address().port}`;
    const headers = { origin, authorization: "Bearer " + token };
    const get = (route, method = "GET") => fetch(base + route, { headers, method });
    const route = "/modules/" + encodeURIComponent("@sample/menu");
    const health = await get("/health");
    assert.equal(health.status, 200);
    assert.ok(!(await health.text()).includes(token));
    const preflight = await get("/modules/status", "OPTIONS");
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
    assert.equal((await fetch(base + "/modules/status", { headers: { origin } })).status, 401);
    const untrusted = await fetch(base + "/modules/status", { headers: { ...headers, origin: "https://other.example.org" } });
    assert.equal(untrusted.status, 403);
    assert.equal(untrusted.headers.get("access-control-allow-origin"), null);
    const status = await (await get("/modules/status")).json();
    assert.equal(status.modules.length, 2);
    assert.equal(status.modules[0].projectName, "navigation");
    assert.equal(status.modules[0].projectPath, app);
    assert.equal(status.modules[0].status, "stopped");
    assert.equal(status.modules[0].reachable, false);
    assert.equal(status.modules[0].playwrightInstalled, true);
    assert.equal(status.modules[0].testingAvailable, true);
    assert.equal(status.modules[1].status, "external-running");
    assert.equal(status.modules[1].reachable, true);
    assert.equal(status.modules[1].playwrightInstalled, false);
    assert.equal(status.modules[1].testingAvailable, false);
    assert.equal(status.modules[1].testReportUrl, "");
    assert.equal((await get("/modules/mfe-external/test-report/index.html")).status, 404);
    assert.equal((await get("/modules/mfe-external/scenarios")).status, 404);
    assert.equal(Object.hasOwn(status.modules[0], "git"), false);
    redirect = true;
    const withGit = await (await get("/modules/status?git=1")).json();
    assert.equal(withGit.modules[1].reachable, false);
    assert.equal(followed, false);
    redirect = false;
    assert.deepEqual(withGit.modules[0].git, { branch: "fixture", commit, changes: 2, upstream: "", ahead: 0, behind: 0 });
    assert.equal(withGit.modules[1].git, null);
    assert.equal((await get("/modules/mfe-external/stop", "POST")).status, 409);
    assert.equal((await get("/modules/unknown/start", "POST")).status, 404);
    assert.deepEqual(status.modules[0].testReportStats, { all: 6, passed: 3, failed: 2, skipped: 1, flaky: 0 });
    const statsPath = path.join(app, "playwright-report", "report.json");
    jsonFile(statsPath, { suites: [{ suites: [{ specs: [{ tests: [{ status: "flaky" }, { status: "expected" }] }] }] }] });
    const nested = (await (await get("/modules/status")).json()).modules[0];
    assert.deepEqual(nested.testReportStats, { all: 2, passed: 1, failed: 0, skipped: 0, flaky: 1 });
    fs.writeFileSync(statsPath, "{");
    const malformed = (await (await get("/modules/status")).json()).modules[0];
    assert.equal(malformed.testReportStatsError, "report-json-read-failed");
    assert.equal(malformed.testReportStats, null);
    assert.match((await (await get(route + "/scenarios")).json()).html, /&lt;script&gt;/);
    assert.equal((await get(route + "/test-report/secret.json")).status, 404);
    const report = await fetch(base + route + "/test-report/index.html?token=" + token);
    assert.equal(await report.text(), "<h1>Test report</h1>");
    const readStream = async query => {
        const stream = await fetch(base + "/modules/status/stream?token=" + token + query, {
            headers: { origin }, signal: AbortSignal.timeout(8000),
        });
        const reader = stream.body.getReader();
        let payload = "";
        while (!payload.includes("event: runner-status") || !payload.endsWith("\n\n")) {
            const { done, value } = await reader.read();
            assert.equal(done, false);
            payload += Buffer.from(value).toString();
        }
        await reader.cancel();
        assert.ok(!payload.includes(token));
        return JSON.parse(payload.split("data: ")[1].trim());
    };
    const [plainStream, gitStream] = await Promise.all([readStream(""), readStream("&git=1")]);
    assert.equal(plainStream.modules[0].playwrightInstalled, true);
    assert.equal(Object.hasOwn(plainStream.modules[0], "git"), false);
    assert.deepEqual(gitStream.modules[0].git, withGit.modules[0].git);
    assert.ok(!fs.existsSync(path.join(root, "dev-pm.config.json")));

    const launches = [];
    const launch = t.mock.method(childProcess, "spawn", (command, args, options) => {
        launches.push({ command, args, options });
        const child = new EventEmitter();
        child.unref = () => {};
        queueMicrotask(() => {
            child.emit("spawn");
            child.emit("exit", 0);
        });
        return child;
    });
    try {
        assert.equal((await fetch(base + route + "/open/idea", { method: "POST" })).status, 401);
        assert.equal((await get(route + "/open/idea")).status, 404);
        assert.equal((await get(route + "/open/shell", "POST")).status, 404);
        assert.equal((await get("/modules/unknown/open/idea", "POST")).status, 404);
        assert.equal(launches.length, 0);
        for (const ide of ["idea", "webstorm", "vscode", "folder"]) {
            const response = await get(route + "/open/" + ide + "?path=/not-configured", "POST");
            assert.deepEqual(await response.json(), { ok: true });
            assert.equal(launches.at(-1).args.at(-1), app);
            assert.equal(launches.at(-1).options.shell, false);
        }
        assert.equal(launches.length, 4);
        if (process.platform === "darwin") {
            assert.deepEqual(launches[0].args, ["-na", "IntelliJ IDEA", "--args", app]);
            assert.deepEqual(launches[1].args, ["-a", "WebStorm", app]);
            assert.deepEqual(launches[2].args, ["-a", "Visual Studio Code", app]);
            assert.deepEqual(launches[3].args, [app]);
        }
    } finally {
        launch.mock.restore();
    }

    const waitForServer = async () => {
        for (let attempt = 0; attempt < 50; attempt++) {
            const response = await fetch(status.modules[0].devUrl).catch(() => null);
            if (response?.ok) return response.text();
            await delay(100);
        }
        assert.fail("Test module failed to start.");
    };
    const action = async name => {
        const response = await get(route + "/" + name + "?git=1", "POST");
        const result = await response.json();
        assert.equal(response.status, 200, JSON.stringify(result));
        assert.equal(result.ok, true);
        assert.equal(result.module.playwrightInstalled, true);
        assert.equal(result.module.git.branch, "fixture");
        return result.module;
    };
    await action("start");
    const first = await waitForServer();
    assert.equal((await get(route + "/start", "POST")).status, 409);
    assert.match(runPm("status").stdout, /@sample\/menu/);
    await action("restart");
    assert.notEqual(await waitForServer(), first);
    assert.equal((await action("stop")).status, "stopped");
});
