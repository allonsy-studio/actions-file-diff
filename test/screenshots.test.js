/**
 * SPDX-License-Identifier: MPL-2.0
 * Copyright 2025 Allons-y Studio
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { collectScreenshots, findChrome, parseViewport, screenshotPages, serveFolder } from "../src/screenshots.js";

const put = (root, files) =>
	Object.entries(files).forEach(([path, content]) => {
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), content);
	});

describe("findChrome", () => {
	it("prefers chrome-path, then CHROME_PATH, then the usual install paths", () => {
		const exists = (path) => ["/given", "/env", "/usr/bin/chromium"].includes(path);
		expect(findChrome({ chrome: "/given", env: { CHROME_PATH: "/env" }, platform: "linux", exists })).toBe("/given");
		expect(findChrome({ chrome: "/missing", env: { CHROME_PATH: "/env" }, platform: "linux", exists })).toBe("/env");
		expect(findChrome({ env: {}, platform: "linux", exists })).toBe("/usr/bin/chromium");
		expect(findChrome({ env: {}, platform: "aix", exists })).toBeUndefined();
	});
});

describe("parseViewport", () => {
	it("reads width and height, and rejects anything else", () => {
		expect(parseViewport(" 800x600 ")).toEqual({ width: 800, height: 600 });
		expect(() => parseViewport("0x600")).toThrow(/Invalid screenshot-viewport "0x600"/);
		expect(() => parseViewport("wide")).toThrow(/Invalid screenshot-viewport/);
	});
});

describe("screenshotPages", () => {
	const headMap = new Map([
		["site/frames/a/index.html", 1],
		["site/frames/b/index.html", 1],
		["site/other/index.html", 1],
		["site/app.css", 1],
	]);
	const baseMap = new Map([...headMap, ["site/frames/c/index.html", 1]]);
	const patterns = ["frames/**/index.html"];

	it("picks matching pages that changed, including removed ones", () => {
		const changed = new Set(["site/frames/a/index.html", "site/other/index.html", "site/frames/c/index.html"]);
		expect(screenshotPages({ headMap, baseMap, changed, patterns, root: "site" })).toEqual(["site/frames/a/index.html", "site/frames/c/index.html"]);
	});

	it("picks every matching page when a stylesheet or script changed", () => {
		expect(screenshotPages({ headMap, baseMap, changed: new Set(["site/app.css"]), patterns, root: "site/" })).toEqual(["site/frames/a/index.html", "site/frames/b/index.html", "site/frames/c/index.html"]);
	});

	it("ignores changes outside the root", () => {
		const outside = new Map([["docs/frames/a/index.html", 1], ["docs/app.css", 1]]);
		expect(screenshotPages({ headMap: outside, baseMap: outside, changed: new Set(["docs/app.css", "docs/frames/a/index.html"]), patterns, root: "site" })).toEqual([]);
	});
});

describe("serveFolder", () => {
	let dir;
	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "serve-"));
		put(dir, { "index.html": "<h1>home</h1>", "a/index.html": "<p>a</p>", "app.css": "p{}" });
	});
	afterEach(() => rmSync(dir, { recursive: true, force: true }));

	it("serves files and folder indexes under the base path, and nothing else", async () => {
		const server = await serveFolder(dir, "/repo/");
		try {
			expect(server.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/repo\/$/);
			const home = await fetch(server.url);
			expect(await home.text()).toBe("<h1>home</h1>");
			expect((await fetch(`${server.url}a/`)).headers.get("content-type")).toBe("text/html; charset=utf-8");
			expect((await fetch(`${server.url}app.css`)).headers.get("content-type")).toBe("text/css; charset=utf-8");
			expect((await fetch(`${server.url}missing.js`)).status).toBe(404);
			expect((await fetch(server.url.replace("/repo/", "/app.css"))).status).toBe(404);
			expect((await fetch(`${server.url}..%2F..%2Fetc%2Fpasswd`)).status).toBe(403);
		} finally {
			await server.close();
		}
	});
});

