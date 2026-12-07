# Покрытие конфигурации EasyTier в EasyPlane

Аудит: какие возможности EasyTier вообще существуют в конфиге, какие из них
доставляет config-server, что из этого есть в панели и что делать с остальным.

- EasyPlane: `origin/main` = `0bb26e6` (2026-12-05).
- EasyTier: закреплённый `81487c363a56779e745eae927e130a813535c71e`
  (`Cargo.toml` = 2.6.4, 2026-08-24). Сверка с последним локальным `main` =
  `d6b98c1b` (`easytier/ Cargo.toml` = 2.7.0, 2026-11-15).
- Форк пользователя `2.7.1-0d9c52b1` в чекауте отсутствует, тегов и коммита
  нет — всё, что о нём сказано ниже, помечено как непроверенное.
- Метод: только чтение исходников (`git show <commit>:<path>`), без запуска,
  без кластера и без записи в EasyTier.

Источники, по которым перечислены поля:

| источник | путь на пине |
| --- | --- |
| TOML-модель (`ConfigLoader`) | `easytier-core/src/config/toml.rs` (`struct Config`) |
| Конвертер «config-server → TOML» | `easytier-core/src/config/api_input.rs` (`gen_config`) |
| Обратный конвертер (отчёт клиента) | `easytier-core/src/config/api.rs`, `api_input.rs` (`new_from_config`) |
| `NetworkConfig` | `easytier-proto/proto/api_manage.proto` |
| `FlagsInConfig` | `easytier-proto/proto/common.proto` |
| ACL | `easytier-proto/proto/acl.proto` |
| CLI | `easytier/src/core.rs` (`struct Cli`, `LoggingOptions`, `RpcPortalOptions`) |
| VPN-портал | `easytier-core/src/config/toml.rs` (`VpnPortalConfig`), `api_input.rs` |
| Прокси-сети и mapped CIDR | `toml.rs` (`ProxyNetworkConfig`), `api_input.rs::add_proxy_network_to_config` |
| Порты/форварды | `api_input.rs` (`port_forwards`), `toml.rs` (`PortForwardConfig`) |
| Whitelists | `easytier-core/src/config/peers.rs` (генерируются из ACL) |

## 1. Правило доставки (одно предложение, без него матрица не читается)

`gen_config` начинает с `TomlConfigLoader::default()` и `gen_default_flags()`,
применяет только поля `NetworkConfig`, а панель всегда пушит
`RunNetworkInstance{overwrite: true}` (`apps/server/src/services/push-service.ts`).
Значит:

- поле, которого нет в `NetworkConfig`, при каждом пуше **сбрасывается к
  дефолту EasyTier**, а не «остаётся как было»;
- поле, которое есть в `NetworkConfig`, но панель его не заполняет,
  тоже получает дефолт, потому что `gen_config` не читает файл клиента;
- «доставляемо» ниже = есть в `NetworkConfig` **и** читается `gen_config`.

`core_config.proto` (`CoreConfig`/`RouteConfig`/`PeerPolicyConfig`/`TrafficConfig`)
— внутреннее нормализованное представление, а не входной формат: его поля
(`foreign_networks`, `encryption_required`, `advertised_routes`) выводятся из
флагов, ACL и credentials. Отдельных пользовательских ручек там нет. «Чужие
сети» (foreign network) — тоже рантайм-состояние релея, а не поле конфига: ими
управляют `relay_network_whitelist` и `managed_credentials`.

## 2. Легенда статусов

| статус | значение | счётный бакет |
| --- | --- | --- |
| **UI** | доставляется, есть элемент управления в панели | покрыто в UI |
| **RAW** | доставляется, но задаётся только JSON-телом `POST /api/devices/:id/revisions`; в UI постоянного редактора нет (JSON в истории — только чтение) | только raw |
| **DROP** | доставляется, но панель не хранит и не отправляет вообще | не вынесено (гэп) |
| **NO** | config-server не может доставить | недоставляемо |
| **LOCK** | доставляется или производное, но выносить в UI нельзя/незачем | намеренно не выносим |

`Drift` = сравнивается ли поле в `configMatchesDesired`
(`apps/server/src/domain/desired-config.ts`). Прочерк — поле не пушится,
сравнивать нечего. Для `DROP`-полей drift-сравнения нет by definition.

Класс риска — из `docs/design/client-proposals.md` §3: `устройство` /
`спросить` / `панель`; `—` — класс не назначен (не пользовательская настройка).

## 3. Матрица

### A. Адресация и идентичность

