/**
 * Setup smooth dual-video loop in connection panel.
 */
export function setupVideoLoop() {
  const videoA = document.querySelector(".accountGrid-bg--a");
  const videoB = document.querySelector(".accountGrid-bg--b");
  if (!(videoA instanceof HTMLVideoElement) || !(videoB instanceof HTMLVideoElement)) {
    return;
  }
  if (videoA.dataset.loopSetup === "true") {
    return;
  }
  videoA.dataset.loopSetup = "true";

  const fadeDuration = 1.5;
  const fadeBackDelayMs = 2000;
  const watchdogIntervalMs = 1500;
  const nearEndEpsilon = 0.12;
  let fading = false;
  let fadeBackTimer = 0;
  let watchdogTimer = 0;

  const safePlay = (video) => {
    const maybePromise = video.play();
    if (maybePromise && typeof maybePromise.catch === "function") {
      void maybePromise.catch(() => {});
    }
  };

  const isNearEnd = (video, threshold = nearEndEpsilon) => (
    Number.isFinite(video.duration)
    && video.duration > 0
    && video.currentTime >= video.duration - threshold
  );

  const clearFadeBackTimer = () => {
    if (!fadeBackTimer) {
      return;
    }
    window.clearTimeout(fadeBackTimer);
    fadeBackTimer = 0;
  };

  const finishFade = () => {
    clearFadeBackTimer();
    videoA.style.opacity = "1";
    fading = false;
  };

  const scheduleFadeBack = () => {
    clearFadeBackTimer();
    fadeBackTimer = window.setTimeout(() => {
      finishFade();
    }, fadeBackDelayMs);
  };

  const restartPrimaryTrack = () => {
    if (videoA.ended || isNearEnd(videoA, 0.2)) {
      videoA.currentTime = 0;
    }
    safePlay(videoA);
    scheduleFadeBack();
  };

  const startFade = () => {
    if (fading) {
      return;
    }
    fading = true;
    videoB.currentTime = 0;
    safePlay(videoB);
    videoA.style.opacity = "0";
  };

  const recoverPlayback = () => {
    if (document.visibilityState === "hidden") {
      return;
    }

    if (fading) {
      if (videoB.paused && !videoB.ended) {
        safePlay(videoB);
      }
      if (videoA.ended || (videoA.paused && isNearEnd(videoA))) {
        restartPrimaryTrack();
        return;
      }
      if (videoA.paused && !isNearEnd(videoA) && !videoA.seeking) {
        safePlay(videoA);
      }
      return;
    }

    if (videoA.ended || (videoA.paused && isNearEnd(videoA))) {
      videoA.currentTime = 0;
      safePlay(videoA);
      return;
    }
    if (videoA.paused && !videoA.seeking) {
      safePlay(videoA);
    }
  };

  videoA.muted = true;
  videoB.muted = true;
  videoA.playsInline = true;
  videoB.playsInline = true;
  videoB.loop = true;

  videoA.addEventListener("timeupdate", () => {
    if (!fading && videoA.duration && videoA.currentTime >= videoA.duration - fadeDuration) {
      startFade();
    }
  });

  videoA.addEventListener("pause", () => {
    if (fading && isNearEnd(videoA)) {
      restartPrimaryTrack();
      return;
    }
    if (!isNearEnd(videoA)) {
      safePlay(videoA);
    }
  });

  videoB.addEventListener("pause", () => {
    if (fading && !videoB.ended) {
      safePlay(videoB);
    }
  });

  videoA.addEventListener("ended", () => {
    restartPrimaryTrack();
  });

  document.addEventListener("visibilitychange", recoverPlayback);
  window.addEventListener("pageshow", recoverPlayback);
  recoverPlayback();

  watchdogTimer = window.setInterval(() => {
    recoverPlayback();
  }, watchdogIntervalMs);

  window.addEventListener("beforeunload", () => {
    clearFadeBackTimer();
    if (watchdogTimer) {
      window.clearInterval(watchdogTimer);
      watchdogTimer = 0;
    }
  }, { once: true });
}
