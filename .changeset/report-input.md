---
"@allons-y/actions-file-diff": minor
---

Move the report location to a new `report` input, and remove `visual-diff`.

- `report` (`auto`, `summary` or `branch`, default `auto`) picks where the report goes. The report is always written.
- Breaking: `visual-diff` is removed. Move `auto`, `summary` or `branch` to `report`, and delete `none`. A workflow that still sets `visual-diff` fails with a message that says what to do.
