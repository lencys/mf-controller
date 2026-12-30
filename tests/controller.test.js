import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, mkdirSync, realpathSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { build, createServer } from 'vite';
import { mfController } from 'mf-controller/vite';

const prod = {
    imports: { '@demo/notes': '/prod/notes.js', 'mfe-parcels': '/prod/parcels.js' },
    scopes: { '/different/': { 'mfe-parcels': '/different/parcels.js' } }
};
const dev = { imports: { '@demo/notes': '/dev/notes.js', 'mfe-parcels': '/dev/parcels.js' } };

function fixture(t, inline = false) {
    const root = mkdtempSync(path.join(realpathSync(os.tmpdir()), 'mf-controller-'));
    t.after(() => rmSync(root, { force: true, recursive: true }));
    mkdirSync(path.join(root, 'src'));
    writeFileSync(path.join(root, 'src/importMap.json'), JSON.stringify(prod));
    writeFileSync(path.join(root, 'src/importMap.dev.json'), JSON.stringify(dev));
    const map = inline ? '<script type="importmap">' + JSON.stringify(prod) + '</script>' : '';
    writeFileSync(path.join(root, 'index.html'), '<!doctype html><html><head><meta charset="utf-8">' + map
        + '</head><body><output></output><script type="module" src="/main.js"></script></body></html>');
    writeFileSync(path.join(root, 'main.js'), [
        'const load = name => import(/* @vite-ignore */ name);',
        'Promise.all([load("@demo/notes"), load("mfe-parcels")]).then(items => {',
        '  document.querySelector("output").textContent = items.map(i => i.default).join(",");',
        '});'
    ].join('\n'));
    return { root, configFile: false, logLevel: 'error', optimizeDeps: {noDiscovery: true, include: []} };
}

test('standalone Vite panel changes real native imports only after reload', { timeout: 35000 }, async t => {
    const project = fixture(t);
    const vite = await createServer({
        ...project,
        base: '/app/',
        plugins: [mfController({ bridge: false, position: 'top-left' })],
        server: { host: '127.0.0.1', port: 0 }
    });
    t.after(() => vite.close());
    await vite.listen();
    const browser = await chromium.launch();
    t.after(() => browser.close());
    const page = await browser.newPage({ locale: 'en-US' });
    page.setDefaultTimeout(4500);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => {
        if (response.status() >= 400) errors.push(response.url());
    });
    page.on('request', request => {
        if (request.url().includes(':4873/')) errors.push('Unexpected runner request');
    });
    await page.route(/\/(prod|dev)\/(notes|parcels).js$/, route => route.fulfill({
        contentType: 'text/javascript',
        body: 'export default ' + JSON.stringify(new URL(route.request().url()).pathname)
    }));
    const assertOutput = expected => page.waitForFunction(value => document.querySelector('output').textContent === value, expected);
    const assertActive = count => page.waitForFunction(n => document.querySelector('#wja-mf-controller')?.shadowRoot?.getElementById('active').textContent === String(n), count);
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(vite.resolvedUrls.local[0]);
    await assertOutput('/prod/notes.js,/prod/parcels.js');
    await page.locator('#wja-mf-controller[data-position="top-left"]').waitFor();
    assert.equal(await page.locator('script[type="importmap"]').count(), 1);
    assert.deepEqual(JSON.parse(await page.locator('#mf-controller-map').textContent()).scopes, prod.scopes);
    const panel = page.locator('#wja-mf-controller');
    assert.equal(await panel.getAttribute('data-theme'), 'light');
    await page.getByRole('button', { name: 'Switch to dark mode' }).click();
    assert.equal(await panel.getAttribute('data-theme'), 'dark');
    await page.reload();
    await panel.waitFor();
    assert.equal(await panel.getAttribute('data-theme'), 'dark');
    await page.locator('#wja-imo-settings').click();
    await page.getByRole('button', { name: 'Auto', exact: true }).click();
    assert.equal(await panel.getAttribute('data-theme'), 'light');
    await page.evaluate(() => document.documentElement.dataset.theme = 'dark');
    await page.locator('#wja-mf-controller[data-theme=dark]').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('#wja-imo-minimize').click();
    await page.locator('#wja-imo-minimized-tab').click();
    await page.locator('#wja-imo-add-all').click();
    await assertActive(2);
    assert.match(await page.locator('#pending').textContent(), /Reload/);
    await assertOutput('/prod/notes.js,/prod/parcels.js');
    const toggle = page.locator('#enable-all');
    await toggle.click();
    await assertActive(0);
    await toggle.click();
    await assertActive(2);
    await page.reload();
    await assertOutput('/dev/notes.js,/dev/parcels.js');
    await page.locator('#wja-imo-open').click();
    const notes = page.locator('[data-detail-module="@demo/notes"]');
    await notes.click();
    await page.locator('#wja-imo-editor-disable').click();
    await assertActive(1);
    await page.reload();
    await assertOutput('/prod/notes.js,/dev/parcels.js');
    await page.locator('#wja-imo-remove-all').click();
    await assertActive(0);
    await page.reload();
    await assertOutput('/prod/notes.js,/prod/parcels.js');
    assert.deepEqual(errors, []);
});

