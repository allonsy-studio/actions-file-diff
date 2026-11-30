---
"@allons-y/actions-file-diff": patch
---

A file whose content changed but whose size didn't now counts as changed: its package is listed, `has-changed` is `"true"`, and the summary says "No change in total size" instead of "No changes detected". Files that differ only in `ignore-patterns` matches no longer count.
