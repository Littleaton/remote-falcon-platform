import { SITE_CONFIG } from './config.js?v=20261207-christmas-show2';
import {
  RemoteFalconError,
  fetchShow,
  fetchVotesRemaining,
  hasPlaybackActivity,
  isShowRunning,
  recordViewerPageView,
  requestProgressLabel,
  sequenceAvailabilityReason,
  submitSong,
  viewerFeatures,
  voteTimeForSong,
  votesForSong
} from './api.js?v=20261215-playing-message';
import { choosePerformer } from './performers.js';
import { localArtworkForSong } from './song-artwork.js?v=20261027-song-art3';
import { clampSongIndex, posterTheme } from './song-posters.js?v=20261012-song-deck1';
import { dateFromPreview, seasonForDate } from './seasons.js?v=20261117-late-fall1';
import { showForSeason } from './song-visibility.js?v=20261201-christmas-songs1';

const REQUEST_STORAGE_KEY = `loa-latest-request:${SITE_CONFIG.showSubdomain}`;
const REQUEST_MAX_AGE_MS = 6 * 60 * 60 * 1000;

const state = {
  show: null,
  trackedRequest: readTrackedRequest(),
  playbackReceiptRead: null,
  query: '',
  loading: true,
  submitting: new Set(),
  pollTimer: null,
  pollDelay: 5000,
  toastTimer: null,
  lastPlaybackAt: 0,
  votesRemaining: null,
  votesRemainingLoaded: false,
  pageViewRecorded: false,
  locationPermission: 'unknown',
  locationHelpNeeded: false,
  lastCoords: null,
  songIndex: 0,
  playlistView: 'browse',
  songDragStart: null,
  ignoreSongCardClickUntil: 0
};

let pulseMeshFrame = null;

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

const SPRITE_ASSETS = {
  admiralBody: './assets/admiral-conductor-body-hinged-v2.png?v=20261010-conductor-hinge2',
  admiralArm: './assets/admiral-conductor-baton-arm-v1.png?v=20261010-conductor-hinge2',
  death: './assets/death-singer-sprite-16-clean-v2.png',
  pumpkin: './assets/pumpkin-singer-sprite-16-clean-v2.png',
  phantom: './assets/phantom-singer-sprite-16-clean-v2.png'
};

function getSeason(date = new Date()) {
  const params = new URLSearchParams(window.location.search);
  const preview = params.get('season');
  if (preview && Object.hasOwn(SITE_CONFIG.seasons, preview)) return preview;
  if (SITE_CONFIG.season !== 'auto' && SITE_CONFIG.seasons[SITE_CONFIG.season]) return SITE_CONFIG.season;
  const previewDate = dateFromPreview(params.get('date'));
  if (previewDate) return seasonForDate(previewDate);
  const servedSeason = document.documentElement.dataset.season;
  return Object.hasOwn(SITE_CONFIG.seasons, servedSeason) ? servedSeason : seasonForDate(date);
}

function applyPerformer() {
  const forced = new URLSearchParams(window.location.search).get('performer');
  const storageKey = 'loa-last-performer';
  const previous = sessionStorage.getItem(storageKey);
  const performerKey = choosePerformer(SITE_CONFIG.performers, { forced, previous });
  const performer = SITE_CONFIG.performers[performerKey];

  if (!forced) sessionStorage.setItem(storageKey, performerKey);
  document.documentElement.dataset.performer = performerKey;
  $('#season-summary').textContent = performer.tagline;
  $('#stage-performer-line').textContent = performer.stageLine;
  $('#halloween-stage').setAttribute(
    'aria-label',
    `An animated Halloween scene featuring the Lights On Admiral house, the Admiral conductor, and ${performer.description}`
  );
}

function randomizePerformanceTiming() {
  const root = document.documentElement;
  const seconds = (minimum, spread) => `${(minimum + Math.random() * spread).toFixed(2)}s`;
  const negativeSeconds = (maximum) => `${(-Math.random() * maximum).toFixed(2)}s`;

  root.style.setProperty('--admiral-wing-duration', seconds(9.5, 4.5));
  root.style.setProperty('--death-wing-duration', seconds(11, 5));
  root.style.setProperty('--admiral-wing-delay', negativeSeconds(10));
  root.style.setProperty('--death-wing-delay', negativeSeconds(12));
}

function randomizePumpkinPlacement() {
  if (document.documentElement.dataset.season !== 'halloween') return;

  const randomBetween = (minimum, maximum) => minimum + Math.random() * (maximum - minimum);

  $$('.pumpkin-row').forEach((row) => {
    const pumpkins = [...row.querySelectorAll('.pumpkin-prop')];
    const isBackShoulder = row.classList.contains('pumpkin-row-back');
    const usableWidth = 92;
    const segmentWidth = usableWidth / pumpkins.length;

    pumpkins.forEach((pumpkin, index) => {
      const x = 4 + segmentWidth * (index + randomBetween(0.2, 0.8));
      pumpkin.style.setProperty('--pumpkin-x', `${x.toFixed(2)}%`);
      pumpkin.style.setProperty('--pumpkin-y', `${randomBetween(isBackShoulder ? -2 : -4, isBackShoulder ? 8 : 5).toFixed(1)}px`);
      pumpkin.style.setProperty('--pumpkin-scale', randomBetween(isBackShoulder ? 0.74 : 0.86, isBackShoulder ? 1 : 1.13).toFixed(3));
      pumpkin.style.setProperty('--pumpkin-tilt', `${randomBetween(-6, 6).toFixed(2)}deg`);
    });
  });
}

function startFlyingGhost() {
  const ghost = $('.flying-ghost');
  if (!ghost || document.documentElement.dataset.season !== 'halloween') return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const randomBetween = (minimum, maximum) => minimum + Math.random() * (maximum - minimum);
  const clamp = (value, minimum, maximum) => Math.min(maximum, Math.max(minimum, value));
  const ghostWidth = () => ghost.getBoundingClientRect().width || 180;
  const safeBounds = () => {
    const width = ghostWidth();
    return {
      minX: -width * 0.35,
      maxX: Math.max(80, window.innerWidth - width * 0.65),
      minY: Math.max(70, window.innerHeight * 0.08),
      maxY: Math.max(180, window.innerHeight - width * 0.72 - 120)
    };
  };

  const bounds = safeBounds();
  let position = {
    x: randomBetween(bounds.minX, bounds.maxX * 0.28),
    y: randomBetween(bounds.minY, bounds.maxY),
    scale: randomBetween(0.72, 0.94),
    direction: 1,
    rotation: randomBetween(-4, 4)
  };

  const transformFor = (point) =>
    `translate3d(${point.x.toFixed(1)}px, ${point.y.toFixed(1)}px, 0) scale(${point.scale.toFixed(3)}) scaleX(${point.direction}) rotate(${point.rotation.toFixed(2)}deg)`;

  ghost.style.transform = transformFor(position);
  ghost.style.opacity = '0';

  const flyNextSegment = () => {
    if (!ghost.isConnected) return;
    const nextBounds = safeBounds();
    position.x = clamp(position.x, nextBounds.minX, nextBounds.maxX);
    position.y = clamp(position.y, nextBounds.minY, nextBounds.maxY);

    let targetX = randomBetween(nextBounds.minX, nextBounds.maxX);
    let attempts = 0;
    while (Math.abs(targetX - position.x) < window.innerWidth * 0.24 && attempts < 8) {
      targetX = randomBetween(nextBounds.minX, nextBounds.maxX);
      attempts += 1;
    }

    const targetY = randomBetween(nextBounds.minY, nextBounds.maxY);
    const direction = targetX >= position.x ? 1 : -1;
    const target = {
      x: targetX,
      y: targetY,
      scale: randomBetween(0.68, 1.02),
      direction,
      rotation: randomBetween(-5, 5)
    };
    const arc = randomBetween(-Math.min(105, window.innerHeight * 0.12), Math.min(105, window.innerHeight * 0.12));
    const midpoint = {
      x: position.x + (target.x - position.x) * randomBetween(0.42, 0.58),
      y: clamp((position.y + target.y) / 2 + arc, nextBounds.minY, nextBounds.maxY),
      scale: (position.scale + target.scale) / 2 + randomBetween(-0.035, 0.035),
      direction,
      rotation: randomBetween(-6, 6)
    };
    const duration = randomBetween(7600, 13200);
    const cruisingOpacity = randomBetween(0.42, 0.64);

    ghost.dataset.flightDirection = direction === 1 ? 'right' : 'left';
    ghost.dataset.flightTargetY = Math.round(target.y).toString();

    const keyframes = [
      { transform: transformFor(position), opacity: Number.parseFloat(ghost.style.opacity) || 0 }
    ];
    if (direction !== position.direction) {
      keyframes.push({
        transform: transformFor({
          x: position.x + (target.x - position.x) * 0.08,
          y: position.y + (target.y - position.y) * 0.06,
          scale: position.scale * 0.96,
          direction,
          rotation: midpoint.rotation * 0.45
        }),
        opacity: cruisingOpacity * 0.82,
        offset: 0.1
      });
    }
    keyframes.push(
      { transform: transformFor(midpoint), opacity: cruisingOpacity, offset: 0.52 },
      { transform: transformFor(target), opacity: randomBetween(0.3, 0.56) }
    );

    const animation = ghost.animate(
      keyframes,
      { duration, easing: 'cubic-bezier(.42, .05, .58, .95)', fill: 'forwards' }
    );

    animation.finished.then(() => {
      position = target;
      ghost.style.transform = transformFor(position);
      ghost.style.opacity = getComputedStyle(ghost).opacity;
      animation.cancel();
      window.setTimeout(flyNextSegment, randomBetween(250, 1100));
    }).catch(() => {});
  };

  window.setTimeout(flyNextSegment, randomBetween(350, 1400));
}

