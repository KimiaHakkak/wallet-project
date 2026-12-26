import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { ErrorContext, useLocale } from './locale'

export default function SnackbarProvider({ children }) {
  const { errorText, t, language } = useLocale()
  const [notice, setNotice] = useState(null)
  const showError = useCallback(message => {
    if (message) setNotice({ message })
  }, [])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), 5500)
    return () => clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    function invalid(event) {
      event.preventDefault()
      const field = event.target
      if (field.form?.querySelector(':invalid') !== field) return
      field.focus()
      const fa = language === 'fa'
      const message = field.validity.valueMissing ? (fa ? 'این فیلد را تکمیل کنید.' : 'Fill in this field.')
        : field.validity.typeMismatch ? (fa ? 'ایمیل معتبر وارد کنید.' : 'Enter a valid email address.')
          : field.validity.tooShort ? (fa ? 'حداقل ۸ نویسه وارد کنید.' : 'Enter at least 8 characters.')
            : field.validationMessage
      setNotice({ literal: message })
    }
    const clear = () => setNotice(null)
    document.addEventListener('invalid', invalid, true)
    document.addEventListener('submit', clear, true)
    document.addEventListener('close', clear, true)
    return () => {
      document.removeEventListener('invalid', invalid, true)
      document.removeEventListener('submit', clear, true)
      document.removeEventListener('close', clear, true)
    }
  }, [language])
  return <ErrorContext.Provider value={showError}>
    {children}
    {notice && createPortal(<div className="snackbar">
      <span role="alert">{notice.literal || errorText(notice.message)}</span>
      <button type="button" aria-label={t('Close')} onClick={() => setNotice(null)}>×</button>
    </div>, document.querySelector('dialog[open]') || document.body)}
  </ErrorContext.Provider>
}
