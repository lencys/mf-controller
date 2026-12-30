import type { Plugin } from 'vite';

export interface MfControllerOptions {
    enabled?: boolean;
    /** Exact hostnames or host:port pairs. Defaults to localhost and 127.0.0.1. */
    hosts?: string[];
    /** Fallback map when the HTML does not already contain an inline import map. */
    importMap?: string;
    devImportMap?: string;
    /** Directory containing the microfrontend projects, relative to the Vite root. */
    workspace?: string;
    /** Per-module directory overrides, relative to the Vite root. */
    paths?: Record<string, string>;
    /** Optional separate HTML entry, e.g. index.preview.html. */
    indexFile?: string;
    position?: 'bottom-left' | 'bottom-right' | 'top-left' | 'top-right';
    label?: string;
    theme?: 'auto' | 'light' | 'dark';
    bridge?: false | {
        autoStart?: boolean;
        port?: number;
        allowedOrigins?: string[];
    };
}

export declare function mfController(options?: MfControllerOptions): Plugin;
export default mfController;
