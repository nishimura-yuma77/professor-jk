"use client"

import { Children, useState, type ReactNode } from "react"
import SectionContainer from "@/components/primitives/SectionContainer"
import SectionTitle from "@/components/primitives/SectionTitle"
import ArchiveLink from "@/components/ui/ArchiveLink"
import useIntersectionObserver from "@/hooks/useIntersectionObserver"
import useRevealReady from "@/hooks/useRevealReady"
import style from "@/styles/feature/WorkSection.module.scss"

export default function WorkSection({ children }: { children: ReactNode }) {
  const { ref, isVisible } = useIntersectionObserver<HTMLDivElement>({ once: true, threshold: 0.1 })
  const { ref: contentRef, isVisible: isContentInView } = useIntersectionObserver<HTMLDivElement>({ once: true, threshold: 0.1 })
  const [isContentVisible, setIsContentVisible] = useState(false)
  const shouldReveal = isContentVisible && isContentInView
  const isRevealReady = useRevealReady(shouldReveal)
  const recordCount = String(Children.count(children)).padStart(2, "0")

  return (
    <SectionContainer ref={ref} className={style.container}>
      <SectionTitle
        title="001_WORKS"
        isVisible={isVisible}
        onAnimationEnd={() => setIsContentVisible(true)}
      />
      <div
        ref={contentRef}
        className={`${style.content} ${isRevealReady ? style.content_visible : shouldReveal ? style.content_prepared : ""}`}
        inert={!isRevealReady}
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
