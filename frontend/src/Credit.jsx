import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from './api'
import { normalizeDigits, useLocale } from './locale'
import Modal from './Modal'

function Pager({ data, setPage }) {
  const { t, money } = useLocale()
  return data && <div className="pagination"><button className="secondary" disabled={data.page <= 1} onClick={() => setPage(data.page - 1)}>{t('Previous')}</button><span>{money(data.page)} / {money(data.pages)}</span><button className="secondary" disabled={data.page >= data.pages} onClick={() => setPage(data.page + 1)}>{t('Next')}</button></div>
}

function RequestCard({ item, children }) {
  const { t, money, date } = useLocale()
  return <article className="workflow-item">
    <div className="workflow-row"><strong>{money(item.requested_limit)} {t('IRR')}</strong><span className="status">{t(item.status)}</span></div>
    <p className="muted"><bdi>{item.username}</bdi> · {date(item.created_at)}</p>
    <p className="user-reason">{item.reason}</p>
    {item.decision_reason && <p className="notice"><bdi>{item.reviewed_by}</bdi> · {date(item.reviewed_at)}<br />{item.decision_reason}</p>}
    {children}
  </article>
}

export function CreditRequests({ wallet, onChanged }) {
  const { t, errorText } = useLocale()
  const [data, setData] = useState(null)
  const [page, setPage] = useState(1)
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)
  const pending = useRef(null)
  const load = useCallback(async () => {
    try { setData(await api('credit-requests', undefined, { page })); setError('') }
    catch (err) { setError(err.message) }
  }, [page])
  useEffect(() => {
    let active = true
    api('credit-requests', undefined, { page })
      .then(result => { if (active) { setData(result); setError('') } })
      .catch(err => { if (active) setError(err.message) })
    return () => { active = false }
  }, [page])
  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const payload = { requested_limit: normalizeDigits(amount), reason: reason.trim() }
    const signature = JSON.stringify(payload)
    if (pending.current?.signature !== signature) pending.current = { signature, key: crypto.randomUUID() }
    setBusy(true); setError(''); setSuccess(false)
    try {
      await api('credit-requests', { ...payload, idempotency_key: pending.current.key })
      pending.current = null; setAmount(''); setReason(''); setSuccess(true); setPage(1)
      await load()
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }
  return <section className="panel workflow-panel">
    <div className="workflow-row"><h2>{t('Request credit')}</h2><button className="secondary" disabled={busy} onClick={() => { load(); onChanged() }}>{t('Refresh')}</button></div>
    <p className="muted">{t('Request your desired total limit, not an additional amount. An administrator will review it.')}</p>
    <form className="credit-form" onSubmit={submit}>
      <label>{t('Requested total limit (rials)')}<input inputMode="numeric" pattern="[0-9۰-۹٠-٩]+" maxLength={17} value={amount} onChange={e => setAmount(e.target.value)} required disabled={busy} /></label>
      <label>{t('Reason')}<textarea maxLength={500} value={reason} onChange={e => setReason(e.target.value)} required disabled={busy} /></label>
      <button className="primary" disabled={busy || wallet.status !== 'ACTIVE' || data?.items.some(item => item.status === 'PENDING')}>{t(busy ? 'Please wait…' : 'Submit credit request')}</button>
    </form>
    {success && <p className="notice success" role="status">{t('Credit request submitted for review.')}</p>}
    {error && <p className="notice error" role="alert">{errorText(error)}</p>}
    <h3>{t('Your requests')}</h3>
    {!data && !error && <p role="status">{t('Loading…')}</p>}
    {data?.items.length === 0 && <p className="muted">{t('No credit requests yet.')}</p>}
    {data?.items.map(item => <RequestCard key={item.id} item={item} />)}
    <Pager data={data} setPage={setPage} />
  </section>
}

function AdminAction({ action, onClose, onSaved }) {
  const { t, money, errorText } = useLocale()
  const [reason, setReason] = useState('')
  const [amount, setAmount] = useState(action.item.credit_limit?.split('.')[0] || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError('')
    try {
      if (action.type === 'review') {
        await api('admin/credit-requests/' + action.item.id + '/review', { reason, decision: action.decision })
      } else {
        await api('admin/wallets/' + action.item.id + '/edit', {
          reason, action: action.type,
          ...(action.type === 'limit' ? { credit_limit: normalizeDigits(amount), expected_limit: action.item.credit_limit }
            : { status: action.item.status === 'ACTIVE' ? 'FROZEN' : 'ACTIVE', expected_status: action.item.status }),
        })
      }
      onSaved()
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }
  const title = action.type === 'review' ? action.decision === 'APPROVED' ? 'Approve request' : 'Reject request' : action.type === 'limit' ? 'Change credit limit' : action.item.status === 'ACTIVE' ? 'Freeze wallet' : 'Unfreeze wallet'
  return <Modal title={t(title)} onClose={onClose} busy={busy}>
    <p><bdi>{action.item.username}</bdi></p>
    {action.type === 'review' && <p>{money(action.item.requested_limit)} {t('IRR')}</p>}
    <form onSubmit={submit}>
      {action.type === 'limit' && <label>{t('New total limit (rials)')}<input inputMode="numeric" pattern="[0-9۰-۹٠-٩]+" maxLength={17} required value={amount} onChange={e => setAmount(e.target.value)} disabled={busy} /></label>}
      <label>{t('Decision reason')}<textarea maxLength={500} required value={reason} onChange={e => setReason(e.target.value)} disabled={busy} /></label>
      {error && <p className="notice error" role="alert">{errorText(error)}</p>}
      <button className="primary" disabled={busy}>{t(busy ? 'Please wait…' : 'Confirm decision')}</button>
    </form>
  </Modal>
}

function Audit({ wallet, onClose }) {
  const { t, date, money, errorText } = useLocale()
  const [kind, setKind] = useState('limit')
  const [page, setPage] = useState(1)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    api('admin/wallets/' + wallet.id + '/audit', undefined, { kind, page })
      .then(result => { if (active) { setData(result); setError('') } })
      .catch(err => { if (active) setError(err.message) })
    return () => { active = false }
  }, [wallet.id, kind, page])
  return <Modal title={t('Audit history')} onClose={onClose}>
    <p><bdi>{wallet.username}</bdi></p>
    <label>{t('History type')}<select value={kind} onChange={e => { setKind(e.target.value); setPage(1); setData(null) }}><option value="limit">{t('Credit limits')}</option><option value="status">{t('Wallet status')}</option></select></label>
    {error && <p role="alert" className="notice error">{errorText(error)}</p>}
    {!data && !error && <p role="status">{t('Loading…')}</p>}
    {data?.items.length === 0 && <p>{t('No changes yet.')}</p>}
    {data?.items.map(item => <article className="workflow-item" key={item.id}>
      <strong>{kind === 'limit' ? money(item.before) : t(item.before)} → {kind === 'limit' ? money(item.after) : t(item.after)}</strong>
      <p className="muted"><bdi>{item.actor}</bdi> · {date(item.created_at)}</p><p className="user-reason">{item.reason}</p>
    </article>)}
    <Pager data={data} setPage={setPage} />
  </Modal>
}

