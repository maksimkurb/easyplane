import type { Meta, StoryObj } from "@storybook/react-vite"

import {
  AccessDefaults,
  ChainDefaultsForm,
} from "@/components/access/default-actions"
import { accessChains } from "../../../.storybook/fixtures/access"

const noop = () => undefined

const meta = {
  title: "Access/DefaultActions",
  component: AccessDefaults,
  args: {
    chains: accessChains,
    onChange: noop,
  },
  render: (args) => (
    <div className="max-w-3xl">
      <AccessDefaults {...args} />
    </div>
  ),
} satisfies Meta<typeof AccessDefaults>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const ReadOnly: Story = { args: { disabled: true } }

export const ForwardAllowed: Story = {
  args: {
    chains: {
      ...accessChains,
      forward: { default: "allow", enabled: true },
    },
  },
}

export const ChainForm: Story = {
  render: (args) => (
    <div className="max-w-3xl">
      <ChainDefaultsForm {...args} />
    </div>
  ),
}

export const SingleChainForm: Story = {
  render: (args) => (
    <div className="max-w-md">
      <ChainDefaultsForm {...args} only="inbound" />
    </div>
  ),
}
