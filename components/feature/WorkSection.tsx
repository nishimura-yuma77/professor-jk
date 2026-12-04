"use client"

import { Children, useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import SectionContainer from "@/components/primitives/SectionContainer"
import SectionTitle from "@/components/primitives/SectionTitle"
import ArchiveLink from "@/components/ui/ArchiveLink"
import useIntersectionObserver from "@/hooks/useIntersectionObserver"
import { playNativeVisual } from "@/lib/animationFrame"
import { SECTION_TITLE_CHARACTER_DELAY_MS } from "@/const/animation"
import { enterRevealCallback, enterRevealEffect, recordScrollDiagnostic, resetRevealDiagnostics } from "@/lib/scrollDiagnostics"
import { getScrollComparison } from "@/lib/scrollComparison"
import useScrollComparison from "@/hooks/useScrollComparison"
import style from "@/styles/feature/WorkSection.module.scss"

const TITLE = "001_WORKS"
const TITLE_DURATION = (Array.from(TITLE).length - 1) * SECTION_TITLE_CHARACTER_DELAY_MS

export default function WorkSection({ children }: { children: ReactNode }) {
  const comparison = useScrollComparison()
  const directStopRef = useRef<(() => void) | null>(null)
  const directlyRevealedRef = useRef(false)
  const onContentEnter = useCallback((content: HTMLDivElement) => {
    if (!getScrollComparison().directStart || directlyRevealedRef.current || !content.isConnected) return
    directlyRevealedRef.current = true
    const attemptId = enterRevealCallback("works", true)
    content.style.visibility = "visible"
    content.style.opacity = "0.001"
    content.style.transform = "translateY(0.75rem)"
    content.inert = false
    directStopRef.current = playNativeVisual(content,
      { opacity: 0.001, transform: "translateY(0.75rem)" },
      { opacity: 1, transform: "translateY(0)" }, 400, () => {}, attemptId)
  }, [])
  const { ref, isVisible } = useIntersectionObserver<HTMLDivElement>({ once: true, threshold: 0.1, diagnosticLabel: "works-section" })
  const { ref: contentRef, isVisible: isContentInView } = useIntersectionObserver<HTMLDivElement>({ once: true, threshold: 0.1, diagnosticLabel: "works-content", onEnter: onContentEnter })
  const [isContentVisible, setIsContentVisible] = useState(false)
  const [isTitleDeadlinePassed, setIsTitleDeadlinePassed] = useState(false)
  const shouldReveal = (comparison.directStart || isContentVisible || isTitleDeadlinePassed) && isContentInView
  const recordCount = String(Children.count(children)).padStart(2, "0")

  useLayoutEffect(() => {
    if (!isVisible) { resetRevealDiagnostics("works"); return }
    if (getScrollComparison().directStart) return
    const content = contentRef.current
    if (!content) return
    // 見出し中に開始姿勢を置く。フレームが疎な環境で二重rAF待ちを追加しない。
    content.style.visibility = "visible"
    content.style.opacity = "0.001"
    content.style.transform = "translateY(0.75rem)"
  }, [isVisible, contentRef])

  useLayoutEffect(() => {
    if (!isVisible || getScrollComparison().directStart) return
    const duration = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : TITLE_DURATION
    recordScrollDiagnostic("works-title", "deadline-scheduled", { duration })
    const timer = window.setTimeout(() => {
      recordScrollDiagnostic("works-title", "deadline-passed")
      setIsTitleDeadlinePassed(true)
    }, duration)
    return () => window.clearTimeout(timer)
  }, [isVisible])

  useLayoutEffect(() => {
    recordScrollDiagnostic("works", "state", { sectionInView: isVisible, contentInView: isContentInView,
      titleComplete: isContentVisible, titleDeadlinePassed: isTitleDeadlinePassed, shouldReveal })
  }, [isVisible, isContentInView, isContentVisible, isTitleDeadlinePassed, shouldReveal])

  useLayoutEffect(() => {
    if (!shouldReveal || getScrollComparison().directStart) return
    const attemptId = enterRevealEffect("works", true)
    const content = contentRef.current
    if (!content) return
    return playNativeVisual(content,
      { opacity: 0.001, transform: "translateY(0.75rem)" },
      { opacity: 1, transform: "translateY(0)" }, 400, () => {}, attemptId)
  }, [shouldReveal, contentRef])

  useLayoutEffect(() => () => {
    directStopRef.current?.()
    directStopRef.current = null
    directlyRevealedRef.current = false
  }, [])

  return (
    <SectionContainer ref={ref} className={style.container}>
      <SectionTitle
        title={TITLE}
        timing="elapsed"
        isVisible={isVisible}
        onAnimationEnd={() => {
          recordScrollDiagnostic("works-title", "complete-callback")
          setIsContentVisible(true)
        }}
      />
      <div
        ref={contentRef}
        data-scroll-diagnostic="works"
        data-start-mode={comparison.directStart ? "direct" : "effect"}
        className={`${style.content} ${shouldReveal ? style.content_visible : ""}`}
        inert={!shouldReveal}
      >
        <div className={style.record_console}>
          <div className={style.console_header} aria-hidden="true">
            <span>FIELD WORK ARCHIVE</span>
            <span>{recordCount} RECORDS</span>
          </div>
          <div className={style.cards}>{children}</div>
        </div>
        <ArchiveLink
          href="/works"
          kicker="WORK ARCHIVE"
          label="実務記録一覧を見る"
          className={style.archive_link}
        />
      </div>
    </SectionContainer>
  )
}
