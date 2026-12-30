import { icon } from "./icons";
import { t } from "./i18n";
import type { OverrideApi, ImportMap } from "./index";

const close = `<button type="button" class="icon-button" data-dismiss data-title="Close dialog">${icon("x")}</button>`;

export const toolsMarkup = `
    <dialog id="profiles" aria-labelledby="profiles-heading">
        <header class="dialog-header">
            <h2 id="profiles-heading" data-i18n="Profiles"></h2>${close}
        </header>
        <div id="profile-list"></div>
        <form id="save-profile">
            <input id="profile-name" required maxlength="64" autocomplete="off" data-placeholder="Profile name">
            <button type="submit" class="primary" data-i18n="Save current"></button>
        </form>
        <p id="profile-error" class="error" role="alert" hidden></p>
    </dialog>
    <dialog id="inspector" aria-labelledby="map-heading">
        <header class="dialog-header">
            <h2 id="map-heading" data-i18n="Import map"></h2>${close}
        </header>
        <div class="tabs" id="map-tabs">
            <button data-view="original" data-i18n="Original"></button>
            <button data-view="effective" data-i18n="Effective"></button>
            <button data-view="changes" data-i18n="Changes"></button>
        </div>
        <pre id="map-content" tabindex="0"></pre>
        <footer class="dialog-footer">
            <span class="muted" role="status" id="copy-result"></span>
            <button id="copy-map">${icon("copy")}<span data-i18n="Copy JSON"></span></button>
        </footer>
    </dialog>
    <dialog id="server-warning" aria-labelledby="warning-heading">
        <header class="dialog-header">
            <h2 id="warning-heading" data-i18n="Unavailable servers"></h2>${close}
        </header>
        <p class="muted" id="unchecked" data-i18n="Some local overrides could not be verified." hidden></p>
        <ul id="unavailable"></ul>
        <footer class="dialog-footer">
            <button id="force-reload" class="text-button" data-i18n="Reload anyway"></button>
            <button id="disable-unavailable" data-i18n="Disable"></button>
            <button id="start-unavailable" class="primary" data-i18n="Start servers"></button>
        </footer>
    </dialog>
    <dialog id="notice" aria-labelledby="notice-text">
        <p role="alert" id="notice-text"></p>
        <footer class="dialog-footer"><button data-dismiss data-i18n="OK"></button></footer>
    </dialog>`;

type Profile = { name: string; imports: Record<string, string>; disabled: string[] };
const profilesKey = "mf-controller-profiles";

export function readList(key: string): unknown[] {
    try {
        const list = JSON.parse(localStorage.getItem(key) || "[]");
        if (Array.isArray(list)) return list;
    } catch { /* Leave invalid values untouched until the next edit. */ }
    return [];
}

function profiles() {
    return readList(profilesKey).filter((value): value is Profile => {
        const item = value as Profile;
        return typeof item?.name === "string" && item.name.length > 0
            && item.imports && typeof item.imports === "object" && !Array.isArray(item.imports)
            && Array.isArray(item.disabled);
    });
}

