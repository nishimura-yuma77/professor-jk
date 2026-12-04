"use client"

import SectionContainer from "@/components/primitives/SectionContainer"
import style from "@/styles/feature/HeroSection.module.scss"
import TachieImage from "@/components/ui/TachieImage"
import useIntersectionObserver from "@/hooks/useIntersectionObserver"
import TypewriterText from "@/components/primitives/TypewriterText"
import { PROFILE_FLAVOR_TEXT } from "@/const/profile"
import { usePageTransitionPhase } from "@/components/providers/PageTransitionProvider"
import useHeroSequence, { HERO_MOTION } from "@/hooks/useHeroSequence"

const TRANSFER_TEXT = "START TRANSFER PROTOCOL..."
const ignoreNativeCompletion = () => {}

export default function HeroSection() {
  const pageTransitionPhase = usePageTransitionPhase()
  const { ref, isVisible } = useIntersectionObserver<HTMLDivElement>({ once: true, threshold: 0.1 })
  // 退場中のページでは止める。入場時はカバーが開く前から描画準備できるようにする。
  const enabled = isVisible && pageTransitionPhase !== "covering" && pageTransitionPhase !== "covered"
  const { phase, wordmarkRef, terminalRef, characterRef, identityRef, headlineRef, descriptionRef, completeProtocol } = useHeroSequence(enabled, pageTransitionPhase === "idle")
  const isHeadlineVisible = phase === "completed"
  const isConsoleVisible = ["terminal-opening", "observer", "protocol", "terminal-closing"].includes(phase)
  const isDetectionVisible = ["observer", "protocol", "terminal-closing"].includes(phase)
  const isProtocolVisible = phase === "protocol" || phase === "terminal-closing"
  const characterPhase = phase === "transferring" || phase === "posing" || phase === "completed" ? phase : "observer"

  return (
    <SectionContainer ref={ref} className={style.hero_container} sectionClassName={style.hero_section}>
      <div className={style.profile_content} data-phase={phase}>
        <div className={style.key_visual}>
          <div
            ref={wordmarkRef}
            className={`${style.wordmark} ${enabled ? style.wordmark_visible : ""}`}
            aria-hidden="true"
          >
            <span>J.</span>
            <span>K.</span>
          </div>
          <div
            ref={terminalRef}
            className={`${style.transfer_console} ${isConsoleVisible ? style.console_visible : ""}`}
            aria-hidden="true"
          >
            <p className={style.terminal_heading}>TRANSFER / 000</p>
            <p className={`${style.detection_text} ${isDetectionVisible ? style.detection_visible : ""}`}>
              <span className={style.prompt_symbol}>{">"}</span>
              <span>OBSERVER DETECTED</span>
            </p>
            <p className={`${style.transfer_text} ${isProtocolVisible ? style.transfer_text_visible : ""}`}>
              <span className={style.prompt_symbol}>{">"}</span>
              <TypewriterText
                text={TRANSFER_TEXT}
                isVisible={isProtocolVisible}
                animationDelay={HERO_MOTION.protocol / Math.max(Array.from(TRANSFER_TEXT).length - 1, 1)}
                displayCursor
                onAnimationEnd={completeProtocol}
              />
            </p>
          </div>
          <div ref={characterRef} className={style.tachie_area}>
            {/* 立ち絵も共有時計で進め、CSSの終了通知では段階を進めない。 */}
            <TachieImage
              phase={characterPhase}
              transferDuration={HERO_MOTION.transferring}
              poseDuration={HERO_MOTION.posing}
              onTransferEnd={ignoreNativeCompletion}
              onPoseEnd={ignoreNativeCompletion}
            />
          </div>
        </div>
        <div className={style.profile_copy} inert={!isHeadlineVisible}>
          <div ref={identityRef} className={`${style.identity_header} ${isHeadlineVisible ? style.identity_visible : ""}`}>
            <p className={style.chara_title}>WEB ENGINEER / CREATOR</p>
          </div>
          <div className={style.message_area}>
            <h1 ref={headlineRef} className={`${style.headline} ${isHeadlineVisible ? style.slide_in : ""}`}>
              <span className={style.visually_hidden}>J.K.教授の開発ラボ。 </span>
              <span>挑戦を、</span>
              <span><em>設計で拡張する。</em></span>
            </h1>
            <div ref={descriptionRef} className={`${style.description_area} ${isHeadlineVisible ? style.slide_in : ""}`}>
              <p className={style.flavor_text}>{PROFILE_FLAVOR_TEXT}</p>
            </div>
          </div>
        </div>
      </div>
    </SectionContainer>
  )
}
