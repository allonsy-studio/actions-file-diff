---
"@allons-y/actions-file-diff": minor
---

Add rendered screenshots, and move the report location to its own input.

- `visual-diff` now turns screenshots on or off (`"true"` or `"false"`, default `"false"`). When on, the action renders the pages listed in `screenshots` with headless Chrome on both branches and adds the ones that look different to the report's Visual tab.
- New `report` input (`auto`, `summary` or `branch`, default `auto`) picks where the report goes. The report is always written.
- Breaking: move `visual-diff: auto`, `summary` or `branch` to `report`. `visual-diff: none` is gone. The old values fail with a message that names the new input.
