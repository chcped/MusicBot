import { SlashCommandBuilder } from 'discord.js';

export const commandDefinitions = [
  new SlashCommandBuilder()
    .setName('play')
    .setDescription('Toca uma música ou playlist do YouTube, Spotify ou por busca direta')
    .addStringOption((opt) =>
      opt
        .setName('busca')
        .setDescription('Link do YouTube, link do Spotify (música/playlist/álbum) ou nome da música')
        .setRequired(true),
    ),

  new SlashCommandBuilder()
    .setName('stop')
    .setDescription('Para a reprodução, desconecta o bot da call e apaga o painel de controle'),

  new SlashCommandBuilder()
    .setName('skip')
    .setDescription('Pula para a próxima música da fila'),

  new SlashCommandBuilder()
    .setName('pause')
    .setDescription('Pausa ou retoma a música atual'),

  new SlashCommandBuilder()
    .setName('queue')
    .setDescription('Mostra a fila de músicas com indicador de origem (YouTube / Spotify)'),

  new SlashCommandBuilder()
    .setName('volume')
    .setDescription('Ajusta o volume do player (0 a 150%)')
    .addIntegerOption((opt) =>
      opt
        .setName('nivel')
        .setDescription('Volume de 0 a 150')
        .setMinValue(0)
        .setMaxValue(150)
        .setRequired(true),
    ),

  new SlashCommandBuilder()
    .setName('loop')
    .setDescription('Altera o modo de repetição')
    .addStringOption((opt) =>
      opt
        .setName('modo')
        .setDescription('Modo de loop')
        .setRequired(true)
        .addChoices(
          { name: 'Desativado', value: 'off' },
          { name: '🔂 Música atual', value: 'track' },
          { name: '🔁 Toda a fila', value: 'queue' },
        ),
    ),

  new SlashCommandBuilder()
    .setName('shuffle')
    .setDescription('Embaralha as músicas da fila'),

  new SlashCommandBuilder()
    .setName('remove')
    .setDescription('Remove uma música específica da fila')
    .addIntegerOption((opt) =>
      opt
        .setName('posicao')
        .setDescription('Número da música na fila (use /queue para ver)')
        .setMinValue(1)
        .setRequired(true),
    ),

  new SlashCommandBuilder()
    .setName('clear')
    .setDescription('Limpa todas as músicas da fila (mantendo a que está tocando)'),

  new SlashCommandBuilder()
    .setName('nowplaying')
    .setDescription('Reenvia o painel de controle da música atual para o fim do chat'),
].map((cmd) => cmd.toJSON());
