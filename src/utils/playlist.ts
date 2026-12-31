import { Article, Playlist, StoreArticle } from '../types';

/** 재생목록에 담을 수 있는 것 — 영상과 대본 */
export interface PlayItem { id: string; title: string; kind: 'audio' | 'script'; saved: number[] }

export const playItems = (audio: StoreArticle[], scripts: Article[]): PlayItem[] => [
  ...audio.map((a): PlayItem => ({ id: a.id, title: a.title, kind: 'audio', saved: a.savedSentenceIndices || [] })),
  ...scripts.map((a): PlayItem => ({ id: a.id, title: a.title, kind: 'script', saved: a.savedIndices || [] })),
];

export function orderedItems(pl: Playlist, items: PlayItem[]): PlayItem[] {
  const list = pl.articleIds.map(id => items.find(i => i.id === id)).filter((i): i is PlayItem => !!i);
  return pl.sortMode === 'alpha' ? [...list].sort((a, b) => a.title.localeCompare(b.title)) : list;
}

export function itemPath(item: PlayItem, pl: Playlist, autoplay = false): string {
  const saved = pl.mode === 'saved' && item.saved.length ? `&sentences=${item.saved.join(',')}` : '';
  return `/${item.kind === 'audio' ? 'learn-audio' : 'learn'}/${item.id}?playlist=${pl.id}${saved}${autoplay ? '&autoplay=1' : ''}`;
}

/** 지금 보는 항목의 앞뒤. 저장 문장 모드에서는 저장한 문장이 없는 항목을 건너뛴다. */
export function playlistNavOf(pl: Playlist | undefined, items: PlayItem[], id: string | undefined) {
  if (!pl || !id) return null;
  const list = orderedItems(pl, items).filter(i => pl.mode !== 'saved' || i.id === id || i.saved.length);
  const pos = list.findIndex(i => i.id === id);
  if (pos === -1) return null;
  return { playlist: pl, name: pl.name, pos, total: list.length, prev: list[pos - 1] ?? null, next: list[pos + 1] ?? null };
}

export const kindLabel = (i: PlayItem) => (i.kind === 'audio' ? '영상' : '대본');
