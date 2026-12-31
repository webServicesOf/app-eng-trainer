import { mergeScripts } from './scriptSync';
import { Article } from '../types';

const s = (id: string, updatedAt: number, title = id) => ({
  id, title, updatedAt, content: '', sentences: [{ index: 1, text: 'Hi.' }], reviewInterval: 0,
  nextReviewDate: null, createdAt: '2026-01-01T00:00:00Z', lastAccessed: '2026-01-01T00:00:00Z',
} as unknown as Article);

test('늦게 고친 쪽이 남고 양쪽 대본이 합쳐진다', () => {
  const m = mergeScripts({ scripts: [s('script-a', 5, 'new'), s('script-b', 1)], deleted: {} }, { scripts: [s('script-a', 3, 'old'), s('script-c', 1)], deleted: {} });
  expect(m.scripts.map(x => x.title).sort()).toEqual(['new', 'script-b', 'script-c']);
  expect(m.scripts[0].createdAt).toBeInstanceOf(Date);
});

test('삭제는 다른 기기에서 되살아나지 않고, 삭제 뒤에 고친 대본은 남는다', () => {
  expect(mergeScripts({ scripts: [], deleted: { 'script-a': 9 } }, { scripts: [s('script-a', 3)], deleted: {} }).scripts).toEqual([]);
  expect(mergeScripts({ scripts: [s('script-a', 12)], deleted: {} }, { scripts: [], deleted: { 'script-a': 9 } }).scripts).toHaveLength(1);
});
