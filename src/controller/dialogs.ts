import type { GitAction, GitResult, RunnerModuleState, RunnerState, ServerAction } from "./runner";
import { newCommits, t } from "./i18n";
import { icon, type IconName } from "./icons";
import type { IdeOption } from "./ide-icons";

export type DialogState = {
    overrides: Record<string, string>;
    disabledSet: Set<string>;
    disabledCount: number;
    activeCount: number;
    hasPendingChanges: boolean;
    testingEnabled: boolean;
    gitEnabled: boolean;
    ide: IdeOption;
    favorites: Set<string>;
    busyModule: string;
    runner: RunnerState;
};

type DialogsOptions = {
    controller: ShadowRoot;
    bridgeEnabled: boolean;
    devImports: Record<string, string>;
    devImportNames: string[];
    getCurrentState: () => DialogState;
    getDefaultUrlForModule: (moduleName: string) => string;
    onSetOverride: (moduleName: string, url: string, disabled: boolean) => void;
    onToggleFavorite: (name: string) => void;
    onStartAndEnable: (name: string) => void;
    onOpenProject: (name: string) => void;
    onGitAction: (action: GitAction, names: string[], progress: (done: number) => void) => Promise<Map<string, GitResult>>;
    onServerAction: (name: string, action: ServerAction) => Promise<boolean>;
    getTestReportUrl: (moduleName: string) => string;
    getScenarioHtml: (moduleName: string) => Promise<string>;
    onSaveRunnerToken: (token: string) => Promise<boolean>;
};

export const escapeHtml = (value: string) =>
    value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;").replaceAll("'", "&#39;");

