---
"@allons-y/actions-file-diff": minor
---

Match renamed and content-hashed files between base and head, so an edited bundle with a new hashed name reports as one modified file, with its size change and line diff, instead of one removed and one added. New `normalize-names` input (regexes for the changing parts of filenames) and `rename-threshold` input (minimum content similarity, default `50`; `0` turns it off).
