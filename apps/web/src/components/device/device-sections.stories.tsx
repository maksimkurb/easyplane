import type { Meta, StoryObj } from "@storybook/react-vite"

import { DeviceOwnerCard } from "@/components/device/device-owner-card"
import { DeviceRoleCard } from "@/components/device/device-role-card"
import { DeviceSharesCard } from "@/components/device/device-shares-card"
import { DeviceUsesCard } from "@/components/device/device-uses-card"
import {
  detailDevice,
  deviceRoutes,
} from "../../../.storybook/fixtures/devices"
import { revisions } from "../../../.storybook/fixtures/network"

/**
 * The grouped lists of the device page. Shares and Uses render their real
 * rows; the Role card opens its port form on click.
 */
const meta = {
  title: "Components/Device/DeviceSections",
  component: DeviceSharesCard,
  args: { device: detailDevice, routes: deviceRoutes },
  render: (args) => (
    <div className="flex max-w-2xl flex-col gap-6">
      <DeviceSharesCard {...args} />
      <DeviceUsesCard device={detailDevice} revisions={revisions} />
      <DeviceRoleCard device={detailDevice} />
      <DeviceOwnerCard device={detailDevice} />
    </div>
  ),
} satisfies Meta<typeof DeviceSharesCard>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const NothingShared: Story = {
  args: { routes: [] },
}
