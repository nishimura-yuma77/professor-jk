"use client"

import SectionContainer from "@/components/primitives/SectionContainer";
import style from "@/styles/feature/HeroSection.module.scss"
import TachieImage from "@/components/ui/TachieImage";
import useIntersectionObserver from "@/hooks/useIntersectionObserver";
import TypewriterText from "@/components/primitives/TypewriterText";
import { useEffect, useRef, useState } from "react";
import { PROFILE_FLAVOR_TEXT } from "@/const/profile"
import { usePageTransitionReady } from "@/components/providers/PageTransitionProvider"
import useRevealReady from "@/hooks/useRevealReady"

const TRANSFER_TEXT = "START TRANSFER PROTOCOL..."

const HERO_PHASE_DURATION = {
  observer: 350,
  protocol: 650,
  transferring: 700,
  posing: 220
} as const

const HERO_PHASE_INTERVAL = {
  observerToProtocol: 150,
  protocolToTerminalClosing: 160,
  transferringToPosing: 140,
  posingToCompleted: 80
} as const

// 名前→端末→観測→転送の順序を、各演出の完了イベントで進める。
type HeroPhase = "wordmark" | "terminal-opening" | "observer" | "protocol"
  | "terminal-closing" | "transferring" | "posing" | "completed"
type ContentPhase = "headline" | "description"

const getCharacterDelay = (text: string, duration: number) => (
  duration / Math.max(text.length - 1, 1)
)

export default function HeroSection() {
  const isPageTransitionReady = usePageTransitionReady()
  const {
    ref,
    isVisible
  } = useIntersectionObserver<HTMLDivElement>({ once: true, threshold: 0.1 })
  const [phase, setPhase] = useState<HeroPhase>("wordmark")
  const [contentPhase, setContentPhase] = useState<ContentPhase>("headline")
  const transitionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const canStartEncounter = isVisible && isPageTransitionReady
  const isWordmarkReady = useRevealReady(canStartEncounter)
  const isHeadlineVisible = phase === "completed"
  const isDescriptionVisible = isHeadlineVisible && contentPhase !== "headline"
  const isConsoleVisible = ["terminal-opening", "observer", "protocol", "terminal-closing"].includes(phase)
  const isDetectionVisible = ["observer", "protocol", "terminal-closing"].includes(phase)
  const isProtocolVisible = phase === "protocol" || phase === "terminal-closing"
  const characterPhase = phase === "transferring" || phase === "posing" || phase === "completed"
    ? phase
    : "observer"

  useEffect(() => {
    return () => {
      if (transitionTimerRef.current !== null) {
        clearTimeout(transitionTimerRef.current)
      }
    }
  }, [])

  // 検知ログを読める短い間だけ待ってから、転送プロトコルの文字送りを始める。
  useEffect(() => {
    if (!canStartEncounter || phase !== "observer") return

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches
    const observerTimer = setTimeout(() => {
      setPhase((currentPhase) => (
        currentPhase === "observer" ? "protocol" : currentPhase
      ))
    }, prefersReducedMotion
      ? 0
      : HERO_PHASE_DURATION.observer + HERO_PHASE_INTERVAL.observerToProtocol
    )

    return () => {
      clearTimeout(observerTimer)
    }
  }, [canStartEncounter, phase])

  const schedulePhaseTransition = (
    from: HeroPhase,
    to: HeroPhase,
    interval: number
  ) => {
    if (transitionTimerRef.current !== null) {
      clearTimeout(transitionTimerRef.current)
    }

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches

    transitionTimerRef.current = setTimeout(() => {
      setPhase((currentPhase) => currentPhase === from ? to : currentPhase)
      transitionTimerRef.current = null
    }, prefersReducedMotion ? 0 : interval)
  }

  return (
    <SectionContainer
      ref={ref}
      className={style.hero_container}
      sectionClassName={style.hero_section}
    >
      <div className={style.profile_content} data-phase={phase}>
        <div className={style.key_visual}>
          <div
            className={`${style.wordmark} ${isWordmarkReady ? style.wordmark_visible : ""}`}
            aria-hidden="true"
            onAnimationEnd={(event) => {
              if (event.target !== event.currentTarget || event.pseudoElement) return
              setPhase((current) => current === "wordmark" ? "terminal-opening" : current)
            }}
          >
            <span>J.</span>
            <span>K.</span>
          </div>
          <div
            className={`${style.transfer_console} ${
              isConsoleVisible ? style.console_visible : ""
            } ${phase === "terminal-opening" ? style.console_opening : ""} ${
              phase === "terminal-closing" ? style.console_closing : ""
            }`}
            aria-hidden="true"
            onAnimationEnd={(event) => {
              if (event.target !== event.currentTarget || event.pseudoElement) return
              setPhase((current) => {
                if (current === "terminal-opening") return "observer"
                if (current === "terminal-closing") return "transferring"
                return current
              })
            }}
          >
            <p className={style.terminal_heading}>TRANSFER / 000</p>
            <p className={`${style.detection_text} ${isDetectionVisible ? style.detection_visible : ""}`}>
              <span className={style.prompt_symbol}>{">"}</span>
              <span>OBSERVER DETECTED</span>
            </p>
            <p className={`${style.transfer_text} ${
              isProtocolVisible ? style.transfer_text_visible : ""
            }`}>
              <span className={style.prompt_symbol}>{">"}</span>
              <TypewriterText
                text={TRANSFER_TEXT}
                isVisible={isProtocolVisible}
                animationDelay={getCharacterDelay(
                  TRANSFER_TEXT,
                  HERO_PHASE_DURATION.protocol
                )}
                displayCursor={true}
                onAnimationEnd={() => {
                  schedulePhaseTransition(
                    "protocol",
                    "terminal-closing",
                    HERO_PHASE_INTERVAL.protocolToTerminalClosing
                  )
                }}
              />
            </p>
          </div>
          <div className={style.tachie_area}>
            <TachieImage
              phase={characterPhase}
              transferDuration={HERO_PHASE_DURATION.transferring}
              poseDuration={HERO_PHASE_DURATION.posing}
              onTransferEnd={() => {
                schedulePhaseTransition(
                  "transferring",
                  "posing",
                  HERO_PHASE_INTERVAL.transferringToPosing
                )
              }}
              onPoseEnd={() => {
                schedulePhaseTransition(
                  "posing",
                  "completed",
                  HERO_PHASE_INTERVAL.posingToCompleted
                )
              }}
            />
          </div>
        </div>
        <div className={style.profile_copy} inert={phase !== "completed"}>
          <div className={`${style.identity_header} ${
            isHeadlineVisible ? style.identity_visible : ""
          }`}>
            <p className={style.chara_title}>WEB ENGINEER / CREATOR</p>
          </div>
          <div className={style.message_area}>
            <h1
              className={`${style.headline} ${isHeadlineVisible ? style.slide_in : ""}`}
              onAnimationEnd={(event) => {
                if (event.target !== event.currentTarget || event.pseudoElement) return
                setContentPhase((current) => current === "headline" ? "description" : current)
              }}
            >
              <span className={style.visually_hidden}>J.K.教授の開発ラボ。 </span>
              <span>挑戦を、</span>
              <span><em>設計で拡張する。</em></span>
            </h1>
            <div
              className={`${style.description_area} ${isDescriptionVisible ? style.slide_in : ""}`}
            >
              <p className={style.flavor_text}>{PROFILE_FLAVOR_TEXT}</p>
            </div>
          </div>
        </div>
      </div>
    </SectionContainer>
  )
}
