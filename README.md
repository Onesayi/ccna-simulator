# CCNA Simulator

[![CI](https://github.com/Onesayi/ccna-simulator/actions/workflows/ci.yml/badge.svg)](https://github.com/Onesayi/ccna-simulator/actions/workflows/ci.yml)
[![Live demo](https://img.shields.io/badge/demo-live-2ea043)](https://onesayi.github.io/ccna-simulator/)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

A browser-based network simulator for studying the Cisco CCNA 200-301 v2.0 exam. Build a topology, configure routers and switches from an IOS-style command line, and work through graded labs mapped to the exam blueprint. Everything runs client-side: no server, no install, no Cisco images.

**[Try the live demo →](https://onesayi.github.io/ccna-simulator/)**

![Opening a lab, configuring a router from its console, and watching every objective pass](docs/img/walkthrough.gif)

## Try it in two minutes

1. Open the [live demo](https://onesayi.github.io/ccna-simulator/). A two-site network loads on the canvas.
2. Click **PC1** and run `ping 192.168.30.10`. The first ping loses a couple of packets while ARP resolves on each hop, just like real gear. Run `tracert 192.168.30.10` to see both routers.
3. Click **R1** and type `enable`, then `show ip route`, `sh ip int br` or `?` for help. Tab completes a keyword, as on a real console.
4. Open the **Labs** tab and pick [Bring a router online](https://onesayi.github.io/ccna-simulator/#/labs/router-basics). Objectives tick off as you type; press **Check my work** to run the ping tests.

## Features

### Study mode

The **Labs** tab has 84 hands-on labs covering all five domains of the CCNA 200-301 v2.0 blueprint: guided labs, troubleshooting labs with planted faults, and open-ended challenges.

![The lab catalog grouped by blueprint domain, with progress saved in the browser](docs/img/catalog.png)

- **Automatic checking.** Each objective is a check run against the live engine state: VLANs, access and trunk ports, sub-interfaces, SVIs, addresses, gateways, routes in the routing table, configured floating statics, OSPF neighbors, router IDs and DR/BDR roles, DHCP pools and leases, NAT and ACL placement, IPv6 addresses and routes, spanning-tree roots and port roles, PortFast and BPDU guard, EtherChannel bundles, port security and secure MACs, HSRP, VRRP and GLBP roles, storm-control levels, RA guard policies, QoS policies and trust states, traffic generator results (loss and voice quality under congestion), saved configs and backups on the server, archives, the running-config after a configure replace, pending rollback timers, reloads, configuration registers and scheduled reloads, TCP global synchronization, DHCP snooping trust and bindings, SSH and VTY settings, AAA method lists and logins, SNMP communities, users and traps, RESTCONF responses, WLANs, AP joins and wireless clients, NTP sync and time zones, CDP and LLDP neighbors, and real traffic: pings, traceroutes, TCP connections, DSCP markings on arrival, broadcast storms and rogue router advertisements. Configuration checks update as you type; traffic checks run when you press *Check my work*. A failed check says what it saw ("Gi0/1 is in VLAN 1"), not the answer.
- **Hints, quizzes and solutions.** Objectives carry optional hints, labs include multiple-choice questions on the theory behind them, and every lab has a model answer you can reveal.
- **Progress tracking.** Completion, checks and hints used are saved in your browser, and the catalog shows progress per blueprint domain.
- **Shareable links.** Each lab has its own URL, such as `#/labs/floating-static`.

![A router-on-a-stick lab in progress: the lab sheet grades objectives live while the learner types into R1's console](docs/img/lab.png)

### Practice exam

The **Exam** tab runs timed multiple-choice exams from a bank of 208 original questions written from the v2.0 exam topics. Questions are drawn in the blueprint's proportions (25/25/20/20/10 across the five domains) at the real exam's pace of 72 seconds a question.

- **Three lengths, or one domain.** A 20-question quick exam, a 50-question half exam or a full 100-question, 120-minute exam, mixed or limited to one domain.
- **Exam-style navigation.** Flag questions for review, jump around with the question grid, and pick up where you left off after a reload. The exam is marked when time runs out.
- **Scored like Cisco.** A score out of 1000 against a practice pass mark of 825, with a breakdown by domain and a history of recent attempts.
- **Linked to the labs.** Every missed question shows its explanation and links to the labs that practise the topic, ranked by how many questions each one would have helped with.

![Practice exam results: score out of 1000, a breakdown by domain, labs to practise and a review of missed questions](docs/img/exam-results.png)

### PBQ trainer

The **PBQ** tab practises performance-based questions: hands-on items scored with partial credit, one point for every slot, blank, position, requirement or question. 31 original PBQs cover all five domains in five formats:

| Format | What you do | Examples |
| --- | --- | --- |
| Drag and drop | Drag terms into slots, or click to pick up and click to place. Distractors included | DNS record types, Rapid PVST+ roles and guards, Layer 2 attacks and defenses |
| Ordering | Put the steps of a process in order | How spanning tree builds the tree, the life of a packet, syslog levels |
| Categorize | Sort items into buckets | IPv6 address types, CDP or LLDP, HSRP or VRRP, management approaches |
| Fill in the table | Type answers into a table. Equivalent forms count: `/26` or `255.255.255.192`, any valid IPv6 spelling | Subnetting, VLSM planning, EUI-64, wildcard masks, reading syslog messages |
| CLI simulation | Configure or troubleshoot a live network from the real IOS console, then answer questions on what you found. Graded by the same checks as the labs | VLANs and trunks, LACP, OSPF, floating statics, HSRP status, NAT/PAT, ACLs, SSH, DHCP |

- **Practice with instant feedback.** Check an answer to see each point marked, the correct answer and the reason under every miss, plus links to the labs that practise the topic.
- **Spaced repetition.** Every question sits in a Leitner box: perfect scores come back in 1, 3, 7, 16 and 35 days, anything under 70% is due again straight away. **Smart practice** draws 10 questions weighted toward new, weak and due ones, spread across domains.
- **Test-centre mode.** A deliberately plain exam screen with no titles or hints, **Mark for review**, a **Time remaining** countdown and an **Item review** screen (Unseen, Incomplete, Complete). Choose 3 to 8 PBQs at 3 to 8 minutes each; the score is out of 1000 with results by domain and a **Practise** button for every objective that lost points.
- **Mastery by domain** and a filterable question bank on the home page, all saved in the browser.

![The PBQ trainer home page: progress, study modes and mastery by domain](docs/img/pbq-home.png)

![A CLI simulation PBQ: the topology, requirements and questions beside a live IOS console, checked with partial credit](docs/img/pbq-lab.png)

<details>
<summary>All 84 labs</summary>

| Lab | Blueprint |
| --- | --- |
| Bring a router online | 1.3, 2.1.a |
| Pick the right Ethernet cable (troubleshooting) | 1.3 |
| Address hosts from a VLSM plan | 1.3 |
| Separate two departments with VLANs | 2.2, 2.4 |
| Trunk VLANs between two switches | 2.1.b, 2.2 |
| Route between VLANs with router-on-a-stick | 2.1.a, 2.1.b |
| Route between VLANs on a Layer 3 switch | 2.1.d |
| Manage a switch from another subnet | 2.1.d, 2.4 |
| Connect two sites with static routes | 3.1, 3.2.b |
| Send a branch to the internet with a default route | 3.1, 3.2.a |
| Add a backup link with a floating static route | 3.2.b, 3.2.c, 3.2.d |
| Run single-area OSPF | 3.1, 3.3 |
| Choose the DR and BDR | 3.3.a, 3.3.c |
| Fix the OSPF adjacencies (troubleshooting) | 3.3.a, 3.3.b |
| Give the LAN a gateway that survives a failure | 3.4 |
| Fix the gateway that does not fail over (troubleshooting) | 3.4, 5.6 |
| Build the redundant gateway with the open standard | 3.4 |
| Share the load between both gateways | 3.4 |
| Hand out addresses with DHCP | 1.6, 1.7 |
| Relay DHCP to a central server (troubleshooting) | 1.6, 1.7 |
| Names for the office: DNS records | 4.4 |
| Names that will not resolve (troubleshooting) | 4.4, 4.3 |
| Share one public address with PAT | 4.3 |
| Publish a web server with static NAT | 4.3 |
| Keep guests off the servers with a standard ACL | 4.6 |
| Filter by port with a named extended ACL | 4.6 |
| Fix the ACLs that broke the WAN (troubleshooting) | 4.6, 3.3.a |
| Allow return traffic with the established keyword | 5.6, 1.5 |
| Address a router for IPv6 | 1.4 |
| Watch the TCP three-way handshake | 1.5 |
| Route between IPv6 sites with statics | 3.1, 3.2.a, 3.2.b |
| Fix the IPv6 branch (troubleshooting) | 1.4, 2.4, 3.2 |
| Choose the root bridge per VLAN | 2.5.a, 2.5.b |
| Stop a rogue switch with BPDU guard | 2.5.c, 2.5.d |
| Bundle two links with LACP | 2.1.b, 2.1.c |
| Fix a port-channel that will not form (troubleshooting) | 2.1.c, 2.4 |
| Map the network with CDP and LLDP | 2.3 |
| Listen to CDP: native VLAN mismatch (troubleshooting) | 2.3, 2.1.b |
| Lock down access ports with port security | 4.7.e |
| Recover a port shut by port security (troubleshooting) | 4.7.e, 2.4 |
| Stop a rogue DHCP server with DHCP snooping | 4.7, 4.7.a |
| Fix DHCP after snooping was turned on (troubleshooting) | 4.7.a, 1.7 |
| Stop ARP poisoning with Dynamic ARP Inspection | 4.7, 4.7.b |
| Let a static server past DAI with an ARP ACL (troubleshooting) | 4.7.b |
| Pin addresses to ports with IP Source Guard | 4.7, 4.7.e |
| Stop a broadcast storm at the port | 4.7, 4.7.c |
| Keep rogue IPv6 routers off the LAN | 4.7, 4.7.d |
| Mark and prioritize voice across the WAN | 4.0 (QoS) |
| Find where the voice marking gets lost (troubleshooting) | 4.0 (QoS), 5.6 |
| Keep calls clear on a congested WAN | 4.0 (QoS) |
| Shape to the provider's contract | 4.0 (QoS) |
| Calls still break up with QoS on (troubleshooting) | 4.0 (QoS) |
| TCP backs off, UDP does not | 4.0 (QoS), 1.6 |
| Break TCP global synchronization with WRED | 4.0 (QoS), 1.6 |
| Build a WPA2-Personal WLAN | 1.5, 1.6 |
| Help an AP find its controller (troubleshooting) | 1.5, 1.7 |
| Plan the channels (troubleshooting) | 1.5 |
| WPA2-Enterprise for staff, WPA3 for guests | 1.5, 1.6, 4.1 |
| Connected, but no network (troubleshooting) | 1.5, 1.6, 2.1 |
| Manage a switch over SSH only | 4.1 |
| Make the configuration survive a reload | 4.2, 1.1 |
| Back up the configurations | 4.2 |
| Restore the branch router from its FTP backup (troubleshooting) | 4.2, 5.6 |
| Reset a used switch to factory defaults | 4.2, 2.1 |
| Recover a router with a lost enable secret | 4.2, 4.1 |
| Use reload in as a safety net | 4.2, 4.1 |
| Keep configuration history with the archive | 4.2 |
| Roll back a bad change with configure replace (troubleshooting) | 4.2, 5.6 |
| Use a rollback timer for a risky remote change | 4.2, 5.3 |
| Central logins with TACACS+ | 4.1 |
| RADIUS logins that never work (troubleshooting) | 4.1 |
| Read the logs (troubleshooting) | 5.6 |
| Set the time with NTP | 5.6 |
| Monitor a router with SNMP | 5.4 |
| Replace SNMPv2c with SNMPv3 (troubleshooting) | 5.4, 4.1 |
| Read and change a router with RESTCONF | 5.3 |
| Read and change a router with NETCONF | 5.3 |
| NETCONF that never connects (troubleshooting) | 5.3 |
| Configure two routers with Ansible (troubleshooting) | 5.5, 5.3 |
| Find the fault in a packet capture (troubleshooting) | 5.3, 1.6 |
| Why does the connection time out? (troubleshooting) | 1.5, 3.3 |
| Fix the office network (troubleshooting) | 1.6, 2.4, 3.2.b |
| Capstone: build two sites from scratch | 2.1, 2.2, 3.2.b |
| Capstone: branch to the internet | 1.7, 3.3, 4.3 |

</details>

### Simulation engine

![SW1 showing its VLANs and 802.1Q trunk from the IOS console](docs/img/vlan-cli.png)

- **Topology canvas**: add routers, switches, PCs, Wi-Fi laptops, Linux servers, wireless LAN controllers and access points, drag between devices to cable them, click a cable to remove it. Cables turn red and dashed while either end is down, orange and dotted where spanning tree blocks them, and thick when bundled into a port-channel. A demo network (two sites, router-on-a-stick, static routes) loads on start.
- **Routers**: GigabitEthernet ports that start shut down (a link only comes up when both ends are enabled), loopbacks, 802.1Q sub-interfaces for router-on-a-stick, connected and local routes, static routes by next hop and/or exit interface, default routes, floating statics (administrative distance), proxy ARP, TTL expiry and ICMP unreachables.
- **OSPFv2 (single area)**: hellos, neighbor states, DR/BDR election that never preempts, router and network LSAs, SPF with equal-cost paths, router ID selection, passive interfaces, point-to-point links, cost from bandwidth, `default-information originate`, and the log messages for adjacency changes, duplicate router IDs and area mismatches.
- **IP services**: a DHCP server with pools and excluded ranges, DHCP relay (`ip helper-address`), DHCP clients on PCs and router ports; static NAT, dynamic NAT and PAT; numbered and named standard and extended ACLs with per-line match counters; telnet and TCP port checks for testing filters; and a syslog buffer (`show logging`).
- **Switches**: VLAN-aware MAC learning and flooding, 802.1Q trunks with native and allowed VLANs, MAC aging, SVIs with autostate, `ip default-gateway`, and inter-VLAN routing with `ip routing`.
- **Spanning tree (PVST+ / Rapid PVST+)**: per-VLAN root election by bridge ID, root/designated/alternate/backup roles, path cost and port priority, `root primary/secondary`, PortFast, BPDU guard (err-disable) and root guard, with `show spanning-tree` output.
- **EtherChannel**: LACP (active/passive), PAgP (desirable/auto) and static `on` bundles, member suspension on mismatched settings, load sharing, and `show etherchannel summary`.
- **Port security**: maximum addresses, static, dynamic and sticky secure MACs, protect/restrict/shutdown violations, err-disabled ports and `show port-security`.
- **HSRP**: versions 1 and 2, priority, preemption, interface tracking, the virtual MAC answering ARP, state changes in the log, and `show standby [brief]`.
- **VRRP and GLBP**: VRRP masters and backups with default preemption and address owners, and GLBP with an active virtual gateway handing out up to four virtual MACs (round-robin, weighted or host-dependent), with `show vrrp [brief]` and `show glbp [brief]`.
- **Storm control and RA guard**: broadcast, multicast and unicast thresholds (percent or pps) with drop, trap or shutdown actions and errdisable recovery; IPv6 RA guard policies with host and router roles. PCs have `flood` and `fake_router6` to test them.
- **QoS**: DSCP marking on hosts, class maps and policy maps (marking, policing, priority, bandwidth, shaping, fair-queue, WRED, queue limits, hierarchical policies) with `service-policy` and `show policy-map interface`, and `mls qos` trust boundaries on switches. Links really congest: `speed 10|100|1000` sets what a router port can send, and a traffic generator on PCs and servers (`traffic add VOICE 172.16.0.10 rate 240 dscp ef`, then `traffic run`) loads the network and reports each flow's throughput, loss, delay and jitter. TCP flows run a congestion window that halves on loss, so UDP crowds them out of a FIFO queue and tail drop synchronizes them, which WRED breaks up; with drops and queue depths in `show policy-map interface` and `show interfaces`.
- **File transfer**: `copy` between running-config, startup-config, flash and TFTP, FTP, SCP or SFTP servers with the IOS prompts and URLs, `ip ftp username/password`, `dir flash:` and `show startup-config`; the Linux server runs the file services.
- **Reload and boot**: `reload` boots from the startup-config (asking to save unsaved changes), `reload in`/`reload at`/`reload cancel`/`show reload`, `show version`, `erase startup-config`, `vlan.dat` on switches, `boot system`, the configuration register, and ROMMON with Ctrl+Break for password recovery (`confreg 0x2142`). The clock runs in real time, so scheduled reloads and errdisable recovery happen while you watch.
- **TCP connections**: telnet, SSH, HTTP(S), FTP, SCP and TACACS+ open real TCP connections: SYN, SYN-ACK, ACK with sequence and acknowledgment numbers, application data as PSH segments, FIN teardown with TIME_WAIT, and RST for a closed port. A lost SYN is retransmitted on each OS's schedule (IOS until `ip tcp synwait-time`, Windows for 21 s, Linux for 127 s), so a missing return route times out instead of failing at once; `no ip unreachables` makes a router drop silently. ACLs match `established`. `show tcp brief [all]` on IOS, `netstat` on PCs and `ss`/`netstat` on servers list connections, and the capture panel decodes it all Wireshark-style (`tcp.flags.syn == 1`, `telnet`, `http`, `tls`).
- **Configuration archive**: `archive` with `path` (flash or a server, `$h`/`$t`), `maximum`, `write-memory` and `time-period`; `show archive`, `show archive config differences` and `incremental-diffs`; the change logger (`log config`, `logging enable`, `hidekeys`, `notify syslog`, `show archive log config all`); `configure replace <file> [list] [force] [time <min>]` in up to five passes; and the rollback timer (`configure terminal revert timer [idle] <min>`, `configure confirm`, `configure revert now|timer`).
- **DNS**: a BIND-style DNS server on the Linux server (zone files with A, AAAA, CNAME, MX, NS, PTR and SOA records, `named-checkzone`, `rndc reload` and a query log), Windows `nslookup` (including `-type=` and reverse lookups) and ping, tracert, telnet, ssh and curl by name on PCs, DNS servers and suffixes from DHCP, and on IOS `ip domain lookup`, `ip name-server`, `ip domain name`, `ip host`, `ip dns server` (with forwarding), `show hosts` and `clear host`, including the "Translating..." pause after a mistyped command.
- **DHCP snooping**: trusted and untrusted ports, per-VLAN enablement, option 82 insertion, the binding table, and drops logged for rogue servers and spoofed client MACs.
- **Dynamic ARP Inspection**: per-VLAN ARP inspection against the snooping bindings, trusted ports, ARP ACLs for static hosts, optional src-mac/dst-mac/IP validation, rate limiting with err-disable, and `show ip arp inspection`.
- **IP Source Guard**: `ip verify source` filtering by source IP (and MAC with `port-security`) against the snooping bindings and static `ip source binding` entries, with err-disable recovery for ARP inspection.
- **Device access**: `enable secret`, local users, `service password-encryption` (type 7), VTY and console lines with `login`/`login local` and `transport input`, RSA keys and SSH version 2, and working `telnet` and `ssh` sessions from PCs and IOS.
- **NTP and the clock**: `clock set`, `clock timezone`, `ntp master` and `ntp server` with strata, `show clock`, `show ntp status|associations`, and `service timestamps log` on syslog messages.
- **CDP and LLDP**: neighbor discovery on routers and switches with `show cdp|lldp neighbors [detail]`, per-port and global enable, and native VLAN mismatch warnings.
- **IPv6**: global, EUI-64 and link-local addresses, Neighbor Discovery, router advertisements and SLAAC on PCs, `ipv6 unicast-routing`, static routes (including link-local next hops), ping and traceroute.
- **PCs**: a Packet Tracer style command prompt with `ipconfig` (including `/renew`, `/release` and DHCP), `ipv6config` (static or SLAAC), `ping [-n count]`, `tracert`, `arp -a`, `telnet`, `ssh -l` and `curl`.
- **IOS CLI**: mode hierarchy with abbreviations (`conf t`, `sh ip int br`), Tab completion and `?` context help that follow abbreviations (`sh ip ?`, `sh?`), `do` from config mode, `interface`, `interface range`, `ip address`, `encapsulation dot1q`, `ip route`, `ip routing`, VLAN and switchport commands, `ping`, `traceroute`, and `show running-config`, `ip route`, `ip arp`, `ip interface brief`, `vlan brief`, `mac address-table`, `interfaces trunk`, `interfaces <if> switchport`, plus `router ospf`, `ip dhcp pool`, `ip nat`, `access-list` and `ip access-list`, `spanning-tree`, `channel-group`, `switchport port-security` and the `ipv6` commands, with their `show` and `clear` commands. Output follows real IOS formatting, including the `.!!!!` first ping while ARP resolves.
- **Wireless**: an AireOS-style wireless LAN controller with its own CLI and a web GUI page, lightweight APs that find it by broadcast, a primed controller or DHCP option 43 and join over CAPWAP, WLANs mapped to VLANs through dynamic interfaces, open, WPA2-Personal, WPA3-SAE and WPA2-Enterprise (RADIUS) security, automatic channel assignment, and laptops that join with `netsh wlan connect`. Client traffic is tunnelled to the controller (split MAC), which the capture panel shows as CAPWAP-Data.
- **AAA**: `aaa new-model` with login authentication, EXEC authorization and accounting method lists, RADIUS and TACACS+ servers and groups, local fallback, and a server-side AAA daemon with users, clients and a live log.
- **SNMP**: v2c communities with ACLs and v3 users and groups (noAuth, auth, priv) on routers and switches, a MIB-II subset, linkUp/linkDown traps, and `snmpget`, `snmpwalk` and `snmpset` on the Linux server.
- **Automation**: RESTCONF over `curl` (ietf-interfaces and the hostname as JSON, with GET, PATCH, PUT, POST and DELETE), NETCONF over SSH on port 830 (`netconf-yang`, hellos and capabilities, `get`, `get-config` with subtree and XPath filters, `edit-config` with rollback-on-error, locks and saving to startup) from `netconf-console` or a raw `ssh -s netconf` session, and `ansible-playbook` with INI inventories, YAML playbooks and the `ios_command`, `ios_config` and `ios_facts` modules over SSH.
- **Packet capture**: click a cable to open a Wireshark-style panel showing every frame crossing it, with protocol, addresses and info, a layer-by-layer detail view, and display filters (`icmp`, `arp`, `ip.addr == ...`, `vlan == 10`, `!stp`).

See [docs/design.md](docs/design.md) for the full feature map and roadmap.

## How it works

```mermaid
flowchart LR
  subgraph web["apps/web (React)"]
    canvas["Topology canvas<br/>React Flow"]
    term["Console<br/>xterm.js"]
    lab["Lab sheet"]
  end
  subgraph engine["packages/engine (pure TypeScript, no DOM)"]
    cli["IOS CLI / PC shell"]
    dev["Devices<br/>Router · Switch · PC"]
    topo["Topology"]
    sched["Scheduler<br/>virtual clock"]
    grader["LabRun + checks"]
  end
  term --> cli --> dev
  dev -- "transmit(frame)" --> topo -- "schedule delivery" --> sched -- "receive(frame)" --> dev
  canvas --> topo
  lab --> grader -- "reads state, sends pings" --> dev
```

Devices never call each other. A device hands a frame to the `Topology`, which schedules its delivery on a virtual clock (`Scheduler`). Running the simulation drains that queue in time order. That keeps every run deterministic, makes the engine easy to test without a browser, and lets the UI replay traffic one hop at a time.

The engine is a separate package with no DOM or React imports, so the same code runs in the browser, in Vitest, and in the lab grader. The grader is mostly pure reads of engine state; only ping and traceroute checks send traffic.

Some decisions worth calling out:

- **Real IOS behaviour over shortcuts.** Router ports start shut down, links need both ends enabled, the first ping shows `.!!!!` while ARP resolves, SVIs follow autostate, and output follows real `show` formatting so study notes and simulator output match.
- **Labs graded by state, not by keystrokes.** Any valid configuration that produces the right network passes, so learners can use abbreviations, different orders, or alternative solutions.
- **Every lab is proven solvable.** The test suite types each lab's model answer through the real CLI and requires every objective to pass, so a broken lab fails CI.

## Testing

| Layer | Tool | What it covers |
| --- | --- | --- |
| Engine | Vitest | over 1,000 specs written as small labs: switching, trunks, spanning tree, EtherChannel, port security, HSRP, VRRP, GLBP, storm control, RA guard, QoS, file transfers, DHCP snooping, Dynamic ARP Inspection, IP Source Guard, packet capture, SSH, AAA, SNMP, RESTCONF, NETCONF, Ansible, DNS, TCP connections, the configuration archive and configure replace, wireless, NTP, CDP/LLDP, IPv4 and IPv6 routing, the IOS CLI, the PC prompt, the scheduler, the practice exam's drawing and scoring, a well-formedness check on every exam question, every PBQ scoring 100% with its model answer (CLI simulations typed through the real console), PBQ scoring, spaced repetition and exam drawing, and every lab in the catalog. Coverage is enforced in CI (95% of lines). |
| App | Playwright | The production build in Chromium: the demo network, pinging across routers, the IOS console, adding and deleting devices, the packet capture panel, building a WLAN in the controller GUI, configuring a router over NETCONF, rolling back with configure replace, a TCP connection timing out, completing a lab end to end, hints, solutions and deep links, a practice exam from start to results, including a reload and the clock running out, and the PBQ trainer: drag and drop with partial credit, a CLI simulation graded by the live network, and a test-centre exam with mark for review and item review. |

```bash
npm test              # engine unit tests
npm run coverage      # unit tests with a coverage report (fails under the thresholds)
npm run test:e2e      # build the app and run the Playwright suite
npm run screenshots -w @ccna-sim/web   # regenerate the README images and walkthrough GIF
```

CI runs typecheck, unit tests with coverage, the build and the end-to-end suite on every pull request, and deploys `main` to GitHub Pages.

## Getting started

```bash
npm install
npm run dev           # web app at http://localhost:5173
npm run build         # static build in apps/web/dist
```

Requires Node 20 or newer. The first `npm run test:e2e` needs a browser: `npx playwright install chromium`.

## Layout

```
packages/engine   Simulation engine: pure TypeScript, no DOM, fully unit-tested
  src/core        addressing, frames, discrete-event scheduler, topology
  src/devices     Device base class, IpDevice (shared IPv4 stack), Router, Switch, Pc
  src/cli         IOS command parser, show output formatters, PC command prompt
  src/labs        Lab format, grader checks, LabRun, progress tracking, and the lab catalog
  src/capture     Frame dissection and display filters for the packet capture panel
  src/exam        Practice exam question bank, weighted drawing, scoring and attempt history
  src/pbq         PBQ formats, partial-credit scoring, spaced repetition, the PBQ exam and the PBQ bank
  test/           Vitest specs, written as small labs
apps/web          React + Vite front end: canvas, console, lab catalog and lab sheet, practice exam, PBQ trainer, state stores
  e2e/            Playwright specs and the screenshot generator
docs/             Design doc, architecture notes and README images
```

## Writing a lab

Labs live in `packages/engine/src/labs/catalog/` as typed objects: a briefing, a starting topology (devices, cables, and IOS commands to pre-configure them), objectives, and a model answer per device. Each objective pairs a sentence with a check, for example:

```ts
{ text: 'SW1 Gi0/8 trunks VLANs 10, 20, 99 with native VLAN 99',
  check: { type: 'trunk', device: 'SW1', interface: 'Gi0/8', nativeVlan: 99, allowed: [10, 20, 99] },
  hint: 'Verify with `show interfaces trunk`.' }
```

Add the lab's id to the order in `catalog/index.ts` and `npm test` will prove it can be solved.

## Roadmap

Delivered so far: IPv6, Rapid PVST+, FHRP, EtherChannel, port security, DHCP snooping, Dynamic ARP Inspection, IP Source Guard, NTP, SSH, AAA, SNMP, RESTCONF, NETCONF, Ansible, wireless, the packet capture panel, VRRP/GLBP, storm control, RA guard, QoS (with real congestion), file transfer, the practice exam, the PBQ trainer, Tab completion, DNS, reload with ROMMON password recovery, TCP congestion control in the traffic generator, TCP connections (handshake, teardown, retransmission and timeouts), and the configuration archive with configure replace. See [docs/design.md](docs/design.md) for what is simplified.

## License

MIT
