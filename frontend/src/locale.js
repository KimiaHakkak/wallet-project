import { createContext, useContext } from 'react'
export const Context = createContext(null)
export function useLocale() { return useContext(Context) }
export function normalizeDigits(value) {
  return value.replace(/[۰-۹٠-٩]/g, digit => String(digit.charCodeAt(0) - (digit >= '۰' ? 1776 : 1632)))
}