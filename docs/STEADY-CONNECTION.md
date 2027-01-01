# Steady connection (KCP + UDP FEC)

`networks.steady_connection` pushes `enable_kcp_proxy`, `enable_udp_fec` and
`enable_udp_fec_kcp` to clients >= 2.7.1.

- FEC needs support on both ends of a UDP connection, a request from one.
- KCP needs the flag on the device that opens the TCP connection and KCP input
  (on by default) on the other. Before 2.7.0 a lost handshake packet hangs such a
  connection (upstream #2569), so 2.6.x devices get `disable_kcp_input`.
- The receiving program sees its own device as the source of a KCP connection.
  Access rules still see the real device.
- Devices with an internet exit are not left out. A connection is wrapped only if
  a peer owns the destination address, so exit traffic stays plain TCP. Upstream
  #3096 (fixed after 2.7.2) is about what a *receiver* accepts from a modified
  peer; receiving is on by default whether or not this switch is used.
