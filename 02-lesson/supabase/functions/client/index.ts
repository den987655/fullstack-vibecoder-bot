import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";
import { listClientsUseCase } from "../../modules/clients/application/list-clients.use-case.ts";

export default {
  fetch: withSupabase({ auth: "user" }, async (req: Request) => {
    if (req.method !== "GET") {
      return Response.json({ error: "Method Not Allowed" }, { status: 405 });
    }

    try {
      const clients = await listClientsUseCase.execute();
      return Response.json(clients, { status: 200 });
    } catch (err: any) {
      console.error("Client function error:", err);
      return Response.json({ error: err.message || "Internal server error" }, { status: 500 });
    }
  }),
};
