import { randomUUID } from 'node:crypto';
import type { SpotifyUrlInfo } from 'spotify-url-info';
import { ResolvedQuery, Track } from '../types/music';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const createSpotifyUrlInfo = require('spotify-url-info') as (fetchFn: typeof fetch) => SpotifyUrlInfo;
const spotifyInfo = createSpotifyUrlInfo(fetch);

const SPOTIFY_URL_REGEX =
  /^https?:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(track|playlist|album)\/([a-zA-Z0-9]+)/i;

export function isSpotifyUrl(input: string): boolean {
  return SPOTIFY_URL_REGEX.test(input.trim());
}

function normalizeSpotifyUrl(input: string): string {
  const match = input.trim().match(SPOTIFY_URL_REGEX);
  if (!match) return input.trim();
  const [, type, id] = match;
  return `https://open.spotify.com/${type}/${id}`;
}

interface SpotifyApiTokenCache {
  token: string;
  expiresAt: number;
}

let cachedToken: SpotifyApiTokenCache | null = null;

async function getSpotifyApiToken(): Promise<string | null> {
  const clientId = process.env.SPOTIFY_CLIENT_ID?.trim();
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;

  if (cachedToken && Date.now() < cachedToken.expiresAt - 60_000) {
    return cachedToken.token;
  }

  const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${credentials}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });

  if (!res.ok) return null;
  const data = (await res.json()) as { access_token: string; expires_in: number };
  cachedToken = {
    token: data.access_token,
    expiresAt: Date.now() + data.expires_in * 1000,
  };
  return cachedToken.token;
}

async function resolveSpotifyViaApi(
  type: string,
  id: string,
  requestedBy: Track['requestedBy'],
): Promise<ResolvedQuery | null> {
  const token = await getSpotifyApiToken();
  if (!token) return null;

  const headers = { Authorization: `Bearer ${token}` };

  if (type === 'track') {
    const res = await fetch(`https://api.spotify.com/v1/tracks/${id}`, { headers });
    if (!res.ok) return null;
    const item = (await res.json()) as any;
    const artists = (item.artists || []).map((a: any) => a.name).join(', ') || 'Spotify';
    const track: Track = {
      id: randomUUID(),
      title: item.name,
      author: artists,
      url: item.external_urls?.spotify || `https://open.spotify.com/track/${id}`,
      durationMs: item.duration_ms ?? 0,
      thumbnail: item.album?.images?.[0]?.url ?? null,
      source: 'spotify',
      streamQuery: `${artists} - ${item.name} audio`,
      requestedBy,
    };
    return { source: 'spotify', isPlaylist: false, tracks: [track] };
  }

  if (type === 'playlist') {
    const res = await fetch(`https://api.spotify.com/v1/playlists/${id}`, { headers });
    if (!res.ok) return null;
    const playlist = (await res.json()) as any;
    const tracks: Track[] = [];

    let nextUrl: string | null = null;
    const pushItems = (items: any[]) => {
      for (const entry of items) {
        const t = entry?.track;
        if (!t || !t.name) continue;
        const artists = (t.artists || []).map((a: any) => a.name).join(', ') || 'Spotify';
        tracks.push({
          id: randomUUID(),
          title: t.name,
          author: artists,
          url: t.external_urls?.spotify || `https://open.spotify.com/track/${t.id}`,
          durationMs: t.duration_ms ?? 0,
          thumbnail: t.album?.images?.[0]?.url ?? playlist.images?.[0]?.url ?? null,
          source: 'spotify',
          streamQuery: `${artists} - ${t.name} audio`,
          requestedBy,
        });
      }
    };

    pushItems(playlist.tracks?.items || []);
    nextUrl = playlist.tracks?.next || null;

    // Carrega até 250 faixas para playlists grandes sem travar
    while (nextUrl && tracks.length < 250) {
      const pageRes = await fetch(nextUrl, { headers });
      if (!pageRes.ok) break;
      const pageData = (await pageRes.json()) as any;
      pushItems(pageData.items || []);
      nextUrl = pageData.next || null;
    }

    if (tracks.length === 0) return null;

    return {
      source: 'spotify',
      isPlaylist: true,
      playlistName: playlist.name || 'Playlist do Spotify',
      playlistUrl: playlist.external_urls?.spotify || `https://open.spotify.com/playlist/${id}`,
      playlistThumbnail: playlist.images?.[0]?.url ?? tracks[0]?.thumbnail ?? null,
      tracks,
    };
  }

  if (type === 'album') {
    const res = await fetch(`https://api.spotify.com/v1/albums/${id}`, { headers });
    if (!res.ok) return null;
    const album = (await res.json()) as any;
    const albumArt = album.images?.[0]?.url ?? null;
    const tracks: Track[] = (album.tracks?.items || []).map((t: any) => {
      const artists = (t.artists || []).map((a: any) => a.name).join(', ') || 'Spotify';
      return {
        id: randomUUID(),
        title: t.name,
        author: artists,
        url: t.external_urls?.spotify || `https://open.spotify.com/track/${t.id}`,
        durationMs: t.duration_ms ?? 0,
        thumbnail: albumArt,
        source: 'spotify',
        streamQuery: `${artists} - ${t.name} audio`,
        requestedBy,
      };
    });

    if (tracks.length === 0) return null;

    return {
      source: 'spotify',
      isPlaylist: true,
      playlistName: album.name || 'Álbum do Spotify',
      playlistUrl: album.external_urls?.spotify || `https://open.spotify.com/album/${id}`,
      playlistThumbnail: albumArt,
      tracks,
    };
  }

  return null;
}

