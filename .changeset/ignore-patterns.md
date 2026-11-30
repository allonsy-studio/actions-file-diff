---
"@allons-y/actions-file-diff": minor
---

New `ignore-patterns` input: regular expressions for text that changes on every build, such as random IDs or inline source maps. Matches are replaced on both sides before text files are compared and diffed, so a file that differs only in matches is reported as unchanged.