describe("collectScreenshots", () => {
	let dir;
	let head;
	let base;
	/** A stand-in for Chrome: writes the page's HTML as the "PNG", so equal pages give equal bytes. */
	const exec = async (chrome, args) => {
		const out = args.find((arg) => arg.startsWith("--screenshot=")).slice("--screenshot=".length);
		const response = await fetch(args.at(-1));
		if (!response.ok) throw new Error(`HTTP ${response.status}`);
		writeFileSync(out, await response.text());
	};
	const env = { CHROME_PATH: process.execPath };
	const screenshots = { patterns: ["frames/**/index.html"], root: "site" };

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "shots-"));
		head = join(dir, "head");
		base = join(dir, "base");
		put(head, { "site/frames/same/index.html": "same", "site/frames/edited/index.html": "new", "site/frames/added/index.html": "added" });
		put(base, { "site/frames/same/index.html": "same", "site/frames/edited/index.html": "old", "site/frames/gone/index.html": "gone" });
	});
	afterEach(() => rmSync(dir, { recursive: true, force: true }));

	const maps = () => {
		const headMap = new Map(["same", "edited", "added"].map((name) => [`site/frames/${name}/index.html`, 1]));
		const baseMap = new Map(["same", "edited", "gone"].map((name) => [`site/frames/${name}/index.html`, 1]));
		return { headMap, baseMap };
	};

	it("renders changed pages on both sides and keeps the ones that look different", async () => {
		const changed = new Set(["site/frames/same/index.html", "site/frames/edited/index.html", "site/frames/added/index.html", "site/frames/gone/index.html"]);
		const info = [];
		const { images, cleanup } = await collectScreenshots({ ...maps(), changed, headRoot: head, baseRoot: base, screenshots, exec, env, core: { info: (m) => info.push(m) } });
		try {
			expect(images.map(({ file, status }) => [file, status])).toEqual([
				["screenshots/frames/added/index.png", "added"],
				["screenshots/frames/edited/index.png", "modified"],
				["screenshots/frames/gone/index.png", "removed"],
			]);
			const edited = images.find(({ status }) => status === "modified");
			expect(edited).toMatchObject({ page: "site/frames/edited/index.html", screenshot: true, headByteSize: 3, baseByteSize: 3 });
			expect(readFileSync(edited.headPath, "utf8")).toBe("new");
			expect(info).toContain("Screenshotted 4 pages; 3 look different.");
		} finally {
			cleanup();
		}
		expect(existsSync(images[0].headPath)).toBe(false);
	});

	it("caps the pages rendered and warns", async () => {
		const warnings = [];
		const changed = new Set(["site/frames/edited/index.html", "site/frames/added/index.html"]);
		const { images, cleanup } = await collectScreenshots({ ...maps(), changed, headRoot: head, baseRoot: base, screenshots: { ...screenshots, limit: 1 }, exec, env, core: { warning: (m) => warnings.push(m) } });
		cleanup();
		expect(images.map(({ file }) => file)).toEqual(["screenshots/frames/added/index.png"]);
		expect(warnings).toEqual(["Screenshotting the first 1 of 2 changed pages; raise screenshot-limit to render more."]);
	});

	it("leaves out a page whose render failed, and warns", async () => {
		const warnings = [];
		// Head's edited page crashes; base's renders.
		const failing = async (chrome, args) => {
			if ((await (await fetch(args.at(-1))).text()) === "new") throw new Error("crashed");
			return exec(chrome, args);
		};
		const { images, cleanup } = await collectScreenshots({ ...maps(), changed: new Set(["site/frames/edited/index.html"]), headRoot: head, baseRoot: base, screenshots, exec: failing, env, core: { warning: (m) => warnings.push(m) } });
		cleanup();
		expect(images).toEqual([]);
		expect(warnings).toEqual(["1 screenshot failed; those pages are left out of the report."]);
	});

	it("does nothing when off, when nothing matches, or without Chrome", async () => {
		const changed = new Set(["site/frames/edited/index.html"]);
		const none = { ...maps(), headRoot: head, baseRoot: base, exec };
		expect((await collectScreenshots({ ...none, changed, screenshots: { patterns: [] }, env })).images).toEqual([]);
		expect((await collectScreenshots({ ...none, changed, screenshots: { ...screenshots, limit: 0 }, env })).images).toEqual([]);
		expect((await collectScreenshots({ ...none, changed: new Set(), screenshots, env })).images).toEqual([]);
		const warnings = [];
		expect((await collectScreenshots({ ...none, changed, screenshots: { ...screenshots, chrome: "/nope" }, env: {}, platform: "aix", core: { warning: (m) => warnings.push(m) } })).images).toEqual([]);
		expect(warnings[0]).toMatch(/Chrome or Chromium wasn't found/);
	});
});
