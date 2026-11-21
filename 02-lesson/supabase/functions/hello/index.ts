import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";

export default {
  fetch: withSupabase({ auth: "none" }, async (req: Request) => {
    let name = "World";

    if (req.method === "POST") {
      try {
        const data = await req.json();
        if (data && data.name) {
          name = data.name;
        }
      } catch {
        // Игнорируем ошибку парсинга
      }
    }

    return Response.json({ message: `Hello ${name}!` }, { status: 200 });
  }),
};