function startVisitTraffic() {
  const throughCars = $$('.car-through');
  const watchCars = $$('.car-watch');
  if (!throughCars.length || !watchCars.length || !['halloween', 'christmas'].includes(document.documentElement.dataset.season)) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const randomBetween = (minimum, maximum) => minimum + Math.random() * (maximum - minimum);
  const wait = (milliseconds) => new Promise((resolve) => window.setTimeout(resolve, milliseconds));
  const shuffled = (items) => [...items].sort(() => Math.random() - 0.5);
  const showIsLive = () => $('#visit-night').classList.contains('is-show-live');
  const animateCar = async (car, keyframes, options, finalState) => {
    if (!car.isConnected) return;
    const animation = car.animate(keyframes, { ...options, fill: 'forwards' });
    try {
      await animation.finished;
      Object.assign(car.style, finalState);
    } catch {
      // Navigation or reduced-motion changes can cancel an in-flight car.
    } finally {
      animation.cancel();
    }
  };

  const runThroughLane = async () => {
    let queue = shuffled(throughCars);
    while (throughCars[0]?.isConnected) {
      if (!showIsLive()) {
        await wait(800);
        continue;
      }
      await wait(randomBetween(2600, 8200));
      if (!showIsLive()) continue;
      if (!queue.length) queue = shuffled(throughCars);
      const car = queue.shift();
      car.dataset.trafficState = 'passing';
      car.style.left = '112%';
      car.style.opacity = '0';
      await animateCar(
        car,
        [
          { left: '112%', opacity: 0 },
          { left: '108%', opacity: 1, offset: 0.035 },
          { left: '-12%', opacity: 1, offset: 0.965 },
          { left: '-16%', opacity: 0 }
        ],
        { duration: randomBetween(8200, 12600), easing: 'linear' },
        { left: '-16%', opacity: '0' }
      );
      car.dataset.trafficState = 'idle';
    }
  };

  const runWatchLane = async () => {
    let firstCycle = true;
    while (watchCars[0]?.isConnected) {
      if (!showIsLive()) {
        await wait(800);
        continue;
      }
      await wait(firstCycle ? randomBetween(500, 1400) : randomBetween(4800, 13200));
      if (!showIsLive()) continue;
      firstCycle = false;

      const roll = Math.random();
      const queueSize = roll < 0.22 ? 1 : roll < 0.64 ? 2 : 3;
      const activeCars = shuffled(watchCars).slice(0, queueSize);
      const stopPositions = [66, 45, 24];
      const laneOffset = randomBetween(-2.5, 2.5);
      const queue = [];

      for (let index = 0; index < activeCars.length; index += 1) {
        const car = activeCars[index];
        const stop = stopPositions[index] + laneOffset;
        const start = -16;
        car.dataset.trafficState = 'arriving';
        car.style.left = `${start}%`;
        car.style.opacity = '0';
        await animateCar(
          car,
          [
            { left: `${start}%`, opacity: 0 },
            { left: `${start + 4}%`, opacity: 1, offset: 0.05 },
            { left: `${stop}%`, opacity: 1 }
          ],
          { duration: randomBetween(3300, 5200), easing: 'cubic-bezier(.25,.72,.3,1)' },
          { left: `${stop}%`, opacity: '1' }
        );
        car.dataset.trafficState = index === 0 ? 'watching' : 'queued';
        queue.push(car);
        if (index < activeCars.length - 1) await wait(randomBetween(1200, 4200));
      }

      while (queue.length) {
        const leadCar = queue.shift();
        leadCar.dataset.trafficState = 'watching';
        await wait(randomBetween(7600, 17800));
        leadCar.dataset.trafficState = 'leaving';
        const start = Number.parseFloat(leadCar.style.left);
        await animateCar(
          leadCar,
          [
            { left: `${start}%`, opacity: 1 },
            { left: '112%', opacity: 1, offset: 0.94 },
            { left: '116%', opacity: 0 }
          ],
          { duration: randomBetween(3400, 5200), easing: 'cubic-bezier(.45,0,.55,1)' },
          { left: '116%', opacity: '0' }
        );
        leadCar.dataset.trafficState = 'idle';

        if (queue.length) {
          const advanceDuration = randomBetween(1800, 3100);
          await Promise.all(queue.map((car, index) => {
            const from = Number.parseFloat(car.style.left);
            const nextStop = stopPositions[index] + laneOffset;
            car.dataset.trafficState = index === 0 ? 'advancing' : 'queued';
            return animateCar(
              car,
              [
                { left: `${from}%`, opacity: 1 },
                { left: `${nextStop}%`, opacity: 1 }
              ],
              { duration: advanceDuration, easing: 'cubic-bezier(.3,.7,.3,1)' },
              { left: `${nextStop}%`, opacity: '1' }
            );
          }));
        }
      }
    }
  };

  runThroughLane();
  runWatchLane();
}

function decodeImage(source) {
  return new Promise((resolve) => {
    const image = source instanceof HTMLImageElement ? source : new Image();
    let settled = false;

    const finish = async () => {
      if (settled) return;
      settled = true;
      try {
        if (typeof image.decode === 'function') await image.decode();
      } catch {
        // A load event still means the browser can paint the image.
      }
      resolve();
    };

    image.addEventListener('load', finish, { once: true });
    image.addEventListener('error', finish, { once: true });
    if (!(source instanceof HTMLImageElement)) image.src = source;
    if (image.complete) finish();
  });
}

