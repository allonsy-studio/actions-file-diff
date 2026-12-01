# AGENTS.md

Follow the studio rules in [AGENTS.md](https://github.com/allonsy-studio/.github/blob/main/AGENTS.md) and the [repository standards](https://github.com/allonsy-studio/.github/blob/main/docs/repository-standards.md). This file covers only what is specific to this repository.

`@allons-y/actions-file-diff` is a GitHub Action that compares built files between a pull request's base and head, posts a size table as a sticky comment, and publishes a visual diff (job summary or an HTML page on a report branch).

## Stack

- Plain JavaScript, ESM (`"type": "module"`), no TypeScript
- Node 24 or later; `.nvmrc` is 26
- esbuild bundles `src/index.js` into `dist/index.js`, which `action.yml` runs
- Vitest for unit tests, Playwright for the report page
- `opx lint` for JS, JSON, Markdown, and license headers
- Yarn 4 through Corepack

## Commands

| Command              | What it does                                                        |
| -------------------- | ------------------------------------------------------------------- |
| `yarn lint`          | Lint and check license headers                                      |
| `yarn format`        | Apply lint fixes                                                    |
| `yarn build`         | Bundle `src/` into `dist/index.js`                                  |
| `yarn test`          | Run the Vitest suite                                                |
| `yarn coverage`      | Run the suite with the per-file thresholds in `vitest.config.js`    |
| `yarn test:browser`  | Drive the rendered report page in Chrome (`CHROME_PATH` overrides)  |
| `yarn preview`       | Render the report page from `scripts/preview-fixture.js` into `preview/` |
| `yarn changeset`     | Record a change for the next release                                |

## Layout

| Path                         | Role                                                                    |
| ---------------------------- | ----------------------------------------------------------------------- |
| `src/index.js`               | Action entry: wires `@actions/core` and `@actions/github` into `run`    |
| `src/run.js`                 | The whole run: read inputs, measure files, compare, comment, publish    |
| `src/inputs.js`              | Reads and validates `action.yml` inputs                                 |
| `src/utilities.js`           | File globbing and sizes                                                 |
| `src/report.js`              | Groups files by package and builds the size table                       |
| `src/changes.js`             | Line diffs (through `git diff`) and changed images                      |
| `src/render.js`              | Markdown for the comment and job summary                                |
| `src/page.js`                | HTML report page; inlines `report-page.css` and `report-page.client.js` |
| `src/publish.js`             | Commits the report page to the report branch                            |
| `src/comment.js`             | Creates or updates the sticky comment                                   |
| `test/`                      | One `<module>.test.js` per `src/` module, plus `fake-github.js`         |
| `scripts/`                   | Build, preview, and fixture scripts                                     |
| `dist/index.js`              | Build output, ignored; the release commits it onto the release tag only |

## Testing

- Put each test in `test/<module>.test.js` and import from `../src/<module>.js`.
- Import test functions from `vitest`.
- Use `test/fake-github.js` for GitHub API calls. No test reaches the network.
- Use a temporary directory from `os.tmpdir()` for file trees, and remove it in `afterEach`.
- Keep each file at or above its threshold in `vitest.config.js`. Raise a threshold when coverage rises.

## Source conventions

- Start every file under `src/`, `test/`, and `scripts/` with the block in `.license-header.js`. `yarn lint` enforces it.
- Log through `@actions/core`, and fail with `core.setFailed`. Never use `console` or `process.exit` in `src/`.
- Never commit `dist/`. `opx release publish` commits it onto the release tag.
- Document every new input or output in `action.yml` and the README inputs table in the same pull request.
- Add a changeset for any change a workflow author would notice.

## Commits and attribution

- Use Conventional Commits for commit and pull request titles.
- Fill in `.github/PULL_REQUEST_TEMPLATE.md`.
- Add no AI attribution: no `Co-Authored-By` trailer, no "Generated with" footer, no session links.
- Squash a pull request's commits into one when it is ready for review.