export function setupTools(root: ShadowRoot, api: OverrideApi, original: ImportMap, effective: ImportMap) {
    const element = <T extends HTMLElement = HTMLElement>(id: string) => root.getElementById(id) as T;
    const profileDialog = element<HTMLDialogElement>("profiles");
    const list = element("profile-list");
    const input = element<HTMLInputElement>("profile-name");
    const error = element("profile-error");
    const inspector = element<HTMLDialogElement>("inspector");
    const content = element("map-content");
    const copyResult = element("copy-result");

    const renderProfiles = () => {
        const active = api.getOverrideMap(true).imports;
        const disabled = new Set(api.getDisabledOverrides());
        const count = Object.keys(active).length;
        const saved = profiles();
        list.replaceChildren();
        const defaults: Profile = { name: "", imports: {}, disabled: [] };
        for (const profile of [defaults, ...saved]) {
            const names = Object.keys(profile.imports);
            const current = names.length === count && names.every(name =>
                active[name] === profile.imports[name] && disabled.has(name) === profile.disabled.includes(name)
            );
            const row = document.createElement("div");
            const apply = document.createElement("button");
            const title = document.createElement("span");
            title.textContent = profile.name || t("Default");
            apply.type = "button";
            apply.className = "text-button";
            apply.setAttribute("aria-pressed", String(current));
            apply.innerHTML = current ? icon("check") : icon("profiles");
            apply.append(title);
            apply.onclick = () => {
                try {
                    api.replaceOverrides(profile.imports, profile.disabled);
                    profileDialog.close();
                } catch {
                    error.textContent = t("Invalid profile.");
                    error.hidden = false;
                }
            };
            row.append(apply);
            if (profile.name) {
                const remove = document.createElement("button");
                remove.className = "icon-button danger";
                remove.innerHTML = icon("trash");
                remove.title = t("Delete {name}?", { name: profile.name });
                remove.setAttribute("aria-label", remove.title);
                remove.onclick = () => {
                    if (!window.confirm(remove.title)) return;
                    localStorage.setItem(profilesKey, JSON.stringify(profiles().filter(p => p.name !== profile.name)));
                    renderProfiles();
                };
                row.append(remove);
            }
            list.append(row);
        }
    };
    element("open-profiles").onclick = () => {
        input.value = "";
        error.hidden = true;
        renderProfiles();
        profileDialog.showModal();
    };
    element("save-profile").onsubmit = event => {
        event.preventDefault();
        const name = input.value.trim();
        const saved = profiles();
        if (!name || name === t("Default") || saved.some(p => p.name === name)) {
            error.textContent = name ? t("Profile already exists.") : t("Enter a profile name.");
            error.hidden = false;
            input.focus();
            return;
        }
        saved.push({ name, imports: api.getOverrideMap(true).imports, disabled: api.getDisabledOverrides() });
        localStorage.setItem(profilesKey, JSON.stringify(saved));
        input.value = "";
        error.hidden = true;
        renderProfiles();
    };

    let view = "effective";
    let json = "";
    const renderMap = () => {
        copyResult.textContent = "";
        root.querySelectorAll<HTMLButtonElement>("[data-view]").forEach(button => {
            button.setAttribute("aria-pressed", String(view === button.dataset.view));
        });
        if (view === "changes") {
            const changes = Object.create(null);
            const pending = { ...original.imports, ...api.getOverrideMap().imports };
            const names = new Set([...Object.keys(effective.imports), ...Object.keys(pending)]);
            for (const name of names) {
                const before = Object.hasOwn(original.imports, name) ? original.imports[name] : null;
                const current = Object.hasOwn(effective.imports, name) ? effective.imports[name] : null;
                const next = Object.hasOwn(pending, name) ? pending[name] : null;
                if (before !== current || current !== next) {
                    changes[name] = { original: before, effective: current, ...(current !== next && { afterReload: next }) };
                }
            }
            json = JSON.stringify(changes, null, 2);
        } else {
            json = JSON.stringify(view === "original" ? original : effective, null, 2);
        }
        content.textContent = json === "{}" ? t("No changes") : json;
    };
    element("open-map").onclick = () => {
        view = api.hasPendingChanges() ? "changes" : "effective";
        renderMap();
        inspector.showModal();
    };
    root.querySelectorAll<HTMLButtonElement>("[data-view]").forEach(button => {
        button.onclick = () => {
            view = button.dataset.view!;
            renderMap();
        };
    });
    element("copy-map").onclick = async () => {
        try {
            await navigator.clipboard.writeText(json);
            copyResult.textContent = t("Copied");
        } catch {
            copyResult.textContent = t("Copy failed");
        }
    };
    return () => {
        if (inspector.open) renderMap();
        if (profileDialog.open) renderProfiles();
    };
}