async function revealPerformanceStage() {
  const stage = $('#halloween-stage');
  if (!stage || document.documentElement.dataset.season !== 'halloween') return;

  const performer = document.documentElement.dataset.performer;
  const visibleImages = $$(`.admiral-character img, .performer-${performer} img`);
  const requiredAssets = [SPRITE_ASSETS.admiralBody, SPRITE_ASSETS.admiralArm, SPRITE_ASSETS[performer]];
  const decoded = Promise.all([
    ...requiredAssets.filter(Boolean).map(decodeImage),
    ...visibleImages.map(decodeImage)
  ]);
  const fallback = new Promise((resolve) => setTimeout(resolve, 5000));

  await Promise.race([decoded, fallback]);
  requestAnimationFrame(() => requestAnimationFrame(() => stage.classList.add('sprites-ready')));
}

function setMetaContent(selector, content) {
  if (!content) return;
  document.querySelector(selector)?.setAttribute('content', String(content));
}

function renderAutomaticProgramTracks(tracks = []) {
  const list = $('#automatic-program-tracks');
  const items = tracks.map((track, index) => {
    const item = document.createElement('li');
    item.className = 'automatic-program-track';

    const number = document.createElement('span');
    number.className = 'automatic-program-track-number';
    number.textContent = String(index + 1).padStart(2, '0');

    const copy = document.createElement('div');
    copy.className = 'automatic-program-track-copy';
    const title = document.createElement('strong');
    title.textContent = track.title;
    const artist = document.createElement('span');
    artist.textContent = track.artist;
    copy.append(title, artist);

    item.append(number, copy);
    return item;
  });

  list.replaceChildren(...items);
  list.hidden = items.length === 0;
}

function applySeasonMetadata(season) {
  const pageTitle = season.pageTitle || `${SITE_CONFIG.showName} | ${season.label}`;
  const socialTitle = season.socialTitle || pageTitle;
  const description = season.metaDescription || season.summary;
  const socialDescription = season.socialDescription || description;
  const socialImage = new URL(season.socialImage, SITE_CONFIG.siteUrl).href;

  document.title = pageTitle;
  setMetaContent('meta[name="theme-color"]', season.themeColor || '#100912');
  setMetaContent('meta[name="description"]', description);
  setMetaContent('meta[name="keywords"]', season.keywords);
  setMetaContent('meta[property="og:title"]', socialTitle);
  setMetaContent('meta[property="og:description"]', socialDescription);
  setMetaContent('meta[property="og:image"]', socialImage);
  setMetaContent('meta[property="og:image:secure_url"]', socialImage);
  setMetaContent('meta[property="og:image:width"]', season.socialImageWidth);
  setMetaContent('meta[property="og:image:height"]', season.socialImageHeight);
  setMetaContent('meta[property="og:image:alt"]', season.socialImageAlt);
  setMetaContent('meta[name="twitter:title"]', socialTitle);
  setMetaContent('meta[name="twitter:description"]', socialDescription);
  setMetaContent('meta[name="twitter:image"]', socialImage);
  setMetaContent('meta[name="twitter:image:alt"]', season.socialImageAlt);

  const structuredData = document.querySelector('#site-structured-data');
  if (structuredData) {
    try {
      const metadata = JSON.parse(structuredData.textContent);
      metadata.description = description;
      metadata.image = socialImage;
      metadata.keywords = season.keywords;
      structuredData.textContent = JSON.stringify(metadata);
    } catch (error) {
      console.warn('Unable to update seasonal structured data.', error);
    }
  }
}

function applyConfig() {
  const seasonKey = getSeason();
  const season = SITE_CONFIG.seasons[seasonKey];
  const automaticProgram = season.songExperience === 'automatic';
  const [headlineLead, ...headlineRest] = season.headline.split('. ');
  document.documentElement.dataset.season = seasonKey;
  document.documentElement.dataset.songExperience = automaticProgram ? 'automatic' : 'interactive';
  $('#season-eyebrow').textContent = season.eyebrow;
  $('#hero-title').innerHTML = headlineRest.length
    ? `${headlineLead}.<br><em>${headlineRest.join('. ')}</em>`
    : season.headline;
  $('#season-summary').textContent = season.summary;
  $('#season-label').textContent = season.label;
  $('#season-range').textContent = season.dateRange;
  $('#location-label').textContent = SITE_CONFIG.locationLabel;
  $('#songs-nav-label').textContent = season.songNavLabel || 'Songs';
  $('#songs-footer-label').textContent = season.songNavLabel || 'Songs';
  $('#songs-kicker').textContent = season.songKicker || 'Control the show';
  $('#songs-title').textContent = season.songHeading || 'Choose the next track.';
  $('#song-instructions').textContent = season.songInstructions || 'When the show is live, tap a song and it joins the light queue.';
  $('#season-stage-action').href = season.stageActionTarget || '#songs';
  $('#season-stage-action-label').textContent = season.stageAction || 'Choose a song';
  $('#automatic-program').hidden = !automaticProgram;
  $('#song-toolbar').hidden = automaticProgram;
  $('#song-layout').hidden = automaticProgram;
  if (automaticProgram) {
    $('#automatic-program-label').textContent = season.songProgramLabel;
    $('#automatic-program-title').textContent = season.songProgramTitle;
    $('#automatic-program-description').textContent = season.songProgramDescription;
    $('#automatic-program-status').textContent = season.songProgramStatus;
    renderAutomaticProgramTracks(season.songProgramTracks);
  }
  applySeasonMetadata(season);

  $$('[data-season-mark]').forEach((image) => { image.src = season.mark; });
  $('#site-icon').href = season.mark;
  $$('[data-season-kicker]').forEach((label) => { label.textContent = season.brandKicker; });

  const aboutImage = $('#about-season-image');
  aboutImage.src = season.aboutImage;
  aboutImage.alt = season.aboutAlt;
  $('#about-season-caption').textContent = season.aboutCaption;

  const visitNight = $('#visit-night');
  visitNight.style.setProperty('--visit-live-image', `url("${season.visitImage}")`);
  visitNight.style.setProperty('--visit-closed-image', `url("${season.closedImage}")`);

  if (season.heroImage) {
    $('#seasonal-stage').style.setProperty('--season-hero-image', `url("${season.heroImage}")`);
    $('#seasonal-stage').setAttribute('aria-label', season.aboutAlt);
    $('#season-stage-title').textContent = season.stageTitle;
    $('#season-stage-line').textContent = season.stageLine;
  }

  if (seasonKey === 'halloween') {
    randomizePerformanceTiming();
    applyPerformer();
  }

  for (const link of $$('[data-youtube]')) {
    link.href = SITE_CONFIG.youtubeUrl;
    link.target = '_blank';
    link.rel = 'noreferrer';
  }

  if (SITE_CONFIG.fmFrequency) {
    $('#visit-frequency').textContent = `${SITE_CONFIG.fmFrequency} FM`;
    $('#status-frequency').textContent = SITE_CONFIG.fmFrequency;
  }
  if (SITE_CONFIG.showHours.length) {
    $('#show-hours').textContent = SITE_CONFIG.showHours.join(' · ');
    $('#status-hours').textContent = SITE_CONFIG.showHours.slice(1).join(' · ') || SITE_CONFIG.showHours[0];
    $('#closed-show-hours').textContent = SITE_CONFIG.showHours.join(' · ');
  }
  $('#status-season-schedule').textContent = season.statusSchedule;
  if (seasonKey === 'autumn') {
    $('#status-hours-label').textContent = 'Christmas show hours';
    $('#visit-hours-label').textContent = 'Christmas show hours';
    $('#visit-date-label').textContent = 'Christmas show dates';
    $('#visit-title').textContent = 'Christmas is up next.';
    $('#closed-sign-note').textContent = season.statusSchedule + '.';
  }
  if (season.lastNight) {
    $('#last-night').textContent = season.lastNight;
    $('#closed-last-night').textContent = season.lastNight;
  }
  if (SITE_CONFIG.directionsUrl) {
    const link = $('#directions-link');
    link.href = SITE_CONFIG.directionsUrl;
    link.textContent = `${SITE_CONFIG.directionsLabel} ↗`;
    link.target = '_blank';
    link.rel = 'noreferrer';
    link.classList.remove('is-hidden');
  }
  if (SITE_CONFIG.pulseMeshUrl) {
    const link = $('#pulsemesh-link');
    link.dataset.playerUrl = SITE_CONFIG.pulseMeshUrl;
    $('#pulsemesh-fallback').href = SITE_CONFIG.pulseMeshUrl;
  }
}

