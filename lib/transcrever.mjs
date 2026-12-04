import { GoogleGenAI } from "@google/genai";
import { gerarComRetentativa } from "./gemini-retry.mjs";

export const LIMITE_BYTES = 4 * 1024 * 1024; // a Vercel aceita até 4,5 MB por requisição
const LIMITE_TEXTO = 2000;
const TIPOS_ACEITOS = /^audio\/(webm|mp4|m4a|x-m4a|mpeg|mp3|ogg|wav|x-wav|aac|flac)$/;

// Campos da página que o Gemini pode preencher ou corrigir.
const CAMPOS = {
  nome: "Nome da pessoa, com iniciais maiúsculas. Se ela disser como se escreve ('com K', 'com N no final', 'com Y', 'com dois L', 'sem acento', soletrando), reescreva o nome aplicando cada instrução ao pé da letra: o nome tem de começar/terminar com a letra que ela indicou. Ex.: 'meu nome é Kauã com K e com N no final' => 'Kauan'; 'Cauã com C' => 'Cauã'; 'Tais com Y' => 'Tays'; 'Rafaela com dois L' => 'Rafaella'.",
  genero: "'f' ou 'm', pelo nome ou pelo jeito que a pessoa fala de si.",
  negocio: "Nome da loja, empresa ou marca, que vira o nome do site. Use quando a pessoa disser algo como 'o nome da minha loja é X', 'minha empresa se chama X', 'quero que o site se chame X'. Ex.: 'Oficina do Kauan', 'Doces da Maria'.",
  tipo: "Profissão ou tipo de negócio, curto, como a pessoa se apresenta. Ex.: 'Marido de aluguel', 'Oficina mecânica', 'Confeiteira'. Só quando ela disser o que faz ou mudar de ramo; acrescentar um serviço NÃO muda o tipo.",
  local: "Região do DF ou do entorno onde atende, com a grafia oficial. Ex.: 'Ceilândia', 'Taguatinga', 'Águas Claras'.",
  dias: "Dias de atendimento. Ex.: 'Segunda a sábado', 'Todos os dias', 'Fins de semana'.",
  horario: "Horário de atendimento. Ex.: '8h às 18h', 'Manhã e tarde'.",
  preco: "Preço, se dito. Ex.: 'A partir de R$ 50'.",
  telefone: "Telefone com DDD, só os dígitos.",
  servicos: "Lista dos serviços ou produtos que a pessoa oferece, cada um curto e com inicial maiúscula (ex.: para marido de aluguel: 'Instalação de chuveiro', 'Troca de tomada', 'Montagem de móveis'). Se ela estiver acrescentando ou tirando serviços, devolva a lista completa já atualizada, juntando com os da página atual. Máximo de 8. Null se ela não falou de serviços.",
  categoria: "Id da categoria (lista abaixo) que mais combina com a atividade principal da pessoa. Use 'servicos' se nenhuma combinar bem (ex.: marido de aluguel). Só preencha quando ela disser o que faz pela primeira vez ou mudar de ramo; acrescentar ou tirar um serviço NÃO muda a categoria. Senão, null.",
  descricao: "Uma frase curta e calorosa sobre o trabalho, para a página, sem repetir a profissão nem a região. Ex.: 'Pequenos reparos em casa, feitos com cuidado e pontualidade.' Null se ela não falou do que faz.",
  proibido: "true se a atividade descrita for ilegal no Brasil ou não puder ser divulgada (drogas, armas, documentos falsos, golpes, conteúdo sexual). Senão, null.",
};
const LISTAS = new Set(["servicos"]);
const BOOLEANOS = new Set(["proibido"]);

const ESQUEMA = {
  type: "OBJECT",
  properties: {
    dados: {
      type: "OBJECT",
      properties: Object.fromEntries(Object.keys(CAMPOS).map((c) => [
        c,
        LISTAS.has(c) ? { type: "ARRAY", items: { type: "STRING" }, nullable: true }
          : BOOLEANOS.has(c) ? { type: "BOOLEAN", nullable: true }
          : { type: "STRING", nullable: true },
      ])),
    },
  },
  required: ["dados"],
};

const PROMPT_TRANSCRICAO =
  "Transcreva este áudio em português do Brasil, exatamente como a pessoa falou. " +
  "Responda somente com a transcrição, sem comentários, aspas ou marcações. " +
  "Se não houver fala, responda com uma linha vazia.";

function montarPrompt({ texto, perfil, categorias }) {
  return [
    "Você ajuda o Fala Aí, um chat em que pequenos empreendedores do Distrito Federal montam a página do seu negócio falando.",
    `Mensagem da pessoa: """${texto}"""`,
    perfil ? `Página atual (para entender correções): ${JSON.stringify(perfil)}` : "Ainda não existe página.",
    "Em 'dados', preencha TODOS os campos que a pessoa informou, mudou ou corrigiu NESTA mensagem. Uma mesma mensagem pode mudar várias coisas ao mesmo tempo (ex.: nome e região): devolva todas. O que ela não falou fica null.",
    "Se ela pedir para mudar ou corrigir algo (nome, grafia, região, horário...), devolva o valor novo, já corrigido.",
    "Antes de responder, confira frase por frase da mensagem se alguma informação ficou de fora.",
    "Campos de 'dados':",
    ...Object.entries(CAMPOS).map(([c, d]) => `- ${c}: ${d}`),
    categorias ? `Categorias (id: descrição): ${categorias}` : "",
  ].join("\n");
}

