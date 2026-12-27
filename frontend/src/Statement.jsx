import StatementDate from './StatementDate'
import { useEffect, useState } from 'react'
import { useError, useLocale, statementDate } from './locale'
import { api } from './api'
import './Statement.css'

const series = ['purchases', 'repayments', 'refunds']
const names = ['PURCHASE', 'REPAYMENT', 'REFUND']

function recent() {
  const end = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tehran' }).format(new Date())
  const start = new Date(end)
  start.setUTCDate(start.getUTCDate() - 29)
  return { start: start.toISOString().slice(0, 10), end }
}

function Chart({ days }) {
  const { t, money, language } = useLocale()
  const last = days.length - 1
  const [index, select] = useState(last)
  const date = statementDate(language, { dateStyle: 'medium' })
  const label = i => date.format(new Date(days[i].date))
  const totals = series.map(key => days.reduce((sum, day) => sum + BigInt(day[key].split('.')[0]), 0n))
  const peak = Math.max(...days.flatMap(day => series.map(key => Number(day[key]))))
  const ceiling = Math.max(4, Math.ceil(peak / 4) * 4)
  const x = i => last ? i * 1000 / last : 500
  const y = value => 250 - Number(value) / ceiling * 240
  return <>
    <div className="statement-values">{series.map((key, i) =>
      <div key={key} className={key}><span>{t(names[i])}</span>
        <strong>{money(totals[i])} {t('IRR')}</strong>
      </div>)}</div>
    <div className="statement-graph" dir="ltr">
      <div className="statement-scale">{[4, 3, 2, 1, 0].map(n => <span key={n}>{money(ceiling * n / 4)}</span>)}</div>
      <div className="statement-plot" onPointerMove={event => {
        const rect = event.currentTarget.getBoundingClientRect()
        select(Math.max(0, Math.min(last, Math.round((event.clientX - rect.left) / rect.width * last))))
      }}>
        <svg viewBox="0 0 1000 260" preserveAspectRatio="none" role="img" aria-label={t('Account statement')}>
          {[10, 70, 130, 190, 250].map(row => <path key={row} d={'M0 ' + row + 'h1000'} stroke="var(--line)" />)}
          <path d={'M' + x(index) + ' 10v240'} stroke="currentColor" opacity=".45" strokeDasharray="4 4" />
          {series.map((key, i) => <polyline key={key} className={key} stroke="var(--ink)" strokeWidth="3"
            fill="none" strokeLinejoin="round" vectorEffect="non-scaling-stroke" strokeDasharray={['none','9 5','2 5'][i]}
            points={days.map((day, j) => x(j) + ',' + y(day[key])).join(' ')} />)}
        </svg>
        {series.map(key => <i key={key} className={key} style={{ left: x(index)/10 + '%', top: y(days[index][key])/2.6 + '%' }} />)}
      </div>
      <div className="statement-dates"><span>{label(0)}</span>{last > 0 && <span>{label(last)}</span>}</div>
    </div>
    {!peak && <p className="muted">{t('No activity in this period.')}</p>}
    <div className="statement-day">
      <strong>{label(index)}</strong>
      {series.map((key,i) => <span key={key} className={key}>{t(names[i])} · {money(days[index][key])} {t('IRR')}</span>)}
    </div>
    {last > 0 && <input type="range" dir="ltr" min="0" max={last} value={index} aria-label={t('Statement day')}
      aria-valuetext={label(index)} onChange={e => select(Number(e.target.value))} />}
  </>
}

export default function Statement({ user }) {
  const { t } = useLocale()
  const [, setError] = useError()
  const [range, setRange] = useState(recent)
  const [accounts, setAccounts] = useState([])
  const [days, setDays] = useState(null)
  const [busy, setBusy] = useState(true)
  useEffect(() => {
    let active = true
    api('statement', undefined, range)
      .then(data => {
        if (!active) return
        setAccounts(data.accounts ?? [])
        setDays(data.days)
      })
      .catch(error => { if (active) setError(error.message) })
      .finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [range, setError])

  function submit(event) {
    event.preventDefault()
    const { start, end } = Object.fromEntries(new FormData(event.currentTarget))
    if (start > end || new Date(end) - new Date(start) > 365 * 86400000) {
      setError('Choose a date range of 1 to 366 days.')
      return
    }
    setDays(null)
    setBusy(true)
    setRange({ ...range, start, end })
  }
  return <main className="page statement">
    <div className="page-heading"><h1>{t('Account statement')}</h1></div>
    <section className="panel" aria-busy={busy}>
      <form onSubmit={submit}>
        {user.is_staff && <label className="statement-field">{t('Report for')}
          <select value={range.user_id ?? ''} onChange={event => {
            const id = event.target.value
            setDays(null)
            setBusy(true)
            const { start, end } = range
            setRange(id ? { start, end, user_id: id } : { start, end })
          }}>
            <option value="">{t('My wallet')} · {user.username}</option>
            {accounts.map(account => <option key={account.id} value={account.id}>{account.username}</option>)}
          </select>
        </label>}
        <StatementDate name="start" label={t('Start date')} initial={range.start} />
        <StatementDate name="end" label={t('End date')} initial={range.end} />
        <button className="primary" disabled={busy}>{t('Show statement')}</button>
      </form>
      <p className="muted">{t('Daily activity in IRR · Tehran time · Up to 366 days')}</p>
      {busy && <p role="status">{t('Loading your wallet…')}</p>}
      {days && <Chart days={days} />}
    </section>
  </main>
}
