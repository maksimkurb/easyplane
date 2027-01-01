import type { Meta, StoryObj } from "@storybook/react-vite"
import { HttpResponse, http } from "msw"

import type { GetNetwork200 } from "@/api/generated/model"
import { AppShell } from "@/components/layout/app-shell"
import { NetworkDevicesPage } from "@/pages/network-devices-page"
import { NetworkSettingsPage } from "@/pages/network-settings-page"
import { PhoneQrPage } from "@/pages/phone-qr-page"
import { homeDevices } from "../../.storybook/fixtures/devices"
import { primaryNetwork } from "../../.storybook/fixtures/networks"
import { handlers } from "../../.storybook/mocks/handlers"

const ID = "net-home-lab"
const approved = homeDevices.filter((device) => device.state === "approved")
const old = approved.slice(0, 2)

const mock = (
  network: Partial<GetNetwork200>,
  devices = approved,
  quiet = false
) => ({
  msw: {
    handlers: [
      http.get(`/api/networks/${ID}`, () =>
        HttpResponse.json({ ...primaryNetwork, ...network })
      ),
      http.get("/api/devices", () => HttpResponse.json(devices)),
      ...(quiet
        ? [
            http.get(`/api/networks/${ID}/routes`, () =>
              HttpResponse.json({ routes: [], reports: [] })
            ),
            http.get(`/api/networks/${ID}/invites`, () => HttpResponse.json([])),
            http.get(`/api/networks/${ID}/deviations`, () =>
              HttpResponse.json([])
            ),
            http.get(`/api/networks/${ID}/peers`, () =>
              HttpResponse.json({ peers: [] })
            ),
          ]
        : []),
      http.get(`/api/networks/${ID}/wireguard-clients`, () =>
        HttpResponse.json(quiet ? [] : [phone])
      ),
      http.get("/api/wireguard-clients/:id", () => HttpResponse.json(phone)),
      ...handlers,
    ],
  },
})

const phone = {
  id: "wg-anna",
  networkId: ID,
  hubDeviceId: approved[0]!.id,
  hubHostname: approved[0]!.hostname,
  name: "anna-iphone",
  virtualIpv4: "10.42.0.60",
  tags: ["tag:family"],
  ownerUserId: null,
  state: "online",
  endpoint: "198.51.100.9:51820",
  tunnelIp: "100.64.0.2",
  peerId: 7,
  error: null,
  statusAt: new Date().toISOString(),
  createdAt: new Date().toISOString(),
}

const shared = {
  ...primaryNetwork.access,
  mode: "shared_secret" as const,
  warnings: [],
}
const noServer = {
  ...primaryNetwork.rendezvous,
  configured: true,
  useBundled: false,
}
const derp = {
  enabled: false,
  urls: ["derp://derp.example.com"],
  suggestedUrls: [],
  blockers: [],
}

const meta = {
  title: "Pages/NetworkStates",
  component: NetworkSettingsPage,
  args: { networkId: ID },
  parameters: { layout: "fullscreen", location: `/networks/${ID}` },
  render: (args) => (
    <AppShell>
      <NetworkSettingsPage {...args} />
    </AppShell>
  ),
} satisfies Meta<typeof NetworkSettingsPage>

export default meta
type Story = StoryObj<typeof meta>

const home: Story["render"] = (args) => (
  <AppShell>
    <NetworkDevicesPage networkId={args.networkId} />
  </AppShell>
)

export const HomeWithPhone: Story = { parameters: mock({}), render: home }

export const Empty: Story = {
  parameters: mock(
    { deviceCounts: { ...primaryNetwork.deviceCounts, approved: 0, pending: 0, pendingRoutes: 0 } },
    [],
    true
  ),
  render: home,
}

export const NoMeetingPoint: Story = {
  parameters: mock(
    {
      useRendezvous: false,
      rendezvous: noServer,
      peerPlan: {
        hubEndpoints: 0,
        rawPeers: 0,
        rendezvousEndpoints: 0,
        hasPeerEndpoint: false,
      },
    },
    approved.slice(0, 3),
    true
  ),
  render: home,
}

export const Connection: Story = {
  args: { section: "connection" },
  parameters: mock({ access: shared, derp }),
}

export const BackupPathBlocked: Story = {
  args: { section: "connection" },
  parameters: mock({
    derp: {
      ...derp,
      blockers: [
        ...old.map((device) => ({
          code: "device_version" as const,
          deviceId: device.id,
          subject: device.hostname,
          version: device.easytierVersion,
        })),
        {
          code: "device_offline",
          deviceId: approved[2]!.id,
          subject: approved[2]!.hostname,
          version: null,
        },
        { code: "credentials_mode", deviceId: null, subject: null, version: null },
      ],
    },
    capabilities: [
      {
        feature: "derp",
        available: false,
        requiredVersion: "2.7.2",
        blockedBy: old.map((device) => ({
          deviceId: device.id,
          hostname: device.hostname,
          version: device.easytierVersion,
          status: "unsupported" as const,
        })),
      },
    ],
  }),
}

export const Names: Story = { args: { section: "names" } }
export const Security: Story = { args: { section: "security" } }
export const Experts: Story = { args: { section: "experts" } }

export const PhonePage: Story = {
  parameters: mock({}),
  render: () => (
    <AppShell>
      <PhoneQrPage clientId="wg-anna" />
    </AppShell>
  ),
}
