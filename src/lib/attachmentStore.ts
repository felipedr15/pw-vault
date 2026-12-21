import type { PreparedAttachment } from '../types.ts'

// Encrypted files live in IndexedDB because localStorage holds only about 5 MB.
const DB_NAME = 'password_vault_files'
const STORE = 'files'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open()
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE, mode)
      const request = work(tx.objectStore(STORE))
      tx.oncomplete = () => resolve(request?.result)
      tx.onerror = tx.onabort = () => reject(tx.error)
    })
  } finally { db.close() }
}

export async function saveFiles(files: PreparedAttachment[]): Promise<void> {
  if (files.length === 0) return
  // Asks the browser not to evict this site's data when the disk runs low.
  await navigator.storage?.persist?.().catch(() => false)
  await run('readwrite', (store) => { for (const f of files) store.put(f.data, f.meta.id) })
}

export async function loadFile(id: string): Promise<ArrayBuffer | undefined> {
  return run<ArrayBuffer>('readonly', (store) => store.get(id))
}

export async function deleteFiles(ids: string[]): Promise<void> {
  if (ids.length === 0) return
  await run('readwrite', (store) => { for (const id of ids) store.delete(id) })
}
