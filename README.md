# EXIT 8 — Bot de WhatsApp (Riki Nation)

Bot multifuncional para WhatsApp construído em **Node.js** sobre `whatsapp-web.js`, com base de dados **SQLite**, economia virtual, modo RPG & Isekai, jogos individuais e em grupo, quiz com geração dinâmica via **Google Gemini**, downloads de multimédia e sistema avançado de stickers (estáticos, animados e sonoros).

> **Aviso:** Este projecto utiliza `whatsapp-web.js` (biblioteca não oficial). Alterações externas no WhatsApp Web podem afectar a ligação e o uso automatizado está sujeito às políticas da plataforma. Utilize um número dedicado para o bot e nunca partilhe `.env`, `cookies.txt`, `.wwebjs_auth/` ou `data/bot.sqlite`.

---

## 1. Arquitectura Geral

O ponto de entrada do bot encontra-se em `src/index.js`, que inicializa o cliente `whatsapp-web.js` (`LocalAuth`), carrega a persistência SQLite (`src/store.js`), gere a fila global de execução (`src/queueManager.js`) e encaminha comandos para os respectivos handlers modulares:

- **Core & Persistência:** `src/index.js`, `src/store.js`, `src/queueManager.js`, `src/reactionHelper.js`
- **Menus & Comandos de Utilizador:** `src/menuHandler.js`, `src/userCommandsHandler.js`
- **RPG Isekai:** `src/isekai.js`, `src/isekaiHandler.js`
- **Jogos em Grupo & Quiz:** `src/partyGames.js`, `src/partyGamesData.js`, `src/groupQuiz.js`
- **Multimédia & Stickers:** `src/mediaHandler.js`, `src/mediaProcessor.js`, `src/mediaCache.js`, `src/soundStickerEngine.js`, `src/stickerFraming.js`
- **Downloads & Pesquisa:** `src/downloadEngine/` (YouTube, Instagram, TikTok, Facebook, pesquisa, conversor, limpeza e fila), `src/downloadState.js`, `src/imageSearch.js`, `src/pinterest.js`

---

## 2. Funcionalidades Principais

- **Economia Virtual & Carreiras:** `!registo`, `!perfil`, `!saldo`, `!diario`, `!trabalhar`, `!depositar`, `!levantar`, `!pagar`, `!funcoes`, `!funcao`, `!imoveis`, `!comprarimovel`, `!aluguel`, `!emprestimo`, `!top`.
- **RPG & Modo Isekai:** `!rpg`, `!isekai`, `!heroi`, `!dungeon`, `!lutar`, `!raid`, `!entrarraid`, `!duelo`, `!loja`, `!comprar`, `!inventario`, `!usar`, `!registrarGuilda` (`!registrarguilda`), `!topdg`.
- **Jogos Individuais & Em Grupo:** `!cara`, `!dados`, `!slots`, `!roleta`, `!crash`, `!ppt`, `!corrida`, `!loteria`, `!adivinhar`, `!impostor`, `!mafia`, `!paredao`, `!votacao`, `!roubo`.
- **Quiz & Inteligência Artificial:** `!quiz`, `!quizgrupo`, `!ia` (integração exclusiva com Google Gemini via `@google/genai`).
- **Downloads & Pesquisa:** `!play`, `!video`, `!baixar`, `!insta`, `!tiktok`, `!fb`, `!img`, `!img2`, `!pesquisar`, `!definir`.
- **Stickers & Conversão de Áudio/Vídeo:** `!sticker`, `!asticker` (stickers animados), stickers sonoros (`soundStickerEngine.js`), `!toimg`, `!tomp3`, `!tovoz`, `!cortar`, `!comprimir`, comandos personalizados (`!ccriar`, `!clistar`, `!cdel`).
- **Administração de Grupos & Bot:** `!menu`, `!ajuda`, `!ban`, `!adicionar`, `!promover`, `!rebaixar`, `!mutar`, `!desmutar`, `!todos`, `!botgrupos`, `!botpermitir`, `!botbloquear`, `!botstatus`, `!botestabilizar`, `!botreset`, `!dar`, `!tirar`.

---

## 3. Requisitos de Instalação

- **Node.js:** `>= 20` (recomendado **Node.js 20 LTS** ou **22 LTS**; `engines.node` definido como `>=20` em `package.json`).
- **npm:** incluído com o Node.js.
- **Compilação nativa:** ferramentas de build (`build-essential` e `python3` em Linux) para o pacote nativo `better-sqlite3`, além de dependências do Chromium/Puppeteer em servidores Linux headless.
- **Dependências externas de sistema (Linux):** `ffmpeg`, `ffprobe` e `yt-dlp`.

---

