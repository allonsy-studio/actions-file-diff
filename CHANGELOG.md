# @allons-y/actions-file-diff

## 0.5.1

### Patch Changes

- Link the report over https when the Pages API reports an `http://` URL, as it does for a custom domain without "Enforce HTTPS". An explicit `pages-url` is used as given. (📝 [#37](https://github.com/allonsy-studio/actions-file-diff/pull/37))

## 0.5.0

### Minor Changes

- Move the report location to a new `report` input, and remove `visual-diff`. (📝 [#33](https://github.com/allonsy-studio/actions-file-diff/pull/33))

    - `report` (`auto`, `summary` or `branch`, default `auto`) picks where the report goes. The report is always written.
    - Breaking: `visual-diff` is removed. Move `auto`, `summary` or `branch` to `report`, and delete `none`. A workflow that still sets `visual-diff` fails with a message that says what to do.

## 0.4.0

### Minor Changes

- The pull request comment lists only changed files, with a count of the unchanged ones and a link to the job summary, which lists every package and file. The size tables drop the Minified and Gzipped columns when no listed file has a minified or gzipped copy. (📝 [#32](https://github.com/allonsy-studio/actions-file-diff/pull/32))
- New default `visual-diff: auto`: publishes the HTML report when GitHub Pages already serves `report-branch` from its root, and writes the job summary otherwise. New `report-path` input: keeps the reports in a folder of a branch that also serves a site, such as `gh-pages`, with normal commits that leave the rest of the branch alone. (📝 [#30](https://github.com/allonsy-studio/actions-file-diff/pull/30))

## 0.3.1

### Patch Changes

- A file whose content changed but whose size didn't now counts as changed: its package is listed, `has-changed` is `"true"`, and the summary says "No change in total size" instead of "No changes detected". Files that differ only in `ignore-patterns` matches no longer count. Minified copies and source maps are compared by content with `ignore-patterns` too, and compressed copies (`.gz`, `.br`, `.zst`) count as changed only when the file they compress did. (📝 [#28](https://github.com/allonsy-studio/actions-file-diff/pull/28))
- The comment links the job summary as "Size and line diffs in the job summary" when `visual-diff` is `summary`, keeps "View the visual diff" for the published page, and leaves the link out when no files changed. (📝 [#28](https://github.com/allonsy-studio/actions-file-diff/pull/28))

## 0.3.0

### Minor Changes

- New `ignore-patterns` input: regular expressions for text that changes on every build, such as random IDs or inline source maps. Matches are replaced on both sides before text files are compared and diffed, so a file that differs only in matches is reported as unchanged. (📝 [#27](https://github.com/allonsy-studio/actions-file-diff/pull/27))
- Match renamed and content-hashed files between base and head, so an edited bundle with a new hashed name reports as one modified file, with its size change and line diff, instead of one removed and one added. New `normalize-names` input (regexes for the changing parts of filenames) and `rename-threshold` input (minimum content similarity, default `50`; `0` turns it off). (📝 [#24](https://github.com/allonsy-studio/actions-file-diff/pull/24))

### Patch Changes

- The npm package ships only the built action in `dist/`, not a partial copy of `src/`. (📝 [#24](https://github.com/allonsy-studio/actions-file-diff/pull/24))

## 0.2.0

### Minor Changes

- Add a visual diff linked from the pull request comment, with no workflow artifacts. The comment shows changed-file and line stats plus the link, and is shortened to fit GitHub's comment limit. (📝 [#16](https://github.com/allonsy-studio/actions-file-diff/pull/16))

    New `visual-diff` input: `summary` (default) writes a size chart, line diffs and an image list to the job summary; `branch` also publishes an interactive page (overview, code diffs with unified and split layouts, and image compare with side by side, overlay, swipe and difference modes) to `report-branch` for GitHub Pages. Each run keeps that branch at a single commit, and the report is removed when the pull request closes.

    Line diffs use `git diff --no-index`, so `git` must be on the PATH (preinstalled on GitHub-hosted runners). Symbolic links are no longer followed, so a link in a pull request can't pull files from outside the checkout into a report. The sticky comment is now matched by bot author as well as marker, and a failed comment post warns instead of failing the run.

    Also adds `report-branch`, `pages-url`, `max-diff-size` and `max-diff-lines` inputs and a `report-url` output.

## 0.1.0

### Minor Changes

- Fix startup crashes (ESM import of `@actions/core`, `require` inside an ES module, read-only `core.summary`, `new getOctokit`) and correct the report: totals and `has-changed` now share one formula (sum of reported files, using the minified size where one exists), deleted files no longer print `NaN%`, and tables without a base have matching header and row columns. Add the `build-dir`, `main-file` (default `index.js`), `read-package-json` and `extensions` inputs, identify the sticky comment by an HTML marker so multiple instances can coexist, and ship a bundled `dist/index.cjs` entry. ([#4](https://github.com/allonsy-studio/actions-file-diff/pull/4))
