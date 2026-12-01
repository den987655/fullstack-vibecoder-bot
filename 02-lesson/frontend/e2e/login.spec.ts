import { test, expect } from '@playwright/test';

const supabaseUrl = process.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY || '';
const isLocalSupabase = supabaseUrl.includes('127.0.0.1') || supabaseUrl.includes('localhost');

const TEST_USER = {
  email: 'e2e-operator@vibecoder.com',
  password: 'password123',
};

// test.describe объединяет связанные тесты в одну группу
test.describe('Окно входа (Login)', () => {
  // beforeEach выполняется автоматически перед каждым тестом из этой группы
  test.beforeEach(async ({ page }) => {
    // Открываем главную страницу сайта (адрес берётся из baseURL в playwright.config.ts)
    await page.goto('/');
  });

  // ТЕСТ 1: проверяем экран для неавторизованного пользователя, открытие и закрытие модального окна
  test('открывает и закрывает окно входа', async ({ page }) => {
    // 1. Проверяем, что на экране показана заглушка «Доступ ограничен»
    await expect(page.getByRole('heading', { name: 'Доступ ограничен' })).toBeVisible();

    // 2. Находим кнопку «Войти в систему» и нажимаем на неё
    await page.getByRole('button', { name: 'Войти в систему' }).click();

    // 3. Проверяем, что открылось модальное окно с заголовком «Вход в аккаунт»
    const modalHeading = page.getByRole('heading', { name: 'Вход в аккаунт' });
    await expect(modalHeading).toBeVisible();

    // 4. Находим кнопку закрытия (крестик) по её атрибуту title и нажимаем на неё
    await page.getByTitle('Закрыть (Esc)').click();

    // 5. Проверяем, что заголовок модального окна исчез со страницы
    await expect(modalHeading).not.toBeVisible();
  });

  // ТЕСТ 2: проверяем, что пустая форма не отправляется и показывает ошибки валидации
  test('показывает ошибки, если отправить пустую форму', async ({ page }) => {
    // 1. Открываем модальное окно входа
    await page.getByRole('button', { name: 'Войти в систему' }).click();

    // 2. Ничего не заполняя, сразу нажимаем кнопку «Войти»
    // exact: true нужен, чтобы выбрать именно «Войти», а не кнопку «Войти в систему» на фоне
    await page.getByRole('button', { name: 'Войти', exact: true }).click();

    // 3. Проверяем, что под полями появились тексты ошибок
    await expect(page.getByText('Введите email адрес')).toBeVisible();
    await expect(page.getByText('Введите пароль')).toBeVisible();
  });

  // ТЕСТ 3: реальный запрос к серверу с неверными данными -> ожидаем HTTP 400 и баннер ошибки
  test('получает ошибку 400 и показывает сообщение при неверном пароле', async ({ page }) => {
    // 1. Открываем модальное окно входа
    await page.getByRole('button', { name: 'Войти в систему' }).click();

    // 2. Вводим заведомо неверные email и пароль
    await page.getByPlaceholder('operator@vibecoder.com').fill('wrong-user@vibecoder.com');
    await page.getByPlaceholder('Минимум 6 символов').fill('wrongpass123');

    // 3. Готовимся поймать реальный HTTP-ответ от Supabase Auth (/auth/v1/token)
    const responsePromise = page.waitForResponse(
      (res) => res.url().includes('/auth/v1/token') && res.request().method() === 'POST',
    );

    // 4. Отправляем форму
    await page.getByRole('button', { name: 'Войти', exact: true }).click();

    // 5. Проверяем, что сервер реально ответил кодом 400 (Bad Request)
    const response = await responsePromise;
    expect(response.status()).toBe(400);

    // 6. Проверяем, что интерфейс показал понятное сообщение об ошибке пользователю
    await expect(page.getByText('Неверный email или пароль')).toBeVisible();
  });

  // ТЕСТ 4: полный цикл входа и выхода на реальном локальном Supabase в Docker
  test('успешно входит в систему и выходит из аккаунта', async ({ page, request }) => {
    // Этот тест требует локального Supabase (в облаке не храним реальный пароль в коде)
    test.skip(!isLocalSupabase, 'Запускается только в режиме test:e2e:local против Docker');

    // 1. Гарантируем, что тестовый пользователь создан в локальном Supabase
    // (если уже существует, вернётся 422 — для нас это ок)
    await request.post(`${supabaseUrl}/auth/v1/signup`, {
      headers: {
        apikey: supabaseAnonKey,
        'Content-Type': 'application/json',
      },
      data: TEST_USER,
    });

    // 2. Открываем модальное окно входа и вводим реальные данные пользователя
    await page.getByRole('button', { name: 'Войти в систему' }).click();
    await page.getByPlaceholder('operator@vibecoder.com').fill(TEST_USER.email);
    await page.getByPlaceholder('Минимум 6 символов').fill(TEST_USER.password);

    // 3. Ждём реального успешного ответа 200 OK от локального сервиса авторизации
    const loginResponsePromise = page.waitForResponse(
      (res) => res.url().includes('/auth/v1/token') && res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Войти', exact: true }).click();

    const loginResponse = await loginResponsePromise;
    expect(loginResponse.status()).toBe(200);

    // 4. Проверяем, что окно закрылось, заглушка пропала, а в шапке появился email и кнопка «Выйти»
    await expect(page.getByRole('heading', { name: 'Вход в аккаунт' })).not.toBeVisible();
    await expect(page.getByRole('heading', { name: 'Доступ ограничен' })).not.toBeVisible();
    await expect(page.getByText(TEST_USER.email)).toBeVisible();

    const logoutButton = page.getByRole('button', { name: 'Выйти' });
    await expect(logoutButton).toBeVisible();

    // 5. Нажимаем «Выйти» и убеждаемся, что пользователь вернулся на экран «Доступ ограничен»
    await logoutButton.click();
    await expect(page.getByRole('heading', { name: 'Доступ ограничен' })).toBeVisible();
    await expect(page.getByRole('banner').getByRole('button', { name: /Войти/ })).toBeVisible();
  });
});
