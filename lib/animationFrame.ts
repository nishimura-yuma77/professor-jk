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

// 開始姿勢を描画する機会を挟んでから、ブラウザーの通常再生を始める。
// 二重rAFはPaint完了の保証ではない。準備中も開始条件を満たすまでは時計を進めない。
export function playPreparedNativeVisual(
  element: HTMLElement,
  from: VisualState,
  to: VisualState,
  duration: number,
  complete: () => void = () => {},
  canStart: () => boolean = () => true,
) {
  element.style.opacity = String(from.opacity)
  element.style.transform = from.transform
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    return playNativeVisual(element, from, to, duration, complete)
  }

  let stop = () => {}
  const startWhenReady = () => {
    if (canStart()) {
      stop = playNativeVisual(element, from, to, duration, complete)
    } else {
      frame = requestAnimationFrame(startWhenReady)
    }
  }
  let frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(startWhenReady)
  })
  return () => {
    cancelAnimationFrame(frame)
    stop()
  }
}

function createVisualAnimations(
  element: HTMLElement,
  from: VisualState,
  to: VisualState,
  duration: number,
) {
  return [
    element.animate([{ opacity: from.opacity }, { opacity: to.opacity }], {
      duration, easing: "linear", fill: "both",
    }),
    element.animate([{ transform: from.transform }, { transform: to.transform }], {
      duration, easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "both",
    }),
  ]
}

// 通常再生ではブラウザーが時間を進める。名前のフェードは手動シークしない。
export function playNativeVisual(
  element: HTMLElement,
  from: VisualState,
  to: VisualState,
  duration: number,
  complete: () => void = () => {},
) {
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)")
  const animations = createVisualAnimations(element, from, to, motion.matches ? 1 : duration)
  let active = true
  const reduceMotion = () => {
    if (motion.matches) animations.forEach((animation) => animation.finish())
  }
  motion.addEventListener("change", reduceMotion)

  const cancel = () => {
    if (!active) return
    active = false
    motion.removeEventListener("change", reduceMotion)
    const current = getComputedStyle(element)
    element.style.opacity = current.opacity
    element.style.transform = current.transform
    animations.forEach((animation) => animation.cancel())
  }

  void Promise.all(animations.map((animation) => animation.finished)).then(() => {
    if (!active) return
    active = false
    motion.removeEventListener("change", reduceMotion)
    element.style.opacity = String(to.opacity)
    element.style.transform = to.transform
    animations.forEach((animation) => animation.cancel())
    complete()
  }, cancel)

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
