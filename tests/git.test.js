import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { startBridge } from "../src/bridge/index.js";
import { resolveProjectConfig } from "../src/config.js";

async function setup(t, subdirectory = "") {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "mfc-git-"));
    const app = path.join(root, "menu");
    const remote = path.join(root, "origin.git");
    const source = path.join(root, "source");
    const config = path.join(root, "bridge.json");
    const original = process.env;
    let bridge;
    t.after(() => {
        bridge?.closeAllConnections();
        bridge?.close();
        process.env = original;
        fs.rmSync(root, { recursive: true, force: true });
    });

    // Keep Git and bridge operations independent of the developer's checkout and settings.
    process.env = Object.fromEntries(Object.entries(original).filter(([key]) => !/^(GIT_|MF_DEV_BRIDGE_)/.test(key)));
    Object.assign(process.env, {
        MF_DEV_BRIDGE_CONFIG: config,
        GIT_CONFIG_GLOBAL: path.join(root, "empty.gitconfig"),
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_ALLOW_PROTOCOL: "file",
    });
    const run = (cwd, ...args) => execFileSync("git", [
        "-c", "user.name=Fixture", "-c", "user.email=fixture@example.org", ...args,
    ], { cwd, encoding: "utf8" }).trim();
    const git = (...args) => run(app, ...args);
    run(root, "init", "-q", "-b", "main", source);
    fs.writeFileSync(path.join(source, "package.json"), "{}\n");
    run(source, "add", "package.json");
    run(source, "commit", "-qm", "Initial");
    run(root, "clone", "-q", "--bare", source, remote);
    run(root, "clone", "-q", remote, app);
    const publish = text => {
        fs.writeFileSync(path.join(source, "upstream.txt"), text);
        run(source, "add", "upstream.txt");
        run(source, "commit", "-qm", text);
        run(source, "push", "-q", remote, "main");
        return run(source, "rev-parse", "HEAD");
    };

    const name = "@sample/menu";
    const imports = { [name]: "http://127.0.0.1:1/src/spa.js" };
    fs.writeFileSync(path.join(root, "map.json"), JSON.stringify({ imports }));
    const project = path.join(app, subdirectory);
    if (subdirectory) {
        fs.mkdirSync(project);
        fs.writeFileSync(path.join(project, "package.json"), "{}");
    }
    fs.writeFileSync(config, JSON.stringify({ port: 0, paths: { [name]: project } }));
    bridge = await startBridge(resolveProjectConfig(root, { workspace: ".", devImportMap: "map.json" }));
    const base = `http://127.0.0.1:${bridge.address().port}`;
    const route = base + "/modules/" + encodeURIComponent(name) + "/git/";
    const { token } = JSON.parse(fs.readFileSync(config, "utf8"));
    const headers = { origin: "http://127.0.0.1:5173", authorization: "Bearer " + token };
    const status = async () => {
        const response = await fetch(base + "/modules/status?git=1", { headers });
        assert.equal(response.status, 200);
        return (await response.json()).modules[0].git;
    };
    const action = async (command, expected, code = 200) => {
        const response = await fetch(route + command, { method: "POST", headers });
        const result = await response.json();
        assert.equal(response.status, code, JSON.stringify(result));
        assert.equal(result.status, expected);
        assert.deepEqual(await status(), result.git);
        return result.git;
    };
    return { app, git, publish, base, route, headers, status, action };
}

test("Git actions require an authenticated POST for a configured module", async t => {
    const { base, route, headers } = await setup(t);
    for (const command of ["fetch", "update"]) {
        const url = route + command;
        assert.equal((await fetch(url, { method: "POST" })).status, 401);
        assert.equal((await fetch(url + "?token=" + headers.authorization.slice(7), { method: "POST" })).status, 401);
        assert.equal((await fetch(url, { method: "POST", headers: { ...headers, origin: "https://example.invalid" } })).status, 403);
        assert.equal((await fetch(url, { headers })).status, 404);
        assert.equal((await fetch(base + "/modules/unknown/git/" + command, { method: "POST", headers })).status, 404);
    }
});

