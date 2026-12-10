import { TextBasedChannel, VoiceBasedChannel, VoiceState } from 'discord.js';
import { DestroyReason, GuildPlayer } from './GuildPlayer';

class PlayerManager {
  private readonly players = new Map<string, GuildPlayer>();

  public get(guildId: string): GuildPlayer | undefined {
    const player = this.players.get(guildId);
    if (player && player.isDestroyed()) {
      this.players.delete(guildId);
      return undefined;
    }
    return player;
  }

  public getOrCreate(
    voiceChannel: VoiceBasedChannel,
    textChannel: TextBasedChannel,
  ): GuildPlayer {
    const existing = this.get(voiceChannel.guild.id);
    if (existing) {
      existing.textChannel = textChannel;
      return existing;
    }

    const player = new GuildPlayer(voiceChannel, textChannel, (id) => {
      this.players.delete(id);
    });
    this.players.set(voiceChannel.guild.id, player);
    return player;
  }

  public async destroy(guildId: string, reason: DestroyReason): Promise<boolean> {
    const player = this.get(guildId);
    if (!player) return false;
    await player.destroy(reason);
    return true;
  }

  public async destroyAll(reason: DestroyReason = 'shutdown'): Promise<void> {
    const all = Array.from(this.players.values());
    await Promise.allSettled(all.map((p) => p.destroy(reason)));
    this.players.clear();
  }

  /**
   * Monitora eventos de call (voiceStateUpdate):
   * 1. Se o bot for expulso/desconectado manualmente da call -> mata o player e APAGA o embed na hora!
   * 2. Se o bot for movido para outra call -> atualiza o canal e checa se há pessoas lá.
   * 3. Se todos os usuários saírem da call deixando o bot sozinho -> agenda saída + limpeza do embed.
   */
  public async handleVoiceStateUpdate(
    oldState: VoiceState,
    newState: VoiceState,
    botUserId: string,
  ): Promise<void> {
    const guildId = oldState.guild.id;
    const player = this.get(guildId);
    if (!player) return;

    // Caso 1: O próprio bot mudou de estado na call
    if (oldState.id === botUserId) {
      // Bot foi expulso ou desconectado da call
      if (oldState.channelId && !newState.channelId) {
        await player.destroy('kicked');
        return;
      }

      // Bot foi movido para outro canal de voz
      if (newState.channelId && newState.channelId !== oldState.channelId) {
        player.voiceChannelId = newState.channelId;
        const humanMembers = newState.channel?.members.filter((m) => !m.user.bot).size ?? 0;
        if (humanMembers === 0) {
          player.scheduleEmptyChannelDisconnect();
        } else {
          player.cancelEmptyChannelDisconnect();
        }
      }
      return;
    }

    // Caso 2: Algum usuário entrou ou saiu da call onde o bot está
    const botChannelId = player.voiceChannelId;
    if (oldState.channelId !== botChannelId && newState.channelId !== botChannelId) {
      return;
    }

    const channel = oldState.guild.channels.cache.get(botChannelId);
    if (!channel || !channel.isVoiceBased()) return;

    const humanMembers = channel.members.filter((m) => !m.user.bot).size;
    if (humanMembers === 0) {
      player.scheduleEmptyChannelDisconnect();
    } else {
      player.cancelEmptyChannelDisconnect();
    }
  }
}

export const playerManager = new PlayerManager();
