import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";

// Development only: serves /api/chat from api/chat.ts so `pnpm dev` works without the
// Vercel CLI. Server-side env (OPENROUTER_API_KEY) is read here and never sent to the page.
function devApi(env: Record<string, string>): Plugin {
  return {
    name: "maskline-dev-api",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/api/config", async (_req, res) => {
        const { configFromEnv } = await server.ssrLoadModule("/api/config.ts");
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(configFromEnv(env)));
      });
      server.middlewares.use("/api/chat", async (req, res) => {
        res.setHeader("content-type", "application/json");
        if (req.method !== "POST") {
          res.statusCode = 405;
          res.end(JSON.stringify({ error: "method_not_allowed" }));
          return;
        }
        let raw = "";
        for await (const chunk of req) raw += chunk;
        let body: unknown = null;
        try {
          body = JSON.parse(raw);
        } catch {
          body = null;
        }
        const { chatFromEnv } = await server.ssrLoadModule("/api/chat.ts");
        const r = await chatFromEnv(body, env);
        res.statusCode = r.status;
        res.end(JSON.stringify(r.json));
      });
    },
  };
}

// The public REST API sends no CORS headers, so the browser reaches it through
// the dev (and preview) server: /lcd/* is forwarded to QORE_REST_PROXY_TARGET.
// In production, serve the app behind a proxy that does the same, or set
// VITE_QORE_REST_URL to an endpoint that allows your origin.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "");
  const target = env.QORE_REST_PROXY_TARGET || "http://localhost:1317";
  const proxy = {
    "/lcd": { target, changeOrigin: true, rewrite: (p: string) => p.replace(/^\/lcd/, "") },
  };
  return {
    plugins: [react(), devApi(env)],
    server: { port: 5173, proxy },
    preview: { proxy },
  };
});
