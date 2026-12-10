import {
  AudioPlayer,
  AudioPlayerStatus,
  AudioResource,
  createAudioPlayer,
  createAudioResource,
  entersState,
  joinVoiceChannel,
  NoSubscriberBehavior,
  StreamType,
  VoiceConnection,
  VoiceConnectionStatus,
} from '@discordjs/voice';
import {
  Message,
  TextBasedChannel,
  VoiceBasedChannel,
} from 'discord.js';
import { AudioStreamHandle, createAudioStream } from '../services/ytdlp';
import { LoopMode, Track } from '../types/music';
import {
  buildPlayerButtons,
  buildPlayerEmbed,
  PlayerUIState,
} from '../ui/playerEmbed';

export type DestroyReason = 'stopped' | 'kicked' | 'empty' | 'idle' | 'shutdown' | 'error';

export class GuildPlayer {
  public readonly guildId: string;
  public voiceChannelId: string;
  public textChannel: TextBasedChannel;

  private connection: VoiceConnection;
  private audioPlayer: AudioPlayer;
  private currentResource: AudioResource | null = null;
  private activeStreamHandle: AudioStreamHandle | null = null;

  public currentTrack: Track | null = null;
  public queue: Track[] = [];
  public history: Track[] = [];

  public volume = 80;
  public loopMode: LoopMode = 'off';
  public isPaused = false;

  private startedAt = 0;
  private pausedAt: number | null = null;
  private totalPausedMs = 0;

  private playerMessage: Message | null = null;
  private trackedMessages: Set<Message> = new Set();

  private progressInterval: NodeJS.Timeout | null = null;
  private idleTimer: NodeJS.Timeout | null = null;
  private emptyChannelTimer: NodeJS.Timeout | null = null;

  private destroyed = false;
  private isAdvancing = false;
  private suppressIdleNext = false;

  private readonly idleTimeoutMs: number;
  private readonly onDestroyCallback: (guildId: string) => void;

  constructor(
    voiceChannel: VoiceBasedChannel,
    textChannel: TextBasedChannel,
    onDestroyCallback: (guildId: string) => void,
  ) {
    this.guildId = voiceChannel.guild.id;
    this.voiceChannelId = voiceChannel.id;
    this.textChannel = textChannel;
    this.onDestroyCallback = onDestroyCallback;

    const envSeconds = Number(process.env.IDLE_TIMEOUT_SECONDS ?? 30);
    this.idleTimeoutMs = (Number.isFinite(envSeconds) && envSeconds >= 5 ? envSeconds : 30) * 1000;

    this.connection = joinVoiceChannel({
      channelId: voiceChannel.id,
      guildId: voiceChannel.guild.id,
      adapterCreator: voiceChannel.guild.voiceAdapterCreator,
      selfDeaf: true,
    });

    this.audioPlayer = createAudioPlayer({
      behaviors: {
        noSubscriber: NoSubscriberBehavior.Pause,
      },
    });

    this.connection.subscribe(this.audioPlayer);
    this.bindConnectionEvents();
    this.bindAudioPlayerEvents();
  }

  public isDestroyed(): boolean {
    return this.destroyed;
  }

  public getElapsedMs(): number {
    if (!this.currentTrack || this.startedAt === 0) return 0;
    const now = this.pausedAt ?? Date.now();
    return Math.max(0, now - this.startedAt - this.totalPausedMs);
  }

  public getUIState(): PlayerUIState {
    return {
      currentTrack: this.currentTrack,
      queue: this.queue,
      historyCount: this.history.length,
      isPaused: this.isPaused,
      volume: this.volume,
      loopMode: this.loopMode,
      elapsedMs: this.getElapsedMs(),
    };
  }

  public trackTemporaryMessage(msg: Message): void {
    this.trackedMessages.add(msg);
  }

  private bindConnectionEvents(): void {
    this.connection.on(VoiceConnectionStatus.Disconnected, async () => {
      if (this.destroyed) return;
      try {
        // Verifica se foi apenas uma troca de canal de voz (move) ou desconexão/expulsão
        await Promise.race([
          entersState(this.connection, VoiceConnectionStatus.Signalling, 3_000),
          entersState(this.connection, VoiceConnectionStatus.Connecting, 3_000),
        ]);
      } catch {
        // Foi expulso ou desconectado da call -> destrói e apaga o embed!
        await this.destroy('kicked');
      }
    });

    this.connection.on(VoiceConnectionStatus.Destroyed, () => {
      if (!this.destroyed) {
        void this.destroy('kicked');
      }
    });
  }

  private bindAudioPlayerEvents(): void {
    this.audioPlayer.on(AudioPlayerStatus.Idle, () => {
      if (this.destroyed) return;
      if (this.suppressIdleNext) {
        this.suppressIdleNext = false;
        return;
      }
      this.cleanupStream();
      void this.handleTrackEnd();
    });

    this.audioPlayer.on('error', (error) => {
      console.error(`[GuildPlayer:${this.guildId}] Erro no AudioPlayer:`, error.message);
      this.cleanupStream();
      if (!this.destroyed) {
        void this.handleTrackEnd();
      }
    });
  }

