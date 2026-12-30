import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { mfController } from 'mf-controller/vite';

const token = 'fixture-token';
const notesName = '@demo/notes';
const parcelsName = 'mfe-parcels';
const dev = {
    [notesName]: 'http://127.0.0.1:4217/src/spa.js',
    [parcelsName]: 'http://127.0.0.1:4301/src/parcels.js'
};
const notesPath = '/modules/' + encodeURIComponent(notesName);
const connected = '#wja-mf-runner-summary[data-state="connected"]';
const startEnable = '[data-runner-module="@demo/notes"][data-runner-action="start-enable"]';

/** A real Vite host with a fresh browser context. All bridge and module traffic stays in Playwright. */
async function fixture(t) {
    const root = mkdtempSync(path.join(realpathSync(tmpdir()), 'mf-runner-'));
    const errors = [];
    let vite, browser;
    t.after(async () => {
        await browser?.close();
        await vite?.close();
        rmSync(root, { force: true, recursive: true });
        assert.deepEqual(errors, []);
    });
    mkdirSync(path.join(root, 'src'));
    const prod = { [notesName]: '/prod/notes.js', [parcelsName]: '/prod/parcels.js' };
    writeFileSync(path.join(root, 'src/importMap.json'), JSON.stringify({ imports: prod }));
    writeFileSync(path.join(root, 'src/importMap.dev.json'), JSON.stringify({ imports: dev }));
    writeFileSync(path.join(root, 'index.html'), '<!doctype html><html lang="en"><head></head><body>'
        + '<output></output><script type="module" src="/main.js"></script></body></html>');
    writeFileSync(path.join(root, 'main.js'), `
        const load = name => import(/* @vite-ignore */ name);
        const modules = await Promise.all([load("@demo/notes"), load("mfe-parcels")]);
        document.querySelector("output").textContent = modules.map(m => m.default).join(",");
    `);
    vite = await createServer({
        root,
        configFile: false,
        logLevel: 'error',
        optimizeDeps: { noDiscovery: true, include: [] },
        plugins: [mfController({ bridge: { port: 44873, autoStart: false } })],
        server: { host: '127.0.0.1', port: 0 }
    });
    await vite.listen();
    const host = new URL(vite.resolvedUrls.local[0]);
    browser = await chromium.launch();
    const page = await browser.newPage({ locale: 'en-US', serviceWorkers: 'block' });
    page.setDefaultTimeout(6000);
    page.on('pageerror', error => errors.push(error.message));

    const notes = {
        moduleName: notesName, exists: true, devUrl: dev[notesName], reachable: false,
        status: 'stopped', playwrightInstalled: true, scenarioUrl: notesPath + '/scenarios'
    };
    const parcels = {
        moduleName: parcelsName, exists: true, devUrl: dev[parcelsName], reachable: false,
        status: 'stopped', playwrightInstalled: false, scenarioUrl: '/modules/mfe-parcels/scenarios'
    };
    const notesGit = { branch: 'feat/notes', changes: 2, commit: 'abc12345', upstream: 'origin/feat/notes', ahead: 0, behind: 1 };
    const parcelsGit = { branch: 'main', changes: 0, commit: 'db123456', upstream: 'origin/main', ahead: 0, behind: 3 };
    const runner = { notes, parcels, notesGit, parcelsGit, fail: false, starts: 0, gitRequests: 0, gitActions: [], loads: 0 };
    const headers = {
        'access-control-allow-origin': host.origin,
        'access-control-allow-methods': 'GET,POST,OPTIONS',
        'access-control-allow-headers': 'authorization,content-type'
    };

    await page.route('**/*', route => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin === host.origin && request.isNavigationRequest()) runner.loads++;
        if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
        const source = url.href === dev[notesName] ? 'dev-notes' : url.href === dev[parcelsName] ? 'dev-parcels'
            : url.pathname === prod[notesName] ? 'prod-notes' : url.pathname === prod[parcelsName] ? 'prod-parcels' : '';
        if (source) {
            return route.fulfill({ headers, contentType: 'text/javascript', body: 'export default ' + JSON.stringify(source) });
        }
        if (url.origin === host.origin) return route.continue();

        const stream = url.pathname === '/modules/status/stream';
        if (stream ? url.searchParams.get('token') !== token : request.headers().authorization !== 'Bearer ' + token) {
            errors.push('Incorrect auth for ' + url.pathname);
            return route.fulfill({ status: 401, headers, json: { ok: false } });
        }
        // End the event stream so the client falls back to authenticated status requests.
        if (stream) return route.fulfill({ status: 204, headers });
        const git = url.searchParams.get('git') === '1';
        if (git) runner.gitRequests++;
        if (url.pathname === '/modules/status') {
            const modules = git ? [
                { ...notes, git: notesGit }, { ...parcels, git: parcelsGit },
                { ...notes, moduleName: 'outside-host-map', git: { ...parcelsGit, ahead: 0, behind: 2 } },
            ] : [notes, parcels];
            return route.fulfill({ headers, json: { ok: true, modules } });
        }
        const action = url.pathname.match(/^\/modules\/([^/]+)\/git\/(update|fetch)$/);
        if (request.method() === 'POST' && action) {
            const name = decodeURIComponent(action[1]);
            runner.gitActions.push([name, action[2]]);
            const info = name === notesName ? notesGit : parcelsGit;
            const status = action[2] === 'fetch' ? 'fetched' : info.changes ? 'dirty' : info.behind ? 'updated' : 'current';
            if (status === 'updated') info.behind = 0;
            return route.fulfill({ status: status === 'dirty' ? 409 : 200, headers, json: { status, git: info } });
        }
        if (url.pathname === notesPath + '/scenarios') {
            return route.fulfill({ headers, json: { html: '<p>Fixture scenario</p>' } });
        }
        if (request.method() === 'POST' && [notesPath + '/open/idea', notesPath + '/open/vscode'].includes(url.pathname)) {
            return route.fulfill({ headers, json: { ok: true } });
        }
        if (request.method() === 'POST' && url.pathname === notesPath + '/start') {
            runner.starts++;
            notes.status = runner.fail ? 'error' : 'starting';
            return route.fulfill({
                status: runner.fail ? 500 : 200,
                headers,
                json: { ok: !runner.fail, module: notes }
            });
        }
        errors.push(request.method() + ' ' + url.pathname);
        return route.abort();
    });

    await page.goto(host.href);
    await page.locator('output').filter({ hasText: 'prod-notes,prod-parcels' }).waitFor();
    await page.locator('#wja-imo-open').click();
    await page.locator('#wja-imo-runner-token').fill(token);
    await page.locator('#wja-imo-runner-token-save').click();
    await page.locator(connected).waitFor();
    return { page, runner };
}

