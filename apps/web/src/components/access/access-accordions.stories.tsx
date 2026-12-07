import type { Meta, StoryObj } from "@storybook/react-vite"

import {
  AccessMoreMenu,
  AccessSubjectsSummary,
  AccessSubnets,
  AccessTagsGroups,
  AccessTestDialog,
} from "@/components/access/access-accordions"
import {
  accessRules,
  accessSubjects,
  policyVersions,
} from "../../../.storybook/fixtures/access"
import { users } from "../../../.storybook/fixtures/networks"

const refresh = async () => undefined

const meta = {
  title: "Access/AccessAccordions",
  component: AccessSubnets,
  args: { subjects: accessSubjects },
  render: (args) => (
    <div className="max-w-md">
      <AccessSubnets {...args} />
    </div>
  ),
} satisfies Meta<typeof AccessSubnets>

export default meta
type Story = StoryObj<typeof meta>

export const Subnets: Story = {}

export const SubnetsEmpty: Story = {
  args: { subjects: { ...accessSubjects, subnets: [] } },
}

export const TagsAndGroups: Story = {
  render: (args) => (
    <div className="max-w-md">
      <AccessTagsGroups canEdit refresh={refresh} subjects={args.subjects} />
    </div>
  ),
}

export const TagsAndGroupsEmpty: Story = {
  render: () => (
    <div className="max-w-md">
      <AccessTagsGroups
        canEdit={false}
        refresh={refresh}
        subjects={{ ...accessSubjects, tags: [], userGroups: [] }}
      />
    </div>
  ),
}

export const SubjectsSummary: Story = {
  render: (args) => (
    <div className="max-w-md">
      <AccessSubjectsSummary
        canEdit
        refresh={refresh}
        rules={accessRules}
        subjects={args.subjects}
      />
    </div>
  ),
}

export const SubjectsSummaryEmpty: Story = {
  render: () => (
    <div className="max-w-md">
      <AccessSubjectsSummary
        canEdit={false}
        refresh={refresh}
        rules={[]}
        subjects={{ ...accessSubjects, tags: [], userGroups: [] }}
      />
    </div>
  ),
}

export const MoreMenu: Story = {
  render: () => (
    <div className="max-w-3xl">
      <AccessMoreMenu
        canAdmin
        jsonMode={false}
        networkId="net-home-lab"
        onToggleJson={() => undefined}
        refresh={refresh}
        subjects={accessSubjects}
        users={users}
        versions={policyVersions}
      />
    </div>
  ),
}

export const MoreMenuNoHistory: Story = {
  render: () => (
    <AccessMoreMenu
      canAdmin={false}
      jsonMode={false}
      networkId="net-home-lab"
      onToggleJson={() => undefined}
      refresh={refresh}
      subjects={accessSubjects}
      users={users}
      versions={[]}
    />
  ),
}

export const TestDialog: Story = {
  render: () => (
    <AccessTestDialog
      canTest
      networkId="net-home-lab"
      onOpenChange={() => undefined}
      onResult={() => undefined}
      open
      rules={accessRules}
      subjects={accessSubjects}
    />
  ),
}

