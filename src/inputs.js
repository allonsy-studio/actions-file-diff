/**
 * SPDX-License-Identifier: MPL-2.0
 * Copyright 2025 Allons-y Studio
 */

import { DEFAULT_MAX_DIFF_LINES, DEFAULT_MAX_DIFF_SIZE } from "./changes.js";
import { DEFAULT_REPORT_BRANCH } from "./publish.js";
import { compileNamePatterns, DEFAULT_RENAME_THRESHOLD } from "./renames.js";
import { DEFAULT_BUILD_DIR, DEFAULT_MAIN_FILE } from "./report.js";
import { DEFAULT_SCREENSHOT_LIMIT, DEFAULT_SCREENSHOT_VIEWPORT, parseViewport } from "./screenshots.js";

/** Accepted values for the `report` input. */
export const REPORT_MODES = ["auto", "branch", "summary"];

/** Characters a branch name may use here (a conservative subset of what git allows). */
const BRANCH_NAME = /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/;

/**
 * @typedef {object} Inputs
 * @property {string} token
 * @property {string} headPath
 * @property {string} basePath
 * @property {string[]} fileGlobPattern
 * @property {boolean} comment
 * @property {string} commentHeader
 * @property {string} buildDir
 * @property {string} mainFile
 * @property {boolean} readPackageJson
 * @property {string[]} extensions
 * @property {"auto"|"branch"|"summary"} report Where the report page goes.
 * @property {boolean} visualDiff Whether to render pages to screenshots.
 * @property {string} reportBranch
 * @property {string} reportPath Empty, or a folder on `reportBranch` without leading or trailing slashes.
 * @property {string} pagesUrl Empty, or a validated http(s) URL.
 * @property {number} maxDiffSize
 * @property {number} maxDiffLines
 * @property {RegExp[]} normalizeNames
 * @property {RegExp[]} ignorePatterns
 * @property {number} renameThreshold 0–100; 0 turns similarity matching off.
 * @property {import("./screenshots.js").ScreenshotOptions} screenshots
 */

/**
 * Reads and validates every action input in one place.
 * @param {{ getInput: Function, getMultilineInput: Function, getBooleanInput: Function }} core
 * @returns {Inputs}
 * @throws {Error} Naming the first input with an unusable value.
 */
export function readInputs(core) {
	const text = (name, fallback = "") => core.getInput(name).trim() || fallback;
	// An empty input falls back (local runs have no defaults from action.yml).
	const flag = (name, fallback) => (core.getInput(name) ? core.getBooleanInput(name) : fallback);
	const count = (name, fallback) => {
		const raw = text(name);
		if (!raw) return fallback;
		const value = Number(raw);
		if (!Number.isSafeInteger(value) || value < 0) throw new Error(`Invalid ${name} "${raw}"; expected a whole number of 0 or more.`);
		return value;
	};

	const report = text("report", "auto").toLowerCase();
	if (!REPORT_MODES.includes(report)) throw new Error(`Invalid report "${report}"; expected one of: ${REPORT_MODES.join(", ")}.`);

	// visual-diff took a publishing mode before 0.5; say where that setting went.
	const rawVisual = text("visual-diff").toLowerCase();
	if (["auto", "summary", "branch", "none"].includes(rawVisual)) throw new Error(`visual-diff now turns screenshots on or off ("true" or "false"). Move "${rawVisual}" to the report input${rawVisual === "none" ? ", which has no none: the report is always written" : ""}.`);
	const visualDiff = flag("visual-diff", false);

	const reportBranch = text("report-branch", DEFAULT_REPORT_BRANCH);
	if (!BRANCH_NAME.test(reportBranch) || reportBranch.includes("..") || reportBranch.endsWith(".lock") || reportBranch.endsWith(".")) throw new Error(`Invalid report-branch "${reportBranch}"; use letters, digits, ".", "_", "-" and "/" in a valid git branch name.`);

	const reportPath = text("report-path").replace(/^\/+|\/+$/g, "");
	if (reportPath && (!BRANCH_NAME.test(reportPath) || reportPath.split("/").some((part) => part === "." || part === ".."))) throw new Error(`Invalid report-path "${reportPath}"; use folder names of letters, digits, ".", "_" and "-", separated by "/".`);

	const renameThreshold = count("rename-threshold", DEFAULT_RENAME_THRESHOLD);
	if (renameThreshold > 100) throw new Error(`Invalid rename-threshold "${renameThreshold}"; expected a percentage from 0 to 100.`);

	const screenshotViewport = text("screenshot-viewport", DEFAULT_SCREENSHOT_VIEWPORT);
	parseViewport(screenshotViewport);
	const screenshotRoot = text("screenshot-root").replace(/^\/+|\/+$/g, "");
	if (screenshotRoot.split("/").includes("..")) throw new Error(`Invalid screenshot-root "${screenshotRoot}"; use a folder inside head-path.`);

	const screenshotPatterns = core.getMultilineInput("screenshots", { trimWhitespace: true });
	if (visualDiff && screenshotPatterns.length === 0) throw new Error("visual-diff is on but screenshots is empty; list the pages to render, such as frames/**/index.html.");

	const pagesUrl = text("pages-url");
	if (pagesUrl) {
		let url;
		try {
			url = new URL(pagesUrl);
		} catch {
			throw new Error(`Invalid pages-url "${pagesUrl}"; expected an http(s) URL.`);
		}
		if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error(`Invalid pages-url "${pagesUrl}"; expected an http(s) URL.`);
	}

	return {
		token: core.getInput("token"),
		headPath: core.getInput("head-path"),
		basePath: core.getInput("base-path"),
		fileGlobPattern: core.getMultilineInput("file-glob-pattern", { trimWhitespace: true }),
		comment: flag("comment", true),
		commentHeader: text("comment-header", "## File metrics"),
		buildDir: text("build-dir", DEFAULT_BUILD_DIR),
		mainFile: text("main-file", DEFAULT_MAIN_FILE),
		readPackageJson: flag("read-package-json", true),
		extensions: core.getMultilineInput("extensions", { trimWhitespace: true }),
		report,
		visualDiff,
		reportBranch,
		reportPath,
		pagesUrl,
		maxDiffSize: count("max-diff-size", DEFAULT_MAX_DIFF_SIZE),
		maxDiffLines: count("max-diff-lines", DEFAULT_MAX_DIFF_LINES),
		normalizeNames: compileNamePatterns(core.getMultilineInput("normalize-names", { trimWhitespace: true })),
		ignorePatterns: compileNamePatterns(core.getMultilineInput("ignore-patterns", { trimWhitespace: true }), "ignore-patterns"),
		renameThreshold,
		screenshots: {
			patterns: screenshotPatterns,
			root: screenshotRoot,
			basePath: text("screenshot-base-path", "/"),
			viewport: screenshotViewport,
			limit: count("screenshot-limit", DEFAULT_SCREENSHOT_LIMIT),
			chrome: text("chrome-path"),
		},
	};
}
