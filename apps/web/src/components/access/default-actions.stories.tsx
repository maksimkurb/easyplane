import type { Meta, StoryObj } from "@storybook/react-vite"

import {
  ChainDefaultsForm,
  DefaultActionsPanel,
  DefaultActionsRow,
} from "@/components/access/default-actions"
import { accessChains } from "../../../.storybook/fixtures/access"

const noop = () => undefined

const meta = {
  title: "Access/DefaultActions",
  component: DefaultActionsRow,
  args: {
    chains: accessChains,
    onChange: noop,
    onToggleAdvanced: noop,
    onToggleExpanded: noop,
  },
  render: (args) => (
    <div className="max-w-3xl">
      <DefaultActionsRow {...args} />
    </div>
  ),
} satisfies Meta<typeof DefaultActionsRow>

export default meta
type Story = StoryObj<typeof meta>

export const Row: Story = {}

export const RowExpanded: Story = { args: { expanded: true } }

export const RowWithAdvanced: Story = {
  args: { advancedExpanded: true, expanded: true },
}

export const RowReadOnly: Story = { args: { disabled: true } }

export const ChainForm: Story = {
  render: (args) => (
    <div className="max-w-3xl">
      <ChainDefaultsForm {...args} />
    </div>
  ),
}

export const Panel: Story = {
  render: (args) => (
    <div className="max-w-4xl">
      <DefaultActionsPanel chains={args.chains} onChange={noop} />
    </div>
  ),
}
