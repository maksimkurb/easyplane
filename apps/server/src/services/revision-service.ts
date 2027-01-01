import type { acl } from "@easyplane/proto";

import type { DbExecutor } from "../db/repositories.js";
import {
  approvedRoutesForNetwork,
  getActiveDeviation,
  getDeviceById,
  getNetworkById,
  insertRevision,
  listDeviceRoutes,
  listDevicesInNetwork,
  listNetworkPeerRecords,
  listRevisions,
  listWireguardClientsForHub,
  updateDevice,
  updateRevisionSnapshot,
} from "../db/repositories.js";
import type { Device, Network } from "../db/schema.js";
import type { DesiredConfig } from "../domain/desired-config.js";
import {
  effectiveDesiredConfig,
  effectiveP2pOnly,
  networkBaseConfig,
} from "../domain/network-settings.js";
import { effectiveHubEndpoints } from "../domain/hub.js";
import { cidrPrefix } from "../domain/ip.js";
import { compilePeerUrls } from "../domain/peers.js";
import { tagGroupName } from "../domain/policy/resolve.js";
import type { RevisionSnapshot } from "../domain/revision-snapshot.js";
import {
  buildRevisionSnapshot,
  snapshotJson,
  withSnapshotDefaults,
} from "../domain/revision-snapshot.js";
import { activePolicyVersion, nextRevisionNumber } from "../domain/revisions.js";
import {
  EXIT_NODES_FIELD,
  resolveExitNodeIps,
} from "../domain/exit-nodes.js";
import type { Logger } from "../logger.js";

/** `config_revisions.source`; `system` is a panel recomputation, not a client. */
export type RevisionSource =
  | "approval"
  | "manual"
  | "rollback"
  | "policy"
  | "settings"
  | "system";

export interface RevisionActor {
  orgId: string;
  userId?: string | null;
  source: RevisionSource;
  note: string;
}

export interface RevisionServiceOptions {
  db: DbExecutor;
  compileAcl?: (
    network: Network,
    deviceId: string,
    policyVersion: number,
    /** Exit selection of the revision being written (not stored yet). */
    exitNodes: readonly string[],
  ) => Promise<acl.Acl | undefined>;
  rendezvousEndpoints?: readonly string[];
  logger: Logger;
}

export interface RecordedRevision {
  created: boolean;
  revision: number;
  snapshot: RevisionSnapshot;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function exitDeviceIdFromConfig(
  config: Pick<DesiredConfig, "exitNodes">,
): string | null {
  const first = config.exitNodes[0];
  return first && UUID_RE.test(first) ? first : null;
}

/**
 * Writes panel-side revisions and their secret-free effective snapshots.
 *
 * A revision is created only when the effective snapshot changed. Client
 * reports never reach this service: a client-side change is a deviation (see
 * `DeviationService`), not history.
 */
export class RevisionService {
  constructor(private readonly options: RevisionServiceOptions) {}

  /**
   * Records a revision for one device if its effective config differs from the
   * latest revision. `config` overrides the latest stored revision (manual
   * edit/rollback); otherwise the latest one is reused.
   *
   * Existing revisions written before snapshots existed get a quiet snapshot
   * baseline instead of producing a burst of synthetic revisions: when
   * `backfillLegacy` is true, a missing snapshot is filled and no revision is
   * created. Explicit user edits pass `false` so their change is always kept.
   */
  async record(input: {
    actor: RevisionActor;
    device: Device;
    network: Network;
    config?: DesiredConfig;
    policyVersion?: number | null;
    backfillLegacy?: boolean;
    /** Update the raw config even when the snapshot compares equal. */
    forceConfig?: boolean;
    /** Points a rollback revision at the restored revision. */
    rollbackOfRevision?: number | null;
  }): Promise<RecordedRevision> {
    const { actor, device, network } = input;
    const revisions = await listRevisions(this.options.db, device.id);
    const latest = revisions[0];
    const rawConfig =
      input.config ??
      (latest
        ? latest.config
        : networkBaseConfig(network));
    // Network defaults and the device's own overrides are applied over the
    // stored revision: the revision is still the source of truth for
    // everything else, but an inherited setting follows the network.
    const config = effectiveDesiredConfig(
      rawConfig,
      network,
      device.networkOverrides,
      { networkLength: cidrPrefix(network.ipv4Cidr) },
    );
    // The address and hostname are device identity, never revision content
    // copied from a network default or from another device's history. Callers
    // that deliberately re-address a device pass the updated device row.
    config.virtualIpv4 = device.virtualIpv4 ?? undefined;
    delete config.hostname;
    // The recorded version is the one active now; inheriting the latest
    // revision's value would keep a stale pin (e.g. from an old rollback).
    const policyVersion =
      input.policyVersion !== undefined && input.policyVersion !== null
        ? input.policyVersion
        : activePolicyVersion(network);
    const snapshot = await this.snapshotFor(device, network, config, policyVersion);
    const fingerprint = snapshotJson(snapshot);

    if (latest) {
      const previous = latest.snapshot
        ? snapshotJson(
            withSnapshotDefaults(latest.snapshot as unknown as RevisionSnapshot),
          )
        : null;
      if (previous === null) {
        if (input.backfillLegacy) {
          await updateRevisionSnapshot(
            this.options.db,
            latest.id,
            snapshot as unknown as Record<string, unknown>,
          );
          return { created: false, revision: latest.revision, snapshot };
        }
      } else if (previous === fingerprint && !input.forceConfig) {
        return { created: false, revision: latest.revision, snapshot };
      } else if (
        !input.forceConfig &&
        (await this.onlyClientOwnedFieldChanged(
          device.id,
          latest.snapshot as unknown as RevisionSnapshot,
          snapshot,
        ))
      ) {
        // The panel revision changed only a field the client currently owns
        // (active deviation): the effective config is unchanged, so there is
        // nothing to append and nothing to restart.
        return { created: false, revision: latest.revision, snapshot };
      }
    }

    const revision = await this.insertNextRevision({
      actor,
      device,
      network,
      config,
      policyVersion,
      snapshot,
      rollbackOfRevision: input.rollbackOfRevision ?? null,
    });
    return { created: true, revision: revision, snapshot };
  }

