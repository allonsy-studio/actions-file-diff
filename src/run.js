/**
 * SPDX-License-Identifier: MPL-2.0
 * Copyright 2025 Allons-y Studio
 */

import { collectChanges } from "./changes.js";
import { COMMENT_LIMIT, upsertComment } from "./comment.js";
import { readInputs } from "./inputs.js";
import { reportFiles } from "./page.js";
import { pagesServing, publishToBranch, reportDir, reportUrl } from "./publish.js";
import { renderStats, renderSummaryMarkdown, sizeRows, SUMMARY_BUDGET } from "./render.js";
import { collectScreenshots } from "./screenshots.js";
import { matchRenames } from "./renames.js";
import { buildReport, commentMarker } from "./report.js";
import { fetchFilesAndSizes } from "./utilities.js";

/** Room kept in the comment for the marker, header, stats and links around the report. */
const COMMENT_RESERVE = 3000;

/**
 * Link to this workflow run's page, where the job summary is shown.
 * @param {Record<string, string|undefined>} env
 * @returns {string|undefined} Undefined outside a runner.
 */
export function runUrl(env) {
	const { GITHUB_SERVER_URL = "https://github.com", GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT } = env;
	if (!GITHUB_REPOSITORY || !GITHUB_RUN_ID) return undefined;
	const attempt = GITHUB_RUN_ATTEMPT && GITHUB_RUN_ATTEMPT !== "1" ? `/attempts/${GITHUB_RUN_ATTEMPT}` : "";
	return `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}${attempt}`;
}

/**
 * Runs the action.
 * @param {object} deps
 * @param {object} deps.core `@actions/core`, or a stand-in.
 * @param {object} deps.context `@actions/github` context.
 * @param {(token: string) => object} deps.getOctokit
 * @param {Record<string, string|undefined>} [deps.env]
 * @returns {Promise<void>}
 */
export async function run({ core, context, getOctokit, env = process.env }) {
	const inputs = readInputs(core);
	const pullRequest = context.payload.pull_request;
	const dir = [inputs.reportPath, reportDir({ pullNumber: pullRequest?.number, sha: pullRequest?.head?.sha ?? context.sha })].filter(Boolean).join("/");
	const keepHistory = Boolean(inputs.reportPath);

	let client;
	/** One authenticated client, created only when something needs the API. */
	const octokit = () => (client ??= getOctokit(inputs.token));

	// `auto` publishes only where Pages already serves the report branch, so it never creates one.
	let mode = inputs.report;
	let pagesUrl = inputs.pagesUrl;
	if (mode === "auto") {
		const served = await pagesServing({ octokit: octokit(), ...context.repo, branch: inputs.reportBranch });
		mode = served ? "branch" : "summary";
		pagesUrl ||= served ?? "";
		core.info(served ? `GitHub Pages serves ${inputs.reportBranch}; publishing the report there.` : `GitHub Pages doesn't serve ${inputs.reportBranch}; writing the report to the job summary.`);
	}

	// A closed pull request only needs its published report removed.
	if (mode === "branch" && pullRequest && context.payload.action === "closed") {
		const { owner, repo } = context.repo;
		const sha = await publishToBranch({ octokit: octokit(), owner, repo, branch: inputs.reportBranch, dir, files: [], keepHistory, message: `chore: remove file diff report for #${pullRequest.number}` });
		core.info(sha ? `Removed ${dir}/ from ${inputs.reportBranch}.` : `Nothing to remove for ${dir}/ on ${inputs.reportBranch}.`);
		return;
	}

	const [headMap, measuredBase] = await Promise.all([fetchFilesAndSizes(inputs.headPath, inputs.fileGlobPattern, { core, required: true }), fetchFilesAndSizes(inputs.basePath, inputs.fileGlobPattern, { core, required: false })]);
	const hasBase = measuredBase.size > 0;

	// Pair renamed and content-hashed files so they compare as modified, not removed and added.
	const { baseMap, renames, timedOut } = hasBase ? matchRenames({ headMap, baseMap: measuredBase, headRoot: inputs.headPath, baseRoot: inputs.basePath, normalizeNames: inputs.normalizeNames, threshold: inputs.renameThreshold }) : { baseMap: measuredBase, renames: new Map(), timedOut: false };
	if (timedOut) core.warning("Stopped matching renamed files after 30 seconds; some may show as added and removed. Add normalize-names patterns or narrow file-glob-pattern.");
	if (renames.size > 0) core.info(`Matched ${renames.size} renamed file${renames.size === 1 ? "" : "s"} between base and head.`);

	// Content decides what changed, so a same-size edit counts and ignored noise doesn't.
	const changes = await collectChanges({ headMap, baseMap, headRoot: inputs.headPath, baseRoot: inputs.basePath, renames, ignorePatterns: inputs.ignorePatterns, extensions: inputs.extensions, maxDiffSize: inputs.maxDiffSize, maxDiffLines: inputs.maxDiffLines, core });
	// Rendered pages join the changed images, so the compare view shows them too.
	const shots = inputs.screenshots.patterns.length > 0 ? await collectScreenshots({ headMap, baseMap, changed: changes.changed, headRoot: inputs.headPath, baseRoot: hasBase ? inputs.basePath : undefined, screenshots: inputs.screenshots, env, core }) : { images: [], cleanup: () => {} };
	changes.images.push(...shots.images);
	try {
		await report_({ core, context, env, inputs, pullRequest, dir, keepHistory, octokit, mode, pagesUrl, headMap, baseMap, hasBase, changes });
	} finally {
		shots.cleanup();
	}
}

