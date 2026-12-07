import { describe, expect, it } from "vitest";
import {
  Pc,
  Router,
  Switch,
  Topology,
  cableWorks,
  correctCable,
  portWiring,
  resetMacAllocator,
} from "../src";
import { ios } from "./helpers";

function pair() {
  resetMacAllocator();
  const t = new Topology();
  const sw1 = t.add(new Switch("SW1"));
  const sw2 = t.add(new Switch("SW2"));
  const r1 = t.add(new Router("R1"));
  const pc = t.add(new Pc("PC1"));
  return { t, sw1, sw2, r1, pc };
}

describe("Ethernet cable types", () => {
  it("knows which ports are MDI and which are MDI-X", () => {
    const { sw1, r1, pc } = pair();
    expect(portWiring(sw1.iface("g0/1"))).toBe("mdix");
    expect(portWiring(r1.iface("g0/0"))).toBe("mdi");
    expect(portWiring(pc.nic)).toBe("mdi");
  });

  it("picks crossover for like devices and straight-through for unlike devices", () => {
    const { sw1, sw2, r1, pc } = pair();
    expect(correctCable(sw1.iface("g0/1"), sw2.iface("g0/1"))).toBe(
      "crossover",
    );
    expect(correctCable(r1.iface("g0/0"), pc.nic)).toBe("crossover");
    expect(correctCable(pc.nic, sw1.iface("g0/1"))).toBe("straight");
    expect(correctCable(r1.iface("g0/0"), sw1.iface("g0/2"))).toBe("straight");
  });

  it("fits the right cable when none is named", () => {
    const { t, sw1, sw2, pc } = pair();
    expect(t.connect(sw1.iface("g0/1"), sw2.iface("g0/1")).cable).toBe(
      "crossover",
    );
    expect(t.connect(pc.nic, sw1.iface("g0/2")).cable).toBe("straight");
  });

  it("brings a wrong cable up while Auto-MDIX is on at either end", () => {
    const { t, sw1, sw2 } = pair();
    const link = t.connect(sw1.iface("g0/1"), sw2.iface("g0/1"), "straight");
    expect(cableWorks(link)).toBe(true);
    expect(sw1.iface("g0/1").isUp).toBe(true);
    ios(sw1, "enable\nconf t\nint g0/1\nno mdix auto");
    expect(sw1.iface("g0/1").isUp).toBe(true);
    ios(sw2, "enable\nconf t\nint g0/1\nno mdix auto");
    expect(cableWorks(link)).toBe(false);
    expect(sw1.iface("g0/1").isUp).toBe(false);
    expect(sw2.iface("g0/1").isUp).toBe(false);
    expect(ios(sw1, "enable\nshow interfaces status")).toMatch(
      /Gi0\/1\s+notconnect/,
    );
  });

  it("keeps the right cable up with Auto-MDIX off at both ends", () => {
    const { t, sw1, sw2 } = pair();
    t.connect(sw1.iface("g0/1"), sw2.iface("g0/1"), "crossover");
    ios(sw1, "enable\nconf t\nint g0/1\nno mdix auto");
    ios(sw2, "enable\nconf t\nint g0/1\nno mdix auto");
    expect(sw1.iface("g0/1").isUp).toBe(true);
  });

  it("shows no mdix auto in the running config and mdix auto removes it", () => {
    const { sw1 } = pair();
    ios(sw1, "enable\nconf t\nint g0/3\nno mdix auto");
    expect(ios(sw1, "enable\nshow running-config")).toContain(" no mdix auto");
    ios(sw1, "enable\nconf t\nint g0/3\nmdix auto");
    expect(ios(sw1, "enable\nshow running-config")).not.toContain("mdix");
    expect(sw1.iface("g0/3").mdix).toBeUndefined();
  });
});
