import { useEffect, useState } from 'react'
import { Context } from './locale'
import { persian } from './translations'


function preference(key, fallback) {
  try { return localStorage.getItem(key) || fallback } catch { return fallback }
}
export function Preferences({ children }) {
  const [language, updateLanguage] = useState(() => preference('wallet-language-choice', 'fa') === 'en' ? 'en' : 'fa')
  function setLanguage(next) {
    updateLanguage(next)
    try { localStorage.setItem('wallet-language-choice', next) } catch { /* Storage can be disabled. */ }
  }
  const [theme, setTheme] = useState(() => {
    const saved = preference('wallet-theme', '')
    return ['dark', 'light'].includes(saved) ? saved : window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  })
  useEffect(() => {
    document.documentElement.lang = language
    document.documentElement.dir = language === 'fa' ? 'rtl' : 'ltr'
    document.title = language === 'fa' ? persian['Credit Wallet'] : 'Credit Wallet'
  }, [language])
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.style.colorScheme = theme
    try { localStorage.setItem('wallet-theme', theme) } catch { /* Storage can be disabled. */ }
  }, [theme])
  const t = (text) => language === 'fa' ? persian[text] || text : text
  const errorText = (text) => {
    if (language !== 'fa') return text
    if (persian[text]) return persian[text]
    // Django may join multiple password validation messages.
    const parts = text.match(/[^.!?]+[.!?]?/g) || []
    const translated = parts.map(part => persian[part.trim()])
    return translated.length && translated.every(Boolean) ? translated.join(' ') : 'اطلاعات واردشده معتبر نیست یا درخواست انجام نشد. ورودی‌ها را بررسی و دوباره تلاش کنید.'
  }
  const locale = language === 'fa' ? 'fa-IR' : 'en-US'
  const money = (value) => new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(String(value).split('.')[0])
  const date = (value) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
  return <Context.Provider value={{ language, setLanguage, theme, setTheme, t, errorText, money, date }}>{children}</Context.Provider>
}
