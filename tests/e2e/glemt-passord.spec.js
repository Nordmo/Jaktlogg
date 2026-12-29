// «Glemt passord?» (AK13 i docs/specs/oppflukt.md): tilfellene den låste testen ikke dekker.
import { test, expect, startCloud, visLogin } from '../helpers/oppstart.js';

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

test('en brukt lenke sier fra også når du allerede er innlogget', async ({ page }) => {
  await startCloud(page, { bruker: { id: 'b', email: 'din@epost.no' }, rute: r => r.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: '[]' }) });
  await page.goto('about:blank');
  await page.goto('/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid');
  await expect(page.locator('#toast')).toHaveText(/^Lenken er brukt eller for gammel\. Du er innlogget/, { timeout: 30_000 });
  await expect(page.locator('#auth')).toBeHidden();
  expect(page.url()).not.toContain('error');
});

test('feil fra e-posttjenesten røper ikke at adressen har en konto, men manglende nett sier fra', async ({ page }) => {
  let svar = 500;
  await page.route(/supabase\.co\/auth\/v1\/recover/, r => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
    return svar ? r.fulfill({ status: svar, contentType: 'application/json', headers: CORS, body: JSON.stringify({ code: 'unexpected_failure', msg: 'Error sending recovery email' }) }) : r.abort();
  });
  await visLogin(page);
  await page.locator('#lEmail').fill('din@epost.no');
  for (svar of [500, 504]) {
    await page.locator('#lNy').click();
    await page.locator('#lGlemt').click();
    await expect(page.locator('#lInfo'), String(svar)).toHaveText(/^Har adressen en konto, får du en e-post/);
    await expect(page.locator('#lErr')).toBeHidden();
  }
  svar = 0;
  await page.locator('#lGlemt').click();
  await expect(page.locator('#lErr')).toHaveText('Fikk ikke sendt e-posten. Sjekk nettet og prøv igjen.');
  await expect(page.locator('#lInfo')).toBeHidden();
});
