"use client"

import { usePathname } from "next/navigation"
import {
  useEffect,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type AnimationEvent,
  type KeyboardEvent,
  type MouseEvent,
} from "react"
import style from "@/styles/feature/Header.module.scss"
import HeaderMenu, { type MenuPhase } from "@/components/feature/HeaderMenu"
import Logo from "@/components/ui/Logo"
import useBodyScrollLock from "@/hooks/useBodyScrollLock"
import useHeaderScrollVisibility from "@/hooks/useHeaderScrollVisibility"
import { playNativeVisual } from "@/lib/animationFrame"
import { enterRevealEffect, markRevealStage, recordScrollDiagnostic, resetRevealDiagnostics } from "@/lib/scrollDiagnostics"
import { MENU } from "@/const/menu"
import useScrollComparison from "@/hooks/useScrollComparison"
import { getScrollComparison } from "@/lib/scrollComparison"
import { createDirectHeaderVisibility } from "@/lib/directHeaderVisibility"

const menuItems = Object.values(MENU)

type HeaderProps = {
  revealOnScroll?: boolean
}

export default function Header({ revealOnScroll = false }: HeaderProps) {
  const pathname = usePathname()
  const comparison = useScrollComparison()
  const scopedInert = revealOnScroll && comparison.scopedInert
  const directStart = revealOnScroll && comparison.directStart
  const headerRef = useRef<HTMLElement>(null)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLElement>(null)
  const completedMenuItemsRef = useRef(new Set<string>())
  const focusRestoreFrameRef = useRef<number | null>(null)
  const directVisibilityRef = useRef<ReturnType<typeof createDirectHeaderVisibility> | null>(null)
  const [menuPhase, setMenuPhase] = useState<MenuPhase>("closed")
  const [hoveredMenuHref, setHoveredMenuHref] = useState<string | null>(null)
  const [hasHeaderFocus, setHasHeaderFocus] = useState(false)
  const [isRestoringFocus, setIsRestoringFocus] = useState(false)
  const isMenuOpen = menuPhase !== "closed"
  const isMenuInteractive = menuPhase === "ready"
  const isMenuAnimating = isMenuOpen && !isMenuInteractive
  const menuButtonLabel = menuPhase === "closed"
    ? "MENU"
    : isMenuInteractive
      ? "CLOSE"
      : "EXEC"

  useBodyScrollLock(isMenuOpen)
  const isScrollVisible = useHeaderScrollVisibility(revealOnScroll && !directStart, isMenuOpen)
  const isHeaderVisible = isScrollVisible || hasHeaderFocus || isRestoringFocus
  // Eのroot属性は初期値だけReactから出力し、その後はcontrollerが所有する。
  // メニュー等の再描画で古い表示値を再適用しないよう、Eのpropsは固定する。
  const reactVisible = !directStart && isHeaderVisible

  useLayoutEffect(() => {
    if (revealOnScroll) resetRevealDiagnostics("header")
  }, [revealOnScroll])

  useLayoutEffect(() => {
    if (!directStart) return
    const root = headerRef.current
    const bar = root?.querySelector<HTMLElement>(`.${style.inner}`)
    if (!root || !bar) return
    const controller = createDirectHeaderVisibility(root, bar, { visible: style.header_visible, hidden: style.header_hidden })
    directVisibilityRef.current = controller
    return () => {
      controller.dispose()
      directVisibilityRef.current = null
    }
  }, [directStart])

  useLayoutEffect(() => {
    directVisibilityRef.current?.setMenuOpen(isMenuOpen)
  }, [directStart, isMenuOpen])

  useLayoutEffect(() => {
    if (!revealOnScroll || getScrollComparison().directStart) return
    const attemptId = enterRevealEffect("header", isHeaderVisible)
    const inner = headerRef.current?.querySelector<HTMLElement>(`.${style.inner}`)
    if (!inner) return
    markRevealStage(attemptId, "styleReadStartedAt")
    const current = getComputedStyle(inner)
    const from = { opacity: current.opacity, transform: current.transform }
    const visibility = current.visibility
    markRevealStage(attemptId, "styleReadEndedAt")
    const to = { opacity: isHeaderVisible ? 1 : 0, transform: isHeaderVisible ? "translateY(0)" : "translateY(-100%)" }
    recordScrollDiagnostic("header", "state", { visible: isHeaderVisible, from, to, windowY: window.scrollY, visibility, attemptId })
    if (!isHeaderVisible && Number(from.opacity) === 0) {
      inner.style.opacity = "0"
      inner.style.transform = to.transform
      inner.style.visibility = "hidden"
      return
    }
    inner.style.visibility = "visible"
    // rAF自体が秒単位で遅れる環境では、追加の描画待ちを挟まない。
    // 反転時もcleanupが保存した現在の位置・不透明度から通常再生する。
    return playNativeVisual(inner, from, to, 300, () => {
      if (!isHeaderVisible) inner.style.visibility = "hidden"
    }, attemptId)
  }, [revealOnScroll, isHeaderVisible])

  useEffect(() => () => {
    if (focusRestoreFrameRef.current !== null) {
      cancelAnimationFrame(focusRestoreFrameRef.current)
    }
  }, [])

  const openMenu = () => {
    directVisibilityRef.current?.setMenuOpen(true)
    completedMenuItemsRef.current.clear()
    setHoveredMenuHref(null)
    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches
    setMenuPhase(prefersReducedMotion ? "ready" : "background")
  }

  const closeMenu = useCallback((restoreFocus = false) => {
    if (restoreFocus) directVisibilityRef.current?.holdFocusRestore(true)
    directVisibilityRef.current?.setMenuOpen(false)
    completedMenuItemsRef.current.clear()
    setHoveredMenuHref(null)
    setMenuPhase("closed")
    if (restoreFocus) {
      // navを閉じた瞬間のblurで、戻り先のヘッダーまでinertにしない。
      setIsRestoringFocus(true)
      focusRestoreFrameRef.current = requestAnimationFrame(() => {
        menuButtonRef.current?.focus()
        directVisibilityRef.current?.holdFocusRestore(false)
        setIsRestoringFocus(false)
        focusRestoreFrameRef.current = null
      })
    }
  }, [])

  const toggleMenu = () => {
    if (isMenuAnimating) return

    if (isMenuOpen) {
      closeMenu()
    } else {
      openMenu()
    }
  }

  const handleBackgroundAnimationEnd = useCallback((event: AnimationEvent<HTMLElement>) => {
    if (event.target === event.currentTarget && menuPhase === "background") {
      setMenuPhase("terminal")
    }
  }, [menuPhase])

  const handleTerminalAnimationEnd = useCallback((event: AnimationEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget && menuPhase === "terminal") {
      setMenuPhase("typing")
    }
  }, [menuPhase])

  const handleMenuItemTypeEnd = useCallback((href: string) => {
    if (menuPhase !== "typing") return

    completedMenuItemsRef.current.add(href)
    if (completedMenuItemsRef.current.size === menuItems.length) {
      setMenuPhase("ready")
      requestAnimationFrame(() => {
        menuRef.current?.querySelector<HTMLAnchorElement>("a")?.focus()
      })
    }
  }, [menuPhase])

  const handleHeaderKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!isMenuOpen) return

    if (event.key === "Escape") {
      event.preventDefault()
      closeMenu(true)
      return
    }

    if (event.key !== "Tab") return

    const menuLinks = Array.from(
      menuRef.current?.querySelectorAll<HTMLAnchorElement>(
        'a:not([tabindex="-1"])',
      ) ?? [],
    )
    const focusableElements: HTMLElement[] = [
      ...(menuButtonRef.current ? [menuButtonRef.current] : []),
      ...menuLinks,
    ]
    const currentIndex = focusableElements.indexOf(
      document.activeElement as HTMLElement,
    )

    if (event.shiftKey && currentIndex <= 0) {
      event.preventDefault()
      focusableElements.at(-1)?.focus()
    } else if (!event.shiftKey && currentIndex === focusableElements.length - 1) {
      event.preventDefault()
      focusableElements[0]?.focus()
    }
  }

  const handleMenuBackdropClick = useCallback((event: MouseEvent<HTMLElement>) => {
    if (event.target === event.currentTarget) closeMenu(true)
  }, [closeMenu])

  return (
    <header
      ref={headerRef}
      className={`${style.container} ${revealOnScroll ? style.scroll_header : ""} ${
        reactVisible ? style.header_visible : style.header_hidden
      }`}
      inert={scopedInert ? undefined : !reactVisible}
      data-visible={reactVisible}
      data-reveal-state={reactVisible ? "visible" : "hidden"}
      data-start-mode={directStart ? "direct" : "effect"}
      onKeyDown={handleHeaderKeyDown}
      onFocusCapture={directStart ? undefined : () => setHasHeaderFocus(true)}
      onBlurCapture={directStart ? undefined : (event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setHasHeaderFocus(false)
        }
      }}
    >
      <div className={style.inner} data-scroll-diagnostic="header" inert={scopedInert ? !isHeaderVisible : undefined}>
        <div className={style.logo_area}>
          <span className={style.bar} aria-hidden="true" />
          <Logo />
        </div>

        <button
          ref={menuButtonRef}
          type="button"
          className={`${style.menu_button} ${
            isMenuInteractive ? style.menu_button_active : ""
          } ${
            isMenuAnimating ? style.menu_button_busy : ""
          }`}
          aria-controls="main-menu"
          aria-expanded={isMenuOpen}
          aria-disabled={isMenuAnimating}
          onClick={toggleMenu}
        >
          <span className={style.visually_hidden}>
            {isMenuAnimating
              ? "メニューを展開しています"
              : isMenuOpen
                ? "メニューを閉じる"
                : "メニューを開く"}
          </span>
          <span className={style.menu_command} aria-hidden="true">
            <span className={style.menu_command_prompt}>
              {isMenuInteractive ? "×" : ">"}
            </span>
            <span>{menuButtonLabel}</span>
            <span className={style.menu_command_cursor} />
          </span>
        </button>
      </div>
      <HeaderMenu phase={menuPhase} pathname={pathname} hoveredHref={hoveredMenuHref} menuRef={menuRef}
        memoizeClosed={comparison.memoizeClosedMenu} scopedInert={scopedInert}
        onBackdropClick={handleMenuBackdropClick} onBackgroundEnd={handleBackgroundAnimationEnd}
        onTerminalEnd={handleTerminalAnimationEnd} onTypeEnd={handleMenuItemTypeEnd}
        onHover={setHoveredMenuHref} onClose={closeMenu} />
    </header>
  )
}
