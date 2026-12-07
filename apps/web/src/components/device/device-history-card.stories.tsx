import type { Meta, StoryObj } from "@storybook/react-vite"

import { DeviceHistoryCard } from "@/components/device/device-history-card"
import { detailDevice } from "../../../.storybook/fixtures/devices"
import { revisions } from "../../../.storybook/fixtures/network"

const meta = {
  title: "Components/Device/DeviceHistoryCard",
  component: DeviceHistoryCard,
  args: { device: detailDevice, revisions },
  render: (args) => (
    <div className="max-w-2xl">
      <DeviceHistoryCard {...args} />
    </div>
  ),
} satisfies Meta<typeof DeviceHistoryCard>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Empty: Story = { args: { revisions: [] } }

export const SingleRevision: Story = { args: { revisions: revisions.slice(0, 1) } }

/** Consecutive access-policy revisions collapse into one expandable row. */
export const PolicyRun: Story = {
  args: {
    revisions: [
      {
        ...revisions[0],
        id: "rev-policy-3",
        revision: 17,
        source: "policy",
        note: "",
        snapshot: { schema: 1, hostname: "nas-01", acl: "deny all" },
      },
      {
        ...revisions[0],
        id: "rev-policy-2",
        revision: 16,
        source: "policy",
        note: "",
        snapshot: { schema: 1, hostname: "nas-01", acl: "allow lan" },
      },
      {
        ...revisions[0],
        id: "rev-policy-1",
        revision: 15,
        source: "policy",
        note: "",
        snapshot: { schema: 1, hostname: "nas-01", acl: "allow all" },
      },
      revisions[1]!,
    ],
  },
}
