import { describe, expect, it, vi } from "vitest"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import "@/i18n"
import {
  AccessDefaults,
  ChainDefaultsForm,
} from "@/components/access/default-actions"
import type { AccessChain, AccessChainName } from "@/lib/access-policy"

const CHAINS: Record<AccessChainName, AccessChain> = {
  inbound: { default: "block", enabled: true },
  outbound: { default: "allow", enabled: true },
  forward: { default: "block", enabled: true, name: "LAN forward" },
}

describe("default actions", () => {
  it("renders one row per chain and reports every field change", async () => {
    const onChange = vi.fn()
    const user = userEvent.setup({ document })
    render(<ChainDefaultsForm chains={CHAINS} onChange={onChange} />)

    const inbound = screen.getByRole("radiogroup", {
      name: "Inbound connections default action",
    })
    await user.click(within(inbound).getByRole("radio", { name: "Allow" }))
    expect(onChange).toHaveBeenCalledWith("inbound", { default: "allow" })

    await user.click(
      screen.getByRole("switch", {
        name: "Traffic through a device in its subnet and to the internet: Enabled",
      })
    )
    expect(onChange).toHaveBeenCalledWith("forward", { enabled: false })

    const name = screen.getByRole("textbox", {
      name: "Traffic through a device in its subnet and to the internet chain name",
    })
    await user.type(name, "x")
    expect(onChange).toHaveBeenLastCalledWith("forward", {
      name: "LAN forwardx",
    })
  })

  it("shows three short rows instead of one summary sentence", () => {
    render(<AccessDefaults chains={CHAINS} onChange={vi.fn()} />)

    expect(screen.getByText("Inbound connections")).toBeInTheDocument()
    expect(screen.getByText("Outbound connections")).toBeInTheDocument()
    expect(
      screen.getByText(
        "Traffic through a device in its subnet and to the internet"
      )
    ).toBeInTheDocument()
    expect(screen.queryByText(/^Everything else:/)).not.toBeInTheDocument()

    expect(screen.getByTestId("default-row-inbound")).toHaveTextContent(
      "Blocked"
    )
    expect(screen.getByTestId("default-row-outbound")).toHaveTextContent(
      "Allowed"
    )
    expect(screen.getByTestId("default-row-forward")).toHaveTextContent(
      "Blocked"
    )
  })

  it("opens the existing editor for the row that was clicked", async () => {
    const onChange = vi.fn()
    const user = userEvent.setup({ document })
    render(<AccessDefaults chains={CHAINS} onChange={onChange} />)

    await user.click(screen.getByTestId("default-row-outbound"))
    const dialog = screen.getByRole("dialog")
    const outbound = within(dialog).getByRole("radiogroup", {
      name: "Outbound connections default action",
    })
    expect(
      within(dialog).queryByRole("radiogroup", {
        name: "Inbound connections default action",
      })
    ).not.toBeInTheDocument()

    await user.click(within(outbound).getByRole("radio", { name: "Block" }))
    expect(onChange).toHaveBeenCalledWith("outbound", { default: "block" })
    await user.click(
      within(dialog).getByRole("button", { name: "Done" })
    )
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("counts a disabled chain as allowed, like the compiler does", () => {
    render(
      <AccessDefaults
        chains={{ ...CHAINS, inbound: { default: "block", enabled: false } }}
        onChange={vi.fn()}
      />
    )
    expect(screen.getByTestId("default-row-inbound")).toHaveTextContent(
      "Allowed"
    )
  })
})
