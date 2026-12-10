import { spawn, ChildProcess } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { ResolvedQuery, Track } from '../types/music';

function getFfmpegBinaryPath(): string {
  const envPath = process.env.FFMPEG_PATH?.trim();
  if (envPath && fs.existsSync(envPath)) return envPath;

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ffmpegStatic = require('ffmpeg-static') as string | null;
    if (ffmpegStatic && fs.existsSync(ffmpegStatic)) {
      return ffmpegStatic;
    }
  } catch {
    // fallback para ffmpeg do sistema
  }

  return 'ffmpeg';
}

interface YtDlpEntry {
  id?: string;
  title?: string;
  uploader?: string;
  channel?: string;
  artist?: string;
  webpage_url?: string;
  url?: string;
  duration?: number;
  thumbnail?: string;
  thumbnails?: Array<{ url: string; width?: number; height?: number }>;
  _type?: string;
  entries?: YtDlpEntry[];
}

export function getYtDlpBinaryPath(): string | null {
  const envPath = process.env.YTDLP_PATH?.trim();
  if (envPath && fs.existsSync(envPath)) return envPath;

  const projectRoot = path.resolve(__dirname, '..', '..');
  const isWin = process.platform === 'win32';
  const binName = isWin ? 'yt-dlp.exe' : 'yt-dlp';

  const candidates = [
    path.join(projectRoot, 'bin', binName),
    path.join(process.cwd(), 'bin', binName),
    path.join(projectRoot, 'node_modules', 'youtube-dl-exec', 'bin', binName),
    path.join(process.cwd(), 'node_modules', 'youtube-dl-exec', 'bin', binName),
  ];

  try {
    const pkgDir = path.dirname(require.resolve('youtube-dl-exec/package.json'));
    candidates.push(path.join(pkgDir, 'bin', binName));
  } catch {
    // ignore
  }

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return null;
}

function getStandaloneDownloadUrl(): { url: string; fileName: string } {
  if (process.platform === 'win32') {
    return {
      url: 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe',
      fileName: 'yt-dlp.exe',
    };
  }
  if (process.platform === 'darwin') {
    return {
      url: 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_macos',
      fileName: 'yt-dlp',
    };
  }
  // Linux: usa binário standalone (não depende de python3 instalado no container/VPS)
  const linuxAsset = process.arch === 'arm64' ? 'yt-dlp_linux_aarch64' : 'yt-dlp_linux';
  return {
    url: `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${linuxAsset}`,
    fileName: 'yt-dlp',
  };
}

let downloadingBinaryPromise: Promise<string> | null = null;