## 4. Dependências do Sistema Linux (FFmpeg, yt-dlp e Chromium)

Num servidor Ubuntu/Debian (VPS), instale as dependências de sistema necessárias para stickers, áudio/vídeo, downloads e Puppeteer:

```bash
sudo apt update
sudo apt install -y ffmpeg python3 build-essential curl \
  libnss3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 \
  libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 \
  libgbm1 libasound2t64
```

*(Nota: em versões anteriores do Ubuntu onde `libasound2t64` não exista, utilize `libasound2`.)*

Instale ou actualize o `yt-dlp`:

```bash
sudo curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp
sudo chmod a+rx /usr/local/bin/yt-dlp
```

Confirme as instalações:

```bash
ffmpeg -version
ffprobe -version
yt-dlp --version
```

---

## 5. Preparação do `.env` e Google Gemini API

1. Copie o ficheiro de exemplo para `.env`:
   ```bash
   cp .env.example .env
   ```
2. Obtenha uma chave da **Google Gemini API** no [Google AI Studio](https://aistudio.google.com/).
3. Edite o `.env` e preencha pelo menos:
   ```env
   GEMINI_API_KEY=sua_chave_aqui
   GEMINI_MODEL=gemini-3.8-flash
   BOT_PREFIX=!
   ADMIN_NUMBERS=258XXXXXXXXX
   ```
   - `ADMIN_NUMBERS`: números WhatsApp com indicativo internacional, apenas dígitos, separados por vírgula (sem `+` nem espaços).
   - Se precisar de cookies para downloads do YouTube em VPS, configure `YTDLP_COOKIES_FILE=cookies.txt` (pode gerar com `node scripts/gen_cookies.js`).

---

## 6. Instalação das Dependências

Dentro da pasta do projecto:

```bash
npm ci
```

*(Ou `npm install` caso esteja a instalar pela primeira vez fora de um ambiente reproduzível.)*

Durante a instalação, o script `postinstall` definido em `package.json` executa automaticamente os patches necessários para `whatsapp-web.js`:
- `scripts/patch-whatsapp-auth-polling.cjs`
- `scripts/patch-whatsapp-navigation.cjs`

Estes patches ajustam o polling de autenticação (`Debug.VERSION` e estado do socket) e o timeout/estratégia de navegação (`domcontentloaded`, `120000 ms`) no `node_modules/whatsapp-web.js/src/Client.js`.

---

## 7. Inicialização do Bot e Sessão WhatsApp

Para iniciar o bot:

```bash
npm start
```

1. Na primeira execução, será exibido um **QR Code** no terminal.
2. No telemóvel, abra o **WhatsApp** → **Dispositivos associados** → **Associar dispositivo** e leia o QR Code.
3. A sessão é guardada localmente em `.wwebjs_auth/` (via `LocalAuth`), permitindo reinícios futuros sem ler novamente o QR Code enquanto a sessão permanecer válida.
4. Em produção (VPS), recomenda-se gerir o processo com `systemd` ou `pm2`.

---

## 8. Execução dos Testes

Para executar a suíte de testes unitários com o runner nativo do Node.js (`node --test`):

```bash
npm test
```

Os testes em `test/` validam módulos como `store.js`, `isekai.js`, `downloadEngine/` e expansões de comandos sem iniciar o cliente WhatsApp.

---

## 9. Estrutura das Pastas

```text
EXIT8-GITHUB-READY/
├── assets/                  # Imagens dos menus, banners RPG e avatar
├── scripts/                 # Patches pós-instalação (whatsapp-web.js) e gerador de cookies
├── src/                     # Código-fonte principal do bot
│   └── downloadEngine/      # Motor de downloads e providers (YouTube, IG, TikTok, FB)
├── test/                    # Suíte de testes unitários (node --test)
├── .env.example             # Modelo de variáveis de ambiente (sem segredos)
├── .gitignore               # Exclusões de sessão, base de dados, segredos e temporários
├── package.json             # Metadados, dependências e scripts (start, test, postinstall)
└── package-lock.json        # Árvore exacta de dependências
```

*(As pastas `data/` e `.wwebjs_auth/` são criadas automaticamente em tempo de execução e permanecem ignoradas pelo Git.)*

---

## 10. Cuidados com Backups e Credenciais

- **Nunca** faça commit de `.env`, `cookies.txt`, `.wwebjs_auth/`, `.wwebjs_cache/` ou `data/bot.sqlite`.
- Para fazer backup seguro em produção, pare o bot antes de copiar `data/bot.sqlite` (juntamente com `-wal`/`-shm` se existirem), `.env` e `.wwebjs_auth/`.
- Caso suspeite que uma chave de API foi exposta, revogue-a imediatamente no Google AI Studio e gere uma nova.