export function getDialogsMarkup(bridgeEnabled: boolean): string {
    const close = `<button type="button" class="icon-button" data-dismiss data-title="Close dialog">${icon("x")}</button>`;

    return `
        <dialog class="modules" id="wja-imo-list-dialog" aria-labelledby="modules-title">
            <header class="dialog-header">
                <div>
                    <h2 id="modules-title" data-i18n="Microfrontends"></h2>
                    <p class="summary" id="wja-imo-dialog-summary"></p>
                </div>
                <div class="git-actions">
                    ${bridgeEnabled ? `
                    <button class="icon-button" id="git-fetch" hidden data-title="Check for updates">${icon("cloud")}</button>
                    <button class="icon-button" id="git-update-all" hidden data-title="Update all">${icon("update")}</button>` : ""}
                    ${close}
                </div>
            </header>
            ${bridgeEnabled ? `
            <form class="auth" id="wja-imo-runner-auth" hidden>
                <p data-i18n="Run {command} in your host project and enter the token."></p>
                <input type="password" id="wja-imo-runner-token" autocomplete="off" data-placeholder="Bridge token" required>
                <button id="wja-imo-runner-token-save" type="submit">${icon("key")} <span data-i18n="Connect"></span></button>
                <small role="status"></small>
            </form>` : ""}
            <div class="toolbar">
                <label class="search">
                    ${icon("search")}
                    <input type="search" id="wja-imo-dialog-module-filter" data-placeholder="Search modules" autofocus>
                </label>
                <select id="wja-imo-dialog-filter" data-title="Filter overrides">
                    <option value="all" data-i18n="All modules"></option>
                    <option value="enabled" data-i18n="Enabled"></option>
                    <option value="disabled" data-i18n="Disabled"></option>
                    <option value="no-override" data-i18n="No override"></option>
                </select>
            </div>
            ${bridgeEnabled ? `
            <div id="git-feedback" hidden>
                <span role="status"></span>
                <details hidden>
                    <summary>${icon("chevron")}<span data-i18n="Details"></span> <span class="muted" role="status"></span></summary>
                    <ul></ul>
                </details>
                <button class="icon-button" data-title="Dismiss">${icon("x")}</button>
            </div>` : ""}
            <div class="table-wrap">
                <table class="${bridgeEnabled ? "has-bridge" : ""}" aria-labelledby="modules-title">
                    <thead><tr>
                        <th class="module" data-i18n="Module"></th>
                        <th class="override" data-i18n="Override"></th>
                        <th class="url" data-i18n="Override URL"></th>
                        ${bridgeEnabled ? '<th class="server" data-i18n="Dev server"></th><th class="git" hidden data-i18n="Git"></th><th class="tests" hidden data-i18n="Testing"></th>' : ""}
                    </tr></thead>
                    <tbody id="wja-imo-dialog-tbody"></tbody>
                </table>
                <p class="empty" hidden data-i18n="No matching modules"></p>
            </div>
            <p class="pending" role="status" hidden>${icon("reload")} <span data-i18n="Reload to apply changes."></span></p>
        </dialog>

        <dialog class="editor" id="wja-imo-editor-dialog" aria-labelledby="editor-title">
            <header class="dialog-header">
                <div><h2 id="editor-title"></h2><p class="summary" data-i18n="Module override"></p></div>
                ${close}
            </header>
            <form class="dialog-form">
                <div class="field"><span data-i18n="Default URL"></span><code id="wja-imo-editor-default-url"></code></div>
                ${bridgeEnabled ? `<div class="field" hidden><span data-i18n="Project folder"></span><code id="wja-imo-editor-disk-location"></code></div>` : ""}
                <label class="field">
                    <span data-i18n="Override URL"></span>
                    <input id="wja-imo-editor-url" type="text" inputmode="url" autocomplete="off" spellcheck="false"
                        aria-describedby="wja-imo-editor-error" placeholder="http://localhost:4200/src/spa.js" autofocus>
                </label>
                <p id="wja-imo-editor-error" class="error" role="alert" hidden></p>
                <footer class="dialog-footer">
                    <button class="danger" id="wja-imo-editor-remove" type="button">${icon("trash")} <span data-i18n="Remove"></span></button>
                    <button id="wja-imo-editor-disable" type="button" data-i18n="Disable"></button>
                    <button class="primary" id="wja-imo-editor-apply" type="submit" data-i18n="Apply override"></button>
                </footer>
            </form>
        </dialog>

        ${bridgeEnabled ? `
        <dialog id="git-confirm" aria-labelledby="git-title">
            <h2 id="git-title" data-i18n="Update all projects?"></h2>
            <p data-i18n="Includes projects outside the filter. Projects with local changes or diverged branches will be skipped."></p>
            <footer class="dialog-footer">
                <button data-dismiss autofocus data-i18n="Cancel"></button>
                <button class="primary" data-i18n="Update all"></button>
            </footer>
        </dialog>
        <dialog class="testing" id="wja-imo-test-report-dialog" aria-labelledby="testing-title">
            <header class="dialog-header">
                <div><h2 id="testing-title"></h2><p class="summary" data-i18n="Testing"></p></div>
                ${close}
            </header>
            <div class="tabs" role="tablist" data-title="Test information">
                <button role="tab" id="scenario-tab" aria-controls="wja-imo-scenarios-content" data-i18n="Scenarios"></button>
                <button role="tab" id="report-tab" aria-controls="report-panel" data-i18n="Playwright report"></button>
            </div>
            <div class="scenarios" id="wja-imo-scenarios-content" role="tabpanel" aria-labelledby="scenario-tab" tabindex="0"></div>
            <div id="report-panel" role="tabpanel" aria-labelledby="report-tab">
                <iframe class="report" id="wja-imo-test-report-frame" data-title="Playwright report"
                    sandbox="allow-scripts allow-same-origin allow-popups allow-downloads"></iframe>
            </div>
        </dialog>` : ""}
    `;
}

const serverLabels = {
    running: "Running",
    stopped: "Stopped",
    starting: "Starting",
    stopping: "Stopping",
    error: "Error",
    "external-running": "External",
    "missing-project": "Missing",
    unknown: "Unknown",
};

