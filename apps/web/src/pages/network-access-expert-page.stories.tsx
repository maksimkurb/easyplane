import type { Meta, StoryObj } from "@storybook/react-vite"

import { AppShell } from "@/components/layout/app-shell"
import { NetworkAccessExpertPage } from "@/pages/network-access-expert-page"

const meta = {
  title: "Pages/NetworkAccessExpert",
  component: NetworkAccessExpertPage,
  args: { networkId: "net-home-lab" },
  parameters: {
    layout: "fullscreen",
    location: "/networks/net-home-lab/access/expert",
  },
  render: (args) => (
    <AppShell>
      <NetworkAccessExpertPage {...args} />
    </AppShell>
  ),
} satisfies Meta<typeof NetworkAccessExpertPage>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const OpenPolicy: Story = {
  args: { networkId: "net-office-mesh" },
  parameters: { location: "/networks/net-office-mesh/access/expert" },
}
