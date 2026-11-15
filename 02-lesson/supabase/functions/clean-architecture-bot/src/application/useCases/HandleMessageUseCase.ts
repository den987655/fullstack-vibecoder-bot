import { messageSender } from "../../infrastructure/bot/TelegramSender.ts";
import { supabaseRepository } from "../../infrastructure/database/SupabaseRepository.ts";
import { geminiLlmProvider } from "../../infrastructure/providers/GeminiLlmProvider.ts";
import { generateEmbedding } from "../../../../_shared/gemini.ts";

export class HandleMessageUseCase {
  async execute(
    chatId: string | number,
    text: string,
    firstName: string = "",
    lastName: string = ""
  ) {
    const rawText = (text || "").trim();

    // 1. Сохраняем входящее сообщение пользователя в базе данных (clients и messages)
    const clientId = await supabaseRepository.saveClientAndMessage(
      chatId,
      firstName,
      lastName,
      "user",
      rawText || "[пустое сообщение]",
      "telegram"
    );

    if (!rawText) {
      const resp = "Здравствуйте! Пожалуйста, отправьте текстовое сообщение или вопрос о клинике 32Дент.";
      await messageSender.sendMessage(chatId, resp);
      if (clientId) {
        await supabaseRepository.saveClientAndMessage(chatId, firstName, lastName, "bot", resp, "telegram");
      }
      return;
    }

    // 2. Сразу отправляем статус "печатает...", чтобы пользователь видел реакцию бота
    await messageSender.sendChatAction(chatId, "typing");

    // Обработка системных команд Telegram
    if (rawText === "/start") {
      const welcome = `Здравствуйте, <b>${firstName || "уважаемый пациент"}</b>! 👋\n\nЯ — виртуальный консультант стоматологической клиники <b>«32Дент»</b> в городе Рогачёв.\n\nЧем я могу вам помочь?\n🦷 <b>Услуги и лечение:</b> имплантация, лечение кариеса под микроскопом, детская стоматология, чистка Air Flow\n👨‍⚕️ <b>Наши врачи:</b> информация об опыте и специализации\n💰 <b>Цены и прайс-лист:</b> ориентировочная стоимость процедур\n📍 <b>Контакты и адрес:</b> г. Рогачёв, ул. Ленина, 60\n\nЗадайте ваш вопрос, и я подробно на него отвечу!`;
      await messageSender.sendMessage(chatId, welcome);
      if (clientId) {
        await supabaseRepository.saveClientAndMessage(chatId, firstName, lastName, "bot", welcome, "telegram");
      }
      return;
    }

    try {
      // 3. Параллельно запускаем:
      //    а) вычисление вектора эмбеддинга для входящего вопроса
      //    б) загрузку последних реплик переписки (диалоговой памяти)
      const [queryEmbedding, chatHistory] = await Promise.all([
        generateEmbedding(rawText).catch((err) => {
          console.error("Ошибка векторизации вопроса:", err);
          return null;
        }),
        clientId
          ? supabaseRepository.getRecentChatHistory(clientId, 8)
          : Promise.resolve([]),
      ]);

      // 4. Поиск релевантных статей базы знаний (RAG) через RPC match_articles
      let matchedArticles: any[] = [];
      if (queryEmbedding && Array.isArray(queryEmbedding) && queryEmbedding.length > 0) {
        matchedArticles = await supabaseRepository.matchArticles(queryEmbedding, 0.50, 4);
      }

      // Отправляем еще раз статус "typing", если поиск/генерация занимает время
      await messageSender.sendChatAction(chatId, "typing");

      // 5. Генерация ответа через Gemini LLM с передачей контекста и памяти
      const reply = await geminiLlmProvider.generateResponse(
        rawText,
        chatHistory,
        matchedArticles
      );

      // 6. Отправка ответа в Telegram пользователю
      await messageSender.sendMessage(chatId, reply);

      // 7. Сохранение ответа бота в базу данных для истории и оператора
      if (clientId) {
        await supabaseRepository.saveClientAndMessage(
          chatId,
          firstName,
          lastName,
          "bot",
          reply,
          "telegram"
        );
      }
    } catch (error: any) {
      console.error("Ошибка в HandleMessageUseCase:", error?.message || error);
      const fallback = "Извините, произошла техническая заминка при обработке запроса. Вы можете связаться с администратором клиники «32Дент» напрямую по телефону: <b>+375 (44) 744-40-33</b>.";
      await messageSender.sendMessage(chatId, fallback);
      if (clientId) {
        await supabaseRepository.saveClientAndMessage(
          chatId,
          firstName,
          lastName,
          "bot",
          fallback,
          "telegram"
        );
      }
    }
  }

  async handleCallback(query: any) {
    const data = query.data;
    const chatId = query.message?.chat?.id;
    const firstName = query.from?.first_name || "";
    const lastName = query.from?.last_name || "";

    if (!data || !chatId) return;

    await supabaseRepository.saveClientAndMessage(
      chatId,
      firstName,
      lastName,
      "user",
      `[кнопка] ${data}`,
      "telegram"
    );

    await messageSender.sendMessage(chatId, `Вы выбрали: <b>${data}</b>`);
  }
}

export const handleMessageUseCase = new HandleMessageUseCase();
export const messageUseCase = handleMessageUseCase;
