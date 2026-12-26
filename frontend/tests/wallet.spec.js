import { test, expect } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('wallet-language-choice')) localStorage.setItem('wallet-language-choice', 'en')
  })
})

const initial = () => ({
  wallet: { credit_limit: '5000000', outstanding_debt: '0', available_credit: '5000000', status: 'ACTIVE', currency: 'IRR' },
  merchants: [{ id: '1', name: 'Campus Bookshop' }],
  transactions: [],
})

test('registration form and server error are usable', async ({ page }) => {
  await page.route('**/api/session/', route => route.fulfill({ json: { user: null, demo: true, csrfToken: 'test' } }))
  await page.route('**/api/register/', route => route.fulfill({ status: 409, json: { error: 'Username already exists.' } }))
  await page.goto('/')
  await page.getByRole('button', { name: 'New here? Create a wallet' }).click()
  await expect(page.getByRole('heading', { name: 'Create your wallet' })).toBeVisible()
  await page.getByLabel('Username', { exact: true }).fill('student')
  await page.getByLabel('Email', { exact: true }).fill('student@example.invalid')
  await page.getByLabel('Password', { exact: true }).fill('StrongPassword123!')
  await page.getByRole('button', { name: 'Create demo wallet' }).click()
  await expect(page.getByRole('alert')).toHaveText('Username already exists.')
  await expect(page.locator('.snackbar')).toHaveCSS('position', 'fixed')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy()
})

test('purchase, repayment, and responsive history', async ({ page }, info) => {
  const data = initial()
  await mockHistory(page, data)
  await page.route('**/api/session/', route => route.fulfill({ json: { user: { username: 'Kimia' }, demo: true, csrfToken: 'test' } }))
  await page.route('**/api/wallet/', route => route.fulfill({ json: data }))
  await page.route('**/api/purchases/', async route => {
    const payload = route.request().postDataJSON()
    expect(payload.amount).toBe('800000')
    expect(payload.idempotency_key).toMatch(/^[0-9a-f-]{36}$/)
    data.wallet.outstanding_debt = '800000'
    data.wallet.available_credit = '4200000'
    data.transactions.unshift({ id: '1', type: 'PURCHASE', amount: '800000', merchant: 'Campus Bookshop', posted_at: '2026-10-12T10:00:00Z' })
    await route.fulfill({ status: 201, json: { transaction: data.transactions[0] } })
  })
  await page.route('**/api/repayments/', async route => {
    expect(route.request().postDataJSON().amount).toBe('300000')
    data.wallet.outstanding_debt = '500000'
    data.wallet.available_credit = '4500000'
    data.transactions.unshift({ id: '2', type: 'REPAYMENT', amount: '300000', merchant: null, posted_at: '2026-10-12T11:00:00Z' })
    await route.fulfill({ status: 201, json: { transaction: data.transactions[0] } })
  })
  await page.goto('/')
  await expect(page.getByText('A fresh start.')).toBeVisible()
  const price = page.getByLabel('Amount in rials')
  await price.pressSequentially('8a0b0000')
  await expect(price).toHaveValue('800,000')
  await page.getByRole('button', { name: 'Confirm purchase' }).click()
  await expect(page.getByText('Purchase recorded. Your wallet is up to date.')).toBeVisible()
  await expect(page.locator('.big-number')).toContainText('4,200,000')
  await page.getByRole('button', { name: 'Repay', exact: true }).click()
  await page.getByLabel('Amount in rials').fill('300000')
  await page.getByRole('button', { name: 'Simulate repayment' }).click()
  await expect(page.locator('.big-number')).toContainText('4,500,000')
  await expect(page.locator('.transaction')).toHaveCount(2)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy()
  await page.screenshot({ path: info.outputPath('wallet.png'), fullPage: true })
})

test('retry after ambiguous network response reuses the request key', async ({ page }) => {
  const data = initial()
  await mockHistory(page, data)
  let firstKey
  let calls = 0
  await page.route('**/api/session/', route => route.fulfill({ json: { user: { username: 'Student' }, demo: true, csrfToken: 'test' } }))
  await page.route('**/api/wallet/', route => route.fulfill({ json: data }))
  await page.route('**/api/purchases/', async route => {
    const body = route.request().postDataJSON()
    calls++
    if (calls === 1) { firstKey = body.idempotency_key; await route.abort() }
    else { expect(body.idempotency_key).toBe(firstKey); await route.fulfill({ json: { transaction: {} } }) }
  })
  await page.goto('/')
  await page.getByLabel('Amount in rials').fill('100')
  await page.getByRole('button', { name: 'Confirm purchase' }).click()
  await expect(page.getByRole('alert')).toContainText('Could not connect')
  await page.getByRole('button', { name: 'Confirm purchase' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Purchase recorded' })).toContainText('Purchase recorded')
  expect(calls).toBe(2)
})

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.route('**/api/credit-requests/**', route => route.fulfill({ json: { items: [], page: 1, pages: 1, total: 0 } }))
})

