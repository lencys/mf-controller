import { createOverrides } from './overrides.js';

// Runs synchronously before Vite's entry module or any modulepreload.
const current = document.currentScript;
const options = JSON.parse(current.dataset.mfController);
const original = JSON.parse(current.previousElementSibling.textContent);
const allowed = options.hosts.some(host => host === location.hostname || host === location.host);
let api;

if (allowed) {
    try {
        let session;
        try {
            session = window.sessionStorage;
            session.getItem('mf-controller-session');
        } catch {
            session = undefined;
        }
        api = createOverrides(window.localStorage, document.baseURI, () => {
            window.dispatchEvent(new CustomEvent('import-map-overrides:change'));
        }, session);
    } catch (error) {
        console.warn('[mf-controller] Storage unavailable, using the original import map.', error);
    }
}

const map = document.createElement('script');
map.type = 'importmap';
map.id = 'mf-controller-map';
if (current.nonce) map.nonce = current.nonce;
const effective = {
    ...original,
    imports: { ...original.imports, ...api?.applied }
};
map.textContent = JSON.stringify(effective);
current.after(map);

// The panel may load later. It must never hold up the host application.
if (api) {
    document.addEventListener('DOMContentLoaded', async () => {
        const { panelUrl, ...settings } = options;
        try {
            const { mountController } = await import(panelUrl);
            mountController({ ...settings, original, effective, imports: settings.imports ?? original.imports }, api);
        } catch (error) {
            console.error('[mf-controller] Could not mount the panel.', error);
        }
    }, { once: true });
}
