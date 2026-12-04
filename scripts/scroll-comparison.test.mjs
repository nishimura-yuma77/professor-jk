import assert from "node:assert/strict"
import test from "node:test"
import { parseScrollComparison } from "../lib/scrollComparison.ts"

test("比較条件は診断URLでだけ有効になり、通常URLと不正な条件はAになる", () => {
  assert.equal(parseScrollComparison("").enabled, false)
  assert.equal(parseScrollComparison("?scroll-case=D").analyticsEnabled, true)
  assert.equal(parseScrollComparison("?scroll-case=E").directStart, false)
  assert.equal(parseScrollComparison("?scroll-debug=1").caseId, "A")
  assert.equal(parseScrollComparison("?scroll-debug=1&scroll-case=unknown").caseId, "A")
})

test("A〜Dの因子を保ち、Eは直接起動だけを有効にする", () => {
  const cases = Object.fromEntries(["A", "B", "C", "D"].map(id => [id, parseScrollComparison(`?scroll-debug=1&scroll-case=${id}`)]))
  const factors = ({ memoizeClosedMenu, scopedInert, analyticsEnabled }) => ({ memoizeClosedMenu, scopedInert, analyticsEnabled })
  assert.deepEqual(factors(cases.A), { memoizeClosedMenu: false, scopedInert: false, analyticsEnabled: true })
  assert.deepEqual(factors(cases.B), { memoizeClosedMenu: true, scopedInert: false, analyticsEnabled: true })
  assert.deepEqual(factors(cases.C), { memoizeClosedMenu: false, scopedInert: true, analyticsEnabled: true })
  assert.deepEqual(factors(cases.D), { memoizeClosedMenu: false, scopedInert: false, analyticsEnabled: false })
  assert(Object.values(cases).every(value => !value.directStart))
  const direct = parseScrollComparison("?scroll-debug=1&scroll-case=E")
  assert.equal(direct.caseId, "E")
  assert.equal(direct.directStart, true)
  assert.deepEqual(factors(direct), factors(cases.A))
})
