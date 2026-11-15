import { createClient } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const supabase = createClient(supabaseUrl, supabaseServiceKey);

export interface MatchedArticle {
  id: number;
  title: string;
  content: string;
  category: string;
  similarity: number;
}

export interface ChatMessagePart {
  role: "user" | "model";
  parts: Array<{ text: string }>;
}

export class SupabaseRepository {
  /**
   * Сохраняет клиента и сообщение в таблицах clients и messages
   */
  async saveClientAndMessage(
    chatId: string | number,
    firstName: string,
    lastName: string,
    author: string,
    body: string,
    messengerType: string
  ): Promise<number | undefined> {
    const strChatId = String(chatId);
    const { data: clients, error: selectError } = await supabase
      .from("clients")
      .select("id")
      .eq("user_telegram_id", strChatId);

    if (selectError) {
      console.error("Ошибка при поиске клиента:", selectError);
      return undefined;
    }

    let clientId: number;
    const now = new Date().toISOString();

    if (!clients || clients.length === 0) {
      const { data: newClient, error: insertError } = await supabase
        .from("clients")
        .insert([{
          user_telegram_id: strChatId,
          first_name: firstName,
          last_name: lastName || "",
          last_message_at: now,
        }])
        .select()
        .single();

      if (insertError) {
        console.error("Ошибка при создании клиента:", insertError);
        return undefined;
      }
      clientId = newClient.id;
    } else {
      clientId = clients[0].id;
      const { error: updateError } = await supabase
        .from("clients")
        .update({ last_message_at: now, first_name: firstName, last_name: lastName || "" })
        .eq("id", clientId);

      if (updateError) {
        console.error("Ошибка при обновлении клиента:", updateError);
      }
    }

    const { error: messageError } = await supabase
      .from("messages")
      .insert([{
        client_id: clientId,
        author: author,
        body: body,
        messanger_user_id: strChatId,
        messenger_type: messengerType,
        created_at: now,
      }]);

    if (messageError) {
      console.error("Ошибка при сохранении сообщения:", messageError);
    }

    return clientId;
  }

  /**
   * Загружает историю последних сообщений клиента для контекста диалога Gemini
   */
  async getRecentChatHistory(clientId: number, limit = 6): Promise<ChatMessagePart[]> {
    if (!clientId) return [];

    const { data, error } = await supabase
      .from("messages")
      .select("author, body, created_at")
      .eq("client_id", clientId)
      .order("created_at", { ascending: false })
      .limit(limit);

    if (error || !data) {
      console.error("Ошибка при загрузке истории сообщений:", error);
      return [];
    }

    // Разворачиваем в хронологический порядок
    const chronological = [...data].reverse();

    const history: ChatMessagePart[] = [];
    for (const msg of chronological) {
      const text = (msg.body || "").trim();
      if (!text || text.startsWith("[кнопка]")) continue;

      const role = msg.author === "bot" ? "model" : "user";

      // Схлопываем подряд идущие реплики одной роли, если они есть
      const last = history[history.length - 1];
      if (last && last.role === role) {
        last.parts[0].text += `\n${text}`;
      } else {
        history.push({
          role,
          parts: [{ text }],
        });
      }
    }

    return history;
  }

  /**
   * Выполняет семантический векторный поиск релевантных статей клиники через RPC match_articles
   */
  async matchArticles(
    queryEmbedding: number[],
    matchThreshold = 0.55,
    matchCount = 3
  ): Promise<MatchedArticle[]> {
    const { data, error } = await supabase.rpc("match_articles", {
      query_embedding: queryEmbedding,
      match_threshold: matchThreshold,
      match_count: matchCount,
    });

    if (error) {
      console.error("Ошибка RPC match_articles:", error);
      return [];
    }

    return (data as MatchedArticle[]) ?? [];
  }
}

export const supabaseRepository = new SupabaseRepository();