test('Playwright report background follows the open dialog in both themes', async t => {
    const { page, runner } = await fixture(t);
    runner.notes.testReportUrl = notesPath + '/test-report/index.html';
    await page.route('**/test-report/index.html?*', route => route.fulfill({
        contentType: 'text/html', body: '<p>Test results</p>'
    }));
    await page.reload();
    await page.locator(connected).waitFor();
    await page.locator('#wja-imo-settings').click();
    await page.locator('#testing').check();
    await page.keyboard.press('Escape');
    await page.locator('#wja-imo-open').click();
    await page.locator('[data-test-report-module="@demo/notes"]').click();
    await page.locator('#report-tab').click();
    const frame = page.locator('iframe.report');
    await frame.contentFrame().getByText('Test results').waitFor();

    const background = element => getComputedStyle(element).backgroundColor;
    for (const theme of ['dark', 'light']) {
        await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
        await page.locator('#wja-mf-controller[data-theme=' + theme + ']').waitFor();
        assert.equal(await frame.evaluate(background), await page.locator('dialog.testing').evaluate(background));
    }
});

test('favorites persist, project data is opt-in and IDE actions use the selected launcher', { timeout: 30000 }, async t => {
    const { page, runner } = await fixture(t);
    const first = page.locator('#wja-imo-dialog-tbody tr').first();
    const git = page.locator('th.git');
    const testing = page.locator('th.tests');
    assert.equal(await first.getAttribute('data-module'), notesName);
    assert.equal(await git.isVisible(), false);
    assert.equal(await testing.isVisible(), false);
    assert.equal(runner.gitRequests, 0);
    await page.locator('[data-favorite-module="mfe-parcels"]').click();
    assert.equal(await first.getAttribute('data-module'), parcelsName);
    const notesIDE = page.locator('tr[data-module="@demo/notes"] td.module .module-link + [data-runner-action="open"]');
    assert.equal(await page.locator('td.server [data-runner-action="open"]').count(), 0);
    assert.equal(await notesIDE.getAttribute('title'), 'Open in IntelliJ IDEA');
    assert.equal(await notesIDE.locator('use').getAttribute('href'), '#ide-idea');
    const idea = page.waitForResponse(response => new URL(response.url()).pathname === notesPath + '/open/idea');
    await notesIDE.click();
    assert.equal((await idea).status(), 200);
    await page.keyboard.press('Escape');
    await page.locator('#wja-imo-settings').click();
    await page.locator('#testing').check();
    await page.locator('#git').check();
    const ide = page.getByRole('group', { name: 'Preferred IDE' });
    assert.equal(await ide.getByRole('radio').count(), 4);
    assert.ok(await ide.getByRole('radio', { name: 'IntelliJ IDEA' }).isChecked());
    await ide.getByRole('radio', { name: 'WebStorm' }).click();
    await page.keyboard.press('ArrowRight');
    assert.ok(await ide.getByRole('radio', { name: 'VS Code' }).isChecked());
    await page.keyboard.press('Escape');
    await page.locator('#wja-imo-open').click();
    assert.equal(await page.locator('td.module [data-runner-action="open"] use[href="#ide-vscode"]').count(), 2);
    await page.reload();
    await page.locator(connected).waitFor();
    await page.locator('#wja-imo-open').click();
    assert.equal(await first.getAttribute('data-module'), parcelsName);
    await git.waitFor();
    assert.ok(runner.gitRequests > 0);
    const branch = page.locator('tr[data-module="@demo/notes"] .branch > span');
    assert.equal(await branch.locator('code').textContent(), 'feat/notes');
    assert.equal(await branch.locator('small').textContent(), '2');
    assert.match(await branch.getAttribute('title'), /2 locally changed files/);
    assert.match(await branch.getAttribute('title'), /abc12345/);
    await testing.waitFor();
    assert.equal(await page.locator('[data-test-report-module]').count(), 1);
    await page.locator('[data-test-report-module="@demo/notes"]').click();
    await page.getByText('Fixture scenario').waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await notesIDE.getAttribute('title'), 'Open in VS Code');
    assert.equal(await notesIDE.locator('use').getAttribute('href'), '#ide-vscode');
    const opened = page.waitForResponse(response => new URL(response.url()).pathname === notesPath + '/open/vscode');
    await notesIDE.click();
    assert.equal((await opened).status(), 200);

    runner.notes.playwrightInstalled = false;
    await page.reload();
    await page.locator(connected).waitFor();
    await page.locator('#wja-imo-open').click();
    assert.equal(await testing.isVisible(), false);
    assert.equal(await page.locator('td.tests:visible').count(), 0);
    assert.equal(await page.locator('th.server').isVisible(), true);
    assert.equal(await git.isVisible(), true);
});

