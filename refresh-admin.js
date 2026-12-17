// Logs in to the admin portal (index.php), lands on admin_system.php and
// waits for the dashboard's live-data poll (admin_data.php). Loading the
// dashboard is what triggers the site's auto-approve sweep.
//
// Credentials come from GitHub Secrets (environment variables) - never
// hard-code them in this file.

const { chromium } = require('playwright');

const BASE = (process.env.SITE_URL || '').replace(/\/+$/, '');
const USERNAME = process.env.ADMIN_USERNAME;
const PIN = process.env.ADMIN_PIN;

if (!BASE || !USERNAME || !PIN) {
  console.error('Missing SITE_URL, ADMIN_USERNAME or ADMIN_PIN. Add them as repository secrets.');
  process.exit(1);
}

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(45000);

  try {
    // One login attempt only: the site locks out an IP after repeated
    // failed logins, so this script never retries a wrong PIN.
    await page.goto(`${BASE}/index.php`, { waitUntil: 'domcontentloaded' });

    // The host may show a short JavaScript check first; wait for the real form.
    await page.waitForSelector('input[name="username"]');
    await page.fill('input[name="username"]', USERNAME);
    await page.fill('input[name="pin"]', PIN);

    // Start listening for the dashboard's data poll before it can fire.
    const dataPoll = page
      .waitForResponse((r) => r.url().includes('admin_data.php'), { timeout: 45000 })
      .catch(() => null);

    await Promise.all([
      page.waitForURL(/admin_system\.php/),
      page.click('input[name="login"]'),
    ]);
    console.log('Logged in and landed on admin_system.php');

    const resp = await dataPoll;
    if (!resp) {
      throw new Error('Dashboard loaded but admin_data.php never responded.');
    }
    if (resp.status() !== 200) {
      throw new Error(`admin_data.php returned HTTP ${resp.status()}.`);
    }
    console.log('Dashboard poll OK (admin_data.php 200). Auto-approve sweep has run.');
  } catch (err) {
    console.error('FAILED:', err.message);
    try {
      console.error('Page URL:', page.url());
      const errBox = await page.locator('.error, .alert, .message').first().innerText({ timeout: 2000 });
      console.error('Page message:', errBox.trim().slice(0, 200));
    } catch (_) {
      /* no visible message */
    }
    await browser.close();
    process.exit(1); // marks the run as failed so GitHub emails you
  }

  await browser.close();
})();
