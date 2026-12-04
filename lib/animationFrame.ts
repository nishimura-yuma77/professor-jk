import { markRevealStage, traceVisual } from "./scrollDiagnostics.ts"

type FrameListener = (elapsed: number) => void

const listeners = new Set<FrameListener>()
const MAX_FRAME_STEP = 32
let frameId: number | null = null
let previousTime: number | null = null

function scheduleFrame() {
  if (frameId === null && listeners.size > 0 && !document.hidden) {
    frameId = requestAnimationFrame(tick)
  }
}

function tick(time: number) {
  frameId = null
  const elapsed = previousTime === null ? 0 : Math.min(Math.max(time - previousTime, 0), MAX_FRAME_STEP)
  previousTime = time

  try {
    for (const listener of [...listeners]) {
      if (listeners.has(listener)) listener(elapsed)
    }
  } finally {
    scheduleFrame()
  }
}

function handleVisibilityChange() {
  previousTime = null
  if (document.hidden && frameId !== null) {
    cancelAnimationFrame(frameId)
    frameId = null
  }
  scheduleFrame()
}

// 手動で進める演出の時計を共有する。処理落ちした時間を一度に取り戻さない。
export function subscribeToAnimationFrames(listener: FrameListener) {
  if (listeners.size === 0) {
    document.addEventListener("visibilitychange", handleVisibilityChange)
  }
  listeners.add(listener)
  scheduleFrame()

  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      if (frameId !== null) cancelAnimationFrame(frameId)
      frameId = null
      previousTime = null
      document.removeEventListener("visibilitychange", handleVisibilityChange)
    }
  }
}

export function runFrameStep(duration: number, update: (time: number) => void, complete: () => void) {
  let elapsed = 0
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)")
  update(0)

  const stop = subscribeToAnimationFrames((delta) => {
    elapsed = motion.matches ? duration : Math.min(duration, elapsed + delta)
    update(elapsed)
    if (elapsed >= duration) {
      stop()
      complete()
    }
  })
  return stop
}

type VisualState = { opacity: string | number; transform: string }

// 描画準備と再生要求を分ける。準備後はplay()が呼ばれるまでフレームを予約しない。
// 二重rAFはPaint完了の保証ではなく、開始姿勢を描画する機会を作るため。
export function prepareNativeVisual(
  element: HTMLElement,
  from: VisualState,
  to: VisualState,
  duration: number,
  complete: () => void = () => {},
) {
  element.style.opacity = String(from.opacity)
  element.style.transform = from.transform
  traceVisual(element, "prepare", { from, to, duration })
  let ready = window.matchMedia("(prefers-reduced-motion: reduce)").matches
  let requested = false
  let active = true
  let frame: number | null = null
  let stop = () => {}
  const start = () => {
    if (active && ready && requested) stop = playNativeVisual(element, from, to, duration, complete)
  }
  if (!ready) {
    frame = requestAnimationFrame(() => {
      traceVisual(element, "prepare-first-frame")
      frame = requestAnimationFrame(() => {
        frame = null
        ready = true
        traceVisual(element, "prepared")
        start()
      })
    })
  }
  return {
    play() {
      traceVisual(element, "play-request", { active, requested, ready })
      if (!active || requested) return
      requested = true
      start()
    },
    cancel() {
      if (!active) return
      traceVisual(element, "prepare-cancel", { ready, requested })
      active = false
      if (frame !== null) cancelAnimationFrame(frame)
      stop()
    },
  }
}

// カバーの位置など、描画フレームごとの開始判定が必要な演出用。
export function playPreparedNativeVisual(
  element: HTMLElement,
  from: VisualState,
  to: VisualState,
  duration: number,
  complete: () => void = () => {},
  canStart: () => boolean = () => true,
) {
  const prepared = prepareNativeVisual(element, from, to, duration, complete)
  let frame: number | null = null
  const requestStart = () => {
    if (canStart()) prepared.play()
    else frame = requestAnimationFrame(requestStart)
  }
  requestStart()
  return () => {
    if (frame !== null) cancelAnimationFrame(frame)
    prepared.cancel()
  }
}