| # | Поле (toml / NetworkConfig / Flags) | Что делает | Статус | Панель сегодня | Drift | Область | Класс |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A1 | `instance_id` / `instance_id` | id инстанса EasyTier на устройстве | **LOCK** | детерминированный UUID от сети и устройства (`push-service.ts::instanceIdFor`) | — | устройство | — |
| A2 | `hostname` / `hostname` | имя узла, основа MagicDNS | **UI** | переименование на странице устройства (`DeviceRenameDialog`) | да | устройство | панель |
| A3 | `ipv4` / `virtual_ipv4` | адрес устройства в overlay | **LOCK** | выдаётся при одобрении из CIDR сети и перекрывает значение в ревизии | да | устройство | панель |
| A4 | `network_length` / `network_length` | префикс overlay | **RAW** | схема принимает; по умолчанию из `networks.ipv4_cidr`, UI нет | да | устройство | панель |
| A5 | `dhcp` / `dhcp` | просить адрес у пиров | **RAW** | схема принимает; по умолчанию панель выдаёт фиксированный адрес, UI нет | да | устройство | панель |
| A6 | `ipv6` (виртуальный IPv6) | IPv6-адрес в overlay | **NO** | нет | — | устройство | — |
| A7 | `ipv6_public_addr_provider` | раздавать публичные IPv6-префиксы другим | **DROP** | нет | — | устройство | спросить |
| A8 | `ipv6_public_addr_auto` | автоматически определять публичный IPv6 | **DROP** | нет | — | устройство | устройство |
| A9 | `ipv6_public_addr_prefix` | префикс для раздачи | **DROP** | нет | — | устройство | спросить |
| A10 | `netns` | запуск в network namespace | **NO** | нет | — | устройство | — |
| A11 | `instance_name` | имя инстанса в списке менеджера | **LOCK** | `gen_config` ставит имя сети; отдельного имени нет | — | устройство | — |

### B. Членство, пиры, слушатели

| # | Поле | Что делает | Статус | Панель сегодня | Drift | Область | Класс |
| --- | --- | --- | --- | --- | --- | --- | --- |
| B1 | `network_identity.network_name` / `network_name` | имя сети EasyTier | **LOCK** | создаётся панелью, показывается только для чтения | да | сеть | панель |
| B2 | `network_identity.network_secret` / `network_secret` | общий секрет сети | **UI** | раздел «Безопасность»: показать/ротировать | да | сеть | панель |
| B3 | `networking_method` / `networking_method` | PublicServer / Manual / Standalone | **RAW** | схема принимает; при наличии пиров компилятор принудительно ставит Manual; UI нет | — | устройство | панель |
| B4 | `public_server_url` / `public_server_url` | единственный публичный пир для PublicServer | **RAW** | схема принимает, UI нет; работает только при `networking_method=publicServer` и без пиров | — | устройство | панель |
| B5 | `[[peer]] uri` / `peer_urls` | пиры, к которым подключаться | **UI** | карточка «Пиры» в настройках сети (URL + устройства-хабы) | да | сеть | панель |
| B6 | `[[peer]] peer_public_key` / `peers[].peer_public_key` | pin открытого ключа пира | **DROP** | импорт прямо помечает как unsupported (`import/draft.ts`) | — | сеть | панель |
| B7 | `listeners` (порт) / `listener_urls` | порт, который слушает устройство | **UI** | карточка хаба: «Порт прослушивания» + tcp/udp компилируются (`hub.ts`) | да | устройство | панель |
| B8 | `listeners` (доп. URL: ws/wss/quic/wg) / `listener_urls` | дополнительные транспорты | **RAW** | своего контрола нет; в JSON ревизии принимается | да | устройство | спросить |
| B9 | `mapped_listeners` / `mapped_listeners` | публичные адреса, которые слушают другие | **DROP** | нет | — | устройство | спросить |
| B10 | `flags.default_protocol` | протокол по умолчанию для исходящих | **NO** | нет поля в `NetworkConfig` | — | устройство | — |
| B11 | `advanced_settings` / `advanced_settings` | мёртвое поле (ядро его не читает) | **NO** | нет | — | — | — |
| B12 | `[source]` / `ConfigSource` | кто владеет конфигом: user/web | **LOCK** | панель отправляет `ConfigSourceWeb` | — | — | — |

### C. Маршрутизация, прокси, релеи

