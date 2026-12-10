import 'dotenv/config';
import { ActivityType, Client, Events, GatewayIntentBits, REST, Routes } from 'discord.js';
import { commandDefinitions } from './commands/definitions';
import { handleInteraction } from './handlers/interactions';
import { playerManager } from './player/PlayerManager';

const token = process.env.DISCORD_TOKEN?.trim();

if (!token) {
  console.error('❌ DISCORD_TOKEN não encontrado! Copie .env.example para .env e preencha seu token.');
  process.exit(1);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildVoiceStates,
  ],
});

client.once(Events.ClientReady, async (readyClient) => {
  console.log(`🎵 Bot online como ${readyClient.user.tag} (${readyClient.user.id})`);

  readyClient.user.setPresence({
    activities: [{ name: '/play • YouTube & Spotify', type: ActivityType.Listening }],
    status: 'online',
  });

  // Registra comandos slash automaticamente ao iniciar (se DISCORD_CLIENT_ID estiver definido)
  const clientId = process.env.DISCORD_CLIENT_ID?.trim() || readyClient.user.id;
  const guildId = process.env.DISCORD_GUILD_ID?.trim();
  try {
    const rest = new REST({ version: '10' }).setToken(token);
    if (guildId) {
      await rest.put(Routes.applicationGuildCommands(clientId, guildId), {
        body: commandDefinitions,
      });
      console.log(`✅ ${commandDefinitions.length} comandos slash sincronizados no servidor ${guildId}.`);
    } else {
      await rest.put(Routes.applicationCommands(clientId), {
        body: commandDefinitions,
      });
      console.log(`✅ ${commandDefinitions.length} comandos slash sincronizados globalmente.`);
    }
  } catch (err) {
    console.warn('⚠️ Não foi possível sincronizar comandos automaticamente:', (err as Error).message);
  }
});

client.on(Events.InteractionCreate, (interaction) => {
  void handleInteraction(interaction);
});

client.on(Events.VoiceStateUpdate, (oldState, newState) => {
  if (!client.user) return;
  void playerManager.handleVoiceStateUpdate(oldState, newState, client.user.id);
});

let shuttingDown = false;
async function gracefulShutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n🛑 Recebido ${signal}. Encerrando players e limpando embeds ativos...`);
  await playerManager.destroyAll('shutdown');
  client.destroy();
  process.exit(0);
}

process.on('SIGINT', () => void gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => void gracefulShutdown('SIGTERM'));

client.login(token).catch((err) => {
  console.error('❌ Falha ao conectar no Discord:', err);
  process.exit(1);
});