test('Git actions target the selected row or the whole map regardless of the filter', async t => {
    const { page, runner } = await fixture(t);
    const all = page.locator('#git-update-all');
    assert.equal(await all.isVisible(), false);
    await page.keyboard.press('Escape');
    await page.locator('#wja-imo-settings').click();
    await page.locator('#git').check();
    await page.keyboard.press('Escape');
    await page.locator('#wja-imo-open').click();

    const feedback = page.locator('#git-feedback');
    const summary = feedback.locator('summary');
    const incoming = page.locator('tr[data-module="mfe-parcels"] .incoming');
    await incoming.waitFor();
    assert.equal(await incoming.textContent(), '↓3');
    assert.equal(await page.locator('[data-git-update="@demo/notes"]').count(), 0);
    assert.equal(await all.isVisible(), true);
    await page.locator('#git-fetch').click();
    await summary.filter({ hasText: 'Details (Checked 2)' }).waitFor();
    const closed = await summary.boundingBox();
    await summary.click();
    await feedback.locator('ul').waitFor();
    assert.deepEqual(await feedback.locator('li').allTextContents(), [
        '@demo/notes · Local changes', 'mfe-parcels · 3 new commits'
    ]);
    const open = await summary.boundingBox();
    assert.ok(Math.abs(closed.y - open.y) < 1 && closed.x === open.x);
    await summary.press('Enter');
    await feedback.locator('ul').waitFor({ state: 'hidden' });
    assert.deepEqual(runner.gitActions, [[notesName, 'fetch'], [parcelsName, 'fetch']]);
    await page.locator('[data-git-update="mfe-parcels"]').click();
    await feedback.locator('> [role=status]').filter({ hasText: 'mfe-parcels · Updated' }).waitFor();
    assert.equal(await summary.isVisible(), false);
    assert.equal(await incoming.count(), 0);
    assert.deepEqual(runner.gitActions.slice(2), [[parcelsName, 'update']]);
    assert.equal(await page.locator('[data-git-update]').count(), 0);
    assert.equal(await all.isVisible(), false);

    runner.parcelsGit.behind = 1;
    await page.locator('#git-fetch').click();
    await summary.filter({ hasText: 'Details (Checked 2)' }).waitFor();
    await incoming.waitFor();
    assert.equal(await feedback.locator('li').last().textContent(), 'mfe-parcels · 1 new commit');

    await page.locator('#wja-imo-dialog-module-filter').fill('notes');
    await all.click();
    await page.getByRole('button', { name: 'Cancel' }).click();
    assert.equal(runner.gitActions.length, 5);
    await all.click();
    await page.locator('#git-confirm .primary').click();
    await summary.filter({ hasText: 'Details (Updated 1 · Skipped 1)' }).waitFor();
    assert.deepEqual(runner.gitActions.slice(5), [[notesName, 'update'], [parcelsName, 'update']]);
    await summary.click();
    await page.getByText('@demo/notes · Skipped · Local changes').waitFor();
    await page.getByText('mfe-parcels · Updated').waitFor();
    assert.equal(await all.isVisible(), false);

    await page.locator('#wja-imo-dialog-module-filter').clear();
    Object.assign(runner.parcelsGit, { ahead: 1, behind: 1 });
    await page.locator('#git-fetch').click();
    await incoming.waitFor();
    await summary.filter({ hasText: 'Details (Checked 2)' }).waitFor();
    assert.equal(await feedback.locator('li').last().textContent(), 'mfe-parcels · Branches have diverged');
    assert.equal(await page.locator('[data-git-update]').count(), 0);
    assert.equal(await all.isVisible(), false);
});

