import type { DbExecutor } from "../db/repositories.js";
import {
  getActiveDeviation,
  getDeviceById,
  insertDeviation,
  listActiveDeviations,
  listDevicesInNetwork,
  approvedRoutesForNetwork,
  resolveDeviation,
  resolveDeviationsForField,
  updateDeviation,
  updateDevice,
} from "../db/repositories.js";
import type { Device, Network } from "../db/schema.js";
import { ipv4InCidr } from "../domain/ip.js";
import {
  EXIT_NODES_FIELD,
  normalizeExitNodeIps,
  resolveExitNodeIps,
  sameExitNodeList,
} from "../domain/exit-nodes.js";
import type { AuditService } from "./audit.js";
import type { Logger } from "../logger.js";

export interface ConfigBaseline {
  /** Revision the observation belongs to. */
  revision: number;
  /** Panel value (resolved virtual IPv4) at that revision. */
  panelExitNodes: string[];
  /** Last observed client value. */
  exitNodes: string[];
  /**
   * True when this baseline was adopted quietly on upgrade, so a client value
   * that already differs from the revision keeps working without appearing as
   * a change. Cleared as soon as the panel changes the setting.
   */
  quietCarry: boolean;
  /** A panel-side push is pending; suppress detection until it lands. */
  pendingPush: boolean;
  observedAt: string;
}

export interface DeviationDto {
  id: string;
  field: string;
  baseRevision: number;
  panelValue: unknown;
  clientValue: unknown;
  origin: "client" | "baseline";
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface DeviationServiceOptions {
  db: DbExecutor;
  audit: AuditService;
  logger: Logger;
}

export type DeviationMode = "observe" | "pre_push";

/**
 * Client-side differences from the current revision.
 *
 * Revisions only describe panel-side decisions. When a device reports a
 * different value for a device-owned field (stage 1: `exit_nodes`), the value
 * is kept here and overrides the revision on every push, without a push of its
 * own and without touching revision history. A client returning to the
 * revision value, or an admin changing/reverting the setting, resolves it.
 */
export class DeviationService {
  constructor(private readonly options: DeviationServiceOptions) {}

  readBaseline(device: Pick<Device, "configBaseline">): ConfigBaseline | null {
    const value = device.configBaseline;
    if (!value || typeof value !== "object") return null;
    const record = value as Record<string, unknown>;
    if (typeof record.revision !== "number") return null;
    return {
      revision: record.revision,
      panelExitNodes: Array.isArray(record.panelExitNodes)
        ? record.panelExitNodes.filter((entry): entry is string => typeof entry === "string")
        : [],
      exitNodes: Array.isArray(record.exitNodes)
        ? record.exitNodes.filter((entry): entry is string => typeof entry === "string")
        : [],
      quietCarry: record.quietCarry === true,
      pendingPush: record.pendingPush === true,
      observedAt:
        typeof record.observedAt === "string"
          ? record.observedAt
          : new Date(0).toISOString(),
    };
  }

  /** Baseline value carried silently after an upgrade, if still applicable. */
  private carriedExitNodes(
    baseline: ConfigBaseline | null,
    panelExitNodes: readonly string[],
  ): string[] | null {
    if (!baseline?.quietCarry) return null;
    if (!sameExitNodeList(baseline.panelExitNodes, panelExitNodes)) return null;
    if (sameExitNodeList(baseline.exitNodes, panelExitNodes)) return null;
    return baseline.exitNodes;
  }

  /**
   * Effective `exit_nodes` for a push: an active client deviation wins, then a
   * quiet upgrade carry, then the revision value.
   */
  async effectiveExitNodes(
    device: Device,
    latestConfig: Record<string, unknown>,
    network: Network,
  ): Promise<string[]> {
    const panel = await this.panelExitNodes(device, latestConfig, network);
    const deviation = await getActiveDeviation(
      this.options.db,
      device.id,
      EXIT_NODES_FIELD,
    );
    if (deviation) {
      const value = deviation.clientValue;
      if (Array.isArray(value)) return normalizeExitNodeIps(value as string[]);
    }
    return this.carriedExitNodes(this.readBaseline(device), panel) ?? panel;
  }

  /** Resolved virtual IPv4 addresses the current revision selects. */
  async panelExitNodes(
    device: Device,
    latestConfig: Record<string, unknown>,
    network: Network,
  ): Promise<string[]> {
    const storage = latestConfig.exitNodes;
    const targetIds = Array.isArray(storage)
      ? storage.filter((entry): entry is string => typeof entry === "string")
      : [];
    if (targetIds.length === 0) return [];
    const [devices, routes] = await Promise.all([
      listDevicesInNetwork(this.options.db, network.id),
      approvedRoutesForNetwork(this.options.db, network.id),
    ]);
    return resolveExitNodeIps(
      { id: device.id, networkId: network.id },
      targetIds,
      devices,
      routes,
    );
  }

