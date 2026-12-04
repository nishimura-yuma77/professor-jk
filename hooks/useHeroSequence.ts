"use client"

import { useCallback, useLayoutEffect, useReducer, useRef } from "react"
import { animateVisual, playPreparedNativeVisual, runFrameStep } from "@/lib/animationFrame"
import { usePageRevealCheck } from "@/components/providers/PageTransitionProvider"

export const HERO_MOTION = {
  wordmark: 550,
  terminalOpening: 300,
  observer: 500,
  protocol: 650,
  protocolHold: 160,
  terminalClosing: 200,
  transferring: 700,
  transferHold: 140,
  posing: 220,
  poseHold: 80,
  copy: 400,
} as const

const phases = ["wordmark", "terminal-opening", "observer", "protocol", "terminal-closing", "transferring", "posing", "completed"] as const
export type HeroPhase = typeof phases[number]
type SequenceState = { phase: HeroPhase; protocolComplete: boolean }
type SequenceEvent = { type: "advance"; phase: HeroPhase } | { type: "protocol-complete" }

function reducer(state: SequenceState, event: SequenceEvent): SequenceState {
  if (event.type === "protocol-complete") {
    return state.phase === "protocol" && !state.protocolComplete
      ? { ...state, protocolComplete: true }
      : state
  }
  if (state.phase !== event.phase) return state
  const next = phases[phases.indexOf(state.phase) + 1]
  return next ? { phase: next, protocolComplete: false } : state
}

export default function useHeroSequence(enabled: boolean, isPageTransitionReady: boolean) {
  const [state, dispatch] = useReducer(reducer, { phase: "wordmark", protocolComplete: false })
  const wordmarkRef = useRef<HTMLDivElement>(null)
  const terminalRef = useRef<HTMLDivElement>(null)
  const characterRef = useRef<HTMLDivElement>(null)
  const identityRef = useRef<HTMLDivElement>(null)
  const headlineRef = useRef<HTMLHeadingElement>(null)
  const descriptionRef = useRef<HTMLDivElement>(null)
  const isPageRevealedAt = usePageRevealCheck()

  const completeProtocol = useCallback(() => dispatch({ type: "protocol-complete" }), [])

  // カバーの裏で描画準備を済ませ、文字の領域が開き始めてから通常再生する。
  // カバーの退場完了でこのeffectをやり直すと、フェードが途中から再スタートするため分離する。
  useLayoutEffect(() => {
    const wordmark = wordmarkRef.current
    if (!enabled || state.phase !== "wordmark" || !wordmark) return
    return playPreparedNativeVisual(wordmark,
      { opacity: 0.001, transform: "translate(-50%, 1rem)" },
      { opacity: 1, transform: "translate(-50%, 0)" }, HERO_MOTION.wordmark,
      () => dispatch({ type: "advance", phase: "wordmark" }),
      () => isPageRevealedAt(wordmark))
  }, [enabled, state.phase, isPageRevealedAt])

  // 後続の演出は、名前の完了とカバー全体の退場の両方を待って進める。
  useLayoutEffect(() => {
    if (!enabled || !isPageTransitionReady) return
    const advance = () => dispatch({ type: "advance", phase: state.phase })
    const hold = (duration: number) => runFrameStep(duration, () => {}, advance)

    if (state.phase === "terminal-opening" && terminalRef.current) {
      return animateVisual(terminalRef.current,
        { opacity: 0, transform: "translate(-50%, calc(-50% + 0.5rem))" },
        { opacity: 1, transform: "translate(-50%, -50%)" }, HERO_MOTION.terminalOpening, advance)
    }
    if (state.phase === "observer") return hold(HERO_MOTION.observer)
    if (state.phase === "protocol") {
      // この間は文字送りだけが時計を購読し、完了後に短い読み取り時間を確保する。
      return state.protocolComplete ? hold(HERO_MOTION.protocolHold) : undefined
    }
    if (state.phase === "terminal-closing" && terminalRef.current) {
      return animateVisual(terminalRef.current,
        { opacity: 1, transform: "translate(-50%, -50%)" },
        { opacity: 0, transform: "translate(-50%, -50%)" }, HERO_MOTION.terminalClosing, advance)
    }
    if ((state.phase === "transferring" || state.phase === "posing") && characterRef.current) {
      const animations = characterRef.current.getAnimations({ subtree: true })
      animations.forEach((animation) => animation.pause())
      const duration = state.phase === "transferring"
        ? HERO_MOTION.transferring + HERO_MOTION.transferHold
        : HERO_MOTION.posing + HERO_MOTION.poseHold
      const stop = runFrameStep(duration, (time) => {
        for (const animation of animations) {
          const length = animation.effect?.getTiming().duration
          animation.currentTime = Math.min(time, typeof length === "number" ? length : time)
        }
      }, advance)
      return () => {
        stop()
        animations.forEach((animation) => animation.cancel())
      }
    }
    if (state.phase === "completed") {
      const identity = identityRef.current
      const headline = headlineRef.current
      const description = descriptionRef.current
      if (!identity || !headline || !description) return
      description.style.opacity = "0"
      description.style.visibility = "hidden"
      const from = { opacity: 0, transform: "translateY(0.75rem)" }
      const to = { opacity: 1, transform: "translateY(0)" }
      let stopDescription = () => {}
      const stopIdentity = animateVisual(identity, from, to, HERO_MOTION.copy)
      const stopHeadline = animateVisual(headline, from, to, HERO_MOTION.copy, () => {
        description.style.visibility = "visible"
        stopDescription = animateVisual(description, from, to, HERO_MOTION.copy)
      })
      return () => {
        stopIdentity()
        stopHeadline()
        stopDescription()
      }
    }
  }, [enabled, isPageTransitionReady, state.phase, state.protocolComplete])

  return { phase: state.phase, wordmarkRef, terminalRef, characterRef, identityRef, headlineRef, descriptionRef, completeProtocol }
}
