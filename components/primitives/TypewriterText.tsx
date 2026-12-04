"use client"

import { useEffect, useEffectEvent, useRef } from "react"
import { subscribeToAnimationFrames } from "@/lib/animationFrame"
import { runElapsedTypewriter } from "@/lib/elapsedTypewriter"
import style from "@/styles/primitives/TypewriterText.module.scss"

type TypewriterTextProps = {
  text: string
  isVisible: boolean
  className?: string
  animationDelay?: number
  startDelay?: number
  onAnimationEnd?: () => void
  displayCursor?: boolean
  timing?: "frames" | "elapsed"
}

export default function TypewriterText({ text, isVisible, ...props }: TypewriterTextProps) {
  return <TypewriterAnimation key={isVisible ? "visible" : "hidden"} text={text} isVisible={isVisible} {...props} />
}

function TypewriterAnimation({
  text,
  isVisible,
  className,
  animationDelay = 80,
  startDelay = 0,
  onAnimationEnd,
  displayCursor = false,
  timing = "frames",
}: TypewriterTextProps) {
  const renderedRef = useRef<HTMLSpanElement>(null)
  const notifyComplete = useEffectEvent(() => onAnimationEnd?.())

  useEffect(() => {
    const element = renderedRef.current
    if (!element || !isVisible) return

    const output = document.createTextNode("")
    element.replaceChildren(output)
    if (timing === "elapsed") {
      return runElapsedTypewriter(text, animationDelay, startDelay,
        (value) => { output.data = value }, () => notifyComplete())
    }
    const characters = Array.from(text)
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)")
    let index = 0
    let remaining = Math.max(0, startDelay)

    const stop = subscribeToAnimationFrames((elapsed) => {
      remaining -= elapsed
      if (!motion.matches && remaining > 0) return

      if (motion.matches || animationDelay <= 0) {
        output.data = text
        index = characters.length
      } else if (index < characters.length) {
        // 遅れた分の文字をまとめて出さず、描画フレームあたり最大1文字進める。
        output.appendData(characters[index++])
        remaining = animationDelay
      }

      if (index >= characters.length) {
        stop()
        notifyComplete()
      }
    })
    return stop
  }, [text, isVisible, animationDelay, startDelay, timing])

  return (
    <span className={`${style.text} ${className ?? ""}`}>
      <span className={style.screen_reader_text}>{text}</span>
      <span className={`${style.reserve} ${displayCursor ? style.reserve_cursor : ""}`} aria-hidden="true">{text}</span>
      <span className={style.rendered} aria-hidden="true">
        <span ref={renderedRef} />
        {isVisible && displayCursor && <span className={style.cursor} />}
      </span>
    </span>
  )
}
