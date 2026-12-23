// Shared by the tests and the capture scripts: getting past the opening.

// The page uses this lock instead of data/password.json, so that nothing here
// depends on the password the site has. An empty lock takes any password.
export function useLock(page, lock = {}) {
  return page.route('**/data/password.json*', route => route.fulfill({
    contentType: 'text/javascript',
    body: `export default ${JSON.stringify(lock)}`
  }));
}

// The page finds a database behind its API (createApi of tests/database.js).
export async function connectDatabase(page, api) {
  await page.route('**/src/config.js*', async route => {
    const response = await route.fetch();
    const body = (await response.text()).replace(/API_URL:.*/, "API_URL: './api',");
    await route.fulfill({ response, body });
  });
  await page.route(/\/api\/(memories|photos)/, async route => {
    const request = route.request();
    const response = await api.answer(new Request(request.url(), {
      method: request.method(),
      headers: { authorization: request.headers().authorization ?? '' },
      body: request.postData() ?? undefined
    })).catch(() => new Response('{"error":"failed"}', { status: 500 }));
    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: await response.text()
    });
  });
}

export async function enterPassword(page, password = 'test') {
  const field = page.locator('.intro-password input');
  await field.fill(password);
  await field.press('Enter');
}

// Opens the page and starts the animation.
export async function openWorld(page, url = '/', password = undefined) {
  await useLock(page);
  await page.goto(url);
  await enterPassword(page, password);
}