| # | Поле | Что делает | Статус | Панель сегодня | Drift | Область | Класс |
| --- | --- | --- | --- | --- | --- | --- | --- |
| C1 | `proxy_network.cidr` / `proxy_cidrs` | объявить подсеть и проксировать её | **UI** | заявка «подсеть» на странице устройства + одобрение в сети | да | устройство | спросить |
| C2 | `proxy_network.mapped_cidr` / `proxy_cidrs` (`cidr->mapped`) | переотобразить чужую подсеть в другой CIDR | **DROP** | модель маршрутов знает только `cidr` | — | устройство | спросить |
| C3 | `proxy_network.allow` | фильтр протоколов для прокси-сети | **NO** | `gen_config` его не читает, в `NetworkConfig` его нет | — | — | — |
| C4 | `routes` + `enable_manual_routes` / `routes` + `enable_manual_routes` | установить маршруты к overlay | **UI** | чекбокс «Принимать маршруты» (`device-routes-card.tsx`) | да | устройство | панель |
| C5 | `exit_nodes` / `exit_nodes` | куда отправлять интернет-трафик (приоритетный список) | **UI** | селектор «Выход в интернет» + deviation (`device-exit-card.tsx`) | да (порядок) | устройство | устройство |
| C6 | `flags.enable_exit_node` / `enable_exit_node` | быть выходом в интернет для других | **UI** | заявка «выход» + одобрение админом | да | устройство | спросить |
| C7 | `socks5_proxy` / `enable_socks5` + `socks5_port` | SOCKS5-портал на устройстве | **DROP** | нет | — | устройство | панель |
| C8 | `[[port_forward]]` / `port_forwards` | проброс порта LAN ↔ overlay | **DROP** | нет | — | устройство | панель |
| C9 | `flags.relay_network_whitelist` / `enable_relay_network_whitelist` + `relay_network_whitelist` | какие сети это устройство ретранслирует | **RAW** | нет контрола; схема принимает, компилятор пушит | нет | устройство | панель |
| C10 | `flags.disable_relay_data` / `disable_relay_data` | не пересылать чужой трафик | **DROP** | нет | — | устройство | спросить |
| C11 | `flags.relay_all_peer_rpc` / `relay_all_peer_rpc` | ретранслировать RPC всех пиров | **DROP** | нет | — | устройство | спросить |
| C12 | `flags.enable_udp_broadcast_relay` / `enable_udp_broadcast_relay` | ретранслировать broadcast (LAN-обнаружение) | **DROP** | нет | — | устройство | спросить |
| C13 | `flags.p2p_only` / `p2p_only` | не использовать релей | **UI** | тумблер «Только напрямую» в настройках сети | да | сеть | панель |
| C14 | `flags.disable_p2p` / `disable_p2p` | не строить прямые соединения | **RAW** | есть в схеме и пуше, контрола нет | нет | устройство | устройство |
| C15 | `flags.need_p2p` | требовать p2p для маршрута | **DROP** | нет | — | устройство | устройство |
| C16 | `flags.lazy_p2p` | ленивое построение p2p | **DROP** | нет | — | устройство | устройство |
| C17 | `flags.disable_upnp` | не открывать порт через UPnP | **DROP** | нет | — | устройство | устройство |

### D. Транспорт и связность

| # | Поле | Что делает | Статус | Панель сегодня | Drift | Область | Класс |
| --- | --- | --- | --- | --- | --- | --- | --- |
| D1 | `flags.disable_tcp_hole_punching` / `disable_tcp_hole_punching` | выключить TCP hole punching | **DROP** | нет | — | устройство | устройство |
| D2 | `flags.disable_udp_hole_punching` / `disable_udp_hole_punching` | выключить UDP hole punching | **DROP** | нет | — | устройство | устройство |
| D3 | `flags.disable_sym_hole_punching` / `disable_sym_hole_punching` | считать symmetric NAT конусным | **DROP** | нет | — | устройство | устройство |
| D4 | `flags.enable_kcp_proxy` / `enable_kcp_proxy` | превращать TCP в KCP | **DROP** | нет | — | устройство | устройство |
| D5 | `flags.disable_kcp_input` / `disable_kcp_input` | не принимать KCP | **DROP** | нет | — | устройство | устройство |
| D6 | `flags.disable_relay_kcp` | не ретранслировать KCP | **NO** | нет поля в `NetworkConfig` | — | устройство | — |
| D7 | `flags.enable_relay_foreign_network_kcp` | ретранслировать KCP чужих сетей | **NO** | нет поля | — | устройство | — |
| D8 | `flags.enable_quic_proxy` / `enable_quic_proxy` | превращать TCP в QUIC | **DROP** | нет | — | устройство | устройство |
| D9 | `flags.disable_quic_input` / `disable_quic_input` | не принимать QUIC | **DROP** | нет | — | устройство | устройство |
| D10 | `flags.disable_relay_quic` | не ретранслировать QUIC | **NO** | нет поля | — | устройство | — |
| D11 | `flags.enable_relay_foreign_network_quic` | ретранслировать QUIC чужих сетей | **NO** | нет поля | — | устройство | — |
| D12 | `quic_listen_port` | порт QUIC | **NO** | deprecated, `gen_config` игнорирует; порт задаётся listener-URL | — | устройство | — |
| D13 | `flags.use_smoltcp` / `use_smoltcp` | userspace TCP-стек (Android) | **DROP** | нет | — | устройство | устройство |
| D14 | `flags.bind_device` / `bind_device` | биндить сокеты к устройству | **DROP** | нет; дефолт `true` | — | устройство | устройство |
| D15 | `flags.socket_mark` / `socket_mark` | SO_MARK на исходящих сокетах (Linux) | **DROP** | нет | — | устройство | устройство |
| D16 | `flags.multi_thread` / `multi_thread` | многопоточный рантайм | **DROP** | нет; дефолт `true` | — | устройство | устройство |
| D17 | `flags.multi_thread_count` | число потоков | **NO** | нет поля | — | устройство | — |
| D18 | `flags.latency_first` / `latency_first` | выбирать путь по задержке | **RAW** | есть в схеме и пуше, контрола нет | нет | устройство | устройство |
| D19 | `flags.mtu` / `mtu` | MTU TUN-интерфейса | **RAW** | есть в схеме и пуше, контрола нет; кросс-поле `revision-snapshot` его хранит | нет | устройство | устройство |
| D20 | `flags.dev_name` / `dev_name` | имя TUN-устройства | **DROP** | нет | — | устройство | устройство |
| D21 | `flags.instance_recv_bps_limit` / `instance_recv_bps_limit` | лимит входящего трафика инстанса | **DROP** | нет | — | устройство | устройство |
| D22 | `flags.foreign_relay_bps_limit` | лимит ретрансляции чужих сетей | **NO** | нет поля | — | устройство | — |

