export type TrackSource = 'youtube' | 'spotify';

export type LoopMode = 'off' | 'track' | 'queue';

export interface Track {
  id: string;
  title: string;
  author: string;
  url: string;
  durationMs: number;
  thumbnail: string | null;
  source: TrackSource;
  /** Origem foi busca direta por texto (sem URL) */
  isSearch?: boolean;
  /** Query usada para resolver o áudio no YouTube (usado principalmente para faixas do Spotify) */
  streamQuery?: string;
  /** URL direta de vídeo do YouTube já resolvida para streaming */
  youtubeUrl?: string;
  requestedBy: {
    id: string;
    tag: string;
    avatarUrl: string | null;
  };
}

export interface ResolvedQuery {
  source: TrackSource;
  isPlaylist: boolean;
  playlistName?: string;
  playlistUrl?: string;
  playlistThumbnail?: string | null;
  tracks: Track[];
}

export const SOURCE_META: Record<
  TrackSource,
  {
    name: string;
    color: number;
    iconUrl: string;
    badge: string;
    shortBadge: string;
  }
> = {
  youtube: {
    name: 'YouTube',
    color: 0xff0000,
    iconUrl: 'https://cdn-icons-png.flaticon.com/512/1384/1384060.png',
    badge: '🔴 YouTube',
    shortBadge: '🔴 YT',
  },
  spotify: {
    name: 'Spotify',
    color: 0x1db954,
    iconUrl: 'https://cdn-icons-png.flaticon.com/512/174/174872.png',
    badge: '🟢 Spotify',
    shortBadge: '🟢 SP',
  },
};