function serverCell(module: RunnerModuleState, state: DialogState, localUrl: string) {
    const { status, moduleName, devUrl } = module;
    const busy = state.busyModule === moduleName;
    const name = escapeHtml(moduleName);
    const action = (id: string, glyph: IconName, label: string, disabled = false) => {
        const title = escapeHtml(label);
        return `<button class="icon-button" type="button" data-runner-action="${id}" data-runner-module="${name}"
            title="${title}" aria-label="${title} ${name}" ${disabled ? "disabled" : ""}>${icon(glyph)}</button>`;
    };
    const hint = status === "missing-project" ? module.projectPath : devUrl;
    const enabled = state.overrides[moduleName] === devUrl && !state.disabledSet.has(moduleName);
    const running = status === "running" || status === "external-running";
    const launch = module.exists && localUrl && devUrl === new URL(localUrl, document.baseURI).href && !(enabled && running);
    const transitioning = status === "starting" || status === "stopping";
    const label = busy ? t("Starting…") : t(serverLabels[status] ?? serverLabels.unknown);

    return `<div class="actions">
        <span class="badge" data-state="${escapeHtml(status)}" title="${escapeHtml(hint)}">${escapeHtml(label)}</span>
        ${launch ? action("start-enable", "launch", t("Start and enable"), Boolean(state.busyModule) || transitioning) : ""}
        ${status === "stopped" ? action("start", "play", t("Start"), busy) : ""}
        ${status === "running" ? action("stop", "stop", t("Stop"), busy) : ""}
        ${status === "running" || status === "error" ? action("restart", "restart", t("Restart"), busy) : ""}
    </div>`;
}

const gitLabels: Record<string, string> = {
    fetched: "Checked",
    updated: "Updated",
    current: "Up to date",
    skipped: "Skipped",
    dirty: "Local changes",
    diverged: "Branches have diverged",
    "no-upstream": "No tracking branch",
    "not-root": "Project is inside a parent repository",
    "not-repo": "Git unavailable",
    "in-progress": "Repository is changing",
    busy: "Git already running",
    failed: "Git failed. Check the remote and your access.",
};

function checkResult(git: RunnerModuleState["git"]) {
    if (!git) return t(gitLabels["not-repo"]);
    if (!git.upstream) return t(gitLabels["no-upstream"]);
    if (git.changes) return t(gitLabels.dirty);
    if (git.ahead && git.behind) return t(gitLabels.diverged);
    if (git.behind) return newCommits(git.behind);
    if (git.ahead) return t(git.ahead === 1 ? "1 local commit" : "{count} local commits", { count: git.ahead });
    return t(gitLabels.current);
}

function canUpdate(git: RunnerModuleState["git"]) {
    return Boolean(git?.upstream && git.behind > 0 && !git.ahead && !git.changes);
}

function gitCell(name: string, git: NonNullable<RunnerModuleState["git"]>, busy: boolean) {
    const changes = t("{count} locally changed files", { count: git.changes });
    const incoming = t("{count} incoming commits", { count: git.behind });
    const outgoing = t("{count} local commits", { count: git.ahead });
    const tooltip = [
        git.branch, changes, git.upstream && incoming, git.ahead && outgoing,
        git.commit && `${t("Last commit")} · ${git.commit}`,
    ].filter(Boolean).join("\n");
    const label = escapeHtml(t("Update {name}", { name }));
    return `<div class="branch">
        <span title="${escapeHtml(tooltip)}">${icon("branch")}<code>${escapeHtml(git.branch)}</code>
            ${git.changes ? `<small aria-label="${escapeHtml(changes)}">${Number(git.changes)}</small>` : ""}
            ${git.behind ? `<span class="incoming" aria-label="${escapeHtml(incoming)}">↓${Number(git.behind)}</span>` : ""}
            ${git.ahead ? `<span aria-label="${escapeHtml(outgoing)}">↑${Number(git.ahead)}</span>` : ""}
        </span>
        ${canUpdate(git) ? `<button class="icon-button" data-git-update="${escapeHtml(name)}"
            title="${label}" aria-label="${label}" ${busy ? "disabled" : ""}>${icon("update")}</button>` : ""}
    </div>`;
}