  public async enqueue(tracks: Track[]): Promise<void> {
    if (this.destroyed) return;
    this.clearIdleTimer();
    this.queue.push(...tracks);

    if (!this.currentTrack && !this.isAdvancing) {
      await this.playNext();
    } else {
      await this.updatePlayerMessage();
    }
  }

  private async handleTrackEnd(): Promise<void> {
    if (this.destroyed) return;

    const finished = this.currentTrack;
    if (finished) {
      if (this.loopMode === 'track') {
        await this.startTrack(finished);
        return;
      }

      if (this.loopMode === 'queue') {
        this.queue.push(finished);
      }

      this.history.push(finished);
      if (this.history.length > 50) this.history.shift();
    }

    await this.playNext();
  }

  public async playNext(): Promise<void> {
    if (this.destroyed || this.isAdvancing) return;
    this.isAdvancing = true;

    try {
      const next = this.queue.shift();
      if (!next) {
        this.currentTrack = null;
        this.currentResource = null;
        this.stopProgressUpdater();
        await this.deletePlayerMessage();
        this.scheduleIdleDisconnect();
        return;
      }

      await this.startTrack(next);
    } finally {
      this.isAdvancing = false;
    }
  }

  private async startTrack(track: Track): Promise<void> {
    if (this.destroyed) return;
    this.clearIdleTimer();
    this.cleanupStream();

    this.currentTrack = track;
    this.isPaused = false;
    this.startedAt = 0;
    this.pausedAt = null;
    this.totalPausedMs = 0;

    try {
      // Garante que a conexão de voz esteja pronta antes de tocar
      if (this.connection.state.status !== VoiceConnectionStatus.Ready) {
        await entersState(this.connection, VoiceConnectionStatus.Ready, 15_000);
      }

      const handle = await createAudioStream(track);
      if (this.destroyed) {
        handle.cleanup();
        return;
      }

      this.activeStreamHandle = handle;

      const resource = createAudioResource(handle.stream, {
        inputType: StreamType.Raw,
        inlineVolume: true,
      });

      resource.volume?.setVolume(this.volume / 100);
      this.currentResource = resource;

      this.startedAt = Date.now();
      this.audioPlayer.play(resource);

      await this.sendOrUpdatePlayerMessage();
      this.startProgressUpdater();
    } catch (err) {
      console.error(`[GuildPlayer:${this.guildId}] Falha ao tocar "${track.title}":`, err);
      this.cleanupStream();
      this.currentTrack = null;
      this.isAdvancing = false;
      // Tenta a próxima música da fila automaticamente
      if (this.queue.length > 0 && !this.destroyed) {
        await this.playNext();
      } else {
        await this.deletePlayerMessage();
        this.scheduleIdleDisconnect();
      }
    }
  }

  public async togglePause(): Promise<boolean> {
    if (this.destroyed || !this.currentTrack) return false;

    if (this.isPaused) {
      this.audioPlayer.unpause();
      this.isPaused = false;
      if (this.pausedAt !== null) {
        this.totalPausedMs += Date.now() - this.pausedAt;
        this.pausedAt = null;
      }
    } else {
      this.audioPlayer.pause();
      this.isPaused = true;
      this.pausedAt = Date.now();
    }

    await this.updatePlayerMessage();
    return this.isPaused;
  }

  public async skip(): Promise<Track | null> {
    if (this.destroyed || !this.currentTrack) return null;
    const skipped = this.currentTrack;

    this.history.push(skipped);
    if (this.history.length > 50) this.history.shift();

    this.suppressIdleNext = true;
    this.cleanupStream();
    this.audioPlayer.stop(true);
    this.currentTrack = null;

    await this.playNext();
    return skipped;
  }

  public async previous(): Promise<Track | null> {
    if (this.destroyed || this.history.length === 0) return null;
    const prev = this.history.pop()!;

    if (this.currentTrack) {
      this.queue.unshift(this.currentTrack);
    }

    this.suppressIdleNext = true;
    this.cleanupStream();
    this.audioPlayer.stop(true);

    await this.startTrack(prev);
    return prev;
  }

  public async cycleLoop(): Promise<LoopMode> {
    const order: LoopMode[] = ['off', 'track', 'queue'];
    const idx = order.indexOf(this.loopMode);
    this.loopMode = order[(idx + 1) % order.length];
    await this.updatePlayerMessage();
    return this.loopMode;
  }

  public async setLoopMode(mode: LoopMode): Promise<void> {
    this.loopMode = mode;
    await this.updatePlayerMessage();
  }

  public async setVolume(newVolume: number): Promise<number> {
    const clamped = Math.max(0, Math.min(150, Math.round(newVolume)));
    this.volume = clamped;
    this.currentResource?.volume?.setVolume(clamped / 100);
    await this.updatePlayerMessage();
    return clamped;
  }

