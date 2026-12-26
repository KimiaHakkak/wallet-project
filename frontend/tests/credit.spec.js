import { test, expect } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('wallet-language-choice')) localStorage.setItem('wallet-language-choice', 'en')
  })
})

const empty = { items: [], total: 0, page: 1, pages: 1 }
const request = { id: '7', wallet_id: '1', username: 'student', requested_limit: '2000000', reason: 'Study expenses', status: 'PENDING', created_at: '2026-10-14T10:00:00Z', decision_reason: '', reviewed_by: null, reviewed_at: null }
const wallet = { id: '1', username: 'student', email: 'student@example.invalid', credit_limit: '0.00', outstanding_debt: '0', available_credit: '0', currency: 'IRR', status: 'ACTIVE' }

async function setup(page, staff = false) {
  await page.route('**/api/session/', route => route.fulfill({ json: { user: { username: 'student', is_staff: staff }, csrfToken: 'test', demo: true } }))
  await page.route('**/api/wallet/', route => route.fulfill({ json: { wallet, merchants: [], transactions: [] } }))
  await page.route('**/api/transactions/**', route => route.fulfill({ json: { transactions: [], total: 0, page: 1, pages: 1 } }))
  await page.route('**/api/credit-requests/**', route => route.fulfill({ json: empty }))
}

test('customer submits Persian digits and sees pending credit history', async ({ page }) => {
  await setup(page)
  const submitted = []
  await page.route('**/api/credit-requests/**', async route => {
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON()
      expect(body.requested_limit).toBe(submitted.length ? '3000000' : '2000000')
      expect(body.reason).toBe('Study expenses')
      expect(body.idempotency_key).toMatch(/^[0-9a-f-]{36}$/)
      submitted.push({ ...request, id: String(submitted.length + 1), requested_limit: body.requested_limit })
      return route.fulfill({ status: 201, json: { request } })
    }
    return route.fulfill({ json: { ...empty, items: submitted, total: submitted.length } })
  })
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Admin dashboard', exact: true })).toHaveCount(0)
  await page.getByLabel('Requested total limit (rials)').fill('۲۰۰۰۰۰۰')
  await page.getByLabel('Reason', { exact: true }).fill('Study expenses')
  await page.getByRole('button', { name: 'Submit credit request' }).click()
  await expect(page.getByText('Credit request submitted for review.')).toBeVisible()
  await expect(page.getByText('PENDING', { exact: true })).toBeVisible()
  await page.getByLabel('Requested total limit (rials)').fill('3,000,000')
  await page.getByLabel('Reason', { exact: true }).fill('Study expenses')
  await page.getByRole('button', { name: 'Submit credit request' }).click()
  await expect(page.getByText('PENDING', { exact: true })).toHaveCount(2)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
})

