import { defineConfig } from 'vite';
import { mfController } from 'mf-controller/vite';

export default defineConfig({
    plugins: [mfController({ bridge: false })]
});