### E. Криптография, DNS, ACL

| # | Поле | Что делает | Статус | Панель сегодня | Drift | Область | Класс |
| --- | --- | --- | --- | --- | --- | --- | --- |
| E1 | `flags.enable_encryption` / `disable_encryption` | шифрование трафика | **DROP** | нет; дефолт — включено | — | устройство | панель |
| E2 | `flags.encryption_algorithm` / `encryption_algorithm` | xor / aes-gcm / aes-256-gcm / chacha20 | **DROP** | нет | — | устройство | панель |
| E3 | `flags.data_compress_algo` / `data_compress_algo` | none / zstd | **DROP** | нет | — | устройство | устройство |
| E4 | `[secure_mode]` / `secure_mode` | Noise-режим и ключ устройства | **UI** | режим доступа сети (общий секрет / credentials) | да (public key) | сеть | панель |
| E5 | `credential_file` / `credential_file` | файл с ключом-креденшелом | **DROP** | нет; панель даёт ключ через `secure_mode.local_private_key` | — | устройство | панель |
| E6 | `[[managed_credentials]]` / `managed_credentials` | доверенные ключи на анкоре | **LOCK** | выдаются панелью (credentials) | да | сеть | панель |
| E7 | `flags.accept_dns` / `enable_magic_dns` | принимать DNS-имена сети | **UI** | тумблер MagicDNS в настройках сети | да | сеть | устройство |
| E8 | `flags.tld_dns_zone` | зона MagicDNS | **NO** | нет поля на пине; панель хранит зону только для UI и просит `--tld-dns-zone` вручную | — | сеть | — |
| E9 | `[acl]` / `acl` | правила доступа | **UI** | вкладка «Доступ»: правила, цепочки, rate/burst/stateful | да | сеть | панель |
| E10 | `tcp_whitelist` | авто-ACL по TCP-портам | **NO** | нет поля; выражается правилом inbound в политике | — | устройство | — |
| E11 | `udp_whitelist` | авто-ACL по UDP-портам | **NO** | то же | — | устройство | — |
| E12 | `stun_servers` | свои STUN-серверы | **NO** | нет поля | — | устройство | — |
| E13 | `stun_servers_v6` | свои STUN v6 | **NO** | нет поля | — | устройство | — |
| E14 | `tcp_stun_servers` | STUN по TCP | **NO** | нет поля | — | устройство | — |

ACL покрыт полностью: компилятор политики задаёт `protocol`, `ports`,
`source_ports`, `source_ips`/`destination_ips`, `source_groups`/
`destination_groups`, `action`, `rate_limit`, `burst_limit`, `stateful`,
`priority`, `description`, `chain.enabled` и `default_action`. `acl.proto`
объявляет ещё `TimeWindow`, но `Rule` на него не ссылается — поле мёртвое на
пине.

### F. Портал и локальные сервисы

| # | Поле | Что делает | Статус | Панель сегодня | Drift | Область | Класс |
| --- | --- | --- | --- | --- | --- | --- | --- |
| F1 | `[vpn_portal_config]` / `vpn_portal_config` | WireGuard-портал на хабе | **UI** | карточка WireGuard-клиентов (порт, клиенты, группы) | да | устройство | панель |
| F2 | `enable_vpn_portal` (legacy) | старый портал | **NO** | `gen_config` возвращает ошибку при `true` | — | — | — |
| F3 | `vpn_portal_listen_port` (legacy) | порт старого портала | **NO** | deprecated | — | — | — |
| F4 | `vpn_portal_client_network_addr` (legacy) | пул старого портала | **NO** | deprecated | — | — | — |
| F5 | `vpn_portal_client_network_len` (legacy) | длина пула | **NO** | deprecated | — | — | — |
| F6 | `--rpc-portal` | локальный RPC-портал (easytier-cli/GUI) | **NO** | нет в TOML и `NetworkConfig`, только CLI | — | — | — |
| F7 | `--rpc-portal-whitelist` | кто может в RPC-портал | **NO** | только CLI | — | — | — |

### G. Логирование

| # | Поле | Что делает | Статус | Панель сегодня | Drift | Область | Класс |
| --- | --- | --- | --- | --- | --- | --- | --- |
| G1 | `[file_logger]` | файловые логи клиента | **NO** | `TomlConfig` таблицу не читает; работает только CLI-опция | — | — | — |
| G2 | `[console_logger]` | уровень консольных логов | **NO** | то же | — | — | — |

## 4. CLI-опции, которые не являются конфигом

Не входят в матрицу: `--config-server`, `--machine-id`, `--config-file`,
`--config-dir`, `--no-listener`, `--daemon`, `--disable-env-parsing`,
`--check-config`, `--generate-completions`, `--credential` (одноразовый токен
регистрации), логирование (`--file-log-*`, `--console-log-level`), RPC-портал.
Это транспорт и режим запуска, а не настройки overlay; панель их не касается.
`--vpn-portal`, `--vpn-portal-client`, `--vpn-portal-client-group`,
`--vpn-portal-private-key` — CLI-форма уже покрытого `vpn_portal_config`.
`--peers`/`--external-node`, `--listeners`, `--proxy-networks`,
`--port-forward`, `--exit-nodes`, `--manual-routes` — CLI-формы строк B5, B7/B8,
C1, C8, C5 и C4; отдельных полей не добавляют.

