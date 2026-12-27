import { useCallback, useEffect, useRef, useState } from 'react'
import { useError } from './locale'
import { api } from './api'
import MoneyInput from './MoneyInput'
import { useLocale } from './locale'
import { Preferences } from './Preferences'
import SnackbarProvider from './SnackbarProvider'
import Recovery from './Recovery'
import Help from './Help'
import History from './History'
import { CreditRequests, AdminDashboard } from './Credit'
import './App.css'
import './layout.css'
import Statement from './Statement'

function Auth({ onLogin, onForgot, updated }) {
  const { t } = useLocale()
  const [register, setRegister] = useState(false)
  const [busy, setBusy] = useState(false)
  const [, setError] = useError()
  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try { onLogin(await api(register ? 'register' : 'login', Object.fromEntries(new FormData(event.currentTarget)))) }
    catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }
  return <main className="auth-layout">
    <section className="panel auth-panel"><span className="eyebrow">{t('LET’S GET STARTED')}</span><h2>{t(register ? 'Create your wallet' : 'Welcome back')}</h2>
      <p className="muted">{t(register ? 'Create your account, then request a credit limit for administrator approval.' : 'Sign in to see your credit and recent activity.')}</p>
      {updated && !register && <p className="notice success" role="status">{t('Password updated. Sign in with your new password.')}</p>}
      <form onSubmit={submit}>
        <label>{t('Username')}<input name="username" autoComplete="username" maxLength={150} required disabled={busy} /></label>
        {register && <label>{t('Email')}<input dir="ltr" name="email" type="email" autoComplete="email" maxLength={254} required disabled={busy} /></label>}
        <label>{t('Password')}<input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} maxLength={128} minLength={register ? 8 : undefined} required disabled={busy} /></label>
        {!register && <button type="button" className="forgot-link" disabled={busy} onClick={onForgot}>{t('Forgot password?')}</button>}
        {register && <p className="hint">{t('Use at least 8 characters. Avoid common or entirely numeric passwords.')}</p>}
        <button className="primary" disabled={busy}>{t(busy ? 'Please wait…' : register ? 'Create demo wallet' : 'Sign in')} <span aria-hidden="true">↗</span></button>
      </form>
      <button className="text-button" disabled={busy} onClick={() => { setRegister(!register); setError('') }}>{t(register ? 'Already have an account? Sign in' : 'New here? Create a wallet')}</button>
    </section>
  </main>
}

