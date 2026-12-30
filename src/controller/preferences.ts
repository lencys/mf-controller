import { icon } from "./icons";
import { setLanguage, t } from "./i18n";

const minimizedKey = "wja-imo-controller-minimized";
const positionKey = "wja-imo-controller-position";
const themeKey = "mf-controller-theme";
const languageKey = "mf-controller-language";
const shortcutKey = "mf-controller-shortcut";

export const preferencesMarkup = `
    <fieldset><legend data-i18n="Appearance"></legend>
        <div class="theme-options">
            <button data-mode="auto">${icon("system")} <span data-i18n="Auto"></span></button>
            <button data-mode="light">${icon("sun")} <span data-i18n="Light"></span></button>
            <button data-mode="dark">${icon("moon")} <span data-i18n="Dark"></span></button>
        </div>
    </fieldset>
    <label class="field"><span data-i18n="Language"></span>
        <select id="language">
            <option value="auto" data-i18n="Auto"></option>
            <option value="en">English</option><option value="sk">Slovenčina</option>
            <option value="cs">Čeština</option><option value="de">Deutsch</option>
        </select>
    </label>
    <label class="field"><span data-i18n="Panel position"></span>
        <select id="wja-imo-controller-position">
            <option value="top-left" data-i18n="Top left"></option>
            <option value="top-right" data-i18n="Top right"></option>
            <option value="bottom-left" data-i18n="Bottom left"></option>
            <option value="bottom-right" data-i18n="Bottom right"></option>
        </select>
    </label>
    <label class="field"><span data-i18n="Override storage"></span>
        <select id="storage">
            <option value="persistent" data-i18n="Persistent"></option>
            <option value="session" data-i18n="Only this tab"></option>
        </select>
    </label>
    <label class="field"><span data-i18n="Keyboard shortcut"></span>
        <select id="shortcut">
            <option value="Period">Ctrl + Shift + .</option>
            <option value="KeyM">Ctrl + Shift + M</option>
            <option value="KeyY">Ctrl + Shift + Y</option>
            <option value="off" data-i18n="Off"></option>
        </select>
    </label>`;

function pageTheme() {
    for (const target of [document.documentElement, document.body]) {
        const theme = target.dataset.theme?.toLowerCase();
        if (theme === "light" || theme === "dark") return theme;
        for (const mode of ["dark", "light"]) {
            if (target.classList.contains(mode) || target.classList.contains("wje-theme-" + mode)) return mode;
        }
    }
    const scheme = getComputedStyle(document.body).colorScheme.replace(/^only /, "");
    return scheme === "light" || scheme === "dark" ? scheme : null;
}