test('Git checks show localized results for the latest fetch, including projects with no updates', async t => {
    const { page, runner } = await fixture(t);
    await page.keyboard.press('Escape');
    await page.locator('#wja-imo-settings').click();
    await page.locator('#language').selectOption('sk');
    await page.locator('#git').check();
    await page.keyboard.press('Escape');
    await page.locator('#wja-imo-open').click();

    const details = page.locator('#git-feedback summary');
    const rows = page.locator('#git-feedback li');
    runner.notesGit.changes = 0;
    await page.locator('#git-fetch').click();
    await details.click();
    assert.deepEqual(await rows.allTextContents(), ['@demo/notes · 1 nový commit', 'mfe-parcels · 3 nové commity']);

    runner.notesGit.behind = 0;
    runner.parcelsGit.behind = 5;
    await page.locator('#git-fetch').click();
    await details.click();
    assert.deepEqual(await rows.allTextContents(), ['@demo/notes · Aktuálne', 'mfe-parcels · 5 nových commitov']);
});

test('start and enable waits for the server and reloads only when the module is reachable', { timeout: 30000 }, async t => {
    const { page, runner } = await fixture(t);
    const firstCheck = page.waitForResponse(response => runner.starts > 0
        && new URL(response.url()).pathname === '/modules/status');
    await page.locator(startEnable).click();
    const status = await (await firstCheck).json();
    assert.equal(status.modules[0].reachable, false);
    assert.equal(await page.locator('#active').textContent(), '0');
    assert.equal(runner.loads, 1);

    runner.notes.status = 'running';
    runner.notes.reachable = true;
    await page.locator('output').filter({ hasText: 'dev-notes,prod-parcels' }).waitFor({ timeout: 12000 });
    await page.locator(connected).waitFor();
    assert.equal(runner.starts, 1);
    assert.equal(runner.loads, 2);
    assert.equal(await page.locator('#active').textContent(), '1');
    await page.locator('#wja-imo-open').click();
    assert.equal(await page.locator(startEnable).count(), 0);
    await page.locator('[data-runner-module="@demo/notes"][data-runner-action="stop"]').waitFor();
});

