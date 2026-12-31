import { Article } from '../types';
import type { ScriptsFile } from '../services/googleDriveService';

const PREFIX = 'script-';
const DELETED_KEY = 'deleted_scripts';

/** 앱에서 직접 추가한 대본만 동기화한다 (Google Sheets에서 가져온 글은 시트가 원본) */
export const isOwnScript = (a: { id: string }) => a.id.startsWith(PREFIX);
export const newScriptId = () => `${PREFIX}${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

export function readDeleted(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(DELETED_KEY) || '{}'); } catch { return {}; }
}
export function writeDeleted(d: Record<string, number>) {
  localStorage.setItem(DELETED_KEY, JSON.stringify(d));
}

const revive = (a: Article): Article => ({
  ...a,
  createdAt: new Date(a.createdAt),
  lastAccessed: new Date(a.lastAccessed),
  nextReviewDate: a.nextReviewDate ? new Date(a.nextReviewDate) : null,
});

/** 대본별로 가장 최근에 고친 쪽을 남긴다. 삭제가 마지막 수정보다 늦으면 삭제가 이긴다. */
export function mergeScripts(local: ScriptsFile, remote: ScriptsFile | null): ScriptsFile {
  const deleted: Record<string, number> = { ...(remote?.deleted || {}) };
  for (const [id, t] of Object.entries(local.deleted)) deleted[id] = Math.max(t, deleted[id] || 0);
  const byId = new Map<string, Article>();
  for (const a of [...(remote?.scripts || []), ...local.scripts]) {
    const prev = byId.get(a.id);
    if (!prev || (a.updatedAt || 0) >= (prev.updatedAt || 0)) byId.set(a.id, a);
  }
  const scripts = Array.from(byId.values())
    .filter(a => !(deleted[a.id] && deleted[a.id] >= (a.updatedAt || 0)))
    .map(revive);
  return { scripts, deleted };
}
