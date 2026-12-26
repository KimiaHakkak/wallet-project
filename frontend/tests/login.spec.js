import { test, expect } from '@playwright/test'

for (const motion of ['no-preference', 'reduce']) {
  test('Persian first visit and W login with motion setting ' + motion, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: motion })
    await page.route('**/api/**', route => {
      const path = new URL(route.request().url()).pathname
      const user = path === '/api/login/' ? { username: 'student' } : null
      const wallet = { status: 'ACTIVE', credit_limit: '0', outstanding_debt: '0', available_credit: '0' }
      return route.fulfill({ json: { user, demo:true, wallet, merchants:[], transactions:[], items:[], page:1, pages:1, total:0 } })
    })
    await page.goto('/')
    await expect(page.getByRole('heading', { name:'خوش آمدید' })).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('dir','rtl')
    await expect(page.locator('header')).not.toContainText('نسخه دانشگاهی')
    await page.locator('[name=username]').fill('student')
    await page.locator('[name=password]').fill('test-password')
    await page.locator('.auth-panel .primary').click()
    const intro = page.locator('.login-intro')
    if (motion === 'no-preference') await expect(intro.locator('svg')).toBeVisible()
    await expect(page.locator('.summary-grid')).toBeVisible()
    await expect(intro).toHaveCount(0, { timeout: motion === 'reduce' ? 200 : 3000 })
    await page.locator('.language-button').click()
    await page.reload()
    await expect(page.getByRole('heading', { name:'Welcome back' })).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('dir','ltr')
  })
}

test('logout posts with the session token and stays signed out after reload', async ({ page }) => {
  let user = { username: 'student' }
  await page.route('**/api/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path === '/api/logout/') {
      if (request.method() !== 'POST') return route.fulfill({ status: 405 })
      if (request.headers()['x-csrftoken'] !== 'session-token') return route.fulfill({ status: 403 })
      user = null
    }
    const wallet = { status: 'ACTIVE', credit_limit: '0', outstanding_debt: '0', available_credit: '0' }
    return route.fulfill({ json: { user, csrfToken: 'session-token', demo: true, wallet, merchants: [], transactions: [], items: [], page: 1, pages: 1, total: 0 } })
  })
  await page.goto('/')
  const logout = page.getByRole('button', { name: 'خروج', exact: true })
  await logout.click()
  await expect(page.locator('.auth-panel')).toBeVisible()
  await page.reload()
  await expect(page.locator('.auth-panel')).toBeVisible()
  await expect(logout).toHaveCount(0)
})

test('Persian recovery link opens reset form and returns to login', async ({ page }) => {
  await page.route('**/api/**', route => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    if (path === '/api/password-reset/') {
      expect(req.postDataJSON()).toEqual({ email: 'student@example.invalid', language: 'fa' })
      return route.fulfill({ json: { ok: true } })
    }
    if (path === '/api/password-reset/confirm/') {
      expect(req.postDataJSON()).toMatchObject({ uid: '42', token: 'demo-token', password: 'Example-789!', confirmation: 'Example-789!' })
    }
    return route.fulfill({ json: { demo: true, user: null, csrfToken: 'test' } })
  })
  await page.goto('/')
  await page.locator('.forgot-link').click()
  await page.locator('[name=email]').fill('student@example.invalid')
  await page.locator('.primary').click()
  await expect(page.getByRole('status')).toContainText('۳۰')
  if (page.viewportSize().width < 760) await page.goto('about:blank')
  await page.goto('/#reset/42/demo-token')
  await page.locator('[name=password]').fill('Example-789!')
  await page.locator('[name=confirmation]').fill('Example-789!')
  await expect(page).not.toHaveURL(/demo-token/)
  await page.locator('.primary').click()
  await expect(page.locator('[name=username]')).toBeVisible()
  await expect(page.locator('.success')).toBeVisible()
})
