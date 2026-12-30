import { createDialogs, escapeHtml, getDialogsMarkup, type DialogState } from "./dialogs";
import { icon } from "./icons";
import { ideOptions, ideSymbols } from "./ide-icons";
import { createRunner } from "./runner";
import { preferencesMarkup, setupPreferences } from "./preferences";
import { readList, setupTools, toolsMarkup } from "./tools";
import { t } from "./i18n";
import styles from "./styles.css";
import dialogsCss from "./dialogs.css";

export type ImportMap = { imports: Record<string, string>; [key: string]: unknown };

type ControllerOptions = {
    original: ImportMap;
    effective: ImportMap;
    imports: Record<string, string>;
    devImports: Record<string, string>;
    position: string;
    label: string;
    version: string;
    runnerBridgeUrl: string;
    theme: "auto" | "dark" | "light";
    bridgeEnabled: boolean;
};

export type OverrideApi = {
    sessionAvailable: boolean;
    sessionOnly: boolean;
    setSessionOnly: (enabled: boolean) => void;
    replaceOverrides: (imports: Record<string, string>, disabled: string[]) => void;
    getOverrideMap: (includeDisabled?: boolean) => { imports: Record<string, string> };
    getDisabledOverrides: () => string[];
    setDisabledOverrides: (names: string[]) => void;
    addOverride: (name: string, url: string) => void;
    removeOverride: (name: string) => void;
    enableOverride: (name: string) => void;
    disableOverride: (name: string) => void;
    hasPendingChanges: () => boolean;
};

const testingKey = "mf-controller-testing";
const gitKey = "mf-controller-git";
const favoritesKey = "mf-controller-favorites";
const ideKey = "mf-controller-ide";
const checkKey = "mf-controller-check-servers";