## 5. Сводка

Итого **85** полей конфигурации (TOML + `FlagsInConfig` + поля `NetworkConfig`,
которых нет в TOML; deprecated-поля портала и `quic_listen_port` включены
отдельными строками).

| бакет | сколько | что это |
| --- | --- | --- |
| покрыто в UI | 13 | A2, B2, B5, B7, C1, C4, C5, C6, C13, E4, E7, E9, F1 |
| только raw (схема принимает и пушит) | 9 | A4, A5, B3, B4, B8, C9, C14, D18, D19 |
| доставляемо, но не вынесено вообще (`DROP`) | 31 | основной гэп: схема их даже не принимает |
| недоставляемо config-server'ом (`NO`) | 26 | нужен апстрим/форк или замена механикой панели |
| намеренно не выносим (`LOCK`) | 6 | A1, A3, A11, B1, B12, E6 |

По областям: 64 поля — per-device, 10 — per-network, 11 — без пользовательской
области (служебные, deprecated или недостижимые в принципе).

Ключевой вывод: **панель закрывает только 22 из 85 полей** (13 UI + 9 raw),
причём 9 из них — только через API/JSON. 31 поле config-server доставить может, но
панель их не хранит: **каждый пуш сбрасывает их к дефолту EasyTier**. Ещё 26
полей не доставит даже идеальная панель на этом пине.

## 6. Гэп-анализ

### (a) Стоит добавить в UI

Приоритет — для одного админа с домашней сетью OpenWrt-роутеров, серверов и
телефона. «Рестарт» = пуш пересоздаёт инстанс (`RunNetworkInstance`), overlay
рвётся на секунды; отдельного «мягкого» применения нет.

| приоритет | поле | почему | где | контрол | дефолт / валидация | риск | рестарт |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `mtu` | PPPoE и WireGuard на OpenWrt/телефоне требуют MTU ниже дефолтных 1380; сейчас правится только JSON | страница устройства, карточка настроек; + дефолт сети | число, пусто = дефолт | 576..9000, целое | устройство | да |
| 2 | `port_forwards` | серверы/NAS за роутером недоступны из overlay; сейчас невозможно | страница устройства, таблица | bind `ip:port` → dst `ip:port`, протокол tcp/udp | IP из LAN или 0.0.0.0, порт 1..65535 | панель | да |
| 3 | `socks5_proxy` (`enable_socks5`+`socks5_port`) | телефон/ноут получают LAN через сервер; `gen_config` биндит `0.0.0.0` | страница устройства | тумблер + порт | 1024..65535, занятость не проверить | панель | да |
| 4 | `relay_network_whitelist` + `relay_all_peer_rpc` + `disable_relay_data` | вторая сеть/гости: кому этот узел ретранслирует | настройки сети, новая секция «Дополнительно» | chips-список + 2 тумблера | шаблоны имён сетей, `*` = все | панель (whitelist), спросить (флаги) | да |
| 5 | доп. `listener_urls` (ws/wss/quic/wg) | OpenWrt за прокси/DDNS, несколько транспортов | страница устройства | список URL | схемы tcp/udp/ws/wss/quic/wg/faketcp, порт 1..65535 | спросить | да |
| 6 | `mapped_listeners` | публичный адрес за NAT, когда автопорт хаба не подходит | карточка хаба, рядом с адресами | список URL | те же схемы | спросить | да |
| 7 | `disable_p2p`, `latency_first` | дешёвые тумблеры качества связи | страница устройства | 2 тумблера | булево | устройство | да |
| 8 | `tld_dns_zone` | сейчас зона MagicDNS не доезжает, нужен `--tld-dns-zone` на каждом клиенте | настройки сети → DNS | поле уже есть в UI, но не доставляется; после форка — доставлять | 3..200 символов, DNS-зона | панель | да |
| 9 | `ipv6_public_addr_*` | если появится IPv6 в overlay | страница устройства | тумблер + префикс | CIDR v6 | спросить | да |
| 10 | `encryption_algorithm`, `data_compress_algo` | совместимость с парком клиентов | настройки сети (только если реально нужно) | селект | `aes-gcm|aes-256-gcm|chacha20|xor`, `none|zstd` | панель | да |

Пункт 8 требует либо форка, либо апстрима ≥ 2.7.0 (см. §7).

### (b) Достаточно raw-редактора

Но «raw» сейчас не работает ни для одного из них: `desiredConfigSchema`
strict, поэтому неизвестный ключ — ошибка 400. Чтобы raw был реальным,
нужно расширить схему и `buildNetworkConfig`, иначе поле так и останется
`DROP`. Кроме того, «raw» сегодня — это API, а не UI: диалог «Новая ревизия»
умеет только `noTun`, а JSON в истории доступен лишь для чтения
(`device-history-card.tsx`). Если raw-поля остаются, нужен редактор JSON
ревизии в том же диалоге.

