---
name: no-comments
description: Use before writing or editing code, before committing or pushing, and during every code review. Enforces the user's near-total ban on code comments.
---

# No comments

The user is allergic to code comments and considers them a toxic parasite in codebases. Default to zero comments. Code must be self-evident through names, types, structure and tests. If a comment seems needed to explain what the code does, rewrite the code instead.

## Run it

Run this skill in three places:

1. **Before writing or editing code:** write self-explanatory code up front; do not add comments.
2. **Before commit and push:** inspect the full diff and delete every comment that is not allowed. Do not push until the diff is comment-clean.
3. **In every code review:** review the changed lines for disallowed comments and list each one as a finding to remove before merge.

## Allowed comments

Keep or add a comment only for:

- `TODO` or `FIXME` markers for future work.
- `HACK: <constraint>`, one line, for either of:
  - a hack or janky decision that cannot be avoided yet,
  - abnormal or surprising behavior from external or third-party APIs, modules, platforms or protocols, such as upstream bugs, undocumented quirks or required workarounds. Name the external source.

Tool directives are not comments. Leave compiler and linter directives, generated-file markers and schema directives such as varlock `# @...` untouched.

## Remove on sight

Delete comments that:

- narrate what the code does or restate names,
- justify design decisions or tradeoffs,
- record bugs or prior iterations,
- describe what the code used to do or how it changed,
- list alternatives considered,
- act as section banners, changelogs or essays.

If deleting a comment leaves the code unclear, rename, extract or restructure until it is clear without it. No internal behavior should need a comment.

Every comment that is not a tool directive must carry one of these markers. Treat any other comment as a defect.

A repo hook may enforce the markers. Passing it does not prove a `HACK` reason is real; review still judges that.
