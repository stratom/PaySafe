import { test, expect, type Page } from '@playwright/test';
import { DatabaseSync } from 'node:sqlite';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
const origin = 'http://127.0.0.1:5183';
async function register(page: Page, name: string) {
  const result = await page.request.post(`${origin}/api/auth/register`, { headers: { Origin: origin }, data: { name, email: `personal-${crypto.randomUUID()}@example.com`, password: 'Una-Clave-Larga-123' } }); expect(result.status()).toBe(201);
}

test('personal workspace shows four complete sections even with no records', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', (error) => errors.push(error.message));
  await register(page, 'Cuenta Personal'); await page.goto('/account');
  const nav = page.getByRole('navigation', { name: 'Navegación personal' });
  for (const label of ['Mis solicitudes', 'Movimientos', 'WhatsApp', 'Configuración']) await expect(nav.getByRole('link', { name: label, exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Indicadores' }).getByRole('article')).toHaveCount(4);
  await expect(page.getByRole('heading', { name: 'Aún no tienes solicitudes' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Buscar solicitud personal' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Detalle de la solicitud', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Nuevo cobro', exact: true })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'Equipo', exact: true })).toHaveCount(0);
  await page.screenshot({ path: 'test-results/personal-solicitudes-desktop.png', fullPage: true });
  await nav.getByRole('link', { name: 'Movimientos', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Aún no hay movimientos registrados' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Exportar CSV' })).toBeDisabled();
  await nav.getByRole('link', { name: 'WhatsApp', exact: true }).click();
  await expect(page.getByText('WhatsApp personal', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Tus enlaces, listos para compartir' })).toBeVisible();
  await nav.getByRole('link', { name: 'Configuración', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Configuración.' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Nombre completo' })).toHaveValue('Cuenta Personal');
  await expect(page.getByRole('button', { name: 'Cuenta receptora' })).toHaveCount(0);
  await page.goto('/account/profile'); await expect(page).toHaveURL(/\/account\/settings$/);
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/account');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Abrir menú personal' }).click();
  await nav.getByRole('link', { name: 'WhatsApp', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'WhatsApp.' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/personal-whatsapp-mobile.png', fullPage: true });
  expect(errors).toEqual([]);
});

test('personal filters, WhatsApp, recorded movements, CSV and receipt use owned requests only', async ({ page, browser }) => {
  await register(page, 'Vendedor');
  const created = await page.request.post('/api/merchants', { headers: { Origin: origin }, data: { name: 'Comercio Personal' } });
  const { merchantId } = await created.json(); const settings = await (await page.request.get(`/api/merchants/${merchantId}/settings`)).json();
  const context = await browser.newContext(); const buyer = await context.newPage();
  try {
    await register(buyer, 'Compradora');
    for (const concept of ['Asesoría pagada', 'Consulta pendiente']) {
      const result = await buyer.request.post(`${origin}/api/public/business/${settings.slug}`, { headers: { Origin: origin }, data: { customer: 'Compradora', concept, phone: '', amountCents: 10001 } }); expect(result.status()).toBe(201);
    }
    const requests = await (await buyer.request.get(`${origin}/api/account/charges`)).json(); const paid = requests.find((item: { charge: { concept: string } }) => item.charge.concept === 'Asesoría pagada');
    // A payment fixture belongs only to the dedicated browser-test database; no public payment-write endpoint is added.
    const filename = process.env.PAYSAFE_E2E_DATABASE;
    if (!filename || !filename.startsWith(path.resolve('.cache') + path.sep + 'e2e-') || !filename.endsWith('.sqlite')) throw new Error('Expected an isolated browser-test database.');
    const db = new DatabaseSync(filename);
    try {
      db.exec('PRAGMA busy_timeout=5000'); const id = crypto.randomUUID();
      const movement = { id, chargeId: paid.charge.id, amountCents: 10001, receivedAt: new Date().toISOString(), providerReference: 'PERSONAL-PAGO-REGISTRADO', method: 'CoDi QR' };
      db.prepare('INSERT INTO payment_movements VALUES (?,?,?,?)').run(id, merchantId, paid.charge.id, JSON.stringify(movement));
    } finally { db.close(); }
    const before = await (await buyer.request.get(`${origin}/api/account/movements`)).json();
    await buyer.goto(`${origin}/account`); const nav = buyer.getByRole('navigation', { name: 'Navegación personal' });
    await expect(buyer.getByRole('table').getByRole('row')).toHaveCount(3);
    await buyer.getByRole('combobox', { name: 'Estado de solicitud', exact: true }).selectOption('paid');
    await expect(buyer.getByRole('table').getByRole('row')).toHaveCount(2);
    await expect(buyer.getByTestId('personal-request-card')).toContainText('Asesoría pagada');
    await buyer.getByRole('textbox', { name: 'Buscar solicitud personal' }).fill('no-existe');
    await expect(buyer.getByRole('heading', { name: 'No hay solicitudes con estos filtros' })).toBeVisible();
    await buyer.getByRole('button', { name: 'Limpiar filtros' }).click();
    await nav.getByRole('link', { name: 'WhatsApp', exact: true }).click();
    const shareCard = buyer.getByRole('article').filter({ hasText: 'Consulta pendiente' });
    await shareCard.getByRole('button', { name: 'Compartir solicitud' }).click();
    const dialog = buyer.getByRole('dialog'); await expect(dialog.getByRole('button', { name: 'Abrir WhatsApp' })).toBeDisabled();
    await dialog.getByRole('textbox', { name: 'Teléfono del destinatario' }).fill('5500001234');
    await dialog.getByRole('textbox', { name: 'Mensaje', exact: true }).fill('Consulta esta solicitud & confirma los datos');
    const href = await dialog.getByRole('link', { name: 'Abrir WhatsApp' }).getAttribute('href');
    expect(new URL(href!).pathname).toBe('/525500001234'); expect(new URL(href!).searchParams.get('text')).toBe('Consulta esta solicitud & confirma los datos');
    await buyer.keyboard.press('Escape');
    expect(await (await buyer.request.get(`${origin}/api/account/movements`)).json()).toEqual(before);
    await buyer.screenshot({ path: 'test-results/personal-whatsapp-desktop.png', fullPage: true });
    await nav.getByRole('link', { name: 'Movimientos', exact: true }).click();
    await expect(buyer.getByRole('table').getByRole('row')).toHaveCount(2);
    const downloaded = buyer.waitForEvent('download'); await buyer.getByRole('button', { name: 'Exportar CSV' }).click();
    const download = await downloaded; expect(download.suggestedFilename()).toBe('paysafe-mis-movimientos.csv');
    expect(await readFile((await download.path())!, 'utf8')).toContain('PERSONAL-PAGO-REGISTRADO');
    await buyer.getByRole('button', { name: 'Ver comprobante' }).click();
    await expect(buyer.getByRole('dialog')).toContainText('Comercio Personal');
    await expect(buyer.getByRole('dialog')).toContainText('PERSONAL-PAGO-REGISTRADO');
    await expect(buyer.getByRole('button', { name: 'Imprimir / guardar como PDF' })).toBeVisible();
    await buyer.keyboard.press('Escape'); await buyer.getByRole('button', { name: 'Ver solicitud', exact: true }).click();
    await expect(buyer.getByTestId('personal-request-card')).toContainText('Asesoría pagada');
    await page.goto('/account/movements'); await expect(page.getByRole('heading', { name: 'Aún no hay movimientos registrados' })).toBeVisible();
  } finally { await context.close(); }
});
