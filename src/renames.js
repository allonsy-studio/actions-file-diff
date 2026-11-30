/*!
 * Copyright 2025 Allons-Y. All rights reserved.
 *
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at <http://www.apache.org/licenses/LICENSE-2.0>
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { isBinary } from "./changes.js";
import { baseExtension } from "./report.js";

/** Default minimum similarity (percent) for pairing renamed files, as in git. */
export const DEFAULT_RENAME_THRESHOLD = 50;

/** Most unmatched files per side and extension compared for similarity. */
export const MAX_RENAME_CANDIDATES = 200;

/** Largest file (bytes) compared for similarity. */
export const MAX_RENAME_SIZE = 1024 * 1024;

/** Total time (ms) spent comparing contents before similarity matching stops. */
export const RENAME_TIME_BUDGET = 30_000;

/** Text that replaces each `normalize-names` match. */
const PLACEHOLDER = "[hash]";

/** Longest chunk (bytes) compared for similarity, as in git. */
const CHUNK = 64;

/** Chunk boundaries: after a newline or a closing brace, so minified files still align after an edit. */
const BOUNDARY = /(?<=[\n}])/;

/**
 * Compiles `normalize-names` lines into global regular expressions.
 * @param {string[]} lines
 * @returns {RegExp[]}
 * @throws {Error} Naming the first line that is not a valid pattern.
 */
export function compileNamePatterns(lines = []) {
	return lines
		.map((line) => String(line ?? "").trim())
		.filter(Boolean)
		.map((line) => {
			try {
				return new RegExp(line, "g");
			} catch (error) {
				throw new Error(`Invalid normalize-names pattern "${line}": ${error.message}`, { cause: error });
			}
		});
}

/**
 * A path with every pattern match replaced by `[hash]`.
 * @param {string} path
 * @param {RegExp[]} patterns
 * @returns {string}
 */
export function normalizeName(path, patterns) {
	return patterns.reduce((name, pattern) => name.replace(pattern, PLACEHOLDER), path);
}

/**
 * Splits content into chunks of at most 64 bytes, ending at a delimiter where
 * possible, and counts each.
 * @param {Buffer} content
 * @returns {Map<string, number>}
 */
function chunkCounts(content) {
	const counts = new Map();
	content
		.toString("latin1")
		.split(BOUNDARY)
		.forEach((piece) => {
			for (let i = 0; i < piece.length; i += CHUNK) {
				const chunk = piece.slice(i, i + CHUNK);
				counts.set(chunk, (counts.get(chunk) ?? 0) + 1);
			}
		});
	return counts;
}

/**
 * Similarity of two contents, 0–100: bytes in shared chunks over the larger
 * size, as git scores renames.
 * @param {Buffer} a
 * @param {Buffer} b
 * @returns {number}
 */
export function similarity(a, b) {
	return chunkSimilarity(a.length, chunkCounts(a), b.length, chunkCounts(b));
}

/**
 * Similarity from precomputed chunk counts.
 * @param {number} sizeA
 * @param {Map<string, number>} countsA
 * @param {number} sizeB
 * @param {Map<string, number>} countsB
 * @returns {number}
 */
function chunkSimilarity(sizeA, countsA, sizeB, countsB) {
	const larger = Math.max(sizeA, sizeB);
	if (larger === 0) return 100;
	const [small, big] = countsA.size <= countsB.size ? [countsA, countsB] : [countsB, countsA];
	let shared = 0;
	small.forEach((count, chunk) => {
		shared += Math.min(count, big.get(chunk) ?? 0) * chunk.length;
	});
	return Math.floor((shared / larger) * 100);
}

/**
 * Groups paths by a key.
 * @param {string[]} paths
 * @param {(path: string) => string} key
 * @returns {Map<string, string[]>}
 */
function groupBy(paths, key) {
	const groups = new Map();
	paths.forEach((path) => {
		const k = key(path);
		groups.set(k, [...(groups.get(k) ?? []), path]);
	});
	return groups;
}

