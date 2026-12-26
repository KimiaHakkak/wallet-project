import { useCallback, useEffect, useRef, useState } from 'react'
import { useError } from './locale'
import { api } from './api'
import MoneyInput from './MoneyInput'
import { useLocale } from './locale'
import Modal from './Modal'

function Pager({ data, setPage }) {
  const { t, money } = useLocale()
  return data && <div className="pagination"><button className="secondary" disabled={data.page <= 1} onClick={() => setPage(data.page - 1)}>{t('Previous')}</button><span>{money(data.page)} / {money(data.pages)}</span><button className="secondary" disabled={data.page >= data.pages} onClick={() => setPage(data.page + 1)}>{t('Next')}</button></div>
}

function RequestCard({ item, children }) {
  const { t, money, date } = useLocale()
  return <article className="workflow-item request-row">
    <div className="request-meta">
      <strong>{money(item.requested_limit)} {t('IRR')}</strong>
      <p className="muted"><bdi>{item.username}</bdi></p>
      <time dateTime={item.created_at}>{date(item.created_at)}</time>
    </div>
    <div className="request-description">
      <p className="user-reason">{item.reason}</p>
      {item.decision_reason && <p className="notice"><bdi>{item.reviewed_by}</bdi> · {date(item.reviewed_at)}<br /><bdi>{item.decision_reason}</bdi></p>}
    </div>
    <div className="request-end">
      <span className="status" data-state={item.status}>{t(item.status)}</span>
      {children}
    </div>
  </article>
}

function RequestAction({ action, onClose, onUpdated, onConflict }) {
  const { item, cancel } = action
  const { t, money } = useLocale()
  const [amount, setAmount] = useState(item.requested_limit.split('.')[0])
  const [reason, setReason] = useState(item.reason)
  const [busy, setBusy] = useState(false)
  const [, setError] = useError()

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      const result = await api('credit-requests/' + item.id + '/update', {
        revision: item.revision,
        ...(cancel ? { action: 'cancel' } : { action: 'edit', requested_limit: amount, reason: reason.trim() }),
      })
      onUpdated(result.request)
    } catch (err) {
      setError(err.message)
      if (err.status === 409 || err.status === 404) onConflict()
    } finally { setBusy(false) }
  }

  return <Modal title={t(cancel ? 'Cancel request?' : 'Edit request')} onClose={onClose} busy={busy}>
    <form onSubmit={submit}>
      {cancel ? <>
        <strong>{money(item.requested_limit)} {t('IRR')}</strong>
        <p className="user-reason">{item.reason}</p>
        <p className="muted">{t('This request will stay in your history and cannot be reopened.')}</p>
      </> : <>
        <label>{t('Requested total limit (rials)')}<MoneyInput value={amount} onValue={setAmount} disabled={busy} required /></label>
        <label>{t('Reason')}<textarea value={reason} onChange={event => setReason(event.target.value)} maxLength={500} required disabled={busy} /></label>
      </>}
      <div className="workflow-buttons">
        <button className={cancel ? 'primary cancel-confirm' : 'primary'} disabled={busy}>
          {t(busy ? 'Please wait…' : cancel ? 'Confirm cancellation' : 'Save changes')}
        </button>
        <button type="button" className="secondary" disabled={busy} onClick={onClose}>{t(cancel ? 'Keep request' : 'Close')}</button>
      </div>
    </form>
  </Modal>
}