async function downloadStandaloneYtDlp(): Promise<string> {
  if (downloadingBinaryPromise) return downloadingBinaryPromise;

  downloadingBinaryPromise = (async () => {
    const { url, fileName } = getStandaloneDownloadUrl();
    const binDir = path.resolve(__dirname, '..', '..', 'bin');
    const destPath = path.join(binDir, fileName);

    fs.mkdirSync(binDir, { recursive: true });
    console.log(`[yt-dlp] Baixando binário standalone (${process.platform}/${process.arch}) de ${url}...`);

    const response = await fetch(url, { redirect: 'follow' });
    if (!response.ok) {
      throw new Error(`Falha ao baixar yt-dlp (HTTP ${response.status})`);
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    const tmpPath = `${destPath}.tmp`;
    fs.writeFileSync(tmpPath, buffer);
    fs.renameSync(tmpPath, destPath);

    if (process.platform !== 'win32') {
      fs.chmodSync(destPath, 0o755);
    }

    console.log(`[yt-dlp] Binário salvo em ${destPath}`);
    return destPath;
  })();

  try {
    return await downloadingBinaryPromise;
  } finally {
    downloadingBinaryPromise = null;
  }
}

async function ensureYtDlpBinary(forceStandalone = false): Promise<string> {
  if (!forceStandalone) {
    const existing = getYtDlpBinaryPath();
    if (existing) {
      if (process.platform !== 'win32') {
        try {
          fs.chmodSync(existing, 0o755);
        } catch {
          // ignore
        }
      }
      return existing;
    }
  }
  return downloadStandaloneYtDlp();
}

let resolvedCookiesPath: string | null | undefined;

function getCookiesFilePath(): string | null {
  if (resolvedCookiesPath !== undefined) return resolvedCookiesPath;

  const envPath = process.env.YTDLP_COOKIES_PATH?.trim();
  if (envPath && fs.existsSync(envPath)) {
    resolvedCookiesPath = envPath;
    return resolvedCookiesPath;
  }

  // Suporte a cookies via variável de ambiente em Base64 (ideal para Shard Cloud / Railway / Docker)
  const envB64 = process.env.YOUTUBE_COOKIES_B64?.trim();
  if (envB64) {
    try {
      const binDir = path.resolve(__dirname, '..', '..', 'bin');
      fs.mkdirSync(binDir, { recursive: true });
      const decodedPath = path.join(binDir, 'cookies.txt');
      fs.writeFileSync(decodedPath, Buffer.from(envB64, 'base64').toString('utf8'), 'utf8');
      resolvedCookiesPath = decodedPath;
      console.log('[yt-dlp] Cookies carregados via YOUTUBE_COOKIES_B64.');
      return resolvedCookiesPath;
    } catch (err) {
      console.warn('[yt-dlp] Falha ao decodificar YOUTUBE_COOKIES_B64:', (err as Error).message);
    }
  }

  const projectRoot = path.resolve(__dirname, '..', '..');
  const candidates = [
    path.join(process.cwd(), 'cookies.txt'),
    path.join(projectRoot, 'cookies.txt'),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      resolvedCookiesPath = candidate;
      console.log(`[yt-dlp] Cookies carregados de ${candidate}`);
      return resolvedCookiesPath;
    }
  }

  resolvedCookiesPath = null;
  return null;
}

function getCommonYtDlpArgs(): string[] {
  const args: string[] = ['--js-runtimes', `node:${process.execPath}`];
  const cookiesPath = getCookiesFilePath();
  if (cookiesPath) {
    args.push('--cookies', cookiesPath);
  } else {
    // Sem cookies, tenta clientes menos bloqueados em IPs de datacenter
    args.push('--extractor-args', 'youtube:player_client=android_vr,tv_embedded,web');
  }
  return args;
}

async function runYtDlpJson(args: string[], retriedStandalone = false): Promise<YtDlpEntry> {
  const bin = await ensureYtDlpBinary(retriedStandalone);
  const fullArgs = [...getCommonYtDlpArgs(), ...args];

  try {
    return await new Promise<YtDlpEntry>((resolve, reject) => {
      const proc = spawn(bin, fullArgs, {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });

      let stdout = '';
      let stderr = '';

      proc.stdout.on('data', (chunk: Buffer) => {
        stdout += chunk.toString('utf8');
      });

      proc.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf8');
      });

      proc.on('error', (err) => {
        reject(err);
      });

      proc.on('close', (code) => {
        if (code !== 0) {
          const cleanErr = stderr.trim().split('\n').slice(-2).join(' | ');
          reject(new Error(cleanErr || `yt-dlp saiu com código ${code}`));
          return;
        }

        try {
          const parsed = JSON.parse(stdout) as YtDlpEntry;
          resolve(parsed);
        } catch (err) {
          reject(new Error(`Erro ao interpretar resposta do yt-dlp: ${(err as Error).message}`));
        }
      });
    });
  } catch (err) {
    const nodeErr = err as NodeJS.ErrnoException;
    // Em containers Linux sem python3, o script yt-dlp do youtube-dl-exec pode falhar com ENOENT no shebang.
    // Nesse caso, baixa automaticamente o binário standalone (yt-dlp_linux) e tenta de novo.
    if (!retriedStandalone && (nodeErr.code === 'ENOENT' || nodeErr.code === 'EACCES')) {
      return runYtDlpJson(args, true);
    }
    throw new Error(`Falha ao iniciar yt-dlp: ${nodeErr.message}`);
  }
}

