import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { once } from "node:events";
import { bridgeOptions, discoverModules, managerDirectory, runDevPm } from "./modules.js";
import { createGitService, hasPlaywright, openProject } from "./projects.js";
import { getTestReportMeta, getScenarioMeta, isFileInside, renderMarkdownToHtml, sendFile } from "./reports.js";

const HOST = "127.0.0.1";
const TOKEN_HEADER = "authorization";
const FALLBACK_TOKEN_HEADER = "x-imo-bridge-token";
const PROBE_TIMEOUT_MS = 1200;
const STATUS_STREAM_INTERVAL_MS = 5000;
const STATUS_STREAM_HEARTBEAT_MS = 25000;
const STATUS_SETTLE_INTERVAL_MS = 1000;
const STATUS_SETTLE_WINDOW_MS = 10000;
const DEFAULT_CORS_REQUEST_HEADERS = `authorization,content-type,${FALLBACK_TOKEN_HEADER}`;

const json = (response, statusCode, payload, headers = {}) => {
    response.writeHead(statusCode, {
        "content-type": "application/json; charset=utf-8",
        ...headers,
    });
    response.end(JSON.stringify(payload));
};

const parseDevPmStatus = (output) => {
    const statuses = new Map();
    for (const line of output.split(/\r?\n/)) {
        const cells = line.split("│").slice(1, -1).map(cell => cell.trim());
        if (cells.length < 7 || !/^\d+$/.test(cells[0])) continue;
        const [, name, statusText, , , pid, restarts] = cells;
        statuses.set(name, { statusText, pid, restarts: Number(restarts) });
    }
    return statuses;
};

const probeUrl = async (url) => {
    try {
        const response = await fetch(url, { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS), redirect: "error" });
        await response.body?.cancel();
        return response.ok || response.status === 304;
    } catch {
        return false;
    }
};

const normalizeManagedStatus = (statusText) => {
    const normalized = String(statusText || "").toLowerCase();

    if (normalized.includes("running") || normalized.includes("started")) return "running";
    if (normalized.includes("waiting")) return "starting";
    if (normalized.includes("stopping")) return "stopping";
    if (normalized.includes("backoff")) return "error";
    if (normalized.includes("stopped")) return "stopped";

    return "unknown";
};

const getRequestToken = (authHeader, fallbackHeader, queryToken) => {
    const match = String(authHeader || "").match(/^Bearer\s+(.+)$/i);
    return (
        match?.[1]?.trim() ||
        String(fallbackHeader || "").trim() ||
        String(queryToken || "").trim()
    );
};

const reportRoute = /^\/modules\/([^/]+)\/test-report(?:\/(.*))?$/;

const hasValidReportReferrerToken = (request, expectedToken, route) => {
    const referrer = request.headers.referer || request.headers.referrer || "";
    if (!referrer) return false;

    try {
        const referrerUrl = new URL(String(referrer));
        return (
            referrerUrl.host === request.headers.host &&
            referrerUrl.pathname.split("/")[2] === route.split("/")[2] &&
            reportRoute.test(referrerUrl.pathname) &&
            (referrerUrl.searchParams.get("token") || referrerUrl.searchParams.get("imo_token")) === expectedToken
        );
    } catch {
        return false;
    }
};

/**
 * Creates a loopback-only process bridge for this project's configured development modules.
 * @param {object} project Resolved settings shared with the Vite plugin.
 * @returns {Promise<http.Server>} Listening server, including active status streams.
 */
