# Roadmap

Each phase is built and tested locally, then reviewed. Deployment is always approved separately.

| Phase | Scope | State |
| --- | --- | --- |
| 1 | Recovery Export | Live since 2026-12-20 |
| 2 | Typed entries, attachments, favorites, tags, search | Live since 2026-12-21 |
| 3 | Password, passphrase and PIN generator, strength and reuse checks | Live since 2026-12-21 |
| 4 | Sync conflict handling, fresh authentication, hardening, dependencies | Live since 2026-12-21 |
| 5 | Dashboard, responsive layout, BitLocker and settings pages, accessibility | Live since 2026-12-21 |

Phases 2 to 5 were released together and accepted by the owner. The milestone is closed. Known limitations are listed in [STATUS.md](STATUS.md#known-limitations). The items below are deferred and not scheduled.

## Later

- Attachment sync ([design](docs/ATTACHMENTS.md))
- Android full-screen display, which needs the app's signing certificate fingerprint in `/.well-known/assetlinks.json`
- Offer the stronger encryption setting, once recovery and migration have been proven in use
- Check passwords against known breaches without sending them anywhere
