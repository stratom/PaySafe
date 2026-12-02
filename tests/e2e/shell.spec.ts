import { test, expect, type Page } from '@playwright/test';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
const origin = 'http://127.0.0.1:5183';
const password = 'Una-Clave-Larga-123';
test('private database exports cannot be downloaded through the web server', async ({ request }) => {
  const name = 'private-canary-' + crypto.randomUUID() + '.env';
  const directory = resolve('.data');
  await mkdir(directory, { recursive: true });
  const file = resolve(directory, name);
  await writeFile(file, 'PRIVATE_EXPORT_CANARY', { flag: 'wx' });
  try {
    expect((await request.get('/.data/' + name)).status()).toBe(403);
    expect((await request.head('/.data/' + name)).status()).toBe(403);
    expect((await request.get('/api/health')).ok()).toBe(true);
  } finally { await unlink(file); }
});
async function provision(page: Page, name = 'Comercio Horizonte') {
  const email = `cuenta-${crypto.randomUUID()}@example.com`;
  const registered = await page.request.post('/api/auth/register', { headers: { Origin: origin }, data: { name: 'Ana Martínez', email, password } }); expect(registered.status()).toBe(201);
  const created = await page.request.post('/api/merchants', { headers: { Origin: origin }, data: { name } }); expect(created.status()).toBe(201);
  const { merchantId } = await created.json(); await page.goto('/spaces'); await page.getByRole('button', { name: new RegExp(name) }).click();
  await expect(page.getByRole('heading', { name: 'Cobros.' })).toBeVisible();
  return { merchantId, email };
}
async function createCharge(page: Page, customer = 'Cliente Integral', channel = 'counter') {
  await page.getByRole('button', { name: 'Nuevo cobro', exact: true }).click(); const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Cliente', exact: true }).fill(customer);
  await dialog.getByRole('textbox', { name: 'Concepto', exact: true }).fill('Asesoría profesional');
  await dialog.getByRole('textbox', { name: 'Importe (MXN)' }).fill('50.25');
  await dialog.getByRole('textbox', { name: 'Teléfono', exact: true }).fill('5500001001');
  await dialog.getByRole('combobox', { name: 'Canal', exact: true }).selectOption(channel);
  await dialog.getByRole('button', { name: 'Crear cobro', exact: true }).click();
  await expect(page.getByTestId('charge-card')).toContainText(customer);
}

test('registers a personal account, creates a commerce and logs out of private routes', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/merchant'); await expect(page).toHaveURL(/\/login$/);
  await page.getByRole('link', { name: 'Crea tu cuenta' }).click();
  await page.getByRole('textbox', { name: 'Nombre completo' }).fill('Lucía Pérez');
  const email = `lucia-${crypto.randomUUID()}@example.com`;
  await page.getByRole('textbox', { name: 'Correo electrónico' }).fill(email);
  await page.getByLabel('Contraseña', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Crear mi cuenta' }).click();
  await expect(page.getByRole('heading', { name: 'Hola, Lucía.' })).toBeVisible();
  await page.getByRole('link', { name: 'Entrar a mi cuenta', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Mis solicitudes.' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Configuración', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Configuración', exact: true }).click(); await expect(page.getByLabel('Correo electrónico')).toHaveValue(email);
  await page.getByRole('textbox', { name: 'Nombre completo' }).fill('Lucía Actualizada');
  await page.getByRole('button', { name: 'Guardar perfil' }).click(); await expect(page.getByRole('status')).toContainText('Perfil actualizado');
  await page.getByRole('link', { name: 'Mis espacios' }).click();
  await page.getByRole('button', { name: 'Agregar comercio' }).click();
  await page.getByRole('textbox', { name: 'Nombre del comercio' }).fill('Estudio Lucía');
  await page.getByRole('button', { name: 'Crear comercio', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Cobros.' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No hay cobros con estos filtros' })).toBeVisible();
  await page.reload(); await expect(page.getByRole('heading', { name: 'Cobros.' })).toBeVisible();
  await page.getByRole('button', { name: 'Cerrar sesión' }).click(); await expect(page).toHaveURL(/\/login$/);
  await page.goto('/merchant'); await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate(() => document.cookie)).not.toContain('paysafe_session');
  expect(errors).toEqual([]);
});

