import type { Meta, StoryObj } from "@storybook/react-vite"

import { DeviceAboutCard } from "@/components/device/device-about-card"
import { DeviceRoleCard } from "@/components/device/device-role-card"
import { DeviceSharesCard } from "@/components/device/device-shares-card"
import { DeviceUsesCard } from "@/components/device/device-uses-card"
import { detailDevice } from "../../../.storybook/fixtures/devices"
import { revisions } from "../../../.storybook/fixtures/network"

/**
 * The grouped lists of the device page. Shares and Uses render their real
 * rows; the Role card opens its port form on click.
 */
const meta = {
  title: "Components/Device/DeviceSections",
  component: DeviceSharesCard,
  args: { device: detailDevice },
  render: (args) => (
    <div className="flex max-w-2xl flex-col gap-6">
      <DeviceSharesCard {...args} />
      <DeviceUsesCard device={detailDevice} revisions={revisions} />
      <DeviceRoleCard device={detailDevice} />
      <DeviceAboutCard device={detailDevice} onRename={() => undefined} />
    </div>
  ),
} satisfies Meta<typeof DeviceSharesCard>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}