function getViewerId() {
  const key = 'loa-viewer-id';
  let value = localStorage.getItem(key);
  if (!value) {
    value = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    localStorage.setItem(key, value);
  }
  return value;
}

function viewerIdForShow() {
  return state.show?.preferences?.analyticsBetaOptIn ? getViewerId() : null;
}

function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
}

function songTitle(song, fallback = 'Not available') {
  return song?.displayName || song?.name || fallback;
}

function safeArtworkUrl(value) {
  if (!value) return '';
  try {
    const url = new URL(value, window.location.href);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
}

function setStatusArtwork(song, running) {
  const copy = $('.now-copy');
  const frame = $('#now-artwork');
  const image = $('#now-artwork-image');
  const url = running ? safeArtworkUrl(song?.imageUrl || localArtworkForSong(song)) : '';
  copy.classList.toggle('has-artwork', Boolean(url));
  frame.hidden = !url;
  if (!url) {
    image.removeAttribute('src');
    image.alt = '';
    return;
  }
  image.src = url;
  image.alt = `Artwork for ${songTitle(song)}`;
}

function songVoteTime(song) {
  const parsed = Date.parse(voteTimeForSong(state.show, song) || '');
  return Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER;
}

function orderedSongsForDisplay(songs) {
  const categories = state.show?.categories || [];
  const rankByCategory = new Map(
    [...categories]
      .map((category, index) => ({
        name: category?.name,
        order: Number.isFinite(category?.displayOrder) ? category.displayOrder : index,
        index
      }))
      .sort((a, b) => a.order - b.order || a.index - b.index)
      .map((category, index) => [category.name, index])
  );
  const mode = state.show?.preferences?.viewerControlMode || 'JUKEBOX';

  return songs
    .map((song, index) => ({ song, index }))
    .sort((a, b) => {
      const aCategory = a.song.category ? (rankByCategory.get(a.song.category) ?? Number.MAX_SAFE_INTEGER) : -1;
      const bCategory = b.song.category ? (rankByCategory.get(b.song.category) ?? Number.MAX_SAFE_INTEGER) : -1;
      if (aCategory !== bCategory) return aCategory - bCategory;
      if (mode === 'VOTING') {
        const voteDifference = votesForSong(state.show, b.song) - votesForSong(state.show, a.song);
        if (voteDifference) return voteDifference;
        const timeDifference = songVoteTime(a.song) - songVoteTime(b.song);
        if (timeDifference) return timeDifference;
      }
      return a.index - b.index;
    })
    .map(({ song }) => song);
}

function showIsRunning() {
  return isShowRunning(state.show, { lastPlaybackAt: state.lastPlaybackAt });
}

function visibleShow() {
  return showForSeason(state.show, getSeason(), { running: showIsRunning() });
}

function canInteract() {
  return document.documentElement.dataset.songExperience !== 'automatic'
    && viewerFeatures(state.show).controlsEnabled
    && showIsRunning();
}

function pulseMeshPlayerUrl() {
  try {
    const url = new URL($('#pulsemesh-link').dataset.playerUrl || SITE_CONFIG.pulseMeshUrl);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function renderPulseMesh(running) {
  const button = $('#pulsemesh-link');
  const dialog = $('#pulsemesh-dialog');
  const dock = $('#pulsemesh-dock');
  const loaded = Boolean(pulseMeshFrame);

  button.disabled = !loaded && !running;
  button.setAttribute('aria-disabled', String(!loaded && !running));
  button.classList.toggle('is-live', running || loaded);
  button.textContent = loaded ? 'Reopen show audio ↑' : running ? 'Listen to show audio' : 'Show audio · offline';
  $('#pulsemesh-note').textContent = loaded
    ? 'Your PulseMesh player stays loaded when minimized. Reopen it to adjust playback, or Stop to close it.'
    : running
      ? 'Opens the player here. Allow location, choose Lights On Admiral, then tap Listen.'
      : 'Available only while Remote Falcon reports that the show is running. Nothing loads automatically.';
  dock.hidden = !loaded || dialog.open;
  document.body.classList.toggle('pulsemesh-active', loaded);
}

function reopenPulseMesh() {
  if (!pulseMeshFrame) return;
  const dialog = $('#pulsemesh-dialog');
  if (!dialog.open) dialog.showModal();
  renderPulseMesh(showIsRunning());
}

function startPulseMesh() {
  if (pulseMeshFrame) {
    reopenPulseMesh();
    return;
  }
  if (!showIsRunning()) return;

  const url = pulseMeshPlayerUrl();
  if (!url) {
    $('#pulsemesh-note').textContent = 'The PulseMesh player needs a valid secure address. Please use 107.7 FM for now.';
    return;
  }

  const frame = document.createElement('iframe');
  frame.title = 'PulseMesh nearby displays and Lights On Admiral show audio';
  frame.allow = 'autoplay; geolocation';
  frame.referrerPolicy = 'strict-origin-when-cross-origin';
  frame.src = url;
  pulseMeshFrame = frame;
  $('#pulsemesh-frame-slot').append(frame);
  reopenPulseMesh();
}

function minimizePulseMesh() {
  const dialog = $('#pulsemesh-dialog');
  if (dialog.open) dialog.close();
  renderPulseMesh(showIsRunning());
}

function stopPulseMesh(message = '') {
  const hadPlayer = Boolean(pulseMeshFrame);
  pulseMeshFrame?.remove();
  pulseMeshFrame = null;
  const dialog = $('#pulsemesh-dialog');
  if (dialog.open) dialog.close();
  renderPulseMesh(showIsRunning());
  if (message && hadPlayer) $('#pulsemesh-note').textContent = message;
}

function renderStatus() {
  const show = visibleShow();
  const card = $('#signal-card');
  const running = showIsRunning();
  renderVisitScene(running);
  card.classList.toggle('is-live', running);
  const header = $('#header-show-status');
  header.classList.toggle('is-live', running);
  $('#header-status-label').textContent = running ? 'Show live' : 'Show offline';
  const pulseMeshCard = $('#pulsemesh-card');
  pulseMeshCard.classList.toggle('is-live', running);
  if (!running && pulseMeshFrame) stopPulseMesh('Remote Falcon reports that the show has stopped, so the phone player was closed.');
  else renderPulseMesh(running);

  if (!show) {
    $('#signal-label').textContent = 'Offline';
    $('#status-kicker').textContent = 'Show status';
    $('#now-title').textContent = 'The wings are resting';
    $('#now-artist').textContent = 'The lights make more sense with the sound turned on.';
    $('#next-title').textContent = 'Not available';
    setStatusArtwork(null, false);
    return;
  }

  $('#signal-label').textContent = running ? 'Live now' : 'Offline';
  $('#status-kicker').textContent = running ? 'Now playing' : 'Show status';
  $('#now-title').textContent = running
    ? songTitle(show.playingNowSequence, show.playingNow || 'Between songs')
    : 'The wings are resting';
  $('#now-artist').textContent = running
    ? [show.playingNowSequence?.artist, formatDuration(show.playingNowSequence?.duration)].filter(Boolean).join(' · ') || 'Live from Lights On Admiral'
    : 'The lights make more sense with the sound turned on.';
  $('#next-title').textContent = songTitle(show.playingNextSequence, show.playingNext || show.playingNextFromSchedule || 'Not available');
  setStatusArtwork(show.playingNowSequence, running);
}

function renderPlaybackDetails() {
  const show = visibleShow();
  const songs = show?.playback?.recentlyPlayed || [];
  $('#recently-played').hidden = songs.length === 0;
  $('#recently-played-list').replaceChildren(...songs.map((song) => {
    const item = document.createElement('li');
    const title = document.createElement('strong');
    title.textContent = songTitle(song);
    item.append(title);
    if (song.artist) {
      const artist = document.createElement('span');
      artist.textContent = song.artist;
      item.append(artist);
    }
    return item;
  }));

  const tracked = state.trackedRequest;
  const tracker = $('#request-tracker');
  tracker.hidden = !tracked || Date.now() - tracked.savedAt > REQUEST_MAX_AGE_MS
    || document.documentElement.dataset.songExperience === 'automatic';
  if (tracker.hidden) return;

  const status = state.playbackReceiptRead === tracked.receipt ? state.show?.playback?.request : null;
  const label = status?.phase === 'PLAYING' && !showIsRunning()
    ? 'Waiting for a playback update'
    : requestProgressLabel(status);
  $('#request-tracker-song').textContent = tracked.title;
  if ($('#request-tracker-status').textContent !== label) $('#request-tracker-status').textContent = label;
}

function renderVisitScene(running) {
  const scene = $('#visit-night');
  if (!scene) return;
  const previewLive = new URLSearchParams(window.location.search).get('visit') === 'live';
  const visitRunning = running || previewLive;
  scene.classList.toggle('is-show-live', visitRunning);
  scene.classList.toggle('is-show-offline', !visitRunning);
  document.documentElement.dataset.showRunning = String(running);
  $('#visit-closed-scene').hidden = visitRunning;
  const season = SITE_CONFIG.seasons[document.documentElement.dataset.season] || SITE_CONFIG.seasons.lights;
  $('#visit-scene-description').textContent = visitRunning
    ? season.visitLiveDescription
    : season.visitClosedDescription || 'The Lights On Admiral show is offline.';
}

function renderQueue() {
  const panel = $('.queue-panel');
  const layout = $('.song-layout');
  if (document.documentElement.dataset.songExperience === 'automatic') {
    panel.hidden = true;
    layout.classList.add('is-browse-only');
    return;
  }
  const show = visibleShow();
  const features = viewerFeatures(show);
  const queue = show?.queue || [];
  const hasVotes = features.voting && (show?.sequences || []).some((song) => votesForSong(show, song) > 0);
  const visible = (features.jukebox || features.voting) && (showIsRunning() || queue.length > 0 || hasVotes);
  panel.hidden = !visible;
  layout.classList.toggle('is-browse-only', !visible);
  if (!visible || !show) return;

  const list = $('#queue-list');

  if (features.voting) {
    const leaders = show.sequences
      .map((song) => ({ song, votes: votesForSong(show, song) }))
      .filter((entry) => entry.votes > 0)
      .sort((a, b) => b.votes - a.votes || songVoteTime(a.song) - songVoteTime(b.song));
    $('#queue-label').textContent = 'Live voting';
    $('#queue-title').textContent = 'Top votes tonight';
    $('#queue-count').textContent = leaders.length;
    if (!leaders.length) {
      list.innerHTML = `<li class="queue-empty">${showIsRunning() ? 'No votes yet. Pick the song you want to see next.' : 'Voting opens when the show goes live.'}</li>`;
      return;
    }
    list.replaceChildren(...leaders.slice(0, 8).map(({ song, votes }) => {
      const item = document.createElement('li');
      item.textContent = songTitle(song);
      const detail = document.createElement('span');
      detail.textContent = `${votes} ${votes === 1 ? 'vote' : 'votes'}${song.artist ? ` · ${song.artist}` : ''}`;
      item.append(detail);
      return item;
    }));
    return;
  }

  $('#queue-label').textContent = 'Light queue';
  $('#queue-title').textContent = 'Coming up tonight';
  $('#queue-count').textContent = queue.length;

  if (!queue.length) {
    list.innerHTML = `<li class="queue-empty">${showIsRunning() ? 'The light queue is open and ready for the first request.' : 'Requests will line up here once the show is live.'}</li>`;
    return;
  }

  list.replaceChildren(...queue.slice(1, 9).map((request) => {
    const item = document.createElement('li');
    item.textContent = songTitle(request.sequence);
    if (request.sequence.artist) {
      const artist = document.createElement('span');
      artist.textContent = request.sequence.artist;
      item.append(artist);
    }
    return item;
  }));
  if (!list.children.length) {
    list.innerHTML = '<li class="queue-empty">The next request is already moving into position.</li>';
  }
}

function filteredSongs() {
  const show = visibleShow();
  if (!show) return [];
  return orderedSongsForDisplay(show.sequences.filter((song) => {
    const haystack = `${songTitle(song)} ${song.artist || ''}`.toLowerCase();
    return haystack.includes(state.query);
  }));
}

function updatePlaylistPresentation(songCount) {
  const browse = state.playlistView === 'browse' && songCount > 0;
  const grid = $('#song-grid');
  grid.classList.toggle('is-browse-view', browse);
  grid.classList.toggle('is-grid-view', !browse);
  $('#song-stage').classList.toggle('is-grid-view', !browse);
  $('#song-deck-controls').hidden = !browse || songCount === 0;
  $('#song-deck-hint').hidden = !browse || songCount === 0;
  $$('[data-playlist-view]').forEach((button) => {
    const active = button.dataset.playlistView === state.playlistView;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  updateSongDeckPosition(songCount);
}

function updateSongDeckPosition(songCount = filteredSongs().length) {
  state.songIndex = clampSongIndex(state.songIndex, songCount);
  const browse = state.playlistView === 'browse';
  $$('#song-grid .song-card').forEach((card, index) => {
    const distance = index - state.songIndex;
    const outside = Math.abs(distance) > 2;
    card.style.setProperty('--deck-distance', distance);
    card.dataset.deckPosition = outside ? 'outside' : String(distance);
    card.classList.toggle('is-active', browse && distance === 0);
    if (browse && distance === 0) card.setAttribute('aria-current', 'true');
    else card.removeAttribute('aria-current');
    card.setAttribute('aria-hidden', String(browse && outside));
    const action = card.querySelector('.song-action');
    if (action) action.tabIndex = !browse || distance === 0 ? 0 : -1;
  });

  $('#song-prev').disabled = state.songIndex <= 0;
  $('#song-next').disabled = songCount === 0 || state.songIndex >= songCount - 1;
  $('#song-position').textContent = songCount ? `${state.songIndex + 1} / ${songCount}` : '? / ?';
}

function selectSongIndex(index) {
  const songCount = filteredSongs().length;
  const nextIndex = clampSongIndex(index, songCount);
  if (nextIndex === state.songIndex) return;
  state.songIndex = nextIndex;
  updateSongDeckPosition(songCount);
}

function setPlaylistView(view) {
  if (!['browse', 'grid'].includes(view) || view === state.playlistView) return;
  state.playlistView = view;
  try { sessionStorage.setItem('loa-playlist-view', view); } catch {}
  updatePlaylistPresentation(filteredSongs().length);
}

function makeGeneratedSongPoster(song) {
  const theme = posterTheme(song);
  const poster = document.createElement('div');
  poster.className = `song-poster song-poster-generated motif-${theme.motif}`;
  poster.setAttribute('aria-hidden', 'true');
  poster.style.setProperty('--poster-glow', theme.glow);
  poster.style.setProperty('--poster-hot', theme.hot);
  poster.style.setProperty('--poster-cool', theme.cool);
  poster.style.setProperty('--poster-ink', theme.ink);
  poster.style.setProperty('--poster-angle', theme.angle);
  poster.style.setProperty('--poster-flare-x', theme.flareX);
  poster.style.setProperty('--poster-flare-y', theme.flareY);

  const crest = document.createElement('img');
  const season = SITE_CONFIG.seasons[document.documentElement.dataset.season] || SITE_CONFIG.seasons.lights;
  crest.src = season.mark;
  crest.alt = '';
  crest.className = 'song-poster-crest';
  const brand = document.createElement('span');
  brand.className = 'song-poster-brand';
  brand.textContent = 'Lights On Admiral';
  const wings = document.createElement('span');
  wings.className = 'song-poster-wings';
  const copy = document.createElement('span');
  copy.className = 'song-poster-copy';
  const title = document.createElement('strong');
  title.textContent = songTitle(song);
  const artist = document.createElement('small');
  artist.textContent = song.artist || season.label;
  copy.append(title, artist);
  poster.append(crest, brand, wings, copy);
  return poster;
}

function makeSongPoster(song) {
  const artworkUrl = safeArtworkUrl(song.imageUrl || localArtworkForSong(song));
  if (!artworkUrl) return makeGeneratedSongPoster(song);

  const poster = document.createElement('div');
  poster.className = 'song-poster song-poster-custom';
  const artwork = document.createElement('img');
  artwork.src = artworkUrl;
  artwork.alt = `Artwork for ${songTitle(song)}`;
  artwork.loading = 'lazy';
  artwork.referrerPolicy = 'no-referrer';
  artwork.className = 'song-poster-image';
  artwork.addEventListener('error', () => poster.replaceWith(makeGeneratedSongPoster(song)));
  const badge = document.createElement('span');
  badge.className = 'song-poster-custom-badge';
  badge.textContent = 'Lights On Admiral';
  poster.append(artwork, badge);
  return poster;
}

function renderSongs() {
  const grid = $('#song-grid');
  if (document.documentElement.dataset.songExperience === 'automatic') return;
  if (state.loading) return;

  if (!state.show) {
    grid.innerHTML = `<div class="empty-state"><h3>The playlist is taking a quick intermission.</h3><p>We couldn't reach the show controller. Refresh in a moment or enjoy past shows on YouTube.</p></div>`;
    $('#song-count').textContent = 'Signal unavailable';
    $('#playlist-status').className = 'playlist-status is-offline';
    $('#playlist-status').innerHTML = '<i></i> Signal unavailable';
    $('#song-instructions').textContent = 'Tonight’s playlist appears here when the show controller is connected.';
    $('#interaction-summary').hidden = true;
    updatePlaylistPresentation(0);
    return;
  }

  const show = visibleShow();
  const songs = filteredSongs();
  state.songIndex = clampSongIndex(state.songIndex, songs.length);
  const fresh = showIsRunning();
  const christmasPending = getSeason() === 'christmas' && !fresh && !show.sequences.length;
  $('#song-toolbar').hidden = christmasPending;
  $('.playlist-view-switch').classList.toggle('is-hidden', christmasPending);
  const season = SITE_CONFIG.seasons[getSeason()];
  $('#songs-title').textContent = christmasPending ? 'Christmas music is on the way.' : season.songHeading || 'Choose the next track.';
  if (christmasPending) {
    grid.innerHTML = '<div class="empty-state"><h3>The Christmas playlist is being prepared.</h3><p>Songs will appear here when the Christmas playlist is ready or the show is live.</p></div>';
    $('#song-count').textContent = '0 songs';
    $('#playlist-status').className = 'playlist-status is-browse';
    $('#playlist-status').innerHTML = '<i></i> Playlist coming soon';
    $('#song-instructions').textContent = 'Check back for this season’s Christmas music.';
    $('#interaction-summary').hidden = true;
    updatePlaylistPresentation(0);
    return;
  }
  $('#song-count').textContent = `${songs.length} ${songs.length === 1 ? 'song' : 'songs'}`;
  $('#playlist-status').className = `playlist-status ${fresh ? 'is-live' : 'is-browse'}`;
  $('#playlist-status').innerHTML = `<i></i> ${fresh ? 'Show live' : 'Browse playlist'}`;
  const features = viewerFeatures(state.show);
  const mode = features.voting ? 'VOTING' : 'JUKEBOX';
  const interactionReady = canInteract();
  $('#song-instructions').textContent = !features.controlsEnabled
    ? 'Browse tonight’s music, artists, and show artwork.'
    : interactionReady
      ? mode === 'VOTING'
        ? 'Choose a track to cast your vote. The crowd decides what plays next.'
        : 'Choose a track and add it to the light queue.'
      : 'The playlist is here to browse. Song controls open when the show goes live.';

  const interactionSummary = $('#interaction-summary');
  interactionSummary.hidden = !features.controlsEnabled;
  if (features.voting && (state.show.preferences?.dailyVoteLimit || 0) > 0 && state.votesRemainingLoaded) {
    interactionSummary.textContent = state.votesRemaining === null
      ? 'Voting allowance managed by Remote Falcon'
      : `${state.votesRemaining} of ${state.show.preferences.dailyVoteLimit} votes left this show`;
  } else if (features.jukebox && (state.show.preferences?.jukeboxDepth || 0) > 0) {
    interactionSummary.textContent = `${state.show.queue.length} of ${state.show.preferences.jukeboxDepth} queue spots filled`;
  } else if (features.controlsEnabled) {
    interactionSummary.textContent = mode === 'VOTING' ? 'Live voting' : 'Jukebox requests';
  }

  if (!songs.length) {
    grid.innerHTML = `<div class="empty-state"><h3>${show.sequences.length ? 'No songs match that search.' : 'The playlist is still being assembled.'}</h3><p>${show.sequences.length ? 'Try a title or artist.' : 'Songs will appear automatically after the show controller syncs.'}</p></div>`;
    updatePlaylistPresentation(0);
    return;
  }

  const elements = songs.map((song, index) => {
    const card = document.createElement('article');
    card.className = 'song-card';
    card.dataset.songIndex = index;
    const unavailableReason = features.controlsEnabled ? sequenceAvailabilityReason(state.show, song) : '';
    const isPlaying = [state.show.playingNow, state.show.playingNowSequence?.name]
      .filter(Boolean)
      .includes(song.name);
    const isQueued = features.jukebox && state.show.queue.some((request) => request.sequence?.name === song.name);
    card.classList.toggle('is-unavailable', Boolean(unavailableReason));
    card.classList.toggle('is-playing', isPlaying);
    card.classList.toggle('is-queued', isQueued);

    const info = document.createElement('div');
    info.className = 'song-info';
    const heading = document.createElement('h3');
    heading.textContent = songTitle(song);
    const details = document.createElement('p');
    details.textContent = [song.artist, formatDuration(song.duration), song.type === 'SEQUENCE_GROUP' ? 'Song group' : ''].filter(Boolean).join(' · ') || 'Lights On Admiral';
    const meta = document.createElement('small');
    const votes = votesForSong(state.show, song);
    meta.textContent = features.voting ? `${votes} ${votes === 1 ? 'vote' : 'votes'}` : isPlaying ? 'Playing now' : isQueued ? 'In the queue' : song.category || 'Light show track';
    info.append(heading, details, meta);
    if (unavailableReason) {
      const availability = document.createElement('span');
      availability.className = 'song-availability';
      availability.textContent = unavailableReason;
      info.append(availability);
    }

    card.append(makeSongPoster(song), info);
    if (features.controlsEnabled) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'song-action';
      button.dataset.song = song.name;
      const noVotesLeft = features.voting && state.votesRemainingLoaded && state.votesRemaining === 0;
      button.disabled = !interactionReady || Boolean(unavailableReason) || noVotesLeft || state.submitting.has(song.name);
      button.setAttribute('aria-label', `${features.voting ? 'Vote for' : 'Request'} ${songTitle(song)}`);
      button.title = unavailableReason || (noVotesLeft ? 'You have used tonight’s votes' : interactionReady ? (features.voting ? 'Vote for this song' : 'Add to queue') : 'Available when the show is live');
      button.innerHTML = `<span>${features.voting ? 'Vote for this track' : 'Request this track'}</span>${features.voting
        ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20S4 15.4 4 9.5A4.5 4.5 0 0 1 12 6.7a4.5 4.5 0 0 1 8 2.8C20 15.4 12 20 12 20Z"/></svg>'
        : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>'}`;
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        handleSongSubmit(song);
      });
      card.append(button);
    }
    card.addEventListener('click', () => {
      if (state.playlistView === 'browse' && Date.now() >= state.ignoreSongCardClickUntil) selectSongIndex(index);
    });
    return card;
  });
  grid.replaceChildren(...elements);
  updatePlaylistPresentation(songs.length);
}

function isInAppBrowser() {
  return /FBAN|FBAV|FB_IAB|FB4A|FBIOS|Instagram/i.test(navigator.userAgent || '');
}

async function queryLocationPermission() {
  if (!navigator.geolocation) return 'unsupported';
  if (!navigator.permissions?.query) return 'unknown';
  try {
    const status = await navigator.permissions.query({ name: 'geolocation' });
    return ['granted', 'denied', 'prompt'].includes(status?.state) ? status.state : 'unknown';
  } catch {
    return 'unknown';
  }
}

function renderLocationHelp() {
  const help = $('#location-help');
  if (!help) return;
  if (document.documentElement.dataset.songExperience === 'automatic') {
    help.hidden = true;
    return;
  }
  const isGeo = viewerFeatures(state.show).geoLocation;
  const shouldShow = isGeo && (state.locationHelpNeeded || ['denied', 'unsupported'].includes(state.locationPermission));
  help.hidden = !shouldShow;
  if (!shouldShow) return;

  const copy = $('#location-help-copy');
  const retry = $('#location-retry');
  if (isInAppBrowser()) {
    copy.textContent = 'This in-app browser may not share your location. Open this page in Safari or Chrome, then try again.';
    retry.textContent = 'Try location again';
  } else if (state.locationPermission === 'denied') {
    copy.textContent = 'Location is blocked for this site. Allow it in your browser settings, return here, then try again.';
    retry.textContent = 'Check location again';
  } else if (state.locationPermission === 'unsupported') {
    copy.textContent = 'This browser cannot share location. Open the site in Safari, Chrome, or Edge to request a song.';
    retry.hidden = true;
    return;
  } else {
    copy.textContent = 'Remote Falcon needs your location to confirm you are at the show. Tap below and allow access when prompted.';
    retry.textContent = 'Enable location';
  }
  retry.hidden = false;
}

async function acquireLocation(method) {
  if (method !== 'GEO') return { coords: null, permission: 'not-required' };
  if (!navigator.geolocation) {
    state.locationPermission = 'unsupported';
    state.locationHelpNeeded = true;
    renderLocationHelp();
    return { coords: null, permission: 'unsupported' };
  }

  try {
    const position = await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: false,
      timeout: 10000,
      maximumAge: 60000
    }));
    state.lastCoords = {
      latitude: Number(position.coords.latitude.toFixed(5)),
      longitude: Number(position.coords.longitude.toFixed(5))
    };
    state.locationPermission = 'granted';
    state.locationHelpNeeded = false;
    renderLocationHelp();
    return { coords: state.lastCoords, permission: 'granted' };
  } catch (error) {
    const queried = await queryLocationPermission();
    state.locationPermission = queried === 'unknown' ? (error?.code === 1 ? 'uncertain' : 'unavailable') : queried;
    state.locationHelpNeeded = true;
    renderLocationHelp();
    return { coords: state.lastCoords, permission: state.locationPermission };
  }
}