test('production variant is host-restricted and defaults to the original map if storage is blocked', async t => {
    const project = fixture(t, true);
    const dist = path.join(project.root, 'dist');
    await build({
        ...project,
        base: '/shell/',
        plugins: [mfController({ hosts: ['test.example'], indexFile: 'preview.html', bridge: false })]
    });
    const read = name => readFileSync(path.join(dist, name), 'utf8');
    assert.doesNotMatch(read('index.html'), /data-mf-controller|overridable-importmap/);
    assert.match(read('preview.html'), /data-mf-controller/);
    assert.doesNotMatch(read('preview.html'), /window\.importMapOverrides|import-map-overrides@/);
    const browser = await chromium.launch();
    t.after(() => browser.close());
    for (const [host, blocked] of [['test.example', false], ['other.example', false], ['test.example', true]]) {
        const page = await browser.newPage();
        const errors = [];
        page.on('pageerror', err => errors.push(err.message));
        await page.addInitScript(block => {
            if (block) {
                Object.defineProperty(window, 'localStorage', { get() { throw new Error('Storage disabled'); } });
            } else {
                localStorage.setItem('import-map-override:@demo/notes', '/dev/notes.js');
            }
        }, blocked);
        await page.route('**/*', route => {
            const url = new URL(route.request().url());
            if (url.pathname.startsWith('/shell/')) return route.fulfill({ path: path.join(dist, url.pathname.slice(7)) });
            return route.fulfill({ contentType: 'text/javascript', body: 'export default ' + JSON.stringify(url.pathname) });
        });
        await page.goto('https://' + host + '/shell/preview.html');
        const active = host === 'test.example' && !blocked;
        const output = active ? '/dev/notes.js,/prod/parcels.js' : '/prod/notes.js,/prod/parcels.js';
        await page.waitForFunction(text => document.querySelector('output').textContent === text, output, { timeout: 4000 });
        if (active) await page.locator('#wja-mf-controller').waitFor({ timeout: 4000 });
        assert.equal(await page.locator('#wja-mf-controller').count(), Number(active));
        assert.deepEqual(errors, []);
        await page.close();
    }
    await build({ ...project, plugins: [mfController({ enabled: false })] });
    assert.doesNotMatch(read('index.html'), /data-mf-controller|overridable-importmap/);
    assert.equal(readdirSync(dist).some(name => name.startsWith('mf-controller-')), false);
});

test('autoStart follows the lifetime of the Vite server and never exposes the token in HTML', async t => {
    const project = fixture(t);
    const config = process.env.MF_DEV_BRIDGE_CONFIG;
    process.env.MF_DEV_BRIDGE_CONFIG = path.join(project.root, 'bridge.json');
    t.after(() => {
        if (config === undefined) delete process.env.MF_DEV_BRIDGE_CONFIG;
        else process.env.MF_DEV_BRIDGE_CONFIG = config;
    });
    const probe = createHttpServer().listen(0, '127.0.0.1');
    await once(probe, 'listening');
    const port = probe.address().port;
    probe.close();
    const vite = await createServer({
        ...project,
        server: { host: '127.0.0.1', port: 0 },
        plugins: [mfController({ bridge: { autoStart: true, port } })]
    });
    const url = 'http://127.0.0.1:' + port + '/health';
    try {
        await vite.listen();
        const { token } = JSON.parse(readFileSync(process.env.MF_DEV_BRIDGE_CONFIG, 'utf8'));
        const html = await (await fetch(vite.resolvedUrls.local[0])).text();
        assert.equal(html.includes(token), false);
        assert.equal(html.includes('127.0.0.1:' + port), true);
        assert.equal((await fetch(url)).status, 200);
        const browser = await chromium.launch();
        try {
            const page = await browser.newPage();
            page.setDefaultTimeout(4500);
            await page.route(/\/prod\/(notes|parcels).js$/, route => route.fulfill({
                contentType: 'text/javascript', body: 'export default "production";'
            }));
            await page.goto(vite.resolvedUrls.local[0]);
            await page.getByRole('button', { name: 'Open controls' }).click();
            await page.getByLabel('Bridge token').fill(token);
            await page.getByRole('button', { name: 'Connect', exact: true }).click();
            const connected = page.locator('#wja-mf-runner-summary[data-state="connected"]');
            await connected.waitFor();
            await page.reload();
            await connected.waitFor();
        } finally {
            await browser.close();
        }
    } finally {
        await vite.close();
    }
    await assert.rejects(fetch(url));
});

