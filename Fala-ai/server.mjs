// Servidor para rodar no computador: npm start  ->  http://localhost:3000
// (Na Vercel quem responde é api/processar.js; este arquivo não é usado lá.)
import "dotenv/config";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { transcreverFormulario, descreverErro } from "./lib/transcrever.mjs";

const PORT = Number(process.env.PORT ?? 3000);
const PAGINA = fileURLToPath(new URL("./public/index.html", import.meta.url));
// "null" libera o index.html aberto direto do computador (file://).
const ORIGENS = new Set(["null", ...(process.env.CORS_ORIGIN ?? "").split(",").map((o) => o.trim()).filter(Boolean)]);

if (!process.env.GEMINI_API_KEY) {
  console.error("Defina GEMINI_API_KEY no arquivo .env antes de iniciar o servidor.");
  process.exit(1);
}

function enviarJson(res, status, dados) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(dados));
}

createServer(async (req, res) => {
  const caminho = new URL(req.url ?? "/", "http://localhost").pathname;

  if (req.method === "GET" && (caminho === "/" || caminho === "/index.html")) {
    try {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(await readFile(PAGINA));
    } catch {
      enviarJson(res, 500, { erro: "Não encontrei public/index.html." });
    }
    return;
  }

  if (caminho !== "/api/processar") return enviarJson(res, 404, { erro: "Rota não encontrada." });

  const origin = req.headers.origin;
  const permitida = !origin || origin === `http://${req.headers.host}` || ORIGENS.has(origin);
  if (origin && permitida) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  }
  if (req.method === "OPTIONS") return void res.writeHead(permitida ? 204 : 403).end();
  if (!permitida) return enviarJson(res, 403, { ok: false, erro: "Origem não autorizada." });
  if (req.method !== "POST") return enviarJson(res, 405, { ok: false, erro: "Método não permitido." });

  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const form = await new Request("http://localhost", {
      method: "POST",
      headers: { "content-type": req.headers["content-type"] ?? "" },
      body: Buffer.concat(chunks),
    }).formData();
    const { transcricao, dados, metricas } = await transcreverFormulario(form);
    console.log(`[${new Date().toLocaleTimeString("pt-BR")}] Transcrição (${metricas.ms} ms): ${transcricao}`);
    console.log("   Entendido:", JSON.stringify(dados));
    enviarJson(res, 200, { ok: true, transcricao, dados, metricas });
  } catch (error) {
    const { status, erro } = descreverErro(error);
    console.error("Erro na transcrição:", erro);
    enviarJson(res, status, { ok: false, erro });
  }
}).listen(PORT, () => {
  console.log(`Fala Aí rodando em http://localhost:${PORT}`);
});
