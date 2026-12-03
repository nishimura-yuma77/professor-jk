"use client"

import { Children, useLayoutEffect, useState, type ReactNode } from "react"
import SectionContainer from "@/components/primitives/SectionContainer"
import SectionTitle from "@/components/primitives/SectionTitle"
import ArchiveLink from "@/components/ui/ArchiveLink"
import useIntersectionObserver from "@/hooks/useIntersectionObserver"
import { animateVisual } from "@/lib/animationFrame"
import style from "@/styles/feature/WorkSection.module.scss"

export default function WorkSection({ children }: { children: ReactNode }) {
  const { ref, isVisible } = useIntersectionObserver<HTMLDivElement>({ once: true, threshold: 0.1 })
  const { ref: contentRef, isVisible: isContentInView } = useIntersectionObserver<HTMLDivElement>({ once: true, threshold: 0.1 })
  const [isContentVisible, setIsContentVisible] = useState(false)
  const shouldReveal = isContentVisible && isContentInView
  const recordCount = String(Children.count(children)).padStart(2, "0")

  useLayoutEffect(() => {
    const content = contentRef.current
    if (!shouldReveal || !content) return
    return animateVisual(content,
      { opacity: 0, transform: "translateY(0.75rem)" },
      { opacity: 1, transform: "translateY(0)" }, 400)
  }, [shouldReveal, contentRef])

  return (
    <SectionContainer ref={ref} className={style.container}>
      <SectionTitle
        title="001_WORKS"
        isVisible={isVisible}
        onAnimationEnd={() => setIsContentVisible(true)}
      />
      <div
        ref={contentRef}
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
