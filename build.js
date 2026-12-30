import { build } from 'esbuild';

const options = { bundle: true, minify: true, target: 'es2020' };
await build({ ...options, entryPoints: ['src/core/bootstrap.js'], format: 'iife', outfile: 'dist/bootstrap.js' });
await build({
    ...options,
    entryPoints: ['src/controller/index.ts'],
    format: 'esm',
    outfile: 'dist/controller.js',
    loader: { '.css': 'text' }
});
