# P3 — Rodadas 2/3: sessões autenticadas e login assistido

**Data:** 14/12/2026, 20:52–20:55 (America/Sao_Paulo) · **Agente:** DeepSeek local
**Hash instalado na coleta:** `399f6ab6a2` (após `a29e662`, verificação de sessão).
**Sem segredos:** aqui só contagens, estados e horários; nada de valor de cookie, senha ou identificador de conta.

## Resultado

| Loja | Sessão | Prova | Estado |
|---|---|---|---|
| Amazon | 16 cookies (20:02) | página “Sua conta” carregou com a sessão; `verificarSessao` → `autenticado_verificado` | usável |
| Mercado Livre | 23 cookies válidos salvos 20:53 | login concluído no Chrome normal: cookie `ssid`; 44 cookies brutos → 23 aceitos e cifrados | **sessão existe**, mas S20 headless recebe verificação de risco → `verificacao_humana_necessaria` |
| Shopee | 20 cookies válidos salvos 20:54 | login pelo Google com 2FA do dono: cookie `SPC_U`; 107 brutos → 20 aceitos e cifrados | **sessão existe**, mas S20 headless recebe CAPTCHA → `verificacao_humana_necessaria` |

Os três arquivos estão em `~/ponte/navegador-lojas/` com permissão 600: `amazon.cookies.enc`, `mercadoLivre.cookies.enc`, `shopee.cookies.enc`. A chave local (`.chave`) permanece; `PONTE_SENHA` não é necessária (T-0067).

## Como o login funcionou (e o que não funcionou)

1. `marketplaces/login.js` via **Chrome com automação (Puppeteer, headful)** no ML: a página fica sob banner de software de teste e o ML respondeu **“Você alcançou o limite de tentativas / no_feasible_authenticators”** para qualquer conta. Abortado sem insistir.
2. **Chrome normal**: perfil novo em `C:\Users\Public\ponte-login-normal`, aberto diretamente pelo executável com `--remote-debugging-port=9223`, sem `--enable-automation` e sem Puppeteer.launch. Confirmado `navigator.webdriver === false`. O dono digitou usuário e senha na própria janela; a senha não passou pelo código.
3. O monitor conectou por CDP só para observar cookies: `ssid` (ML) → salvou cookie JSON local → enviado ao S20 via SSH e cifrado com `marketplaces/sessao.guardar`; depois abriu `https://shopee.com.br/buyer/login`; o dono concluiu o login com **Google 2FA**; `SPC_U` → mesma transferência e cifragem.
4. No S20 (headless), `verificarSessao('mercadoLivre')`: sem user-agent alternativo veio a página `Hubo un error accediendo a esta pagina…`; com UA normal veio `/captcha/wall/web-risk-verification` (verificação de segurança). `verificarSessao('shopee')`: bloqueio `captcha`. Bypass autorizado pelo dono depois (16/12/2026): a solução precisa ser local no S20.

O código de verificação agora classifica `Hubo un error…`, `web-risk-verification` e “verificação de segurança” como `verificacao_humana_necessaria` (teste novo).

## Impacto real

- **Amazon**: pesquisa/leitura reais funcionam no S20 (ver R1).
- **Mercado Livre e Shopee**: o login e o armazenamento da sessão funcionaram, mas o Chromium headless do S20 **não consegue passar da página de risco/CAPTCHA**. Portanto, a Sear h ao vivo pelo S20 nessas duas lojas ainda não é funcional (bloqueio da plataforma; não é erro de credencial).
- O site do ML em headless também responde erro sem UA de browser normal — a limitação é do acesso automatizado, não da sessão.
- Pendente: resolver no S20 (perfil persistente local, API ou bypass local). Caminho remoto (Chrome do notebook) foi removido por decisão do dono em 16/12/2026.

## Próximos passos

- Repetir `verificarSessao` quando o bloqueio do ML/Shopee sair; manter as sessões cifradas.
- Registrar na matriz de capacidades: ML e Shopee com sessão salva mas verificação humana necessária; Amazon verificado.
- Continuar as rodadas de comparação/equilíbrio/estoque/WhatsApp sem depender do login bloqueado.
