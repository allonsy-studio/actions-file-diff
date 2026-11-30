---
"@allons-y/actions-file-diff": minor
---

New default `visual-diff: auto`: publishes the HTML report when GitHub Pages already serves `report-branch` from its root, and writes the job summary otherwise. New `report-path` input: keeps the reports in a folder of a branch that also serves a site, such as `gh-pages`, with normal commits that leave the rest of the branch alone.
