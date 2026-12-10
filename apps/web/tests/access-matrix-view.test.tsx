import { describe, expect, it } from "vitest"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import "@/i18n"
import { AccessMatrix } from "@/components/access/access-matrix"
import type { AccessRule } from "@/lib/access-policy"
import { DOCUMENT, SUBJECTS } from "./access-fixtures"

const RULE: AccessRule = {
  name: "home to eu",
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
  it("stays open for a small network and names every cell in words", () => {
    renderMatrix()

    const table = screen.getByRole("table")
    expect(within(table).queryByText("Admins")).not.toBeInTheDocument()
    expect(
      within(table).getByRole("columnheader", { name: "home" })
    ).toBeInTheDocument()
    expect(within(table).getAllByText("All").length).toBeGreaterThan(0)
    expect(
      screen.queryByRole("button", { name: "Show matrix" })
    ).not.toBeInTheDocument()
  })

  it("puts user groups behind their own switch", async () => {
    const user = userEvent.setup({ document })
    renderMatrix()
    await user.click(screen.getByRole("radio", { name: "User groups" }))

    const table = screen.getByRole("table")
    expect(
      within(table).getByRole("columnheader", { name: "Admins" })
    ).toBeInTheDocument()
    expect(
      within(table).queryByRole("columnheader", { name: "home" })
    ).not.toBeInTheDocument()
  })

  it("explains a partly allowed pair with its rules and services", async () => {
    const user = userEvent.setup({ document })
    // First match wins: the deny for one device of the tag comes first.
    renderMatrix([
      {
        ...RULE,
        name: "deny nas",
        action: "deny",
        from: ["device:nas-01"],
        to: ["tag:eu"],
        protocol: "tcp",
        ports: ["22"],
      },
      RULE,
    ])

    const cell = screen.getByRole("button", { name: /^home → eu: Partly/ })
    expect(cell).toHaveTextContent("Partly")
    await user.click(cell)

    expect(screen.getByText("home → eu")).toBeInTheDocument()
    expect(screen.getByText(/deny nas blocks TCP 22/)).toBeInTheDocument()
    expect(screen.getByText(/home to eu allows any port/)).toBeInTheDocument()
  })

  it("lists every rule behind a pair limited to some protocols", async () => {
    const user = userEvent.setup({ document })
    renderMatrix([
      {
        ...RULE,
        name: "web",
        from: ["*"],
        to: ["tag:home"],
        protocol: "tcp",
        ports: ["22", "80"],
      },
      {
        ...RULE,
        name: "ping",
        from: ["*"],
        to: ["tag:home"],
        protocol: "icmp",
      },
    ])

    const cell = screen.getByRole("button", { name: /^home → home: Partly/ })
    await user.click(cell)

    expect(screen.getByText(/web allows TCP 22, 80/)).toBeInTheDocument()
    expect(screen.getByText(/ping allows ICMP/)).toBeInTheDocument()
  })

  it("collapses the table when the network has more than twelve tags and groups", () => {
    render(
      <AccessMatrix
        chains={DOCUMENT.chains}
        rules={[RULE]}
        subjects={{
          ...SUBJECTS,
          tags: Array.from({ length: 13 }, (_, index) => ({
            ...SUBJECTS.tags[0]!,
            id: `tag-${index}`,
            name: `tag-${index}`,
            subject: `tag:tag-${index}`,
            devices: [],
            deviceCount: 0,
          })),
          userGroups: [],
        }}
      />
    )

    expect(screen.queryByRole("table")).not.toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "Show matrix" })
    ).toBeInTheDocument()
  })
})
