// Função da Vercel: POST /api/processar  (campo multipart "audio")
import { transcreverFormulario, descreverErro } from "../lib/transcrever.mjs";

export const maxDuration = 30;

const json = (status, dados) =>
  new Response(JSON.stringify(dados), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

function origemPermitida(request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  if (origin === new URL(request.url).origin) return true;
  const extras = (process.env.CORS_ORIGIN ?? "").split(",").map((o) => o.trim()).filter(Boolean);
  return extras.includes(origin);
}

export async function POST(request) {
  if (!origemPermitida(request)) return json(403, { ok: false, erro: "Origem não autorizada." });
  try {
    const form = await request.formData();
    const { transcricao, dados, metricas } = await transcreverFormulario(form);
    console.log(`Transcrição (${metricas.ms} ms): ${transcricao}`, JSON.stringify(dados));
    return json(200, { ok: true, transcricao, dados, metricas });
  } catch (error) {
    const { status, erro } = descreverErro(error);
    console.error("Erro na transcrição:", erro);
    return json(status, { ok: false, erro });
  }
}

export function GET() {
  return json(405, { ok: false, erro: "Use POST com o áudio no campo \"audio\" ou a mensagem no campo \"texto\"." });
}
