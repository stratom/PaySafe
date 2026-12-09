import { test, expect, type Page } from '@playwright/test';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { addDateDays, localDateTime } from '../../src/platform/time';
const origin = 'http://127.0.0.1:5183';
const tomorrow = (days = 1) => addDateDays(localDateTime(Date.now(), 'America/Mexico_City').slice(0, 10), days);
async function account(page: Page, name = 'Persona') { const response = await page.request.post(`${origin}/api/auth/register`, { headers: { Origin: origin }, data: { name, email: `modules-${crypto.randomUUID()}@example.com`, password: 'Una-Clave-Larga-123' } }); expect(response.status()).toBe(201); }
async function provision(page: Page) {
  await account(page); const response = await page.request.post('/api/merchants', { headers: { Origin: origin }, data: { name: 'Comercio Control' } }); const { merchantId } = await response.json();
  await page.goto('/spaces'); await page.getByRole('button', { name: /Comercio Control/ }).click(); await expect(page.getByRole('heading', { name: 'Cobros.' })).toBeVisible(); return merchantId as string;
}
function seedMovement(merchantId: string, chargeId: string) {
  const filename = process.env.PAYSAFE_E2E_DATABASE;
  if (!filename?.startsWith(path.resolve('.cache') + path.sep + 'e2e-') || !filename.endsWith('.sqlite')) throw new Error('Expected an isolated test database.');
  const db = new DatabaseSync(filename); try { db.exec('PRAGMA busy_timeout=5000'); const id = crypto.randomUUID(); const movement = { id, chargeId, amountCents: 10001, receivedAt: new Date().toISOString(), providerReference: 'ANALYTICS-' + id, method: 'CoDi QR' }; db.prepare('INSERT INTO payment_movements VALUES (?,?,?,?)').run(id, merchantId, chargeId, JSON.stringify(movement)); } finally { db.close(); }
}
async function appointment(page: Page, title: string, date = tomorrow()) {
  await page.getByRole('button', { name: 'Nueva cita', exact: true }).click(); const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Título', exact: true }).fill(title); await dialog.getByRole('textbox', { name: 'Cliente', exact: true }).fill('Cliente de la cita');
  await dialog.getByLabel(/^Fecha y hora/).fill(date + 'T11:00'); await dialog.getByRole('button', { name: 'Guardar cita', exact: true }).click(); await expect(dialog).toHaveCount(0);
}

