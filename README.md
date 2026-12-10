# 🎵 BotMusic — Discord Music Bot

Bot de música para Discord feito em **TypeScript + Discord.js v14 + `@discordjs/voice` + `yt-dlp` + `ffmpeg`**, com interface **Embed interativa** e limpeza automática de embeds.

## ✨ Funcionalidades

- **Fontes suportadas**:
  - Links do **YouTube** (vídeos, shorts, YouTube Music e **playlists**)
  - Links do **Spotify** (faixas, **playlists** e **álbuns** — funciona sem precisar de API key do Spotify!)
  - **Busca direta por texto** (`/play lofi hip hop` ou pelo botão **➕ Pedir**)
- **Indicador visual de origem**:
  - Cor dinâmica do embed (`#FF0000` para YouTube, `#1DB954` para Spotify)
  - Ícone oficial da origem no cabeçalho do embed + badge (`🔴 YT` / `🟢 SP`) na fila e na próxima música
- **Interface de controle (Embed interativo)**:
  - Barra de progresso atualizada em tempo real
  - Botões: `⏮️ Anterior`, `⏸️/▶️ Pausar/Retomar`, `⏭️ Pular`, `🔁 Loop (Off / Faixa / Fila)`, `⏹️ Parar`, `🔀 Embaralhar`, `🔉 -10%`, `🔊 +10%`, `📜 Fila` (com paginação) e `➕ Pedir` (abre modal direto no Discord!)
- **Remoção automática de embeds**:
  - Clicar em **⏹️ Parar** no embed ou usar `/stop` -> desconecta e **apaga o embed**
  - **Expulsar / desconectar o bot da call** manualmente -> detecta via `voiceStateUpdate`, encerra o player e **apaga o embed instantaneamente**
  - **Call vazia** ou **fila encerrada** -> desconecta após o timeout (`IDLE_TIMEOUT_SECONDS`) e **apaga o embed**
  - Desligar o bot (`Ctrl+C`) -> apaga os embeds ativos antes de encerrar

## 🚀 Como configurar e rodar

1. **Crie o arquivo `.env`** copiando o exemplo:
   ```powershell
   Copy-Item .env.example .env
   ```
2. **Preencha o `.env`** com as credenciais do [Discord Developer Portal](https://discord.com/developers/applications):
   - `DISCORD_TOKEN`: Token do bot (aba **Bot**)
   - `DISCORD_CLIENT_ID`: Application ID (aba **General Information**)
   - `DISCORD_GUILD_ID` *(opcional)*: ID do seu servidor para registrar os comandos `/` instantaneamente
3. **Convide o bot** para seu servidor com os escopos `bot` e `applications.commands` e permissões:
   - `Send Messages`, `Embed Links`, `Manage Messages` (opcional), `Connect`, `Speak`
4. **Inicie o bot**:
   ```powershell
   npm run dev
   ```
   Ou compile e rode em produção:
   ```powershell
   npm run build
   npm start
   ```

## 🎮 Comandos disponíveis

| Comando | Descrição |
| --- | --- |
| `/play <busca>` | Toca link do YouTube, Spotify (música/playlist/álbum) ou busca por texto |
| `/stop` | Para, desconecta da call e apaga o embed |
| `/skip` | Pula a música atual |
| `/pause` | Pausa ou retoma a música |
| `/queue` | Mostra a fila paginada com origem de cada música |
| `/volume <0-150>` | Ajusta o volume |
| `/loop <off\|track\|queue>` | Define o modo de repetição |
| `/shuffle` | Embaralha a fila |
| `/remove <posicao>` | Remove uma música da fila |
| `/clear` | Limpa a fila |
| `/nowplaying` | Reenvia o painel de controle para o final do chat |
