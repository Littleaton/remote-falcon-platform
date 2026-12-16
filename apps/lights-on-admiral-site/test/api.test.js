import test from 'node:test';
import assert from 'node:assert/strict';

import {
  effectiveNightlyLimit,
  fetchShow,
  hasPlaybackActivity,
  isHeartbeatFresh,
  isNightlyTallyCurrent,
  isShowRunning,
  normalizeErrorCode,
  normalizeShow,
  requestProgressLabel,
  sequenceAvailabilityReason,
  submitSong,
  viewerFeatures,
  votesForSong
} from '../public/api.js';

test('uses a private playback receipt for tracked jukebox requests and reads it with the show', async (t) => {
  const messages = [];
  t.mock.method(globalThis, 'fetch', async (_url, { body }) => {
    const request = JSON.parse(body);
    messages.push(request);
    const data = request.query.includes('addTrackedSequenceToQueue')
      ? { addTrackedSequenceToQueue: 'private-receipt' }
      : { getShow: { playback: { request: { phase: 'QUEUED', requestsAhead: 2 }, recentlyPlayed: [] } } };
    return { ok: true, json: async () => ({ data }) };
  });
  const receipt = await submitSong({ showSubdomain: 'lights', songName: 'Carol', mode: 'JUKEBOX', track: true });
  assert.equal(receipt, 'private-receipt');
  const show = await fetchShow('lights', { receipt });
  assert.equal(messages[1].variables.receipt, receipt);
  assert.equal(requestProgressLabel(show.playback.request), '2 requests ahead');
  assert.equal(requestProgressLabel({ phase: 'QUEUED', requestsAhead: 0 }), 'Next in queue');
  assert.equal(requestProgressLabel({ phase: 'SENT' }), 'Sent to the player');
  assert.equal(requestProgressLabel({ phase: 'PLAYING' }), 'Playing now');
  assert.equal(requestProgressLabel({ phase: 'UNCONFIRMED' }), 'Playback wasn’t confirmed');
});

test('distinguishes a song playing now from the generic duplicate-request error', async (t) => {
  for (const [extensions, expected] of [
    [{ message: 'SEQUENCE_REQUESTED', reason: 'SEQUENCE_PLAYING' }, 'SEQUENCE_PLAYING'],
    [{ message: 'SEQUENCE_REQUESTED' }, 'SEQUENCE_REQUESTED']
  ]) {
    const fetch = t.mock.method(globalThis, 'fetch', async () => ({
      ok: true,
      json: async () => ({ errors: [{ extensions }] })
    }));
    try {
      await assert.rejects(
        submitSong({ showSubdomain: 'lights', songName: 'Carol', mode: 'JUKEBOX', track: true }),
        { code: expected }
      );
    } finally {
      fetch.mock.restore();
    }
  }
});

