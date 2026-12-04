"use client"

import { Children, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import SectionContainer from "@/components/primitives/SectionContainer"
import SectionTitle from "@/components/primitives/SectionTitle"
import ArchiveLink from "@/components/ui/ArchiveLink"
import useIntersectionObserver from "@/hooks/useIntersectionObserver"
import { prepareNativeVisual } from "@/lib/animationFrame"
import { recordScrollDiagnostic } from "@/lib/scrollDiagnostics"
import style from "@/styles/feature/WorkSection.module.scss"

export default function WorkSection({ children }: { children: ReactNode }) {
  const { ref, isVisible } = useIntersectionObserver<HTMLDivElement>({ once: true, threshold: 0.1, diagnosticLabel: "works-section" })
  const { ref: contentRef, isVisible: isContentInView } = useIntersectionObserver<HTMLDivElement>({ once: true, threshold: 0.1, diagnosticLabel: "works-content" })
  const [isContentVisible, setIsContentVisible] = useState(false)
  const shouldReveal = isContentVisible && isContentInView
  const preparedRef = useRef<ReturnType<typeof prepareNativeVisual> | null>(null)
  const recordCount = String(Children.count(children)).padStart(2, "0")

  useLayoutEffect(() => {
    const content = contentRef.current
    if (!isVisible || !content) return
    // 見出しの文字送り中に準備し、カードが画面内に入ってから通常再生する。
    // 準備中はほぼ不可視かつinertのままにし、完了条件の変更では再生し直さない。
    content.style.visibility = "visible"
    const prepared = prepareNativeVisual(content,
      { opacity: 0.001, transform: "translateY(0.75rem)" },
      { opacity: 1, transform: "translateY(0)" }, 400)
    preparedRef.current = prepared
    return () => {
      prepared.cancel()
      preparedRef.current = null
    }
  }, [isVisible, contentRef])

  useLayoutEffect(() => {
    recordScrollDiagnostic("works", "state", { sectionInView: isVisible, contentInView: isContentInView, titleComplete: isContentVisible, shouldReveal })
  }, [isVisible, isContentInView, isContentVisible, shouldReveal])

  useLayoutEffect(() => {
    if (shouldReveal) preparedRef.current?.play()
  }, [isVisible, shouldReveal])

  return (
    <SectionContainer ref={ref} className={style.container}>
      <SectionTitle
        title="001_WORKS"
        isVisible={isVisible}
        onAnimationEnd={() => {
          recordScrollDiagnostic("works-title", "complete-callback")
          setIsContentVisible(true)
        }}
      />
      <div
        ref={contentRef}
        data-scroll-diagnostic="works"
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