function hasTesting(module?: RunnerModuleState | null): module is RunnerModuleState {
    return module?.playwrightInstalled === true && Boolean(module.scenarioUrl || module.testReportUrl);
}

function testingCell(module: RunnerModuleState) {
    const stats = module.testReportStats;
    const breakdown = stats
        ? t("{total} total, {passed} passed, {failed} failed, {flaky} flaky, {skipped} skipped", { ...stats, total: stats.all })
        : t("Open testing");
    const count = stats ? `${stats.passed}/${stats.all}` : t("View");
    const state = !stats ? "" : stats.failed ? "failed" : stats.flaky || stats.skipped ? "partial" : "passed";
    const name = escapeHtml(module.moduleName);
    return `<button class="report-link" data-test-report-module="${name}" data-state="${state}"
        title="${escapeHtml(breakdown)}" aria-label="${escapeHtml(t("Testing"))} ${name}, ${escapeHtml(breakdown)}">${icon("report")} ${escapeHtml(count)}</button>`;
}

function setLabel(element: HTMLElement, key: string) {
    element.dataset.i18n = key;
    element.textContent = t(key);
}

export function createDialogs(options: DialogsOptions) {
    const { controller, bridgeEnabled, devImports, devImportNames, getCurrentState, getDefaultUrlForModule, onSetOverride } = options;
    const list = controller.querySelector<HTMLDialogElement>("#wja-imo-list-dialog")!;
    const search = list.querySelector<HTMLInputElement>('input[type="search"]')!;
    const filter = list.querySelector<HTMLSelectElement>("select")!;
    const summary = list.querySelector<HTMLElement>(".summary")!;
    const pending = list.querySelector<HTMLElement>(".pending")!;
    const auth = list.querySelector<HTMLFormElement>("form.auth");
    const table = list.querySelector<HTMLTableSectionElement>("tbody")!;
    const gitHeader = list.querySelector<HTMLElement>("th.git");
    const testsHeader = list.querySelector<HTMLElement>("th.tests");
    const empty = list.querySelector<HTMLElement>(".empty")!;
    const editor = controller.querySelector<HTMLDialogElement>("#wja-imo-editor-dialog")!;
    const url = editor.querySelector<HTMLInputElement>("#wja-imo-editor-url")!;
    const error = editor.querySelector<HTMLElement>(".error")!;
    const remove = editor.querySelector<HTMLButtonElement>("#wja-imo-editor-remove")!;
    const folder = editor.querySelector<HTMLElement>("#wja-imo-editor-disk-location");
    const address = editor.querySelector<HTMLElement>("#wja-imo-editor-default-url")!;
    const testing = controller.querySelector<HTMLDialogElement>("#wja-imo-test-report-dialog");
    let selected = "";

    const devUrl = (name: string) => Object.hasOwn(devImports, name) ? devImports[name] : "";

    const openEditor = (name: string) => {
        selected = name;
        const { overrides, runner } = getCurrentState();
        const defaultUrl = getDefaultUrlForModule(name);
        editor.querySelector("h2")!.textContent = name;
        if (defaultUrl) {
            delete address.dataset.i18n;
            address.textContent = defaultUrl;
        } else {
            setLabel(address, "Not mapped");
        }
        if (folder) {
            folder.textContent = runner.modules[name]?.projectPath || "";
            folder.parentElement!.hidden = !folder.textContent;
        }
        url.value = overrides[name] || devUrl(name) || defaultUrl;
        remove.hidden = !overrides[name];
        error.hidden = true;
        url.removeAttribute("aria-invalid");
        editor.showModal();
        url.select();
    };

    const save = (action: "apply" | "disable" | "remove") => {
        try {
            const value = action === "remove" ? "" : url.value.trim();
            if (action !== "remove" && !value) throw new TypeError("Missing address");
            onSetOverride(selected, value, action === "disable");
            editor.close();
        } catch (reason) {
            const invalid = reason instanceof TypeError;
            setLabel(error, invalid ? "Enter an HTTP, HTTPS or relative URL." : "Check the site storage settings and try again.");
            error.hidden = false;
            url.setAttribute("aria-invalid", String(invalid));
            url.focus();
        }
    };
    editor.querySelector("form")!.addEventListener("submit", event => {
        event.preventDefault();
        save("apply");
    });
    editor.querySelector("#wja-imo-editor-disable")!.addEventListener("click", () => save("disable"));
    remove.addEventListener("click", () => save("remove"));

    if (auth) {
        const input = auth.querySelector("input")!;
        const submit = auth.querySelector("button")!;
        const message = auth.querySelector("small")!;
        auth.addEventListener("submit", async event => {
            event.preventDefault();
            let token = input.value.trim();
            // The token may have been pasted with the CLI prefix or its JSON config.
            if (token.startsWith("{")) {
                try {
                    token = JSON.parse(token).token || "";
                } catch {
                    token = "";
                }
            }
            token = String(token).replace(/^.*\btoken\s*[:=]\s*|^Bearer\s+/i, "").trim();
            if (!token) {
                setLabel(message, "Enter the token printed by the bridge.");
                return;
            }
            submit.disabled = true;
            setLabel(message, "Connecting…");
            try {
                const connected = await options.onSaveRunnerToken(token);
                setLabel(message, connected ? "" : "Check the bridge and token, then try again.");
                if (connected) input.value = "";
            } catch {
                setLabel(message, "Could not save this token.");
            } finally {
                submit.disabled = false;
            }
        });
    }

    const fetchGit = list.querySelector<HTMLButtonElement>("#git-fetch");
    const updateAll = list.querySelector<HTMLButtonElement>("#git-update-all");
    const confirmGit = controller.querySelector<HTMLDialogElement>("#git-confirm");
    const feedback = list.querySelector<HTMLElement>("#git-feedback");
    let gitBusy = false;

    const matchesMap = (module: RunnerModuleState) => Object.hasOwn(devImports, module.moduleName)
        && new URL(devImports[module.moduleName], document.baseURI).href === module.devUrl;

    async function runGit(action: GitAction, name?: string) {
        const { gitEnabled, runner } = getCurrentState();
        if (!gitEnabled || gitBusy || !feedback) return;
        const projects = new Map<string, string>();
        for (const module of Object.values(runner.modules)) {
            if (module.git?.upstream !== undefined && matchesMap(module) && (!name || name === module.moduleName)) {
                projects.set(module.projectPath || module.moduleName, module.moduleName);
            }
        }
        const names = [...projects.values()];
        if (!names.length) return;
        const message = feedback.querySelector<HTMLElement>(":scope > [role=status]")!;
        const details = feedback.querySelector("details")!;
        const dismiss = feedback.querySelector("button")!;
        gitBusy = true;
        feedback.hidden = message.hidden = false;
        details.open = false;
        details.hidden = dismiss.hidden = true;
        const progress = (done: number) => {
            message.textContent = t(action === "fetch" ? "Checking {done}/{total}…" : "Updating {done}/{total}…", { done, total: names.length });
            render();
        };
        progress(0);
        try {
            const results = await options.onGitAction(action, names, progress);
            const counts: Record<string, number> = { updated: 0, current: 0, fetched: 0, skipped: 0, failed: 0 };
            const rows = details.querySelector("ul")!;
            rows.replaceChildren();
            for (const project of names) {
                const { status, git } = results.get(project) ?? { status: "failed" };
                const category = Object.hasOwn(counts, status) ? status : "skipped";
                counts[category]++;
                const item = document.createElement("li");
                const reason = status === "fetched" ? checkResult(git) : t(gitLabels[status] || gitLabels.failed);
                item.textContent = [project, category === "skipped" && t("Skipped"), reason].filter(Boolean).join(" · ");
                rows.append(item);
            }
            if (name) {
                message.textContent = rows.firstElementChild!.textContent;
            } else {
                const totals = Object.entries(counts).filter(([, count]) => count)
                    .map(([key, count]) => t(key === "failed" ? "Failed" : gitLabels[key]) + " " + count).join(" · ");
                message.hidden = true;
                details.hidden = false;
                details.querySelector("[role=status]")!.textContent = `(${totals})`;
            }
        } finally {
            dismiss.hidden = false;
            gitBusy = false;
            render();
        }
    }

    if (fetchGit && updateAll && confirmGit && feedback) {
        fetchGit.onclick = () => void runGit("fetch");
        updateAll.onclick = () => confirmGit.showModal();
        confirmGit.querySelector<HTMLButtonElement>(".primary")!.onclick = () => {
            confirmGit.close();
            void runGit("update");
        };
        feedback.querySelector("summary")!.onclick = () => {
            if (!feedback.querySelector("details")!.open) {
                list.style.setProperty("--git-top", `${list.getBoundingClientRect().top / window.innerHeight * 100}dvh`);
            }
        };
        feedback.querySelector("button")!.onclick = () => { feedback.hidden = true; };
    }

    const rows = new Map<string, HTMLTableRowElement>();
    let testingModule = "";
    const rendered = new WeakMap<HTMLTableCellElement, string>();
    const dash = '<span class="muted">—</span>';

    // Keep focus, scroll and unchanged controls intact during runner status updates.
    const update = (cell: HTMLTableCellElement, html: string) => {
        if (rendered.get(cell) === html) return;
        const active = controller.activeElement;
        const index = active && cell.contains(active)
            ? Array.from(cell.querySelectorAll("button")).findIndex(button => button === active) : -1;
        cell.innerHTML = html;
        rendered.set(cell, html);
        if (index >= 0) {
            const next = cell.querySelectorAll("button");
            (next[index] || next[0])?.focus({ preventScroll: true });
        }
    };

    const rowFor = (name: string, index: number) => {
        let row = rows.get(name);
        if (!row) {
            row = table.insertRow(index);
            row.dataset.module = name;
            row.innerHTML = `<td class="module"></td><td class="override"></td><td class="url"></td>
                ${bridgeEnabled ? '<td class="server"></td><td class="git"></td><td class="tests"></td>' : ""}`;
            rows.set(name, row);
        } else if (table.rows[index] !== row) {
            const active = controller.activeElement as HTMLElement | null;
            table.insertBefore(row, table.rows[index]);
            if (active && row.contains(active)) active.focus({ preventScroll: true });
        }
        return row;
    };

    const render = () => {
        if (!list.open) return;
        const state = getCurrentState();
        const { overrides, runner, disabledSet, favorites, testingEnabled, gitEnabled, ide } = state;
        if (testing?.open && (!testingEnabled || !hasTesting(runner.modules[testingModule]))) testing.close();
        if (testsHeader) testsHeader.hidden = !testingEnabled;
        if (gitHeader) gitHeader.hidden = !gitEnabled;
        if (fetchGit && updateAll) {
            const projects = gitEnabled ? Object.values(runner.modules).filter(module => module.git?.upstream !== undefined && matchesMap(module)) : [];
            fetchGit.hidden = !projects.length;
            updateAll.hidden = !projects.some(module => canUpdate(module.git));
            fetchGit.disabled = updateAll.disabled = gitBusy;
            if (fetchGit.hidden && feedback) feedback.hidden = true;
        }

        const query = search.value.toLowerCase().trim();
        const names = new Set([...devImportNames, ...Object.keys(overrides)]);
        for (const [name, row] of rows) {
            if (names.has(name)) continue;
            row.remove();
            rows.delete(name);
        }

        const sorted = [...names].sort((a, b) =>
            Number(favorites.has(b)) - Number(favorites.has(a)) || a.localeCompare(b),
        );
        const openInIde = escapeHtml(ide.id === "folder" ? t("Open project folder") : t("Open in {ide}", { ide: ide.label }));
        let visible = 0;
        for (const [index, name] of sorted.entries()) {
            const override = overrides[name] || "";
            const status = !override ? "no-override" : disabledSet.has(name) ? "disabled" : "enabled";
            const shown = (filter.value === "all" || filter.value === status)
                && (name + " " + override).toLowerCase().includes(query);

            const row = rowFor(name, index);
            const [moduleCell, switchCell, urlCell, server, git, tests] = row.cells;
            row.hidden = !shown;
            if (bridgeEnabled) {
                git.hidden = !gitEnabled;
                tests.hidden = !testingEnabled;
                if (!gitEnabled) update(git, "");
                if (!testingEnabled) update(tests, "");
            }
            if (!shown) continue;
            visible++;
            if (row.dataset.status !== status) row.dataset.status = status;

            const safe = escapeHtml(name);
            const module = bridgeEnabled && Object.hasOwn(runner.modules, name) ? runner.modules[name] : null;
            const localUrl = devUrl(name);
            const disabled = state.busyModule === name ? "disabled" : "";
            const favorite = favorites.has(name);
            const star = escapeHtml(favorite ? t("Remove from favorites") : t("Add to favorites"));
            const toggle = escapeHtml(status === "enabled" ? t("Disable override") : t("Enable override"));
            const escapedUrl = escapeHtml(override);
            update(moduleCell, `<div class="module-name">
                <button type="button" class="icon-button favorite" data-favorite-module="${safe}" aria-pressed="${favorite}"
                    aria-label="${star} ${safe}" title="${star}">${icon("star")}</button>
                <button class="module-link" data-detail-module="${safe}" title="${escapeHtml(t("Edit {name}", { name }))}" ${disabled}>${safe}</button>
                ${module?.exists ? `<button type="button" class="icon-button" data-runner-action="open" data-runner-module="${safe}"
                    title="${openInIde}" aria-label="${openInIde} · ${safe}">${ide.icon}</button>` : ""}
            </div>`);
            update(switchCell, override || localUrl
                ? `<button type="button" class="switch" role="switch" aria-checked="${status === "enabled"}" data-status-module="${safe}"
                    aria-label="${toggle} ${safe}" title="${toggle}" ${disabled}></button>`
                : dash);
            update(urlCell, override ? `<code title="${escapedUrl}">${escapedUrl}</code>` : dash);
            if (bridgeEnabled) {
                update(server, module ? serverCell(module, state, localUrl) : dash);
                if (gitEnabled) update(git, module?.git && matchesMap(module) ? gitCell(name, module.git, gitBusy) : dash);
                if (testingEnabled) update(tests, hasTesting(module) ? testingCell(module) : dash);
            }
        }

        empty.hidden = visible > 0;
        const parts = [
            t("{visible} of {total} modules", { visible, total: names.size }),
            t("{count} active", { count: state.activeCount }),
            t("{count} disabled", { count: state.disabledCount }),
        ];
        if (bridgeEnabled) {
            const modules = Object.values(runner.modules);
            if (runner.connectionStatus === "connected") {
                parts.push(t("{count} running", { count: modules.filter(item => item.status === "running").length }));
                const external = modules.filter(item => item.status === "external-running").length;
                if (external) parts.push(t("{count} external", { count: external }));
            } else {
                const labels = { unauthorized: "Token required", unavailable: "Bridge offline", unknown: "Connecting…" };
                parts.push(t(labels[runner.connectionStatus]));
            }
        }
        const text = parts.join(" · ");
        if (summary.textContent !== text) summary.textContent = text;
        pending.hidden = !state.hasPendingChanges;
        if (auth) auth.hidden = !["unauthorized", "unavailable"].includes(runner.connectionStatus);
    };

    search.addEventListener("input", render);
    filter.addEventListener("change", render);
    table.addEventListener("click", event => {
        const button = (event.target as Element).closest("button");
        if (!button) return;
        const { detailModule, statusModule, runnerModule, runnerAction, testReportModule, favoriteModule } = button.dataset;
        if (button.dataset.gitUpdate) void runGit("update", button.dataset.gitUpdate);
        if (favoriteModule) options.onToggleFavorite(favoriteModule);
        if (detailModule) openEditor(detailModule);
        if (statusModule) {
            const { overrides, disabledSet } = getCurrentState();
            const current = overrides[statusModule];
            onSetOverride(statusModule, current || devUrl(statusModule), Boolean(current && !disabledSet.has(statusModule)));
        }
        if (runnerModule) {
            if (runnerAction === "start-enable") options.onStartAndEnable(runnerModule);
            if (runnerAction === "open") options.onOpenProject(runnerModule);
            if (runnerAction === "start" || runnerAction === "stop" || runnerAction === "restart") {
                void options.onServerAction(runnerModule, runnerAction);
            }
        }
        if (testReportModule && testing) {
            testingModule = testReportModule;
            void openTesting(testing, testReportModule, options);
        }
    });

    return {
        render,
        openControls() {
            list.showModal();
            render();
        },
        closeAll() {
            testing?.close();
            confirmGit?.close();
            editor.close();
            list.close();
        },
    };
}