export function CreditRequests({ wallet, onChanged }) {
  const { t } = useLocale()
  const [data, setData] = useState(null)
  const [page, setPage] = useState(1)
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useError()
  const [action, setAction] = useState(null)
  const [success, setSuccess] = useState(false)
  const pending = useRef(null)
  const load = useCallback(async () => {
    try { setData(await api('credit-requests', undefined, { page })); setError('') }
    catch (err) { setError(err.message) }
  }, [page, setError])
  useEffect(() => {
    let active = true
    api('credit-requests', undefined, { page })
      .then(result => { if (active) { setData(result); setError('') } })
      .catch(err => { if (active) setError(err.message) })
    return () => { active = false }
  }, [page, setError])
  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const payload = { requested_limit: amount, reason: reason.trim() }
    const signature = JSON.stringify(payload)
    if (pending.current?.signature !== signature) pending.current = { signature, key: crypto.randomUUID() }
    setBusy(true); setError(''); setSuccess(false)
    try {
      await api('credit-requests', { ...payload, idempotency_key: pending.current.key })
      pending.current = null; setAmount(''); setReason(''); setSuccess(true); setPage(1)
      if (page === 1) await load()
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }
  return <div className="content-grid credit-grid">
    <section className="panel request-form">
      <h2>{t('Request credit')}</h2>
      <div className="request-info">
      <p className="muted">{t('Request your desired total limit, not an additional amount. An administrator will review it.')}</p>
      </div>
      <form className="credit-form" onSubmit={submit}>
        <label>{t('Requested total limit (rials)')}<MoneyInput value={amount} onValue={setAmount} required disabled={busy} /></label>
        <label>{t('Reason')}<textarea maxLength={500} value={reason} onChange={e => setReason(e.target.value)} required disabled={busy} /></label>
      <div className="form-message">
      {success && <p className="notice success" role="status">{t('Credit request submitted for review.')}</p>}
      </div>
        <button className="primary" disabled={busy || wallet.status !== 'ACTIVE'}>{t(busy ? 'Please wait…' : 'Submit credit request')}</button>
      </form>
    </section>
    <section className="panel requests">
      <div className="section-heading"><h2>{t('Your requests')}</h2><button className="secondary" disabled={busy} onClick={() => { load(); onChanged() }}>{t('Refresh')}</button></div>
      <div className="records" key={page}>
    {!data && !error && <p role="status">{t('Loading…')}</p>}
    {data?.items.length === 0 && <p className="muted">{t('No credit requests yet.')}</p>}
        {data?.items.map(item => <RequestCard key={item.id} item={item}>
          {item.status === 'PENDING' && <div className="workflow-buttons">
            <button className="secondary" disabled={busy || wallet.status !== 'ACTIVE'} onClick={() => setAction({ item, cancel: false })}>{t('Edit request')}</button>
            <button className="secondary cancel-request" disabled={busy} onClick={() => setAction({ item, cancel: true })}>{t('Cancel request')}</button>
          </div>}
        </RequestCard>)}
      </div>
      <Pager data={data} setPage={setPage} />
    </section>
    {action && <RequestAction action={action} onClose={() => setAction(null)}
      onUpdated={updated => {
        setAction(null)
        setSuccess(false)
        setData(current => ({ ...current, items: current.items.map(row => row.id === updated.id ? updated : row) }))
      }}
      onConflict={() => { setAction(null); load(); onChanged() }} />}
  </div>
}

