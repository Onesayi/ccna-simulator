import { useMemo } from "react";
import {
  Background,
  BaseEdge,
  ConnectionMode,
  Controls,
  Handle,
  Panel,
  Position,
  ReactFlow,
  getBezierPath,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import {
  LightweightAp,
  Pc,
  Switch,
  WirelessController,
  shortName,
  type CableType,
  type Device,
  type Interface,
} from "@ccna-sim/engine";
import { useNetwork } from "../state/network";
import { DeviceIcon, ICON_LABEL, iconKindOf } from "./DeviceIcon";

/** The small grey line under a node's name. */
function subtitle(d: Device): string | undefined {
  if (d instanceof LightweightAp)
    return d.controller
      ? `joined ${d.controller.name}`
      : d.nic.ip && !d.apipa
        ? "not joined"
        : "no IP";
  if (d instanceof WirelessController)
    return d.management.ip ? d.management.ip.address : "no mgmt IP";
  if (d instanceof Pc) {
    const addr = d.nic.ip;
    const v6 = d.nic.ipv6?.addresses[0];
    if (d.wifi && !d.wifi.connected) return "Wi-Fi off";
    return addr
      ? `${addr.address}/${addr.prefix}`
      : v6
        ? `${v6.address}/${v6.prefix}`
        : "no IP";
  }
  return undefined;
}

type DeviceNode = Node<{ device: Device }, "device">;

function DeviceNodeView({ data, selected }: NodeProps<DeviceNode>) {
  const d = data.device;
  const sub = subtitle(d);
  const kind = iconKindOf(d);
  return (
    <div
      className={`device-node ${d.kind}${selected ? " selected" : ""}`}
      title={ICON_LABEL[kind]}
    >
      <Handle type="source" position={Position.Top} id="t" />
      <Handle type="source" position={Position.Bottom} id="b" />
      <Handle type="source" position={Position.Left} id="l" />
      <Handle type="source" position={Position.Right} id="r" />
      <DeviceIcon kind={kind} size={52} className="icon" />
      <span className="name">{d.hostname}</span>
      {sub && <span className="addr">{sub}</span>}
    </div>
  );
}

const nodeTypes = { device: DeviceNodeView };

/** A port's link light: green forwarding, amber up but STP-blocking, red down. */
type PortLight = "up" | "blocked" | "down";

function light(i: Interface): PortLight {
  if (!i.isUp) return "down";
  return blockedVlans(i).length > 0 ? "blocked" : "up";
}

export const CABLE_LABEL: Record<CableType, string> = {
  straight: "Copper straight-through",
  crossover: "Copper crossover",
};

type CableEdgeData = {
  cable: CableType;
  lights: [PortLight, PortLight];
  title: string;
};
type CableEdgeType = Edge<CableEdgeData, "cable">;

/** Where a port's light sits: just off the node, on the side the cable leaves from. */
function lightAt(x: number, y: number, side: Position): [number, number] {
  const d = 11;
  if (side === Position.Top) return [x, y - d];
  if (side === Position.Bottom) return [x, y + d];
  if (side === Position.Left) return [x - d, y];
  return [x + d, y];
}

/**
 * A cable drawn the way network diagrams draw it: solid for straight-through, dashed for
 * crossover, with a link light at each end for that port's state.
 */
function CableEdgeView({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  label,
  markerEnd,
  style,
  interactionWidth,
}: EdgeProps<CableEdgeType>) {
  const [path, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });
  const [ax, ay] = lightAt(sourceX, sourceY, sourcePosition);
  const [bx, by] = lightAt(targetX, targetY, targetPosition);
  const [la, lb] = data?.lights ?? ["up", "up"];
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        label={label}
        labelX={labelX}
        labelY={labelY}
        labelShowBg
        labelBgPadding={[4, 2]}
        labelBgBorderRadius={3}
        markerEnd={markerEnd}
        style={style}
        interactionWidth={interactionWidth ?? 16}
      />
      <circle className={`port-light ${la}`} cx={ax} cy={ay} r={4.5}>
        <title>{la}</title>
      </circle>
      <circle className={`port-light ${lb}`} cx={bx} cy={by} r={4.5}>
        <title>{lb}</title>
      </circle>
      {data && <title>{data.title}</title>}
    </>
  );
}

const edgeTypes = { cable: CableEdgeView };

/** VLANs spanning tree discards in on this end of a cable. */
function blockedVlans(i: Interface): number[] {
  const d = i.device;
  return d instanceof Switch ? d.stp.blockedVlans(d.logicalOf(i)) : [];
}

/** "Po1" when the port is bundled into an EtherChannel. */
function channel(i: Interface): string | undefined {
  return i.bundled && i.channelGroup ? `Po${i.channelGroup.id}` : undefined;
}

/** Picks the handle pair that faces each other, so cables do not cross over their own nodes. */
function handles(
  a: { x: number; y: number },
  b: { x: number; y: number },
): [string, string] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.abs(dy) >= Math.abs(dx)) return dy > 0 ? ["b", "t"] : ["t", "b"];
  return dx > 0 ? ["r", "l"] : ["l", "r"];
}

