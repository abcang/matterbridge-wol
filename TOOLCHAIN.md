## Repository toolchain

This repository uses TypeScript ESM, TypeScript Native, Vitest, oxlint, and oxfmt.

- Build: `npm run build`
- Type check: `npm run typecheck`
- Test: `npm run test`
- Test with coverage: `npm run test:coverage`
- Lint: `npm run lint`
- Format check: `npm run format:check`
- Full pre-publish validation: `npm run runMeBeforePublish`

Use the scripts in `package.json` rather than invoking the underlying tools directly.
