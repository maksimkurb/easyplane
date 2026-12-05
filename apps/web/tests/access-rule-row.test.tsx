import { describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ComponentProps } from "react"

import "@/i18n"
import { RuleRow } from "@/components/access/rule-row"
import { SubjectChips } from "@/components/access/access-chips"
import { SUBJECTS } from "./access-fixtures"
import type { AccessRule } from "@/lib/access-policy"

const RULE: AccessRule = {
  name: "Block SSH to NAS",
  enabled: false,
  action: "deny",
  from: ["*"],
  to: ["device:nas-01"],
  protocol: "tcp",
  ports: ["22"],
  sourcePorts: [],
  stateful: true,
}

function row(overrides?: Partial<ComponentProps<typeof RuleRow>>) {
  return (
    <RuleRow
      busy={false}
      canEdit
      canMoveDown
      canMoveUp
      index={0}
      onDelete={vi.fn()}
      onDragStart={vi.fn()}
      onDrop={vi.fn()}
      onDuplicate={vi.fn()}
      onMove={vi.fn()}
      onOpen={vi.fn()}
      onToggle={vi.fn()}
      rule={RULE}
      subjects={SUBJECTS}
      {...overrides}
    />
  )
}

describe("RuleRow", () => {
  it("renders the name, sentence and disabled switch for a disabled rule", () => {
    render(row())
    expect(screen.getByText("Block SSH to NAS")).toBeInTheDocument()
    expect(screen.getByText("TCP 22")).toBeInTheDocument()
    expect(screen.getByRole("switch")).not.toBeChecked()
    // The old "Off" chip is gone: the row itself is marked as disabled.
    expect(screen.queryByText("Off")).not.toBeInTheDocument()
    expect(screen.getByTestId("rule-row-0")).toHaveAttribute(
      "data-disabled",
      "true"
    )
    expect(
      screen.getByRole("button", {
        name: /^Block SSH to NAS Deny Anyone nas-01 TCP 22 Off .*Edit rule 1/,
      })
    ).toBeInTheDocument()
  })

  it("keeps host addresses out of the line and folds the target overflow", () => {
    render(
      row({
        rule: {
          ...RULE,
          enabled: true,
          action: "allow",
          name: "Printers",
          from: ["tag:home"],
          to: ["host:printer", "tag:home", "tag:eu", "device:nas-01"],
        },
      })
    )
    const hostToken = screen.getByTitle("192.168.55.20")
    expect(hostToken).toHaveTextContent("printer")
    expect(hostToken).not.toHaveTextContent("192.168.55.20")
    expect(screen.getByText("+1 more")).toBeInTheDocument()
  })

  it("gives an unnamed rule a plain-language heading", () => {
    render(row({ rule: { ...RULE, name: undefined } }))
    expect(screen.getByText("Deny Anyone → nas-01, TCP 22")).toBeInTheDocument()
  })

  it("does not put a machine-made name in the heading", () => {
    render(row({ rule: { ...RULE, name: "Allow KZ -> router-max" } }))
    expect(screen.queryByText("Allow KZ -> router-max")).not.toBeInTheDocument()
    expect(screen.getByText("Deny Anyone → nas-01, TCP 22")).toBeInTheDocument()
  })

  it("hides editing controls for read-only roles", () => {
    render(row({ canEdit: false }))
    expect(screen.getByRole("switch")).toHaveAttribute("aria-disabled", "true")
    expect(
      screen.queryByRole("button", { name: "Actions for Block SSH to NAS" })
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: /Drag to reorder/ })
    ).toBeDisabled()
  })

  it("offers edit, duplicate, move and delete in the rule menu", async () => {
    const onOpen = vi.fn()
    const onDuplicate = vi.fn()
    const onMove = vi.fn()
    const onDelete = vi.fn()
    const user = userEvent.setup({ document })
    render(
      row({
        canMoveUp: false,
        onDelete,
        onDuplicate,
        onMove,
        onOpen,
      })
    )

    await user.click(
      screen.getByRole("button", { name: "Actions for Block SSH to NAS" })
    )
    await user.click(await screen.findByRole("menuitem", { name: "Edit" }))
    expect(onOpen).toHaveBeenCalled()

    await user.click(
      screen.getByRole("button", { name: "Actions for Block SSH to NAS" })
    )
    await user.click(
      await screen.findByRole("menuitem", { name: "Duplicate rule" })
    )
    expect(onDuplicate).toHaveBeenCalled()

    await user.click(
      screen.getByRole("button", { name: "Actions for Block SSH to NAS" })
    )
    expect(
      await screen.findByRole("menuitem", { name: "Move rule up" })
    ).toHaveAttribute("aria-disabled", "true")
    await user.click(screen.getByRole("menuitem", { name: "Move rule down" }))
    expect(onMove).toHaveBeenCalledWith(1)

    await user.click(
      screen.getByRole("button", { name: "Actions for Block SSH to NAS" })
    )
    await user.click(
      await screen.findByRole("menuitem", { name: "Delete rule" })
    )
    expect(onDelete).toHaveBeenCalled()
  })

  it("labels tags and user groups differently", () => {
    render(
      <div>
        <SubjectChips side="from" subjects={SUBJECTS} values={["tag:home"]} />
        <SubjectChips
          side="from"
          subjects={SUBJECTS}
          values={["group:Admins"]}
        />
      </div>
    )
    expect(screen.getByLabelText("Tag home")).toHaveClass("rounded-[4px]")
    expect(screen.getByLabelText("User group Admins")).toHaveClass(
      "rounded-full"
    )
  })

  it("wraps the subject line instead of cutting the destination off", () => {
    render(row())
    const line = screen.getByTitle(/Anyone → nas-01/)
    expect(line.className).toContain("flex-wrap")
    expect(line.firstElementChild?.className).not.toContain("truncate")
  })
})
