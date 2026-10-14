import { test, expect } from '@playwright/test'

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
  let submitted = false
  await page.route('**/api/credit-requests/**', async route => {
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON()
      expect(body.requested_limit).toBe('2000000')
      expect(body.reason).toBe('Study expenses')
      expect(body.idempotency_key).toMatch(/^[0-9a-f-]{36}$/)
      submitted = true
      return route.fulfill({ status: 201, json: { request } })
    }
    return route.fulfill({ json: submitted ? { ...empty, items: [request], total: 1 } : empty })
  })
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Admin dashboard', exact: true })).toHaveCount(0)
  await page.getByLabel('Requested total limit (rials)').fill('۲۰۰۰۰۰۰')
  await page.getByLabel('Reason', { exact: true }).fill('Study expenses')
  await page.getByRole('button', { name: 'Submit credit request' }).click()
  await expect(page.getByText('Credit request submitted for review.')).toBeVisible()
  await expect(page.getByText('PENDING', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Submit credit request' })).toBeDisabled()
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
