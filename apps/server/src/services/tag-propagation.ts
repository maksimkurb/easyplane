import type { DbExecutor } from "../db/repositories.js";
import {
  getDeviceById,
  getNetworkById,
  getNetworkPolicyVersion,
  listDeviceTags,
  listNetworks,
} from "../db/repositories.js";
import {
  normalizePolicyDocument,
  tagGroupName,
  type PolicyDocument,
} from "../domain/policy/index.js";
import { pushNetworkDevices, type PushService } from "./push-service.js";
import type { RevisionService } from "./revision-service.js";

/**
 * The credential service surface needed to keep EasyTier ACL groups in sync
 * with a member's tags. Kept structural so this module does not depend on the
 * whole service (and so unit tests can pass a stub).
 */
export interface CredentialGroupSync {
  syncGroupsForDevice(
    deviceId: string,
    tags: readonly string[],
    userId: string | null,
    orgId: string,
  ): Promise<boolean>;
}

export interface TagPropagationDeps {
  db: DbExecutor;
  push: PushService;
  credentials?: CredentialGroupSync;
  revisions?: RevisionService;
}

export interface TagChange {
  orgId: string;
  actorUserId: string;
  /**
   * Stored tag names that changed (the union of the old and new spelling), so
   * a network whose policy references a removed tag is repushed too.
   */
  tagNames: readonly string[];
  /**
   * Devices whose tag membership changed. Their credential groups follow the
   * tags they have *after* the change.
   */
  affectedDeviceIds: Iterable<string>;
  /** Networks that must be repushed even without an affected member. */
  extraNetworkIds?: Iterable<string>;
  reason: string;
}

/**
 * Shared "tags changed" fan-out for every tag mutation path.
 *
 * Tags are organisation-wide, but they compile into other devices' ACLs inside
 * each network. This step:
 *
 * 1. syncs the credential groups of every member that gained or lost a tag
 *    (credentials mode, member role — the same condition `setTags` uses);
 * 2. schedules a push for every approved device of every affected network.
 *
 * Affected networks are the networks of the affected devices, any explicitly
 * passed network, and every network whose active policy references one of the
 * tags. `push.schedule` verifies the reported config first, so a device whose
 * ACL did not actually change is not restarted.
 */
export async function propagateTagChange(
  deps: TagPropagationDeps,
  change: TagChange,
): Promise<void> {
  const affectedIds = [...new Set(change.affectedDeviceIds)];
  const tagsByDevice = new Map<string, string[]>();
  for (const row of await listDeviceTags(deps.db, change.orgId)) {
    const list = tagsByDevice.get(row.deviceId) ?? [];
    list.push(row.tagName);
    tagsByDevice.set(row.deviceId, list);
  }

  const networkIds = new Set<string>(change.extraNetworkIds ?? []);
  for (const deviceId of affectedIds) {
    const device = await getDeviceById(deps.db, deviceId);
    if (!device || device.orgId !== change.orgId) continue;
    networkIds.add(device.networkId);
    if (!deps.credentials) continue;
    const network = await getNetworkById(deps.db, device.networkId);
    if (network?.accessMode !== "credentials" || device.role !== "member") continue;
    await deps.credentials.syncGroupsForDevice(
      deviceId,
      tagsByDevice.get(deviceId) ?? [],
      change.actorUserId,
      change.orgId,
    );
  }

  for (const networkId of await networksReferencingTags(
    deps.db,
    change.orgId,
    change.tagNames,
  )) {
    networkIds.add(networkId);
  }

  for (const networkId of networkIds) {
    await pushNetworkDevices(
      deps.db,
      deps.push,
      networkId,
      change.reason,
      deps.revisions,
      {
        orgId: change.orgId,
        userId: change.actorUserId,
        source: "system",
        note: change.reason,
      },
    );
  }
}

/** Networks whose active policy document mentions any of these tags. */
async function networksReferencingTags(
  db: DbExecutor,
  orgId: string,
  tagNames: readonly string[],
): Promise<string[]> {
  if (tagNames.length === 0) return [];
  const wanted = new Set(tagNames.map(tagGroupName));
  const found: string[] = [];
  for (const network of await listNetworks(db, orgId)) {
    if (network.policyVersion <= 0) continue;
    const row = await getNetworkPolicyVersion(
      db,
      network.id,
      network.policyVersion,
    );
    if (!row) continue;
    let document: PolicyDocument;
    try {
      document = normalizePolicyDocument(row.document);
    } catch {
      // A garbled historical document cannot be compiled either; skip it.
      continue;
    }
    const inRules = document.rules.some((rule) =>
      [...rule.from, ...rule.to].some(
        (subject) => subject.startsWith("tag:") && wanted.has(tagGroupName(subject)),
      ),
    );
    const inTags = Object.keys(document.tags ?? {}).some((name) =>
      wanted.has(tagGroupName(name)),
    );
    if (inRules || inTags) found.push(network.id);
  }
  return found;
}
