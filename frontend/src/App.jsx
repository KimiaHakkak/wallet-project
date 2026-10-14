import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from './api'
import { normalizeDigits, useLocale } from './locale'
import { Preferences } from './Preferences'
import Help from './Help'
import History from './History'
import { CreditRequests, AdminDashboard } from './Credit'
import './App.css'

function Auth({ onLogin }) {
  const { t, errorText } = useLocale()
  const [register, setRegister] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try { onLogin(await api(register ? 'register' : 'login', Object.fromEntries(new FormData(event.currentTarget)))) }
    catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }
  return <main className="auth-layout">
    <section className="welcome"><span className="eyebrow">{t('YOUR EVERYDAY CREDIT, SIMPLIFIED')}</span>
      <h1>{t('A little room to do more.')}</h1><p>{t('Know what you can spend, keep track of your purchases, and repay at your own pace.')}</p>
      <div className="preview-card"><span>{t('CREDIT STARTS WITH A REQUEST')}</span><strong>{t('Request → Review → Spend')}</strong><div className="card-rule" /><span>{t('ONE WALLET. A CLEARER PICTURE.')}</span></div>
      <p className="disclaimer">{t('University demo · All purchases and repayments are simulated.')}</p>
    </section>
    <section className="panel auth-panel"><span className="eyebrow">{t('LET’S GET STARTED')}</span><h2>{t(register ? 'Create your wallet' : 'Welcome back')}</h2>
      <p className="muted">{t(register ? 'Create your account, then request a credit limit for administrator approval.' : 'Sign in to see your credit and recent activity.')}</p>
      <form onSubmit={submit}>
        <label>{t('Username')}<input name="username" autoComplete="username" maxLength={150} required disabled={busy} /></label>
        {register && <label>{t('Email')}<input dir="ltr" name="email" type="email" autoComplete="email" maxLength={254} required disabled={busy} /></label>}
        <label>{t('Password')}<input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} maxLength={128} minLength={register ? 8 : undefined} required disabled={busy} /></label>
        {register && <p className="hint">{t('Use at least 8 characters. Avoid common or entirely numeric passwords.')}</p>}
        {error && <p className="notice error" role="alert">{errorText(error)}</p>}
        <button className="primary" disabled={busy}>{t(busy ? 'Please wait…' : register ? 'Create demo wallet' : 'Sign in')} <span aria-hidden="true">↗</span></button>
      </form>
      <button className="text-button" disabled={busy} onClick={() => { setRegister(!register); setError('') }}>{t(register ? 'Already have an account? Sign in' : 'New here? Create a wallet')}</button>
    </section>
  </main>
}

