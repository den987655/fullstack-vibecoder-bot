import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";
import { listMessagesUseCase } from "../../modules/clients/application/list-messages.use-case.ts";

export default {
  fetch: withSupabase({ auth: "user" }, async (req: Request) => {
    if (req.method !== "GET") {
      return Response.json({ error: "Method Not Allowed" }, { status: 405 });
    }

    try {
      const url = new URL(req.url);
      const clientIdParam = url.searchParams.get("clientId");
      const clientId = clientIdParam ? Number(clientIdParam) : null;

      const messages = await listMessagesUseCase.execute({ clientId });
      return Response.json(messages, { status: 200 });
    } catch (err: any) {
      console.error("Messages function error:", err);
      return Response.json({ error: err.message || "Internal server error" }, { status: 500 });
    }
  }),
};