  async list(deviceId: string): Promise<DeviationDto[]> {
    const rows = await listActiveDeviations(this.options.db, deviceId);
    return rows.map((row) => ({
      id: row.id,
      field: row.field,
      baseRevision: row.baseRevision,
      panelValue: row.panelValue,
      clientValue: row.clientValue,
      origin: row.origin,
      firstSeenAt: row.firstSeenAt.toISOString(),
      lastSeenAt: row.lastSeenAt.toISOString(),
    }));
  }

  /**
   * Marks the exit setting as panel-owned before a push. Detection is
   * suppressed until the push succeeds, so an echo of the previous value is
   * not mistaken for a new client change.
   */
  async expectPanelPush(device: Pick<Device, "id" | "configBaseline">): Promise<void> {
    const baseline = this.readBaseline(device);
    if (!baseline) return;
    await this.writeBaseline(device.id, { ...baseline, pendingPush: true });
  }

  /** The panel changed the field: its new revision wins over the deviation. */
  async clearForAdminChange(
    orgId: string,
    deviceId: string,
    field: string,
    userId: string,
    reason: string,
  ): Promise<void> {
    const resolved = await resolveDeviationsForField(
      this.options.db,
      deviceId,
      field,
      { resolution: "admin_changed", resolvedBy: userId },
    );
    if (resolved > 0) {
      await this.options.audit.record({
        orgId,
        actorUserId: userId,
        action: "device.config.deviation_cleared",
        targetType: "device",
        targetId: deviceId,
        metadata: { field, resolution: "admin_changed", reason },
      });
    }
  }

  /** Admin asks the panel value to be used again. */
  async revert(
    orgId: string,
    userId: string,
    deviceId: string,
    field: string,
  ): Promise<boolean> {
    const active = await getActiveDeviation(this.options.db, deviceId, field);
    if (!active) return false;
    await resolveDeviation(this.options.db, active.id, {
      resolution: "reverted",
      resolvedBy: userId,
    });
    const device = await getDeviceById(this.options.db, deviceId);
    const baseline = device ? this.readBaseline(device) : null;
    if (device && baseline) {
      // Suppress detection until the panel value is actually pushed; otherwise
      // the very next read would re-adopt the value the admin just reverted.
      await this.writeBaseline(deviceId, { ...baseline, pendingPush: true });
    }
    await this.options.audit.record({
      orgId,
      actorUserId: userId,
      action: "device.config.deviation_reverted",
      targetType: "device",
      targetId: deviceId,
      metadata: {
        field,
        panelValue: active.panelValue,
        clientValue: active.clientValue,
      },
    });
    return true;
  }

