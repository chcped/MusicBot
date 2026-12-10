import 'dotenv/config';
import { REST, Routes } from 'discord.js';
import { commandDefinitions } from './commands/definitions';

async function deploy() {
  const token = process.env.DISCORD_TOKEN?.trim();
  const clientId = process.env.DISCORD_CLIENT_ID?.trim();
  const guildId = process.env.DISCORD_GUILD_ID?.trim();

  if (!token || !clientId) {
    console.error('❌ Defina DISCORD_TOKEN e DISCORD_CLIENT_ID no arquivo .env antes de registrar os comandos.');
    process.exit(1);
  }

  const rest = new REST({ version: '10' }).setToken(token);

  console.log(`🔄 Registrando ${commandDefinitions.length} comandos slash...`);

  if (guildId) {
    await rest.put(Routes.applicationGuildCommands(clientId, guildId), {
      body: commandDefinitions,
    });
    console.log(`✅ Comandos registrados instantaneamente no servidor ${guildId}!`);
  } else {
    await rest.put(Routes.applicationCommands(clientId), {
      body: commandDefinitions,
    });
    console.log('✅ Comandos registrados globalmente! (Pode levar alguns minutos para sincronizar)');
  }
}

deploy().catch((err) => {
  console.error('❌ Erro ao registrar comandos:', err);
  process.exit(1);
});