let cliente = null;

export class ErroHttp extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

function lerPerfil(form) {
  const bruto = form.get("perfil");
  if (typeof bruto !== "string" || !bruto) return null;
  try {
    const p = JSON.parse(bruto);
    // só o que interessa, para o prompt não crescer à toa
    return Object.fromEntries(Object.keys(CAMPOS).filter((c) => p?.[c]).map((c) => [
      c,
      Array.isArray(p[c]) ? p[c].slice(0, 12).map((x) => String(x).slice(0, 80)) : String(p[c]).slice(0, 160),
    ]));
  } catch {
    return null;
  }
}

function limparDados(bruto) {
  const dados = {};
  for (const [c, v] of Object.entries(bruto ?? {})) {
    if (!(c in CAMPOS)) continue;
    if (LISTAS.has(c)) {
      const lista = Array.isArray(v) ? v.filter((x) => typeof x === "string" && x.trim()).map((x) => x.trim().slice(0, 60)).slice(0, 8) : [];
      if (lista.length) dados[c] = lista;
    } else if (BOOLEANOS.has(c)) {
      if (v === true) dados[c] = true;
    } else if (typeof v === "string" && v.trim()) {
      dados[c] = v.trim().slice(0, 200);
    }
  }
  return dados;
}

/**
 * Recebe o FormData da requisição ("audio" ou "texto", e opcionalmente "perfil" e "categorias")
 * e devolve { transcricao, dados, metricas }.
 * Áudio: 1) o Gemini transcreve; 2) o Gemini interpreta o texto. Texto: só o passo 2.
 */
export async function transcreverFormulario(form) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new ErroHttp(500, "GEMINI_API_KEY não configurada no servidor.");

  const audio = form.get("audio");
  let texto = typeof form.get("texto") === "string" ? form.get("texto").trim().slice(0, LIMITE_TEXTO) : "";
  const temAudio = audio && typeof audio !== "string" && typeof audio.arrayBuffer === "function";
  if (!temAudio && !texto) throw new ErroHttp(400, 'Envie um arquivo no campo "audio" ou uma mensagem no campo "texto".');

  cliente ??= new GoogleGenAI({ apiKey });
  const modelo = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  const inicio = Date.now();
  let retentativas = 0;
  const aoRepetir = () => { retentativas++; };
  const tokens = [];

  if (temAudio) {
    if (audio.size > LIMITE_BYTES) throw new ErroHttp(413, "Áudio grande demais. Grave um áudio mais curto.");
    // "audio/webm;codecs=opus" -> "audio/webm"
    const mimeType = (audio.type || "audio/webm").split(";")[0].trim().toLowerCase();
    if (!TIPOS_ACEITOS.test(mimeType)) throw new ErroHttp(415, `Formato de áudio não suportado: ${mimeType}`);
    const bytes = Buffer.from(await audio.arrayBuffer());
    const transcrito = await gerarComRetentativa(cliente, {
      model: modelo,
      contents: [{ inlineData: { mimeType, data: bytes.toString("base64") } }, { text: PROMPT_TRANSCRICAO }],
    }, aoRepetir);
    texto = transcrito.text?.trim() ?? "";
    tokens.push(transcrito.usageMetadata);
  }

  let dados = {};
  if (texto) {
    const categorias = typeof form.get("categorias") === "string" ? form.get("categorias").slice(0, 1500) : "";
    const interpretado = await gerarComRetentativa(cliente, {
      model: modelo,
      contents: montarPrompt({ texto, perfil: lerPerfil(form), categorias }),
      config: { responseMimeType: "application/json", responseSchema: ESQUEMA, temperature: 0 },
    }, aoRepetir);
    tokens.push(interpretado.usageMetadata);
    try {
      dados = limparDados(JSON.parse(interpretado.text ?? "{}").dados);
    } catch {
      dados = {};
    }
  }

  return {
    transcricao: texto,
    dados,
    metricas: { ms: Date.now() - inicio, tentativas: retentativas + 1, tokens },
  };
}

/** Converte qualquer erro em { status, erro }. */
export function descreverErro(error) {
  const mensagem = error instanceof Error ? error.message : "Falha ao processar o áudio.";
  const codigoNoErro = Number(error?.status ?? error?.statusCode);
  const codigoNaMensagem = Number(mensagem.match(/got status:\s*(\d{3})/i)?.[1]);
  const status = [codigoNoErro, codigoNaMensagem].find((c) => c >= 400 && c <= 599) ?? 500;
  return { status, erro: mensagem };
}
