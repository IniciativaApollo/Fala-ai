// O Gemini às vezes responde em menos de 1 s e às vezes demora uns 7 s, sem motivo aparente.
// Se a primeira chamada passar de RESERVA_MS, disparamos uma segunda igual e usamos
// a que chegar primeiro.
const RESERVA_MS = Number(process.env.GEMINI_RESERVA_MS ?? 2500);

function chamarComReserva(ai, parametros) {
  return new Promise((resolve, reject) => {
    let pendentes = 1;
    let ultimoErro = null;
    let terminou = false;
    const concluir = (r) => { if (!terminou) { terminou = true; clearTimeout(timer); resolve(r); } };
    const falhar = (e) => { ultimoErro = e; if (--pendentes === 0 && !terminou) { terminou = true; clearTimeout(timer); reject(ultimoErro); } };
    const disparar = () => ai.models.generateContent(parametros).then(concluir, falhar);
    disparar();
    const timer = RESERVA_MS > 0 ? setTimeout(() => { if (!terminou) { pendentes++; disparar(); } }, RESERVA_MS) : null;
  });
}

export async function gerarComRetentativa(ai, parametros, aoRepetir = () => {}) {
  const maxTentativas = 3;

  for (let tentativa = 1; tentativa <= maxTentativas; tentativa++) {
    try {
      return await chamarComReserva(ai, parametros);
    } catch (error) {
      const mensagem = error instanceof Error ? error.message : String(error);
      const status = Number(error?.status ?? error?.statusCode);
      const indisponivel = status === 503 || /got status:\s*503\b/i.test(mensagem);

      if (!indisponivel || tentativa === maxTentativas) throw error;

      const esperaMs = 1000 * 2 ** (tentativa - 1);
      aoRepetir({ tentativa: tentativa + 1, maxTentativas, esperaMs });
      await new Promise((resolve) => setTimeout(resolve, esperaMs));
    }
  }
}