function Wallet({ user, onLogout }) {
  const { t, money } = useLocale()
  const [data, setData] = useState(null)
  const [loadError, setLoadError] = useError()
  const [, reportError] = useError()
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
  }, [onLogout, setLoadError])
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
  }, [onLogout, setLoadError])
  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const payload = { amount: amount, ...(mode === 'purchase' ? { merchant_id: merchant } : {}) }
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
      reportError(err.message)
      if (err.status === 401) onLogout()
    } finally { setBusy(false) }
  }
  if (!data && !loadError) return <main className="page skeleton" role="status" aria-label={t('Loading your wallet…')}><div className="page-heading" /><div className="summary-grid"><div /><div /><div /></div><div className="content-grid"><div /><div /></div></main>
  if (!data) return <main className="page"><div className="panel loading" role="status">{loadError && <button onClick={load}>{t('Try again')}</button>}</div></main>
  const { wallet, merchants } = data
  const usage = Math.min(100, Math.max(0, Number(wallet.outstanding_debt) / (Number(wallet.credit_limit) || 1) * 100))
  const disabled = busy || wallet.status === 'CLOSED' || (mode === 'purchase' ? wallet.status !== 'ACTIVE' || !merchants.length : Number(wallet.outstanding_debt) <= 0)
  return <main className="page">
    <div className="page-heading"><div><h1>{t('Hello')}, <bdi>{user.username}</bdi><span className="accent">.</span></h1></div><span className="status" data-state={wallet.status}><i />{t(wallet.status)}</span></div>
    <section className="summary-grid" aria-label={t('Wallet balances')}>
      <div className="credit-card"><span className="card-caption">{t('Available to spend')}</span><div className="big-number">{money(wallet.available_credit)} <small>{t('IRR')}</small></div><div className="usage-track"><div style={{ width: usage + '%' }} /></div><div className="card-foot"><span>{money(Math.round(usage))}% {t('of credit used')}</span><span>{t('Demo wallet')}</span></div></div>
      <div className="panel metric"><span className="metric-icon" aria-hidden="true">↗</span><span className="muted">{t('Outstanding debt')}</span><strong>{money(wallet.outstanding_debt)} <small>{t('IRR')}</small></strong><span className="hint">{t('Repay to restore your available credit')}</span></div>
      <div className="panel metric"><span className="metric-icon pale" aria-hidden="true">◇</span><span className="muted">{t('Total credit limit')}</span><strong>{money(wallet.credit_limit)} <small>{t('IRR')}</small></strong><span className="hint">{t('Your approved spending limit')}</span></div>
    </section>
    <div className="content-grid">
      <section className="panel actions"><h2>{t('Use your wallet')}</h2>
        <div className="tabs"><button aria-pressed={mode === 'purchase'} disabled={busy} className={mode === 'purchase' ? 'selected' : ''} onClick={() => { setMode('purchase'); setFeedback(null) }}>{t('Purchase')}</button><button aria-pressed={mode === 'repay'} disabled={busy} className={mode === 'repay' ? 'selected' : ''} onClick={() => { setMode('repay'); setFeedback(null) }}>{t('Repay')}</button></div>
        <form onSubmit={submit}>
          {mode === 'purchase' ? <label>{t('Merchant')}<select value={merchant} onChange={event => setMerchant(event.target.value)} disabled={busy || !merchants.length} required>{!merchants.length && <option value="">{t('No merchants available')}</option>}{merchants.map(item => <option key={item.id} value={item.id}>{t(item.name)}</option>)}</select></label> : <label>{t('Outstanding debt')}<output>{money(wallet.outstanding_debt)} {t('IRR')}</output></label>}
          <label><span>{t('Amount')} <span className="muted">{t('(whole rials)')}</span></span><div className="amount-input"><MoneyInput aria-label={t('Amount in rials')} placeholder="0" value={amount} onValue={setAmount} disabled={busy} required /><span>{t('IRR')}</span></div></label>
          <div className="form-message">
          {feedback && <p role="status" className="notice success">{t(feedback.text)}</p>}
            {!feedback && <p className="hint">{t(mode === 'purchase' ? 'Spend within your available credit.' : Number(wallet.outstanding_debt) === 0 ? 'You’re all settled up. There’s nothing to repay.' : 'This demo repayment does not charge a bank account.')}</p>}
          </div>
          <button className="primary" disabled={disabled}>{t(busy ? 'Processing…' : mode === 'purchase' ? 'Confirm purchase' : 'Simulate repayment')}<span aria-hidden="true">↗</span></button>
        </form>
      </section>
      <History wallet={wallet} refresh={data} onChanged={load} />
    </div>
    <CreditRequests wallet={wallet} onChanged={load} />
  </main>
}

function resetLink() {
  const [prefix, uid, token] = window.location.hash.split('/')
  return prefix === '#reset' ? { uid, token } : null
}

