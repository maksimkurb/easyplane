import type { Meta, StoryObj } from "@storybook/react-vite"

import { InsetSection } from "@/components/device/device-inset"
import {
  SettingLine,
  SettingSwitch,
  UnsavedChangesBar,
} from "@/components/network/settings-layout"
import { Button } from "@/components/ui/button"

const meta = {
  title: "Network/SettingsLayout",
  component: SettingLine,
  args: { title: "Device addresses" },
  render: () => (
    <div className="max-w-2xl">
      <InsetSection title="Network">
        <SettingSwitch
          canChange
          checked
          detail="For example nas.home.net instead of a numeric address."
          onChange={() => undefined}
          title="Open devices by name"
        />
        <SettingSwitch
          canChange={false}
          checked
          onChange={() => undefined}
          title="What a member sees"
        />
        <SettingLine detail="Keep it like a password." stack title="Download">
          <Button size="sm" variant="outline">
            Download
          </Button>
        </SettingLine>
        <UnsavedChangesBar
          onDiscard={() => undefined}
          onSave={() => undefined}
          show
        />
      </InsetSection>
    </div>
  ),
} satisfies Meta<typeof SettingLine>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}
