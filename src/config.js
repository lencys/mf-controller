import path from 'node:path';

const localHosts = ['localhost', '127.0.0.1'];
const positions = ['bottom-left', 'bottom-right', 'top-left', 'top-right'];

/**
 * Resolve paths against the consuming project. No local paths or tokens go to the browser.
 * @param {string} root Project directory.
 * @param {import('../vite.js').MfControllerOptions} options Plugin options.
 * @param {number} [devPort] Vite server port.
 * @returns {object} Resolved project settings shared by Vite and the CLI.
 */
export function resolveProjectConfig(root, options = {}, devPort = 5173) {
    const rootDir = path.resolve(root);
    const hosts = options.hosts ?? localHosts;
    const position = options.position ?? 'bottom-right';
    const theme = options.theme ?? 'auto';
    if (!['light', 'dark', 'auto'].includes(theme)) throw new Error('[mf-controller] Invalid theme.');
    const bridge = options.bridge || {};
    const port = Number(process.env.MF_DEV_BRIDGE_PORT || bridge.port || 4873);
    const indexFile = options.indexFile ?? 'index.html';

    if (!Array.isArray(hosts) || !hosts.length || hosts.some(host => typeof host !== 'string' || !/^[a-z0-9.-]+(:\d+)?$/i.test(host))) {
        throw new Error('[mf-controller] hosts must contain exact hostnames, optionally with a port.');
    }
    if (!positions.includes(position)) throw new Error('[mf-controller] Invalid panel position.');
    if (!/^[\w.-]+\.html$/i.test(indexFile)) throw new Error('[mf-controller] indexFile must be an HTML filename.');
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('[mf-controller] Invalid bridge port.');

    const allowedOrigins = bridge.allowedOrigins ?? hosts.map(host => {
        const [name, explicitPort] = host.toLowerCase().split(':');
        return localHosts.includes(name)
            ? 'http://' + name + ':' + (explicitPort || devPort)
            : 'https://' + host;
    });

    return {
        enabled: options.enabled !== false,
        hosts: hosts.map(host => host.toLowerCase()),
        rootDir,
        workspaceDir: path.resolve(rootDir, options.workspace ?? '..'),
        importMap: path.resolve(rootDir, options.importMap ?? 'src/importMap.json'),
        devImportMap: path.resolve(rootDir, options.devImportMap ?? 'src/importMap.dev.json'),
        paths: options.paths ?? {},
        position,
        theme,
        label: options.label ?? 'MF Controller',
        indexFile,
        port,
        allowedOrigins,
        bridgeEnabled: options.bridge !== false,
        autoStart: bridge.autoStart === true
    };
}

/**
 * Read the same plugin options used by Vite, without starting a dev server.
 * @param {string} root Requested project directory.
 * @returns {Promise<object>} Resolved project configuration.
 */
export async function loadProjectConfig(root = process.cwd()) {
    const { loadConfigFromFile } = await import('vite');
    const config = await loadConfigFromFile({ command: 'serve', mode: 'development' }, undefined, root);
    const vite = config?.config ?? {};
    const plugins = await Promise.all((vite.plugins ?? []).flat(Infinity));
    const plugin = plugins.find(item => item?.name === 'mf-controller');
    const settings = resolveProjectConfig(path.resolve(root, vite.root ?? '.'), plugin?.api?.options, vite.server?.port);

    if (!settings.enabled || !settings.bridgeEnabled) {
        throw new Error('[mf-controller] Bridge disabled in Vite configuration.');
    }
    return settings;
}