export async function startBridge(project) {
    const options = bridgeOptions(project, true);
    const modules = discoverModules(options);
    const directory = managerDirectory(options, modules);
    const git = createGitService();
    for (const module of modules) {
        module.playwrightInstalled = module.exists && hasPlaywright(module.projectPath);
    }

    const loadStatusPayload = async (includeGit = false, selected = modules) => {
        const statusResult = await runDevPm(directory, ["status"]);
        const managedStatuses = parseDevPmStatus(statusResult.stdout);

        const statuses = await Promise.all(
            selected.map(async (module) => {
                const managed = managedStatuses.get(module.moduleName) || null;
                const managedStatus = normalizeManagedStatus(managed?.statusText);
                const isReachable = await probeUrl(module.devUrl);
                const testReport = getTestReportMeta(module);
                const scenario = getScenarioMeta(module);
                let status = "stopped";

                if (!module.exists) {
                    status = "missing-project";
                } else if (managedStatus === "running" || managedStatus === "starting") {
                    status = isReachable ? "running" : "starting";
                } else if (["stopping", "error"].includes(managedStatus)) {
                    status = managedStatus;
                } else if (isReachable) {
                    status = "external-running";
                }

                return {
                    moduleName: module.moduleName,
                    moduleId: module.moduleId,
                    alias: module.alias,
                    projectName: module.projectName,
                    projectPath: module.projectPath,
                    exists: module.exists,
                    devUrl: module.devUrl,
                    devOrigin: module.devOrigin,
                    port: module.devPort,
                    status,
                    reachable: isReachable,
                    managed: ["running", "starting", "stopping", "error"].includes(managedStatus),
                    managedStatus,
                    pid: managed?.pid || "",
                    restarts: managed?.restarts || 0,
                    playwrightInstalled: module.playwrightInstalled,
                    testReportExists: Boolean(testReport?.exists),
                    testReportPath: testReport?.exists ? testReport.indexPath : "",
                    testReportUrl: testReport?.url || "",
                    testReportStatsExists: Boolean(testReport?.statsPath),
                    testReportStatsPath: testReport?.statsPath || "",
                    testReportStats: testReport?.stats || null,
                    testReportStatsError: testReport?.statsError || "",
                    scenarioExists: Boolean(scenario?.exists),
                    scenarioPath: scenario?.exists ? scenario.scenarioPath : "",
                    scenarioUrl: scenario?.url || "",
                    testingAvailable: Boolean(scenario?.exists || testReport?.exists),
                };
            }),
        );

        if (includeGit) await git.read(statuses);
        return {
            ok: true,
            rootDir: options.rootDir,
            workspaceDir: options.workspaceDir,
            modules: statuses,
            devPm: {
                code: statusResult.code,
                stderr: statusResult.code === 0 ? "" : "dev-pm-status-failed",
            },
        };
    };

    const clients = new Set();
    let pollTimer;
    let heartbeat;
    let settleTimer;
    let settleUntil = 0;
    let refreshing = false;

    const disconnect = client => {
        clients.delete(client);
        if (clients.size) return;
        clearInterval(pollTimer);
        clearInterval(heartbeat);
        clearInterval(settleTimer);
        settleTimer = null;
        settleUntil = 0;
    };

    const write = (client, chunk) => {
        const { response } = client;
        if (response.destroyed || response.writableEnded) return disconnect(client);
        try {
            response.write(chunk);
        } catch {
            disconnect(client);
        }
    };

    const publish = (recipients, status, force) => {
        if (!recipients.length) return;
        const data = JSON.stringify(status);
        for (const client of recipients) {
            if (!force && client.lastStatus === data) continue;
            client.lastStatus = data;
            write(client, `event: runner-status\ndata: ${data}\n\n`);
        }
    };

    const sendStatus = async (recipients, force = false) => {
        try {
            const status = await loadStatusPayload();
            // Serialize the plain snapshot before adding opt-in repository data.
            publish(recipients.filter(client => !client.git), status, force);
            const gitClients = recipients.filter(client => client.git);
            if (gitClients.length) {
                await git.read(status.modules);
                publish(gitClients, status, force);
            }
        } catch {
            for (const client of recipients) {
                write(client, 'event: runner-error\ndata: {"ok":false,"error":"status-refresh-failed"}\n\n');
            }
        }
    };

    const poll = async (force = false) => {
        if (!clients.size || refreshing) return;
        refreshing = true;
        try {
            await sendStatus([...clients], force);
        } finally {
            refreshing = false;
        }
    };

    // Keep the normal polling cadence while checking startup or shutdown more often.
    const pollAfterAction = () => {
        if (!clients.size) return;
        void poll(true);
        settleUntil = Date.now() + STATUS_SETTLE_WINDOW_MS;
        if (settleTimer) return;
        settleTimer = setInterval(() => {
            if (Date.now() < settleUntil) return void poll();
            clearInterval(settleTimer);
            settleTimer = null;
        }, STATUS_SETTLE_INTERVAL_MS);
    };

    const handleStatusStream = (response, corsHeaders, git) => {
        response.writeHead(200, {
            ...corsHeaders,
            "content-type": "text/event-stream; charset=utf-8",
            "cache-control": "no-cache, no-transform",
            connection: "keep-alive",
            "x-accel-buffering": "no",
        });

        const client = { git, response };
        clients.add(client);
        response.once("close", () => disconnect(client));
        if (clients.size === 1) {
            heartbeat = setInterval(() => {
                for (const subscriber of clients) write(subscriber, ": heartbeat\n\n");
            }, STATUS_STREAM_HEARTBEAT_MS);
            pollTimer = setInterval(poll, STATUS_STREAM_INTERVAL_MS);
        }
        write(client, ": connected\n\n");
        void sendStatus([client]);
    };

    const moduleByRouteId = (moduleId) => {
        const moduleName = decodeURIComponent(moduleId);
        return modules.find((module) => module.moduleName === moduleName) || null;
    };

    const changeProcess = async (module, action, includeGit) => {
        const current = (await loadStatusPayload(includeGit, [module])).modules[0];
        if (!current?.exists) {
            return { statusCode: 404, payload: { ok: false, status: "missing-project", module: current } };
        }

        const permitted = {
            start: current.status === "stopped",
            restart: current.managed && ["running", "starting", "error"].includes(current.status),
            stop: current.managed,
        };
        if (!permitted[action]) {
            return { statusCode: 409, payload: { ok: false, status: current.status, module: current } };
        }

        const result = await runDevPm(directory, [action, module.moduleName]);
        const next = (await loadStatusPayload(includeGit, [module])).modules[0];
        const ok = result.code === 0 && !result.stdout.includes("No matching scripts");
        const devPm = { code: result.code, stdout: ok ? result.stdout : "", stderr: ok ? "" : "dev-pm-action-failed" };
        return { statusCode: ok ? 200 : 500, payload: { ok, module: next, devPm } };
    };

    const serveTestReport = (module, filename, response, corsHeaders) => {
        const testReport = getTestReportMeta(module, false);
        if (!testReport?.exists) {
            json(response, 404, { ok: false, error: "test-report-not-found", moduleName: module.moduleName }, corsHeaders);
            return;
        }

        const requestedPath = decodeURIComponent(filename || "index.html");
        const filePath = path.resolve(testReport.reportDir, requestedPath);
        if (filePath !== testReport.reportDir && !filePath.startsWith(`${testReport.reportDir}${path.sep}`)) {
            json(response, 403, { ok: false, error: "invalid-report-path" }, corsHeaders);
            return;
        }

        if (!isFileInside(testReport.reportDir, filePath)) {
            json(response, 404, { ok: false, error: "test-report-file-not-found" }, corsHeaders);
            return;
        }

        sendFile(response, filePath, corsHeaders);
    };

    const serveScenarios = (module, response, corsHeaders) => {
        const scenario = getScenarioMeta(module);
        if (!scenario?.exists) {
            json(response, 404, { ok: false, error: "scenarios-not-found", moduleName: module.moduleName }, corsHeaders);
            return;
        }

        const markdown = fs.readFileSync(scenario.scenarioPath, "utf8");
        json(response, 200, {
            ok: true,
            moduleName: module.moduleName,
            scenarioPath: scenario.scenarioPath,
            html: renderMarkdownToHtml(markdown),
        }, corsHeaders);
    };

    const server = http.createServer(async (request, response) => {
        const origin = request.headers.origin;
        const corsHeaders = { vary: "Origin", "cache-control": "no-store", "referrer-policy": "same-origin" };
        const host = request.headers.host;
        const port = server.address()?.port;
        if (host !== "127.0.0.1:" + port && host !== "localhost:" + port) {
            json(response, 403, { ok: false, error: "host-not-allowed" });
            return;
        }
        if (origin && !options.allowedOrigins.includes(origin) && origin !== "http://" + host) {
            json(response, 403, { ok: false, error: "origin-not-allowed" });
            return;
        }
        if (origin) corsHeaders["access-control-allow-origin"] = origin;
        if (request.method === "OPTIONS") {
            response.writeHead(204, {
                ...corsHeaders,
                "access-control-allow-methods": "GET,POST,OPTIONS",
                "access-control-allow-headers": DEFAULT_CORS_REQUEST_HEADERS,
                "access-control-allow-private-network": "true",
                "access-control-max-age": "600",
            });
            response.end();
            return;
        }

        if (!URL.canParse(request.url, "http://" + host)) {
            json(response, 400, { ok: false, error: "invalid-url" }, corsHeaders);
            return;
        }
        const url = new URL(request.url, "http://" + host);
        const route = url.pathname;
        const report = route.match(reportRoute);
        const includeGit = url.searchParams.get("git") === "1";
        const requestToken = getRequestToken(
            request.headers[TOKEN_HEADER],
            request.headers[FALLBACK_TOKEN_HEADER],
            url.searchParams.get("token") || url.searchParams.get("imo_token"),
        );
        const hasValidToken = requestToken === options.token || (report && hasValidReportReferrerToken(request, options.token, route));
        if (route !== "/" && route !== "/health" && !hasValidToken) {
            json(response, 401, {
                ok: false,
                error: "unauthorized",
                reason: requestToken ? "invalid-token" : "missing-token",
                receivedTokenLength: requestToken.length,
            }, corsHeaders);
            return;
        }

        try {
            if (request.method === "GET" && (route === "/" || route === "/health")) {
                json(response, 200, { ok: true, service: "mf-dev-bridge", tokenRequired: true }, corsHeaders);
                return;
            }

            if (request.method === "GET" && route === "/modules/status/stream") {
                handleStatusStream(response, corsHeaders, includeGit);
                return;
            }

            if (request.method === "GET" && route === "/modules/status") {
                json(response, 200, await loadStatusPayload(includeGit), corsHeaders);
                return;
            }

            const scenarios = route.match(/^\/modules\/([^/]+)\/scenarios$/);
            if (request.method === "GET" && (report || scenarios)) {
                const module = moduleByRouteId((report || scenarios)[1]);
                if (!module) return json(response, 404, { ok: false, error: "unknown-module" }, corsHeaders);
                if (report) return serveTestReport(module, report[2], response, corsHeaders);
                return serveScenarios(module, response, corsHeaders);
            }

            const gitAction = route.match(/^\/modules\/([^/]+)\/git\/(fetch|update)$/);
            if (request.method === "POST" && gitAction) {
                request.resume();
                if (getRequestToken(request.headers[TOKEN_HEADER], request.headers[FALLBACK_TOKEN_HEADER]) !== options.token) {
                    return json(response, 401, { ok: false, error: "unauthorized" }, corsHeaders);
                }
                const module = moduleByRouteId(gitAction[1]);
                if (!module?.exists || !fs.statSync(path.join(module.projectPath, "package.json"), { throwIfNoEntry: false })?.isFile()) {
                    return json(response, 404, { ok: false, error: "missing-project" }, corsHeaders);
                }
                const result = await git.run(module.projectPath, gitAction[2]);
                const ok = ["updated", "current", "fetched"].includes(result.status);
                json(response, ok ? 200 : 409, { ok, ...result }, corsHeaders);
                return;
            }

            const openMatch = route.match(/^\/modules\/([^/]+)\/open\/(idea|webstorm|vscode|folder)$/);
            if (request.method === "POST" && openMatch) {
                request.resume();
                const module = moduleByRouteId(openMatch[1]);
                if (!module?.exists || !fs.statSync(path.join(module.projectPath, "package.json"), { throwIfNoEntry: false })?.isFile()) {
                    json(response, 404, { ok: false, error: "missing-project" }, corsHeaders);
                    return;
                }
                const opened = await openProject(module.projectPath, openMatch[2]);
                if (opened) json(response, 200, { ok: true }, corsHeaders);
                else json(response, 503, { ok: false, error: "launcher-unavailable" }, corsHeaders);
                return;
            }

            const actionMatch = route.match(/^\/modules\/([^/]+)\/(start|stop|restart)$/);
            if (request.method === "POST" && actionMatch) {
                request.resume();
                const module = moduleByRouteId(actionMatch[1]);
                if (!module) {
                    json(response, 404, { ok: false, error: "unknown-module" }, corsHeaders);
                    return;
                }

                const result = await changeProcess(module, actionMatch[2], includeGit);
                json(response, result.statusCode, result.payload, corsHeaders);
                pollAfterAction();
                return;
            }

            json(response, 404, { ok: false, error: "not-found" }, corsHeaders);
        } catch (error) {
            const invalid = error instanceof URIError;
            json(response, invalid ? 400 : 500, { ok: false, error: invalid ? "invalid-path" : "bridge-request-failed" }, corsHeaders);
        }
    });

    server.listen(options.port, HOST);
    await once(server, "listening");
    console.log(`[mf-controller] http://${HOST}:${server.address().port} · ${modules.length} modules`);
    console.log(`[mf-controller] config: ${options.configPath}`);
    if (process.stdout.isTTY && !process.env.MF_DEV_BRIDGE_TOKEN) console.log(`[mf-controller] token: ${options.token}`);
    return server;
}
