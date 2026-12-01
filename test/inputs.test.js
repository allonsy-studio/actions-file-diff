/**
 * SPDX-License-Identifier: MPL-2.0
 * Copyright 2025 Allons-y Studio
 */

import { describe, expect, it } from "vitest";
import { readInputs, REPORT_MODES } from "../src/inputs.js";

/** A stand-in for `@actions/core` reading from a plain object. */
const coreWith = (values = {}) => ({
	getInput: (name) => values[name] ?? "",
	getMultilineInput: (name) =>
		(values[name] ?? "")
			.split("\n")
			.map((line) => line.trim())
			.filter(Boolean),
	getBooleanInput: (name) => {
		if (values[name] === "true") return true;
		if (values[name] === "false") return false;
		throw new TypeError(`Input does not meet YAML 1.2 "Core Schema" specification: ${name}`);
	},
});

describe("readInputs", () => {
	it("falls back to defaults for empty inputs", () => {
		expect(readInputs(coreWith())).toEqual({
			token: "",
			headPath: "",
			basePath: "",
			fileGlobPattern: [],
			comment: true,
			commentHeader: "## File metrics",
			buildDir: "dist",
			mainFile: "index.js",
			readPackageJson: true,
			extensions: [],
			report: "auto",
			visualDiff: false,
			reportBranch: "file-diff-reports",
			reportPath: "",
			pagesUrl: "",
			maxDiffSize: 256 * 1024,
			maxDiffLines: 20000,
			normalizeNames: [],
			ignorePatterns: [],
			renameThreshold: 50,
			screenshots: { patterns: [], root: "", basePath: "/", viewport: "1280x800", limit: 30, chrome: "" },
		});
	});

	it("reads the screenshot settings", () => {
		const inputs = readInputs(coreWith({ "visual-diff": "true", screenshots: "frames/**/index.html", "screenshot-root": "/preview/_site/", "screenshot-base-path": "/repo/", "screenshot-viewport": "800x600", "screenshot-limit": "5", "chrome-path": "/bin/chrome" }));
		expect(inputs.visualDiff).toBe(true);
		expect(inputs.screenshots).toEqual({ patterns: ["frames/**/index.html"], root: "preview/_site", basePath: "/repo/", viewport: "800x600", limit: 5, chrome: "/bin/chrome" });
	});

	it("reads and normalizes provided values", () => {
		const inputs = readInputs(coreWith({ report: " Branch ", "report-branch": "reports/diffs", "pages-url": "https://example.com/docs/", "max-diff-size": "1024", "max-diff-lines": "0", comment: "false", "read-package-json": "false", extensions: "css\njs", "file-glob-pattern": "**/dist/**\n!**/*.map", "comment-header": "  ## CSS  " }));
		expect(inputs).toMatchObject({ report: "branch", reportBranch: "reports/diffs", pagesUrl: "https://example.com/docs/", maxDiffSize: 1024, maxDiffLines: 0, comment: false, readPackageJson: false, extensions: ["css", "js"], fileGlobPattern: ["**/dist/**", "!**/*.map"], commentHeader: "## CSS" });
	});

	it.each([
		[{ report: "html" }, /Invalid report "html"/],
		[{ "visual-diff": "branch" }, /Move "branch" to the report input/],
		[{ "visual-diff": "none" }, /which has no none/],
		[{ "visual-diff": "true" }, /screenshots is empty/],
		[{ "visual-diff": "true", screenshots: "*.html", "screenshot-viewport": "wide" }, /Invalid screenshot-viewport/],
		[{ "screenshot-root": "../up" }, /Invalid screenshot-root/],
		[{ "max-diff-size": "-1" }, /Invalid max-diff-size "-1"/],
		[{ "max-diff-size": "1.5" }, /Invalid max-diff-size "1.5"/],
		[{ "max-diff-size": "lots" }, /Invalid max-diff-size "lots"/],
		[{ "max-diff-lines": "1e400" }, /Invalid max-diff-lines/],
		[{ "report-branch": "has space" }, /Invalid report-branch/],
		[{ "report-branch": "a..b" }, /Invalid report-branch/],
		[{ "report-branch": "/leading" }, /Invalid report-branch/],
		[{ "report-branch": "ends.lock" }, /Invalid report-branch/],
		[{ "report-path": "a/../b" }, /Invalid report-path/],
		[{ "report-path": "has space" }, /Invalid report-path/],
		[{ "pages-url": "not a url" }, /Invalid pages-url/],
		[{ "pages-url": "javascript:alert(1)" }, /Invalid pages-url/],
		[{ comment: "maybe" }, /YAML 1.2/],
		[{ "rename-threshold": "101" }, /Invalid rename-threshold "101"/],
		[{ "normalize-names": "-[a-z]{4}\n([" }, /Invalid normalize-names pattern "\(\["/],
		[{ "ignore-patterns": "([" }, /Invalid ignore-patterns pattern "\(\["/],
	])("rejects %j", (values, message) => {
		expect(() => readInputs(coreWith(values))).toThrow(message);
	});

	it("compiles normalize-names into global patterns and reads rename-threshold", () => {
		const inputs = readInputs(coreWith({ "normalize-names": "-[A-Za-z0-9]{6}(?=\\.)\n\\.[a-f0-9]{8}\\.", "rename-threshold": "0" }));
		expect(inputs.normalizeNames.map(String)).toEqual(["/-[A-Za-z0-9]{6}(?=\\.)/g", "/\\.[a-f0-9]{8}\\./g"]);
		expect(inputs.renameThreshold).toBe(0);
	});

	it("compiles ignore-patterns into global patterns", () => {
		expect(readInputs(coreWith({ "ignore-patterns": "(?<=-webc-)[A-Za-z0-9_-]{5}" })).ignorePatterns.map(String)).toEqual(["/(?<=-webc-)[A-Za-z0-9_-]{5}/g"]);
	});

	it("trims slashes from report-path", () => {
		expect(readInputs(coreWith({ "report-path": "/file-diff/reports/" })).reportPath).toBe("file-diff/reports");
	});

	it("lists the report modes", () => {
		expect(REPORT_MODES).toEqual(["auto", "branch", "summary"]);
	});
});
