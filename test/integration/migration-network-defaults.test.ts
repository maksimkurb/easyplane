import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createEmptyTestDatabase, type TestDatabase } from "../support/database.js";

/**
 * The network-defaults identity migration drops per-device fields an older
 * build stored in `networks.default_config` and repairs revisions that claimed
 * another device's address. `devices.virtual_ipv4` must never change.
 */

const DRIZZLE = join(import.meta.dirname, "../../apps/server/drizzle");

function statements(file: string): string[] {
  return readFileSync(join(DRIZZLE, file), "utf8")
    .split("--> statement-breakpoint")
    .map((statement) => statement.trim())
    .filter(Boolean);
}

async function apply(database: TestDatabase, file: string): Promise<void> {
  for (const statement of statements(file)) {
    await database.pool.query(statement);
  }
}

const ORG = "20000000-0000-4000-8000-000000000001";
const NETWORK = "20000000-0000-4000-8000-000000000002";
const DEVICE_A = "20000000-0000-4000-8000-000000000003";
const DEVICE_B = "20000000-0000-4000-8000-000000000004";
const DEVICE_C = "20000000-0000-4000-8000-000000000005";

describe("migration: network defaults lose device identity", () => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await createEmptyTestDatabase();
    await apply(database, "0000_init.sql");

    await database.pool.query(
      `INSERT INTO organisations (id, name, slug) VALUES ($1, 'Org', 'org')`,
      [ORG],
    );
    await database.pool.query(
      `INSERT INTO networks
        (id, org_id, name, network_name, secret_ciphertext, ipv4_cidr, default_config)
       VALUES ($1, $2, 'Lab', 'lab', 'ciphertext', '10.144.144.0/24', $3::jsonb)`,
      [
        NETWORK,
        ORG,
        JSON.stringify({
          noTun: true,
          mtu: 1400,
          peerUrls: ["tcp://relay.example.com:11010"],
          // Everything below is one device's identity/compiled state.
          virtualIpv4: "10.144.144.3",
          hostname: "owrt-h3",
          dhcp: true,
          networkLength: 16,
          listenerUrls: ["tcp://0.0.0.0:11010"],
          proxyCidrs: ["192.168.1.0/24"],
          routes: ["192.168.1.0/24"],
          acceptRoutes: true,
          exitNodes: ["0f0e0d0c-0b0a-4908-8706-050403020100"],
        }),
      ],
    );
    for (const [id, machineId, ip] of [
      [DEVICE_A, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "10.144.144.2"],
      [DEVICE_B, "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", "10.144.144.3"],
      [DEVICE_C, "cccccccc-cccc-4ccc-8ccc-cccccccccccc", null],
    ] as const) {
      await database.pool.query(
        `INSERT INTO devices
          (id, org_id, network_id, machine_id, hostname, state, virtual_ipv4)
         VALUES ($1, $2, $3, $4, $5, 'approved', $6)`,
        [id, ORG, NETWORK, machineId, id === DEVICE_C ? "pending-node" : "node", ip],
      );
    }

    const revisions: Array<[string, string, number, Record<string, unknown>]> = [
      // A revision that inherited device B's address from the defaults.
      ["30000000-0000-4000-8000-000000000001", DEVICE_A, 1, { virtualIpv4: "10.144.144.3", noTun: true }],
      // A real historical move to an address nobody holds now: untouched.
      ["30000000-0000-4000-8000-000000000002", DEVICE_A, 2, { virtualIpv4: "10.144.144.99" }],
      // The device's own address: untouched.
      ["30000000-0000-4000-8000-000000000003", DEVICE_A, 3, { virtualIpv4: "10.144.144.2" }],
      // Device B's revision claimed device A's address.
      ["30000000-0000-4000-8000-000000000004", DEVICE_B, 1, { virtualIpv4: "10.144.144.2" }],
      // A device without an address must not keep a foreign claim.
      ["30000000-0000-4000-8000-000000000005", DEVICE_C, 1, { virtualIpv4: "10.144.144.2", noTun: true }],
    ];
    for (const [id, deviceId, revision, config] of revisions) {
      await database.pool.query(
        `INSERT INTO config_revisions
          (id, org_id, network_id, device_id, revision, config, source)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'approval')`,
        [id, ORG, NETWORK, deviceId, revision, JSON.stringify(config)],
      );
    }

    await apply(database, "0016_network_defaults_identity.sql");
  });

  afterAll(async () => {
    await database?.drop();
  });

  it("keeps only network-scoped default config values", async () => {
    const row = await database.pool.query(
      `SELECT default_config FROM networks WHERE id = $1`,
      [NETWORK],
    );
    expect(row.rows[0].default_config).toEqual({
      noTun: true,
      mtu: 1400,
      peerUrls: ["tcp://relay.example.com:11010"],
      listenerUrls: ["tcp://0.0.0.0:11010"],
    });
  });

  it("never changes devices.virtual_ipv4", async () => {
    const rows = await database.pool.query(
      `SELECT id, virtual_ipv4 FROM devices WHERE network_id = $1 ORDER BY virtual_ipv4 NULLS LAST`,
      [NETWORK],
    );
    expect(rows.rows).toEqual([
      { id: DEVICE_A, virtual_ipv4: "10.144.144.2" },
      { id: DEVICE_B, virtual_ipv4: "10.144.144.3" },
      { id: DEVICE_C, virtual_ipv4: null },
    ]);
  });

  it("replaces a foreign revision address with the device's own", async () => {
    const rows = await database.pool.query(
      `SELECT device_id, revision, config FROM config_revisions ORDER BY device_id, revision`,
    );
    const byDevice = new Map(
      rows.rows.map((row) => [
        `${row.device_id}:${row.revision}`,
        row.config as Record<string, unknown>,
      ]),
    );
    expect(byDevice.get(`${DEVICE_A}:1`)).toMatchObject({
      virtualIpv4: "10.144.144.2",
      noTun: true,
    });
    // A genuine historical move is history, not a foreign claim.
    expect(byDevice.get(`${DEVICE_A}:2`)).toMatchObject({
      virtualIpv4: "10.144.144.99",
    });
    expect(byDevice.get(`${DEVICE_A}:3`)).toMatchObject({
      virtualIpv4: "10.144.144.2",
    });
    expect(byDevice.get(`${DEVICE_B}:1`)).toMatchObject({
      virtualIpv4: "10.144.144.3",
    });
    // A device without an address loses the claim instead of keeping it.
    expect(byDevice.get(`${DEVICE_C}:1`)).not.toHaveProperty("virtualIpv4");
    expect(byDevice.get(`${DEVICE_C}:1`)).toMatchObject({ noTun: true });
  });
});