export async function resolveSpotify(
  rawUrl: string,
  requestedBy: Track['requestedBy'],
): Promise<ResolvedQuery> {
  const url = normalizeSpotifyUrl(rawUrl);
  const match = url.match(SPOTIFY_URL_REGEX);
  if (!match) {
    throw new Error('Link do Spotify inválido. Use um link de música, playlist ou álbum.');
  }

  const [, type, id] = match;

  // Se o usuário configurou credenciais da API oficial no .env, usa primeiro (suporta >100 faixas)
  try {
    const apiResult = await resolveSpotifyViaApi(type.toLowerCase(), id, requestedBy);
    if (apiResult) return apiResult;
  } catch {
    // Fallback automático para spotify-url-info sem API key
  }

  // Fallback gratuito sem necessidade de API key
  const data = (await spotifyInfo.getData(url)) as any;

  if (type.toLowerCase() === 'track') {
    const artists =
      (data.artists || []).map((a: any) => a.name).join(', ') ||
      data.subtitle ||
      'Spotify';
    const thumbnail =
      data.coverArt?.sources?.[0]?.url ||
      data.visualIdentity?.image?.[0]?.url ||
      null;

    const track: Track = {
      id: randomUUID(),
      title: data.name || data.title || 'Música do Spotify',
      author: artists,
      url,
      durationMs: data.duration ?? 0,
      thumbnail,
      source: 'spotify',
      streamQuery: `${artists} - ${data.name || data.title} audio`,
      requestedBy,
    };

    return {
      source: 'spotify',
      isPlaylist: false,
      tracks: [track],
    };
  }

  // Playlist ou Álbum
  const listTracks = (await spotifyInfo.getTracks(url)) as any[];
  if (!listTracks || listTracks.length === 0) {
    throw new Error('Não foi possível extrair faixas desta playlist/álbum do Spotify.');
  }

  const cover =
    data.coverArt?.sources?.[0]?.url ||
    data.visualIdentity?.image?.[0]?.url ||
    null;

  const tracks: Track[] = listTracks.map((item: any) => {
    const artists =
      item.artist ||
      (item.artists || []).map((a: any) => a.name).join(', ') ||
      'Spotify';
    const trackUrl =
      item.uri && item.uri.startsWith('spotify:track:')
        ? `https://open.spotify.com/track/${item.uri.split(':')[2]}`
        : url;

    return {
      id: randomUUID(),
      title: item.name || 'Sem título',
      author: artists,
      url: trackUrl,
      durationMs: item.duration ?? 0,
      thumbnail: item.coverArt?.sources?.[0]?.url || cover,
      source: 'spotify',
      streamQuery: `${artists} - ${item.name} audio`,
      requestedBy,
    };
  });

  return {
    source: 'spotify',
    isPlaylist: true,
    playlistName: data.name || data.title || 'Playlist do Spotify',
    playlistUrl: url,
    playlistThumbnail: cover,
    tracks,
  };
}
