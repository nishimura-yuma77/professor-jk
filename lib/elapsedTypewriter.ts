import { subscribeToAnimationFrames } from "./animationFrame.ts"

// 明示的に実時間モードを選んだ文字送りだけ、遅れた分を次の描画機会で取り戻す。
// Heroやメニューなど、共有時計で進める既存の演出には適用しない。
export function runElapsedTypewriter(
  text: string,
  characterDelay: number,
  startDelay: number,
  update: (text: string) => void,
  complete: () => void,
) {
  const characters = Array.from(text)
  const startedAt = performance.now()
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)")
  let previousCount = -1
  const stop = subscribeToAnimationFrames(() => {
    const elapsed = Math.max(0, performance.now() - startedAt)
    const count = motion.matches ? characters.length
      : elapsed < Math.max(0, startDelay) ? 0
      : characterDelay <= 0 ? characters.length
      : Math.min(characters.length, 1 + Math.floor((elapsed - Math.max(0, startDelay)) / characterDelay))
    if (count !== previousCount) {
      previousCount = count
      update(characters.slice(0, count).join(""))
    }
    if (count >= characters.length) {
      stop()
      complete()
    }
  })
  return stop
}
