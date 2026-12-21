export function getPasswordAge(item: { passwordUpdatedAt?: string; updatedAt: string }): number {
  return Math.floor((Date.now() - new Date(item.passwordUpdatedAt ?? item.updatedAt).getTime()) / (1000 * 60 * 60 * 24))
}

// Only http and https links are ever made clickable.
export function safeUrl(value: string): string | null {
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null
  } catch { return null }
}

export function saveAs(data: BlobPart, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export async function lazyLoadXLSX() {
  const { read, utils } = await import('xlsx')
  return { read, utils }
}

const CLEAR_AFTER_MS = 30_000
let clearTimer = 0

// Browsers refuse clipboard access while the page is in the background, which is
// where it usually is by then. In that case the clipboard is cleared on return.
async function clearClipboard() {
  try { await navigator.clipboard.writeText('') }
  catch { window.addEventListener('focus', () => void clearClipboard(), { once: true }) }
}

export async function copyToClipboard(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value)
    clearTimeout(clearTimer)
    clearTimer = window.setTimeout(clearClipboard, CLEAR_AFTER_MS)
    return true
  } catch {
    return false
  }
}
