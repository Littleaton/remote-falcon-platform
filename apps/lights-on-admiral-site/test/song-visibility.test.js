import test from 'node:test';
import assert from 'node:assert/strict';

import { normalizeShow, isShowRunning } from '../public/api.js';
import { showForSeason } from '../public/song-visibility.js';

test('Christmas hides an offline previous-season playlist, queue, and upcoming songs', () => {
  const show = normalizeShow({
    sequences: [
      { name: 'American Soldier', category: "Veteran's Day" },
      { name: 'This Is Halloween', category: 'Halloween' },
      { name: 'Uncategorized song' }
    ],
    requests: [{ sequence: { name: 'American Soldier' } }],
    playingNext: 'American Soldier',
    playingNextSequence: { name: 'American Soldier' },
    playingNextFromSchedule: 'This Is Halloween'
  });
  const visible = showForSeason(show, 'christmas');

  assert.deepEqual(visible.sequences, []);
  assert.deepEqual(visible.queue, []);
  assert.equal(visible.playingNext, '');
  assert.equal(visible.playingNextSequence, null);
  assert.equal(visible.playingNextFromSchedule, '');
  assert.equal(show.sequences.length, 3);
  assert.equal(show.queue.length, 1);
});

test('Christmas shows only active, visible Christmas mappings while offline', () => {
  const show = normalizeShow({
    sequences: [
      { name: 'Carol', category: ' Christmas ', group: 'Carols' },
      { name: 'Winter song', category: 'CHRISTMAS' },
      { name: 'Hidden carol', category: 'Christmas', visible: false },
      { name: 'Inactive carol', category: 'Christmas', active: false },
      { name: 'This Is Halloween', category: 'Halloween' }
    ],
    requests: [{ sequence: { name: 'Carols' } }, { sequence: { name: 'This Is Halloween' } }],
    playingNext: 'Carol',
    playingNextSequence: { name: 'Carol' }
  });
  const visible = showForSeason(show, 'christmas');

  assert.deepEqual(visible.sequences.map((song) => song.name), ['Carol', 'Winter song']);
  assert.deepEqual(visible.queue.map((request) => request.sequence.name), ['Carols']);
  assert.equal(visible.playingNextSequence.name, 'Carol');
});

test('Christmas allows the controller playlist only during verified live playback', () => {
  const now = Date.parse('2026-12-01T23:30:00Z');
  const show = normalizeShow({
    lastFppHeartbeat: '2026-12-01T23:29:40Z',
    playingNow: 'Newly synced song',
    sequences: [{ name: 'Newly synced song' }]
  });
  const display = (value, options = {}) => showForSeason(value, 'christmas', {
    running: isShowRunning(value, { now, ...options })
  });

  assert.equal(display(show), show);
  assert.deepEqual(display({ ...show, lastFppHeartbeat: '2026-11-15T05:19:46Z' }).sequences, []);
  const gap = { ...show, playingNow: '' };
  assert.equal(display(gap, { lastPlaybackAt: now - 20_000 }), gap);
  assert.deepEqual(display(gap, { lastPlaybackAt: now - 50_000 }).sequences, []);
});

test('other seasons and unavailable controller data retain their existing behavior', () => {
  const show = normalizeShow({ sequences: [{ name: 'American Soldier', category: "Veteran's Day" }] });
  for (const season of ['halloween', 'veterans', 'autumn', 'lights']) {
    assert.equal(showForSeason(show, season), show);
  }
  assert.equal(showForSeason(null, 'christmas'), null);
});
