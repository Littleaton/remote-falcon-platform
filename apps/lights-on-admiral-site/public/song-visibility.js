export function showForSeason(show, season, { running = false } = {}) {
  if (!show || season !== 'christmas' || running) return show;

  const sequences = (show.sequences || []).filter(
    (song) => String(song.category || '').trim().toLowerCase() === 'christmas'
  );
  const names = new Set(sequences.flatMap((song) => [song.name, song.group]).filter(Boolean));
  const visibleName = (name) => names.has(name) ? name : '';

  return {
    ...show,
    sequences,
    queue: (show.queue || []).filter((request) => names.has(request.sequence?.name)),
    playingNow: visibleName(show.playingNow),
    playingNowSequence: names.has(show.playingNowSequence?.name) ? show.playingNowSequence : null,
    playingNext: visibleName(show.playingNext),
    playingNextSequence: names.has(show.playingNextSequence?.name) ? show.playingNextSequence : null,
    playingNextFromSchedule: visibleName(show.playingNextFromSchedule)
  };
}
