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

// 演出全体で一つの時計を使う。処理落ちした時間を一度に取り戻さない。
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

// DOMの描画値だけを更新し、フレームごとのReact更新は行わない。
export function animateVisual(
  element: HTMLElement,
  from: VisualState,
  to: VisualState,
  duration: number,
  complete: () => void = () => {},
) {
  const animations = [
    element.animate([{ opacity: from.opacity }, { opacity: to.opacity }], {
      duration, easing: "linear", fill: "both",
    }),
    element.animate([{ transform: from.transform }, { transform: to.transform }], {
      duration, easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "both",
    }),
  ]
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