function createVisualAnimations(
  element: HTMLElement,
  from: VisualState,
  to: VisualState,
  duration: number,
  attemptId?: number,
) {
  markRevealStage(attemptId, "opacityStartedAt")
  const opacity = element.animate([{ opacity: from.opacity }, { opacity: to.opacity }], {
    duration, easing: "linear", fill: "both",
  })
  markRevealStage(attemptId, "opacityEndedAt")
  markRevealStage(attemptId, "transformStartedAt")
  const transform = element.animate([{ transform: from.transform }, { transform: to.transform }], {
    duration, easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "both",
  })
  markRevealStage(attemptId, "transformEndedAt")
  markRevealStage(attemptId, "setupEndedAt")
  return [opacity, transform]
}

// 通常再生ではブラウザーが時間を進める。名前のフェードは手動シークしない。
export function playNativeVisual(
  element: HTMLElement,
  from: VisualState,
  to: VisualState,
  duration: number,
  complete: () => void = () => {},
  attemptId?: number,
) {
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)")
  markRevealStage(attemptId, "apiRequestedAt")
  traceVisual(element, "native-start", { from, to, duration: motion.matches ? 1 : duration })
  let animations: Animation[]
  try {
    animations = createVisualAnimations(element, from, to, motion.matches ? 1 : duration, attemptId)
  } catch (error) {
    markRevealStage(attemptId, "rejectedAt", { phase: "setup", error: String(error) })
    throw error
  }
  let active = true
  if (attemptId !== undefined) {
    // readyは通知時刻であり、ブラウザーの最初の描画時刻ではない。
    void Promise.all(animations.map((animation) => animation.ready)).then(() => {
      markRevealStage(attemptId, "readyAt")
    }, (error: unknown) => {
      markRevealStage(attemptId, "rejectedAt", { phase: "ready", error: String(error), expected: !active })
    })
  }
  const reduceMotion = () => {
    if (motion.matches) animations.forEach((animation) => animation.finish())
  }
  motion.addEventListener("change", reduceMotion)

  const cancel = (reason: "cleanup" | "animation-rejection" = "cleanup") => {
    if (!active) return
    markRevealStage(attemptId, "cancelledAt", { reason })
    active = false
    motion.removeEventListener("change", reduceMotion)
    const current = getComputedStyle(element)
    traceVisual(element, "native-cancel", { reason, opacity: current.opacity, transform: current.transform,
      animations: animations.map((animation) => ({ state: animation.playState, time: animation.currentTime })) })
    element.style.opacity = current.opacity
    element.style.transform = current.transform
    animations.forEach((animation) => animation.cancel())
  }

  void Promise.all(animations.map((animation) => animation.finished)).then(() => {
    if (!active) return
    markRevealStage(attemptId, "finishedAt")
    active = false
    motion.removeEventListener("change", reduceMotion)
    element.style.opacity = String(to.opacity)
    element.style.transform = to.transform
    traceVisual(element, "native-finished", { opacity: element.style.opacity, transform: element.style.transform })
    animations.forEach((animation) => animation.cancel())
    complete()
  }, (error: unknown) => {
    markRevealStage(attemptId, "rejectedAt", { phase: "finished", error: String(error), expected: !active })
    traceVisual(element, "native-rejected", { error: String(error), expected: !active })
    cancel("animation-rejection")
  })

  return cancel
}

// DOMの描画値だけを更新し、フレームごとのReact更新は行わない。
export function animateVisual(
  element: HTMLElement,
  from: VisualState,
  to: VisualState,
  duration: number,
  complete: () => void = () => {},
) {
  const animations = createVisualAnimations(element, from, to, duration)
  animations.forEach((animation) => animation.pause())
  let finished = false
  const stop = runFrameStep(duration, (time) => {
    animations.forEach((animation) => { animation.currentTime = time })
  }, () => {
    finished = true
    element.style.opacity = String(to.opacity)
    element.style.transform = to.transform
    animations.forEach((animation) => animation.cancel())
    complete()
  })

  return () => {
    stop()
    if (!finished) {
      const current = getComputedStyle(element)
      element.style.opacity = current.opacity
      element.style.transform = current.transform
    }
    animations.forEach((animation) => animation.cancel())
  }
}
