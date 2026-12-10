import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { LoopMode, ResolvedQuery, SOURCE_META, Track } from '../types/music';
import { createProgressBar, formatDuration, truncate } from '../utils/format';

export interface PlayerUIState {
  currentTrack: Track | null;
  queue: Track[];
  historyCount: number;
  isPaused: boolean;
  volume: number;
  loopMode: LoopMode;
  elapsedMs: number;
}

const LOOP_LABELS: Record<LoopMode, string> = {
  off: 'Desativado',
  track: '🔂 Música',
  queue: '🔁 Fila',
};

const LOOP_BUTTON_LABELS: Record<LoopMode, string> = {
  off: 'Loop: Off',
  track: 'Loop: Faixa',
  queue: 'Loop: Fila',
};

export function buildPlayerEmbed(state: PlayerUIState): EmbedBuilder {
  const track = state.currentTrack;

  if (!track) {
    return new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle('🎵 Nenhuma música tocando')
      .setDescription('Use `/play` ou clique em **➕ Pedir** para adicionar uma música ou playlist.');
  }

  const meta = SOURCE_META[track.source];
  const statusText = state.isPaused ? 'Pausado' : 'Tocando agora';
  const originSuffix = track.isSearch ? ' (Busca)' : '';
  const progressBar = createProgressBar(state.elapsedMs, track.durationMs);

  const nextTrack = state.queue[0];
  const nextFieldValue = nextTrack
    ? `${SOURCE_META[nextTrack.source].shortBadge} [${truncate(nextTrack.title, 42)}](${nextTrack.url})`
    : '*Nenhuma na fila*';

  const embed = new EmbedBuilder()
    .setColor(meta.color)
    .setAuthor({
      name: `${meta.name}${originSuffix} • ${statusText}`,
      iconURL: meta.iconUrl,
    })
    .setTitle(truncate(track.title, 100))
    .setURL(track.url)
    .setDescription(
      `**${truncate(track.author, 80)}**\n\n${progressBar}`,
    )
    .addFields(
      {
        name: 'Origem',
        value: `${meta.badge}${originSuffix}`,
        inline: true,
      },
      {
        name: 'Pedido por',
        value: `<@${track.requestedBy.id}>`,
        inline: true,
      },
      {
        name: 'Volume',
        value: `${state.volume === 0 ? '🔇' : state.volume < 50 ? '🔉' : '🔊'} ${state.volume}%`,
        inline: true,
      },
      {
        name: 'Loop',
        value: LOOP_LABELS[state.loopMode],
        inline: true,
      },
      {
        name: 'Na fila',
        value: `${state.queue.length} ${state.queue.length === 1 ? 'música' : 'músicas'}`,
        inline: true,
      },
      {
        name: 'Próxima',
        value: nextFieldValue,
        inline: true,
      },
    )
    .setFooter({
      text: 'BotMusic • Clique em Parar ou desconecte o bot da call para fechar este painel',
      iconURL: track.requestedBy.avatarUrl ?? undefined,
    })
    .setTimestamp();

  if (track.thumbnail) {
    embed.setThumbnail(track.thumbnail);
  }

  return embed;
}

export function buildPlayerButtons(state: PlayerUIState): ActionRowBuilder<ButtonBuilder>[] {
  const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('music_prev')
      .setEmoji('⏮️')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(state.historyCount === 0),
    new ButtonBuilder()
      .setCustomId('music_toggle')
      .setEmoji(state.isPaused ? '▶️' : '⏸️')
      .setLabel(state.isPaused ? 'Retomar' : 'Pausar')
      .setStyle(state.isPaused ? ButtonStyle.Success : ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('music_skip')
      .setEmoji('⏭️')
      .setLabel('Pular')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('music_loop')
      .setEmoji(state.loopMode === 'track' ? '🔂' : '🔁')
      .setLabel(LOOP_BUTTON_LABELS[state.loopMode])
      .setStyle(state.loopMode === 'off' ? ButtonStyle.Secondary : ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('music_stop')
      .setEmoji('⏹️')
      .setLabel('Parar')
      .setStyle(ButtonStyle.Danger),
  );

  const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('music_shuffle')
      .setEmoji('🔀')
      .setLabel('Embaralhar')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(state.queue.length < 2),
    new ButtonBuilder()
      .setCustomId('music_vol_down')
      .setEmoji('🔉')
      .setLabel('-10%')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(state.volume <= 0),
    new ButtonBuilder()
      .setCustomId('music_vol_up')
      .setEmoji('🔊')
      .setLabel('+10%')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(state.volume >= 150),
    new ButtonBuilder()
      .setCustomId('music_queue')
      .setEmoji('📜')
      .setLabel(`Fila (${state.queue.length})`)
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('music_add')
      .setEmoji('➕')
      .setLabel('Pedir')
      .setStyle(ButtonStyle.Primary),
  );

  return [row1, row2];
}

