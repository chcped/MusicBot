import {
  ButtonInteraction,
  ChatInputCommandInteraction,
  GuildMember,
  Interaction,
  MessageFlags,
  ModalSubmitInteraction,
  VoiceBasedChannel,
} from 'discord.js';
import { playerManager } from '../player/PlayerManager';
import { resolveQuery } from '../services/resolver';
import { LoopMode, Track } from '../types/music';
import {
  buildAddTrackModal,
  buildEnqueuedEmbed,
  buildQueueEmbed,
} from '../ui/playerEmbed';

function getMemberVoiceChannel(interaction: Interaction): VoiceBasedChannel | null {
  const member = interaction.member as GuildMember | null;
  return member?.voice?.channel ?? null;
}

function getRequestedBy(interaction: Interaction): Track['requestedBy'] {
  return {
    id: interaction.user.id,
    tag: interaction.user.username,
    avatarUrl: interaction.user.displayAvatarURL({ size: 64 }),
  };
}

async function handlePlayQuery(
  interaction: ChatInputCommandInteraction | ModalSubmitInteraction,
  query: string,
): Promise<void> {
  if (!interaction.guildId || !interaction.channel) {
    await interaction.reply({
      content: '❌ Este comando só funciona dentro de um servidor.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const voiceChannel = getMemberVoiceChannel(interaction);
  if (!voiceChannel) {
    await interaction.reply({
      content: '🔊 Você precisa estar em um canal de voz para tocar música!',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const existingPlayer = playerManager.get(interaction.guildId);
  if (existingPlayer && existingPlayer.voiceChannelId !== voiceChannel.id) {
    await interaction.reply({
      content: `🎧 Já estou tocando em <#${existingPlayer.voiceChannelId}>. Entre na mesma call para controlar!`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    const resolved = await resolveQuery(query, getRequestedBy(interaction));
    const player = playerManager.getOrCreate(voiceChannel, interaction.channel);

    const wasEmpty = !player.currentTrack && player.queue.length === 0;
    const positionBefore = player.queue.length + 1;

    await player.enqueue(resolved.tracks);

    if (wasEmpty && !resolved.isPlaylist) {
      await interaction.editReply({
        content: `🎵 Tocando agora **${resolved.tracks[0].title}**! O painel de controle foi enviado no chat.`,
      });
    } else {
      await interaction.editReply({
        embeds: [buildEnqueuedEmbed(resolved, positionBefore)],
      });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro desconhecido ao carregar a música.';
    await interaction.editReply({
      content: `❌ ${message}`,
    });
  }
}

async function handleSlashCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  const { commandName, guildId } = interaction;

  if (commandName === 'play') {
    const query = interaction.options.getString('busca', true);
    await handlePlayQuery(interaction, query);
    return;
  }

  if (!guildId) {
    await interaction.reply({
      content: '❌ Use este comando dentro de um servidor.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const player = playerManager.get(guildId);
  if (!player) {
    await interaction.reply({
      content: '🔇 Não há nenhuma música tocando no momento.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  // Comandos que alteram estado exigem estar na mesma call
  const voiceChannel = getMemberVoiceChannel(interaction);
  const needsSameVoice = commandName !== 'queue' && commandName !== 'nowplaying';
  if (needsSameVoice && (!voiceChannel || voiceChannel.id !== player.voiceChannelId)) {
    await interaction.reply({
      content: `🎧 Entre no canal <#${player.voiceChannelId}> para usar este comando.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  switch (commandName) {
    case 'stop': {
      await player.destroy('stopped');
      await interaction.reply({
        content: '⏹️ Reprodução encerrada, desconectado da call e painel removido.',
        flags: MessageFlags.Ephemeral,
      });
      break;
    }

    case 'skip': {
      const skipped = await player.skip();
      await interaction.reply({
        content: skipped ? `⏭️ Pulou **${skipped.title}**.` : '🔇 Nada para pular.',
        flags: MessageFlags.Ephemeral,
      });
      break;
    }

    case 'pause': {
      const paused = await player.togglePause();
      await interaction.reply({
        content: paused ? '⏸️ Música pausada.' : '▶️ Música retomada.',
        flags: MessageFlags.Ephemeral,
      });
      break;
    }

    case 'queue': {
      const { embed, components } = buildQueueEmbed(player.getUIState(), 0);
      await interaction.reply({
        embeds: [embed],
        components,
        flags: MessageFlags.Ephemeral,
      });
      break;
    }

    case 'volume': {
      const level = interaction.options.getInteger('nivel', true);
      const updated = await player.setVolume(level);
      await interaction.reply({
        content: `🔊 Volume ajustado para **${updated}%**.`,
        flags: MessageFlags.Ephemeral,
      });
      break;
    }

    case 'loop': {
      const mode = interaction.options.getString('modo', true) as LoopMode;
      await player.setLoopMode(mode);
      const labels: Record<LoopMode, string> = {
        off: 'Desativado',
        track: '🔂 Música atual',
        queue: '🔁 Toda a fila',
      };
      await interaction.reply({
        content: `🔁 Modo de loop definido para: **${labels[mode]}**.`,
        flags: MessageFlags.Ephemeral,
      });
      break;
    }

    case 'shuffle': {
      if (player.queue.length < 2) {
        await interaction.reply({
          content: '🔀 Precisa de pelo menos 2 músicas na fila para embaralhar.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await player.shuffle();
      await interaction.reply({
        content: `🔀 Fila embaralhada (**${player.queue.length}** músicas)!`,
        flags: MessageFlags.Ephemeral,
      });
      break;
    }

    case 'remove': {
      const pos = interaction.options.getInteger('posicao', true);
      const removed = await player.removeAt(pos);
      await interaction.reply({
        content: removed
          ? `🗑️ Removida da fila: **${removed.title}**.`
          : `❌ Posição **#${pos}** inválida.`,
        flags: MessageFlags.Ephemeral,
      });
      break;
    }

    case 'clear': {
      const count = await player.clearQueue();
      await interaction.reply({
        content: `🧹 Fila limpa (**${count}** músicas removidas).`,
        flags: MessageFlags.Ephemeral,
      });
      break;
    }

    case 'nowplaying': {
      if (!player.currentTrack) {
        await interaction.reply({
          content: '🔇 Nenhuma música tocando no momento.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await player.resendPlayerMessage(interaction.channel ?? undefined);
      await interaction.reply({
        content: '✅ Painel de controle atualizado no final do chat.',
        flags: MessageFlags.Ephemeral,
      });
      break;
    }
  }
}

async function handleButton(interaction: ButtonInteraction): Promise<void> {
  const { customId, guildId } = interaction;
  if (!guildId) return;

  const player = playerManager.get(guildId);
  if (!player) {
    // Se o player não existe mais mas sobrou algum botão clicável, apaga o embed órfão
    try {
      if (interaction.message.deletable) {
        await interaction.message.delete();
      }
    } catch {
      // ignore
    }
    await interaction.reply({
      content: '🔇 Sessão de música já encerrada.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  // Paginação da fila (não exige estar na call)
  if (customId.startsWith('music_queue_page:')) {
    const page = Number(customId.split(':')[1] ?? 0);
    const { embed, components } = buildQueueEmbed(player.getUIState(), page);
    await interaction.update({ embeds: [embed], components });
    return;
  }

  // Abrir fila (não exige estar na call)
  if (customId === 'music_queue') {
    const { embed, components } = buildQueueEmbed(player.getUIState(), 0);
    await interaction.reply({
      embeds: [embed],
      components,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  // Demais botões exigem que o usuário esteja na mesma call do bot
  const voiceChannel = getMemberVoiceChannel(interaction);
  if (!voiceChannel || voiceChannel.id !== player.voiceChannelId) {
    await interaction.reply({
      content: `🎧 Entre no canal <#${player.voiceChannelId}> para usar os controles do player.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  // Botão "➕ Pedir" abre Modal diretamente (sem deferUpdate)
  if (customId === 'music_add') {
    await interaction.showModal(buildAddTrackModal());
    return;
  }

  // Botão "⏹️ Parar" mata o player e APAGA o embed!
  if (customId === 'music_stop') {
    await interaction.deferUpdate();
    await player.destroy('stopped');
    return;
  }

  await interaction.deferUpdate();

  switch (customId) {
    case 'music_prev':
      await player.previous();
      break;
    case 'music_toggle':
      await player.togglePause();
      break;
    case 'music_skip':
      await player.skip();
      break;
    case 'music_loop':
      await player.cycleLoop();
      break;
    case 'music_shuffle':
      await player.shuffle();
      break;
    case 'music_vol_down':
      await player.setVolume(player.volume - 10);
      break;
    case 'music_vol_up':
      await player.setVolume(player.volume + 10);
      break;
  }
}

async function handleModalSubmit(interaction: ModalSubmitInteraction): Promise<void> {
  if (interaction.customId === 'music_add_modal') {
    const query = interaction.fields.getTextInputValue('music_query_input');
    await handlePlayQuery(interaction, query);
  }
}

export async function handleInteraction(interaction: Interaction): Promise<void> {
  try {
    if (interaction.isChatInputCommand()) {
      await handleSlashCommand(interaction);
    } else if (interaction.isButton()) {
      await handleButton(interaction);
    } else if (interaction.isModalSubmit()) {
      await handleModalSubmit(interaction);
    }
  } catch (err) {
    console.error('[Interaction] Erro inesperado:', err);
    if (interaction.isRepliable()) {
      const payload = {
        content: '❌ Ocorreu um erro ao processar sua ação.',
        flags: MessageFlags.Ephemeral as const,
      };
      try {
        if (interaction.deferred || interaction.replied) {
          await interaction.followUp(payload);
        } else {
          await interaction.reply(payload);
        }
      } catch {
        // ignore
      }
    }
  }
}
