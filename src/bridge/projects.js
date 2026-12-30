import childProcess, { execFile } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { promisify } from "node:util";

const execute = promisify(execFile);
const gitRefreshMs = 15000;
const macApps = {
    idea: "IntelliJ IDEA",
    webstorm: "WebStorm",
    vscode: "Visual Studio Code",
};
const linuxApps = { idea: "idea", webstorm: "webstorm", vscode: "code", folder: "xdg-open" };
const windowsApps = { idea: "idea64.exe", webstorm: "webstorm64.exe", vscode: "Code.exe", folder: "explorer.exe" };

/**
 * Check the project's own dependency declarations and resolve from that workspace without loading package code.
 * @param {string} directory Local project directory.
 * @returns {boolean} Whether a direct Playwright installation is available.
 */
export function hasPlaywright(directory) {
    const file = path.join(directory, "package.json");
    try {
        const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
        const resolve = createRequire(file).resolve;
        return ["@playwright/test", "playwright"].some(name => {
            if (!manifest.devDependencies?.[name] && !manifest.dependencies?.[name] && !manifest.optionalDependencies?.[name]) return false;
            try {
                const installed = resolve(name + "/package.json");
                return JSON.parse(fs.readFileSync(installed, "utf8")).name === name;
            } catch {
                return false;
            }
        });
    } catch {
        return false;
    }
}

async function git(directory, args, timeout = 3000) {
    const { MF_DEV_BRIDGE_TOKEN, GIT_DIR, GIT_WORK_TREE, GIT_INDEX_FILE, ...env } = process.env;
    const { stdout } = await execute("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", ...args], {
        cwd: directory, timeout, maxBuffer: 1024 * 1024, windowsHide: true,
        env: { ...env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "Never", GIT_SSH_COMMAND: env.GIT_SSH_COMMAND || "ssh -o BatchMode=yes" },
    });
    return stdout;
}

// Status polling is local. Only an explicit action contacts the remote.
async function readGit(directory) {
    try {
        const stdout = await git(directory, [
            "status", "--porcelain=v2", "--branch", "--ahead-behind", "-z",
            "--untracked-files=all", "--ignore-submodules=none", "--", ".",
        ]);
        const records = stdout.split("\0");
        const info = { branch: "", commit: "", changes: 0, upstream: "", ahead: 0, behind: 0 };
        for (let i = 0; i < records.length; i++) {
            const record = records[i];
            if (record.startsWith("# branch.oid ")) {
                const id = record.slice(13);
                if (id !== "(initial)") info.commit = id.slice(0, 8);
            } else if (record.startsWith("# branch.head ")) {
                info.branch = record.slice(14);
            } else if (record.startsWith("# branch.upstream ")) {
                info.upstream = record.slice(18);
            } else if (record.startsWith("# branch.ab ")) {
                const [, , ahead, behind] = record.split(" ");
                info.ahead = Number(ahead);
                info.behind = -Number(behind);
            } else if (/^[12u?] /.test(record)) {
                info.changes++;
                if (record.startsWith("2 ")) i++;
            }
        }
        return info;
    } catch {
        return null;
    }
}

async function syncGit(directory, action) {
    const before = await readGit(directory);
    if (!before) return "not-repo";
    // A module may be a subdirectory of a larger repository. Never update its parent.
    const [root, gitDir] = (await git(directory, ["rev-parse", "--show-toplevel", "--absolute-git-dir"])).split(/\r?\n/);
    if (fs.realpathSync(root) !== fs.realpathSync(directory)) return "not-root";
    const inProgress = () => ["rebase-apply", "rebase-merge", "MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "sequencer", "BISECT_LOG"]
        .some(entry => fs.existsSync(path.join(gitDir, entry)));
    if (inProgress()) return "in-progress";
    if (action === "update" && before.changes) return "dirty";
    if (!before.upstream || !before.commit) return "no-upstream";

    const tracking = await git(directory, [
        "for-each-ref", "--format=%(upstream:remotename)%00%(upstream:remoteref)%00%(upstream)", "refs/heads/" + before.branch,
    ]);
    const [remote, source, target] = tracking.trimEnd().split("\0");
    if (!remote || remote === "." || !source?.startsWith("refs/heads/") || !target?.startsWith("refs/remotes/")) return "no-upstream";

    // Split a fast-forward pull so edits made while fetching also prevent the update.
    await git(directory, [
        "fetch", "--no-prune", "--no-tags", "--no-recurse-submodules", "--no-write-fetch-head", "--refmap=",
        "--", remote, source + ":" + target,
    ], 30000);
    if (action === "fetch") return "fetched";

    const current = await readGit(directory);
    if (!current) return "failed";
    if (current.changes) return "dirty";
    if (current.branch !== before.branch || current.upstream !== before.upstream || current.commit !== before.commit || inProgress()) return "in-progress";
    if (!current.behind) return "current";
    if (current.ahead) return "diverged";
    // Do not kill Git mid-checkout. The network operation above has its own timeout.
    await git(directory, ["merge", "--ff-only", "--no-squash", "--no-autostash", "--no-overwrite-ignore", "--quiet", "--no-stat", target], 0);
    return "updated";
}

export function createGitService() {
    const cache = new Map();
    const busy = new Set();

    async function read(modules) {
        let index = 0;
        const worker = async () => {
            while (index < modules.length) {
                const module = modules[index++];
                if (!module.exists) {
                    module.git = null;
                    continue;
                }
                let cached = cache.get(module.projectPath);
                if (!cached || cached.expires < Date.now()) {
                    cached = { result: readGit(module.projectPath), expires: Date.now() + gitRefreshMs };
                    cache.set(module.projectPath, cached);
                }
                module.git = await cached.result;
            }
        };
        await Promise.all(Array.from({ length: Math.min(modules.length, 4) }, worker));
    }

    async function run(directory, action) {
        const key = fs.realpathSync(directory);
        if (busy.has(key)) return { status: "busy" };
        busy.add(key);
        try {
            const status = await syncGit(directory, action).catch(() => "failed");
            cache.delete(directory);
            return { status, git: await readGit(directory) };
        } finally {
            busy.delete(key);
        }
    }

    return { read, run };
}

/**
 * Launch an allowlisted application with a local project path as one literal argument.
 * @param {string} directory Configured project directory.
 * @param {string} ide Requested application ID.
 * @returns {Promise<boolean>} Whether the launcher accepted the request.
 */
export function openProject(directory, ide) {
    if (!Object.hasOwn(linuxApps, ide)) return Promise.resolve(false);
    const mac = process.platform === "darwin";
    const apps = process.platform === "win32" ? windowsApps : linuxApps;
    const command = mac ? "/usr/bin/open" : apps[ide];
    let args = [directory];
    if (mac && ide !== "folder") {
        // Forward the path to IDEA's launcher even when the project is already open in another tab.
        args = ide === "idea" ? ["-na", macApps[ide], "--args", directory] : ["-a", macApps[ide], directory];
    }

    return new Promise(resolve => {
        const child = childProcess.spawn(command, args, {
            detached: !mac,
            shell: false,
            stdio: "ignore",
            timeout: mac ? 5000 : 0,
        });
        child.once("error", () => resolve(false));
        if (mac) {
            child.once("exit", code => resolve(code === 0));
        } else {
            child.once("spawn", () => {
                child.unref();
                resolve(true);
            });
        }
    });
}
