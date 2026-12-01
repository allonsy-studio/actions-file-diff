---
"@allons-y/actions-file-diff": minor
---

Add rendered screenshots, and move the report location to its own input.

- New `screenshots` input: globs for built HTML pages. When set, the action renders them with headless Chrome on both branches and adds the ones that look different to the report's Visual tab.
- New `report` input (`auto`, `summary` or `branch`, default `auto`) picks where the report goes. The report is always written.
- Breaking: `visual-diff` is removed. Move `auto`, `summary` or `branch` to `report`, and delete `none`. A workflow that still sets `visual-diff` fails with a message that says what to do.