  /**
   * Compares a client report with the current revision.
   *
   * `observe` is the ordinary connected path (no push); `pre_push` runs right
   * before a push so a change made since the last check is not erased. Both
   * modes only act on device-owned fields and never create a revision.
   */
  async reconcileExitNodes(input: {
    device: Device;
    network: Network;
    latest: { revision: number; config: Record<string, unknown> };
    reported: { exitNodes?: readonly string[] } | undefined | null;
    mode: DeviationMode;
  }): Promise<{ changed: boolean }> {
    if (!input.reported) return { changed: false };
    const panel = await this.panelExitNodes(
      input.device,
      input.latest.config,
      input.network,
    );
    const client = normalizeExitNodeIps(input.reported.exitNodes).filter((ip) =>
      ipv4InCidr(ip, input.network.ipv4Cidr),
    );
    const baseline = this.readBaseline(input.device);
    const deviation = await getActiveDeviation(
      this.options.db,
      input.device.id,
      EXIT_NODES_FIELD,
    );

    if (baseline?.pendingPush && sameExitNodeList(client, panel)) {
      // The client already runs the panel value; the pending push is moot.
      if (deviation) {
        await resolveDeviation(this.options.db, deviation.id, {
          resolution: "client_returned",
        });
        await this.auditDeviation(input.device, "returned", panel, client);
      }
      await this.writeBaseline(input.device.id, {
        revision: input.latest.revision,
        panelExitNodes: panel,
        exitNodes: client,
        quietCarry: false,
        pendingPush: false,
        observedAt: new Date().toISOString(),
      });
      return { changed: true };
    }
    if (baseline?.pendingPush) return { changed: false };

    if (!baseline) {
      // Upgrade/first observation: a local value with no panel selection keeps
      // working silently; a panel selection wins. No deviation, no push.
      const quietCarry = panel.length === 0 && !sameExitNodeList(client, panel);
      await this.writeBaseline(input.device.id, {
        revision: input.latest.revision,
        panelExitNodes: panel,
        exitNodes: client,
        quietCarry,
        pendingPush: false,
        observedAt: new Date().toISOString(),
      });
      return { changed: quietCarry };
    }

    const panelChanged = !sameExitNodeList(baseline.panelExitNodes, panel);
    if (panelChanged) {
      // A panel-side revision changed the value; do not adopt the old client
      // value while it is being pushed.
      if (deviation) {
        await resolveDeviation(this.options.db, deviation.id, {
          resolution: "admin_changed",
        });
        await this.auditDeviation(input.device, "cleared", panel, client);
      }
      await this.writeBaseline(input.device.id, {
        revision: input.latest.revision,
        panelExitNodes: panel,
        exitNodes: client,
        quietCarry: false,
        pendingPush: input.mode === "pre_push",
        observedAt: new Date().toISOString(),
      });
      return { changed: true };
    }

    if (sameExitNodeList(client, panel)) {
      if (deviation) {
        await resolveDeviation(this.options.db, deviation.id, {
          resolution: "client_returned",
        });
        await this.auditDeviation(input.device, "returned", panel, client);
      }
      await this.writeBaseline(input.device.id, {
        revision: input.latest.revision,
        panelExitNodes: panel,
        exitNodes: client,
        quietCarry: false,
        pendingPush: false,
        observedAt: new Date().toISOString(),
      });
      return { changed: Boolean(deviation) };
    }

    if (deviation) {
      const value = Array.isArray(deviation.clientValue)
        ? normalizeExitNodeIps(deviation.clientValue as string[])
        : [];
      if (!sameExitNodeList(value, client)) {
        await updateDeviation(this.options.db, deviation.id, {
          baseRevision: input.latest.revision,
          panelValue: panel,
          clientValue: client,
          lastSeenAt: new Date(),
        });
        await this.auditDeviation(input.device, "changed", panel, client);
      } else {
        await updateDeviation(this.options.db, deviation.id, {
          lastSeenAt: new Date(),
        });
      }
      await this.writeBaseline(input.device.id, {
        revision: input.latest.revision,
        panelExitNodes: panel,
        exitNodes: client,
        quietCarry: false,
        pendingPush: false,
        observedAt: new Date().toISOString(),
      });
      return { changed: false };
    }

    if (baseline.quietCarry) {
      // Keep the value adopted at upgrade without surfacing it as a change.
      await this.writeBaseline(input.device.id, {
        revision: input.latest.revision,
        panelExitNodes: panel,
        exitNodes: client,
        quietCarry: true,
        pendingPush: false,
        observedAt: new Date().toISOString(),
      });
      return { changed: false };
    }

    await insertDeviation(this.options.db, {
      orgId: input.device.orgId,
      networkId: input.device.networkId,
      deviceId: input.device.id,
      field: EXIT_NODES_FIELD,
      baseRevision: input.latest.revision,
      panelValue: panel,
      clientValue: client,
      origin: "client",
    });
    await this.auditDeviation(input.device, "observed", panel, client);
    await this.writeBaseline(input.device.id, {
      revision: input.latest.revision,
      panelExitNodes: panel,
      exitNodes: client,
      quietCarry: false,
      pendingPush: false,
      observedAt: new Date().toISOString(),
    });
    return { changed: true };
  }

  /**
   * Stores what the client reported after a successful push (or the compiled
   * value when the read is unavailable). This is the baseline the next
   * observation is compared to; it is never a revision.
   */
  async recordPostPush(input: {
    device: Device;
    revision: number;
    panelExitNodes: string[];
    reportedExitNodes?: readonly string[] | null;
  }): Promise<void> {
    const observed =
      input.reportedExitNodes !== undefined && input.reportedExitNodes !== null
        ? normalizeExitNodeIps(input.reportedExitNodes)
        : input.panelExitNodes;
    await this.writeBaseline(input.device.id, {
      revision: input.revision,
      panelExitNodes: input.panelExitNodes,
      exitNodes: observed,
      quietCarry: false,
      pendingPush: false,
      observedAt: new Date().toISOString(),
    });
  }

  private async writeBaseline(
    deviceId: string,
    baseline: ConfigBaseline,
  ): Promise<void> {
    await updateDevice(this.options.db, deviceId, {
      configBaseline: baseline as unknown as Record<string, unknown>,
    });
  }

  private async auditDeviation(
    device: Device,
    outcome: "observed" | "changed" | "returned" | "cleared",
    panel: readonly string[],
    client: readonly string[],
  ): Promise<void> {
    const action =
      outcome === "observed"
        ? "device.config.deviation_observed"
        : outcome === "changed"
          ? "device.config.deviation_changed"
          : outcome === "returned"
            ? "device.config.deviation_returned"
            : "device.config.deviation_cleared";
    await this.options.audit.record({
      orgId: device.orgId,
      actorType: "device",
      action,
      targetType: "device",
      targetId: device.id,
      metadata: {
        field: EXIT_NODES_FIELD,
        panelValue: panel,
        clientValue: client,
      },
    });
  }
}