| поле | почему raw |
| --- | --- |
| `bind_device`, `multi_thread`, `use_smoltcp`, `dev_name` | платформенные тонкости, нужны единицам; UI не окупается |
| `socket_mark`, `instance_recv_bps_limit` | Linux/роутерная экзотика, легко сломать маршрутизацию |
| `disable_tcp/udp/sym_hole_punching`, `need_p2p`, `lazy_p2p` | диагностика NAT, меняется разово |
| `kcp/quic proxy + input` | нужны при плохом канале, не для постоянной настройки |
| `disable_upnp`, `enable_udp_broadcast_relay` | зависят от роутера, оставить эксперту |
| `peer_public_key` | pin ключа — редкий сценарий, нужен формат ключа |

### (c) Config-server не доставит (нужен апстрим/форк)

| поле | что нужно | реалистичность для форка 2.7.1 |
| --- | --- | --- |
| `tld_dns_zone` | поле уже появилось в `NetworkConfig` (73) в 2.7.0, deprecated в пользу `dns` | вероятно уже есть в 2.7.1 — проверить прото у форка |
| `default_protocol` | поле в `NetworkConfig` + чтение в `gen_config` | простое добавление |
| `stun_servers`, `tcp_stun_servers`, `stun_servers_v6` | поля в `NetworkConfig` + чтение | простое |
| `netns`, `ipv6` (виртуальный) | поля в `NetworkConfig` + чтение | netns для OpenWrt не нужен; виртуальный IPv6 — отдельная фича |
| `tcp_whitelist`, `udp_whitelist` | не нужно: это авто-ACL, панель уже даёт политику | не добавлять |
| `disable_relay_kcp/quic`, `enable_relay_foreign_network_*` | 4 поля во флагах + чтение | тривиально, но нужно ли — вопрос |
| `multi_thread_count`, `foreign_relay_bps_limit` | поля во флагах + чтение | тривиально |
| `[file_logger]`, `[console_logger]` | `TomlConfig` их не читает; логирование задаётся при запуске | менять запуск, не конфиг |
| `--rpc-portal*` | локальный сервис, не конфиг сети | не добавлять |
| legacy VPN portal, `quic_listen_port`, `advanced_settings` | deprecated/мёртвые | не добавлять |

Для форка обязателен ещё один шаг: синхронизировать `proto/easytier/*.proto`
EasyPlane с прото форка (`scripts/sync-protos.sh`), иначе новые поля нельзя
будет ни отправить, ни прочитать в drift. В 2.7.0 `FlagsInConfig`
переименован в `Flags` и получил `annotations.proto` — синк будет не
косметическим.

Форк — тот же `easytier-core`, поэтому перечисленные поля добавляются один раз
для обеих платформ (Android и OpenWrt). Исключение — `netns`: он осмыслен
только на Linux/OpenWrt и для телефона не нужен.

### (d) Намеренно не выносим

| поле | почему |
| --- | --- |
| `instance_id`, `network_length`, `dhcp`, `virtual_ipv4` | адрес и id — идентичность; свободная правка = конфликт адресов |
| `network_name`, `source` | генерируются/служебные |
| `managed_credentials`, `credential_file` | ключи выдаёт панель; ручной ввод обходит отзыв |
| `secure_mode` (ключ) | то же; в UI есть только режим доступа |
| `enable_exit_node` | уже управляется через одобрение маршрута, дубль не нужен |
| ACL `description`, `priority` | генерируются компилятором; порядок правил задаёт список |
| `proxy_network.allow` | заменено политикой |
| шифрование/компрессия | ослабление защиты — только осознанно, лучше сетевой настройкой (a10), не per-device тумблером |

## 7. Что изменилось в апстриме после пина

`d6b98c1b` (2.7.0) добавил в `NetworkConfig`: `prefer_peer_relay`,
`dhcp_ipv4_cidr`, `dhcpv6`, `dhcp_ipv6_cidr`, `dns` (`DnsConfigRaw`: зоны,
записи, TTL), `enable_udp_fec`, `enable_udp_fec_kcp`, `enable_udp_fec_quic`,
`tld_dns_zone` (deprecated), `vpn_portal_config.enabled`, а в отчёт —
`MyNodeInfo.virtual_ipv6`. Во флаги добавлены `prefer_peer_relay`,
`enable_udp_fec*`, `Lzo` в `CompressionAlgoPb`; `relay_network_whitelist`
стал `optional string`.

Практические следствия:

- FEC и `prefer_peer_relay` — новые рычаги качества/релея; в матрицу не
  включены, т.к. на пине их нет. При переходе на форк это ещё 4 поля.
- `dns` — будущая замена `tld_dns_zone`; панель хранит только зону и имена,
  произвольные DNS-записи не поддерживает.
- `vpn_portal_config.enabled` — на пине портал включается наличием конфига;
  на 2.7.0 появился явный выключатель. Панель должна будет его учитывать при
  синке прото, иначе «выключенный» портал уедет включённым.

Форк `2.7.1-0d9c52b1` новее `d6b98c1b`, поэтому почти наверняка содержит часть
этих полей и, возможно, свои. Проверить нельзя: коммита нет в чекауте.

## 8. План внедрения

Порядок учитывает, что пуш = рестарт инстанса, а сырой JSON уже есть.

### Фаза 0. Основа (1 PR, без UI)

