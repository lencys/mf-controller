export type RunnerModuleState = {
    moduleName: string;
    projectPath: string;
    exists: boolean;
    devUrl: string;
    status:
        | "running"
        | "stopped"
        | "starting"
        | "stopping"
        | "error"
        | "external-running"
        | "missing-project"
        | "unknown";
    reachable?: boolean;
    playwrightInstalled?: boolean;
    git?: { branch: string; commit: string; changes: number; upstream: string; ahead: number; behind: number } | null;
    testReportUrl?: string;
    testReportStats?: {
        all: number;
        passed: number;
        failed: number;
        flaky: number;
        skipped: number;
    };
    scenarioUrl?: string;
};

export type RunnerState = {
    connectionStatus: "unknown" | "connected" | "unauthorized" | "unavailable";
    modules: Record<string, RunnerModuleState>;
};
export type GitAction = "fetch" | "update";
export type GitResult = { status: string; git?: RunnerModuleState["git"] };
export type ServerAction = "start" | "stop" | "restart";
type Status = { modules: RunnerModuleState[] };
const tokenKey = "wja-mf-dev-bridge-token";

export function createRunner(bridgeUrl: string, render: () => void) {
    const state: RunnerState = { connectionStatus: "unknown", modules: {} };
    let connection = new AbortController();
    let stream: EventSource | undefined;
    let interval = 0;
    let origin = bridgeUrl;
    let token = "";
    let git = "";

    function disconnect() {
        connection.abort();
        stream?.close();
        window.clearInterval(interval);
        interval = 0;
    }

    function fail(error: unknown) {
        disconnect();
        state.connectionStatus = error instanceof Error && error.message === "unauthorized" ? "unauthorized" : "unavailable";
        state.modules = {};
        render();
    }

    async function request(path: string, method = "GET", timeout = method === "GET" ? 8000 : 18000) {
        const { signal } = connection;
        // A POST might have succeeded even if its response was lost. Never retry it.
        const urls = method === "GET" ? new Set([origin, bridgeUrl, bridgeUrl.replace("127.0.0.1", "localhost")]) : [origin];
        for (const url of urls) {
            let response: Response;
            try {
                response = await fetch(url + path, {
                    method,
                    credentials: "omit",
                    redirect: "error",
                    signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
                    headers: { Authorization: `Bearer ${token}` },
                });
            } catch {
                signal.throwIfAborted();
                continue;
            }
            if (response.status === 401) throw new Error("unauthorized");
            const payload = await response.json();
            signal.throwIfAborted();
            origin = url;
            if (!response.ok && !payload.module && !(response.status === 409 && payload.status)) throw new Error(payload.error || response.statusText);
            return payload;
        }
        throw new Error("Bridge offline");
    }

    // EventSource and the report iframe cannot send an Authorization header.
    function resourceUrl(path?: string) {
        if (!path) return "";
        const url = new URL(origin + path);
        url.searchParams.set("token", token);
        return url.href;
    }

    function update({ modules }: Status) {
        state.modules = Object.fromEntries(modules.map(module => [module.moduleName, module]));
        state.connectionStatus = "connected";
        render();
    }

    async function refresh() {
        const { signal } = connection;
        if (!token || signal.aborted) return false;
        try {
            const status = await request("/modules/status" + git);
            if (signal.aborted) return false;
            update(status);
            return true;
        } catch (error) {
            if (!signal.aborted) fail(error);
            return false;
        }
    }

    async function connect(includeGit: boolean, newToken?: string) {
        disconnect();
        connection = new AbortController();
        const { signal } = connection;
        git = includeGit ? "?git=1" : "";
        token = newToken ?? localStorage.getItem(tokenKey) ?? "";
        if (!token) {
            fail(new Error("unauthorized"));
            return false;
        }
        if (!await refresh() || signal.aborted) return false;
        if (newToken) localStorage.setItem(tokenKey, newToken);

        function poll() {
            if (signal.aborted || interval) return;
            stream?.close();
            interval = window.setInterval(refresh, 5000);
        }

        try {
            stream = new EventSource(resourceUrl("/modules/status/stream" + git));
            stream.addEventListener("runner-status", event => {
                try {
                    update(JSON.parse((event as MessageEvent).data));
                } catch {
                    void refresh();
                }
            }, { signal });
            stream.addEventListener("runner-error", refresh, { signal });
            stream.addEventListener("error", poll, { signal });
        } catch {
            poll();
        }
        return true;
    }

    async function run(name: string, command: ServerAction): Promise<boolean> {
        const module = state.modules[name];
        const { signal } = connection;
        if (!module?.exists || signal.aborted) return false;
        module.status = command === "stop" ? "stopping" : "starting";
        render();
        try {
            const result = await request(`/modules/${encodeURIComponent(name)}/${command}${git}`, "POST");
            if (signal.aborted) return false;
            if (!result.module) return refresh();
            state.modules[name] = result.module;
            render();
            return result.ok !== false || result.module.reachable === true || result.module.status === "starting";
        } catch (error) {
            if (!signal.aborted) fail(error);
            return false;
        }
    }

    async function runGit(action: GitAction, names: string[], progress: (done: number) => void) {
        const { signal } = connection;
        const results = new Map<string, GitResult>();
        let next = 0;
        const worker = async () => {
            while (next < names.length && !signal.aborted) {
                const name = names[next++];
                try {
                    const result = await request(`/modules/${encodeURIComponent(name)}/git/${action}`, "POST", 60000);
                    const project = state.modules[name];
                    if (project && Object.hasOwn(result, "git")) {
                        for (const module of Object.values(state.modules)) {
                            if (module === project || (project.projectPath && project.projectPath === module.projectPath)) module.git = result.git;
                        }
                    }
                    results.set(name, result);
                } catch {
                    results.set(name, { status: "failed" });
                }
                progress(results.size);
            }
        };
        await Promise.all(Array.from({ length: Math.min(names.length, 3) }, worker));
        return results;
    }

    function registered(name: string, url: string) {
        const module = state.modules[name];
        return module?.devUrl === new URL(url, document.baseURI).href ? module : undefined;
    }

    async function ensureRunning(name: string, url: string) {
        const { signal } = connection;
        const module = registered(name, url);
        if (!module?.exists || module.status === "stopping") return false;
        if (module.reachable) return await refresh() && registered(name, url)?.reachable === true;
        if (module.status !== "starting" && !await run(name, module.status === "error" ? "restart" : "start")) return false;

        // A process can be running before Vite serves its entry module.
        const until = Date.now() + 20000;
        while (!signal.aborted && Date.now() < until) {
            const current = registered(name, url);
            if (!current || current.status === "error") return false;
            if (current.reachable) return true;
            await new Promise(resolve => window.setTimeout(resolve, 500));
            if (signal.aborted || !await refresh()) return false;
        }
        return false;
    }

    return {
        state, connect, disconnect, refresh, registered, ensureRunning, run, runGit,
        open: (name: string, ide: string) => request(`/modules/${encodeURIComponent(name)}/open/${ide}`, "POST"),
        reportUrl: (name: string) => resourceUrl(state.modules[name]?.testReportUrl),
        async scenarios(name: string) {
            const path = state.modules[name]?.scenarioUrl;
            return path ? (await request(path)).html || "" : "";
        },
    };
}
