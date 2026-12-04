"use client"

import Link from "next/link"
import { memo, useLayoutEffect, type AnimationEvent, type MouseEvent, type RefObject } from "react"
import TypewriterText from "@/components/primitives/TypewriterText"
import { MENU_CHARACTER_DELAY_MS } from "@/const/animation"
import { EXTERNAL_MENU, MENU } from "@/const/menu"
import { recordScrollDiagnostic } from "@/lib/scrollDiagnostics"
import style from "@/styles/feature/Header.module.scss"

const menuItems = Object.values(MENU)
const externalMenuItems = Object.values(EXTERNAL_MENU)
export type MenuPhase = "closed" | "background" | "terminal" | "typing" | "ready"

type HeaderMenuProps = {
  phase: MenuPhase; pathname: string; hoveredHref: string | null
  menuRef: RefObject<HTMLElement | null>; memoizeClosed: boolean; scopedInert: boolean
  onBackdropClick: (event: MouseEvent<HTMLElement>) => void
  onBackgroundEnd: (event: AnimationEvent<HTMLElement>) => void
  onTerminalEnd: (event: AnimationEvent<HTMLDivElement>) => void
  onTypeEnd: (href: string) => void
  onHover: (href: string | null) => void
  onClose: (restoreFocus?: boolean) => void
}

function HeaderMenu({ phase, pathname, hoveredHref, menuRef, scopedInert,
  onBackdropClick, onBackgroundEnd, onTerminalEnd, onTypeEnd, onHover, onClose }: HeaderMenuProps) {
  const isMenuOpen = phase !== "closed"
  const isTerminalVisible = phase === "terminal" || phase === "typing" || phase === "ready"
  const isTypingVisible = phase === "typing" || phase === "ready"
  const isMenuInteractive = phase === "ready"

  useLayoutEffect(() => {
    recordScrollDiagnostic("header-menu", "commit", { phase })
  })

  return (
    <nav ref={menuRef} id="main-menu" data-menu-phase={phase}
      inert={scopedInert ? !isMenuOpen : undefined}
      className={`${style.menu} ${isMenuOpen ? style.menu_open : ""} ${phase === "background" ? style.menu_background : ""}`}
      aria-label="メインメニュー" onClick={onBackdropClick} onAnimationEnd={onBackgroundEnd}>
      <div className={`${style.terminal_panel} ${isTerminalVisible ? style.terminal_panel_visible : ""} ${phase === "terminal" ? style.terminal_panel_drop : ""}`}
        onAnimationEnd={onTerminalEnd}>
        <div className={style.terminal_header} aria-hidden="true">
          <span>NAVIGATION TERMINAL</span><span>SESSION ACTIVE</span>
        </div>
        <ul className={style.menu_list}>
          {menuItems.map((item) => {
            const isCurrent = item.href === "/" ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`)
            return <li key={item.href}>
              <Link href={item.href} className={`${style.menu_link} ${isCurrent ? style.menu_link_current : ""}`}
                aria-current={isCurrent ? "page" : undefined} aria-disabled={isMenuOpen && !isMenuInteractive}
                tabIndex={isMenuOpen && !isMenuInteractive ? -1 : undefined}
                onMouseEnter={() => onHover(item.href)} onMouseLeave={() => onHover(null)}
                onClick={(event) => {
                  if (isMenuOpen && !isMenuInteractive) { event.preventDefault(); return }
                  if (isMenuOpen) onClose(true)
                }}>
                <span className={`${style.menu_prompt} ${isTypingVisible ? style.menu_prompt_visible : ""}`} aria-hidden="true">&gt;</span>
                <span className={style.menu_text}>
                  <span className={style.menu_label}>
                    <TypewriterText text={item.label} isVisible={isTypingVisible} animationDelay={MENU_CHARACTER_DELAY_MS}
                      displayCursor={phase === "typing" || (isMenuInteractive && hoveredHref === item.href)}
                      onAnimationEnd={() => onTypeEnd(item.href)} />
                  </span>
                  {item.subLabel && <span className={`${style.menu_sublabel} ${isMenuInteractive ? style.menu_sublabel_visible : ""}`}>{item.subLabel}</span>}
                </span>
              </Link>
            </li>
          })}
        </ul>
        <div className={`${style.external_menu} ${isMenuInteractive ? style.external_menu_visible : ""}`} aria-hidden={!isMenuInteractive}>
          <p className={style.external_menu_title}>EXTERNAL CHANNELS</p>
          <ul className={style.external_menu_list}>
            {externalMenuItems.map((item) => <li key={item.href}>
              <a href={item.href} className={style.external_menu_link} target="_blank" rel="noopener noreferrer"
                aria-label={`${item.label}を新しいタブで開く`} tabIndex={isMenuInteractive ? undefined : -1}>
                <span className={style.external_menu_prompt} aria-hidden="true">&gt;</span>
                <span>{item.label}</span><span className={style.external_menu_arrow} aria-hidden="true">↗</span>
              </a>
            </li>)}
          </ul>
        </div>
      </div>
    </nav>
  )
}

// 全条件で同じコンポーネント/DOMを使い、Bの「閉じた状態」だけ更新を省く。
export default memo(HeaderMenu, (previous, next) => {
  if (!previous.memoizeClosed || !next.memoizeClosed || previous.phase !== "closed" || next.phase !== "closed") return false
  return (Object.keys(next) as (keyof HeaderMenuProps)[]).every((key) => Object.is(previous[key], next[key]))
})
