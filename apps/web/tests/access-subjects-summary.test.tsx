import { describe, expect, it } from "vitest"
import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import { AccessSubjectsSummary } from "@/components/access/access-accordions"
import type { AccessRule } from "@/lib/access-policy"
import { DOCUMENT, SUBJECTS } from "./access-fixtures"
import { renderWithProviders } from "./test-utils"

const refresh = async () => undefined

function renderSummary(rules: AccessRule[] = DOCUMENT.rules) {
  return renderWithProviders(
    <AccessSubjectsSummary
      canEdit
      refresh={refresh}
      rules={rules}
      subjects={SUBJECTS}
    />
  )
}

const GROUP_RULE: AccessRule = {
  enabled: true,
  action: "allow",
  from: ["group:family"],
  to: ["tag:eu"],
  protocol: "any",
  ports: [],
  sourcePorts: [],
  stateful: true,
}

describe("tags and groups summary", () => {
  it("lists tag names and says when sign-in groups are unused", () => {
    renderSummary()

    const tags = screen.getByTestId("access-tags-row")
    expect(tags).toHaveTextContent("Tags")
    expect(tags).toHaveTextContent("home, eu")
    const groups = screen.getByTestId("access-groups-row")
    expect(groups).toHaveTextContent("Groups from sign-in")
    expect(groups).toHaveTextContent("Not used in rules")
    expect(groups).toHaveTextContent("1")
  })

  it("counts only sign-in groups that rules actually use", () => {
    renderSummary([GROUP_RULE])
    expect(screen.getByTestId("access-groups-row")).toHaveTextContent(
      "1 of 1 used in rules"
    )
  })

  it("opens the existing tags management from the tags row", async () => {
    const user = userEvent.setup({ document })
    renderSummary()

    await user.click(screen.getByTestId("access-tags-row"))
    const dialog = screen.getByRole("dialog", { name: "Tags" })
    expect(
      within(dialog).getAllByText("Assign to devices").length
    ).toBeGreaterThan(0)
    expect(
      within(dialog).queryByText("Groups from sign-in")
    ).not.toBeInTheDocument()
  })

  it("opens the full sign-in group list from the groups row", async () => {
    const user = userEvent.setup({ document })
    renderSummary()

    await user.click(screen.getByTestId("access-groups-row"))
    const dialog = screen.getByRole("dialog", {
      name: "Groups from sign-in",
    })
    expect(within(dialog).getByText("family")).toBeInTheDocument()
    expect(within(dialog).getByText("OIDC claim")).toBeInTheDocument()
    expect(within(dialog).queryByText("Tag name")).not.toBeInTheDocument()
  })
})
