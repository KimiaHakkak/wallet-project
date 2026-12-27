import { createContext, useContext, useState, useCallback } from 'react'
export const Context = createContext(null)
export function useLocale() { return useContext(Context) }
export function normalizeDigits(value) {
  return value.replace(/[۰-۹٠-٩]/g, digit => String(digit.charCodeAt(0) - (digit >= '۰' ? 1776 : 1632)))
}
export const ErrorContext = createContext(null)
export function useError() {
  const showError = useContext(ErrorContext)
  const [error, update] = useState('')
  const setError = useCallback(message => {
    update(message)
    if (message) showError(message)
  }, [showError])
  return [error, setError]
}

export function statementDate(language, options) {
  return new Intl.DateTimeFormat(language === 'fa' ? 'fa-IR-u-ca-persian' : 'en-GB-u-ca-gregory', {
    timeZone: 'UTC', ...options,
  })
}