function AdminAction({ action, onClose, onSaved }) {
  const { t, money } = useLocale()
  const [reason, setReason] = useState('')
  const [amount, setAmount] = useState(action.item.credit_limit?.split('.')[0] || '')
  const [busy, setBusy] = useState(false)
  const [, setError] = useError()
  async function submit(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError('')
    try {
      if (action.type === 'review') {
        await api('admin/credit-requests/' + action.item.id + '/review', { reason, decision: action.decision, revision: action.item.revision })
      } else {
        await api('admin/wallets/' + action.item.id + '/edit', {
          reason, action: action.type,
          ...(action.type === 'limit' ? { credit_limit: amount, expected_limit: action.item.credit_limit }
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
      {action.type === 'limit' && <label>{t('New total limit (rials)')}<MoneyInput required value={amount} onValue={setAmount} disabled={busy} /></label>}
      <label>{t('Decision reason')}<textarea maxLength={500} required value={reason} onChange={e => setReason(e.target.value)} disabled={busy} /></label>
      <button className="primary" disabled={busy}>{t(busy ? 'Please wait…' : 'Confirm decision')}</button>
    </form>
  </Modal>
}

function Audit({ wallet, onClose }) {
  const { t, date, money } = useLocale()
  const [kind, setKind] = useState('limit')
  const [page, setPage] = useState(1)
  const [data, setData] = useState(null)
  const [error, setError] = useError()
  useEffect(() => {
    let active = true
    api('admin/wallets/' + wallet.id + '/audit', undefined, { kind, page })
      .then(result => { if (active) { setData(result); setError('') } })
      .catch(err => { if (active) setError(err.message) })
    return () => { active = false }
  }, [wallet.id, kind, page, setError])
  return <Modal title={t('Audit history')} onClose={onClose}>
    <p><bdi>{wallet.username}</bdi></p>
    <label>{t('History type')}<select value={kind} onChange={e => { setKind(e.target.value); setPage(1); setData(null) }}><option value="limit">{t('Credit limits')}</option><option value="status">{t('Wallet status')}</option></select></label>
    <div className="records audit-records" key={kind + page}>
    {!data && !error && <p role="status">{t('Loading…')}</p>}
    {data?.items.length === 0 && <p>{t('No changes yet.')}</p>}
    {data?.items.map(item => <article className="workflow-item" key={item.id}>
      <strong>{kind === 'limit' ? money(item.before) : t(item.before)} → {kind === 'limit' ? money(item.after) : t(item.after)}</strong>
      <p className="muted"><bdi>{item.actor}</bdi> · {date(item.created_at)}</p><p className="user-reason">{item.reason}</p>
    </article>)}
    </div>
    <Pager data={data} setPage={setPage} />
  </Modal>
}

export function AdminDashboard() {
  const { t, money } = useLocale()
  const [tab, setTab] = useState('requests')
  const [status, setStatus] = useState('PENDING')
  const [queries, setQueries] = useState({ requests: '', wallets: '' })
  const query = queries[tab]
  const [page, setPage] = useState(1)
  const [data, setData] = useState(null)
  const [error, setError] = useError()
  const [revision, setRevision] = useState(0)
  const [action, setAction] = useState(null)
  const [audit, setAudit] = useState(null)
  useEffect(() => {
    let active = true
    const timer = setTimeout(() => {
      const params = { page, q: query.trim() }
      if (tab === 'requests') params.status = status
      api(tab === 'requests' ? 'admin/credit-requests' : 'admin/wallets', undefined, params)
        .then(result => { if (active) { setData(result); setError('') } })
        .catch(err => { if (active) { setError(err.message); setData(null) } })
    }, query ? 220 : 0)
    return () => { active = false; clearTimeout(timer) }
  }, [tab, status, query, page, revision, setError])
  function refresh() { setData(null); setRevision(value => value + 1) }
  return <main className="page">
    <div className="page-heading"><h1>{t('Admin dashboard')}</h1><button className="secondary" onClick={refresh}>{t('Refresh')}</button></div>
    <p className="muted">{t('Review credit requests and manage wallets. Every change requires a reason.')}</p>
    <div className="tabs">{['requests', 'wallets'].map(value => <button key={value} aria-pressed={tab === value} className={tab === value ? 'selected' : ''} onClick={() => { if (tab === value) return; setTab(value); setPage(1); setData(null) }}>{t(value === 'requests' ? 'Credit requests' : 'Users and wallets')}</button>)}</div>
    <section className="panel workflow-panel">
      <div className="admin-filters">
        {tab === 'requests' && <label>{t('Request status')}
          <select value={status} onChange={e => { setStatus(e.target.value); setPage(1); setData(null) }}>
            {['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', ''].map(value => <option key={value} value={value}>{t(value || 'All requests')}</option>)}
          </select>
        </label>}
        <label>{t(tab === 'requests' ? 'Search username, email or reason' : 'Search username or email')}
          <span className="merchant-search">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="10" cy="10" r="7" /><path d="m15 15 6 6" /></svg>
            <input type="search" value={query} maxLength={100} onChange={event => {
              setQueries({ ...queries, [tab]: event.target.value })
              setPage(1)
              setData(null)
              setError('')
            }} />
          </span>
        </label>
      </div>
      <div className="records" key={tab + status + query + page}>
      {!data && !error && <p role="status">{t('Loading…')}</p>}
      {data?.items.length === 0 && <p className="muted">{t('No results.')}</p>}
      {data?.items.map(item => tab === 'requests' ? <RequestCard key={item.id} item={item}>
        {item.status === 'PENDING' && <div className="workflow-buttons"><button className="primary" onClick={() => setAction({ type: 'review', item, decision: 'APPROVED' })}>{t('Approve request')}</button><button className="secondary" onClick={() => setAction({ type: 'review', item, decision: 'REJECTED' })}>{t('Reject request')}</button></div>}
      </RequestCard> : <article className="workflow-item wallet-row" key={item.id}>
        <div className="wallet-meta"><div className="workflow-row"><strong><bdi>{item.username}</bdi></strong><span className="status">{t(item.status)}</span></div>
        <p className="muted"><bdi>{item.email}</bdi></p>
        <p>{t('Total credit limit')}: {money(item.credit_limit)} {t('IRR')} · {t('Outstanding debt')}: {money(item.outstanding_debt)} {t('IRR')}</p></div>
        <div className="workflow-buttons">
          <button className="secondary" disabled={item.status === 'CLOSED'} onClick={() => setAction({ type: 'limit', item })}>{t('Change credit limit')}</button>
          <button className="secondary" disabled={item.status === 'CLOSED'} onClick={() => setAction({ type: 'status', item })}>{t(item.status === 'ACTIVE' ? 'Freeze wallet' : 'Unfreeze wallet')}</button>
          <button className="secondary" onClick={() => setAudit(item)}>{t('Audit history')}</button>
        </div>
      </article>)}
      </div>
      <Pager data={data} setPage={setPage} />
    </section>
    {action && <AdminAction action={action} onClose={() => setAction(null)} onSaved={() => { setAction(null); refresh() }} />}
    {audit && <Audit wallet={audit} onClose={() => setAudit(null)} />}
  </main>
}
