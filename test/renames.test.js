/**
 * SPDX-License-Identifier: MPL-2.0
 * Copyright 2025 Allons-y Studio
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { compileNamePatterns, matchRenames, normalizeName, similarity } from "../src/renames.js";

/** Writes files under a root: { "a/b.js": "content" } and returns their sizes. */
const tree = (root, files) => {
	const map = new Map();
	Object.entries(files).forEach(([path, content]) => {
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), content);
		map.set(path, Buffer.byteLength(content));
	});
	return map;
};

/** Lines of distinct text, so similarity reflects how many are shared. */
const lines = (from, to, prefix = "rule") => Array.from({ length: to - from }, (_, i) => `.${prefix}-${from + i} { color: red; }\n`).join("");

describe("compileNamePatterns / normalizeName", () => {
	it("compiles non-empty lines into global patterns", () => {
		expect(compileNamePatterns([" -[a-z0-9]{6}(?=\\.) ", "", undefined]).map(String)).toEqual(["/-[a-z0-9]{6}(?=\\.)/g"]);
		expect(compileNamePatterns()).toEqual([]);
	});

	it("names the line that isn't a valid pattern", () => {
		expect(() => compileNamePatterns(["ok", "(["])).toThrow(/Invalid normalize-names pattern "\(\["/);
	});

	it("replaces every match with a placeholder", () => {
		const patterns = compileNamePatterns(["-[A-Za-z0-9]{6}(?=\\.)"]);
		expect(normalizeName("assets/index-BxK3a9.js", patterns)).toBe("assets/index[hash].js");
		expect(normalizeName("assets/a-111111.b-222222.js", patterns)).toBe("assets/a[hash].b[hash].js");
		expect(normalizeName("assets/index.js", patterns)).toBe("assets/index.js");
	});
});

describe("similarity", () => {
	it("scores shared bytes over the larger file", () => {
		expect(similarity(Buffer.from(""), Buffer.from(""))).toBe(100);
		expect(similarity(Buffer.from(lines(0, 10)), Buffer.from(lines(0, 10)))).toBe(100);
		expect(similarity(Buffer.from(lines(0, 10)), Buffer.from(lines(0, 5)))).toBe(50);
		expect(similarity(Buffer.from(lines(0, 10)), Buffer.from(lines(10, 20)))).toBeLessThan(10);
	});

	it("splits long lines so minified files still score", () => {
		const minified = lines(0, 20).replaceAll("\n", "");
		const edited = minified.replace(".rule-0 {", ".rule-0 { margin: 0;");
		expect(similarity(Buffer.from(minified), Buffer.from(edited))).toBeGreaterThan(80);
	});
});

describe("matchRenames", () => {
	let dir;
	let head;
	let base;
	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "renames-"));
		head = join(dir, "head");
		base = join(dir, "base");
	});
	afterEach(() => rmSync(dir, { recursive: true, force: true }));

	const match = (headFiles, baseFiles, options = {}) => matchRenames({ headMap: tree(head, headFiles), baseMap: tree(base, baseFiles), headRoot: head, baseRoot: base, ...options });

	it("pairs files whose names match after normalizing, and keys the base size by the head path", () => {
		const { baseMap, renames } = match({ "dist/index-Q7pL2m.js": "new", "dist/keep.js": "x" }, { "dist/index-BxK3a9.js": "older", "dist/keep.js": "x" }, { normalizeNames: compileNamePatterns(["-[A-Za-z0-9]{6}(?=\\.)"]), threshold: 0 });
		expect([...renames]).toEqual([["dist/index-Q7pL2m.js", "dist/index-BxK3a9.js"]]);
		expect([...baseMap]).toEqual([
			["dist/keep.js", 1],
			["dist/index-Q7pL2m.js", 5],
		]);
	});

	it("leaves a normalized name alone when it isn't one file on each side", () => {
		const { renames } = match({ "a-111111.js": "1", "a-222222.js": "2" }, { "a-333333.js": "3" }, { normalizeNames: compileNamePatterns(["-\\d{6}"]), threshold: 0 });
		expect(renames.size).toBe(0);
	});

	it("pairs bare-hash names by content, best match first, within an extension", () => {
		const { renames } = match({ "bundle/NEW1.css": `${lines(0, 10)}.added {}\n`, "bundle/NEW2.css": lines(20, 30), "bundle/NEW3.js": lines(0, 10) }, { "bundle/OLD1.css": lines(0, 10), "bundle/OLD2.css": lines(20, 29), "bundle/OLD3.css": lines(50, 60) });
		expect([...renames].sort()).toEqual([
			["bundle/NEW1.css", "bundle/OLD1.css"],
			["bundle/NEW2.css", "bundle/OLD2.css"],
		]);
	});

	it("skips pairs under the threshold, and turns off at 0", () => {
		expect(match({ "b/new.css": lines(0, 10) }, { "b/old.css": lines(0, 4) + lines(40, 46) }).renames.size).toBe(0);
		expect(match({ "b/new.css": lines(0, 10) }, { "b/old.css": lines(0, 10) }, { threshold: 0 }).renames.size).toBe(0);
	});

	it("pairs binary files only when identical", () => {
		const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]);
		expect([...match({ "img/b.png": png }, { "img/a.png": png }).renames]).toEqual([["img/b.png", "img/a.png"]]);
		expect(match({ "img/b.png": Buffer.from([0, 9, 9]) }, { "img/a.png": png }).renames.size).toBe(0);
	});

	it("skips extensions with too many candidates and files over the size limit", () => {
		expect(match({ "a.css": lines(0, 10) }, { "b.css": lines(0, 10) }, { maxCandidates: 0 }).renames.size).toBe(0);
		expect(match({ "a.css": lines(0, 10) }, { "b.css": lines(0, 10) }, { maxSize: 10 }).renames.size).toBe(0);
	});

	it("stops comparing when the time budget runs out, keeping pairs already scored", () => {
		let t = 0;
		const now = () => (t += 10);
		const { renames, timedOut } = match({ "a/new1.css": lines(0, 10), "a/new2.css": lines(20, 30) }, { "a/old1.css": lines(0, 10), "a/old2.css": lines(20, 30) }, { timeBudget: 15, now });
		expect(timedOut).toBe(true);
		expect([...renames]).toEqual([["a/new1.css", "a/old1.css"]]);
		expect(match({ "a.css": lines(0, 10) }, { "b.css": lines(0, 10) }).timedOut).toBe(false);
	});

	it("skips files it can't read", () => {
		const headMap = tree(head, { "a.css": lines(0, 10) });
		const baseMap = new Map([["gone.css", 100]]);
		expect(matchRenames({ headMap, baseMap, headRoot: head, baseRoot: base }).renames.size).toBe(0);
	});

	it("returns the base map unchanged when nothing pairs", () => {
		const baseMap = tree(base, { "same.js": "x" });
		const result = matchRenames({ headMap: tree(head, { "same.js": "x" }), baseMap, headRoot: head, baseRoot: base });
		expect(result.baseMap).toBe(baseMap);
	});
});
