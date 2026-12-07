# Repository guidance

This repository builds the Documenso image and runs it on the base
infrastructure stack. Follow the [repository README](README.md) for setup
and checks.

At the start of the task:

1. Use `search_knowledge` with `augend-documenso`, the affected
   component, and the task topic to find relevant approved guidance and
   obtain the published vault revision.
2. Call `get_agent_rules` with profile `shared` at that revision. Read
   the rules using the pinned `get_document` requests it returns,
   following any continuation pages.
3. Read relevant FRD, ADR, and standard sections with `get_document` at
   the same revision.

Architecture, domain, ADR, and standard documents live in the vault. This
repository keeps its README, setup, commands, and instructions that apply
only here.

Treat the MCP as available. If a call fails, stop and report that the vault
could not be read.

If the vault answers and approved guidance is missing or conflicting, name
the gap and continue from the request, the code, and the README. Follow
this repository's review and approval requirements.

A change to a vault document is a pull request under `knowledge/` in
`augend-engineering-knowledge`. Leave that pull request for a person to
approve.

## Instructions that apply only here

### Build, test, and lint

- `npm run build` builds all packages.
- `npm run lint` lints all packages. `npm run lint:fix` applies the fixes.
- `npm run test:e2e` runs the Playwright end-to-end tests.
- `CI=true npm run test:dev -w @documenso/app-tests -- e2e/path/to/file.spec.ts` runs one end-to-end test against a running dev server.
- `npm run test-ui:dev -w @documenso/app-tests` runs the end-to-end tests with the Playwright UI.
- `npm run format` formats with Biome.
- `npm run dev` starts the React Router app in `apps/remix`.

Do not run `npm run build` to verify a change unless asked. The build takes about two minutes. Use `npm run typecheck -w @documenso/remix` for the app, which runs `react-router typegen` first, or `npx tsc --noEmit` inside another package.

Set `CI=true` when running Playwright. Without it the browser runs headfully.

### Code style

- Use TypeScript. Prefer `type` over `interface`.
- Use functional components written as `const Component = () => {}`.
- Use functional and declarative patterns. Do not use classes.
- Use descriptive names with auxiliary verbs, such as `isLoading` and `hasError`.
- Name directories in lowercase with dashes, such as `components/auth-wizard`.
- Use named exports for components.
- Write functions as `const fn = () => {}`.
- Do not use one-line `if` statements.
- Do not use the `'use client'` directive.
- Structure a file as the exported component, then subcomponents, helpers, static content, and types.
- Use early returns and guard clauses.

### Data access and validation

- Throw errors with the `AppError` class. On the frontend, read the code with `const error = AppError.parse(error)`.
- Model expected errors from Server Actions as return values.
- Use Zod for validation and react-hook-form for forms. `TeamCreateDialog.tsx` is the form example.
- Use `<Form>` and `<FormItem>`. Wrap the form contents in a `fieldset` and set `:disabled` while the form is loading.
- Use an error boundary for unexpected errors.
- In a Prisma query, put each property on its own line, including nested `where`, `select`, `include`, `orderBy`, and `data`. Write `where: { id: userId }` across three lines.
- In a Zod schema, put each property of `z.object()`, `.pick()`, `.omit()`, and `.extend()` on its own line. A single-key option such as `.min(1, { message })` and a short array such as `z.enum([...])` can stay on one line.

### TRPC routes

- Put each route in its own file, such as `routers/teams/create-team.ts`, with a types file beside it, such as `routers/teams/create-team.types.ts`.
- The types file holds the OpenAPI meta and the request and response Zod schemas.
- Name the schemas `Z[RouteName]RequestSchema` and `Z[RouteName]ResponseSchema`.
- Use `create-team.ts` and `create-team.types.ts` as the example for a new route.
- OpenAPI meta uses GET and POST only.
- Deconstruct the input argument on its own line.
- Prefer route names such as `get`, `getMany`, `find`, `create`, `update`, and `delete`.
- A create request schema has the ID and the data at the top level.
- An update request schema has the ID at the top level and the data in a nested `data` object.

### UI, translations, and React Router

- Use Shadcn UI, Radix, and Tailwind CSS. Design mobile first.
- Use Lucide icons with their longhand names, such as `HomeIcon`.
- Display JSX copy with `<Trans>string</Trans>` from `@lingui/react/macro`.
- Display TypeScript copy, including toast messages and strings in constants, with the `` t`string` `` macro from `@lingui/react/macro`.
- Import the macro as `const { t } = useLingui()` from `@lingui/react/macro`.
- Read route params as `(params: Route.Params)` and loader data as `(loaderData: Route.LoaderData)`.
- Take the fields you need from loader data inside the function body.
- Return loader data directly. Do not wrap it in `json()`.
- Use `superLoaderJson` when a loader returns dates or Prisma decimals.

### Testing

- Write few tests, each covering one behaviour.
- Cover the happy path and the adversarial path: the wrong user, the wrong team, an expired token, a missing permission, or malformed input.
- Do not mock. When a test would need a mock, write a Playwright end-to-end test in `packages/app-tests` against the real database and server.
- Use Vitest in `packages/lib` and `packages/signing` only for pure functions with no I/O.
- Every assertion must be able to fail. Do not assert a value you just hard-coded, and do not assert only that a function was called.
- A test that only checks that code runs without throwing is not a test.
- Do not add tests for getters, pass-through wrappers, or type-only changes.

### Comments

Leave a comment only when it explains something the code cannot: the reason, a constraint, a non-obvious consequence, or a trap. Do not narrate the next line, leave section headers, leave TODO notes for work in progress, or leave commented-out code. Add JSDoc on an exported function only when the signature is not enough.

```ts
// IP only: the nonce must never be a rate limit key (it would be persisted in plaintext).
// The client polls every 2s, so this allows ~40 concurrent flows behind one IP.
export const embedAuthRedeemRateLimit = createRateLimit({
  action: 'auth.embed-redeem',
  max: 1200,
  window: '1m',
});
```

### Communication

Lead with the answer or the action. Keep the response short: say what changed, where, and what to do next. Number multi-step instructions, with one bounded action per step. Finish the task before raising a tangent, and raise that tangent once, at the end, as a separate question. For an error, state the cause and the fix.
