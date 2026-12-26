import { useEffect, useRef, useState } from 'react'
import { useError } from './locale'
import { api } from './api'
import MoneyInput from './MoneyInput'
import { useLocale } from './locale'
import Modal from './Modal'

function RefundForm({ entry, debt, onClose, onSaved }) {
  const { t, money } = useLocale()
  const remaining = BigInt(entry.remaining_refundable.split('.')[0])
  const owed = BigInt(debt.split('.')[0])
  const max = remaining < owed ? remaining : owed
  const [amount, setAmount] = useState(String(max))
  const [busy, setBusy] = useState(false)
  const [, setError] = useError()
  const pending = useRef(null)
  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const payload = { amount: amount, original_transaction_id: entry.id }
    const signature = JSON.stringify(payload)
    if (pending.current?.signature !== signature) pending.current = { signature, key: crypto.randomUUID() }
    setBusy(true)
    setError('')
    try {
      await api('refunds', { ...payload, idempotency_key: pending.current.key })
      onSaved()
      onClose()
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }
  return <Modal title={t('Refund purchase')} onClose={onClose} busy={busy}>
    <p className="muted">{t(entry.merchant || 'Purchase')}</p>
    <p className="refund-limit">{t('Refund limit today')}: <strong>{money(max)} {t('IRR')}</strong></p>
    <p className="hint">{t('Refunds reduce your debt. This demo cannot return more than your current outstanding debt.')}</p>
    <form onSubmit={submit}>
      <label>{t('Amount')}<MoneyInput aria-label={t('Amount in rials')} value={amount} onValue={setAmount} required disabled={busy} /></label>
      <button className="primary" disabled={busy || max <= 0}>{t(busy ? 'Processing…' : 'Confirm refund')}</button>
    </form>
  </Modal>
}

export default function History({ wallet, refresh, onChanged }) {
  const { t, money, date } = useLocale()
  const [result, setResult] = useState(null)
  
  const [filters, setFilters] = useState({ q: '', type: '', page: '1' })
  const [error, setError] = useError()
  const [refund, setRefund] = useState(null)
  const [notice, setNotice] = useState(false)
  const [retry, setRetry] = useState(0)
  // Tag results with their request inputs so stale pages are never actionable.
  const queryKey = JSON.stringify({ ...filters, q: filters.q.trim() })
  useEffect(() => {
    let active = true
    const timer = setTimeout(() => {
      api('transactions', undefined, JSON.parse(queryKey)).then(value => {
      if (active) { setResult({ value, queryKey, refresh, retry }); setError('') }
    }).catch(err => { if (active) setError(err.message) })
    }, filters.q ? 220 : 0)
    return () => { active = false; clearTimeout(timer) }
  }, [queryKey, refresh, retry, filters.q, setError])
  const ready = result?.queryKey === queryKey && result?.refresh === refresh && result?.retry === retry
  const data = ready ? result.value : null
  return <section className="panel activity">
    <div className="section-heading"><div><h2>{t('Recent activity')}</h2></div><span className="count">{data ? money(data.total) : '…'}</span></div>
    <div className="history-filters">
      <div className="merchant-search">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="10" cy="10" r="7" /><path d="m15 15 6 6" /></svg>
        <input type="search" aria-label={t('Search merchant')} placeholder={t('Search merchant')} maxLength={100}
          value={filters.q} onChange={event => setFilters({ ...filters, q: event.target.value, page: '1' })} />
      </div>
      <select aria-label={t('Transaction type')} value={filters.type} onChange={e => setFilters({ ...filters, type: e.target.value, page: '1' })}>
        <option value="">{t('All types')}</option>{['PURCHASE', 'REPAYMENT', 'REFUND'].map(kind => <option key={kind} value={kind}>{t(kind)}</option>)}
      </select>
    </div>
    <div className="history-body">
    {(filters.q || filters.type) && <button className="text-button clear-filter" onClick={() => { setFilters({ q: '', type: '', page: '1' }) }}>{t('Clear filters')}</button>}
    {notice && <p className="notice success history-notice" role="status">{t('Refund recorded. Your credit has been restored.')}</p>}
    {error ? <button className="secondary" onClick={() => { setError(''); setRetry(n => n + 1) }}>{t('Try again')}</button> :
      !data ? <p className="empty" role="status">{t('Loading transactions…')}</p> :
      !data.transactions.length ? <div className="empty"><span aria-hidden="true">↔</span><h3>{t(filters.q || filters.type ? 'No matching transactions' : 'A fresh start.')}</h3><p>{t(filters.q || filters.type ? 'Try another merchant name or transaction type.' : 'Your purchases and repayments will appear here.')}</p></div> :
      <div className="transaction-list">{data.transactions.map(entry => <article className="transaction" key={entry.id}>
        <span className={'transaction-icon ' + (entry.type === 'PURCHASE' ? '' : 'incoming')} aria-hidden="true">{entry.type === 'PURCHASE' ? '↗' : '↙'}</span>
        <div className="transaction-detail"><strong>{t(entry.merchant || (entry.type === 'REPAYMENT' ? 'Simulated repayment' : 'Refund'))}</strong><span>{date(entry.posted_at)} · {t(entry.type)}</span>
          {entry.type === 'PURCHASE' && <button className="refund-button" disabled={wallet.status === 'CLOSED' || Number(entry.remaining_refundable) <= 0 || Number(wallet.outstanding_debt) <= 0}
            onClick={() => { setRefund(entry); setNotice(false) }}>{t(Number(entry.remaining_refundable) <= 0 ? 'Fully refunded' : Number(wallet.outstanding_debt) <= 0 ? 'No debt to refund' : 'Refund purchase')}</button>}</div>
        <div className={'transaction-amount ' + (entry.type === 'PURCHASE' ? '' : 'positive')}><bdi>{entry.type === 'PURCHASE' ? '−' : '+'}{money(entry.amount)}</bdi><small>{t('IRR')} · {t('available credit')}</small></div>
      </article>)}</div>}
    </div>
    {data && <div className="pagination"><button className="secondary" disabled={data.page <= 1} onClick={() => setFilters({ ...filters, page: String(data.page - 1) })}>{t('Previous')}</button><span>{t('Page')} {money(data.page)} {t('of')} {money(data.pages)}</span><button className="secondary" disabled={data.page >= data.pages} onClick={() => setFilters({ ...filters, page: String(data.page + 1) })}>{t('Next')}</button></div>}
    {refund && <RefundForm entry={refund} debt={wallet.outstanding_debt} onClose={() => setRefund(null)} onSaved={() => { setNotice(true); onChanged() }} />}
  </section>
}
