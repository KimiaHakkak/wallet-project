import { test, expect } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('wallet-language-choice')) localStorage.setItem('wallet-language-choice', 'en')
  })
})

test('wallet panels stay aligned while lists load and fill', async ({ page }) => {
  const box = selector => page.locator(selector).boundingBox()
  let release
  const loading = new Promise(resolve => { release = resolve })
  const wallet = { status: 'ACTIVE', credit_limit: '5000000', available_credit: '4200000', outstanding_debt: '800000' }
  const rows = Array.from({ length: 20 }, (_, id) => ({
    id, type: 'PURCHASE', merchant: 'Campus Bookshop', amount: '40000', remaining_refundable: '40000',
    requested_limit: '5000000', status: 'APPROVED', reason: 'Books and tuition', username: 'Kimia',
    posted_at: '2026-10-12T10:00:00Z', created_at: '2026-10-12T10:00:00Z',
  }))
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/session/') return route.fulfill({ json: { user: { username: 'Kimia' }, demo: true } })
    if (path === '/api/wallet/') return route.fulfill({ json: { wallet, merchants: [{ id: '1', name: 'Campus Bookshop' }] } })
    await loading
    return route.fulfill({ json: { items: rows, transactions: rows, total: 20, page: 1, pages: 1 } })
  })
  await page.goto('/')
  await page.locator('.requests').waitFor()
  const positions = () => Promise.all(['.activity', '.requests', '.actions .primary', '.request-form'].map(box))
  const before = await positions()
  release()
  await expect(page.locator('.transaction')).toHaveCount(20)
  await expect(page.locator('.workflow-item')).toHaveCount(20)
  await page.getByRole('button', { name: 'Repay', exact: true }).click()
  expect(await positions()).toEqual(before)
  for (const selector of ['.history-body', '.records']) {
    expect(await page.locator(selector).evaluate(el => el.scrollHeight > el.clientHeight && el.clientHeight > 120)).toBeTruthy()
  }
})

test('sign-in and registration fill the viewport in both directions', async ({ page }) => {
  await page.route('**/api/session/', route => route.fulfill({ json: { user: null, demo: true } }))
  await page.goto('/')
  const mobile = page.viewportSize().width < 760
  for (const [width, height] of mobile ? [[320, 640], [390, 844], [760, 1024]] : [[768, 1024], [1440, 900], [1920, 1080]]) {
    await page.setViewportSize({ width, height })
    for (const selector of ['.language-button', '.auth-panel .text-button', '.language-button', '.auth-panel .text-button']) {
      await page.locator(selector).click()
      const fits = await page.locator('.auth-layout').evaluate(layout => {
        const rect = layout.getBoundingClientRect()
        const card = layout.querySelector('.auth-panel').getBoundingClientRect()
        const centered = Math.abs(card.left + card.right - rect.left - rect.right) < 2 &&
          Math.abs(card.top + card.bottom - rect.top - rect.bottom) < 2
        const root = document.documentElement
        return centered && layout.childElementCount === 1 && rect.left === 0 && rect.right === root.clientWidth &&
          rect.bottom + scrollY >= innerHeight - 1 && root.scrollWidth === root.clientWidth
      })
      expect(fits, 'viewport width ' + width).toBe(true)
    }
  }
})