function pickThumbnail(entry: YtDlpEntry): string | null {
  if (entry.thumbnail) return entry.thumbnail;
  if (entry.thumbnails && entry.thumbnails.length > 0) {
    return entry.thumbnails[entry.thumbnails.length - 1]?.url ?? null;
  }
  if (entry.id) {
    return `https://i.ytimg.com/vi/${entry.id}/hqdefault.jpg`;
  }
  return null;
}

function buildYouTubeWatchUrl(entry: YtDlpEntry): string {
  if (entry.webpage_url && entry.webpage_url.startsWith('http')) {
    return entry.webpage_url;
  }
  if (entry.url && entry.url.startsWith('http')) {
    return entry.url;
  }
  if (entry.id) {
    return `https://www.youtube.com/watch?v=${entry.id}`;
  }
  return 'https://www.youtube.com';
}

export function isYouTubeUrl(input: string): boolean {
  try {
    const url = new URL(input);
    const host = url.hostname.toLowerCase();
    return (
      host === 'youtube.com' ||
      host === 'www.youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'music.youtube.com' ||
      host === 'youtu.be'
    );
  } catch {
    return false;
  }
}

export function isYouTubePlaylistUrl(input: string): boolean {
  if (!isYouTubeUrl(input)) return false;
  try {
    const url = new URL(input);
    return url.searchParams.has('list') && !url.searchParams.get('list')?.startsWith('RD');
  } catch {
    return false;
  }
}

export async function resolveYouTube(
  queryOrUrl: string,
  requestedBy: Track['requestedBy'],
  isDirectSearch = false,
): Promise<ResolvedQuery> {
  const target = isDirectSearch ? `ytsearch1:${queryOrUrl}` : queryOrUrl;
  const isPlaylist = !isDirectSearch && isYouTubePlaylistUrl(queryOrUrl);

  const args = [
    '--dump-single-json',
    '--no-warnings',
    '--ignore-errors',
    '--skip-download',
  ];

  if (isPlaylist) {
    args.push('--flat-playlist');
  } else {
    args.push('--no-playlist');
  }

  args.push(target);

  const data = await runYtDlpJson(args);

  // Busca direta (ytsearch1:) retorna _type: 'playlist' com 1 item em entries
  if (isDirectSearch) {
    const first = data.entries?.[0];
    if (!first) {
      throw new Error(`Nenhum resultado encontrado no YouTube para "${queryOrUrl}".`);
    }

    const ytUrl = buildYouTubeWatchUrl(first);
    const track: Track = {
      id: randomUUID(),
      title: first.title || 'Sem título',
      author: first.uploader || first.channel || first.artist || 'YouTube',
      url: ytUrl,
      youtubeUrl: ytUrl,
      durationMs: Math.round((first.duration ?? 0) * 1000),
      thumbnail: pickThumbnail(first),
      source: 'youtube',
      isSearch: true,
      requestedBy,
    };

    return {
      source: 'youtube',
      isPlaylist: false,
      tracks: [track],
    };
  }

  // Playlist do YouTube
  if (data._type === 'playlist' && Array.isArray(data.entries)) {
    const validEntries = data.entries.filter(
      (entry): entry is YtDlpEntry =>
        Boolean(entry && entry.title && entry.title !== '[Deleted video]' && entry.title !== '[Private video]'),
    );

    if (validEntries.length === 0) {
      throw new Error('A playlist do YouTube está vazia ou todos os vídeos são privados.');
    }

    const tracks: Track[] = validEntries.map((entry) => {
      const ytUrl = buildYouTubeWatchUrl(entry);
      return {
        id: randomUUID(),
        title: entry.title || 'Sem título',
        author: entry.uploader || entry.channel || entry.artist || 'YouTube',
        url: ytUrl,
        youtubeUrl: ytUrl,
        durationMs: Math.round((entry.duration ?? 0) * 1000),
        thumbnail: pickThumbnail(entry),
        source: 'youtube',
        isSearch: false,
        requestedBy,
      };
    });

    return {
      source: 'youtube',
      isPlaylist: true,
      playlistName: data.title || 'Playlist do YouTube',
      playlistUrl: data.webpage_url || queryOrUrl,
      playlistThumbnail: pickThumbnail(data) || tracks[0]?.thumbnail || null,
      tracks,
    };
  }

  // Vídeo único do YouTube
  const ytUrl = buildYouTubeWatchUrl(data);
  const track: Track = {
    id: randomUUID(),
    title: data.title || 'Sem título',
    author: data.uploader || data.channel || data.artist || 'YouTube',
    url: ytUrl,
    youtubeUrl: ytUrl,
    durationMs: Math.round((data.duration ?? 0) * 1000),
    thumbnail: pickThumbnail(data),
    source: 'youtube',
    isSearch: false,
    requestedBy,
  };

  return {
    source: 'youtube',
    isPlaylist: false,
    tracks: [track],
  };
}