/**
 * Builds and delivers the report: published page, comment, log, job summary and outputs.
 * @param {object} state Everything `run` worked out before reporting.
 * @returns {Promise<void>}
 */
async function report_({ core, context, env, inputs, pullRequest, dir, keepHistory, octokit, mode, pagesUrl, headMap, baseMap, hasBase, changes }) {
	const reportOptions = { headMap, baseMap, hasBase, changed: changes.changed, rootPath: inputs.headPath, buildDir: inputs.buildDir, mainFile: inputs.mainFile, readPackageJson: inputs.readPackageJson, extensions: inputs.extensions, core };
	// The comment lists only changed rows; the log and the job summary list everything.
	const report = buildReport(reportOptions);
	const fullReport = buildReport({ ...reportOptions, full: true });
	const shortened = new Map();
	/** The report (or the full one), shortened to `limit` characters when it would be longer, built once per limit. */
	const reportWithin = (limit, full = false) => {
		const whole = full ? fullReport : report;
		if (whole.text.length <= limit) return whole;
		const key = `${full}:${limit}`;
		if (!shortened.has(key)) shortened.set(key, buildReport({ ...reportOptions, full, maxLength: limit }));
		return shortened.get(key);
	};

	let link;
	let published = false;
	const rows = sizeRows(report.sections);
	const totals = { headTotal: report.headTotal, baseTotal: report.baseTotal };

	if (mode === "branch") {
		try {
			const { owner, repo } = context.repo;
			const where = pullRequest ? `${owner}/${repo}#${pullRequest.number}` : `${owner}/${repo}`;
			const files = reportFiles({ title: inputs.commentHeader.replace(/^#+\s*/, "") || "File metrics", rows, hasBase, changes, totals, context: `${where} @ ${(pullRequest?.head?.sha ?? context.sha ?? "").slice(0, 7)}` });
			await publishToBranch({ octokit: octokit(), owner, repo, branch: inputs.reportBranch, dir, files, keepHistory, message: `chore: file diff report for ${pullRequest ? `#${pullRequest.number}` : dir}` });
			link = await reportUrl({ octokit: octokit(), owner, repo, dir, pagesUrl });
			published = true;
			core.info(`Published the report to ${inputs.reportBranch}/${dir}/ (${link}).`);
		} catch (error) {
			// Fork PRs get a read-only token; fall back to the job summary.
			core.warning(`Unable to publish the report to "${inputs.reportBranch}" (${error.message}). Falling back to the job summary; the token needs contents: write.`);
		}
	}

	// GitHub caps a job summary at 1 MiB, so shorten the size tables first and give the diffs what's left.
	const summaryReport = reportWithin(SUMMARY_BUDGET / 2, true);
	const summaryMarkdown = renderSummaryMarkdown({ rows, hasBase, changes, budget: Math.max(0, SUMMARY_BUDGET - Buffer.byteLength(summaryReport.text)), reportUrl: link });
	link ??= runUrl(env);

	const marker = commentMarker(inputs.commentHeader);
	const stats = renderStats({ stats: changes.stats, imageCount: changes.images.length });
	const commentReport = reportWithin(COMMENT_LIMIT - COMMENT_RESERVE);
	const summaryUrl = env.GITHUB_STEP_SUMMARY ? runUrl(env) : undefined;
	const notes = [commentReport.omitted.files > 0 ? `Some rows were left out to fit GitHub's comment limit.${link ? ` See the [full report](${link}).` : ""}` : "", commentReport.hidden > 0 ? `${commentReport.hidden} unchanged ${commentReport.hidden === 1 ? "file is" : "files are"} hidden.${summaryUrl ? ` See every file in the [job summary](${summaryUrl}).` : ""}` : ""].filter(Boolean);
	const omittedNote = notes.length > 0 ? `<em>${notes.join(" ")}</em>` : "";
	// Link the details only when there are some: the published page, or else the run's job summary.
	const linkLine = !link || (hasBase && !report.hasChanged) ? "" : published ? `📊 [View the report](${link})` : `📝 [Size and line diffs in the job summary](${link})`;
	const commentStats = [stats, linkLine].filter(Boolean).join("<br/>\n");
	const content = [marker, inputs.commentHeader, "", ...(commentStats ? [commentStats, ""] : []), commentReport.text, ...(omittedNote ? ["", omittedNote] : [])].join("\n");

	if (inputs.comment) {
		if (!pullRequest) core.info("Not running on a pull request; skipping the comment.");
		else {
			try {
				const { owner, repo } = context.repo;
				const { action, id } = await upsertComment({ octokit: octokit(), owner, repo, issueNumber: pullRequest.number, marker, content });
				core.info(`${action === "created" ? "Posted" : "Updated"} the pull request comment (${id}).`);
			} catch (error) {
				// Fork PRs get a read-only token. The numbers are still in the log, the summary and the outputs.
				core.warning(`Unable to post the pull request comment (${error.message}). The report is in the job summary; grant pull-requests: write to post it.`);
			}
		}
	}

	core.startGroup(inputs.commentHeader);
	core.info(fullReport.text);
	core.endGroup();

	// The step summary file only exists on a runner; skip silently elsewhere.
	if (env.GITHUB_STEP_SUMMARY) {
		await core.summary.addRaw([inputs.commentHeader, "", ...(stats ? [stats, ""] : []), summaryReport.text, "", summaryMarkdown].join("\n"), true).write();
	}

	core.setOutput("total-size", String(report.headTotal));
	core.setOutput("has-changed", report.hasChanged ? "true" : "false");
	core.setOutput("report-url", link ?? "");
}