1. Расширить `desiredConfigSchema` (`apps/server/src/domain/desired-config.ts`)
   полями из (a) и (b) с валидацией и `.strict()`.
2. Пробросить их в `buildNetworkConfig` (`domain/desired-config.ts`,
   `config/network-config.ts`).
3. Добавить в `configMatchesDesired` и `describeConfigMismatch`:
   `mtu`, `disableP2p`, `latencyFirst`, `relayNetworkWhitelist`,
   `portForwards`, `socks5`, `listeners` (уже есть), `mappedListeners`.
   Без этого устройство, которое молча игнорирует MTU, не даст drift.
4. Расширить `RevisionSnapshot` (`domain/revision-snapshot.ts`) и i18n
   `device.history.fields`, иначе diff покажет сырые ключи.
5. Дать редактируемый `defaultConfig`:
   `PATCH /api/networks/:id` с частичным `defaultConfig` (merge + схема).
   Сейчас `defaultConfig` принимается только при создании сети
   (`createNetworkSchema`), то есть сетевой дефолт после создания недоступен.
   Решение: сохранение дефолта **не** переписывает существующие устройства;
   отдельная кнопка «Применить ко всем» создаёт ревизии явно.

### Фаза 1. Самое ценное для домашней сети

- Карточка «Настройки» на странице устройства: MTU, «Без TUN», P2P,
  «Сначала задержка». Один Save = одна ревизия (существующий
  `POST /api/devices/:id/revisions`).
- Важно: `createRevision` принимает **весь** объект конфига и нормализует его
  с fallback'ами только из устройства/сети, а не из прошлой ревизии
  (`device-service.ts::createRevision`). Поэтому либо UI отправляет
  `{...latest.config, ...patch}` (и вычищает deprecated `hostname`), либо
  сервер получает частичный merge. Второй вариант чище и не даёт потерять
  поля при гонке.
- Перенести `noTun` из диалога «Новая ревизия» в эту карточку, диалог оставить
  только для заметки/JSON.
- Сетевой дефолт MTU (из фазы 0) в новой секции «Дополнительно».

### Фаза 2. Серверы и телефон

- Таблица port forwards и SOCKS5 в той же карточке (класс «панель»).
- Валидация: IP/порт, пересечение bind-портов, `0.0.0.0` подсвечивать как
  «доступно из LAN», без поясняющих абзацев.

### Фаза 3. Релеи и слушатели

- Секция «Дополнительно» в настройках сети: relay whitelist, `relay_all_peer_rpc`,
  `disable_relay_data`.
- Слушатели и mapped listeners — в карточке хаба (там уже живут адреса),
  класс «спросить»: значение устройства не раздаётся другим, пока админ не
  примет (этап 2 `docs/design/client-proposals.md`).

### Фаза 4. Форк

- Синк прото с форком, затем `tld_dns_zone`/`dns`, `default_protocol`, STUN,
  FEC/`prefer_peer_relay`, `vpn_portal_config.enabled`.
- До синка эти поля остаются `NO`; UI для них не делать.

### Размещение и no-slop

- Никаких абзацев, tooltip-предложений, info-иконок, легенд и подзаголовков-
  пересказов. Только подпись поля и контрол; ошибка — inline, одна строка.
- Числовые ограничения — `min`/`max` у `Input`, не текстом.
- Опасные значения (`0.0.0.0` в port forward, SOCKS5) — чип/бейдж, не текст.
- Списки (listeners, whitelist) — chips с добавлением по Enter, без «примеров».

### API/данные

- Никаких новых таблиц: всё едет в `config_revisions.config` и
  `networks.default_config`.
- Новые поля `defaultConfig` — только схема + merge; миграция не нужна.
- Port forwards/socks5 — per-device ревизия, не сетевые настройки.
- Relay whitelist — поле per-device в `DesiredConfig`; переключатель в настройках
  сети пишет ревизии всем устройствам явным действием (история и diff
  сохраняются). Отдельного сетевого столбца не заводим.

## 9. Конфликты с текущей работой

1. **Агент, меняющий вкладку «Доступ», размещение маршрутов в настройках сети и
   убирающий slop.** Пересечение: `network-settings-page.tsx` (`SECTIONS`,
   секция `connectivity`, блок `advanced` с маршрутами) и
   `components/access/*`.
   - Не трогать `components/access/*`: ACL в этом аудите не меняется.
   - Фазу 1 (карточка на странице устройства) можно делать параллельно.
   - Фазу 3 (секция «Дополнительно») делать только после мержа той ветки,
     иначе конфликт в `SECTIONS` и в разметке `connectivity`.
2. **Планируемые правила интернет-выхода per-device в политике.**
   Пересечение: `domain/policy/compile.ts`, `DeviceExitCard`, exit-node
   маршруты. В этом плане нет ни правок политики, ни exit-карточки; port
   forwards — входящий трафик, не exit. Не менять `domain/exit-nodes.ts` и
   `DeviationService`.
3. **Синк прото.** Любая фаза 4 пересекается с `packages/proto` и
   `scripts/check-protos.sh`; делать отдельным PR после стабилизации основных.

## 10. Что не проверено

