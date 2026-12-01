/**
 * SPDX-License-Identifier: MPL-2.0
 * Copyright 2025 Allons-y Studio
 */

import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join, matchesGlob, normalize, sep } from "node:path";
import { promisify } from "node:util";

import { mapLimit } from "./utilities.js";

const execFileAsync = promisify(execFile);

/** Default number of pages rendered on each side. */
export const DEFAULT_SCREENSHOT_LIMIT = 30;

/** Default browser window, as `<width>x<height>`. */
export const DEFAULT_SCREENSHOT_VIEWPORT = "1280x800";

/** Time (ms) one screenshot may take before Chrome is killed. */
const SCREENSHOT_TIMEOUT = 30_000;

/** Concurrent Chrome processes. */
const SCREENSHOT_CONCURRENCY = 4;

/** Where Chrome or Chromium is usually installed, checked in order. */
const CHROME_CANDIDATES = {
	linux: ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"],
	darwin: ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium"],
	win32: ["C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe"],
};

/** Content types the static server sends, by extension. */
const CONTENT_TYPES = {
	".html": "text/html; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".mjs": "text/javascript; charset=utf-8",
	".json": "application/json",
	".svg": "image/svg+xml",
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".gif": "image/gif",
	".webp": "image/webp",
	".avif": "image/avif",
	".ico": "image/x-icon",
	".woff": "font/woff",
	".woff2": "font/woff2",
	".ttf": "font/ttf",
	".otf": "font/otf",
};

/**
 * @typedef {object} ScreenshotOptions
 * @property {string[]} patterns Globs, relative to `root`, for the pages to render. Empty turns screenshots off.
 * @property {string} [root] Folder, relative to each tree, that the site is served from.
 * @property {string} [basePath] URL path the site expects to be served at.
 * @property {string} [viewport] Window size as `<width>x<height>`.
 * @property {number} [limit] Most pages rendered on each side.
 * @property {string} [chrome] Chrome or Chromium executable; found on its own when empty.
 */

/**
 * Finds a Chrome or Chromium executable.
 * @param {object} [options]
 * @param {string} [options.chrome] Explicit path, used when it exists.
 * @param {Record<string, string|undefined>} [options.env]
 * @param {string} [options.platform]
 * @param {(path: string) => boolean} [options.exists]
 * @returns {string|undefined}
 */
export function findChrome({ chrome, env = process.env, platform = process.platform, exists = existsSync } = {}) {
	return [chrome, env.CHROME_PATH, ...(CHROME_CANDIDATES[platform] ?? [])].find((path) => path && exists(path));
}

/**
 * Parses `<width>x<height>`.
 * @param {string} viewport
 * @returns {{ width: number, height: number }}
 * @throws {Error} When the value isn't two positive whole numbers.
 */
export function parseViewport(viewport) {
	const match = /^(\d+)x(\d+)$/.exec(String(viewport).trim());
	if (!match || Number(match[1]) < 1 || Number(match[2]) < 1) throw new Error(`Invalid screenshot-viewport "${viewport}"; expected <width>x<height>, such as 1280x800.`);
	return { width: Number(match[1]), height: Number(match[2]) };
}

/**
 * Picks the pages to render: matching pages that changed, or every matching
 * page when a non-HTML file under `root` changed, since a stylesheet or
 * script can change how an unchanged page looks.
 * @param {object} options
 * @param {Map<string, number>} options.headMap
 * @param {Map<string, number>} options.baseMap
 * @param {Set<string>} options.changed Paths that differ by content.
 * @param {string[]} options.patterns
 * @param {string} [options.root]
 * @returns {string[]} Paths relative to the tree, sorted.
 */
export function screenshotPages({ headMap, baseMap, changed, patterns, root = "" }) {
	const prefix = root ? `${root.replace(/\/+$/, "")}/` : "";
	const under = (file) => file.startsWith(prefix);
	const matches = (file) => under(file) && /\.html?$/i.test(file) && patterns.some((pattern) => matchesGlob(file.slice(prefix.length), pattern));
	const pages = [...new Set([...headMap.keys(), ...baseMap.keys()])].filter(matches).sort();
	const assetChanged = [...changed].some((file) => under(file) && !/\.html?$/i.test(file));
	return assetChanged ? pages : pages.filter((file) => changed.has(file));
}

/**
 * Serves a folder over HTTP on a free local port, at `basePath`.
 * @param {string} dir
 * @param {string} [basePath]
 * @returns {Promise<{ url: string, close: () => Promise<void> }>} `url` ends with `basePath`.
 */
export async function serveFolder(dir, basePath = "/") {
	const prefix = `/${basePath.replace(/^\/+|\/+$/g, "")}/`.replace("//", "/");
	const server = createServer((request, response) => {
		const path = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
		if (!path.startsWith(prefix)) return response.writeHead(404).end();
		let file = normalize(join(dir, path.slice(prefix.length)));
		if (file !== dir && !file.startsWith(dir + sep)) return response.writeHead(403).end();
		try {
			if (statSync(file).isDirectory()) file = join(file, "index.html");
			const body = readFileSync(file);
			response.writeHead(200, { "content-type": CONTENT_TYPES[extname(file).toLowerCase()] ?? "application/octet-stream" }).end(body);
		} catch {
			response.writeHead(404).end();
		}
	});
	await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
	return { url: `http://127.0.0.1:${server.address().port}${prefix}`, close: () => new Promise((resolve) => server.close(() => resolve())) };
}