async function retryLocation() {
  const result = await acquireLocation('GEO');
  if (result.coords) showToast('Location is ready. You can request or vote now.');
}

function readTrackedRequest() {
  try {
    const request = JSON.parse(localStorage.getItem(REQUEST_STORAGE_KEY));
    if (typeof request?.receipt === 'string' && typeof request?.title === 'string'
        && Date.now() - request.savedAt < REQUEST_MAX_AGE_MS) return request;
  } catch {
    // The request can still be followed for this page visit when storage is unavailable.
  }
  return null;
}

async function handleSongSubmit(song) {
  if (!canInteract() || state.submitting.has(song.name)) return;
  const preferences = state.show.preferences || {};

  if (preferences.locationCheckMethod === 'CODE') {
    const code = window.prompt('Enter the location code shown at the display:');
    if (code === null) return;
    if (Number(code) !== Number(preferences.locationCode)) {
      showToast('That location code does not match. Check the sign and try again.', true);
      return;
    }
  }

  state.submitting.add(song.name);
  renderSongs();
  try {
    const location = await acquireLocation(preferences.locationCheckMethod);
    if (preferences.locationCheckMethod === 'GEO' && !location.coords) {
      showToast('We still need your location before Remote Falcon can accept that choice.', true);
      return;
    }
    const track = preferences.viewerControlMode === 'JUKEBOX' && Boolean(state.show?.playback);
    const accepted = await submitSong({
      showSubdomain: SITE_CONFIG.showSubdomain,
      songName: song.name,
      mode: preferences.viewerControlMode,
      viewerId: viewerIdForShow(),
      coords: location.coords,
      locationPermission: location.permission,
      track
    });
    if (!accepted) throw new RemoteFalconError();
    if (track) {
      state.trackedRequest = { receipt: accepted, title: songTitle(song), savedAt: Date.now() };
      try {
        localStorage.setItem(REQUEST_STORAGE_KEY, JSON.stringify(state.trackedRequest));
      } catch {}
      renderPlaybackDetails();
    }
    showToast(preferences.viewerControlMode === 'VOTING' ? `Vote cast for “${songTitle(song)}”.` : `“${songTitle(song)}” joined the light queue.`);
    if (preferences.viewerControlMode === 'VOTING') await refreshVotesRemaining();
    await refreshShow();
  } catch (error) {
    if (error instanceof RemoteFalconError && error.code === 'INVALID_LOCATION') {
      state.locationHelpNeeded = true;
      renderLocationHelp();
    }
    const message = errorMessage(error);
    if (message) showToast(message, true);
  } finally {
    state.submitting.delete(song.name);
    renderSongs();
  }
}

