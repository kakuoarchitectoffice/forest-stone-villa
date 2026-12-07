import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Lenis from "lenis";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ContactSection } from "./components/ContactSection";
import { Header } from "./components/Header";
import { PrevNextControls } from "./components/PrevNextControls";
import { ContactDetails, SceneCaption } from "./components/SceneCaption";
import { SceneNavigation } from "./components/SceneNavigation";
import { ScrollVideo } from "./components/ScrollVideo";
import { scenes } from "./data/scenes";

gsap.registerPlugin(ScrollTrigger);

const SCRUB_LENGTH = 7.8;

function assetPath(path: string) {
  return `${import.meta.env.BASE_URL}${path.replace(/^\//, "")}`;
}

function getViewportHeight() {
  return window.visualViewport?.height ?? window.innerHeight;
}

function getSceneIndex(progress: number) {
  const index = scenes.findIndex((scene, sceneIndex) => {
    const isLast = sceneIndex === scenes.length - 1;
    return progress >= scene.start && (isLast ? progress <= scene.end : progress < scene.end);
  });

  return index >= 0 ? index : scenes.length - 1;
}

function usePrefersReducedMotion() {
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() =>
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );

  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updatePreference = () => setPrefersReducedMotion(mediaQuery.matches);

    updatePreference();
    mediaQuery.addEventListener("change", updatePreference);

    return () => mediaQuery.removeEventListener("change", updatePreference);
  }, []);

  return prefersReducedMotion;
}

function useViewportHeightVariable() {
  useEffect(() => {
    let frameId: number | null = null;
    let previousWidth = 0;
    let previousHeight = 0;

    const updateViewportHeight = () => {
      const width = window.innerWidth;
      const height = getViewportHeight();
      // Keep the scroll timeline stable when mobile browser chrome expands.
      // A rotation (width change) or a substantial resize still rebuilds it.
      const toolbarResize = window.matchMedia("(pointer: coarse)").matches &&
        width === previousWidth && previousHeight > 0 &&
        Math.abs(height - previousHeight) < previousHeight * 0.25;
      if (toolbarResize || (width === previousWidth && height === previousHeight)) {
        return;
      }
      if (frameId !== null) {
        return;
      }

      frameId = window.requestAnimationFrame(() => {
        frameId = null;
        previousWidth = window.innerWidth;
        previousHeight = getViewportHeight();
        document.documentElement.style.setProperty("--app-height", `${previousHeight}px`);
        ScrollTrigger.refresh();
      });
    };

    updateViewportHeight();
    window.addEventListener("resize", updateViewportHeight);
    window.addEventListener("orientationchange", updateViewportHeight);
    window.visualViewport?.addEventListener("resize", updateViewportHeight);

    return () => {
      window.removeEventListener("resize", updateViewportHeight);
      window.removeEventListener("orientationchange", updateViewportHeight);
      window.visualViewport?.removeEventListener("resize", updateViewportHeight);

      if (frameId !== null) {
        window.cancelAnimationFrame(frameId);
      }
    };
  }, []);
}

function useResponsiveAsset(desktopSrc: string, mobileSrc: string) {
  const [useMobileAsset, setUseMobileAsset] = useState(() => {
    if (typeof window === "undefined") {
      return false;
    }

    return window.matchMedia("(max-width: 760px)").matches;
  });

  useEffect(() => {
    const mediaQuery = window.matchMedia("(max-width: 760px)");
    const updateAssetPreference = () => setUseMobileAsset(mediaQuery.matches);

    updateAssetPreference();
    mediaQuery.addEventListener("change", updateAssetPreference);

    return () => mediaQuery.removeEventListener("change", updateAssetPreference);
  }, []);

  return useMobileAsset ? mobileSrc : desktopSrc;
}

function useMediaMatch(query: string) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [query]);
  return matches;
}

