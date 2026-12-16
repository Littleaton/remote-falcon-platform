import test from 'node:test';
import assert from 'node:assert/strict';
import { localArtworkForSong } from '../public/song-artwork.js';

test('uses the stable Remote Falcon sequence name before display metadata', () => {
  assert.equal(
    localArtworkForSong({
      name: 'MLS-Best of Michael Jackson',
      displayName: 'A future renamed medley'
    }),
    './assets/song-art/best-of-mj.jpg'
  );
});

test('falls back to normalized display titles when a sequence name changes', () => {
  assert.equal(
    localArtworkForSong({ name: 'renamed-sequence', displayName: "  Somebody's   Watching Me " }),
    './assets/song-art/somebodys-watching-me.jpg'
  );
});

test('leaves unknown songs on the generated poster fallback', () => {
  assert.equal(localArtworkForSong({ name: 'new-song', displayName: 'New Song' }), '');
});

test('maps the newly added Halloween sequences to local artwork', () => {
  const expected = new Map([
    ['VLS-Heads Will Roll', './assets/song-art/heads-will-roll.jpg'],
    ['PPS-Bring Me To Life', './assets/song-art/bring-me-to-life.jpg'],
    ['RGB-I Put a Spell on You (From _Hocus Pocus_)', './assets/song-art/i-put-a-spell-on-you.jpg'],
    ['VLS-It is Halloween Lo Ween - Halloween Horror Lights 2022', './assets/song-art/disney-halloween-songs.jpg'],
    ['BFLS-Your Idol', './assets/song-art/your-idol.jpg'],
    ['free-The Nightmare Before Christmas- This Is Halloween', './assets/song-art/this-is-halloween.jpg'],
    ['RGB-Witch Doctor', './assets/song-art/witch-doctor.jpg'],
    ['RGB-The Adams Family Theme Song', './assets/song-art/addams-family-theme.jpg'],
    ['PPS-Hungry Like The Wolf', './assets/song-art/hungry-like-the-wolf.jpg']
  ]);

  for (const [name, artwork] of expected) {
    assert.equal(localArtworkForSong({ name }), artwork);
  }
});

test('uses corrected display metadata for the remade song artwork', () => {
  assert.equal(localArtworkForSong({ displayName: 'Your Idol' }), './assets/song-art/your-idol.jpg');
  assert.equal(localArtworkForSong({ displayName: 'This Is Halloween' }), './assets/song-art/this-is-halloween.jpg');
  assert.equal(localArtworkForSong({ displayName: 'Best of MJ' }), './assets/song-art/best-of-mj.jpg');
});