function errorMessage(error) {
  const code = error instanceof RemoteFalconError ? error.code : 'UNEXPECTED_ERROR';
  return {
    QUEUE_FULL: 'The light queue is full right now. Try again after the next song.',
    INVALID_LOCATION: 'Song requests are only available at the display. Allow location access and try again.',
    ALREADY_VOTED: 'You already voted for that song.',
    DAILY_VOTE_LIMIT_REACHED: 'You’ve used tonight’s votes. Thanks for helping choose the show.',
    ALREADY_REQUESTED: 'You already have a song waiting in the queue.',
    SEQUENCE_PLAYING: 'That song is already playing.',
    SEQUENCE_REQUESTED: 'That song is already waiting in the queue.',
    SEQUENCE_UNAVAILABLE: 'That song is resting for now. Pick another favorite.',
    NAUGHTY: '',
    NETWORK_ERROR: 'The show signal dropped for a moment. Please try again.'
  }[code] || 'That request did not go through. Please try another song.';
}

function showToast(message, isError = false) {
  const toast = $('#toast');
  clearTimeout(state.toastTimer);
  toast.textContent = message;
  toast.classList.toggle('is-error', isError);
  toast.classList.add('is-visible');
  state.toastTimer = setTimeout(() => toast.classList.remove('is-visible'), 5200);
}

