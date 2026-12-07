/**
 * Network topology symbols in the style network diagrams use (a router is a cylinder with
 * arrows on its lid, a switch is a flat box with crossing arrows, and so on). They are drawn
 * here as original SVG rather than copied from any vendor's icon library, so the repo can
 * ship them, recolour them and draw them at any size.
 */
import { Pc, Switch, type Device } from "@ccna-sim/engine";

export type IconKind =
  | "router"
  | "switch"
  | "l3switch"
  | "pc"
  | "laptop"
  | "server"
  | "wlc"
  | "ap"
  | "firewall"
  | "cloud";

export const ICON_LABEL: Record<IconKind, string> = {
  router: "Router",
  switch: "Switch",
  l3switch: "Multilayer switch",
  pc: "PC",
  laptop: "Laptop",
  server: "Server",
  wlc: "Wireless LAN controller",
  ap: "Access point",
  firewall: "Firewall",
  cloud: "Cloud",
};

/** The symbol for a live device: laptops are Wi-Fi PCs, and a switch with `ip routing` is a multilayer switch. */
export function iconKindOf(d: Device): IconKind {
  if (d instanceof Pc && d.wifi) return "laptop";
  if (d instanceof Switch && d.ipRouting) return "l3switch";
  return d.kind;
}

type Pt = [number, number];
/** A face of a shape as an affine frame: origin plus the vectors along its two edges. */
type Face = { o: Pt; u: Pt; v: Pt };

/** Maps a point in a 100 x 100 square onto a face, so arrows lie flat on lids drawn in perspective. */
function onFace(f: Face, [s, t]: Pt): Pt {
  return [
    f.o[0] + (f.u[0] * s + f.v[0] * t) / 100,
    f.o[1] + (f.u[1] * s + f.v[1] * t) / 100,
  ];
}

