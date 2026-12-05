import type { ComponentPropsWithoutRef } from "react"
import style from "@/styles/ui/PageBackground.module.scss"
import { ScrollIsolationRegion } from "@/components/feature/ScrollIsolation"

type PageBackgroundProps = ComponentPropsWithoutRef<"main">

export default function PageBackground({
  children,
  className,
  ...props
}: PageBackgroundProps) {
  return (
    <main
      className={`${style.background} ${className ?? ""}`}
      {...props}
    >
      <ScrollIsolationRegion name="decoration"><div className={style.glow} aria-hidden="true" /></ScrollIsolationRegion>
      {children}
    </main>
  )
}
