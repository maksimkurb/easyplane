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
  it("renders the name as a title and one sentence, with a single switch", () => {
    render(row())
    expect(screen.getByText("Block SSH to NAS")).toBeInTheDocument()
    expect(screen.getByTestId("rule-open-0")).toHaveTextContent(
      /Everyone cannot connect to nas-01 on port 22/
    )
    expect(screen.getByRole("switch")).not.toBeChecked()
    // The action is in the sentence; no second "Allow/Deny" label.
    expect(screen.queryByText("Deny")).not.toBeInTheDocument()
    expect(screen.queryByText("Allow")).not.toBeInTheDocument()
    expect(screen.getByTestId("rule-row-0")).toHaveAttribute(
      "data-disabled",
      "true"
    )
    expect(
      screen.getByRole("button", {
        name: /^Block SSH to NAS Everyone cannot connect to nas-01 on port 22 .*Edit rule 1/,
      })
    ).toBeInTheDocument()
  })

  it("keeps host addresses out of the sentence and does not fold subjects away", () => {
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
    const body = screen.getByTestId("rule-open-0")
    expect(body).toHaveTextContent(
      /home can connect to printer, home, eu and nas-01 on port 22/
    )
    expect(body).not.toHaveTextContent("192.168.55.20")
    expect(screen.queryByText(/more/)).not.toBeInTheDocument()
  })

  it("turns an unnamed rule into a sentence without a heading", () => {
    render(row({ rule: { ...RULE, name: undefined } }))
    expect(screen.queryByText("Deny Anyone → nas-01, TCP 22")).not.toBeInTheDocument()
    expect(screen.getByTestId("rule-open-0")).toHaveTextContent(
      /Everyone cannot connect to nas-01 on port 22/
    )
  })

  it("does not put a machine-made name in the heading", () => {
    render(row({ rule: { ...RULE, name: "Allow KZ -> router-max" } }))
    expect(screen.queryByText("Allow KZ -> router-max")).not.toBeInTheDocument()
    expect(screen.getByTestId("rule-open-0")).toHaveTextContent(
      /Everyone cannot connect to nas-01 on port 22/
    )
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

  it("does not hide the sentence behind a tooltip", () => {
    render(row())
    const body = screen.getByTestId("rule-open-0")
    expect(body.querySelector("[title]")).toBeNull()
  })
})