test("fetch refreshes tracking data only, update fetches again and fast-forwards to the latest commit", async t => {
    const { app, git, publish, status, action } = await setup(t);
    const head = git("rev-parse", "HEAD");
    const initial = { branch: "main", commit: head.slice(0, 8), changes: 0, upstream: "origin/main", ahead: 0, behind: 0 };
    publish("First");
    assert.deepEqual(await status(), initial);
    assert.deepEqual(await action("fetch", "fetched"), { ...initial, behind: 1 });
    assert.equal(git("rev-parse", "HEAD"), head);
    assert.equal(fs.existsSync(path.join(app, "upstream.txt")), false);

    const latest = publish("Second");
    const updated = { ...initial, commit: latest.slice(0, 8) };
    assert.deepEqual(await action("update", "updated"), updated);
    assert.equal(git("rev-parse", "HEAD"), latest);
    assert.equal(fs.readFileSync(path.join(app, "upstream.txt"), "utf8"), "Second");
    assert.deepEqual(await action("update", "current"), updated);
});

for (const kind of ["unstaged", "staged", "untracked"]) {
    test(`update preserves ${kind} edits even when the cached tree is clean`, async t => {
        const { app, git, publish, status, action } = await setup(t);
        const head = git("rev-parse", "HEAD");
        publish("Unrelated upstream change");
        assert.equal((await status()).changes, 0);
        const file = kind === "untracked" ? "notes.txt" : "package.json";
        fs.writeFileSync(path.join(app, file), "local");
        if (kind === "staged") git("add", file);
        const before = git("status", "--porcelain=v1", "-z");
        assert.equal((await action("update", "dirty", 409)).changes, 1);
        assert.equal(git("rev-parse", "HEAD"), head);
        assert.equal(git("status", "--porcelain=v1", "-z"), before);
        assert.equal(fs.readFileSync(path.join(app, file), "utf8"), "local");
    });
}

test("update refuses to merge or rewrite divergent local commits", async t => {
    const { app, git, publish, status, action } = await setup(t);
    fs.writeFileSync(path.join(app, "local.txt"), "local");
    git("add", "local.txt");
    git("commit", "-qm", "Local");
    const head = git("rev-parse", "HEAD");
    const local = await status();
    assert.equal(local.ahead, 1);
    publish("Remote");
    assert.deepEqual(await action("update", "diverged", 409), { ...local, behind: 1 });
    assert.equal(git("rev-parse", "HEAD"), head);
    assert.equal(git("status", "--porcelain"), "");
});

test("update never guesses the remote branch when tracking is missing", async t => {
    const { git, publish, action } = await setup(t);
    const head = git("rev-parse", "HEAD");
    git("branch", "--unset-upstream");
    publish("Remote");
    assert.deepEqual(await action("update", "no-upstream", 409), {
        branch: "main", commit: head.slice(0, 8), changes: 0, upstream: "", ahead: 0, behind: 0,
    });
    assert.equal(git("rev-parse", "HEAD"), head);
});

test("an interrupted Git operation prevents an update", async t => {
    const { app, git, publish, action } = await setup(t);
    const head = git("rev-parse", "HEAD");
    publish("New change");
    fs.mkdirSync(path.join(app, ".git", "rebase-merge"));
    await action("update", "in-progress", 409);
    assert.equal(git("rev-parse", "HEAD"), head);
});

test("a nested project cannot update the containing repository", async t => {
    const { git, publish, action } = await setup(t, "nested");
    const head = git("rev-parse", "HEAD");
    publish("New change");
    await action("update", "not-root", 409);
    assert.equal(git("rev-parse", "HEAD"), head);
});

test("only the configured tracking branch is updated, even under a different local name", async t => {
    const { git, publish, action } = await setup(t);
    git("branch", "-m", "work");
    const latest = publish("Another change");
    const updated = await action("update", "updated");
    assert.equal(updated.branch, "work");
    assert.equal(updated.upstream, "origin/main");
    assert.equal(git("rev-parse", "HEAD"), latest);
});

test("a missing remote cannot update from stale tracking data", async t => {
    const { git, publish, action } = await setup(t);
    const head = git("rev-parse", "HEAD");
    publish("New change");
    await action("fetch", "fetched");
    git("remote", "set-url", "origin", "../missing.git");
    await action("update", "failed", 409);
    assert.equal(git("rev-parse", "HEAD"), head);
});