export function TopologyCanvas() {
  const {
    topology,
    positions,
    version,
    selectedId,
    capture,
    select,
    connect,
    disconnect,
    removeDevice,
    move,
    openCapture,
  } = useNetwork();

  const { nodes, edges } = useMemo(() => {
    const nodes: DeviceNode[] = [...topology.devices.values()].map((d) => ({
      id: d.id,
      type: "device",
      position: positions.get(d.id) ?? { x: 0, y: 0 },
      data: { device: d },
      selected: d.id === selectedId,
    }));
    const edges: Edge[] = topology.links.map((l): Edge => {
      const up = l.a.isUp && l.b.isUp;
      const vlans = up
        ? [...new Set([...blockedVlans(l.a), ...blockedVlans(l.b)])].sort(
            (x, y) => x - y,
          )
        : [];
      const blocked = vlans.length > 0;
      const po = channel(l.a) ?? channel(l.b);
      const errDisabled = l.a.errDisabled ?? l.b.errDisabled;
      const pa = positions.get(l.a.device.id) ?? { x: 0, y: 0 };
      const pb = positions.get(l.b.device.id) ?? { x: 0, y: 0 };
      const [sh, th] = handles(pa, pb);
      return {
        id: l.id,
        type: "cable",
        data: {
          cable: l.cable,
          lights: [light(l.a), light(l.b)],
          title: `${CABLE_LABEL[l.cable]}: ${l.a.fullName} to ${l.b.fullName}`,
        },
        source: l.a.device.id,
        target: l.b.device.id,
        sourceHandle: sh,
        targetHandle: th,
        label: [
          `${shortName(l.a.name)} – ${shortName(l.b.name)}`,
          po,
          blocked && `STP blocks VLAN ${vlans.join(", ")}`,
          errDisabled && "err-disabled",
        ]
          .filter(Boolean)
          .join(" · "),
        className: [
          `cable-${l.cable}`,
          !up
            ? "link-down"
            : blocked
              ? "link-blocked"
              : po
                ? "link-up link-bundled"
                : "link-up",
          capture.open && capture.link === l.id && "link-captured",
        ]
          .filter(Boolean)
          .join(" "),
      } satisfies CableEdgeType;
    });
    // Wi-Fi: a dashed line from each associated laptop to its AP. Clicking it captures that AP's air.
    for (const d of topology.devices.values()) {
      const bss = d instanceof Pc && d.wifi?.connected ? d.wifi.bss : undefined;
      if (!bss) continue;
      const ap = bss.radio.device;
      const [sh, th] = handles(
        positions.get(d.id) ?? { x: 0, y: 0 },
        positions.get(ap.id) ?? { x: 0, y: 0 },
      );
      edges.push({
        id: `air:${ap.id}:${d.id}`,
        source: d.id,
        target: ap.id,
        sourceHandle: sh,
        targetHandle: th,
        label: `${bss.wlan.ssid} · ch ${bss.channel}`,
        className: [
          "link-air",
          capture.open && capture.link === `air:${ap.id}` && "link-captured",
        ]
          .filter(Boolean)
          .join(" "),
        deletable: false,
      });
    }
    return { nodes, edges };
    // `version` is the signal that engine state changed underneath the same topology object.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topology, positions, version, selectedId, capture]);

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      connectionMode={ConnectionMode.Loose}
      onNodeClick={(_, n) => select(n.id)}
      onPaneClick={() => select(undefined)}
      onNodesChange={(changes) => {
        for (const c of changes) {
          if (c.type === "position" && c.position) move(c.id, c.position);
        }
        if (changes.some((c) => c.type === "position"))
          useNetwork.getState().touch(false);
      }}
      onConnect={(c) => connect(c.source, c.target)}
      onNodesDelete={(ns) => ns.forEach((n) => removeDevice(n.id))}
      onEdgeClick={(_, e) =>
        openCapture(
          e.id.startsWith("air:")
            ? e.id.split(":").slice(0, 2).join(":")
            : e.id,
        )
      }
      onEdgesDelete={(es) => es.forEach((e) => disconnect(e.id))}
      deleteKeyCode="Delete"
      fitView
      fitViewOptions={{ padding: 0.25 }}
    >
      <Background />
      <Controls />
      <Panel
        position="bottom-right"
        className="cable-legend"
        aria-label="Legend"
      >
        <svg width="34" height="10" aria-hidden>
          <line x1="2" y1="5" x2="32" y2="5" className="lg-straight" />
        </svg>
        Straight-through
        <svg width="34" height="10" aria-hidden>
          <line x1="2" y1="5" x2="32" y2="5" className="lg-crossover" />
        </svg>
        Crossover
        <span className="lg-lights">
          <i className="port-dot up" /> up <i className="port-dot blocked" />{" "}
          STP blocking <i className="port-dot down" /> down
        </span>
      </Panel>
    </ReactFlow>
  );
}
