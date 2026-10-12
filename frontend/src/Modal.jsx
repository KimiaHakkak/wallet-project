import { useEffect, useRef } from 'react'
import { useLocale } from './locale'

export default function Modal({ title, onClose, children, busy = false }) {
  const dialog = useRef(null)
  const { t } = useLocale()
  useEffect(() => { if (!dialog.current.open) dialog.current.showModal() }, [])
  return <dialog ref={dialog} className="modal" aria-labelledby="modal-title" onClose={onClose} onCancel={event => { if (busy) event.preventDefault() }}
    onClick={event => { if (!busy && event.target === dialog.current) dialog.current.close() }}>
    <div className="modal-heading"><h2 id="modal-title">{title}</h2>
      <button className="icon-button" disabled={busy} aria-label={t('Close')} onClick={() => dialog.current.close()}>×</button></div>
    {children}
  </dialog>
}
