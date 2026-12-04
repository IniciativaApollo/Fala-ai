# Fala Aí: protótipo + transcrição com Gemini

A pessoa grava um áudio no chat. O áudio vai para `/api/processar`, o Gemini
transcreve e o Fala Aí monta a página com o que foi dito. A transcrição não
aparece no chat, só o áudio e a resposta do bot.

Também dá para mandar um áudio pronto: toque no clipe (📎) e escolha um arquivo
(mp3, m4a, ogg/opus do WhatsApp, wav ou webm, até 4 MB). Ele segue o mesmo caminho
de um áudio gravado.

## Publicar na Vercel

1. Suba esta pasta para um repositório no GitHub. O `.env` fica de fora.
2. Na Vercel: **Add New → Project**, importe o repositório.
   - Framework Preset: **Other**. Não precisa de comando de build.
3. Em **Environment Variables**, adicione:
   - `GEMINI_API_KEY` = sua chave do Gemini
   - `GEMINI_MODEL` = `gemini-3.5-flash-lite` (opcional)
4. Clique em **Deploy**. O site abre em `https://seu-projeto.vercel.app`.

Se mudar a chave depois, faça um novo deploy (**Deployments → Redeploy**).

Pelo terminal também funciona: `npx vercel` e, para produção, `npx vercel --prod`.
As variáveis de ambiente continuam sendo configuradas no painel.

## Rodar no computador

```sh
npm install
cp .env.example .env   # coloque sua chave no .env
npm start              # abre em http://localhost:3000
```

## Estrutura

- `public/index.html`: o protótipo, servido na raiz do site.
- `api/processar.js`: função da Vercel que recebe o áudio e devolve a transcrição.
- `lib/transcrever.mjs`: chamada ao Gemini, com validação de tamanho e formato.
- `lib/gemini-retry.mjs`: tenta de novo se o Gemini estiver ocupado (503).
- `server.mjs`: servidor local (`npm start`). A Vercel não usa este arquivo.

## Bom saber

- O microfone só funciona em `https` ou `localhost`. Na Vercel já é `https`.
- Limite de 4 MB por áudio, que dá alguns minutos de fala.
- A API só aceita chamadas do próprio site. Para liberar outro domínio, crie a
  variável `CORS_ORIGIN` com o endereço, por exemplo `https://falaai.app`.
- Se a API falhar, o protótipo usa o reconhecimento de voz do Chrome. Se esse
  também falhar, mostra uma página de exemplo, e a apresentação não trava.
- Os logs da Vercel (**Project → Logs**) mostram cada transcrição.
