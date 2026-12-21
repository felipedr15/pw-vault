# MDLO Password Vault

An installable password manager that encrypts everything on the device.

## Features

- Logins, BitLocker keys, MFA recovery codes, API credentials, licenses, notes, backup passwords, Wi-Fi and signing keys
- Encrypted file attachments
- Password, passphrase and PIN generator, with strength and reuse checks
- Passkey unlock and automatic locking
- Encrypted backups that can be checked before they are needed
- Optional encrypted sync that merges changes from several devices

See [SECURITY.md](SECURITY.md), [ROADMAP.md](ROADMAP.md), [STATUS.md](STATUS.md) and [docs/TESTING.md](docs/TESTING.md).

## Run

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
```

## Cloud Sync (Cloudflare Workers + D1)

The `worker/` directory contains a sync API deployed to Cloudflare Workers with a D1 database for optional cross-device vault synchronization.

### Prerequisites

- [Wrangler CLI](https://developers.cloudflare.com/workers/wrangler/install-and-update/) (`npm i -g wrangler`)
- A Cloudflare account (free tier works)

### Initial Setup

1. Authenticate with Cloudflare:
   ```bash
   wrangler login
   ```

2. Create the D1 database:
   ```bash
   npm run db:create
   ```
   Copy the output `database_id` into `wrangler.toml`.

3. Run the schema migration:
   ```bash
   npm run db:migrate
   ```

4. Deploy the worker:
   ```bash
   npm run worker:deploy
   ```

### Local Development

Run the worker locally (uses a local SQLite file for D1):

```bash
npm run db:migrate:local
npm run worker:dev
```

The local worker runs at `http://localhost:8787` by default.

### Available Scripts

| Script | Description |
|--------|-------------|
| `npm run worker:dev` | Start local worker dev server |
| `npm run worker:deploy` | Deploy worker to Cloudflare |
| `npm run worker:tail` | Stream live logs from deployed worker |
| `npm run db:create` | Create the D1 database |
| `npm run db:migrate` | Apply schema to remote D1 |
| `npm run db:migrate:local` | Apply schema to local D1 |

### Environment Variables

Set `ALLOWED_ORIGIN` in `wrangler.toml` (or via the Cloudflare dashboard) to restrict CORS to your deployed frontend domain in production.

## Good to know

- Data stays in this browser on this device unless you turn on sync. Clearing site data deletes the vault, so keep a backup.
- A forgotten master password cannot be recovered.
- Attached files are not synchronized. Export includes them.