test('localized preferences, profiles, map inspection and tab-only overrides', { timeout: 35000 }, async t => {
    const vite = await createServer({
        ...fixture(t, true),
        plugins: [mfController({ bridge: false, position: 'top-left' })],
        server: { host: '127.0.0.1', port: 0 }
    });
    t.after(() => vite.close());
    await vite.listen();
    const origin = vite.resolvedUrls.local[0];
    const browser = await chromium.launch();
    t.after(() => browser.close());
    const context = await browser.newContext({ locale: 'cs-CZ', colorScheme: 'light', reducedMotion: 'reduce' });
    context.setDefaultTimeout(5000);
    const page = await context.newPage();
    const errors = [];
    context.on('weberror', err => errors.push(err.error().message));
    await context.route(/\/(prod|dev)\/(notes|parcels).js$/, route => route.fulfill({
        contentType: 'text/javascript',
        body: 'export default ' + JSON.stringify(new URL(route.request().url()).pathname)
    }));
    const panel = page.locator('#wja-mf-controller');
    const click = selector => panel.locator(selector).click();
    const press = key => page.keyboard.press(key);
    const map = async () => JSON.parse(await panel.locator('#map-content').textContent());
    await page.goto(origin);
    await page.locator('#wja-mf-controller[lang=cs]').waitFor();
    await page.evaluate(() => {
        document.documentElement.lang = 'sk-SK';
        document.body.classList.add('wje-theme-dark');
    });
    await page.locator('#wja-mf-controller[lang=sk][data-theme=dark]').waitFor();
    await page.getByRole('button', { name: 'Nastavenia', exact: true }).click();
    await panel.locator('#language').selectOption('de');
    assert.equal(await panel.locator('#settings-heading').textContent(), 'Einstellungen');
    assert.equal(await panel.locator('#testing').isVisible(), false);
    assert.equal(await panel.locator('#ide').isVisible(), false);
    await panel.locator('#language').selectOption('en');
    await panel.locator('#storage').selectOption('session');
    await press('Escape');
    await page.mouse.move(350, 350);
    await press('Control+Shift+Period');
    const tab = panel.locator('#wja-imo-minimized-tab');
    await tab.waitFor();
    await page.waitForFunction(() => {
        const host = document.querySelector('#wja-mf-controller');
        return host?.shadowRoot.getElementById('wja-imo-minimized-tab').getBoundingClientRect().right < 12;
    });
    await page.mouse.move(2, 2);
    await page.waitForFunction(() => document.querySelector('#wja-mf-controller').shadowRoot
        .getElementById('wja-imo-minimized-tab').getBoundingClientRect().right >= 40);
    await tab.click();
    await click('#wja-imo-add-all');
    await click('#wja-imo-open');
    await click('[data-status-module="@demo/notes"]');
    await press('Escape');
    await click('#open-profiles');
    await panel.locator('#profile-name').fill('Parcels <only>');
    await press('Control+Shift+Period');
    assert.equal(await panel.getAttribute('data-minimized'), null);
    await click('#save-profile button');
    await click('#profiles [data-dismiss]');
    await click('#wja-imo-remove-all');
    await click('#open-profiles');
    await page.getByRole('button', { name: 'Parcels <only>', exact: true }).click();
    assert.equal(await panel.locator('#disabled').textContent(), '1');
    await click('#open-map');
    assert.deepEqual(await map(), {
        'mfe-parcels': { original: '/prod/parcels.js', effective: '/prod/parcels.js', afterReload: '/dev/parcels.js' }
    });
    await click('[data-view="original"]');
    assert.deepEqual(await map(), prod);
    await click('[data-view="effective"]');
    assert.deepEqual(await map(), prod);
    await press('Escape');
    await click('#reload');
    await page.locator('output').filter({ hasText: '/prod/notes.js,/dev/parcels.js' }).waitFor();
    await click('#open-map');
    assert.deepEqual((await map()).scopes, prod.scopes);
    assert.equal((await map()).imports['mfe-parcels'], '/dev/parcels.js');
    await press('Escape');
    const other = await context.newPage();
    await other.goto(origin);
    await other.locator('output').filter({ hasText: '/prod/notes.js,/prod/parcels.js' }).waitFor();
    await other.close();
    await click('#wja-imo-settings');
    assert.equal(await panel.locator('#language').inputValue(), 'en');
    await panel.locator('#storage').selectOption('persistent');
    await panel.locator('#shortcut').selectOption('off');
    await press('Escape');
    await press('Control+Shift+Period');
    assert.equal(await panel.getAttribute('data-minimized'), null);
    assert.equal(await panel.locator('#active').textContent(), '0');
    await click('#open-profiles');
    page.once('dialog', dialog => dialog.accept());
    await click('#profile-list .danger');
    assert.equal(await panel.locator('#profile-list > div').count(), 1);
    assert.deepEqual(errors, []);
});