/**
 * Pairs files that are only on base with files that are only on head: first
 * by normalized name (one of each per name), then by content similarity
 * within an extension. Binary files pair only on identical content.
 * @param {object} options
 * @param {Map<string, number>} options.headMap Relative path → size on head.
 * @param {Map<string, number>} options.baseMap Relative path → size on base.
 * @param {string} options.headRoot
 * @param {string} options.baseRoot
 * @param {RegExp[]} [options.normalizeNames]
 * @param {number} [options.threshold] Minimum similarity percent; 0 turns similarity off.
 * @param {number} [options.maxCandidates] Most files per side and extension compared.
 * @param {number} [options.maxSize] Largest file (bytes) compared.
 * @param {number} [options.timeBudget] Total comparison time (ms); pairs scored before it runs out still pair.
 * @param {() => number} [options.now] Clock in ms.
 * @returns {{ baseMap: Map<string, number>, renames: Map<string, string>, timedOut: boolean }} `baseMap` keyed by head path for paired files; `renames` maps head path → base path; `timedOut` when the budget ran out.
 */
export function matchRenames({ headMap, baseMap, headRoot, baseRoot, normalizeNames = [], threshold = DEFAULT_RENAME_THRESHOLD, maxCandidates = MAX_RENAME_CANDIDATES, maxSize = MAX_RENAME_SIZE, timeBudget = RENAME_TIME_BUDGET, now = Date.now }) {
	const renames = new Map();
	const deadline = now() + timeBudget;
	let timedOut = false;
	const onlyHead = new Set([...headMap.keys()].filter((path) => !baseMap.has(path)));
	const onlyBase = new Set([...baseMap.keys()].filter((path) => !headMap.has(path)));
	const pair = (head, base) => {
		renames.set(head, base);
		onlyHead.delete(head);
		onlyBase.delete(base);
	};

	if (normalizeNames.length > 0) {
		const heads = groupBy([...onlyHead], (path) => normalizeName(path, normalizeNames));
		groupBy([...onlyBase], (path) => normalizeName(path, normalizeNames)).forEach((bases, name) => {
			const matches = heads.get(name);
			if (bases.length === 1 && matches?.length === 1 && name !== bases[0]) pair(matches[0], bases[0]);
		});
	}

	if (threshold > 0 && onlyHead.size > 0 && onlyBase.size > 0) {
		const heads = groupBy([...onlyHead], baseExtension);
		groupBy([...onlyBase], baseExtension).forEach((bases, ext) => {
			const candidates = heads.get(ext) ?? [];
			if (timedOut || candidates.length === 0 || bases.length > maxCandidates || candidates.length > maxCandidates) return;

			const read = (root, map) => (path) => {
				if (map.get(path) > maxSize) return undefined;
				try {
					return readFileSync(join(root, path));
				} catch {
					return undefined;
				}
			};
			const baseContent = new Map(bases.map((path) => [path, read(baseRoot, baseMap)(path)]));
			const headContent = new Map(candidates.map((path) => [path, read(headRoot, headMap)(path)]));

			// Chunk each text file once; binaries compare by content.
			const counts = new Map([...baseContent.values(), ...headContent.values()].filter((content) => content && !isBinary(content)).map((content) => [content, chunkCounts(content)]));

			const scores = [];
			baseContent.forEach((b, base) => {
				if (!b || timedOut) return;
				if (now() > deadline) {
					timedOut = true;
					return;
				}
				headContent.forEach((h, head) => {
					if (!h) return;
					// Shared bytes can't exceed the smaller file, so skip pairs whose sizes rule out the threshold.
					if (Math.min(b.length, h.length) * 100 < threshold * Math.max(b.length, h.length)) return;
					const score = counts.has(b) && counts.has(h) ? chunkSimilarity(b.length, counts.get(b), h.length, counts.get(h)) : b.equals(h) ? 100 : 0;
					if (score >= threshold) scores.push({ base, head, score });
				});
			});

			// Best pairs first; ties keep path order so results are stable.
			scores.sort((x, y) => y.score - x.score || x.base.localeCompare(y.base) || x.head.localeCompare(y.head));
			scores.forEach(({ base, head }) => {
				if (onlyBase.has(base) && onlyHead.has(head)) pair(head, base);
			});
		});
	}

	if (renames.size === 0) return { baseMap, renames, timedOut };
	const remapped = new Map(baseMap);
	renames.forEach((base, head) => {
		remapped.delete(base);
		remapped.set(head, baseMap.get(base));
	});
	return { baseMap: remapped, renames, timedOut };
}