export interface AudioStreamHandle {
  stream: Readable;
  cleanup: () => void;
}

/**
 * Resolve o URL de streaming (se for faixa do Spotify com lazy-search)
 * e cria um pipeline yt-dlp -> ffmpeg (PCM 48kHz stereo s16le) com limpeza limpa de processos.
 */
export async function createAudioStream(track: Track): Promise<AudioStreamHandle> {
  let targetUrl = track.youtubeUrl;

  if (!targetUrl) {
    const query = track.streamQuery || `${track.author} - ${track.title} audio`;
    const searchResult = await runYtDlpJson([
      '--dump-single-json',
      '--no-warnings',
      '--skip-download',
      '--flat-playlist',
      `ytsearch1:${query}`,
    ]);

    const first = searchResult.entries?.[0];
    if (!first) {
      throw new Error(`Não encontrei áudio no YouTube para "${track.title}".`);
    }
    targetUrl = buildYouTubeWatchUrl(first);
    track.youtubeUrl = targetUrl;
    if (!track.durationMs && first.duration) {
      track.durationMs = Math.round(first.duration * 1000);
    }
  }

  const bin = await ensureYtDlpBinary();

  const ytdlpProc: ChildProcess = spawn(
    bin,
    [
      ...getCommonYtDlpArgs(),
      '-f',
      'bestaudio[ext=webm]/bestaudio/best',
      '--no-playlist',
      '--no-warnings',
      '--quiet',
      '-o',
      '-',
      targetUrl,
    ],
    {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    },
  );

  const ffmpegBin = getFfmpegBinaryPath();
  const ffmpegProc: ChildProcess = spawn(
    ffmpegBin,
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      'pipe:0',
      '-vn',
      '-f',
      's16le',
      '-ar',
      '48000',
      '-ac',
      '2',
      'pipe:1',
    ],
    {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    },
  );

  if (!ytdlpProc.stdout || !ffmpegProc.stdin || !ffmpegProc.stdout) {
    ytdlpProc.kill('SIGKILL');
    ffmpegProc.kill('SIGKILL');
    throw new Error('Falha ao inicializar pipes de áudio (yt-dlp / ffmpeg).');
  }

  // Evita crash por EPIPE quando o usuário pula/para a música no meio do stream
  ffmpegProc.stdin.on('error', () => {});
  ytdlpProc.stdout.on('error', () => {});

  ytdlpProc.stdout.pipe(ffmpegProc.stdin);

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    try {
      ytdlpProc.stdout?.unpipe(ffmpegProc.stdin ?? undefined);
    } catch {
      // ignore
    }
    try {
      if (!ytdlpProc.killed) ytdlpProc.kill('SIGKILL');
    } catch {
      // ignore
    }
    try {
      if (!ffmpegProc.killed) ffmpegProc.kill('SIGKILL');
    } catch {
      // ignore
    }
  };

  ytdlpProc.on('error', () => cleanup());
  ffmpegProc.on('error', () => cleanup());
  ffmpegProc.on('close', () => cleanup());

  return {
    stream: ffmpegProc.stdout,
    cleanup,
  };
}