function useDesktopVideoAsset() {
  return useMemo(() => {
    if (typeof window === "undefined") {
      return assetPath("assets/videos/villa_walkthrough-desktop-hq-1440-g8.mp4");
    }

    const isMac = /Mac/i.test(window.navigator.platform);
    const isSafari =
      /^((?!chrome|android).)*safari/i.test(window.navigator.userAgent) &&
      !/CriOS|Chrome|Chromium|Edg/i.test(window.navigator.userAgent);
    const width = window.innerWidth;
    const dpr = window.devicePixelRatio ?? 1;

    if (isSafari || (isMac && dpr >= 2) || width <= 1440) {
      return assetPath("assets/videos/villa_walkthrough-desktop-hq-1280-g8.mp4");
    }

    return assetPath("assets/videos/villa_walkthrough-desktop-hq-1440-g8.mp4");
  }, []);
}

function App() {
  const scrollAreaRef = useRef<HTMLElement | null>(null);
  const contactRef = useRef<HTMLElement | null>(null);
  const lenisRef = useRef<Lenis | null>(null);
  const activeIndexRef = useRef(0);
  const prefersReducedMotion = usePrefersReducedMotion();
  const [activeIndex, setActiveIndex] = useState(0);
  const [videoResetSignal, setVideoResetSignal] = useState(0);

  const portrait = useMediaMatch("(max-width: 760px) and (max-aspect-ratio: 4/5)");
  // Use the more seekable encoding only on desktop Chrome-class browsers.
  const desktopPointer = useMediaMatch("(min-width: 761px) and (hover: hover) and (pointer: fine)");
  const desktopChrome = /(?:Chrome|Chromium)\//.test(window.navigator.userAgent) &&
    !/(?:Android|Mobile)\b/.test(window.navigator.userAgent);
  const [desktopScrubFailed, setDesktopScrubFailed] = useState(false);
  const fallbackDesktop = useCallback(() => setDesktopScrubFailed(true), []);
  const [portraitFailed, setPortraitFailed] = useState(false);
  const fallbackPortrait = useCallback(() => setPortraitFailed(true), []);
  // Ignore Safari's address-bar resizing on this mobile track. The existing
  // viewport hook still explicitly refreshes after a rotation or major resize.
  useEffect(() => {
    if (!portrait || !window.matchMedia("(pointer: coarse)").matches) return;
    ScrollTrigger.config({ ignoreMobileResize: true });
    return () => ScrollTrigger.config({ ignoreMobileResize: false });
  }, [portrait]);
  useViewportHeightVariable();

  useEffect(() => {
    const contact = contactRef.current;
    if (!contact) return;
    const observer = new IntersectionObserver(
      ([entry]) => document.documentElement.classList.toggle("in-contact", entry.isIntersecting),
      { rootMargin: "0px 0px -20% 0px", threshold: 0 },
    );
    observer.observe(contact);
    return () => {
      observer.disconnect();
      document.documentElement.classList.remove("in-contact");
    };
  }, []);


  const desktopPosterSrc = useMemo(() => assetPath("assets/images/poster-exterior-day.webp"), []);
  const mobilePosterSrc = useMemo(
    () => assetPath("assets/images/poster-exterior-day-mobile.webp"),
    [],
  );
  const desktopVideoSrc = useDesktopVideoAsset();
  const mobileVideoSrc = useMemo(
    () => assetPath("assets/videos/villa_walkthrough-mobile-hq-g8.mp4"),
    [],
  );
  const posterSrc = useResponsiveAsset(desktopPosterSrc, mobilePosterSrc);
  const responsiveVideoSrc = useResponsiveAsset(desktopVideoSrc, mobileVideoSrc);
  const usesPortraitVideo = portrait && !portraitFailed;
  const usesDesktopScrub = desktopPointer && desktopChrome && !desktopScrubFailed &&
    responsiveVideoSrc === desktopVideoSrc;
  const videoSrc = usesPortraitVideo
    ? assetPath("assets/videos/villa-portrait-30-g5.mp4")
    : usesDesktopScrub
      ? desktopVideoSrc.replace(/-g8\.mp4$/, "-g4.mp4")
      : responsiveVideoSrc;
  const activeScene = scenes[activeIndex] ?? scenes[0];

  const updateProgress = useCallback((nextProgress: number) => {
    const progressBar = scrollAreaRef.current?.firstElementChild as HTMLElement | null | undefined;
    progressBar?.style.setProperty("--scroll-progress", String(nextProgress));

    const nextIndex = getSceneIndex(nextProgress);
    if (nextIndex !== activeIndexRef.current) {
      activeIndexRef.current = nextIndex;
      setActiveIndex(nextIndex);
    }
  }, []);

  useEffect(() => {
    if (prefersReducedMotion || window.matchMedia("(pointer: coarse)").matches) {
      return undefined;
    }

    const lenis = new Lenis({
      smoothWheel: true,
      lerp: 0.13,
    });

    const raf = (time: number) => {
      lenis.raf(time * 1000);
    };

    // Lenis already emits from its animation frame; avoid another frame of lag.
    lenis.on("scroll", () => ScrollTrigger.update());
    gsap.ticker.add(raf);
    gsap.ticker.lagSmoothing(0);
    lenisRef.current = lenis;

    return () => {
      gsap.ticker.remove(raf);
      lenis.destroy();
      lenisRef.current = null;
    };
  }, [prefersReducedMotion]);

  useEffect(() => {
    if (!prefersReducedMotion) {
      return undefined;
    }

    const sceneSections = Array.from(document.querySelectorAll<HTMLElement>(".reduced-scene"));
    const observer = new IntersectionObserver(
      (entries) => {
        const visibleEntry = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];

        if (!visibleEntry) {
          return;
        }

        const target = visibleEntry.target as HTMLElement;
        const index = Number(target.dataset.sceneIndex);
        activeIndexRef.current = index;
        setActiveIndex(index);
        document.documentElement.style.setProperty(
          "--scroll-progress",
          String(scenes[index]?.start ?? 0),
        );
      },
      { threshold: [0.44, 0.62, 0.78] },
    );

    sceneSections.forEach((section) => observer.observe(section));

    return () => observer.disconnect();
  }, [prefersReducedMotion]);

  const getScrollTargetForProgress = useCallback((targetProgress: number) => {
    const scrollArea = scrollAreaRef.current;
    if (!scrollArea) {
      return 0;
    }

    const scrollableDistance = Math.max(0, scrollArea.offsetHeight - getViewportHeight());
    return scrollArea.offsetTop + scrollableDistance * Math.min(1, Math.max(0, targetProgress));
  }, []);

  const scrollToY = useCallback(
    (targetY: number) => {
      if (lenisRef.current && !prefersReducedMotion) {
        lenisRef.current.scrollTo(targetY, {
          duration: 0.75,
          easing: (time: number) => 1 - Math.pow(1 - time, 3),
        });
        return;
      }

      window.scrollTo({
        top: targetY,
        behavior: prefersReducedMotion ? "auto" : "smooth",
      });
    },
    [prefersReducedMotion],
  );

  const scrollToScene = useCallback(
    (sceneIndex: number) => {
      const boundedIndex = Math.min(scenes.length - 1, Math.max(0, sceneIndex));

      if (prefersReducedMotion) {
        document
          .getElementById(`reduced-${scenes[boundedIndex].id}`)
          ?.scrollIntoView({ behavior: "auto", block: "start" });
        return;
      }

      const scene = scenes[boundedIndex];
      const targetProgress = scene.anchor;
      scrollToY(getScrollTargetForProgress(targetProgress));
    },
    [getScrollTargetForProgress, prefersReducedMotion, scrollToY],
  );

  const scrollToContact = useCallback(() => {
    if (!contactRef.current) {
      return;
    }

    if (lenisRef.current && !prefersReducedMotion) {
      lenisRef.current.scrollTo(contactRef.current, {
        duration: 0.85,
        easing: (time: number) => 1 - Math.pow(1 - time, 3),
      });
      return;
    }

    contactRef.current.scrollIntoView({
      behavior: prefersReducedMotion ? "auto" : "smooth",
      block: "start",
    });
  }, [prefersReducedMotion]);

  const handlePrev = useCallback(() => {
    scrollToScene(activeIndex - 1);
  }, [activeIndex, scrollToScene]);

  const handleNext = useCallback(() => {
    if (activeIndex >= scenes.length - 1) {
      scrollToContact();
      return;
    }

    scrollToScene(activeIndex + 1);
  }, [activeIndex, scrollToContact, scrollToScene]);

  const handleBackToTop = useCallback(() => {
    if (prefersReducedMotion) {
      scrollToScene(0);
      return;
    }

    ScrollTrigger.refresh();
    const targetY = getScrollTargetForProgress(0);

    if (lenisRef.current) {
      lenisRef.current.scrollTo(targetY, {
        immediate: true,
        force: true,
      });
    } else {
      window.scrollTo({ top: targetY, left: 0, behavior: "auto" });
    }

    activeIndexRef.current = 0;
    setActiveIndex(0);
    updateProgress(0);
    setVideoResetSignal((signal) => signal + 1);

    window.requestAnimationFrame(() => {
      ScrollTrigger.update();
    });
  }, [getScrollTargetForProgress, prefersReducedMotion, scrollToScene, updateProgress]);

  return (
    <div className={`app-shell${prefersReducedMotion ? " is-reduced-motion" : ""}`}>
      <ScrollVideo
        key={usesPortraitVideo ? "portrait-30fps" : usesDesktopScrub ? "desktop-chrome-g4" : "default"}
        onVideoError={usesPortraitVideo ? fallbackPortrait : usesDesktopScrub ? fallbackDesktop : undefined}
        disabled={prefersReducedMotion}
        posterSrc={posterSrc}
        preload={videoSrc === mobileVideoSrc ? "metadata" : "auto"}
        scrollAreaRef={scrollAreaRef}
        videoSrc={videoSrc}
        resetSignal={videoResetSignal}
        onProgressChange={updateProgress}
      />

      <div className="ambient-overlay" aria-hidden="true" />
      <Header />

      {!prefersReducedMotion && (
        <SceneCaption scene={activeScene} index={activeIndex} total={scenes.length + 1} />
      )}

      {!prefersReducedMotion && (
        <div className="scroll-cue" aria-hidden="true">
          <span className="scroll-cue__label">下へスクロール</span>
          <span className="scroll-cue__line" />
          <span className="scroll-cue__arrow">⌄</span>
        </div>
      )}

      <SceneNavigation
        activeIndex={activeIndex}
        scenes={scenes}
        onSelectScene={scrollToScene}
      />
      <PrevNextControls
        activeIndex={activeIndex}
        totalScenes={scenes.length}
        onPrev={handlePrev}
        onNext={handleNext}
      />

      <main className="page-flow">
        {prefersReducedMotion ? (
          <div className="reduced-sequence" aria-label="Private villa scenes">
            {scenes.map((scene, index) => (
              <section
                className="reduced-scene"
                data-scene-index={index}
                id={`reduced-${scene.id}`}
                key={scene.id}
              >
                <p>{String(index + 1).padStart(2, "0")} / 08</p>
                <h1>{scene.title}</h1>
                <span>{scene.copy}</span>
                {scene.id === "night" && <ContactDetails />}
              </section>
            ))}
          </div>
        ) : (
          <section
            className="scroll-sequence"
            ref={scrollAreaRef}
            style={{ minHeight: `calc(var(--app-height) * ${SCRUB_LENGTH})` }}
            aria-label="Scroll controlled villa walkthrough"
          >
            <span className="scroll-progress" />
          </section>
        )}

        <ContactSection ref={contactRef} onBackToTop={handleBackToTop} />
      </main>
    </div>
  );
}

export default App;