/** An arrow from `a` to `b` in face space, as a polygon outline already mapped onto the face. */
function arrow(
  f: Face,
  a: Pt,
  b: Pt,
  shaft = 7,
  head = 20,
  headLen = 18,
): string {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  const [ux, uy] = [dx / len, dy / len];
  const [nx, ny] = [-uy, ux];
  const at = (along: number, side: number): Pt => [
    a[0] + ux * along + nx * side,
    a[1] + uy * along + ny * side,
  ];
  const neck = len - headLen;
  const pts = [
    at(0, shaft / 2),
    at(neck, shaft / 2),
    at(neck, head / 2),
    b,
    at(neck, -head / 2),
    at(neck, -shaft / 2),
    at(0, -shaft / 2),
  ];
  return pts
    .map((p) => onFace(f, p))
    .map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`)
    .join(" ");
}

const poly = (pts: Pt[]) => pts.map(([x, y]) => `${x},${y}`).join(" ");

/** Four arrows on the diagonals, two pointing in and two out: the router and multilayer switch lid. */
function crossArrows(
  f: Face,
  [shaft, head, headLen]: [number, number, number] = [7, 20, 18],
) {
  const towards = (dx: number, dy: number, r: number): Pt => [
    50 + dx * r,
    50 + dy * r,
  ];
  return (
    <g className="ico-arrows">
      <polygon
        points={arrow(
          f,
          towards(-1, -1, 30),
          towards(-1, -1, 6),
          shaft,
          head,
          headLen,
        )}
      />
      <polygon
        points={arrow(
          f,
          towards(1, 1, 30),
          towards(1, 1, 6),
          shaft,
          head,
          headLen,
        )}
      />
      <polygon
        points={arrow(
          f,
          towards(1, -1, 6),
          towards(1, -1, 31),
          shaft,
          head,
          headLen,
        )}
      />
      <polygon
        points={arrow(
          f,
          towards(-1, 1, 6),
          towards(-1, 1, 31),
          shaft,
          head,
          headLen,
        )}
      />
    </g>
  );
}

/** Two arrows each way, crossing: the Layer 2 switch lid. */
function switchArrows(f: Face) {
  return (
    <g className="ico-arrows">
      <polygon points={arrow(f, [8, 28], [50, 28], 16, 40, 16)} />
      <polygon points={arrow(f, [52, 28], [94, 28], 16, 40, 16)} />
      <polygon points={arrow(f, [48, 72], [6, 72], 16, 40, 16)} />
      <polygon points={arrow(f, [92, 72], [50, 72], 16, 40, 16)} />
    </g>
  );
}

/** A flat appliance box (switch, WLC): lid, front and right side. */
function slab(top: Pt[], front: Pt[], side: Pt[]) {
  return (
    <>
      <polygon className="ico-front" points={poly(front)} />
      <polygon className="ico-side" points={poly(side)} />
      <polygon className="ico-top" points={poly(top)} />
    </>
  );
}

function Shape({ kind }: { kind: IconKind }) {
  switch (kind) {
    case "router": {
      // A short cylinder: lid ellipse centred (32,15), radius 27 x 9.
      const lid: Face = { o: [5, 6], u: [54, 0], v: [0, 18] };
      return (
        <>
          <path className="ico-front" d="M5 15 V33 A27 9 0 0 0 59 33 V15 Z" />
          <ellipse className="ico-top" cx="32" cy="15" rx="27" ry="9" />
          {crossArrows(lid)}
        </>
      );
    }
    case "switch": {
      const lid: Face = { o: [15, 12], u: [46, 0], v: [-12, 12] };
      return (
        <>
          {slab(
            [
              [15, 12],
              [61, 12],
              [49, 24],
              [3, 24],
            ],
            [
              [3, 24],
              [49, 24],
              [49, 37],
              [3, 37],
            ],
            [
              [49, 24],
              [61, 12],
              [61, 25],
              [49, 37],
            ],
          )}
          {switchArrows(lid)}
        </>
      );
    }
    case "l3switch": {
      const lid: Face = { o: [17, 3], u: [40, 0], v: [-11, 11] };
      return (
        <>
          {slab(
            [
              [17, 3],
              [57, 3],
              [46, 14],
              [6, 14],
            ],
            [
              [6, 14],
              [46, 14],
              [46, 45],
              [6, 45],
            ],
            [
              [46, 14],
              [57, 3],
              [57, 34],
              [46, 45],
            ],
          )}
          {crossArrows(lid, [13, 32, 22])}
          <g className="ico-arrows">
            <polygon
              points={arrow(
                { o: [6, 14], u: [40, 0], v: [0, 31] },
                [14, 50],
                [50, 50],
                8,
                20,
                14,
              )}
            />
            <polygon
              points={arrow(
                { o: [6, 14], u: [40, 0], v: [0, 31] },
                [86, 50],
                [50, 50],
                8,
                20,
                14,
              )}
            />
          </g>
        </>
      );
    }
    case "wlc": {
      return (
        <>
          {slab(
            [
              [15, 12],
              [61, 12],
              [49, 24],
              [3, 24],
            ],
            [
              [3, 24],
              [49, 24],
              [49, 37],
              [3, 37],
            ],
            [
              [49, 24],
              [61, 12],
              [61, 25],
              [49, 37],
            ],
          )}
          <g className="ico-arrows">
            <polygon
              points={arrow(
                { o: [15, 12], u: [46, 0], v: [-12, 12] },
                [10, 50],
                [54, 50],
                22,
                56,
                18,
              )}
            />
            <polygon
              points={arrow(
                { o: [15, 12], u: [46, 0], v: [-12, 12] },
                [92, 50],
                [48, 50],
                22,
                56,
                18,
              )}
            />
          </g>
          <g className="ico-waves">
            <path d="M20 33.5 a6 6 0 0 1 12 0" />
            <path d="M16.5 33.5 a9.5 9.5 0 0 1 19 0" />
            <circle cx="26" cy="33.5" r="1.6" />
          </g>
        </>
      );
    }
    case "ap":
      return (
        <>
          <path className="ico-front" d="M10 30 V35 A22 7 0 0 0 54 35 V30 Z" />
          <ellipse className="ico-top" cx="32" cy="30" rx="22" ry="7" />
          <ellipse className="ico-led" cx="32" cy="30" rx="4" ry="1.5" />
          <g className="ico-waves on-bg">
            <path d="M24 18 a10 10 0 0 1 16 0" />
            <path d="M18 13 a17 17 0 0 1 28 0" />
            <path d="M12 8 a24 24 0 0 1 40 0" />
          </g>
        </>
      );
    case "pc":
      return (
        <>
          <rect
            className="ico-front"
            x="10"
            y="3"
            width="44"
            height="31"
            rx="3"
          />
          <rect
            className="ico-screen"
            x="14"
            y="7"
            width="36"
            height="23"
            rx="1"
          />
          <polygon className="ico-side" points="28,34 36,34 38,41 26,41" />
          <rect
            className="ico-top"
            x="17"
            y="41"
            width="30"
            height="4"
            rx="1.5"
          />
        </>
      );
    case "laptop":
      return (
        <>
          <rect
            className="ico-front"
            x="13"
            y="5"
            width="38"
            height="27"
            rx="2.5"
          />
          <rect
            className="ico-screen"
            x="16.5"
            y="8.5"
            width="31"
            height="20"
            rx="1"
          />
          <polygon className="ico-top" points="13,32 51,32 60,42 4,42" />
          <rect
            className="ico-side"
            x="4"
            y="42"
            width="56"
            height="3"
            rx="1"
          />
          <polygon className="ico-key" points="27,36 37,36 38,39.5 26,39.5" />
        </>
      );
    case "server":
      return (
        <>
          <polygon className="ico-top" points="20,6 44,6 50,2 26,2" />
          <polygon className="ico-side" points="44,6 50,2 50,42 44,46" />
          <rect className="ico-front" x="20" y="6" width="24" height="40" />
          <g className="ico-bays">
            <rect x="23" y="10" width="18" height="4" />
            <rect x="23" y="17" width="18" height="4" />
            <rect x="23" y="24" width="18" height="4" />
            <circle cx="32" cy="38" r="2" />
          </g>
        </>
      );
    case "firewall":
      return (
        <>
          <polygon className="ico-top" points="12,8 56,8 50,14 6,14" />
          <polygon className="ico-side" points="50,14 56,8 56,38 50,44" />
          <rect className="ico-front" x="6" y="14" width="44" height="30" />
          <g className="ico-mortar">
            <path d="M6 21.5 H50 M6 29 H50 M6 36.5 H50" />
            <path d="M20 14 V21.5 M36 14 V21.5 M13 21.5 V29 M28 21.5 V29 M43 21.5 V29 M20 29 V36.5 M36 29 V36.5 M13 36.5 V44 M28 36.5 V44 M43 36.5 V44" />
          </g>
        </>
      );
    case "cloud":
      return (
        <path
          className="ico-cloud"
          d="M16 40 a10 10 0 0 1 -1 -20 a13 13 0 0 1 24 -7 a10 10 0 0 1 14 9 a9 9 0 0 1 -1 18 Z"
        />
      );
  }
}

/** A device symbol. Renders an `<svg>`, so it nests inside other SVG (pass x/y) or sits in HTML. */
export function DeviceIcon({
  kind,
  size = 48,
  x,
  y,
  className,
  title,
}: {
  kind: IconKind;
  size?: number;
  x?: number;
  y?: number;
  className?: string;
  title?: string;
}) {
  return (
    <svg
      className={["device-icon", `ico-${kind}`, className]
        .filter(Boolean)
        .join(" ")}
      viewBox="0 0 64 48"
      width={size}
      height={(size * 48) / 64}
      x={x}
      y={y}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
    >
      {title && <title>{title}</title>}
      <Shape kind={kind} />
    </svg>
  );
}