  public async shuffle(): Promise<void> {
    for (let i = this.queue.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.queue[i], this.queue[j]] = [this.queue[j], this.queue[i]];
    }
    await this.updatePlayerMessage();
  }

  public async removeAt(oneBasedIndex: number): Promise<Track | null> {
    const idx = oneBasedIndex - 1;
    if (idx < 0 || idx >= this.queue.length) return null;
    const [removed] = this.queue.splice(idx, 1);
    await this.updatePlayerMessage();
    return removed ?? null;
  }

  public async clearQueue(): Promise<number> {
    const count = this.queue.length;
    this.queue = [];
    await this.updatePlayerMessage();
    return count;
  }

  /**
   * Reenvia o painel de controle para o fim do chat, apagando o anterior para não poluir.
   */
  public async resendPlayerMessage(channel?: TextBasedChannel): Promise<void> {
    if (channel) {
      this.textChannel = channel;
    }
    await this.deletePlayerMessage();
    await this.sendOrUpdatePlayerMessage();
  }

  private async sendOrUpdatePlayerMessage(): Promise<void> {
    if (this.destroyed || !this.currentTrack) return;

    const state = this.getUIState();
    const payload = {
      embeds: [buildPlayerEmbed(state)],
      components: buildPlayerButtons(state),
    };

    if (this.playerMessage) {
      try {
        await this.playerMessage.edit(payload);
        return;
      } catch {
        this.playerMessage = null;
      }
    }

    if ('send' in this.textChannel) {
      try {
        this.playerMessage = await this.textChannel.send(payload);
      } catch (err) {
        console.error(`[GuildPlayer:${this.guildId}] Não consegui enviar o embed:`, err);
      }
    }
  }

  public async updatePlayerMessage(): Promise<void> {
    if (this.destroyed || !this.currentTrack || !this.playerMessage) return;

    const state = this.getUIState();
    try {
      await this.playerMessage.edit({
        embeds: [buildPlayerEmbed(state)],
        components: buildPlayerButtons(state),
      });
    } catch {
      this.playerMessage = null;
    }
  }

  public async deletePlayerMessage(): Promise<void> {
    const msg = this.playerMessage;
    this.playerMessage = null;
    if (msg) {
      try {
        if (msg.deletable) {
          await msg.delete();
        }
      } catch {
        // Mensagem já apagada ou sem permissão
      }
    }
  }

  private async deleteTrackedMessages(): Promise<void> {
    const messages = Array.from(this.trackedMessages);
    this.trackedMessages.clear();
    await Promise.allSettled(
      messages.map(async (m) => {
        if (m.deletable) await m.delete();
      }),
    );
  }

  private startProgressUpdater(): void {
    this.stopProgressUpdater();
    this.progressInterval = setInterval(() => {
      if (this.destroyed || !this.currentTrack || this.isPaused) return;
      void this.updatePlayerMessage();
    }, 5_000);
  }

  private stopProgressUpdater(): void {
    if (this.progressInterval) {
      clearInterval(this.progressInterval);
      this.progressInterval = null;
    }
  }

  private scheduleIdleDisconnect(): void {
    this.clearIdleTimer();
    this.idleTimer = setTimeout(() => {
      if (!this.currentTrack && this.queue.length === 0) {
        void this.destroy('idle');
      }
    }, this.idleTimeoutMs);
  }

  private clearIdleTimer(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  public scheduleEmptyChannelDisconnect(): void {
    if (this.emptyChannelTimer || this.destroyed) return;
    this.emptyChannelTimer = setTimeout(() => {
      this.emptyChannelTimer = null;
      void this.destroy('empty');
    }, this.idleTimeoutMs);
  }

  public cancelEmptyChannelDisconnect(): void {
    if (this.emptyChannelTimer) {
      clearTimeout(this.emptyChannelTimer);
      this.emptyChannelTimer = null;
    }
  }

  private cleanupStream(): void {
    if (this.activeStreamHandle) {
      this.activeStreamHandle.cleanup();
      this.activeStreamHandle = null;
    }
  }

  /**
   * Encerra completamente o player, desconecta da call e APAGA o embed de controle.
   */
  public async destroy(reason: DestroyReason): Promise<void> {
    if (this.destroyed) return;
    this.destroyed = true;

    console.log(`[GuildPlayer:${this.guildId}] Encerrando player (motivo: ${reason})`);

    this.stopProgressUpdater();
    this.clearIdleTimer();
    this.cancelEmptyChannelDisconnect();
    this.cleanupStream();

    this.queue = [];
    this.currentTrack = null;
    this.currentResource = null;

    try {
      this.suppressIdleNext = true;
      this.audioPlayer.stop(true);
    } catch {
      // ignore
    }

    // Remove o embed do painel de controle e mensagens temporárias rastreadas
    await Promise.allSettled([
      this.deletePlayerMessage(),
      this.deleteTrackedMessages(),
    ]);

    try {
      if (this.connection.state.status !== VoiceConnectionStatus.Destroyed) {
        this.connection.destroy();
      }
    } catch {
      // ignore
    }

    this.onDestroyCallback(this.guildId);
  }
}