test('Guardián rules enforce explicit amount confirmation and keep a review audit', async ({ page }) => {
  const id = await provision(page); const nav = page.getByRole('navigation', { name: 'Navegación principal' });
  await nav.getByRole('link', { name: 'Guardián', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Guardián.' })).toBeVisible();
  await page.getByRole('tab', { name: 'Enlace' }).click();
  await page.getByRole('textbox', { name: 'Enlace de la solicitud o comercio' }).fill('https://external.invalid/payment');
  await page.getByRole('button', { name: 'Verificar enlace', exact: true }).click(); await expect(page.getByRole('status')).toContainText('El enlace no pertenece a este PaySafe');
  await page.getByRole('button', { name: 'Reglas', exact: true }).click();
  await page.getByLabel('Solicitar confirmación por encima de (MXN)').fill('100'); await page.getByLabel('Detener importes superiores a (MXN)').fill('1000'); await page.getByRole('button', { name: 'Guardar reglas' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Reglas actualizadas' })).toBeVisible();
  await nav.getByRole('link', { name: 'Cobros', exact: true }).click(); await page.getByRole('button', { name: 'Nuevo cobro', exact: true }).click();
  const dialog = page.getByRole('dialog'); await dialog.getByRole('textbox', { name: 'Cliente', exact: true }).fill('Cliente Guardián'); await dialog.getByRole('textbox', { name: 'Concepto', exact: true }).fill('Revisión de importe'); await dialog.getByRole('textbox', { name: 'Importe (MXN)' }).fill('200');
  await dialog.getByRole('button', { name: 'Crear cobro', exact: true }).click(); await expect(dialog.getByRole('alert')).toContainText('umbral');
  expect((await (await page.request.get(`/api/merchants/${id}/payments`)).json()).charges).toHaveLength(0);
  await dialog.getByRole('button', { name: 'Confirmar importe y crear' }).click(); await expect(page.getByTestId('charge-card')).toContainText('Cliente Guardián');
  await nav.getByRole('link', { name: 'Guardián', exact: true }).click(); await page.getByRole('button', { name: /^Observaciones/ }).click();
  await page.getByRole('button', { name: 'Registrar revisión' }).click(); await page.getByRole('textbox', { name: 'Nota de revisión' }).fill('Importe confirmado con el cliente.'); await page.getByRole('button', { name: 'Guardar revisión' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Revisión registrada' })).toBeVisible(); await page.getByRole('button', { name: 'Auditoría', exact: true }).click();
  await expect(page.getByRole('table')).toContainText('Alerta revisada');
  await page.getByRole('button', { name: 'Resumen', exact: true }).click(); await page.screenshot({ path: 'test-results/guardian-desktop.png', fullPage: true });
});

test('calendar creates, reschedules, records history and completes attendance without recording a payment', async ({ page }) => {
  const id = await provision(page); await page.goto('/merchant/calendar'); await appointment(page, 'Consulta inicial');
  await page.getByRole('button', { name: 'Lista', exact: true }).click(); const row = page.getByRole('row').filter({ hasText: 'Consulta inicial' }); await row.getByRole('button', { name: 'Ver detalle' }).click();
  await page.getByRole('button', { name: 'Reprogramar', exact: true }).click(); const dialog = page.getByRole('dialog'); await dialog.getByLabel(/^Fecha y hora/).fill(tomorrow(2) + 'T12:00'); await dialog.getByRole('button', { name: 'Guardar nuevo horario' }).click();
  await expect(page.getByRole('dialog')).toContainText('Consulta inicial');
  await page.getByRole('button', { name: 'Ver historial de cambios' }).click(); await expect(page.getByRole('dialog')).toContainText('Versión 2'); await expect(page.getByRole('dialog')).toContainText('Versión 1');
  await page.getByRole('button', { name: 'Iniciar atención' }).click(); await expect(page.getByRole('dialog')).toContainText('En atención');
  await page.getByRole('button', { name: 'Completar atención' }).click(); await expect(page.getByRole('dialog')).toContainText('Completada');
  await expect(page.getByRole('button', { name: 'Reprogramar', exact: true })).toHaveCount(0); await page.keyboard.press('Escape');
  const downloadPromise = page.waitForEvent('download'); await page.getByRole('button', { name: 'Exportar ICS' }).click(); const download = await downloadPromise; expect(await readFile((await download.path())!, 'utf8')).toContain('SUMMARY:Consulta inicial');
  expect((await (await page.request.get(`/api/merchants/${id}/payments`)).json()).movements).toHaveLength(0);
  await page.getByRole('button', { name: 'Mes', exact: true }).click(); await page.screenshot({ path: 'test-results/calendar-desktop.png', fullPage: true });
  await page.getByRole('button', { name: 'Recursos', exact: true }).click(); await page.getByRole('textbox', { name: 'Nombre del recurso' }).fill('Segunda agenda'); await page.getByRole('spinbutton', { name: 'Capacidad simultánea' }).fill('2'); await page.getByRole('button', { name: 'Agregar recurso', exact: true }).click(); await expect(page.getByRole('combobox', { name: 'Recurso del calendario' })).toContainText('Segunda agenda');
});

test('Analítica uses recorded amounts, supports filters and exports the visible data', async ({ page }) => {
  const id = await provision(page); const result = await page.request.post(`/api/merchants/${id}/charges`, { headers: { Origin: origin }, data: { customer: 'Cliente Analítica', concept: 'Servicio', phone: '', amountCents: 10001, channel: 'whatsapp', expiresInMinutes: 60 } }); const { charge } = await result.json(); seedMovement(id, charge.id);
  await page.goto('/merchant/analytics'); await expect(page.getByRole('heading', { name: 'Analítica.' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Indicadores' })).toContainText('$100.01');
  await page.getByRole('button', { name: 'Ver tabla', exact: true }).click(); await expect(page.getByRole('table').first()).toContainText('$100.01');
  const downloaded = page.waitForEvent('download'); await page.getByRole('button', { name: 'Exportar datos' }).click(); const download = await downloaded; expect(await readFile((await download.path())!, 'utf8')).toContain('Cliente Analítica');
  await page.getByRole('combobox', { name: 'Canal de Analítica' }).selectOption('counter'); await expect(page.getByRole('region', { name: 'Indicadores' })).toContainText('$0.00'); await expect(page.getByRole('button', { name: 'Exportar datos' })).toBeDisabled();
  await page.getByRole('combobox', { name: 'Canal de Analítica' }).selectOption('all'); await page.getByRole('button', { name: 'Ver gráfica', exact: true }).click(); await page.screenshot({ path: 'test-results/analytics-desktop.png', fullPage: true });
  await page.goto('/merchant/reports'); await expect(page).toHaveURL(/\/merchant\/analytics$/); await expect(page.getByRole('navigation', { name: 'Navegación principal' })).not.toContainText('Informes');
});

test('personal Guardián, Analítica and calendar stay scoped to the buyer', async ({ page, browser }) => {
  const id = await provision(page); const settings = await (await page.request.get(`/api/merchants/${id}/settings`)).json(); const context = await browser.newContext(); const buyer = await context.newPage();
  try {
    await account(buyer, 'Compradora'); const request = await buyer.request.post(`${origin}/api/public/business/${settings.slug}`, { headers: { Origin: origin }, data: { customer: 'Compradora', concept: 'Solicitud propia', phone: '', amountCents: 10001 } }); expect(request.status()).toBe(201);
    const charges = await (await buyer.request.get(`${origin}/api/account/charges`)).json(); seedMovement(id, charges[0].charge.id);
    await buyer.goto(`${origin}/account/guardian`); await expect(buyer.getByRole('heading', { name: 'Guardián.' })).toBeVisible(); await expect(buyer.getByRole('button', { name: 'Reglas', exact: true })).toHaveCount(0); await expect(buyer.getByRole('button', { name: 'Auditoría', exact: true })).toHaveCount(0);
    await buyer.goto(`${origin}/account/analytics`); await expect(buyer.getByRole('region', { name: 'Indicadores' })).toContainText('$100.01');
    await buyer.goto(`${origin}/account/calendar`); await appointment(buyer, 'Mi cita personal', tomorrow(3));
    await buyer.getByRole('button', { name: 'Lista', exact: true }).click(); await expect(buyer.getByRole('table')).toContainText('Mi cita personal'); await expect(buyer.getByRole('table')).toContainText('Pendiente'); await expect(buyer.getByRole('button', { name: 'Recursos', exact: true })).toHaveCount(0);
    await page.goto('/merchant/calendar'); await page.getByRole('button', { name: 'Lista', exact: true }).click(); await expect(page.getByRole('table')).toContainText('Mi cita personal');
  } finally { await context.close(); }
});

test('expanded module navigation and calendar stay within the mobile viewport', async ({ page }) => {
  await provision(page); await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Abrir menú', exact: true }).click(); await page.getByRole('navigation', { name: 'Navegación principal' }).getByRole('link', { name: 'Calendario', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Calendario.' })).toBeVisible(); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); await page.screenshot({ path: 'test-results/calendar-mobile.png', fullPage: true });
  await page.goto('/merchant/guardian'); await expect(page.getByRole('heading', { name: 'Guardián.' })).toBeVisible(); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); await page.screenshot({ path: 'test-results/guardian-mobile.png', fullPage: true });
  await page.goto('/merchant/analytics'); await expect(page.getByRole('heading', { name: 'Analítica.' })).toBeVisible(); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