export function mountController(options: ControllerOptions, api: OverrideApi) {
    const controllerId = "wja-mf-controller";
    if (document.getElementById(controllerId)) return;

    const { imports, devImports, bridgeEnabled, runnerBridgeUrl, version } = options;
    const devImportNames = [...new Set([...Object.keys(imports), ...Object.keys(devImports)])];
    let currentState: DialogState;

    const safeLabel = escapeHtml(options.label || "MF Controller");
    const host = document.createElement("div");
    host.id = controllerId;
    const controller = host.attachShadow({ mode: "open" });
    const stylesheet = new CSSStyleSheet();
    stylesheet.replaceSync(styles + "\n" + dialogsCss);
    controller.adoptedStyleSheets = [stylesheet];
    controller.innerHTML = `
        ${bridgeEnabled ? ideSymbols : ""}
        <button id="wja-imo-minimized-tab" data-title="Restore {label}">${icon("logo")}</button>
        <section aria-label="${safeLabel}" class="panel">
            <header class="panel-header">
                <span class="logo">${icon("logo")}</span>
                <h1>${safeLabel}</h1>
                <button class="icon-button" id="theme"></button>
                <button class="icon-button" id="wja-imo-minimize" data-title="Minimize">${icon("minus")}</button>
                <button class="icon-button" id="wja-imo-close" data-title="Close panel">${icon("x")}</button>
            </header>
            <div class="metrics" id="wja-mf-stats" aria-live="polite">
                <div><strong id="active"></strong><span data-i18n="Active"></span></div>
                <div><strong id="disabled"></strong><span data-i18n="Disabled"></span></div>
                <div><strong id="modules"></strong><span data-i18n="Modules"></span></div>
            </div>
            <div class="pending" id="pending" hidden>
                <span data-i18n="Reload to apply changes."></span>
                <button id="reload">${icon("reload")}<span data-i18n="Reload"></span></button>
            </div>
            <div class="bulk">
                <label id="wja-imo-enabled-toggle">
                    <input type="checkbox" role="switch" id="enable-all" data-title="Enable all"><span data-i18n="All"></span>
                </label>
                <button class="text-button" id="wja-imo-add-all" data-i18n="Add all"></button>
                <button class="text-button" id="wja-imo-remove-all" data-i18n="Remove all"></button>
            </div>
            <button class="primary" id="wja-imo-open">${icon("grid")}<span data-i18n="Open controls"></span>${icon("arrow")}</button>
            <div class="panel-tools">
                <button class="text-button" id="open-profiles">${icon("profiles")}<span data-i18n="Profiles"></span></button>
                <button class="text-button" id="open-map">${icon("map")}<span data-i18n="Import map"></span></button>
            </div>
            <footer class="panel-footer">
                <span id="wja-mf-runner-summary"></span>
                <button class="text-button" id="wja-imo-settings">${icon("settings")}<span data-i18n="Settings"></span></button>
            </footer>
        </section>
        <dialog id="settings" aria-labelledby="settings-heading">
            <header class="dialog-header">
                <div><h2 id="settings-heading" data-i18n="Settings"></h2><p class="summary">${safeLabel} · v${escapeHtml(version)}</p></div>
                <button class="icon-button" id="close-settings" data-dismiss data-title="Close settings">${icon("x")}</button>
            </header>
            <div class="dialog-form">
                ${preferencesMarkup}
                <fieldset id="ide" ${bridgeEnabled ? "" : "hidden"}>
                    <legend data-i18n="Preferred IDE"></legend>
                    <div class="ide-options">
                        ${ideOptions.map(ide => `<label>
                            <input type="radio" name="ide" value="${ide.id}" data-title="${ide.label}">${ide.icon}
                        </label>`).join("")}
                    </div>
                </fieldset>
                <div class="options">
                    <label class="ui-option"><span data-i18n="Override UI"></span><input id="wja-imo-toggle-ui" type="checkbox" role="switch" aria-describedby="override-ui-hint"></label>
                    <small id="override-ui-hint" data-i18n="When this is off, you can’t open the module list or profiles. Active overrides stay in effect."></small>
                    <div class="options" ${bridgeEnabled ? "" : "hidden"}>
                        <label class="ui-option"><span data-i18n="Check servers before reload"></span><input id="check-servers" type="checkbox" role="switch" aria-describedby="check-servers-hint"></label>
                        <small id="check-servers-hint" data-i18n="Warns you if a local server for an active override is unreachable."></small>
                        <label class="ui-option"><span data-i18n="Git information"></span><input id="git" type="checkbox" role="switch" aria-describedby="git-hint"></label>
                        <small id="git-hint" data-i18n="Shows the branch, local changes and available updates for each module."></small>
                        <label class="ui-option"><span data-i18n="Testing"></span><input id="testing" type="checkbox" role="switch" aria-describedby="testing-hint"></label>
                        <small id="testing-hint"><span data-i18n="Adds a column for test scenarios and Playwright results."></span> <span id="testing-status"></span></small>
                    </div>
                </div>
            </div>
        </dialog>
        ${toolsMarkup}
        ${getDialogsMarkup(bridgeEnabled)}
    `;

    const element = <T extends HTMLElement = HTMLElement>(id: string) => controller.getElementById(id) as T;
    controller.querySelectorAll<HTMLButtonElement>("[data-dismiss]").forEach(button => {
        button.onclick = () => button.closest("dialog")?.close();
    });

    const settings = element<HTMLDialogElement>("settings");
    const uiSwitch = element<HTMLInputElement>("wja-imo-toggle-ui");
    const enableAll = element<HTMLInputElement>("enable-all");
    const testing = element<HTMLInputElement>("testing");
    const git = element<HTMLInputElement>("git");
    const checkServers = element<HTMLInputElement>("check-servers");
    const ideInputs = controller.querySelectorAll<HTMLInputElement>("#ide input");
    const storage = element<HTMLSelectElement>("storage");
    const runnerSummary = element("wja-mf-runner-summary");
    const events = new AbortController();
    const { signal } = events;
    const refreshTools = setupTools(controller, api, options.original, options.effective);
    const warning = element<HTMLDialogElement>("server-warning");
    const notice = element<HTMLDialogElement>("notice");
    const showNotice = (message: string) => {
        if (signal.aborted) return;
        element("notice-text").textContent = message;
        notice.showModal();
    };

    const runner = createRunner(runnerBridgeUrl, renderRunner);
    const connect = (token?: string) => bridgeEnabled ? runner.connect(git.checked, token) : Promise.resolve(false);
    const reload = element<HTMLButtonElement>("reload");

    function localOverrides() {
        return Object.entries(api.getOverrideMap().imports).filter(([, value]) => {
            if (!/^(https?:)?\/\//i.test(value)) return false;
            const { hostname } = new URL(value, document.baseURI);
            return ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
        });
    }

    async function checkAndReload() {
        if (reload.disabled || signal.aborted) return;
        if (!bridgeEnabled || !checkServers.checked || !localOverrides().length) return location.reload();

        reload.disabled = true;
        const label = reload.querySelector("span")!;
        label.textContent = t("Checking…");
        const connected = await runner.refresh();
        reload.disabled = false;
        label.textContent = t("Reload");
        if (signal.aborted) return;

        const missing = localOverrides().map(([name, url]) => ({
            name, url, module: connected ? runner.registered(name, url) : undefined,
        })).filter(item => !item.module?.reachable);
        if (!missing.length) return location.reload();

        element("unavailable").replaceChildren(...missing.map(({ name, url }) => {
            const row = document.createElement("li");
            row.textContent = name + " · " + url;
            return row;
        }));
        element("unchecked").hidden = missing.every(item => item.module);
        const startable = missing.filter(item => item.module?.exists);
        const start = element<HTMLButtonElement>("start-unavailable");
        const disable = element<HTMLButtonElement>("disable-unavailable");
        const force = element<HTMLButtonElement>("force-reload");
        start.hidden = !startable.length;
        start.onclick = async () => {
            start.disabled = disable.disabled = force.disabled = true;
            start.textContent = t("Starting…");
            try {
                for (const { name, url } of startable) {
                    if (!warning.open) return;
                    if (api.getOverrideMap().imports[name] !== url) continue;
                    if (!await runner.ensureRunning(name, url)) {
                        if (warning.open) showNotice(t("Could not start {name}.", { name }));
                        return;
                    }
                }
            } finally {
                start.disabled = disable.disabled = force.disabled = false;
                start.textContent = t("Start servers");
            }
            if (!warning.open) return;
            warning.close();
            void checkAndReload();
        };
        disable.onclick = () => {
            const current = api.getOverrideMap().imports;
            const names = missing.filter(item => current[item.name] === item.url).map(item => item.name);
            api.setDisabledOverrides([...api.getDisabledOverrides(), ...names]);
            warning.close();
            void checkAndReload();
        };
        force.onclick = () => location.reload();
        warning.showModal();
    }

    async function startAndEnable(name: string) {
        const url = devImports[name];
        if (!url || currentState.busyModule || reload.disabled) return;
        const session = api.sessionOnly;
        currentState.busyModule = name;
        dialogs.render();
        try {
            const ready = await runner.ensureRunning(name, url);
            if (signal.aborted || session !== api.sessionOnly || !element<HTMLDialogElement>("wja-imo-list-dialog").open) return;
            if (!ready) return showNotice(t("Could not start {name}.", { name }));
            api.addOverride(name, url);
            api.enableOverride(name);
            dialogs.closeAll();
            await checkAndReload();
        } catch {
            showNotice(t("Check the site storage settings and try again."));
        } finally {
            currentState.busyModule = "";
            dialogs.render();
        }
    }

    const dialogs = createDialogs({
        onStartAndEnable: startAndEnable,
        onToggleFavorite: name => {
            const favorites = currentState.favorites;
            if (favorites.has(name)) favorites.delete(name);
            else favorites.add(name);
            localStorage.setItem(favoritesKey, JSON.stringify([...favorites]));
            refreshState();
        },
        onOpenProject: async name => {
            if (!currentState.runner.modules[name]?.exists) return;
            try {
                await runner.open(name, currentState.ide.id);
            } catch {
                showNotice(t("Could not open {name}. Check your IDE launcher.", { name }));
            }
        },
        controller,
        devImportNames,
        devImports,
        bridgeEnabled,
        getCurrentState: () => currentState,
        getDefaultUrlForModule: name => Object.hasOwn(imports, name) ? imports[name] : "",
        onSetOverride: (name, url, disabled) => {
            if (!url) {
                api.removeOverride(name);
                return;
            }
            if (currentState.overrides[name] !== url) api.addOverride(name, url);
            if (disabled) api.disableOverride(name);
            else api.enableOverride(name);
        },
        onServerAction: runner.run,
        onGitAction: runner.runGit,
        getTestReportUrl: runner.reportUrl,
        getScenarioHtml: runner.scenarios,
        onSaveRunnerToken: connect,
    });

    function renderRunner() {
        if (signal.aborted) return;
        const { connectionStatus, modules } = runner.state;
        const projects = Object.values(modules);
        const connected = connectionStatus === "connected";
        const supported = projects.some(module => module.playwrightInstalled);
        testing.disabled = !supported;
        testing.checked = supported && localStorage.getItem(testingKey) === "true";
        currentState.testingEnabled = testing.checked;
        currentState.gitEnabled = connected && git.checked;
        element("testing-status").textContent = supported ? ""
            : connected ? t("Playwright is not installed.") : t("Connect the bridge to detect Playwright.");

        if (bridgeEnabled) {
            runnerSummary.dataset.state = connectionStatus;
            if (connected) {
                const count = projects.filter(module => module.reachable).length;
                runnerSummary.textContent = t(count === 1 ? "{count} server running" : "{count} servers running", { count });
            } else {
                const labels = { unknown: "Connecting…", unavailable: "Bridge offline", unauthorized: "Token required" };
                runnerSummary.textContent = t(labels[connectionStatus]);
            }
        }
        dialogs.render();
    }

    function refreshState() {
        if (signal.aborted) return;
        const { imports: overrides } = api.getOverrideMap(true);
        const disabledSet = new Set(api.getDisabledOverrides());
        const names = Object.keys(overrides);
        const disabledCount = names.filter(name => disabledSet.has(name)).length;
        const activeCount = names.length - disabledCount;
        const uiEnabled = localStorage.getItem("imo-ui") !== "false";
        const savedIde = localStorage.getItem(ideKey);
        currentState = {
            ide: ideOptions.find(option => option.id === savedIde) ?? ideOptions[0],
            favorites: new Set(readList(favoritesKey).filter((value): value is string => typeof value === "string")),
            gitEnabled: false,
            testingEnabled: false,
            busyModule: currentState?.busyModule || "",
            overrides, disabledSet, disabledCount, activeCount,
            hasPendingChanges: api.hasPendingChanges(),
            runner: runner.state,
        };

        element("active").textContent = String(activeCount);
        element("disabled").textContent = String(disabledCount);
        element("pending").hidden = !currentState.hasPendingChanges;
        element("wja-imo-remove-all").toggleAttribute("disabled", !names.length);
        host.toggleAttribute("data-active", activeCount > 0);
        enableAll.disabled = !names.length;
        enableAll.checked = activeCount > 0 && !disabledCount;
        enableAll.indeterminate = activeCount > 0 && disabledCount > 0;

        uiSwitch.checked = uiEnabled;
        element("open-profiles").toggleAttribute("disabled", !uiEnabled);
        element("wja-imo-open").toggleAttribute("disabled", !uiEnabled);
        if (!uiEnabled) {
            dialogs.closeAll();
            element<HTMLDialogElement>("profiles").close();
        }
        storage.value = api.sessionOnly ? "session" : "persistent";
        git.checked = localStorage.getItem(gitKey) === "true";
        checkServers.checked = localStorage.getItem(checkKey) !== "false";
        for (const input of ideInputs) input.checked = input.value === currentState.ide.id;
        renderRunner();
        refreshTools();
    }

    if (!bridgeEnabled) runnerSummary.textContent = "v" + version;
    element("modules").textContent = String(devImportNames.length);
    element("wja-imo-add-all").toggleAttribute("disabled", !Object.keys(devImports).length);
    storage.disabled = !api.sessionAvailable;
    storage.onchange = () => api.setSessionOnly(storage.value === "session");
    git.onchange = () => {
        localStorage.setItem(gitKey, String(git.checked));
        renderRunner();
        void connect();
    };
    testing.onchange = () => {
        localStorage.setItem(testingKey, String(testing.checked));
        renderRunner();
    };
    checkServers.onchange = () => localStorage.setItem(checkKey, String(checkServers.checked));
    for (const input of ideInputs) {
        input.onchange = () => {
            localStorage.setItem(ideKey, input.value);
            refreshState();
        };
    }
    uiSwitch.onchange = () => {
        localStorage.setItem("imo-ui", String(uiSwitch.checked));
        refreshState();
    };
    element("wja-imo-close").onclick = () => {
        events.abort();
        runner.disconnect();
        dialogs.closeAll();
        host.remove();
    };
    element("wja-imo-settings").onclick = () => settings.showModal();
    reload.onclick = checkAndReload;
    element("wja-imo-open").onclick = () => {
        if (currentState.runner.connectionStatus === "unavailable") void connect();
        dialogs.openControls();
    };
    element("wja-imo-add-all").onclick = () => {
        const disabled = api.getDisabledOverrides().filter(name => !Object.hasOwn(devImports, name));
        api.replaceOverrides({ ...api.getOverrideMap(true).imports, ...devImports }, disabled);
    };
    element("wja-imo-remove-all").onclick = () => api.replaceOverrides({}, []);
    enableAll.onchange = () => {
        api.setDisabledOverrides(enableAll.checked ? [] : Object.keys(currentState.overrides));
    };
    window.addEventListener("import-map-overrides:change", refreshState, { signal });
    window.addEventListener("storage", ({ key }) => {
        if (!key || ["imo-ui", "import-map-overrides-disabled", favoritesKey, testingKey, gitKey, ideKey, checkKey,
            "mf-controller-profiles"].includes(key) || key.startsWith("import-map-override:")) refreshState();
        if (key === gitKey) void connect();
    }, { signal });

    document.body.append(host);
    setupPreferences(controller, options, signal, refreshState);
    void connect();
}