function render() {
  renderStatus();
  renderPlaybackDetails();
  renderSongs();
  renderQueue();
  renderLocationHelp();
}

async function refreshVotesRemaining() {
  if (document.documentElement.dataset.songExperience === 'automatic') {
    state.votesRemaining = null;
    state.votesRemainingLoaded = false;
    return;
  }
  const preferences = state.show?.preferences || {};
  if (!viewerFeatures(state.show).voting || (preferences.dailyVoteLimit || 0) <= 0) {
    state.votesRemaining = null;
    state.votesRemainingLoaded = false;
    return;
  }
  try {
    state.votesRemaining = await fetchVotesRemaining(SITE_CONFIG.showSubdomain, viewerIdForShow());
  } catch {
    state.votesRemaining = null;
  } finally {
    state.votesRemainingLoaded = true;
  }
}

function localDateTime() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}

async function recordPageViewIfNeeded() {
  if (state.pageViewRecorded || !state.show) return;
  state.pageViewRecorded = true;
  const params = new URLSearchParams(window.location.search);
  try {
    await recordViewerPageView({
      showSubdomain: SITE_CONFIG.showSubdomain,
      date: localDateTime(),
      viewerId: viewerIdForShow(),
      utmSource: params.get('utm_source'),
      utmMedium: params.get('utm_medium')
    });
    if (params.has('utm_source') || params.has('utm_medium')) {
      params.delete('utm_source');
      params.delete('utm_medium');
      const query = params.toString();
      history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
    }
  } catch {
    // Analytics must never block the viewer experience.
  }
}

