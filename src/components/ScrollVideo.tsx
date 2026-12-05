import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { videoTimeForProgress, videoFrameIndex, frameAlignedTime, shouldReplaceStalledSeek } from "../lib/videoScrub";

gsap.registerPlugin(ScrollTrigger);

type ScrollVideoProps = {
  disabled: boolean;
  posterSrc: string;
  preload: "auto" | "metadata";
  scrollAreaRef: RefObject<HTMLElement | null>;
  videoSrc: string;
  resetSignal: number;
  onProgressChange: (progress: number) => void;
  onVideoError?: () => void;
};

function clampProgress(value: number) {
  return Math.min(1, Math.max(0, value));
}

function getViewportHeight() {
  return window.visualViewport?.height ?? window.innerHeight;
}

export function ScrollVideo({
  disabled,
  posterSrc,
  preload,
  scrollAreaRef,
  videoSrc,
  resetSignal,
  onProgressChange,
  onVideoError,
}: ScrollVideoProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const initializedRef = useRef(false);
  const hasFirstFrameRef = useRef(false);
  const resetToStartRef = useRef<() => void>(() => undefined);
  const [hasFirstFrame, setHasFirstFrame] = useState(false);
  const [hasVideoError, setHasVideoError] = useState(false);

  useEffect(() => {
    hasFirstFrameRef.current = false;
    setHasFirstFrame(false);
    setHasVideoError(false);
    initializedRef.current = false;
  }, [videoSrc]);

  useEffect(() => {
    const video = videoRef.current;
    const scrollArea = scrollAreaRef.current;

    if (!video || !scrollArea || disabled || hasVideoError) {
      return undefined;
    }

    let trigger: ScrollTrigger | null = null;
    let isPrimingVideo = false;
    let didPrimeVideo = false;
    let seekFrameId: number | null = null;
    let requestedTime: number | null = null;
    let activeTime: number | null = null;
    let replacedStalledSeek = false;
    let seekDirection = 0;
    let previousSeekTime = video.currentTime;
    let disposed = false;
    let seekWatchdog: number | null = null;
    let seekCooldown: number | null = null;
    let lastSeekAt = -Infinity;
    const isTouch = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    let promotedPreload = preload === "auto";

    const promotePreload = () => {
      if (promotedPreload) return;
      promotedPreload = true;
      video.preload = "auto";
    };

    const prepareVideoForMobile = () => {
      video.muted = true;
      video.defaultMuted = true;
      video.playsInline = true;
      video.setAttribute("muted", "");
      video.setAttribute("playsinline", "");
      video.setAttribute("webkit-playsinline", "");
      video.setAttribute("x5-playsinline", "");
      video.setAttribute("x5-video-player-type", "h5");
      video.setAttribute("disablepictureinpicture", "");
    };

    const getScrollProgress = () => {
      const scrollableDistance = Math.max(0, scrollArea.offsetHeight - getViewportHeight());

      if (scrollableDistance === 0) {
        return 0;
      }

      return clampProgress((window.scrollY - scrollArea.offsetTop) / scrollableDistance);
    };

    const markFrameReady = () => {
      if (disposed || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || hasFirstFrameRef.current) {
        return;
      }

      hasFirstFrameRef.current = true;
      setHasFirstFrame(true);
    };

    const issueSeek = (target: number, now: number) => {
      try {
        const from = activeTime ?? video.currentTime;
        seekDirection = Math.sign(target - from) || seekDirection;
        previousSeekTime = from;
        activeTime = target;
        lastSeekAt = now;
        video.currentTime = target;
        return true;
      } catch {
        activeTime = null;
        return false;
      }
    };

    const flushSeek = (now: number) => {
      seekFrameId = null;
      if (disposed || requestedTime === null || document.hidden ||
          video.readyState < HTMLMediaElement.HAVE_METADATA) return;

      const target = frameAlignedTime(requestedTime, video.duration);
      if (video.seeking) {
        if (activeTime !== null && !replacedStalledSeek &&
            shouldReplaceStalledSeek(lastSeekAt, now, activeTime, target,
              video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA,
              seekDirection, previousSeekTime)) {
          // Only one supersession while the decoder is busy. Repeatedly
          // interrupting a range request can starve Safari of usable frames.
          replacedStalledSeek = true;
          issueSeek(target, now);
        }
        armSeekWatchdog();
        return;
      }

      activeTime = null;
      replacedStalledSeek = false;
      if (videoFrameIndex(video.currentTime) === videoFrameIndex(target)) return;
      const remaining = 1000 / 30 - (now - lastSeekAt);
      if (remaining > 0.001) {
        if (seekCooldown === null) seekCooldown = window.setTimeout(() => {
          seekCooldown = null;
          flushSeek(performance.now());
        }, remaining);
        return;
      }
      if (issueSeek(target, now)) armSeekWatchdog();
    };

    const armSeekWatchdog = () => {
      if (seekWatchdog !== null || disposed) return;
      seekWatchdog = window.setTimeout(() => {
        seekWatchdog = null;
        if (!disposed && !document.hidden && requestedTime !== null) {
          requestSeek(requestedTime);
        }
      }, 160);
    };

    const requestSeek = (nextTime: number) => {
      requestedTime = nextTime;
      if (seekFrameId !== null || seekCooldown !== null || disposed || document.hidden) return;
      if (video.seeking && (replacedStalledSeek || performance.now() - lastSeekAt < 140)) {
        armSeekWatchdog();
        return;
      }
      seekFrameId = window.requestAnimationFrame(flushSeek);
    };

    const handleSeeked = () => {
      if (seekWatchdog !== null) window.clearTimeout(seekWatchdog);
      seekWatchdog = null;
      activeTime = null;
      replacedStalledSeek = false;
      markFrameReady();
      requestSeek(requestedTime ?? video.currentTime);
    };

    const resetToStart = () => {
      requestedTime = 0;
      lastSeekAt = -Infinity;
      if (seekCooldown !== null) window.clearTimeout(seekCooldown);
      seekCooldown = null;
      if (seekWatchdog !== null) window.clearTimeout(seekWatchdog);
      seekWatchdog = null;

      if (seekFrameId !== null) {
        window.cancelAnimationFrame(seekFrameId);
        seekFrameId = null;
      }

      activeTime = null;
      replacedStalledSeek = false;
      video.pause();

      try {
        video.currentTime = 0;
        onProgressChange(0);
      } catch (error) {
        requestSeek(0);
        console.warn("Unable to reset scroll video.", error);
      }
    };

    resetToStartRef.current = resetToStart;

    const initializeScrollTrigger = () => {
      if (initializedRef.current) {
        return;
      }

      const duration = video.duration;

      if (!Number.isFinite(duration) || duration <= 0) {
        setHasVideoError(true);
        return;
      }

      initializedRef.current = true;
      video.pause();

      const initialProgress = getScrollProgress();

      onProgressChange(initialProgress);
      if (initialProgress >= 0.004) promotePreload();
      requestSeek(videoTimeForProgress(duration, initialProgress));

      trigger = ScrollTrigger.create({
        id: "villa-scroll-video",
        trigger: scrollArea,
        start: "top top",
        end: "bottom bottom",
        invalidateOnRefresh: true,
        onUpdate: (self) => {
          const progress = clampProgress(self.progress);
          onProgressChange(progress);
          if (progress >= 0.004) promotePreload();
          requestSeek(videoTimeForProgress(duration, progress));
        },
        onRefresh: (self) => {
          const progress = clampProgress(self.progress);
          onProgressChange(progress);
          if (progress >= 0.004) promotePreload();
          requestSeek(videoTimeForProgress(duration, progress));
        },
      });

      ScrollTrigger.refresh();
    };

    const primeVideoDecode = () => {
      promotePreload();
      if (disposed || didPrimeVideo || isPrimingVideo || hasVideoError ||
          video.seeking || (isTouch && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA)) {
        return;
      }

      prepareVideoForMobile();
      isPrimingVideo = true;

      // Setting src already starts loading. Calling load() during an early
      // gesture aborts that request and can discard buffered video on slow links.
      const playPromise = video.play();

      if (!playPromise) {
        isPrimingVideo = false;
        didPrimeVideo = true;
        video.pause();
        initializeScrollTrigger();
        markFrameReady();
        return;
      }

      playPromise
        .then(() => {
          if (disposed) return;
          video.pause();
          isPrimingVideo = false;
          didPrimeVideo = true;
          initializeScrollTrigger();
          markFrameReady();
        })
        .catch(() => {
          isPrimingVideo = false;
        });
    };

    const handleError = () => {
      setHasVideoError(true);
      onVideoError?.();
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (seekCooldown !== null) window.clearTimeout(seekCooldown);
        seekCooldown = null;
        if (seekWatchdog !== null) window.clearTimeout(seekWatchdog);
        seekWatchdog = null;
        if (seekFrameId !== null) window.cancelAnimationFrame(seekFrameId);
        seekFrameId = null;

      } else if (Number.isFinite(video.duration)) {
        requestSeek(videoTimeForProgress(video.duration, getScrollProgress()));
      }
    };

    prepareVideoForMobile();
    video.addEventListener("loadedmetadata", initializeScrollTrigger);
    video.addEventListener("loadeddata", markFrameReady);
    video.addEventListener("canplay", markFrameReady);
    video.addEventListener("canplaythrough", markFrameReady);
    video.addEventListener("seeked", handleSeeked);
    video.addEventListener("error", handleError);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("touchstart", primeVideoDecode, { passive: true });
    window.addEventListener("pointerdown", primeVideoDecode, { passive: true });
    window.addEventListener("scroll", primeVideoDecode, { passive: true });

    // Let the media element's src/preload selection run once. React StrictMode
    // and effect restarts must not restart an in-flight media download.
    if (video.readyState >= HTMLMediaElement.HAVE_METADATA) {
      initializeScrollTrigger();
    }

    if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
      markFrameReady();
    }

    return () => {
      disposed = true;
      if (seekCooldown !== null) window.clearTimeout(seekCooldown);
      seekCooldown = null;
      if (seekWatchdog !== null) window.clearTimeout(seekWatchdog);
      seekWatchdog = null;
      // Cancel pending gesture playback as well as any active playback.
      video.pause();
      resetToStartRef.current = () => undefined;
      initializedRef.current = false;
      video.removeEventListener("loadedmetadata", initializeScrollTrigger);
      video.removeEventListener("loadeddata", markFrameReady);
      video.removeEventListener("canplay", markFrameReady);
      video.removeEventListener("canplaythrough", markFrameReady);
      video.removeEventListener("seeked", handleSeeked);
      video.removeEventListener("error", handleError);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("touchstart", primeVideoDecode);
      window.removeEventListener("pointerdown", primeVideoDecode);
      window.removeEventListener("scroll", primeVideoDecode);
      if (seekFrameId !== null) {
        window.cancelAnimationFrame(seekFrameId);
      }
      trigger?.kill();
    };
  }, [disabled, hasVideoError, onProgressChange, onVideoError, scrollAreaRef, videoSrc]);

  useEffect(() => {
    if (resetSignal === 0 || disabled) {
      return;
    }

    resetToStartRef.current();
  }, [disabled, resetSignal]);

  const showPoster = disabled || !hasFirstFrame || hasVideoError;

  return (
    <div className="video-stage" aria-hidden="true">
      <video
        ref={videoRef}
        className="scroll-video"
        src={disabled ? undefined : videoSrc}
        poster={posterSrc}
        muted
        playsInline
        preload={disabled ? "none" : preload}
      />
      <img
        className={`poster-fallback${showPoster ? " is-visible" : ""}`}
        src={posterSrc}
        alt=""
        decoding="async"
        fetchPriority="high"
      />
    </div>
  );
}