  /**
   * Recomputes every approved device of a network after network state changed
   * (routes, peers, tags/ACL, hub addresses, re-addressed exit target). Only
   * devices whose effective snapshot actually changed get a revision.
   */
  async recomputeNetwork(
    networkId: string,
    actor: Omit<RevisionActor, "orgId"> & { orgId?: string },
  ): Promise<string[]> {
    const network = await getNetworkById(this.options.db, networkId);
    if (!network) return [];
    const devices = (await listDevicesInNetwork(this.options.db, networkId)).filter(
      (device) => device.state === "approved",
    );
    const created: string[] = [];
    for (const device of devices) {
      const result = await this.record({
        actor: {
          orgId: actor.orgId ?? network.orgId,
          userId: actor.userId ?? null,
          source: actor.source,
          note: actor.note,
        },
        device,
        network,
        backfillLegacy: true,
      });
      if (result.created) created.push(device.id);
    }
    return created;
  }

  /** Recomputes only the devices that selected `targetDeviceId` as an exit. */
  async recomputeExitNodeUsers(
    targetDeviceId: string,
    actor: Omit<RevisionActor, "orgId"> & { orgId?: string },
  ): Promise<string[]> {
    const target = await getDeviceById(this.options.db, targetDeviceId);
    if (!target) return [];
    const network = await getNetworkById(this.options.db, target.networkId);
    if (!network) return [];
    const devices = (await listDevicesInNetwork(this.options.db, network.id)).filter(
      (device) => device.exitDeviceId === targetDeviceId,
    );
    const created: string[] = [];
    for (const device of devices) {
      const result = await this.record({
        actor: {
          orgId: actor.orgId ?? network.orgId,
          userId: actor.userId ?? null,
          source: actor.source,
          note: actor.note,
        },
        device,
        network,
        backfillLegacy: true,
      });
      if (result.created) created.push(device.id);
    }
    return created;
  }

  /**
   * True when the only top-level snapshot fields that differ are owned by an
   * active client deviation. Stage 1 has one such field (`exit_nodes`).
   */
  private async onlyClientOwnedFieldChanged(
    deviceId: string,
    previous: RevisionSnapshot,
    next: RevisionSnapshot,
  ): Promise<boolean> {
    const deviation = await getActiveDeviation(
      this.options.db,
      deviceId,
      EXIT_NODES_FIELD,
    );
    if (!deviation) return false;
    const left = previous as unknown as Record<string, unknown>;
    const right = next as unknown as Record<string, unknown>;
    const changed = Object.keys(right).filter(
      (key) => JSON.stringify(left[key]) !== JSON.stringify(right[key]),
    );
    return changed.length > 0 && changed.every((key) => key === "exitNodes");
  }

