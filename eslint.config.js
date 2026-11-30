import js from "@allons-y/opx-lint-js/eslint.config.js";
import json from "@allons-y/opx-lint-json/eslint.config.js";
import md from "@allons-y/opx-lint-md/eslint.config.js";
import licenseHeader from "eslint-plugin-license-header";
import globals from "globals";

import header from "./.license-header.js";

export default [
	...js,
	...json,
	...md,
	{ ignores: ["dist/**", "coverage/**", "preview/**", ".changeset/**", "CHANGELOG.md"] },
	{
		files: ["src/**/*.js", "test/**/*.js", "scripts/**/*.js"],
		plugins: { "license-header": licenseHeader },
		rules: { "license-header/header": ["error", header] },
	},
	{
		// Logs go through @actions/core and failures through core.setFailed.
		files: ["src/**/*.js"],
		rules: { "no-console": "error", "no-process-exit": "error" },
	},
	{
		// Inlined into the published report page; runs in the browser.
		files: ["src/*.client.js"],
		languageOptions: { sourceType: "script", globals: globals.browser },
	},
	{
		// Playwright tests pass functions to the page, so they use browser globals as well as Node's.
		files: ["test/browser.test.js"],
		languageOptions: { globals: { ...globals.node, ...globals.browser } },
	},
];
