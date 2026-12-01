import { test, expect } from '@playwright/test';

const supabaseUrl = process.env.VITE_SUPABASE_URL || '';
const functionsUrl = process.env.VITE_SUPABASE_FUNCTIONS_URL || '';
const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY || '';
const isLocalSupabase = supabaseUrl.includes('127.0.0.1') || supabaseUrl.includes('localhost');

const TEST_USER = {
  email: 'e2e-operator@vibecoder.com',
  password: 'password123',
};

test.describe('Мессенджер и локальные Edge Functions (client, messages)', () => {
  // ТЕСТ 1: проверяем, что без авторизованного пользователя локальные функции закрыты (401)
  test('Edge Functions /client и /messages отклоняют запросы без токена пользователя (401)', async ({ request }) => {
    test.skip(!isLocalSupabase, 'Запускается только в режиме test:e2e:local против Docker');

    // Отправляем запрос без JWT-токена пользователя
    const clientRes = await request.get(`${functionsUrl}/client`);
    expect(clientRes.status()).toBe(401);

    const messagesRes = await request.get(`${functionsUrl}/messages?clientId=15`);
    expect(messagesRes.status()).toBe(401);
  });

  // ТЕСТ 2: входим как реальный пользователь и загружаем реальных клиентов и сообщения из локального Docker
  test('после входа загружает список клиентов и сообщения из локальных Edge Functions', async ({ page, request }) => {
    test.skip(!isLocalSupabase, 'Запускается только в режиме test:e2e:local против Docker');

    // 1. Гарантируем, что тестовый пользователь существует в локальном Supabase
    await request.post(`${supabaseUrl}/auth/v1/signup`, {
      headers: {
        apikey: supabaseAnonKey,
        'Content-Type': 'application/json',
      },
      data: TEST_USER,
    });

    // 2. Открываем сайт и входим под реальным пользователем
    await page.goto('/');
    await page.getByRole('button', { name: 'Войти в систему' }).click();
    await page.getByPlaceholder('operator@vibecoder.com').fill(TEST_USER.email);
    await page.getByPlaceholder('Минимум 6 символов').fill(TEST_USER.password);

    // 3. Готовимся поймать реальный запрос фронтенда к локальной Edge Function /client
    const clientsResponsePromise = page.waitForResponse(
      (res) => res.url().endsWith('/functions/v1/client') && res.request().method() === 'GET',
    );

    await page.getByRole('button', { name: 'Войти', exact: true }).click();

    // 4. Убеждаемся, что Edge Function /client ответила 200 OK
    const clientsResponse = await clientsResponsePromise;
    expect(clientsResponse.status()).toBe(200);

    // 5. Проверяем, что в боковой панели появился заголовок Dialogs и клиент «Denis» из seed.sql
    await expect(page.getByRole('heading', { name: 'Dialogs' })).toBeVisible();
    const denisDialog = page.getByText('Denis').first();
    await expect(denisDialog).toBeVisible();

    // 6. Готовимся поймать реальный запрос к локальной Edge Function /messages и кликаем по «Denis»
    const messagesResponsePromise = page.waitForResponse(
      (res) => res.url().includes('/functions/v1/messages?clientId=') && res.request().method() === 'GET',
    );

    await denisDialog.click();

    // 7. Убеждаемся, что Edge Function /messages ответила 200 OK
    const messagesResponse = await messagesResponsePromise;
    expect(messagesResponse.status()).toBe(200);

    // 8. Проверяем, что открылся чат с ID 15 и отобразились реальные сообщения из локальной БД
    await expect(page.getByRole('heading', { name: 'ID Диалога: 15' })).toBeVisible();
    await expect(page.getByText('/start')).toBeVisible();
    await expect(page.getByText('Привет! Напиши мне сумму и код валюты.')).toBeVisible();
  });
});
