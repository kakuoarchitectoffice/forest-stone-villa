// A short, refresh-rate-independent ease prevents touch/wheel jumps without
// introducing a long catch-up animation. Never seek to the MP4's empty end time.
export const SEEK_EPSILON = 1 / 120;

export function videoTimeForProgress(duration: number, progress: number) {
  return Math.min(Math.max(0, duration - 1 / 30), duration * Math.min(1, Math.max(0, progress)));
}

export function smoothVideoTime(current: number, target: number, elapsedMs: number) {
  if (Math.abs(target - current) <= SEEK_EPSILON) return target;
  const alpha = 1 - Math.exp(-Math.min(64, Math.max(0, elapsedMs)) / 90);
  const next = current + (target - current) * alpha;
  return Math.abs(target - next) <= SEEK_EPSILON ? target : next;
}

// All existing walkthrough assets are 30 fps. Sub-frame seeks cannot reveal
// additional detail, but do request another decoder operation on mobile Safari.
export const VIDEO_FPS = 30;
export function videoFrameIndex(time: number) {
  return Math.max(0, Math.floor(time * VIDEO_FPS + 0.0001));
}
export function frameAlignedTime(time: number, duration: number) {
  if (time <= 0) return 0;
  const lastFrame = Math.max(0, Math.ceil(duration * VIDEO_FPS) - 1);
  const frame = Math.min(lastFrame, videoFrameIndex(time));
  // Seek into the frame rather than a floating-point boundary.
  return Math.min(duration - 0.001, (frame + 0.5) / VIDEO_FPS);
}

/** A stalled network seek can be replaced once; never interrupt normal decoding. */
export function shouldReplaceStalledSeek(
  started: number, now: number, active: number, latest: number,
  waitingForData: boolean, direction: number, previous: number,
) {
  const drift = Math.abs(latest - active);
  const reversedPastPrevious = direction !== 0 && (latest - previous) * direction < -0.3;
  return now - started >= 140 && (reversedPastPrevious ||
    (waitingForData && drift >= 0.5) || (now - started >= 240 && drift >= 1));
}
