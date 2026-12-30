import fs from "node:fs";
import path from "node:path";

const REPORT_DIR_NAME = "playwright-report";
const REPORT_JSON_FILE_NAME = "report.json";
const SCENARIO_DIR_NAME = "specs";
const SCENARIO_FILE_SUFFIX = "-scenarios.md";

const MIME_TYPES = {
    ".css": "text/css; charset=utf-8",
    ".gif": "image/gif",
    ".html": "text/html; charset=utf-8",
    ".jpeg": "image/jpeg",
    ".jpg": "image/jpeg",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".map": "application/json; charset=utf-8",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".txt": "text/plain; charset=utf-8",
    ".webm": "video/webm",
    ".webp": "image/webp",
    ".zip": "application/zip",
};

const escapeHtml = (value) =>
    String(value || "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll("\"", "&quot;")
        .replaceAll("'", "&#39;");

const toCount = (value) => {
    const count = Number(value);
    return Number.isFinite(count) && count > 0 ? count : 0;
};

const getStatsFromPlaywrightReport = (report) => {
    const counts = { passed: 0, failed: 0, flaky: 0, skipped: 0 };
    const stats = report?.stats;
    if (stats && typeof stats === "object") {
        counts.passed = toCount(stats.expected);
        counts.failed = toCount(stats.unexpected);
        counts.flaky = toCount(stats.flaky);
        counts.skipped = toCount(stats.skipped);
    } else {
        const visitSuite = suite => {
            for (const spec of suite?.specs || []) {
                for (const test of spec?.tests || []) {
                    switch (String(test?.status).toLowerCase()) {
                        case "expected": counts.passed++; break;
                        case "unexpected": counts.failed++; break;
                        case "flaky": counts.flaky++; break;
                        case "skipped": counts.skipped++; break;
                    }
                }
            }
            for (const child of suite?.suites || []) visitSuite(child);
        };
        visitSuite(report);
    }
    const all = counts.passed + counts.failed + counts.flaky + counts.skipped;
    return { all, ...counts };
};

export const getTestReportMeta = (module, withStats = true) => {
    if (!module.playwrightInstalled) return null;
    const reportDir = path.join(module.projectPath, REPORT_DIR_NAME);
    const indexPath = path.join(reportDir, "index.html");
    const exists = isFileInside(module.projectPath, indexPath);
    const meta = {
        exists,
        reportDir,
        indexPath,
        url: exists ? `/modules/${module.moduleId}/test-report/index.html` : "",
    };

    // Serving HTML and its assets only needs the report directory.
    const statsPath = path.join(reportDir, REPORT_JSON_FILE_NAME);
    if (!withStats || !isFileInside(module.projectPath, statsPath)) return meta;
    meta.statsPath = statsPath;
    try {
        meta.stats = getStatsFromPlaywrightReport(JSON.parse(fs.readFileSync(statsPath, "utf8")));
    } catch {
        meta.statsError = "report-json-read-failed";
    }
    return meta;
};

export const getScenarioMeta = (module) => {
    if (!module.playwrightInstalled) return null;
    const specsDir = path.join(module.projectPath, SCENARIO_DIR_NAME);
    const exactPath = path.join(specsDir, `${module.projectName}${SCENARIO_FILE_SUFFIX}`);
    let scenarioPath = "";

    if (fs.existsSync(exactPath)) {
        scenarioPath = exactPath;
    } else if (fs.statSync(specsDir, { throwIfNoEntry: false })?.isDirectory()) {
        const scenarioFiles = fs
            .readdirSync(specsDir, { withFileTypes: true })
            .filter((entry) => entry.isFile() && entry.name.endsWith(SCENARIO_FILE_SUFFIX))
            .map((entry) => path.join(specsDir, entry.name));

        if (scenarioFiles.length === 1) {
            scenarioPath = scenarioFiles[0];
        }
    }

    const exists = Boolean(scenarioPath) && isFileInside(module.projectPath, scenarioPath);

    return {
        exists,
        scenarioPath,
        url: exists ? `/modules/${module.moduleId}/scenarios` : "",
    };
};

const renderInlineMarkdown = (value) => {
    const placeholders = [];
    let html = escapeHtml(value);

    html = html.replace(/`([^`]+)`/g, (_match, code) => {
        const placeholder = `@@CODE_${placeholders.length}@@`;
        placeholders.push(`<code>${code}</code>`);
        return placeholder;
    });

    html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");

    placeholders.forEach((replacement, index) => {
        html = html.replaceAll(`@@CODE_${index}@@`, replacement);
    });

    return html;
};

export const renderMarkdownToHtml = (markdown) => {
    const lines = String(markdown || "").replace(/\r\n/g, "\n").split("\n");
    const html = [];
    let paragraph = [];
    let listType = "";
    let inCodeBlock = false;
    let codeLines = [];

    const flushParagraph = () => {
        if (!paragraph.length) return;
        html.push(`<p>${renderInlineMarkdown(paragraph.join(" "))}</p>`);
        paragraph = [];
    };

    const closeList = () => {
        if (!listType) return;
        html.push(`</${listType}>`);
        listType = "";
    };

    const openList = (nextListType) => {
        if (listType === nextListType) return;
        closeList();
        listType = nextListType;
        html.push(`<${listType}>`);
    };

    const flushCodeBlock = () => {
        html.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
        codeLines = [];
    };

    lines.forEach((line) => {
        if (line.trim().startsWith("```")) {
            if (inCodeBlock) {
                flushCodeBlock();
                inCodeBlock = false;
            } else {
                flushParagraph();
                closeList();
                inCodeBlock = true;
                codeLines = [];
            }
            return;
        }

        if (inCodeBlock) {
            codeLines.push(line);
            return;
        }

        const trimmed = line.trim();
        if (!trimmed) {
            flushParagraph();
            closeList();
            return;
        }

        const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
        if (headingMatch) {
            flushParagraph();
            closeList();
            const level = headingMatch[1].length;
            html.push(`<h${level}>${renderInlineMarkdown(headingMatch[2])}</h${level}>`);
            return;
        }

        const item = trimmed.match(/^([-*]|\d+\.)\s+(.+)$/);
        if (item) {
            flushParagraph();
            openList(item[1].endsWith(".") ? "ol" : "ul");
            html.push(`<li>${renderInlineMarkdown(item[2])}</li>`);
            return;
        }

        closeList();
        paragraph.push(trimmed);
    });

    if (inCodeBlock) {
        flushCodeBlock();
    }
    flushParagraph();
    closeList();

    return html.join("\n");
};

export const sendFile = (response, filePath, headers = {}) => {
    const contentType = MIME_TYPES[path.extname(filePath).toLowerCase()] || "application/octet-stream";

    response.writeHead(200, {
        "content-type": contentType,
        "cache-control": "no-store",
        ...headers,
    });
    fs.createReadStream(filePath).on("error", () => response.destroy()).pipe(response);
};

/**
 * Checks the physical path too, so symbolic links cannot expose files outside the requested directory.
 * @param {string} directory Permitted base directory.
 * @param {string} file Candidate report or scenario.
 * @returns {boolean} Whether the file exists inside that directory.
 */
export function isFileInside(directory, file) {
    try {
        return fs.realpathSync(file).startsWith(fs.realpathSync(directory) + path.sep) && fs.statSync(file).isFile();
    } catch {
        return false;
    }
}