async function openTesting(dialog: HTMLDialogElement, name: string, options: DialogsOptions) {
    const state = options.getCurrentState();
    const module = state.runner.modules[name];
    if (!state.testingEnabled || !hasTesting(module)) return;
    const reportUrl = options.getTestReportUrl(name);
    if (!module.scenarioUrl && !reportUrl) return;

    const scenarios = dialog.querySelector<HTMLElement>(".scenarios")!;
    const report = dialog.querySelector<HTMLElement>("#report-panel")!;
    const frame = dialog.querySelector("iframe")!;
    const tabs = Array.from(dialog.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const session = new AbortController();
    const { signal } = session;
    const select = (index: number) => {
        tabs.forEach((tab, i) => {
            tab.setAttribute("aria-selected", String(index === i));
            tab.tabIndex = index === i ? 0 : -1;
        });
        scenarios.hidden = index !== 0;
        report.hidden = index !== 1;
        if (index === 1 && !frame.hasAttribute("src")) frame.src = reportUrl;
    };

    tabs[0].disabled = !module.scenarioUrl;
    tabs[1].disabled = !reportUrl;
    tabs.forEach((tab, index) => {
        tab.addEventListener("click", () => select(index), { signal });
        tab.addEventListener("keydown", event => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const next = event.key === "Home" ? 0 : event.key === "End" ? 1 : 1 - index;
            if (tabs[next].disabled) return;
            select(next);
            tabs[next].focus();
        }, { signal });
    });
    dialog.addEventListener("close", () => {
        session.abort();
        frame.removeAttribute("src");
        delete scenarios.dataset.i18n;
        scenarios.replaceChildren();
    }, { once: true });

    dialog.querySelector("h2")!.textContent = name;
    select(module.scenarioUrl ? 0 : 1);
    dialog.showModal();
    if (!module.scenarioUrl) return;

    setLabel(scenarios, "Loading scenarios…");
    try {
        const html = await options.getScenarioHtml(name);
        if (signal.aborted) return;
        if (html) {
            delete scenarios.dataset.i18n;
            scenarios.innerHTML = html;
        } else {
            setLabel(scenarios, "No scenarios found.");
        }
    } catch {
        if (!signal.aborted) setLabel(scenarios, "Could not load scenarios.");
    }
}
