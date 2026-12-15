---
concepts:
  attendee-roster:
    label: Attendee roster
    aliases: [registration list]
    definition: The event-specific list used by organizers and registration staff to identify attendees.
---

# Architecture decisions

Follow [ADR-017](../../docs/adrs/implemented/ADR-017-validate-architecture-decisions.yaml).
The [index](../../docs/adrs/README.md) lists the lifecycle directories.
Each file follows the [record schema](record.schema.json). Its `id` matches
the number in `ADR-NNN-short-title.yaml`. Use `adrSchema: 1`, a title, status,
context and decision. Include a date (`YYYY-MM-DD`) after approval. Keep
superseded records in `implemented/`. A partial replacement retains the
applicable status. Reference other records by ID in `amends`, `amendedBy`,
`supersedes`, `supersededBy`, `partiallySupersedes` or `partiallySupersededBy`.
The reader follows links in both directions. State which clauses still apply.

## Writing and review

Use the explanatory style of [Simplified Technical English](https://github.com/danyuchn/asd-ste100-skill).
Name the actor. State one main idea per sentence. Put each condition next to
the action it limits. Use consistent terms. Explain the problem, choice and
reason. Add alternatives, consequences or named `extraSections` as needed.
Prose supports Markdown. Resolve links from the record's directory.
Preserve historical wording when a rewrite could change the scope, evidence,
exceptions, command, measurement or distinction between “may” and “must.”

`npm run adr:check` validates the log. `npm run adr:test` runs the portable
tool tests. Use `node scripts/adr-rules.mjs` with:

- `--check-draft <path>` to validate a proposal and compare any policy changes.
- `--related ADR-013` to see direct amendments and replacements.
- `--term "attendee roster"` to find definitions and mentions, including
  rejected alternatives. Specs may define [concepts](concepts.schema.json)
  in YAML frontmatter. Keep each label and alias unique across specs.
- `--history <rule-id>` or `--evidence <path>` to trace a modeled policy or
  its cited tests. These commands do not infer rules from ordinary prose.

## Optional project rules

Define stable question IDs and answer choices in `docs/adrs/project-rules.yaml`
using the [vocabulary schema](project-rules.schema.json). Use a new ID when
an answer changes meaning. In a record's `rules`, supply the rule ID,
`answers`, and repository-relative `evidence` test paths. Cite the previous
ADR with `replaces` for later revisions. The current revision must answer
every question. Review the tests to confirm the implementation matches.
When introducing the first policy, put `<!-- adr-rules:start -->` and
`<!-- adr-rules:end -->` on separate lines in the index. Run
`node scripts/adr-rules.mjs --write-index` and review the generated section.
