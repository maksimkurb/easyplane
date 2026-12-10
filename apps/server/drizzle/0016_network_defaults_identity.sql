-- Network defaults are inherited by every device, so they must never hold
-- per-device identity (virtual address, hostname, DHCP/network length)
-- or compiled per-device state (proxy CIDRs, routes, exit nodes,
-- SOCKS5, port forwards). An import used to copy the whole source device
-- config here, which handed that device's address to every device approved
-- afterwards. Keep only the fields a network may legitimately default.
UPDATE "networks" AS n
SET "default_config" = COALESCE((
	SELECT jsonb_object_agg(entry.key, entry.value)
	FROM jsonb_each(n."default_config") AS entry
	WHERE entry.key IN (
		'networkingMethod',
		'peerUrls',
		'publicServerUrl',
		'relayNetworkWhitelist',
		'listenerUrls',
		'mtu',
		'latencyFirst',
		'disableP2p',
		'relayData',
		'dataCompressAlgo',
		'noTun'
	)
), '{}'::jsonb)
WHERE jsonb_typeof(n."default_config") = 'object';--> statement-breakpoint
-- Repair revisions that carry another device's address (the address of a
-- device in the same network). `devices.virtual_ipv4` is the source of truth;
-- this migration never changes it. A revision for a device without an address
-- loses the foreign address instead of keeping a claim on it. Historical moves
-- to a no-longer-allocated address are left untouched: they are real history.
WITH stale AS (
	SELECT
		r."id",
		d."virtual_ipv4" AS own_address
	FROM "config_revisions" AS r
	JOIN "devices" AS d ON d."id" = r."device_id"
	WHERE jsonb_typeof(r."config") = 'object'
		AND jsonb_typeof(r."config" -> 'virtualIpv4') = 'string'
		AND EXISTS (
			SELECT 1
			FROM "devices" AS other
			WHERE other."network_id" = d."network_id"
				AND other."id" <> d."id"
				AND other."virtual_ipv4" = r."config" ->> 'virtualIpv4'
		)
		AND (
			d."virtual_ipv4" IS NULL
			OR d."virtual_ipv4" <> r."config" ->> 'virtualIpv4'
		)
)
UPDATE "config_revisions" AS r
SET "config" = CASE
	WHEN stale.own_address IS NULL THEN r."config" - 'virtualIpv4'
	ELSE jsonb_set(r."config", '{virtualIpv4}', to_jsonb(stale.own_address))
END
FROM stale
WHERE r."id" = stale."id";
