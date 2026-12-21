# Testing

All tests use synthetic data. Never use a real vault, backup or recovery key.

```bash
npm run build
npm test                # unit tests
npm run lint
npm i --no-save playwright-core
npm run test:e2e        # browser suites, run in parallel against dist/
```

The browser suites need Google Chrome and a current build. Each uses throwaway profiles and blocks and records every outside request. They share one browser and one local server that sends the production headers from `vercel.json`.

Optional settings:

- `PLAYWRIGHT_CORE`: a `playwright-core` entry file outside the repository.
- `AXE_PATH`: an `axe.min.js` file from [axe-core](https://github.com/dequelabs/axe-core). Without it, the page suites check only the layout.
- `E2E_DIST` and `E2E_STRENGTHEN=yes`: test a build made with `VITE_ALLOW_STRENGTHEN=yes npm run build -- --outDir <folder>`.
- `SCREENSHOTS`: a folder for a picture of every page.

| Suite | Covers |
| --- | --- |
| `tests/e2e/recovery.e2e.mjs` | Recovery Export and restore |
| `tests/e2e/entries.e2e.mjs` | Opening a version 1 vault, typed entries, attachments, search, export, restore, import |
| `tests/e2e/generator.e2e.mjs` | Generator options, saving into entries, reuse warnings |
| `tests/e2e/sync.e2e.mjs` | Two devices against the real Worker code on local SQLite: merging, conflicts, mismatched passwords |
| `tests/e2e/security.e2e.mjs` | Content security policy, fresh sign-in, backup check, two tabs, locking on waking |
| `tests/e2e/passkey.e2e.mjs` | Passkey failures: refused, no PRF key, mismatched record; replacing a passkey |
| `tests/e2e/interface.e2e.mjs` | Dashboard, BitLocker page, settings, navigation and keyboard use |
| `tests/e2e/pages-*.e2e.mjs` | Every page on desktop and phone sizes, light and dark: fit and accessibility |

Not covered by automation: a physical Android device, the installed Android app, and the live sync service.