function Application() {
  const [recovery, setRecovery] = useState(resetLink)
  const [updated, setUpdated] = useState(false)
  useEffect(() => {
    function followLink() { setRecovery(resetLink()) }
    window.addEventListener('hashchange', followLink)
    return () => window.removeEventListener('hashchange', followLink)
  }, [])
  useEffect(() => {
    if (recovery?.uid !== undefined) window.history.replaceState(null, '', window.location.pathname)
  }, [recovery])
  const { language, setLanguage, theme, setTheme, t } = useLocale()
  const [session, setSession] = useState(null)
  const [error, setError] = useError()
  const [logoutBusy, setLogoutBusy] = useState(false)
  const [help, setHelp] = useState(false)
  const [intro, setIntro] = useState(false)
  function signedIn(result) {
    setSection('wallet')
    setUpdated(false)
    setIntro(!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    setSession(result)
  }
  useEffect(() => {
    if (!intro) return
    const timeout = setTimeout(() => setIntro(false), 1250)
    return () => clearTimeout(timeout)
  }, [intro])
  const [section, setSection] = useState('wallet')
  function finishReset(next) {
    setSession(next)
    setUpdated(true)
    setRecovery(null)
    setSection('wallet')
  }
  const initialize = useCallback(async () => {
    try { setSession(await api('session')); setError('') } catch (err) { setError(err.message) }
  }, [setError])
  useEffect(() => {
    let active = true
    api('session').then(result => { if (active) setSession(result) })
      .catch(err => { if (active) setError(err.message) })
    return () => { active = false }
  }, [setError])
  async function signOut() {
    setLogoutBusy(true)
    setError('')
    try { setSession(await api('logout', {})) } catch (err) { setError(err.message) }
    finally { setLogoutBusy(false) }
  }
  return <>
    {intro && <div className="login-intro" role="status">
      <svg viewBox="0 0 112 88" aria-hidden="true">
        <path pathLength="1" d="M10 12 L31 76 L56 24 L81 76 L102 12" fill="none" stroke="currentColor" strokeWidth="13" strokeLinejoin="round" strokeLinecap="round" />
      </svg>
      <strong>{t('Credit Wallet')}</strong>
    </div>}
    <header className="topbar">
    <a className="brand" href="/" aria-label={t('Credit Wallet')}><span className="brand-mark">W</span><span>{t('Credit Wallet')}</span></a>
    {session?.user && !recovery && <nav className="workspace-nav" aria-label={t('Credit Wallet')}>
      <button className="secondary" aria-pressed={section === 'wallet'} onClick={() => setSection('wallet')}>{t('My wallet')}</button>
      {session.user.is_staff && <button className="secondary" aria-pressed={section === 'admin'} onClick={() => setSection('admin')}>{t('Admin dashboard')}</button>}
      <button className="secondary" aria-pressed={section === 'statement'} onClick={() => setSection('statement')}>{t('Account statement')}</button>
    </nav>}
    <div className="header-right">
      <button className="icon-button language-button" aria-label={language === 'en' ? 'Switch to Persian' : 'Switch to English'} title={language === 'en' ? 'فارسی' : 'English'} onClick={() => setLanguage(language === 'en' ? 'fa' : 'en')}>{language === 'en' ? 'فا' : 'EN'}</button>
      <button className="icon-button" aria-label={t(theme === 'light' ? 'Use dark theme' : 'Use light theme')} title={t(theme === 'light' ? 'Use dark theme' : 'Use light theme')} onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}><span aria-hidden="true">{theme === 'light' ? '☾' : '☀'}</span></button>
      <button className="icon-button" aria-label={t('Help')} title={t('Help')} onClick={() => setHelp(true)}>?</button>
      {session?.user && <button className="signout" onClick={signOut} disabled={logoutBusy}>{t(logoutBusy ? 'Signing out…' : 'Sign out')}</button>}
    </div>
  </header>

    {help && <Help onClose={() => setHelp(false)} />}
    {!session ? <main className="page">{error ? <button className="secondary" onClick={initialize}>{t('Retry connection')}</button> : <p role="status">{t('Connecting to your wallet…')}</p>}</main> : !session.demo ? <main className="page"><h1>{t('Demo is disabled')}</h1><p>{t('This first version requires local demo mode.')}</p></main> : recovery ? <Recovery key={recovery === true ? "request" : "confirm"} link={recovery === true ? null : recovery} onExit={() => setRecovery(null)} onReset={finishReset} /> : session.user && section === 'statement' ? <Statement key={session.user.username} user={session.user} /> : session.user?.is_staff && section === 'admin' ? <AdminDashboard /> : session.user ? <Wallet key={session.user.username} user={session.user} onLogout={initialize} /> : <Auth onLogin={signedIn} updated={updated} onForgot={() => setRecovery(true)} />}
  </>
}
export default function App() { return <Preferences><SnackbarProvider><Application /></SnackbarProvider></Preferences> }
