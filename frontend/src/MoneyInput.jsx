import { normalizeDigits, useLocale } from './locale'

function format(digits, language) {
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return language === 'fa' ? grouped.replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]) : grouped
}

export default function MoneyInput({ value, onValue, ...props }) {
  const { language } = useLocale()
  function change(event) {
    const field = event.target
    const raw = normalizeDigits(field.value)
    // Reject invalid edits as a whole so pasting a decimal cannot multiply the price.
    if (/[^0-9,٬]/.test(raw)) return
    const digits = raw.replace(/[,٬]/g, '')
    if (digits.length > 17) return
    const right = raw.slice(field.selectionStart).replace(/[,٬]/g, '').length
    const formatted = format(digits, language)
    field.value = formatted
    const caret = formatted.length - right - Math.floor(right / 3)
    field.setSelectionRange(Math.max(0, caret), Math.max(0, caret))
    onValue(digits)
  }
  function skipComma(event) {
    const field = event.currentTarget
    const pos = field.selectionStart
    if (pos !== field.selectionEnd) return
    if (event.key === 'Backspace' && field.value[pos - 1] === ',') field.setSelectionRange(pos - 1, pos - 1)
    if (event.key === 'Delete' && field.value[pos] === ',') field.setSelectionRange(pos + 1, pos + 1)
  }
  return <input {...props} inputMode="numeric" dir="ltr" value={format(value, language)}
    onChange={change} onKeyDown={skipComma} />
}
