import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { resolveProjectConfig } from '../config.js';
import { injectController } from './html.js';

const panel = readFileSync(new URL('../../dist/controller.js', import.meta.url));
const file = 'mf-controller-' + createHash('sha256').update(panel).digest('hex').slice(0, 10) + '.js';

/**
 * Serve the MF Controller on opted-in hosts and optionally emit a separate HTML entry.
 * @param {import('../../vite.js').MfControllerOptions} [options] Host and workspace configuration.
 * @returns {import('vite').Plugin} Vite plugin.
 */
export function mfController(options = {}) {
    let vite;
    let config;

    return {
        name: 'mf-controller',
        enforce: 'post',
        api: { options },

        configResolved(resolved) {
            vite = resolved;
            if (options.enabled === false || vite.build.ssr) return;
            config = resolveProjectConfig(vite.root, options, vite.server.port);
        },

        async configureServer(server) {
            if (!config) return;
            if (config.autoStart) {
                const http = server.httpServer;
                if (!http) throw new Error('[mf-controller] Use the bridge CLI in Vite middleware mode.');
                const { startBridge } = await import('../bridge/index.js');
                // Vite can select a different port if the configured one is busy.
                http.once('listening', async () => {
                    const address = http.address();
                    if (!address || typeof address === 'string') return;
                    try {
                        const project = resolveProjectConfig(vite.root, options, address.port);
                        const bridge = await startBridge(project);
                        const close = () => {
                            bridge.close();
                            bridge.closeAllConnections();
                        };
                        if (http.listening) http.once('close', close);
                        else close();
                    } catch (error) {
                        vite.logger.error('[mf-controller] Could not start bridge: ' + error.message);
                    }
                });
            }
            server.middlewares.use((request, response, next) => {
                if (request.url.split('?')[0] !== vite.base + file) return next();
                response.setHeader('Content-Type', 'text/javascript');
                response.end(panel);
            });
        },

        transformIndexHtml: {
            order: 'post',
            handler(html, context) {
                if (!config || !context.server || context.path !== '/index.html') return html;
                return injectController(html, config, vite.base + file);
            }
        },

        // Run after host plugins that finalize manifest-based URLs in closeBundle.
        closeBundle: {
            order: 'post',
            sequential: true,
            handler() {
                if (!config || vite.command !== 'build' || !vite.build.write) return;
                const outDir = path.resolve(vite.root, vite.build.outDir);
                const index = path.join(outDir, 'index.html');
                if (!existsSync(index)) return;

                const html = injectController(readFileSync(index, 'utf8'), config, vite.base + file);
                writeFileSync(path.join(outDir, file), panel);
                writeFileSync(path.join(outDir, config.indexFile), html);
            }
        }
    };
}

export default mfController;
