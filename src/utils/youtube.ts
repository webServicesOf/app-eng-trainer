export const youtubeId = (url: string): string | null =>
  url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|v\/|shorts\/|live\/))([A-Za-z0-9_-]{11})/)?.[1] ?? null;

/** 영상 제목 (키 불필요, 실패하면 null) */
export async function youtubeTitle(url: string): Promise<string | null> {
  try {
    const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${youtubeId(url)}`)}`);
    return res.ok ? (await res.json()).title || null : null;
  } catch { return null; }
}
