import { ResolvedQuery, Track } from '../types/music';
import { isSpotifyUrl, resolveSpotify } from './spotify';
import { isYouTubeUrl, resolveYouTube } from './ytdlp';

export async function resolveQuery(
  input: string,
  requestedBy: Track['requestedBy'],
): Promise<ResolvedQuery> {
  const trimmed = input.trim();

  if (!trimmed) {
    throw new Error('Informe um link do YouTube, Spotify ou o nome de uma música.');
  }

  if (isSpotifyUrl(trimmed)) {
    return resolveSpotify(trimmed, requestedBy);
  }

  if (isYouTubeUrl(trimmed)) {
    return resolveYouTube(trimmed, requestedBy, false);
  }

  // Busca direta por texto -> YouTube
  return resolveYouTube(trimmed, requestedBy, true);
}