async function mockHistory(page, data) {
  await page.route('**/api/transactions/**', route => {
    const params = new URL(route.request().url()).searchParams
    let rows = data.transactions.filter(item => !params.get('type') || item.type === params.get('type'))
    if (params.get('q')) rows = rows.filter(item => (item.merchant || '').toLowerCase().includes(params.get('q').toLowerCase()))
    const pageNumber = Number(params.get('page') || 1)
    return route.fulfill({ json: { transactions: rows.slice((pageNumber - 1) * 20, pageNumber * 20), total: rows.length, page: pageNumber, pages: Math.max(1, Math.ceil(rows.length / 20)) } })
  })
}

test('Persian, dark theme, help keyboard access, and saved preferences', async ({ page }, info) => {
  await page.route('**/api/session/', route => route.fulfill({ json: { user: null, demo: true, csrfToken: 'test' } }))
  await page.goto('/')
  await page.getByRole('button', { name: 'Switch to Persian' }).click()
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  await expect(page.locator('html')).toHaveAttribute('lang', 'fa')
  await expect(page.getByRole('heading', { name: 'خوش آمدید' })).toBeVisible()
  await page.getByRole('button', { name: 'حالت تیره' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.getByRole('button', { name: 'راهنما', exact: true }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'راهنمای کیف پول' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'راهنما', exact: true })).toBeFocused()
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
  await page.screenshot({ path: info.outputPath('persian-dark-auth.png'), fullPage: true })
  await page.getByRole('button', { name: 'Switch to English' }).click()
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr')
})

test('Persian digits and localized errors', async ({ page }) => {
  const data = initial()
  await mockHistory(page, data)
  await page.route('**/api/session/', route => route.fulfill({ json: { user: { username: 'Kimia' }, demo: true, csrfToken: 'test' } }))
  await page.route('**/api/wallet/', route => route.fulfill({ json: data }))
  await page.route('**/api/purchases/', route => {
    expect(route.request().postDataJSON().amount).toBe('800000')
    return route.fulfill({ status: 400, json: { error: 'This purchase exceeds your available credit.' } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Switch to Persian' }).click()
  await page.getByLabel('مبلغ به ریال').fill('۸۰۰۰۰۰')
  await page.getByRole('button', { name: 'تأیید خرید' }).click()
  await expect(page.getByRole('alert')).toHaveText('مبلغ خرید از اعتبار قابل استفاده شما بیشتر است.')
})

test('search, type filter, partial refund and Persian dark dashboard', async ({ page }, info) => {
  const data = initial()
  data.wallet.outstanding_debt = '800000'
  data.wallet.available_credit = '4200000'
  data.transactions = [{ id: '1', type: 'PURCHASE', amount: '800000', remaining_refundable: '800000', merchant: 'Campus Bookshop', posted_at: '2026-10-12T10:00:00Z' }]
  await mockHistory(page, data)
  await page.route('**/api/session/', route => route.fulfill({ json: { user: { username: 'Kimia' }, demo: true, csrfToken: 'test' } }))
  await page.route('**/api/wallet/', route => route.fulfill({ json: data }))
  await page.route('**/api/refunds/', route => {
    const payload = route.request().postDataJSON()
    expect(payload.original_transaction_id).toBe('1')
    expect(payload.amount).toBe('300000')
    data.transactions[0].remaining_refundable = '500000'
    data.transactions.unshift({ id: '2', type: 'REFUND', amount: '300000', merchant: 'Campus Bookshop', posted_at: '2026-10-12T11:00:00Z' })
    data.wallet.outstanding_debt = '500000'
    data.wallet.available_credit = '4500000'
    return route.fulfill({ status: 201, json: { transaction: data.transactions[0] } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Refund purchase' }).click()
  await page.getByRole('dialog').getByLabel('Amount in rials').fill('300000')
  await page.getByRole('button', { name: 'Confirm refund' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('.big-number')).toContainText('4,500,000')
  await expect(page.locator('.transaction')).toHaveCount(2)
  await page.getByLabel('Transaction type').selectOption('REFUND')
  await expect(page.locator('.transaction')).toHaveCount(1)
  await page.getByLabel('Search merchant').fill('no matching store')
  await expect(page.locator('.history-filters button')).toHaveCount(0)
  await expect(page.getByText('No matching transactions')).toBeVisible()
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(page.locator('.transaction')).toHaveCount(2)
  await page.getByRole('button', { name: 'Switch to Persian' }).click()
  await page.getByRole('button', { name: 'حالت تیره' }).click()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
  await page.screenshot({ path: info.outputPath('persian-dark-dashboard.png'), fullPage: true })
})
