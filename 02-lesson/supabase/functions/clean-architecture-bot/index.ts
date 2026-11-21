import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";
import { getHometaskUseCase } from "../../modules/clients/application/get-hometask.use-case.ts";
import { handleTelegramMessageUseCase } from "../../modules/clients/application/handle-telegram-message.use-case.ts";
import { handleTelegramCallbackUseCase } from "../../modules/clients/application/handle-telegram-callback.use-case.ts";

export default {
  fetch: withSupabase({ auth: "none" }, async (req: Request) => {
    const method = req.method;

    // 1. Роут для домашнего задания (GET запрос)
    if (method === "GET") {
      const data = getHometaskUseCase.execute();
      return Response.json(data, { status: 200 });
    }

    // 2. Роут для вебхука Telegram (POST запрос)
    if (method === "POST") {
      // Проверка секретного токена вебхука, если он настроен
      const webhookSecret = Deno.env.get("TELEGRAM_WEBHOOK_SECRET");
      const incomingSecret = req.headers.get("x-telegram-bot-api-secret-token");

      if (webhookSecret && incomingSecret !== webhookSecret) {
        console.warn("Неверный секретный токен вебхука Telegram");
        return new Response("Unauthorized", { status: 401 });
      }

      try {
        const update = await req.json();

        if (update.message?.text) {
          const chatId = update.message.chat.id;
          const text = update.message.text;
          const firstName = update.message.from?.first_name || "";
          const lastName = update.message.from?.last_name || "";

          await handleTelegramMessageUseCase.execute({
            chatId,
            text,
            firstName,
            lastName,
          });
        } else if (update.callback_query) {
          await handleTelegramCallbackUseCase.execute({
            callbackQuery: update.callback_query,
          });
        }
      } catch (error) {
        // Всегда возвращаем 200 Telegram, чтобы не зацикливать доставку обновления при ошибке
        console.error("Ошибка при обработке вебхука Telegram:", error);
      }

      return Response.json({ ok: true }, { status: 200 });
    }

    return new Response("Not Found", { status: 404 });
  }),
};
