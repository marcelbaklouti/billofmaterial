import { describe, expect, it } from "vitest"

import { scoreFromVector } from "../src/cvss.js"
import { classifyLicense, isSpdxExpression } from "../src/license.js"
import { changeBetween } from "../src/remediation.js"
import { majorsBehind } from "../src/risk.js"

describe("CVSS v3 base score", () => {
  it.each([
    ["CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H", 9.8],
    ["CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H", 10],
    ["CVSS:3.1/AV:N/AC:L/PR:H/UI:N/S:U/C:H/I:H/A:H", 7.2],
    ["CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:L", 5.3],
    ["CVSS:3.0/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N", 6.1],
    ["CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:N", 0],
    ["CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N", null],
    ["CVSS:3.1/AV:N", null],
  ])("scores %s", (vector, expected) => {
    expect(scoreFromVector(vector)).toBe(expected)
  })
})

describe("license classification", () => {
  it.each([
    ["MIT", "permissive"],
    ["Apache 2.0", "permissive"],
    ["GPL-3.0-only", "strong-copyleft"],
    ["GPL-3.0-or-later", "strong-copyleft"],
    ["AGPL-3.0", "network-copyleft"],
    ["LGPL-2.1+", "weak-copyleft"],
    ["(MIT OR GPL-3.0)", "permissive"],
    ["MIT AND GPL-2.0-only", "strong-copyleft"],
    ["GPL-2.0-only WITH Classpath-exception-2.0", "weak-copyleft"],
    ["(MIT AND (AGPL-3.0 OR Apache-2.0))", "permissive"],
    ["UNLICENSED", "restricted"],
    ["BUSL-1.1", "restricted"],
    ["SEE LICENSE IN LICENSE.md", "unknown"],
    [null, "unknown"],
  ])("classifies %s", (expression, category) => {
    expect(classifyLicense(expression).category).toBe(category)
  })

  it("only accepts valid SPDX expressions", () => {
    expect(isSpdxExpression("(MIT OR Apache-2.0)")).toBe(true)
    expect(isSpdxExpression("GPL-2.0-only WITH Classpath-exception-2.0")).toBe(
      true,
    )
    expect(isSpdxExpression("SEE LICENSE IN LICENSE")).toBe(false)
    expect(isSpdxExpression("UNLICENSED")).toBe(false)
    expect(isSpdxExpression("(MIT")).toBe(false)
  })
})

describe("version distance", () => {
  it("treats minor changes below 1.0 as breaking", () => {
    expect(changeBetween("0.1.0", "0.2.0")).toBe("major")
    expect(changeBetween("0.1.0", "0.1.1")).toBe("patch")
    expect(changeBetween("1.1.0", "1.2.0")).toBe("minor")
    expect(changeBetween("1.1.0", "2.0.0")).toBe("major")
  })

  it("counts major versions behind", () => {
    expect(majorsBehind("4.17.1", "5.1.0")).toBe(1)
    expect(majorsBehind("5.1.0", "4.17.1")).toBe(0)
    expect(majorsBehind("4.17.1", null)).toBe(0)
  })
})
