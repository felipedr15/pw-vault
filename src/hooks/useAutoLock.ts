import { useEffect } from 'react'

export function useAutoLock(isLocked: boolean, lockMinutes: number, onLock: () => void) {
  useEffect(() => {
    if (isLocked) return
    const timeoutMs = lockMinutes * 60 * 1000
    let last = Date.now()
    let timeout = window.setTimeout(onLock, timeoutMs)
    // Timers stop while a phone sleeps, so the clock is checked again on waking,
    // before any touch can count as activity.
    const lockIfOverdue = () => {
      if (Date.now() - last < timeoutMs) return false
      onLock()
      return true
    }
    const onActivity = () => {
      if (lockIfOverdue()) return
      last = Date.now()
      clearTimeout(timeout)
      timeout = window.setTimeout(onLock, timeoutMs)
    }
    const onVisible = () => { if (document.visibilityState === 'visible') lockIfOverdue() }
    const events = ['mousemove', 'keydown', 'mousedown', 'touchstart', 'scroll']
    events.forEach((eventName) => window.addEventListener(eventName, onActivity, { passive: true, capture: true }))
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearTimeout(timeout)
      events.forEach((eventName) => window.removeEventListener(eventName, onActivity, { capture: true }))
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [isLocked, lockMinutes, onLock])
}
