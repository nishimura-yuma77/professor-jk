import assert from "node:assert/strict"
import test from "node:test"
import { geometryDelta, retainedRegions, writeScrollIsolation, readScrollIsolation } from "../lib/scrollIsolation.ts"
import { parseScrollComparison } from "../lib/scrollComparison.ts"

const geometry = { width: 390, height: 739, scrollY: 0, documentHeight: 3300, worksTop: 739, worksHeight: 616,
  contentTop: 843, contentWidth: 350, heroHeight: 739, lowerHeight: 1700, footerHeight: 245 }

test("構成比較は診断Eでだけ有効で、通常/A〜Dに混ぜない", () => {
  assert.equal(parseScrollComparison("?scroll-isolation=minimal").isolation, "off")
  assert.equal(parseScrollComparison("?scroll-debug=1&scroll-case=C&scroll-isolation=minimal").isolation, "off")
  assert.equal(parseScrollComparison("?scroll-debug=1&scroll-case=E&scroll-isolation=full").isolation, "full")
  assert.equal(parseScrollComparison("?scroll-debug=1&scroll-case=E&scroll-isolation=minimal").isolation, "minimal")
})

test("最小版と上部/下部群を対称に取り外せる", () => {
  assert.deepEqual(retainedRegions("full"), { hero: true, lower: true, footer: true, decoration: true })
  assert.deepEqual(retainedRegions("minimal"), { hero: false, lower: false, footer: false, decoration: false })
  assert.deepEqual(retainedRegions("upper"), { hero: true, lower: false, footer: false, decoration: true })
  assert.deepEqual(retainedRegions("lower"), { hero: false, lower: true, footer: true, decoration: false })
  assert.deepEqual(retainedRegions("plain"), retainedRegions("minimal"))
  for (const mode of ["no-filter", "no-svg", "no-background", "no-clip"]) assert.deepEqual(retainedRegions(mode), retainedRegions("minimal"))
  assert.deepEqual(retainedRegions("full-no-filter"), retainedRegions("full"))
  assert.deepEqual(retainedRegions("full-paint-lite"), retainedRegions("full"))
})

test("WORKS位置とページ寸法のどのずれも比較誤差へ反映する", () => {
  assert.equal(geometryDelta(geometry, { ...geometry }), 0)
  assert.equal(geometryDelta(geometry, { ...geometry, contentTop: 845 }), 2)
  assert.equal(geometryDelta(geometry, { ...geometry, documentHeight: 3305 }), 5)
  assert.equal(geometryDelta(geometry, { ...geometry, heroHeight: 738.5 }), 0.5)
})

test("報告した寸法を後から変更できないようにスナップショットを複製する", () => {
  writeScrollIsolation({ mode: "minimal", status: "ready", before: geometry, after: { ...geometry }, maxDelta: 0 })
  const snapshot = readScrollIsolation()
  snapshot.before.contentTop = 0
  assert.equal(readScrollIsolation().before.contentTop, 843)
  writeScrollIsolation({ mode: "off", status: "idle" })
})
