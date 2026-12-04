"use client"

import { createContext, useCallback, useContext, useEffect, useRef, type ReactNode, type RefObject } from "react"
import PageTransitionOverlay from "@/components/providers/PageTransitionOverlay"
import usePageTransitionController, { type PageTransitionPhase } from "@/hooks/usePageTransitionController"

type Navigate = (href: string) => void

const PageTransitionContext = createContext<Navigate | null>(null)
const PageTransitionPhaseContext = createContext<PageTransitionPhase | null>(null)
const PageTransitionOverlayContext = createContext<RefObject<HTMLDivElement | null> | null>(null)

export function usePageTransition() {
  const navigate = useContext(PageTransitionContext)

  if (!navigate) {
    throw new Error("usePageTransition must be used within PageTransitionProvider")
  }

  return navigate
}

export function usePageTransitionPhase() {
  const phase = useContext(PageTransitionPhaseContext)

  if (phase === null) {
    throw new Error("usePageTransitionPhase must be used within PageTransitionProvider")
  }

  return phase
}

export function usePageTransitionReady() {
  return usePageTransitionPhase() === "idle"
}

// 全画面の退場完了とは別に、対象の左端が開き始めたかを調べる。
// DOM上の段階を読むので、idleへの更新で再生中のHeroを再スタートさせない。
export function usePageRevealCheck() {
  const overlayRef = useContext(PageTransitionOverlayContext)
  if (!overlayRef) {
    throw new Error("usePageRevealCheck must be used within PageTransitionProvider")
  }

  return useCallback((target: HTMLElement) => {
    const overlay = overlayRef.current
    if (!overlay) return false
    const phase = overlay.dataset.pageTransitionPhase
    if (phase === "idle") return true
    if (phase !== "intro-revealing" && phase !== "revealing") return false

    const targetLeft = Math.max(0, target.getBoundingClientRect().left)
    const covers = overlay.querySelectorAll<HTMLElement>("[data-page-cover]")
    return covers.length > 0 && [...covers].every((cover) => {
      const bounds = cover.getBoundingClientRect()
      return bounds.width === 0 || bounds.left > targetLeft
    })
  }, [overlayRef])
}

export default function PageTransitionProvider({ children }: { children: ReactNode }) {
  const transition = usePageTransitionController()
  const overlayRef = useRef<HTMLDivElement>(null)
  const { phase, handleRevealEnd } = transition

  // Heroがカバーの退場途中から再生されるため、その間のReduced Motion変更にも対応する。
  // CSSアニメーションが無効になるとanimationendが届かないので、退場をここで完了させる。
  useEffect(() => {
    if (phase !== "intro-revealing" && phase !== "revealing") return
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)")
    const finishReveal = () => {
      if (motion.matches) handleRevealEnd()
    }
    finishReveal()
    motion.addEventListener("change", finishReveal)
    return () => motion.removeEventListener("change", finishReveal)
  }, [phase, handleRevealEnd])

  return (
    <PageTransitionContext value={transition.navigate}>
      <PageTransitionPhaseContext value={phase}>
        <PageTransitionOverlayContext value={overlayRef}>
          {children}
          <PageTransitionOverlay
            overlayRef={overlayRef}
            phase={transition.phase}
            onCoverEnd={transition.handleCoverEnd}
            onRevealEnd={transition.handleRevealEnd}
          />
        </PageTransitionOverlayContext>
      </PageTransitionPhaseContext>
    </PageTransitionContext>
  )
}