export function AdminDashboard() {
  const { t, money, errorText } = useLocale()
  const [tab, setTab] = useState('requests')
  const [status, setStatus] = useState('PENDING')
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [action, setAction] = useState(null)
  const [audit, setAudit] = useState(null)
  useEffect(() => {
    let active = true
    api(tab === 'requests' ? 'admin/credit-requests' : 'admin/wallets', undefined, { page, status, q: search })
      .then(result => { if (active) { setData(result); setError('') } })
      .catch(err => { if (active) { setError(err.message); setData(null) } })
    return () => { active = false }
  }, [tab, status, search, page, revision])
  function refresh() { setData(null); setRevision(value => value + 1) }
  return <main className="page">
    <div className="page-heading"><h1>{t('Admin dashboard')}</h1><button className="secondary" onClick={refresh}>{t('Refresh')}</button></div>
    <p className="muted">{t('Review credit requests and manage wallets. Every change requires a reason.')}</p>
    <div className="tabs">{['requests', 'wallets'].map(value => <button key={value} aria-pressed={tab === value} className={tab === value ? 'selected' : ''} onClick={() => { setTab(value); setPage(1); setData(null) }}>{t(value === 'requests' ? 'Credit requests' : 'Users and wallets')}</button>)}</div>
    <section className="panel workflow-panel">
      {tab === 'requests' ? <label>{t('Request status')}<select value={status} onChange={e => { setStatus(e.target.value); setPage(1); setData(null) }}>{['PENDING', 'APPROVED', 'REJECTED', ''].map(value => <option key={value} value={value}>{t(value || 'All requests')}</option>)}</select></label>
        : <form className="workflow-search" onSubmit={e => { e.preventDefault(); setSearch(query); setPage(1); setData(null); setRevision(v => v + 1) }}><label>{t('Search username or email')}<input value={query} maxLength={100} onChange={e => setQuery(e.target.value)} /></label><button className="secondary">{t('Search')}</button></form>}
      {error && <p role="alert" className="notice error">{errorText(error)}</p>}
      {!data && !error && <p role="status">{t('Loading…')}</p>}
      {data?.items.length === 0 && <p className="muted">{t('No results.')}</p>}
      {data?.items.map(item => tab === 'requests' ? <RequestCard key={item.id} item={item}>
        {item.status === 'PENDING' && <div className="workflow-buttons"><button className="primary" onClick={() => setAction({ type: 'review', item, decision: 'APPROVED' })}>{t('Approve request')}</button><button className="secondary" onClick={() => setAction({ type: 'review', item, decision: 'REJECTED' })}>{t('Reject request')}</button></div>}
      </RequestCard> : <article className="workflow-item" key={item.id}>
        <div className="workflow-row"><strong><bdi>{item.username}</bdi></strong><span className="status">{t(item.status)}</span></div>
        <p className="muted"><bdi>{item.email}</bdi></p>
        <p>{t('Total credit limit')}: {money(item.credit_limit)} {t('IRR')} · {t('Outstanding debt')}: {money(item.outstanding_debt)} {t('IRR')}</p>
        <div className="workflow-buttons">
          <button className="secondary" disabled={item.status === 'CLOSED'} onClick={() => setAction({ type: 'limit', item })}>{t('Change credit limit')}</button>
          <button className="secondary" disabled={item.status === 'CLOSED'} onClick={() => setAction({ type: 'status', item })}>{t(item.status === 'ACTIVE' ? 'Freeze wallet' : 'Unfreeze wallet')}</button>
          <button className="secondary" onClick={() => setAudit(item)}>{t('Audit history')}</button>
        </div>
      </article>)}
      <Pager data={data} setPage={setPage} />
    </section>
    {action && <AdminAction action={action} onClose={() => setAction(null)} onSaved={() => { setAction(null); refresh() }} />}
    {audit && <Audit wallet={audit} onClose={() => setAudit(null)} />}
  </main>
}
