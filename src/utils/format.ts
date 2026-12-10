export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return 'AO VIVO';

  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const pad = (n: number) => String(n).padStart(2, '0');

  if (hours > 0) {
    return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

export function createProgressBar(currentMs: number, totalMs: number, size = 14): string {
  if (!Number.isFinite(totalMs) || totalMs <= 0) {
    return `🔴 \`${'▬'.repeat(size)}\` AO VIVO`;
  }

  const clamped = Math.max(0, Math.min(currentMs, totalMs));
  const ratio = clamped / totalMs;
  const position = Math.min(size - 1, Math.floor(ratio * size));

  const before = '▬'.repeat(position);
  const after = '▬'.repeat(Math.max(0, size - 1 - position));

  return `\`${formatDuration(clamped)}\` ${before}🔘${after} \`${formatDuration(totalMs)}\``;
}

export function truncate(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength - 1)}…`;
}
