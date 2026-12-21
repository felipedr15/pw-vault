# Roadmap

Each phase is built and tested locally, then reviewed. Deployment is always approved separately.

| Phase | Scope | State |
| --- | --- | --- |
| 1 | Recovery Export | Live since 2026-12-20 |
| 2 | Typed entries, attachments, favorites, tags, search | Complete |
| 3 | Password, passphrase and PIN generator, strength and reuse checks | Complete |
| 4 | Sync conflict handling, fresh authentication, hardening, dependencies | Complete |
| 5 | Dashboard, responsive layout, BitLocker and settings pages, accessibility | Complete |

Phases 2 to 5 are released together. Known limitations are listed in [STATUS.md](STATUS.md#known-limitations).

## Later

- Attachment sync ([design](docs/ATTACHMENTS.md))
- Android full-screen display, which needs the app's signing certificate fingerprint in `/.well-known/assetlinks.json`
- Offer the stronger encryption setting, once recovery and migration have been proven in use
- Check passwords against known breaches without sending them anywhere
