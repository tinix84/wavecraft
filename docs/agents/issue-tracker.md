# Issue tracker: GitHub

Track issues and specs in GitHub Issues for `tinix84/wavecraft`. Use the `gh` CLI.

Before the first write, verify the target with `gh repo view --json nameWithOwner`.
Use `--repo tinix84/wavecraft` when the target is ambiguous.

## Operations

- Create: `gh issue create --title "..." --body-file <path>`.
- Read: `gh issue view <number> --json number,title,body,labels,comments`.
- List: `gh issue list --state open --json number,title,body,labels,comments`.
- Comment: `gh issue comment <number> --body-file <path>`.
- Apply or remove labels: `gh issue edit <number> --add-label "..." --remove-label "..."`.
- Close: post an explanation with `gh issue comment`, then use `gh issue close <number>`.

Use UTF-8 files for multiline issue bodies and comments.
When a skill says to publish to the tracker, create a GitHub issue.
When a skill says to fetch a ticket, read its body, labels, and comments.

## Relationships

Use native GitHub sub-issues and issue dependencies where available.
Check `gh issue create --help` and `gh issue edit --help` before using relationship flags.
If the installed CLI lacks them, use `gh api`:

- Add a child: POST `repos/tinix84/wavecraft/issues/<parent>/sub_issues` with `sub_issue_id=<child-db-id>`.
- Add a blocker: POST `repos/tinix84/wavecraft/issues/<child>/dependencies/blocked_by` with `issue_id=<blocker-db-id>`.
- Get a database ID: `gh api repos/tinix84/wavecraft/issues/<number> --jq .id`.
- Count open blockers: `gh api repos/tinix84/wavecraft/issues/<number> --jq .issue_dependencies_summary.blocked_by`.

Use database IDs, not issue numbers, in those request fields.
If native relationships are unavailable, use `Part of #<parent>` or `Blocked by: #<number>` in the issue body.

## Pull requests as a triage surface

PRs as a request surface: no.

External pull requests are not feature-request intake.

## Wayfinding

Use one map issue labeled `wayfinder:map` and linked child issues.
Use `wayfinder:<type>` labels for research, prototype, grilling, or task tickets.
Create those labels only when using that workflow.
Choose the first open, unassigned child with no open blockers, in map order.
Claim it with `gh issue edit <number> --add-assignee @me`.
Resolve it with an explanatory comment, then close it and update the map.