test('admin approves credit, freezes wallet, and views audit in Persian dark mode', async ({ page }, info) => {
  await setup(page, true)
  let approved = false
  let frozen = false
  await page.route('**/api/admin/credit-requests/**', async route => {
    if (route.request().method() === 'POST') {
      expect(route.request().postDataJSON()).toEqual({ decision: 'APPROVED', reason: 'Approved for study' })
      approved = true
      return route.fulfill({ json: { request: { ...request, status: 'APPROVED' } } })
    }
    return route.fulfill({ json: approved ? empty : { ...empty, items: [request], total: 1 } })
  })
  await page.route('**/api/admin/wallets/**', async route => {
    const url = route.request().url()
    if (url.includes('/edit/')) {
      expect(route.request().postDataJSON()).toEqual({ action: 'status', status: 'FROZEN', expected_status: 'ACTIVE', reason: 'Account review' })
      frozen = true
      return route.fulfill({ json: { ok: true } })
    }
    if (url.includes('/audit/')) return route.fulfill({ json: { ...empty, items: [{ id: '1', actor: 'admin', before: '0', after: '2000000', reason: 'Approved for study', created_at: request.created_at }], total: 1 } })
    return route.fulfill({ json: { ...empty, items: [{ ...wallet, credit_limit: '2000000.00', status: frozen ? 'FROZEN' : 'ACTIVE' }], total: 1 } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Admin dashboard', exact: true }).click()
  await page.getByRole('button', { name: 'Approve request' }).click()
  await page.getByLabel('Decision reason').fill('Approved for study')
  await page.getByRole('button', { name: 'Confirm decision' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText('No results.')).toBeVisible()
  await page.getByRole('button', { name: 'Users and wallets' }).click()
  await page.getByRole('button', { name: 'Freeze wallet', exact: true }).click()
  await page.getByLabel('Decision reason').fill('Account review')
  await page.getByRole('button', { name: 'Confirm decision' }).click()
  await expect(page.getByRole('button', { name: 'Unfreeze wallet' })).toBeVisible()
  await page.getByRole('button', { name: 'Switch to Persian' }).click()
  // Tests explicitly choose light first because browser defaults vary.
  const dark = page.getByRole('button', { name: 'حالت تیره' })
  if (await dark.count()) await dark.click()
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.getByRole('button', { name: 'سوابق تغییرات' }).click()
  await expect(page.getByRole('dialog')).toContainText('Approved for study')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
  await page.screenshot({ path: info.outputPath('admin-persian-dark.png'), fullPage: true })
})

test('Persian request descriptions grow and both admin tabs search live', async ({ page }, info) => {
  await setup(page, true)
  const rows = [{ ...request, reason: 'خرید کتاب' }, { ...request, id: '8', reason: 'هزینه خرید کتاب و لوازم دانشگاه '.repeat(15) }]
  const reply = (route, items) => route.fulfill({ json: { ...empty, items, total: items.length } })
  await page.route('**/api/credit-requests/**', route => reply(route, rows))
  await page.route('**/api/admin/**', route => {
    const url = new URL(route.request().url())
    const q = url.searchParams.get('q')
    if (url.pathname.includes('wallets')) return reply(route, wallet.email.includes(q) ? [wallet] : [])
    return reply(route, rows.filter(item => item.reason.includes(q) && item.status === url.searchParams.get('status')))
  })
  await page.goto('/')
  await page.locator('.language-button').click()
  await page.evaluate(() => document.fonts.ready)
  const records = page.locator('.request-row')
  async function checkRows() {
    await expect(records).toHaveCount(2)
    const heights = await records.evaluateAll(items => items.map(el => el.offsetHeight))
    expect(heights[1]).toBeGreaterThan(heights[0])
    expect(await records.last().evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  }
  async function aligned(selector) {
    const centers = await page.locator(selector).evaluateAll(items => items.map(el => {
      const rect = el.getBoundingClientRect()
      return rect.top + rect.height / 2
    }))
    expect(centers).toHaveLength(3)
    expect(Math.max(...centers) - Math.min(...centers)).toBeLessThan(1)
  }
  await checkRows()
  await page.locator('.workspace-nav button').last().click()
  await checkRows()
  await aligned('.request-row:first-child .request-end :is(button,.status)')
  await page.locator('.workflow-panel').screenshot({ path: info.outputPath('requests.png') })
  const search = page.locator('.admin-filters input')
  await search.fill('دانشگاه')
  await expect(records).toHaveCount(1)
  await page.locator('.admin-filters select').selectOption('REJECTED')
  await expect(page.locator('.records .muted')).toBeVisible()
  await expect(records).toHaveCount(0)
  await page.locator('.tabs button').last().click()
  await expect(search).toHaveValue('')
  await expect(page.locator('.wallet-row')).toBeVisible()
  await aligned('.wallet-row button')
  await page.locator('.workflow-panel').screenshot({ path: info.outputPath('wallets.png') })
  await search.fill('missing')
  await expect(page.locator('.records .muted')).toBeVisible()
  await expect(page.locator('.wallet-row')).toHaveCount(0)
  await search.fill('student@')
  await expect(page.locator('.wallet-row')).toBeVisible()
})

test('owner edits a pending request and confirms cancellation in Persian', async ({ page }) => {
  await setup(page)
  let current = { ...request, revision: 0 }
  await page.route('**/api/credit-requests/**', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { ...empty, items: [current], total: 1 } })
    const body = route.request().postDataJSON()
    expect(body.revision).toBe(current.revision)
    if (body.action === 'edit') {
      expect(body.requested_limit).toBe('3456000')
      current = { ...current, reason: body.reason, requested_limit: body.requested_limit, revision: 1 }
    } else {
      expect(body.action).toBe('cancel')
      current = { ...current, status: 'CANCELLED' }
    }
    return route.fulfill({ json: { request: current } })
  })
  await page.goto('/')
  await page.locator('.language-button').click()
  const row = page.locator('.requests .request-row')
  const dialog = page.getByRole('dialog')
  await row.getByText('ویرایش درخواست').click()
  await expect(dialog.locator('textarea')).toHaveValue('Study expenses')
  await dialog.locator('input').fill('۳۴۵۶۰۰۰')
  await dialog.locator('textarea').fill('شهریه دانشگاه')
  await dialog.getByText('ذخیره تغییرات').click()
  await expect(row).toContainText('شهریه دانشگاه')
  await row.getByText('لغو درخواست').click()
  await dialog.getByText('حفظ درخواست').click()
  await row.getByText('لغو درخواست').click()
  await dialog.getByText('تأیید لغو').click()
  await expect(row).toContainText('لغوشده')
  await expect(row.locator('button')).toHaveCount(0)
})