  private async insertNextRevision(input: {
    actor: RevisionActor;
    device: Device;
    network: Network;
    config: DesiredConfig;
    policyVersion: number | null;
    snapshot: RevisionSnapshot;
    rollbackOfRevision: number | null;
  }): Promise<number> {
    const {
      actor,
      device,
      network,
      config,
      policyVersion,
      snapshot,
      rollbackOfRevision,
    } = input;
    let lastError: unknown;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const revisions = await listRevisions(this.options.db, device.id);
      const revisionNumber = nextRevisionNumber(
        revisions.map((row) => ({
          revision: row.revision,
          config: row.config,
        })),
      );
      try {
        const revision = await insertRevision(this.options.db, {
          orgId: actor.orgId,
          networkId: network.id,
          deviceId: device.id,
          revision: revisionNumber,
          config: config as unknown as Record<string, unknown>,
          note: actor.note.slice(0, 500),
          source: actor.source,
          snapshot: snapshot as unknown as Record<string, unknown>,
          policyVersion,
          rollbackOfRevision,
          createdBy: actor.userId ?? null,
        });
        await updateDevice(this.options.db, device.id, {
          desiredRevision: revision.revision,
          ...(device.exitDeviceId !== exitDeviceIdFromConfig(config)
            ? { exitDeviceId: exitDeviceIdFromConfig(config) }
            : {}),
        });
        return revision.revision;
      } catch (error) {
        lastError = error;
        if (!isUniqueViolation(error)) break;
      }
    }
    throw lastError instanceof Error
      ? lastError
      : new Error("failed to create config revision");
  }

  /** Secret-free snapshot of the effective config for one device. */
  async snapshotFor(
    device: Device,
    network: Network,
    config: DesiredConfig,
    policyVersion: number | null,
  ): Promise<RevisionSnapshot> {
    const [approvedRoutes, deviceRoutes, peerRecords, exitTargetIds] =
      await Promise.all([
        approvedRoutesForNetwork(this.options.db, network.id),
        listDeviceRoutes(this.options.db, device.id),
        listNetworkPeerRecords(this.options.db, network.id),
        Promise.resolve(config.exitNodes),
      ]);
    const peerUrls = compilePeerUrls({
      targetDeviceId: device.id,
      targetMachineId: device.machineId,
      entries: peerRecords.map(({ peer, device: peerDevice }) => ({
        deviceId: peer.deviceId,
        url: peer.url,
        device: peerDevice
          ? {
              id: peerDevice.id,
              machineId: peerDevice.machineId,
              state: peerDevice.state,
              isHub: peerDevice.isHub,
              advertisedEndpoints: effectiveHubEndpoints(peerDevice),
            }
          : null,
      })),
      rendezvousEndpoints: network.useRendezvous
        ? (this.options.rendezvousEndpoints ?? [])
        : [],
      derpUrls: network.derpEnabled ? network.derpUrls : [],
    });
    const devices = await listDevicesInNetwork(this.options.db, network.id);
    const exitNodes = resolveExitNodeIps(
      { id: device.id, networkId: network.id },
      exitTargetIds,
      devices,
      approvedRoutes,
    );
    let compiledAcl: acl.Acl | undefined;
    if (this.options.compileAcl) {
      // Same input as the push service: the network's active policy.
      const version = activePolicyVersion(network);
      if (version > 0) {
        try {
          compiledAcl = await this.options.compileAcl(
            network,
            device.id,
            version,
            config.exitNodes,
          );
        } catch (error) {
          this.options.logger.warn("failed to compile a revision snapshot ACL", {
            deviceId: device.id,
            policyVersion: version,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
    }
    let wireGuardPortal:
      | {
          listenPort: number;
          clients: Array<{ name: string; virtualIpv4: string; groups: string[] }>;
        }
      | undefined;
    if (device.isHub && device.wgListenPort !== null) {
      const declared = new Set(
        (compiledAcl?.aclV1?.group?.declares ?? []).map(
          (entry) => entry.groupName,
        ),
      );
      const clients = await listWireguardClientsForHub(this.options.db, device.id);
      wireGuardPortal = {
        listenPort: device.wgListenPort,
        clients: clients.map((client) => ({
          name: client.name,
          virtualIpv4: client.virtualIpv4,
          groups: client.tags
            .map(tagGroupName)
            .filter((group) => declared.has(group)),
        })),
      };
    }
    return buildRevisionSnapshot({
      network: {
        networkName: network.networkName,
        ipv4Cidr: network.ipv4Cidr,
        accessMode: network.accessMode,
        magicDnsEnabled: network.magicDnsEnabled,
        p2pOnly: network.p2pOnly,
        useRendezvous: network.useRendezvous,
        secureMode: network.secureMode,
        secretRotatedAt: network.secretRotatedAt,
      },
      device: {
        id: device.id,
        hostname: device.hostname,
        dnsName: device.dnsName,
        virtualIpv4: device.virtualIpv4,
        isHub: device.isHub,
        listenPort: device.listenPort,
        lanIpv4s: device.lanIpv4s,
      },
      config,
      policyVersion,
      p2pOnly: effectiveP2pOnly(network, device.networkOverrides),
      peerUrls,
      acl: compiledAcl,
      approvedRoutes,
      deviceRoutes,
      exitNodes,
      ...(wireGuardPortal ? { wireGuardPortal } : {}),
    });
  }

}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "23505"
  );
}
