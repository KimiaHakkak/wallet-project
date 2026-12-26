import { useState } from 'react'
import { useError } from './locale'
import { api } from './api'
import { useLocale } from './locale'

export default function Recovery({ link, onExit, onReset }) {
  const { t, language } = useLocale()
  const [step, setStep] = useState(link ? 'confirm' : 'request')
  const [, setError] = useError()
  const [busy, setBusy] = useState(false)
  const confirm = step === 'confirm'
  const sent = step === 'sent'

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const values = Object.fromEntries(new FormData(event.currentTarget))
    if (confirm && values.password !== values.confirmation) {
      setError('Passwords do not match.')
      return
    }
    setBusy(true)
    setError('')
    try {
      if (confirm) {
        const session = await api('password-reset/confirm', { ...link, ...values })
        onReset(session)
      } else {
        await api('password-reset', { ...values, language })
        setStep('sent')
      }
    } catch (err) {
      setError(err.message)
    } finally { setBusy(false) }
  }

  return <main className="auth-layout">
    <section className="panel auth-panel">
      <h2>{t(sent ? 'Check your email' : confirm ? 'Choose a new password' : 'Reset your password')}</h2>
      <p className="muted" role="status">{t(sent
        ? 'If an active account uses this email, a reset link will be sent. It expires in 30 minutes.'
        : confirm ? 'Use at least 8 characters. Avoid common or entirely numeric passwords.'
          : 'Enter the email address you used to register.')}</p>
      {!sent && <form onSubmit={submit}>
        {confirm ? <>
          <label>{t('New password')}<input type="password" name="password" autoComplete="new-password" minLength={8} maxLength={128} disabled={busy} required /></label>
          <label>{t('Confirm new password')}<input type="password" name="confirmation" autoComplete="new-password" minLength={8} maxLength={128} disabled={busy} required /></label>
        </> : <label>{t('Email')}<input type="email" name="email" dir="ltr" autoComplete="email" maxLength={254} required disabled={busy} /></label>}
        <button className="primary" disabled={busy}>{t(busy ? 'Please wait…' : confirm ? 'Save new password' : 'Send reset link')}</button>
      </form>}
      {confirm && <button className="text-button" disabled={busy} onClick={() => { setError(''); setStep('request') }}>{t('Request another link')}</button>}
      <button className="text-button" disabled={busy} onClick={onExit}>{t('Back to sign in')}</button>
    </section>
  </main>
}
