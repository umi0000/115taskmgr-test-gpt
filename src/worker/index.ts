import { Hono } from "hono";
import { routes } from "./routes";
import { jsonError } from "./errors";

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  KEYCLOAK_ISSUER: string;
  KEYCLOAK_CLIENT_ID: string;
  KEYCLOAK_CLIENT_SECRET: string;
  PUBLIC_ORIGIN: string;
  SESSION_SECRET: string;
}

const app = new Hono<{ Bindings: Env }>();

app.onError((error) => jsonError(error));
app.get("/api/health", (c) => c.json({ ok: true, service: "studio-taskboard" }));
app.route("/", routes);

app.all("*", async (c) => {
  if (!c.env.ASSETS) {
    return c.text("Assets binding is not configured", 500);
  }
  return c.env.ASSETS.fetch(c.req.raw);
});

export default app;
