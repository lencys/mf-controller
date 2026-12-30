const prefix = 'import-map-override:';
const disabledKey = 'import-map-overrides-disabled';
const modeKey = 'mf-controller-session';

/**
 * Accept only module addresses valid for the browser's HTTP(S) import map.
 * @param {string} value Candidate module URL or relative path.
 * @param {string} base Base URL for resolving relative paths.
 * @returns {boolean} Whether the value can be stored in this import map.
 */
export function isModuleUrl(value, base) {
    if (typeof value !== 'string' || !/^(https?:\/\/|\/|\.\.?\/)/i.test(value.trim())) return false;
    try {
        return ['http:', 'https:'].includes(new URL(value, base).protocol);
    } catch {
        return false;
    }
}

/**
 * Read the legacy storage format and keep the active document separate from pending edits.
 * @param {Storage} persistent Storage for the host origin.
 * @param {string} base Base URL for relative module paths.
 * @param {() => void} notify Called after a batch of edits.
 * @param {Storage} [session] Optional per-tab storage.
 * @returns {object} The controller's storage API.
 */
export function createOverrides(persistent, base, notify, session) {
    let storage = session?.getItem(modeKey) === 'true' ? session : persistent;
    let scheduled = false;

    const changed = () => {
        if (scheduled) return;
        scheduled = true;
        queueMicrotask(() => {
            scheduled = false;
            notify();
        });
    };

    const getDisabledOverrides = () => {
        const value = storage.getItem(disabledKey);
        if (!value) return [];
        try {
            const names = JSON.parse(value);
            return Array.isArray(names) ? names.filter(name => typeof name === 'string') : [];
        } catch {
            return [];
        }
    };

    const setDisabledOverrides = names => {
        storage.setItem(disabledKey, JSON.stringify([...new Set(names)]));
        changed();
    };

    const getOverrideMap = (includeDisabled = false) => {
        const imports = Object.create(null);
        const disabled = new Set(includeDisabled ? [] : getDisabledOverrides());

        for (let index = 0; index < storage.length; index++) {
            const key = storage.key(index);
            if (!key?.startsWith(prefix)) continue;
            const name = key.slice(prefix.length);
            if (!name || disabled.has(name)) continue;

            const url = storage.getItem(key);
            if (isModuleUrl(url, base)) imports[name] = url;
        }

        return { imports, scopes: {} };
    };

    const applied = getOverrideMap().imports;

    const enableOverride = name => {
        const names = getDisabledOverrides();
        if (names.includes(name)) setDisabledOverrides(names.filter(item => item !== name));
    };

    const replaceOverrides = (imports, disabled = []) => {
        if (!imports || typeof imports !== 'object' || Array.isArray(imports) || !Array.isArray(disabled)
            || Object.entries(imports).some(([key, url]) => !key.trim() || !isModuleUrl(url, base))) {
            throw new TypeError('Invalid override profile');
        }
        for (const name of Object.keys(getOverrideMap(true).imports)) {
            if (!Object.hasOwn(imports, name)) storage.removeItem(prefix + name);
        }
        for (const [name, url] of Object.entries(imports)) storage.setItem(prefix + name, url.trim());
        setDisabledOverrides(disabled.filter(name => typeof name === 'string' && Object.hasOwn(imports, name)));
    };

    return {
        applied,
        replaceOverrides,
        get sessionAvailable() { return Boolean(session); },
        get sessionOnly() { return storage === session; },
        setSessionOnly(enabled) {
            if (!session || enabled === (storage === session)) return;
            // Seed a new tab once. Returning to persistent mode never publishes private edits.
            if (enabled && session.getItem(modeKey) === null) {
                const { imports } = getOverrideMap(true);
                const disabled = getDisabledOverrides();
                storage = session;
                replaceOverrides(imports, disabled);
            }
            storage = enabled ? session : persistent;
            session.setItem(modeKey, String(enabled));
            changed();
        },
        getOverrideMap,
        getDisabledOverrides,
        setDisabledOverrides,
        isDisabled: name => getDisabledOverrides().includes(name),
        enableOverride,
        disableOverride(name) {
            setDisabledOverrides([...getDisabledOverrides(), name]);
        },
        addOverride(name, url) {
            if (!name?.trim() || !isModuleUrl(url, base)) throw new TypeError('Invalid module name or override URL');
            storage.setItem(prefix + name, url.trim());
            changed();
        },
        removeOverride(name) {
            storage.removeItem(prefix + name);
            enableOverride(name);
            changed();
        },
        hasPendingChanges() {
            const current = getOverrideMap().imports;
            return Object.keys(current).length !== Object.keys(applied).length
                || Object.keys(applied).some(name => current[name] !== applied[name]);
        }
    };
}