/**
 * Renders one URL to a PNG with headless Chrome.
 * @param {object} options
 * @param {string} options.chrome
 * @param {string} options.url
 * @param {string} options.out PNG path.
 * @param {{ width: number, height: number }} options.viewport
 * @param {Function} [options.exec] `execFile`, promisified; injectable for tests.
 * @returns {Promise<void>}
 */
export async function capture({ chrome, url, out, viewport, exec = execFileAsync }) {
	mkdirSync(dirname(out), { recursive: true });
	await exec(chrome, ["--headless=new", "--disable-gpu", "--no-sandbox", "--hide-scrollbars", "--no-first-run", "--force-color-profile=srgb", "--force-device-scale-factor=1", `--window-size=${viewport.width},${viewport.height}`, "--virtual-time-budget=5000", `--screenshot=${out}`, url], { timeout: SCREENSHOT_TIMEOUT });
	if (!existsSync(out)) throw new Error("Chrome wrote no screenshot");
}

/**
 * Renders the changed pages on head and base and returns the ones that look
 * different, as image changes for the report. PNGs are written to a
 * scratch folder; call `cleanup` once the report is published.
 * @param {object} options
 * @param {Map<string, number>} options.headMap
 * @param {Map<string, number>} options.baseMap
 * @param {Set<string>} options.changed
 * @param {string} options.headRoot
 * @param {string} [options.baseRoot]
 * @param {ScreenshotOptions} options.screenshots
 * @param {Function} [options.exec] Injectable `execFile`, for tests.
 * @param {Record<string, string|undefined>} [options.env]
 * @param {string} [options.platform] Injectable `process.platform`, for tests.
 * @param {{ info?: Function, warning?: Function }} [options.core]
 * @returns {Promise<{ images: object[], cleanup: () => void }>}
 */
export async function collectScreenshots({ headMap, baseMap, changed, headRoot, baseRoot, screenshots, exec, env, platform, core }) {
	const none = { images: [], cleanup: () => {} };
	const { patterns = [], root = "", basePath = "/", viewport = DEFAULT_SCREENSHOT_VIEWPORT, limit = DEFAULT_SCREENSHOT_LIMIT, chrome: chromePath } = screenshots ?? {};
	if (patterns.length === 0 || limit === 0) return none;

	const pages = screenshotPages({ headMap, baseMap, changed, patterns, root });
	if (pages.length === 0) return none;

	const chrome = findChrome({ chrome: chromePath, env, platform });
	if (!chrome) {
		core?.warning?.("Chrome or Chromium wasn't found, so pages are not screenshotted. Set chrome-path, or run on a GitHub-hosted runner, which has Chrome.");
		return none;
	}
	if (pages.length > limit) core?.warning?.(`Screenshotting the first ${limit} of ${pages.length} changed pages; raise screenshot-limit to render more.`);
	const picked = pages.slice(0, limit);
	const size = parseViewport(viewport);
	const scratch = mkdtempSync(join(tmpdir(), "file-diff-shots-"));
	const cleanup = () => rmSync(scratch, { recursive: true, force: true });
	const prefix = root ? `${root.replace(/\/+$/, "")}/` : "";

	const sides = [
		["head", headRoot, headMap],
		["base", baseRoot, baseMap],
	].filter(([, treeRoot]) => treeRoot);
	const servers = await Promise.all(sides.map(([, treeRoot]) => serveFolder(join(treeRoot, root), basePath)));
	/** Page → side → PNG path. */
	const shots = new Map(picked.map((page) => [page, {}]));
	let failed = 0;
	try {
		const jobs = sides.flatMap(([side, , map], index) => picked.filter((page) => map.has(page)).map((page) => ({ side, page, server: servers[index] })));
		await mapLimit(jobs, SCREENSHOT_CONCURRENCY, async ({ side, page, server }) => {
			const rel = page.slice(prefix.length);
			const out = join(scratch, side, rel.replace(/\.html?$/i, ".png"));
			try {
				await capture({ chrome, url: server.url + rel.split("/").map(encodeURIComponent).join("/").replace(/(^|\/)index\.html?$/i, "$1"), out, viewport: size, exec });
				shots.get(page)[side] = out;
			} catch {
				failed++;
			}
		});
	} finally {
		await Promise.all(servers.map((server) => server.close()));
	}
	if (failed > 0) core?.warning?.(`${failed} screenshot${failed === 1 ? "" : "s"} failed; those pages are left out of the report.`);

	const images = [];
	shots.forEach(({ head, base }, page) => {
		// A side whose render failed is left out rather than shown as added or removed.
		if ((headMap.has(page) && !head) || (baseRoot && baseMap.has(page) && !base)) return;
		const headBytes = head ? readFileSync(head) : undefined;
		const baseBytes = base ? readFileSync(base) : undefined;
		if (headBytes && baseBytes && headBytes.equals(baseBytes)) return;
		const status = headBytes && baseBytes ? "modified" : headBytes ? "added" : "removed";
		images.push({ file: `screenshots/${page.slice(prefix.length).replace(/\.html?$/i, ".png")}`, page, screenshot: true, status, headByteSize: headBytes?.length, baseByteSize: baseBytes?.length, headPath: head, basePath: base });
	});
	core?.info?.(`Screenshotted ${picked.length} page${picked.length === 1 ? "" : "s"}; ${images.length} look different.`);
	return { images, cleanup };
}
