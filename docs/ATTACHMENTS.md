# Encrypted attachments

## On the device (built)

1. Each file gets a random ID, a random 256-bit key and a random IV.
2. The file is encrypted with AES-256-GCM. Its ID is authenticated along with it, so stored files cannot be swapped.
3. Only the ciphertext is stored, in the IndexedDB database `password_vault_files`. The key, name, size and SHA-256 hash are kept inside the encrypted vault.
4. Opening a file checks the authentication tag and the hash. Backups repeat both checks for every file and name any file they could not include.

Because each file has its own key, changing the master password does not rewrite files. Deleting an entry removes its key and its ciphertext. Backups made earlier still contain both.

Limits: 10 MB per file. The browser is asked not to evict stored data, but it may refuse, so files should also be in a backup.

## Cloud storage (design only, not built)

Attachments are not synchronized today. The vault sync carries their keys and names, so another device lists a file but cannot open it until a backup is restored there.

If it is built later:

- Store the same ciphertext in object storage under `<user id>/<file id>`. The server never sees a key, name or type, only an approximate size and the time. Padding to fixed steps would hide the size.
- Files are immutable: an upload to an existing ID is refused, so no conflict handling is needed.
- Upload files before the vault that refers to them. Delete a file only after a saved vault no longer refers to it, and after a grace period that lets offline devices catch up.
- Enforce sign-in, a per-file size and a per-account total on the server.
- It needs a new storage binding, so it needs its own approval.
