import { useLayoutEffect, useRef } from 'react'
import type { ReactNode } from 'react'

type ModalProps = {
  label: string
  onClose: () => void
  // Off for forms, so a stray click cannot throw away what was typed.
  closeOnBackdrop?: boolean
  children: ReactNode
}

// The native dialog keeps focus inside, makes the page behind it inert, closes on
// Escape and gives focus back afterwards.
export function Modal({ label, onClose, closeOnBackdrop = false, children }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])

  return (
    <dialog ref={ref} className="modal" aria-label={label}
      onCancel={(e) => { if (e.target === ref.current) { e.preventDefault(); onClose() } }}
      onMouseDown={(e) => { if (closeOnBackdrop && e.target === ref.current) onClose() }}>
      <div className="modal-body">
        <button type="button" className="modal-close" onClick={onClose} aria-label="Close">×</button>
        {children}
      </div>
    </dialog>
  )
}