- Форк `2.7.1-0d9c52b1`: набор полей, дефолты флагов, нормализация при
  отчёте, наличие `tld_dns_zone`/`dns`/FEC, `PatchConfig`. В чекауте нет ни
  коммита, ни тега; выводы по нему — только по `d6b98c1b` и новее.
- Поведение `bind_device`, `disable_upnp`, `enable_udp_broadcast_relay` на
  OpenWrt-сборке пользователя.
- Реальный эффект `disable_relay_data` в связке с `relay_network_whitelist`
  (по коду флаги независимы, но совместное поведение не запускалось).
- Совместимость `data_compress_algo`/`encryption_algorithm` между узлами
  разных версий (в т.ч. форк ↔ сток).
- Работа `mapped_cidr` в маршрутах с ACL и exit-узлами (в коде только
  преобразование `cidr->mapped`).
- Что `RunNetworkInstance(overwrite)` на форке действительно стирает поля,
  которых нет в `NetworkConfig`: на пине это следует из кода, запуском на
  форке не подтверждено.
- FEC/`prefer_peer_relay` из 2.7.0 в матрицу не включены (нет на пине); при
  переходе на форк их надо добавить и пересчитать счётчики.

## 11. Статус ветки «Сеть и подключение» (`t3/network-connection-settings`)

Хранилище: сетевые значения лежат в `networks.default_config` (явные ключи
`mtu`, `latencyFirst`, `disableP2p`, `relayData`, `dataCompressAlgo`,
`noTun`; `p2pOnly` — существующая колонка `networks.p2p_only`), пер-девайсные
переопределения — в `devices.network_overrides` (миграция
`0015_amusing_jackpot.sql`). В пуше и в ревизиях действует приоритет
«переопределение устройства → явный сетевой дефолт → значение ревизии →
дефолт EasyTier», поэтому старые raw-ревизии не перезаписываются, пока сеть не
задаст дефолт. Смена сетевого дефолта пересобирает ревизии только унаследовавших
устройств; остальные не перезапускаются.

Сделано:

- сети и устройства: MTU (576–9000, дефолт 1380), «Выбирать самый быстрый
  путь» (`latency_first`), «Только прямые соединения» (`p2p_only`, теперь с
  пер-девайсным переопределением) и «Только через ретранслятор»
  (`disable_p2p` — назван по фактическому поведению, не по имени поля),
  «Передавать трафик других устройств» (`disable_relay_data`),
  сжатие (`data_compress_algo`, none/zstd), «Без сетевого интерфейса»
  (`no_tun`);
- устройства: проброс портов (proto, локальный порт, target ip:port,
  необязательная подпись) и SOCKS5 (`enable_socks5` + `socks5_port`);
- подключения: порт/протоколы/адреса показываются на новой странице из данных
  карточки хаба (`effectiveListenerUrls`/`effectiveHubEndpoints`), отдельного
  редактора слушателей нет;
- API: `GET/PATCH /api/devices/:id/network`, `networkSettings` в
  `PATCH /api/networks/:id`; валидация портов 1–65535, MTU 576–9000, IPv4,
  уникальности bind-порта; аудит `device.network_settings_updated` и
  `network.network_settings_updated` без секретов; изменение устройства
  создаёт ревизию (`settings`) с необязательным комментарием;
- drift: сравниваются `mtu`, `disable_p2p`, `latency_first`,
  `disable_relay_data`, `data_compress_algo`, `enable_socks5`/`socks5_port` и
  `port_forwards`; снапшоты ревизий получили эти поля и `p2p_only`;
- версии клиента: `compression` отправляется и сравнивается только на
  `>= 2.7.0` (клиент `2.6.4-8428a89d` не возвращает поле `data_compress_algo`
  в отчёте, у него получился бы вечный drift); `disable_relay_data` — на
  `>= 2.6.4`; остальные поля доступны с 2.6.x. Неизвестная/неразбираемая
  версия отключает только сжатие, старые флаги считаются поддержанными.

Не сделано (осталось из аудита):

- `relay_all_peer_rpc` и UI для `relay_network_whitelist` (в модели данных
  whitelist уже доставляется, но без контрола);
- `mapped_listeners`, дополнительные `listener_urls` (ws/wss/quic/wg) —
  по-прежнему только raw-ревизия;
- `ipv6_public_addr_*`, `tld_dns_zone`/`dns`, `default_protocol`, STUN,
  FEC/`prefer_peer_relay`, `disable_relay_kcp/quic` — нужен форк/апстрим
  (фаза 4 плана);
- hole punching (`disable_tcp/udp/sym_hole_punching`), KCP/QUIC proxy,
  `disable_upnp`, `bind_device`, `socket_mark`, `multi_thread`,
  `instance_recv_bps_limit`, `dev_name`, `peer_public_key` — остаются raw
  (фаза 1b);
- шифрование (`disable_encryption`, `encryption_algorithm`) намеренно не
  вынесено пер-девайсным тумблером; `tld_dns_zone` не доставляется пином;
- миграция `devices.network_overrides` не заполняет старые пер-девайсные
  значения: устройство с raw-ревизией показывает их как «Изменено», пока
  администратор не сохранит страницу;
- конформанс-тесты требуют TUN и реального клиента; в этой среде запускались
  только unit/integration/web.