async function refreshShow() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const previousMode = state.show?.preferences?.viewerControlMode;
    const receipt = state.trackedRequest?.receipt;
    state.show = await fetchShow(SITE_CONFIG.showSubdomain, { signal: controller.signal, receipt });
    state.playbackReceiptRead = receipt;
    if (previousMode && previousMode !== state.show?.preferences?.viewerControlMode) {
      state.votesRemaining = null;
      state.votesRemainingLoaded = false;
    }
    if (hasPlaybackActivity(state.show)) state.lastPlaybackAt = Date.now();
    state.pollDelay = 5000;
    if (!state.votesRemainingLoaded) await refreshVotesRemaining();
    void recordPageViewIfNeeded();
    if (document.documentElement.dataset.songExperience !== 'automatic'
      && state.show?.preferences?.locationCheckMethod === 'GEO'
      && state.locationPermission === 'unknown') {
      state.locationPermission = await queryLocationPermission();
      state.locationHelpNeeded = state.locationPermission === 'denied';
    }
  } catch (error) {
    state.pollDelay = Math.min(state.pollDelay * 1.8, 60000);
    state.playbackReceiptRead = null;
    if (!state.show) state.show = null;
  } finally {
    clearTimeout(timeout);
    state.loading = false;
    render();
    schedulePoll();
  }
}

function schedulePoll() {
  clearTimeout(state.pollTimer);
  if (!document.hidden) state.pollTimer = setTimeout(refreshShow, state.pollDelay);
}

function bindEvents() {
  try {
    if (sessionStorage.getItem('loa-playlist-view') === 'grid') state.playlistView = 'grid';
  } catch {}

  $('#song-search').addEventListener('input', (event) => {
    state.query = event.target.value.trim().toLowerCase();
    state.songIndex = 0;
    renderSongs();
  });

  $$('[data-playlist-view]').forEach((button) => {
    button.addEventListener('click', () => setPlaylistView(button.dataset.playlistView));
  });
  $('#song-prev').addEventListener('click', () => selectSongIndex(state.songIndex - 1));
  $('#song-next').addEventListener('click', () => selectSongIndex(state.songIndex + 1));

  const songStage = $('#song-stage');
  songStage.addEventListener('keydown', (event) => {
    if (state.playlistView !== 'browse') return;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      selectSongIndex(state.songIndex - 1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      selectSongIndex(state.songIndex + 1);
    }
  });
  songStage.addEventListener('wheel', (event) => {
    if (state.playlistView !== 'browse' || Math.abs(event.deltaX) < Math.abs(event.deltaY) || Math.abs(event.deltaX) < 24) return;
    event.preventDefault();
    selectSongIndex(state.songIndex + (event.deltaX > 0 ? 1 : -1));
  }, { passive: false });
  songStage.addEventListener('pointerdown', (event) => {
    if (state.playlistView !== 'browse' || event.button !== 0 || event.target.closest('button')) return;
    state.songDragStart = { id: event.pointerId, x: event.clientX };
    songStage.classList.add('is-dragging');
    try { songStage.setPointerCapture(event.pointerId); } catch {}
  });
  const finishSongDrag = (event) => {
    if (!state.songDragStart || state.songDragStart.id !== event.pointerId) return;
    const distance = event.clientX - state.songDragStart.x;
    state.songDragStart = null;
    songStage.classList.remove('is-dragging');
    if (Math.abs(distance) < 48) return;
    state.ignoreSongCardClickUntil = Date.now() + 350;
    selectSongIndex(state.songIndex + (distance < 0 ? 1 : -1));
  };
  songStage.addEventListener('pointerup', finishSongDrag);
  songStage.addEventListener('pointercancel', () => {
    state.songDragStart = null;
    songStage.classList.remove('is-dragging');
  });

  const navToggle = $('.nav-toggle');
  const closeNav = () => {
    navToggle.setAttribute('aria-expanded', 'false');
    $('#site-nav').classList.remove('is-open');
  };
  navToggle.addEventListener('click', () => {
    const open = navToggle.getAttribute('aria-expanded') !== 'true';
    navToggle.setAttribute('aria-expanded', String(open));
    $('#site-nav').classList.toggle('is-open', open);
  });
  $$('#site-nav a').forEach((link) => link.addEventListener('click', closeNav));
  document.addEventListener('pointerdown', (event) => {
    if (navToggle.getAttribute('aria-expanded') === 'true' && !$('.site-header').contains(event.target)) closeNav();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeNav();
  });
  const compactNavMedia = window.matchMedia('(max-width: 960px)');
  if (compactNavMedia.addEventListener) compactNavMedia.addEventListener('change', closeNav);
  else compactNavMedia.addListener?.(closeNav);

  $('#pulsemesh-link').addEventListener('click', startPulseMesh);
  $('#pulsemesh-reopen').addEventListener('click', reopenPulseMesh);
  $('#pulsemesh-minimize').addEventListener('click', minimizePulseMesh);
  $('#pulsemesh-stop').addEventListener('click', () => stopPulseMesh());
  $('#pulsemesh-dock-stop').addEventListener('click', () => stopPulseMesh());
  $('#pulsemesh-dialog').addEventListener('cancel', (event) => {
    event.preventDefault();
    minimizePulseMesh();
  });
  $('#pulsemesh-dialog').addEventListener('close', () => renderPulseMesh(showIsRunning()));
  $('#location-retry').addEventListener('click', retryLocation);
  $('#now-artwork-image').addEventListener('error', () => {
    $('.now-copy').classList.remove('has-artwork');
    $('#now-artwork').hidden = true;
  });

  if (navigator.permissions?.query) {
    navigator.permissions.query({ name: 'geolocation' }).then((status) => {
      status.addEventListener('change', () => {
        state.locationPermission = status.state;
        state.locationHelpNeeded = status.state === 'denied';
        renderLocationHelp();
      });
    }).catch(() => {});
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearTimeout(state.pollTimer);
    else refreshShow();
  });
}

function dismissSiteLoadingScreen() {
  const loader = $('#site-loading-screen');
  if (!loader || loader.classList.contains('is-dismissed')) return;
  loader.classList.add('is-dismissed');
  setTimeout(() => loader.remove(), 500);
}

if (document.readyState === 'complete') {
  setTimeout(dismissSiteLoadingScreen, 350);
} else {
  window.addEventListener('load', () => setTimeout(dismissSiteLoadingScreen, 350), { once: true });
}
setTimeout(dismissSiteLoadingScreen, 5000);

applyConfig();
randomizePumpkinPlacement();
startFlyingGhost();
startVisitTraffic();
bindEvents();
revealPerformanceStage();
refreshShow();