test('keeps the original show query working when the viewer API lacks playback support', async (t) => {
  const queries = [];
  t.mock.method(globalThis, 'fetch', async (_url, { body }) => {
    const { query } = JSON.parse(body);
    queries.push(query);
    const payload = query.includes('playback(')
      ? { errors: [{ message: "Validation error (FieldUndefined@[getShow/playback]) : Field 'playback' in type 'Show' is undefined" }] }
      : { data: { getShow: { showName: 'Lights' } } };
    return { ok: true, json: async () => payload };
  });
  const show = await fetchShow('lights');
  assert.equal(show.showName, 'Lights');
  assert.equal(queries.length, 2);
  assert.match(queries[0], /playback\(/);
  assert.doesNotMatch(queries[1], /playback\(/);
});

test('normalizeShow filters hidden songs and sorts playlist and queue', () => {
  const show = normalizeShow({
    sequences: [
      { name: 'late', active: true, visible: true, order: 4 },
      { name: 'hidden', active: true, visible: false, order: 1 },
      { name: 'early', active: true, visible: true, order: 2 }
    ],
    requests: [
      { position: 4, sequence: { name: 'late' } },
      { position: 2, sequence: { name: 'early' } }
    ],
    votes: [{ sequence: { name: 'early' }, votes: 3 }]
  });

  assert.deepEqual(show.sequences.map((song) => song.name), ['early', 'late']);
  assert.deepEqual(show.queue.map((request) => request.sequence.name), ['early', 'late']);
  assert.equal(show.voteTotals.get('early'), 3);
});

test('normalizeShow excludes Remote Falcon system votes from viewer totals', () => {
  const show = normalizeShow({
    sequences: [{ name: 'song', active: true, visible: true }],
    votes: [
      { sequence: { name: 'song' }, votes: 4, lastVoteTime: '2026-10-09T12:00:00' },
      { sequence: { name: 'priority' }, votes: 2000, systemInjected: true }
    ]
  });

  assert.equal(votesForSong(show, { name: 'song' }), 4);
  assert.equal(show.voteTotals.has('priority'), false);
});

test('normalizeShow falls back to the sequence index when order is absent', () => {
  const show = normalizeShow({
    sequences: [
      { name: 'third', active: true, visible: true, index: 3 },
      { name: 'first', active: true, visible: true, index: 1 }
    ]
  });

  assert.deepEqual(show.sequences.map((song) => song.name), ['first', 'third']);
});

test('isHeartbeatFresh accepts recent timestamps and rejects stale or invalid values', () => {
  const now = Date.parse('2026-10-09T12:00:00Z');
  assert.equal(isHeartbeatFresh('2026-10-09T11:58:01Z', now), true);
  assert.equal(isHeartbeatFresh('2026-10-09T11:56:59Z', now), false);
  assert.equal(isHeartbeatFresh(null, now), false);
  assert.equal(isHeartbeatFresh('not-a-date', now), false);
});

test('hasPlaybackActivity requires a current or upcoming Remote Falcon sequence', () => {
  assert.equal(hasPlaybackActivity({ playingNow: '', playingNext: '  ', playingNextFromSchedule: '' }), false);
  assert.equal(hasPlaybackActivity({ playingNow: 'Halloween Overture' }), true);
  assert.equal(hasPlaybackActivity({ playingNextFromSchedule: 'Ghostbusters' }), true);
});

test('isShowRunning follows Remote Falcon playback independently of viewer controls', () => {
  const now = Date.parse('2026-10-09T23:30:00Z');
  const base = {
    lastFppHeartbeat: '2026-10-09T23:29:40Z',
    preferences: { viewerControlEnabled: true },
    playingNow: 'Halloween Overture',
    playingNext: '',
    playingNextFromSchedule: ''
  };

  assert.equal(isShowRunning(base, { now }), true);
  assert.equal(isShowRunning({ ...base, playingNow: '' }, { now }), false);
  assert.equal(isShowRunning({ ...base, preferences: { viewerControlEnabled: false } }, { now }), true);
  assert.equal(isShowRunning({ ...base, lastFppHeartbeat: '2026-10-09T23:20:00Z' }, { now }), false);
});

test('isShowRunning keeps short between-song gaps live without masking a stopped show', () => {
  const now = Date.parse('2026-10-09T23:30:00Z');
  const betweenSongs = {
    lastFppHeartbeat: '2026-10-09T23:29:40Z',
    preferences: { viewerControlEnabled: false },
    playingNow: '',
    playingNext: '',
    playingNextFromSchedule: ''
  };

  assert.equal(isShowRunning(betweenSongs, { now, lastPlaybackAt: now - 20_000 }), true);
  assert.equal(isShowRunning(betweenSongs, { now, lastPlaybackAt: now - 50_000 }), false);
});

test('sequence availability mirrors Remote Falcon cooldown and nightly category limits', () => {
  const now = Date.parse('2026-10-10T02:00:00Z');
  const show = {
    preferences: { nightlyPlayLimit: 3, lastPlayCountedAt: '2026-10-10T01:55:00' },
    categories: [
      { name: 'Spooky', nightlyPlayLimit: 1 },
      { name: 'Favorites', nightlyPlayLimit: 0 }
    ]
  };

  assert.equal(effectiveNightlyLimit(show, { category: 'Spooky' }), 1);
  assert.equal(sequenceAvailabilityReason(show, { category: 'Spooky', playsToday: 1 }, now), 'Back next show');
  assert.equal(sequenceAvailabilityReason(show, { category: 'Favorites', playsToday: 99 }, now), '');
  assert.equal(sequenceAvailabilityReason(show, { visibilityCount: 2 }, now), 'Available again soon');
});

test('stale nightly play totals do not disable songs from the previous show', () => {
  const now = Date.parse('2026-10-10T12:00:00Z');
  const show = {
    preferences: { nightlyPlayLimit: 1, lastPlayCountedAt: '2026-10-10T04:00:00' },
    categories: []
  };

  assert.equal(isNightlyTallyCurrent(show.preferences.lastPlayCountedAt, now), false);
  assert.equal(sequenceAvailabilityReason(show, { playsToday: 1 }, now), '');
});

test('normalizeErrorCode extracts Remote Falcon status names from GraphQL messages', () => {
  assert.equal(normalizeErrorCode('Exception while fetching data: QUEUE_FULL'), 'QUEUE_FULL');
  assert.equal(normalizeErrorCode('SEQUENCE_UNAVAILABLE'), 'SEQUENCE_UNAVAILABLE');
  assert.equal(normalizeErrorCode('something new'), 'UNEXPECTED_ERROR');
});

test('viewer features only surface controls enabled by Remote Falcon', () => {
  assert.deepEqual(viewerFeatures({ preferences: {
    viewerControlEnabled: true,
    viewerPageViewOnly: false,
    viewerControlMode: 'JUKEBOX',
    locationCheckMethod: 'GEO'
  } }), {
    controlsEnabled: true,
    jukebox: true,
    voting: false,
    geoLocation: true,
    codeLocation: false
  });

  assert.deepEqual(viewerFeatures({ preferences: {
    viewerControlEnabled: true,
    viewerPageViewOnly: true,
    viewerControlMode: 'VOTING',
    locationCheckMethod: 'CODE'
  } }), {
    controlsEnabled: false,
    jukebox: false,
    voting: false,
    geoLocation: false,
    codeLocation: false
  });

  assert.equal(viewerFeatures({ preferences: {
    viewerControlEnabled: true,
    viewerControlMode: null
  } }).controlsEnabled, false);

  assert.equal(viewerFeatures({ preferences: {
    viewerControlEnabled: false,
    viewerPageViewOnly: false,
    viewerControlMode: 'JUKEBOX'
  } }).controlsEnabled, false);
});
