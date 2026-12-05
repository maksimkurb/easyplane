import { describe, expect, it } from "vitest"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import "@/i18n"
import { AccessMatrix } from "@/components/access/access-matrix"
import type { AccessRule } from "@/lib/access-policy"
import { DOCUMENT, SUBJECTS } from "./access-fixtures"

const RULE: AccessRule = {
  name: "",
  enabled: true,
  action: "allow",
  from: ["tag:home"],
  to: ["tag:eu"],
  protocol: "any",
  ports: [],
  sourcePorts: [],
  stateful: true,
}

function renderMatrix(rules: AccessRule[] = [RULE]) {
  return render(
    <AccessMatrix chains={DOCUMENT.chains} rules={rules} subjects={SUBJECTS} />
  )
}

describe("AccessMatrix view", () => {
  it("shows a tag-only matrix without summaries or a legend", async () => {
    const user = userEvent.setup({ document })
    renderMatrix()
    await user.click(screen.getByRole("button", { name: "Who can reach whom" }))

    expect(screen.queryByText("home can reach eu")).toBeNull()
    expect(screen.queryByText("Denied")).toBeNull()
    const table = screen.getByRole("table")
    expect(within(table).queryByText("Admins")).not.toBeInTheDocument()
    expect(
      within(table).getByRole("columnheader", { name: "home" })
    ).toBeInTheDocument()
  })

  it("puts user groups behind their own switch", async () => {
    const user = userEvent.setup({ document })
    renderMatrix()
    await user.click(screen.getByRole("button", { name: "Who can reach whom" }))
    await user.click(screen.getByRole("radio", { name: "User groups" }))

    const table = screen.getByRole("table")
    expect(
      within(table).getByRole("columnheader", { name: "Admins" })
    ).toBeInTheDocument()
    expect(
      within(table).queryByRole("columnheader", { name: "home" })
    ).not.toBeInTheDocument()
  })

  it("explains a partly allowed pair with neutral wording", async () => {
    const user = userEvent.setup({ document })
    // First match wins: the deny for one device of the tag comes first.
    renderMatrix([
      {
        ...RULE,
        action: "deny",
        from: ["device:nas-01"],
        to: ["tag:eu"],
      },
      RULE,
    ])
    await user.click(screen.getByRole("button", { name: "Who can reach whom" }))

    // The cell says it in a word and keeps the full description accessible.
    expect(within(screen.getByRole("table")).getByText("some")).toBeInTheDocument()
    expect(
      screen.getByRole("cell", { name: /: Partly\./ })
    ).toBeInTheDocument()
  })
})
