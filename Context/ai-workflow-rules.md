# AI Workflow Rules

## Approach

Build this project incrementally using a spec-driven workflow. The documents in
this folder define product scope, technical boundaries, UI behavior, and delivery
sequence. Read the relevant documents before each implementation unit and use
`progress-tracker.md` to record the current state.

The user has requested a UI-first start, with backend integration later. Keep
initial UI work presentation-only: do not simulate authentication, authorization,
API success, or persisted data. Follow the backlog's security gates; in
particular, do not build data-bearing dashboards or membership screens before
tenant isolation and authorization are implemented and tested.

## Scoping Rules

- Work on one feature unit at a time.
- Prefer small, verifiable increments over large speculative changes.
- Keep frontend presentation, backend behavior, and database changes in
  separate units unless a requirement explicitly needs them together.
- Use the approved baseline: Next.js and TypeScript for the web app, NestJS and
  TypeScript for the API, PostgreSQL, and a modular-monolith architecture.
- Use the CH-08 design direction and tokens; validate contrast and responsive
  behavior.

## When to Split Work

Split an implementation step when it combines unrelated modules, UI and
background processing, or behavior whose requirements are not defined.

If a change cannot be verified end to end quickly, the scope is too broad —
split it.

## Handling Missing Requirements

- Do not invent product behavior that is not defined in the context files.
- If a requirement is ambiguous, ask for clarification or record it as an open
  question in `progress-tracker.md` before implementing that behavior.
- Keep unresolved architecture, security, and business decisions explicit.

## Protected Files

Do not modify the following unless explicitly instructed:

- Third-party library internals.
- Generated files under `node_modules/` or `.next/`.

## Keeping Docs in Sync

Update the relevant context file whenever implementation changes:

- System architecture or boundaries.
- Storage model decisions.
- Code conventions or standards.
- Feature scope.

## Before Moving to the Next Unit

1. The current unit works within its defined scope.
2. No invariant in the design documents was violated.
3. `progress-tracker.md` reflects the completed work.
4. Relevant lint, type-check, build, and tests pass.
