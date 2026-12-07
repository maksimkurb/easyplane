import { useState } from "react"
import { describe, expect, it, vi } from "vitest"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import "@/i18n"
import { AccessModeSwitch } from "@/components/access/access-mode-switch"
import type { EnforcementMode } from "@/components/access/access-mode-switch"
import type { AccessMode } from "@/lib/access-policy"

function Harness({ onChange }: { onChange?: (mode: EnforcementMode) => void }) {
  const [mode, setMode] = useState<AccessMode>("open")
  return (
    <AccessModeSwitch
      onChange={(next) => {
        setMode(next)
        onChange?.(next)
      }}
      value={mode}
    />
  )
}

describe("AccessModeSwitch", () => {
  it("is a compact radio group with no explanatory line", async () => {
    const user = userEvent.setup({ document })
    render(<Harness />)
    const group = screen.getByRole("radiogroup", { name: "Access mode" })
    expect(group).toBeInTheDocument()
    expect(screen.getByRole("radio", { name: "Everyone sees everyone" })).toHaveAttribute(
      "aria-checked",
      "true"
    )
    expect(screen.queryByText(/The filter is off/)).toBeNull()

    await user.click(screen.getByRole("radio", { name: "By rules" }))
    // The consequence is stated where it is decided: in the confirmation.
    expect(
      screen.getByRole("dialog", { name: "Only allow what rules permit?" })
    ).toHaveTextContent("take effect immediately")
    await user.click(screen.getByRole("button", { name: "Turn on rules" }))
    expect(screen.getByRole("radio", { name: "By rules" })).toHaveAttribute(
      "aria-checked",
      "true"
    )
  })

  it("confirms a connectivity change with Cancel as the default", async () => {
    const onChange = vi.fn()
    const user = userEvent.setup({ document })
    render(<Harness onChange={onChange} />)

    await user.click(screen.getByRole("radio", { name: "By rules" }))
    const dialog = screen.getByRole("dialog")
    expect(
      within(dialog).getByRole("heading", {
        name: "Only allow what rules permit?",
      })
    ).toBeInTheDocument()
    const cancel = within(dialog).getByRole("button", { name: "Cancel" })
    expect(cancel).toHaveFocus()

    await user.click(cancel)
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()

    await user.click(screen.getByRole("radio", { name: "By rules" }))
    await user.click(screen.getByRole("button", { name: "Turn on rules" }))
    expect(onChange).toHaveBeenCalledWith("rules")
    expect(screen.getByRole("radio", { name: "By rules" })).toHaveAttribute(
      "aria-checked",
      "true"
    )
  })

  it("does not ask twice when giving up filtering", async () => {
    render(<AccessModeSwitchHarness initial="rules" />)
    const user = userEvent.setup({ document })
    await user.click(screen.getByRole("radio", { name: "Everyone sees everyone" }))
    expect(screen.getByRole("dialog")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Allow all traffic" }))
    expect(screen.getByRole("radio", { name: "Everyone sees everyone" })).toHaveAttribute(
      "aria-checked",
      "true"
    )
  })

  it("disables every option for read-only roles", () => {
    render(
      <AccessModeSwitch disabled onChange={() => undefined} value="rules" />
    )
    for (const radio of screen.getAllByRole("radio")) {
      expect(radio).toBeDisabled()
    }
  })
})

function AccessModeSwitchHarness({ initial }: { initial: AccessMode }) {
  const [mode, setMode] = useState<AccessMode>(initial)
  return <AccessModeSwitch onChange={setMode} value={mode} />
}
