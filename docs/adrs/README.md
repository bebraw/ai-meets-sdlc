# ADRs

This directory stores Architecture Decision Records for decisions that are
significant enough to shape future work in the repository.

Add or update an ADR when a change establishes a lasting technical constraint,
selects between credible architectural alternatives, accepts a meaningful
trade-off, or replaces, narrows, or broadens an earlier decision. Skip ADRs for
small, reversible, or purely tactical choices.

ADRs are grouped by lifecycle status:

- `proposed/` stores draft ADRs and the reusable ADR template.
- `accepted/` stores approved ADRs whose decisions are not fully implemented.
- `implemented/` stores decisions reflected in the repository. Superseded
  records stay there as historical decisions.

## Proposed ADRs

| ADR                                                       | Status   | Summary                                                                   |
| --------------------------------------------------------- | -------- | ------------------------------------------------------------------------- |
| [ADR-000](./proposed/ADR-000-template.yaml)               | Proposed | Template for drafting future ADRs.                                        |
| [ADR-018](./proposed/ADR-018-event-ticket-inventory.yaml) | Proposed | Manage Exchange capacity and six admission types.                         |
| [ADR-019](./proposed/ADR-019-ticket-assignment.yaml)      | Proposed | Let buyers and sponsors assign and transfer seats.                        |
| [ADR-020](./proposed/ADR-020-stripe-checkout.yaml)        | Proposed | Collect VAT-inclusive payments and reconcile refunds.                     |
| [ADR-021](./proposed/ADR-021-registration-privacy.yaml)   | Proposed | Configure registration questions and protect imported and sensitive data. |
| [ADR-022](./proposed/ADR-022-assisted-resale.yaml)        | Proposed | Replace sold-out paid seats through a first-come waiting list.            |

## Accepted ADRs

No accepted-only ADRs are currently pending implementation.

## Implemented ADRs

| ADR                                                                                                | Status      | Summary                                                                                                          |
| -------------------------------------------------------------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------- |
| [ADR-001](./implemented/ADR-001-use-a-moderated-self-service-workspace-for-speakers.yaml)          | Implemented | Give speakers a moderated workspace while keeping immutable identity and assignment fields.                      |
| [ADR-002](./implemented/ADR-002-provide-promotion-assets-and-staged-video-submissions.yaml)        | Implemented | Give speakers stable promotion assets and privately moderated Stream video uploads.                              |
| [ADR-003](./implemented/ADR-003-keep-speaker-contacts-private-and-use-transactional-email.yaml)    | Implemented | Keep encrypted speaker contacts in D1 and scope application email to event communication.                        |
| [ADR-004](./implemented/ADR-004-render-social-graphics-on-demand-at-the-edge.yaml)                 | Implemented | Render and cache content-addressed social graphics with Browser Rendering and R2.                                |
| [ADR-005](./implemented/ADR-005-keep-google-workspace-for-inbound-email.yaml)                      | Implemented | Keep Google Workspace for replies while Cloudflare sends transactional application messages.                     |
| [ADR-006](./implemented/ADR-006-use-speaker-initiated-magic-link-access.yaml)                      | Implemented | Let mapped speakers request short-lived, single-use magic links.                                                 |
| [ADR-007](./implemented/ADR-007-allow-organizer-authored-speaker-revisions.yaml)                   | Implemented | Let organizers prefill or approve speaker content through the shared revision workflow.                          |
| [ADR-008](./implemented/ADR-008-use-d1-as-the-canonical-store-for-mutable-speaker-content.yaml)    | Implemented | Publish mutable speaker content from versioned D1 records while Git retains event structure.                     |
| [ADR-009](./implemented/ADR-009-send-daily-speaker-review-digests-with-scoped-approval-links.yaml) | Implemented | Send daily review digests with expiring approval links and explicit confirmation.                                |
| [ADR-010](./implemented/ADR-010-auto-approve-speaker-changes.yaml)                                 | Implemented | Auto-approve new speaker edits and validated media while retaining drafts and revision history.                  |
| [ADR-011](./implemented/ADR-011-manage-organizers-and-validated-badge-printing.yaml)               | Implemented | Manage the public organizer roster and privately persist badge lists with measured print preflight.              |
| [ADR-012](./implemented/ADR-012-integrate-event-qa-with-revocable-staff-links.yaml)                | Implemented | Integrate persistent Q&A rooms with moderated questions and reusable, revocable staff access.                    |
| [ADR-013](./implemented/ADR-013-manage-attendees-with-scoped-registration-access.yaml)             | Implemented | Manage imported attendees and badge sources with atomic arrival tracking and revocable registration staff links. |
| [ADR-014](./implemented/ADR-014-separate-event-administration-from-shared-tools.yaml)              | Implemented | Separate event databases, workspaces and lifecycle work from shared SDLCAI news administration.                  |
| [ADR-015](./implemented/ADR-015-extract-a-portable-event-toolkit.yaml)                             | Implemented | Package 19 organizer workflows for the browser, MCP and JavaScript, with SQLite as the reference store.          |
| [ADR-016](./implemented/ADR-016-store-published-talk-order-in-d1.yaml)                             | Implemented | Store the published talk order in D1.                                                                            |
| [ADR-017](./implemented/ADR-017-validate-architecture-decisions.yaml)                              | Implemented | Validate standalone YAML decisions and their relationships.                                                      |

## Creating a new ADR

1. Copy [the template](./proposed/ADR-000-template.yaml) to `proposed/ADR-NNN-short-title.yaml`. Use the next unused number in the filename and `id`.
2. Describe the problem, decision and rationale. Identify related records and explain which clauses change. Follow the [record contract](../../specs/adr-rules/spec.md).
3. Run `node scripts/adr-rules.mjs --check-draft <path>` and update this index.
4. After approval, set the date and move the record to `accepted/`. Move it to `implemented/` when the work lands. Update the status and links on each move.
5. Run `npm run adr:check`. Use `node scripts/adr-rules.mjs --related ADR-013` to check relationships.