test('several commerces share the interface while keeping their records separate', async ({ page }) => {
  await provision(page, 'Comercio Primero'); await createCharge(page, 'Cliente del Primero');
  await page.getByRole('link', { name: 'Cambiar de espacio' }).click();
  await page.getByRole('button', { name: 'Agregar comercio' }).click();
  await page.getByRole('textbox', { name: 'Nombre del comercio' }).fill('Comercio Segundo'); await page.getByRole('button', { name: 'Crear comercio', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Cobros.' })).toBeVisible();
  await expect(page.getByText('Cliente del Primero', { exact: true })).toHaveCount(0);
  await createCharge(page, 'Cliente del Segundo');
  await page.getByRole('link', { name: 'Cambiar de espacio' }).click();
  const accountCard = await page.getByRole('link', { name: 'Entrar a mi cuenta', exact: true }).boundingBox();
  const firstCard = await page.getByRole('button', { name: 'Entrar a Comercio Primero', exact: true }).boundingBox();
  const secondCard = await page.getByRole('button', { name: 'Entrar a Comercio Segundo', exact: true }).boundingBox();
  for (const card of [firstCard!, secondCard!]) {
    expect(Math.abs(card.width - accountCard!.width)).toBeLessThan(2);
    expect(Math.abs(card.height - accountCard!.height)).toBeLessThan(2);
    expect(Math.abs(card.y - accountCard!.y)).toBeLessThan(2);
  }
  expect(secondCard!.x).toBeGreaterThan(firstCard!.x);
  await page.screenshot({ path: 'test-results/lobby-two-businesses-desktop.png', fullPage: true });
  const third = await page.request.post('/api/merchants', { headers: { Origin: origin }, data: { name: 'Comercio Tercero' } }); expect(third.status()).toBe(201);
  await page.reload();
  const thirdCard = await page.getByRole('button', { name: 'Entrar a Comercio Tercero', exact: true }).boundingBox();
  expect(thirdCard!.y).toBeGreaterThan(firstCard!.y + firstCard!.height);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.getByRole('button', { name: 'Entrar a Comercio Tercero', exact: true })).toBeVisible();
  await page.screenshot({ path: 'test-results/lobby-three-businesses-mobile.png', fullPage: true });
  await page.getByRole('button', { name: /Comercio Primero/ }).click();
  await expect(page.getByTestId('charge-card')).toContainText('Cliente del Primero');
  await expect(page.getByText('Cliente del Segundo', { exact: true })).toHaveCount(0);
});

test('charge persists on server, QR dialog restores focus and cancellation retains history', async ({ page }) => {
  await provision(page); await createCharge(page);
  const card = page.getByTestId('charge-card'); await card.getByRole('button', { name: 'Ver detalle' }).click(); await expect(card).toContainText('Asesoría profesional');
  await page.reload(); await expect(card).toContainText('Cliente Integral');
  const qrButton = page.getByRole('button', { name: 'QR del negocio', exact: true }); await qrButton.click();
  await expect(page.getByRole('dialog').getByRole('textbox', { name: 'Enlace', exact: true })).toHaveValue(/business\/comercio-horizonte-/);
  await page.keyboard.press('Escape'); await expect(qrButton).toBeFocused();
  await card.getByRole('button', { name: 'Cancelar cobro' }).click(); await page.getByRole('button', { name: 'Confirmar cancelación' }).click();
  await expect(card).toContainText('Cancelado'); await page.reload(); await expect(card).toContainText('Cancelado');
});

test('WhatsApp tracking is independent from payments and persists', async ({ page }) => {
  const { merchantId } = await provision(page); await createCharge(page, 'Cliente WhatsApp', 'whatsapp');
  const before = (await (await page.request.get(`/api/merchants/${merchantId}/payments`)).json()).movements;
  await page.getByRole('navigation', { name: 'Navegación principal' }).getByRole('link', { name: 'WhatsApp' }).click();
  const waiting = page.getByRole('region', { name: 'Por enviar', exact: true });
  await waiting.getByRole('button', { name: 'Abrir WhatsApp' }).click();
  await expect(page.getByRole('dialog').getByRole('link', { name: 'Abrir WhatsApp' })).toHaveAttribute('href', /^https:\/\/wa.me\//);
  await page.keyboard.press('Escape'); await expect(waiting).toContainText('Cliente WhatsApp');
  await waiting.getByRole('button', { name: 'Marcar compartido' }).click();
  await expect(page.getByRole('region', { name: 'Enviado', exact: true })).toContainText('Cliente WhatsApp');
  await page.reload(); await expect(page.getByRole('region', { name: 'Enviado', exact: true })).toContainText('Cliente WhatsApp');
  expect((await (await page.request.get(`/api/merchants/${merchantId}/payments`)).json()).movements).toEqual(before);
});

test('buyer requests reach seller across browsers without exposing another buyer history', async ({ page, browser }) => {
  const { merchantId } = await provision(page); const settings = await (await page.request.get(`/api/merchants/${merchantId}/settings`)).json();
  const context = await browser.newContext(); const buyer = await context.newPage();
  try {
    const email = `buyer-${crypto.randomUUID()}@example.com`; await buyer.request.post(`${origin}/api/auth/register`, { headers: { Origin: origin }, data: { name: 'Compradora', email, password } });
    await buyer.goto(`${origin}/business/${settings.slug}`);
    await expect(buyer.getByRole('combobox', { name: 'Canal', exact: true })).toBeDisabled();
    await buyer.getByRole('textbox', { name: 'Cliente', exact: true }).fill('Compradora Independiente');
    await buyer.getByRole('textbox', { name: 'Concepto', exact: true }).fill('Solicitud desde otro navegador');
    await buyer.getByRole('textbox', { name: 'Importe (MXN)' }).fill('100.01'); await buyer.getByRole('button', { name: 'Crear cobro', exact: true }).click();
    await expect(buyer).toHaveURL(/\/pay\//); await expect(buyer.getByText(/todavía no procesa pagos/)).toBeVisible();
    await buyer.goto(`${origin}/account`); await expect(buyer.getByRole('cell', { name: 'Solicitud desde otro navegador', exact: true })).toBeVisible();
    await page.reload(); await expect(page.getByTestId('charge-card')).toContainText('Compradora Independiente');
    await page.goto('/account'); await expect(page.getByText('Compradora Independiente', { exact: true })).toHaveCount(0);
  } finally { await context.close(); }
});

test('operator invitation hides owner actions and server denies direct access', async ({ page, browser }) => {
  const { merchantId } = await provision(page); const email = `member-${crypto.randomUUID()}@example.com`;
  const result = await page.request.post(`/api/merchants/${merchantId}/invitations`, { headers: { Origin: origin }, data: { email, role: 'operator' } }); const invitation = await result.json();
  const context = await browser.newContext(); const member = await context.newPage();
  try {
    await member.request.post(`${origin}/api/auth/register`, { headers: { Origin: origin }, data: { name: 'Colaborador', email, password } });
    await member.goto(`${origin}/join/${invitation.token}`); await member.getByRole('button', { name: 'Aceptar invitación' }).click();
    await expect(member.getByRole('heading', { name: 'Cobros.' })).toBeVisible();
    await expect(member.getByRole('link', { name: 'Configuración', exact: true })).toHaveCount(0);
    await createCharge(member, 'Creado por colaborador'); await expect(member.getByRole('button', { name: 'Cancelar cobro', exact: true })).toHaveCount(0);
    await member.goto(`${origin}/merchant/settings`); await expect(member.getByRole('heading', { name: 'Acceso restringido' })).toBeVisible();
    expect((await member.request.get(`${origin}/api/merchants/${merchantId}/settings`)).status()).toBe(403);
    await page.request.delete(`/api/merchants/${merchantId}/members/${(await (await member.request.get(`${origin}/api/auth/session`)).json()).user.id}`, { headers: { Origin: origin }, data: {} });
    expect((await member.request.get(`${origin}/api/merchants/${merchantId}/payments`)).status()).toBe(403);
  } finally { await context.close(); }
});

test('settings save and discard correctly while PEY remains pending', async ({ page }) => {
  await provision(page); await page.getByRole('navigation', { name: 'Navegación principal' }).getByRole('link', { name: 'Configuración' }).click();
  await page.getByRole('textbox', { name: 'Nombre comercial', exact: true }).fill('Estudio Actualizado');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await page.reload(); await expect(page.getByRole('textbox', { name: 'Nombre comercial', exact: true })).toHaveValue('Estudio Actualizado');
  await page.getByRole('textbox', { name: 'Nombre comercial', exact: true }).fill('Descartar nombre'); await page.getByRole('button', { name: 'Descartar' }).click();
  await expect(page.getByRole('textbox', { name: 'Nombre comercial', exact: true })).toHaveValue('Estudio Actualizado');
  await page.getByRole('button', { name: 'Conexión PEY', exact: true }).click(); await expect(page.getByRole('button', { name: 'Verificar conexión' })).toBeDisabled();
});

test('login and workspace layouts fit mobile and desktop', async ({ page }) => {
  await page.goto('/login'); await page.screenshot({ path: 'test-results/acceso-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 }); await expect(page.getByRole('button', { name: 'Iniciar sesión' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); await page.screenshot({ path: 'test-results/acceso-mobile.png', fullPage: true });
  await provision(page); await createCharge(page); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const card = page.getByTestId('charge-card'); await card.scrollIntoViewIfNeeded();
  const qr = await card.getByRole('button', { name: 'Mostrar QR' }).boundingBox(); const create = await card.getByRole('button', { name: 'Crear otro cobro' }).boundingBox(); expect(Math.abs(qr!.y - create!.y)).toBeLessThan(2);
  await page.getByRole('link', { name: 'Cambiar de espacio' }).click(); await page.screenshot({ path: 'test-results/espacios-mobile.png', fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1080 }); await page.screenshot({ path: 'test-results/espacios-desktop.png', fullPage: true });
});