export function setupPreferences(root: ShadowRoot, options: { theme: string; position: string; label: string },
    signal: AbortSignal, onLanguageChange: () => void) {
    const host = root.host as HTMLElement;
    const element = <T extends HTMLElement = HTMLElement>(id: string) => root.getElementById(id) as T;
    const position = element<HTMLSelectElement>("wja-imo-controller-position");
    const language = element<HTMLSelectElement>("language");
    const shortcut = element<HTMLSelectElement>("shortcut");
    const themeButton = element("theme");
    const minimize = element("wja-imo-minimize");
    const restore = element("wja-imo-minimized-tab");
    const media = matchMedia("(prefers-color-scheme: dark)");

    const modes = root.querySelectorAll<HTMLButtonElement>("[data-mode]");
    const selects = [
        [position, positionKey, options.position],
        [language, languageKey, "auto"],
        [shortcut, shortcutKey, "Period"],
    ] as const;

    const applyTheme = () => {
        const mode = localStorage.getItem(themeKey) || options.theme;
        const theme = mode === "light" || mode === "dark" ? mode : pageTheme() ?? (media.matches ? "dark" : "light");
        if (host.dataset.theme !== theme) {
            host.dataset.theme = theme;
            themeButton.innerHTML = icon(theme === "dark" ? "sun" : "moon");
        }
        themeButton.title = theme === "dark" ? t("Switch to light mode") : t("Switch to dark mode");
        themeButton.setAttribute("aria-label", themeButton.title);
        modes.forEach(button => {
            button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
        });
    };
    const applyLanguage = () => {
        const candidates = language.value === "auto"
            ? [document.documentElement.lang, ...navigator.languages, navigator.language] : [language.value];
        const resolved = candidates.map(code => code.toLowerCase().split(/[-_]/)[0])
            .find(code => ["en", "sk", "cs", "de"].includes(code)) || "en";
        if (host.lang === resolved) return;
        host.lang = resolved;
        setLanguage(resolved);
        const values = { label: options.label, command: "npx mf-controller bridge" };
        root.querySelectorAll<HTMLElement>("[data-i18n]").forEach(item => {
            item.textContent = t(item.dataset.i18n!, values);
        });
        root.querySelectorAll<HTMLElement>("[data-title]").forEach(item => {
            item.title = t(item.dataset.title!, values);
            item.setAttribute("aria-label", item.title);
        });
        root.querySelectorAll<HTMLInputElement>("[data-placeholder]").forEach(item => {
            item.placeholder = t(item.dataset.placeholder!);
            item.setAttribute("aria-label", item.placeholder);
        });
        onLanguageChange();
    };

    let hideTimer = 0;
    const setMinimized = (value: boolean) => {
        window.clearTimeout(hideTimer);
        host.toggleAttribute("data-minimized", value);
        host.toggleAttribute("data-reveal", value);
        if (value) hideTimer = window.setTimeout(() => host.removeAttribute("data-reveal"), 1000);
    };
    const toggle = () => {
        const minimized = !host.hasAttribute("data-minimized");
        localStorage.setItem(minimizedKey, String(minimized));
        setMinimized(minimized);
        if (!minimized) minimize.focus({ preventScroll: true });
    };
    minimize.onclick = restore.onclick = toggle;
    window.addEventListener("keydown", event => {
        if (event.defaultPrevented || event.repeat || !event.ctrlKey || !event.shiftKey || event.altKey || event.metaKey
            || shortcut.value === "off" || event.code !== shortcut.value || root.querySelector("dialog[open]")) return;
        const target = event.composedPath()[0];
        if (target instanceof HTMLElement && (target.isContentEditable || target.matches("input, textarea, select"))) return;
        event.preventDefault();
        event.stopPropagation();
        toggle();
    }, { signal, capture: true });

    const sync = () => {
        for (const [select, key, fallback] of selects) {
            select.value = localStorage.getItem(key) || fallback;
            if (!select.value) select.value = fallback;
        }
        host.dataset.position = position.value;
        const minimized = localStorage.getItem(minimizedKey) === "true";
        if (minimized !== host.hasAttribute("data-minimized")) setMinimized(minimized);
        applyLanguage();
        applyTheme();
    };

    for (const [select, key] of selects) {
        select.onchange = () => {
            localStorage.setItem(key, select.value);
            sync();
        };
    }
    themeButton.onclick = () => {
        localStorage.setItem(themeKey, host.dataset.theme === "dark" ? "light" : "dark");
        applyTheme();
    };
    modes.forEach(button => {
        button.onclick = () => {
            localStorage.setItem(themeKey, button.dataset.mode!);
            applyTheme();
        };
    });

    const observer = new MutationObserver(records => {
        if (records.some(record => record.attributeName === "lang")) applyLanguage();
        applyTheme();
    });
    for (const target of [document.documentElement, document.body]) {
        observer.observe(target, { attributes: true, attributeFilter: ["lang", "data-theme", "class", "style"] });
    }
    media.addEventListener("change", applyTheme, { signal });
    window.addEventListener("languagechange", sync, { signal });
    window.addEventListener("storage", ({ key }) => {
        if (!key || [themeKey, positionKey, languageKey, shortcutKey, minimizedKey].includes(key)) sync();
    }, { signal });
    signal.addEventListener("abort", () => {
        window.clearTimeout(hideTimer);
        observer.disconnect();
    });
    sync();
}
