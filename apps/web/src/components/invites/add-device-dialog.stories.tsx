import type { Meta, StoryObj } from "@storybook/react-vite"

import { AddDeviceDialog } from "@/components/invites/add-device-dialog"
import { homeDevices } from "../../../.storybook/fixtures/devices"
import { primaryNetwork, secondaryNetwork } from "../../../.storybook/fixtures/networks"

const meta = {
  title: "Invites/AddDeviceDialog",
  component: AddDeviceDialog,
  args: {
    network: primaryNetwork,
    devices: homeDevices,
    onClose: () => undefined,
  },
  parameters: { layout: "centered" },
} satisfies Meta<typeof AddDeviceDialog>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const SharedKeyNetwork: Story = {
  args: { network: secondaryNetwork, devices: [] },
}

/** No device can let a phone in yet: the panel says which one fits best. */
export const PhoneNeedsDevice: Story = { args: { start: "iphone" } }

export const PhoneName: Story = {
  args: {
    start: "iphone",
    devices: homeDevices.map((device) => ({
      ...device,
      easytierVersion: "2.7.2",
      wgPortalMode: "per-client" as const,
      wgListenPort: 11013,
    })),
  },
}
