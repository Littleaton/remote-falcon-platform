import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { SITE_CONFIG } from '../public/config.js';

const publicRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'public');

test('uses a non-interactive automatic song program for Veterans Day', () => {
  const veterans = SITE_CONFIG.seasons.veterans;

  assert.deepEqual(SITE_CONFIG.showHours, ['Nightly', '5:30 to 10:00 PM']);
  assert.equal(veterans.songExperience, 'automatic');
  assert.equal(veterans.songNavLabel, 'Program');
  assert.equal(veterans.dateRange, 'Veterans Day night through Saturday');
  assert.equal(veterans.lastNight, 'Saturday, November 14');
  assert.equal(veterans.statusSchedule, 'November 11 to 14 · Starts Veterans Day night');
  assert.equal(veterans.socialImage, './assets/social-share-veterans-v2.jpg');
  assert.equal(veterans.socialImageWidth, 1620);
  assert.equal(veterans.socialImageHeight, 636);
  assert.equal(veterans.heroImage, './assets/hero-house-veterans-v11.jpg');
  assert.equal(veterans.aboutImage, './assets/hero-house-veterans-v11.jpg');
  assert.equal(veterans.visitImage, './assets/visit-house-veterans-v11.jpg');
  assert.equal(veterans.closedImage, './assets/admiral-quiet-tribute-v2.jpg');
  assert.match(veterans.songInstructions, /four songs below play automatically in order/i);
  assert.match(veterans.songInstructions, /nothing to request/i);
  assert.deepEqual(veterans.songProgramTracks, [
    { title: 'Courtesy of Red White and Blue', artist: 'Toby Keith' },
    { title: 'American Soldier', artist: 'Toby Keith' },
    { title: 'Mr Red White and Blue', artist: 'Coffey Anderson' },
    { title: 'God Bless The U.S.A.', artist: 'Lee Greenwood' }
  ]);
  assert.doesNotMatch(JSON.stringify(veterans), /halloween|pumpkin|ghost/i);
});

test('keeps Remote Falcon song controls out of the automatic Veterans Day experience', async () => {
  const [html, app, css] = await Promise.all([
    readFile(resolve(publicRoot, 'index.html'), 'utf8'),
    readFile(resolve(publicRoot, 'app.js'), 'utf8'),
    readFile(resolve(publicRoot, 'styles.css'), 'utf8')
  ]);

  assert.match(html, /id="automatic-program" hidden/);
  assert.doesNotMatch(html, /automatic-program-mark/);
  assert.match(html, /id="automatic-program-tracks" aria-label="Tonight's program"/);
  assert.match(html, /id="site-icon" href="\.\/assets\/loa-lights-crest\.svg"/);
  assert.match(html, /id="song-toolbar"/);
  assert.match(html, /id="song-layout"/);
  assert.match(html, /id="songs-footer-label"/);
  assert.match(app, /dataset\.songExperience = automaticProgram \? 'automatic' : 'interactive'/);
  assert.match(app, /dataset\.songExperience === 'automatic'/);
  assert.match(app, /renderAutomaticProgramTracks\(season\.songProgramTracks\)/);
  assert.match(app, /number\.textContent = String\(index \+ 1\)\.padStart\(2, '0'\)/);
  assert.match(app, /\$\('#site-icon'\)\.href = season\.mark/);
  assert.match(css, /\.song-toolbar\[hidden\], \.song-layout\[hidden\], \.automatic-program\[hidden\] \{ display: none; \}/);
  assert.match(css, /\.automatic-program-track \{ min-height: 82px; display: grid; grid-template-columns: 54px minmax\(0, 1fr\)/);
  assert.match(css, /\.automatic-program-track-copy \{ min-width: 0; display: grid; grid-template-columns: minmax\(0, 1fr\) auto/);
  assert.match(css, /\.about-copy h2 \{ max-width: 660px; margin: 0; color: var\(--paper\); font: 650 clamp\(36px, 4\.4vw, 56px\)\/1\.06 var\(--sans\)/);
  assert.doesNotMatch(css, /automatic-program-pulse/);
});
