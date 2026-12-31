# AGENTS.md

You are working in the **acme-storefront** repo. Read this before making any change.

## Golden rules

- ALWAYS run `pnpm install` before starting. Never use npm or yarn; the lockfile is pnpm-only.
- CRITICAL: never commit directly to `main`. Open a pull request.
- MUST run `pnpm test` before every commit.
- ALWAYS keep components in `src/components/` pure; side effects go to `src/hooks/`.
- NEVER add a dependency without checking the bundle-size budget in `docs/bundle-budget.md`.
- IMPORTANT: use the `@/` path alias, never long relative imports.
- MUST update `CHANGELOG.md` for every user-visible change.
- CRITICAL: all user-facing strings go through `src/i18n/messages.ts`.

## Architecture

The app is a React 19 single-page app built with Vite. Data fetching goes through
TanStack Query; mutations live in `src/hooks/use*.ts`.

The design tokens come from `src/styles/tokens.css`. Do not hardcode hex colors.

### State management

Server state: TanStack Query. Client state lives in component state.
Never put server data in client stores.

### Routing

Routes are declared in `src/routes/routeTree.tsx` (TanStack Router, file-based).
Adding a route means adding a file under `src/routes/` and running the router
generator, which regenerates `src/routes/routeTree.gen.ts`.

## Testing

Unit tests use Vitest, co-located as `*.test.ts`. Component tests use Testing
Library. E2E uses Playwright in `e2e/` and requires a running dev server.

```ts
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PriceTag } from './PriceTag';

describe('PriceTag', () => {
  it('formats the amount in the given currency', () => {
    render(<PriceTag amount={1999} currency="EUR" />);
    expect(screen.getByText('€19.99')).toBeInTheDocument();
  });

  it('hides the amount when the feature flag is off', () => {
    vi.mock('@/flags', () => ({ flags: { priceTag: false } }));
    render(<PriceTag amount={1999} currency="EUR" />);
    expect(screen.queryByText('€19.99')).toBeNull();
  });
});
```

## Deployment

Deploys go through `.github/workflows/deploy.yml`. Preview deploys are created
for every pull request. Production deploys require a manual approval in the
`production` environment. Rollback is `pnpm run rollback -- --to <sha>`.

## Code style

- 2 spaces, single quotes, trailing commas.
- Prefer named exports over default exports.
- Functions stay under ~40 lines; if longer, split.
- Comment the *why*, not the *what*.
- Use `type` over `interface` unless you need declaration merging.

## Common commands

```bash
pnpm dev             # start the dev server on :5173
pnpm build           # production build
pnpm test            # vitest run
pnpm test:e2e        # playwright
pnpm lint            # eslint + prettier check
pnpm typecheck       # tsc --noEmit
```

## Things that have bitten us

- `pnpm` with a stale `node_modules` silently skips postinstall scripts; run
  `pnpm install --force` if native deps misbehave.
- The `import` order lint rule fights with the router generator output.
- E2E tests flake when the dev server is not warm; wait for `localhost:5173`.