function Wallet({ user, onLogout }) {
  const { t, money, errorText } = useLocale()
  const [data, setData] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [mode, setMode] = useState('purchase')
  const [amount, setAmount] = useState('')
  const [merchant, setMerchant] = useState('')
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState(null)
  const pending = useRef(null)
  const load = useCallback(async () => {
    try {
      const result = await api('wallet')
      setLoadError('')
      setData(result)
      setMerchant(current => current || result.merchants[0]?.id || '')
    } catch (err) {
      if (err.status === 401) onLogout()
      else setLoadError(err.message)
    }
  }, [onLogout])
  useEffect(() => {
    let active = true
    api('wallet').then(result => {
      if (active) { setData(result); setMerchant(result.merchants[0]?.id || '') }
    }).catch(err => {
      if (!active) return
      if (err.status === 401) onLogout()
      else setLoadError(err.message)
    })
    return () => { active = false }
  }, [onLogout])
  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const payload = { amount: normalizeDigits(amount), ...(mode === 'purchase' ? { merchant_id: merchant } : {}) }
    const signature = JSON.stringify({ mode, ...payload })
    if (pending.current?.signature !== signature) pending.current = { signature, key: crypto.randomUUID() }
    setBusy(true)
    setFeedback(null)
    try {
      await api(mode === 'purchase' ? 'purchases' : 'repayments', { ...payload, idempotency_key: pending.current.key })
      pending.current = null
      setAmount('')
      setFeedback({ ok: true, text: mode === 'purchase' ? 'Purchase recorded. Your wallet is up to date.' : 'Simulated repayment recorded. Your available credit has increased.' })
      await load()
    } catch (err) {
      setFeedback({ ok: false, text: err.message })
      if (err.status === 401) onLogout()
    } finally { setBusy(false) }
  }
  if (!data) return <main className="page"><div className="panel loading" role="status">{loadError ? errorText(loadError) : t('Loading your wallet…')}{loadError && <button onClick={load}>{t('Try again')}</button>}</div></main>
  const { wallet, merchants } = data
  const usage = Math.min(100, Math.max(0, Number(wallet.outstanding_debt) / (Number(wallet.credit_limit) || 1) * 100))
  const disabled = busy || wallet.status === 'CLOSED' || (mode === 'purchase' ? wallet.status !== 'ACTIVE' || !merchants.length : Number(wallet.outstanding_debt) <= 0)
  return <main className="page">
    <div className="page-heading"><div><span className="eyebrow">{t('YOUR WALLET AT A GLANCE')}</span><h1>{t('Hello')}, <bdi>{user.username}</bdi><span className="accent">.</span></h1><p className="muted">{t('A clear view of what’s available and what’s next.')}</p></div><span className="status"><i />{t(wallet.status)}</span></div>
    {loadError && <div className="notice error" role="alert">{errorText(loadError)} <button onClick={load}>{t('Refresh wallet')}</button></div>}
    <section className="summary-grid" aria-label={t('Wallet balances')}>
      <div className="credit-card"><span className="card-caption">{t('Available to spend')}</span><div className="big-number">{money(wallet.available_credit)} <small>{t('IRR')}</small></div><div className="usage-track"><div style={{ width: usage + '%' }} /></div><div className="card-foot"><span>{money(Math.round(usage))}% {t('of credit used')}</span><span>{t('Demo wallet')}</span></div></div>
      <div className="panel metric"><span className="metric-icon" aria-hidden="true">↗</span><span className="muted">{t('Outstanding debt')}</span><strong>{money(wallet.outstanding_debt)} <small>{t('IRR')}</small></strong><span className="hint">{t('Repay to restore your available credit')}</span></div>
      <div className="panel metric"><span className="metric-icon pale" aria-hidden="true">◇</span><span className="muted">{t('Total credit limit')}</span><strong>{money(wallet.credit_limit)} <small>{t('IRR')}</small></strong><span className="hint">{t('Your approved spending limit')}</span></div>
    </section>
    <CreditRequests wallet={wallet} onChanged={load} />
    <div className="content-grid">
      <section className="panel actions"><span className="eyebrow">{t('MAKE A MOVE')}</span><h2>{t('Use your wallet')}</h2>
        <div className="tabs"><button aria-pressed={mode === 'purchase'} disabled={busy} className={mode === 'purchase' ? 'selected' : ''} onClick={() => { setMode('purchase'); setFeedback(null) }}>{t('Purchase')}</button><button aria-pressed={mode === 'repay'} disabled={busy} className={mode === 'repay' ? 'selected' : ''} onClick={() => { setMode('repay'); setFeedback(null) }}>{t('Repay')}</button></div>
        <form onSubmit={submit}>
          {mode === 'purchase' && <label>{t('Merchant')}<select value={merchant} onChange={event => setMerchant(event.target.value)} disabled={busy || !merchants.length} required>{!merchants.length && <option value="">{t('No merchants available')}</option>}{merchants.map(item => <option key={item.id} value={item.id}>{t(item.name)}</option>)}</select></label>}
          <label><span>{t('Amount')} <span className="muted">{t('(whole rials)')}</span></span><div className="amount-input"><input aria-label={t('Amount in rials')} inputMode="numeric" pattern="[0-9۰-۹٠-٩]+" maxLength={17} placeholder="0" value={amount} onChange={event => setAmount(event.target.value)} disabled={busy} required /><span>{t('IRR')}</span></div></label>
          <p className="hint">{t(mode === 'purchase' ? 'Spend within your available credit.' : 'This demo repayment does not charge a bank account.')}</p>
          {mode === 'repay' && Number(wallet.outstanding_debt) === 0 && <p className="notice">{t('You’re all settled up. There’s nothing to repay.')}</p>}
          {feedback && <p role={feedback.ok ? 'status' : 'alert'} className={'notice ' + (feedback.ok ? 'success' : 'error')}>{feedback.ok ? t(feedback.text) : errorText(feedback.text)}</p>}
          <button className="primary" disabled={disabled}>{t(busy ? 'Processing…' : mode === 'purchase' ? 'Confirm purchase' : 'Simulate repayment')}<span aria-hidden="true">↗</span></button>
        </form>
      </section>
      <History wallet={wallet} refresh={data} onChanged={load} />
    </div>
    <p className="footer-note">{t('Built for learning. No real money moves through this demo.')}</p>
  </main>
}