export function buildQueueEmbed(
  state: PlayerUIState,
  page = 0,
  pageSize = 10,
): {
  embed: EmbedBuilder;
  components: ActionRowBuilder<ButtonBuilder>[];
} {
  const totalPages = Math.max(1, Math.ceil(state.queue.length / pageSize));
  const safePage = Math.max(0, Math.min(page, totalPages - 1));
  const start = safePage * pageSize;
  const slice = state.queue.slice(start, start + pageSize);

  const nowPlayingText = state.currentTrack
    ? `${SOURCE_META[state.currentTrack.source].shortBadge} **[${truncate(state.currentTrack.title, 60)}](${state.currentTrack.url})** • \`${formatDuration(state.currentTrack.durationMs)}\``
    : '*Nada tocando no momento*';

  const queueLines =
    slice.length > 0
      ? slice
          .map((t, i) => {
            const pos = start + i + 1;
            const badge = SOURCE_META[t.source].shortBadge;
            return `**${pos}.** ${badge} [${truncate(t.title, 52)}](${t.url}) \`${formatDuration(t.durationMs)}\` — <@${t.requestedBy.id}>`;
          })
          .join('\n')
      : '*A fila está vazia. Adicione mais músicas com `/play` ou pelo botão **➕ Pedir**!*';

  const totalDurationMs = state.queue.reduce((acc, t) => acc + (t.durationMs || 0), 0);

  const embed = new EmbedBuilder()
    .setColor(state.currentTrack ? SOURCE_META[state.currentTrack.source].color : 0x5865f2)
    .setTitle('📜 Fila de Reprodução')
    .setDescription(`**Tocando agora:**\n${nowPlayingText}\n\n**Próximas músicas:**\n${queueLines}`)
    .setFooter({
      text: `Página ${safePage + 1}/${totalPages} • ${state.queue.length} na fila • Duração restante: ${formatDuration(totalDurationMs)}`,
    });

  const components: ActionRowBuilder<ButtonBuilder>[] = [];
  if (totalPages > 1) {
    components.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`music_queue_page:${safePage - 1}`)
          .setEmoji('⬅️')
          .setLabel('Anterior')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(safePage === 0),
        new ButtonBuilder()
          .setCustomId(`music_queue_page:${safePage + 1}`)
          .setEmoji('➡️')
          .setLabel('Próxima')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(safePage >= totalPages - 1),
      ),
    );
  }

  return { embed, components };
}

export function buildEnqueuedEmbed(resolved: ResolvedQuery, queuePosition: number): EmbedBuilder {
  const meta = SOURCE_META[resolved.source];

  if (resolved.isPlaylist) {
    const totalMs = resolved.tracks.reduce((acc, t) => acc + (t.durationMs || 0), 0);
    const embed = new EmbedBuilder()
      .setColor(meta.color)
      .setAuthor({
        name: `${meta.name} • Playlist adicionada à fila`,
        iconURL: meta.iconUrl,
      })
      .setTitle(truncate(resolved.playlistName || 'Playlist', 100))
      .setDescription(
        `✅ **${resolved.tracks.length} músicas** foram adicionadas à fila!\n⏱️ Duração aproximada: \`${formatDuration(totalMs)}\``,
      );

    if (resolved.playlistUrl) embed.setURL(resolved.playlistUrl);
    if (resolved.playlistThumbnail) embed.setThumbnail(resolved.playlistThumbnail);
    return embed;
  }

  const track = resolved.tracks[0];
  const embed = new EmbedBuilder()
    .setColor(meta.color)
    .setAuthor({
      name: `${meta.name}${track.isSearch ? ' (Busca)' : ''} • Adicionada à fila`,
      iconURL: meta.iconUrl,
    })
    .setTitle(truncate(track.title, 100))
    .setURL(track.url)
    .setDescription(
      `**${truncate(track.author, 80)}**\n⏱️ \`${formatDuration(track.durationMs)}\` • Posição na fila: **#${queuePosition}**`,
    );

  if (track.thumbnail) embed.setThumbnail(track.thumbnail);
  return embed;
}

export function buildAddTrackModal(): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId('music_add_modal')
    .setTitle('➕ Adicionar música ou playlist');

  const input = new TextInputBuilder()
    .setCustomId('music_query_input')
    .setLabel('Link do YouTube, Spotify ou nome da música')
    .setPlaceholder('Ex: https://open.spotify.com/track/... ou "lofi hip hop"')
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(300);

  modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
  return modal;
}
