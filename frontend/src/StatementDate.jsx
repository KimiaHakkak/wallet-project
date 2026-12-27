import { useRef, useState } from 'react'
import { useLocale, statementDate } from './locale'

const day = 86400000
const iso = time => new Date(time).toISOString().slice(0, 10)
const min = '1900-01-01'
const max = '9999-12-30'

export default function StatementDate({ name, label, initial }) {
  const { language } = useLocale()
  const fa = language === 'fa'
  const trigger = useRef(null)
  const dialog = useRef(null)
  const [value, setValue] = useState(initial)
  const [visible, setVisible] = useState(initial)
  const format = statementDate(language, { dateStyle: 'medium' })
  const number = statementDate(language, { day: 'numeric', numberingSystem: 'latn' })
  const dayOfMonth = time => Number(number.formatToParts(time).find(p => p.type === 'day').value)
  // Work with UTC midnights so changing calendars never changes the submitted day.
  const current = Date.parse(visible)
  const first = current - (dayOfMonth(current) - 1) * day
  let count = 28
  while (dayOfMonth(first + count * day) !== 1 && count < 31) count++
  const offset = (new Date(first).getUTCDay() + (fa ? 1 : 0)) % 7
  const weekdays = fa ? ['ش','ی','د','س','چ','پ','ج'] : ['Su','Mo','Tu','We','Th','Fr','Sa']
  const title = statementDate(language, { month: 'long', year: 'numeric' })
  const heading = fa
    ? ['month', 'year'].map(type => title.formatToParts(first).find(p => p.type === type).value).join('     ')
    : title.format(first)
  const digits = new Intl.NumberFormat(fa ? 'fa-IR' : 'en-GB')

  function open() {
    setVisible(value)
    const popup = dialog.current
    popup.showModal()
    requestAnimationFrame(() => {
      if (!popup.open) return
      const rect = trigger.current.getBoundingClientRect()
      const left = fa ? rect.right - popup.offsetWidth : rect.left
      const top = rect.bottom + 6 + popup.offsetHeight <= window.innerHeight
        ? rect.bottom + 6 : rect.top - popup.offsetHeight - 6
      popup.style.left = Math.max(8, Math.min(left, window.innerWidth - popup.offsetWidth - 8)) + 'px'
      popup.style.top = Math.max(8, top < 8 ? (window.innerHeight - popup.offsetHeight) / 2 : top) + 'px'
      popup.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true })
    })
  }

  return <div className="statement-field">
    <span id={name + '-label'}>{label}</span>
    <input type="hidden" name={name} value={value} />
    <button className="date-trigger" type="button" ref={trigger} onClick={open} aria-haspopup="dialog"
      id={name + '-date'} aria-labelledby={name + '-label ' + name + '-date'}>
      {format.format(Date.parse(value))}
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
        <rect x="3" y="5" width="18" height="16" rx="4"/><path d="M3 10h18M8 3v4M16 3v4"/>
      </svg>
    </button>
    <dialog className="statement-calendar" ref={dialog} aria-label={label}
      onClick={e => { if (e.target === dialog.current) dialog.current.close() }}>
      <div className="calendar-body">
        <div className="calendar-head">
          <button type="button" aria-label={fa ? 'ماه قبل' : 'Previous month'} disabled={first <= Date.parse(min)}
            onClick={() => setVisible(iso(first - day))}><i /></button>
          <strong aria-live="polite">{heading}</strong>
          <button type="button" aria-label={fa ? 'ماه بعد' : 'Next month'} disabled={first + count * day > Date.parse(max)}
            onClick={() => setVisible(iso(first + count * day))}><i /></button>
        </div>
        <div className="calendar-grid">
          {weekdays.map((text, i) => <span key={text} className={i === (fa ? 6 : 5) ? 'friday' : ''}>{text}</span>)}
          {Array.from({ length: count }, (_, i) => {
            const time = first + i * day
            const date = iso(time)
            return <button key={date} type="button" aria-pressed={value === date} aria-label={format.format(time)}
              disabled={time < Date.parse(min) || time > Date.parse(max)}
              className={new Date(time).getUTCDay() === 5 ? 'friday' : ''}
              style={i === 0 ? { gridColumnStart: offset + 1 } : undefined}
              onClick={() => { setValue(date); dialog.current.close() }}>{digits.format(i + 1)}</button>
          })}
        </div>
      </div>
    </dialog>
  </div>
}