test('failed start leaves the production map and saved overrides unchanged', { timeout: 30000 }, async t => {
    const { page, runner } = await fixture(t);
    runner.fail = true;
    await page.locator(startEnable).click();
    await page.locator('#notice-text').filter({ hasText: 'Could not start @demo/notes.' }).waitFor();
    assert.equal(runner.starts, 1);
    assert.equal(runner.loads, 1);
    assert.equal(await page.locator('#active').textContent(), '0');
    assert.equal(await page.locator('#pending').isVisible(), false);
    await page.reload();
    await page.locator(connected).waitFor();
    assert.equal(await page.locator('output').textContent(), 'prod-notes,prod-parcels');
});

test('reload warns about offline overrides and disables only those servers', { timeout: 30000 }, async t => {
    const { page, runner } = await fixture(t);
    runner.notes.status = 'running';
    runner.notes.reachable = true;
    await page.keyboard.press('Escape');
    await page.locator('#wja-imo-add-all').click();
    await page.locator('#reload').click();
    const unavailable = page.locator('#server-warning #unavailable');
    await unavailable.waitFor();
    assert.match(await unavailable.textContent(), /mfe-parcels/);
    assert.doesNotMatch(await unavailable.textContent(), /@demo\/notes/);
    assert.equal(runner.loads, 1);
    await page.locator('#disable-unavailable').click();
    await page.locator('output').filter({ hasText: 'dev-notes,prod-parcels' }).waitFor();
    await page.locator(connected).waitFor();
    assert.equal(await page.locator('#active').textContent(), '1');
    assert.equal(await page.locator('#disabled').textContent(), '1');
    assert.equal(runner.starts, 0);
});

test('reload can start a missing server without changing the configured URL', { timeout: 30000 }, async t => {
    const { page, runner } = await fixture(t);
    await page.locator('[data-status-module="@demo/notes"]').click();
    await page.keyboard.press('Escape');
    await page.locator('#reload').click();
    const check = page.waitForResponse(response => runner.starts === 1
        && new URL(response.url()).pathname === '/modules/status');
    await page.locator('#start-unavailable').click();
    await check;
    assert.equal(runner.loads, 1);
    runner.notes.status = 'running';
    runner.notes.reachable = true;
    await page.locator('output').filter({ hasText: 'dev-notes,prod-parcels' }).waitFor();
    assert.equal(runner.loads, 2);
    assert.equal(runner.starts, 1);
});

test('unregistered override URLs are not sent to the bridge or started', { timeout: 30000 }, async t => {
    const { page, runner } = await fixture(t);
    await page.locator('[data-detail-module="@demo/notes"]').click();
    await page.locator('#wja-imo-editor-url').fill('http://localhost:4999/custom.js');
    await page.locator('#wja-imo-editor-apply').click();
    await page.keyboard.press('Escape');
    await page.locator('#reload').click();
    await page.locator('#unchecked').waitFor();
    assert.equal(await page.locator('#start-unavailable').isVisible(), false);
    assert.match(await page.locator('#unavailable').textContent(), /localhost:4999/);
    await page.keyboard.press('Escape');
    assert.equal(runner.starts, 0);
    assert.equal(runner.loads, 1);
});
