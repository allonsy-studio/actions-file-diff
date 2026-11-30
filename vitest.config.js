/**
 * SPDX-License-Identifier: MPL-2.0
 * Copyright 2025 Allons-y Studio
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { defineConfig } from "vitest/config";

const TEXT = /\.css$|\.client\.js$/;
const SUFFIX = ".as-text.js";

/** Loads the report stylesheet and browser script as strings, matching the esbuild text loader. */
const textLoader = {
	name: "text-loader",
	enforce: "pre",
	async resolveId(source, importer, options) {
		if (!TEXT.test(source) || source.endsWith(SUFFIX)) return null;
		const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
		return resolved && resolved.id.split("?")[0] + SUFFIX;
	},
	load(id) {
		if (!id.endsWith(SUFFIX)) return null;
		// Vite can hand back a root-relative id such as `/src/report-page.css`.
		const path = id.slice(0, -SUFFIX.length);
		const file = existsSync(path) ? path : join(import.meta.dirname, path);
		return `export default ${JSON.stringify(readFileSync(file, "utf8"))};`;
	},
};

export default defineConfig({
	plugins: [textLoader],
	test: {
		include: ["test/*.test.js"],
		// Driven by Playwright through `yarn test:browser`.
		exclude: ["test/browser.test.js"],
		clearMocks: true,
		coverage: {
			provider: "v8",
			// The action entry shell (index.js) runs in the self-test workflow.
			include: ["src/changes.js", "src/comment.js", "src/inputs.js", "src/page.js", "src/publish.js", "src/renames.js", "src/render.js", "src/report.js", "src/run.js", "src/utilities.js"],
			reporter: process.env.CI ? ["cobertura", "json", "text-summary"] : ["text", "text-summary"],
			// Per-file ratchet, just under current coverage.
			thresholds: {
				"src/changes.js": { branches: 90, functions: 100, lines: 95, statements: 95 },
				"src/comment.js": { branches: 100, functions: 100, lines: 100, statements: 100 },
				"src/inputs.js": { branches: 100, functions: 100, lines: 100, statements: 100 },
				"src/page.js": { branches: 88, functions: 100, lines: 98, statements: 97 },
				"src/publish.js": { branches: 88, functions: 100, lines: 97, statements: 92 },
				"src/renames.js": { branches: 90, functions: 100, lines: 100, statements: 98 },
				"src/render.js": { branches: 82, functions: 100, lines: 95, statements: 94 },
				"src/report.js": { branches: 82, functions: 95, lines: 98, statements: 96 },
				"src/run.js": { branches: 78, functions: 100, lines: 98, statements: 98 },
				"src/utilities.js": { branches: 80, functions: 95, lines: 98, statements: 96 },
			},
		},
	},
});
