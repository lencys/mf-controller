import { existsSync, readFileSync } from 'node:fs';
import { parse } from 'parse5';
import { isModuleUrl } from '../core/overrides.js';

const bootstrap = readFileSync(new URL('../../dist/bootstrap.js', import.meta.url), 'utf8');
const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));

/**
 * Insert the blocking map bootstrap before module resolution, leaving the rest of the HTML untouched.
 * @param {string} html Final host HTML, including any import map produced by the host.
 * @param {object} config Resolved plugin configuration.
 * @param {string} panelUrl URL of the self-contained controller module.
 * @returns {string} HTML with an inert source map and a synchronous bootstrap.
 */
export function injectController(html, config, panelUrl) {
    const doc = parse(html, { sourceCodeLocationInfo: true });
    const root = doc.childNodes.find(node => node.tagName === 'html');
    const head = root.childNodes.find(node => node.tagName === 'head');
    const attr = (node, key) => node.attrs?.find(item => item.name === key)?.value;
    const scripts = head.childNodes.filter(node => node.tagName === 'script');
    const maps = scripts.filter(node => attr(node, 'type') === 'importmap');

    if (scripts.some(node => attr(node, 'type') === 'overridable-importmap')) {
        throw new Error('[mf-controller] Disable the previous import map integration in the host.');
    }
    if (maps.some(node => attr(node, 'src') !== undefined)) {
        throw new Error('[mf-controller] Use an inline native import map or the importMap file option.');
    }

    const readMap = file => JSON.parse(readFileSync(file, 'utf8'));
    const configured = existsSync(config.importMap) ? readMap(config.importMap) : null;
    const dev = readMap(config.devImportMap);
    if (!dev.imports || typeof dev.imports !== 'object' || Array.isArray(dev.imports)) {
        throw new Error('[mf-controller] Missing imports in ' + config.devImportMap);
    }

    for (const [name, url] of Object.entries(dev.imports)) {
        if (!name.trim() || !isModuleUrl(url, 'https://example.invalid/')) {
            throw new Error('[mf-controller] Invalid development URL for ' + name + ' in ' + config.devImportMap);
        }
    }

    // The host may have added final hashed files and scoped dependencies during the build.
    let original = configured;
    for (const [index, node] of maps.entries()) {
        const next = JSON.parse(node.childNodes[0]?.value || '{}');
        if (index === 0) {
            original = next;
            continue;
        }
        // Native import maps keep the first mapping for an already registered name.
        original.imports = { ...next.imports, ...original.imports };
        for (const [scope, entries] of Object.entries(next.scopes ?? {})) {
            original.scopes ??= {};
            original.scopes[scope] = { ...entries, ...original.scopes[scope] };
        }
        if (next.integrity) original.integrity = { ...next.integrity, ...original.integrity };
    }
    if (!original?.imports) {
        throw new Error('[mf-controller] Add an inline import map or provide ' + config.importMap);
    }

    const options = {
        panelUrl,
        theme: config.theme,
        version,
        hosts: config.hosts,
        label: config.label,
        position: config.position,
        bridgeEnabled: config.bridgeEnabled,
        runnerBridgeUrl: 'http://127.0.0.1:' + config.port,
        devImports: dev.imports,
        imports: configured && maps.length ? configured.imports : undefined
    };

    const anchor = head.childNodes.find(node =>
        maps.includes(node)
        || (node.tagName === 'script' && attr(node, 'type') === 'module')
        || (node.tagName === 'link' && attr(node, 'rel') === 'modulepreload')
    );
    const offset = anchor?.sourceCodeLocation.startOffset ?? head.sourceCodeLocation?.endTag?.startOffset;
    if (offset == null) throw new Error('[mf-controller] Missing <head> in the HTML entry.');
    const escape = value => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
    const nonce = scripts.map(node => attr(node, 'nonce')).find(Boolean);
    const nonceAttr = nonce ? ' nonce="' + escape(nonce) + '"' : '';
    const source = JSON.stringify(original).replaceAll('<', '\\u003c');
    const markup = '<script type="overridable-importmap"' + nonceAttr + '>' + source + '</script>\n'
        + '<script data-mf-controller="' + escape(JSON.stringify(options)) + '"' + nonceAttr + '>'
        + bootstrap + '</script>\n';

    for (const node of maps.reverse()) {
        const { startOffset, endOffset } = node.sourceCodeLocation;
        html = html.slice(0, startOffset) + html.slice(endOffset);
    }
    return html.slice(0, offset) + markup + html.slice(offset);
}