function Application() {
  const { language, setLanguage, theme, setTheme, t, errorText } = useLocale()
  const [session, setSession] = useState(null)
  const [error, setError] = useState('')
  const [logoutBusy, setLogoutBusy] = useState(false)
  const [help, setHelp] = useState(false)
  const [admin, setAdmin] = useState(false)
  const initialize = useCallback(async () => {
    try { setSession(await api('session')); setError('') } catch (err) { setError(err.message) }
  }, [])
  useEffect(() => {
    let active = true
    api('session').then(result => { if (active) setSession(result) })
      .catch(err => { if (active) setError(err.message) })
    return () => { active = false }
  }, [])
  async function signOut() {
    setLogoutBusy(true)
    try { setSession(await api('logout')) } catch (err) { setError(err.message) }
    finally { setLogoutBusy(false) }
  }
  return <><header className="topbar">
    <a className="brand" href="/" aria-label={t('Credit Wallet')}><span className="brand-mark">w</span><span>{t('Credit Wallet')}</span></a>
    <div className="header-right"><span className="demo-badge">{t('UNIVERSITY DEMO')}</span>
      <button className="icon-button language-button" aria-label={language === 'en' ? 'Switch to Persian' : 'Switch to English'} title={language === 'en' ? 'فارسی' : 'English'} onClick={() => setLanguage(language === 'en' ? 'fa' : 'en')}>{language === 'en' ? 'فا' : 'EN'}</button>
      <button className="icon-button" aria-label={t(theme === 'light' ? 'Use dark theme' : 'Use light theme')} title={t(theme === 'light' ? 'Use dark theme' : 'Use light theme')} onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}><span aria-hidden="true">{theme === 'light' ? '☾' : '☀'}</span></button>
      <button className="icon-button" aria-label={t('Help')} title={t('Help')} onClick={() => setHelp(true)}>?</button>
      {session?.user && <button className="signout" onClick={signOut} disabled={logoutBusy}>{t(logoutBusy ? 'Signing out…' : 'Sign out')}</button>}
    </div>
  </header>
    {session?.user?.is_staff && <nav className="workspace-nav" aria-label={t('Admin dashboard')}><button className="secondary" aria-pressed={!admin} onClick={() => setAdmin(false)}>{t('My wallet')}</button><button className="secondary" aria-pressed={admin} onClick={() => setAdmin(true)}>{t('Admin dashboard')}</button></nav>}
    {help && <Help onClose={() => setHelp(false)} />}
    {error && <div className="global-error notice error" role="alert">{errorText(error)} <button onClick={initialize}>{t('Retry connection')}</button></div>}
    {!session ? <main className="page"><p role="status">{t(error ? 'Start Django on port 8000, then retry.' : 'Connecting to your wallet…')}</p></main> : !session.demo ? <main className="page"><h1>{t('Demo is disabled')}</h1><p>{t('This first version requires local demo mode.')}</p></main> : session.user?.is_staff && admin ? <AdminDashboard /> : session.user ? <Wallet key={session.user.username} user={session.user} onLogout={initialize} /> : <Auth onLogin={setSession} />}
  </>
}
export default function App() { return <Preferences><Application /></Preferences> }
