import { useEffect, useState } from 'react';
import { Router, WirelessController, findLab } from '@ccna-sim/engine';
import { TopologyCanvas } from './components/TopologyCanvas';
import { DeviceTerminal } from './components/DeviceTerminal';
import { LabCatalog } from './components/LabCatalog';
import { LabPanel } from './components/LabPanel';
import { CapturePanel } from './components/CapturePanel';
import { WlcPanel } from './components/WlcPanel';
import { ExamView } from './components/ExamView';
import { PbqView } from './components/pbq/PbqView';
import { useNetwork } from './state/network';
import { DeviceIcon } from './components/DeviceIcon';
import { useStudy } from './state/study';

/** Routes: "" is the sandbox, "#/labs" the catalog, "#/labs/<id>" one lab, "#/exam" the practice exam, "#/pbq" the PBQ trainer. Links can be shared. */
type Route = { view: 'sandbox' } | { view: 'catalog' } | { view: 'lab'; id: string } | { view: 'exam' } | { view: 'pbq' };

function parseHash(hash: string): Route {
  if (/^#\/exam\b/.test(hash)) return { view: 'exam' };
  if (/^#\/pbq\b/.test(hash)) return { view: 'pbq' };
  const m = /^#\/labs(?:\/([\w-]+))?/.exec(hash);
  if (!m) return { view: 'sandbox' };
  return m[1] ? { view: 'lab', id: m[1] } : { view: 'catalog' };
}

function go(hash: string) {
  window.location.hash = hash;
}

export function App() {
  // Subscribing to `version` re-renders the header and console bar after CLI changes (hostname etc).
  const { topology, selectedId, error, capture, cable, setCable, addDevice, removeDevice, loadDemo, clear, openCapture, closeCapture, sendBreak } = useNetwork();
  useNetwork((s) => s.version);
  const { run, start, exit } = useStudy();
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));
  const [gui, setGui] = useState(false);

  // The simulated clock follows the wall clock, so `reload in 1` really reloads a minute later.
  useEffect(() => {
    const timer = window.setInterval(() => useNetwork.getState().tick(1000), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const onHash = () => setRoute(parseHash(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Keep the engine in step with the URL: open the lab it names, or hand the canvas back to the sandbox.
  useEffect(() => {
    if (route.view === 'lab') {
      if (!findLab(route.id)) go('#/labs');
      else if (run?.lab.id !== route.id) start(route.id);
    } else if (run) {
      exit();
    }
  }, [route, run, start, exit]);

  const selected = selectedId ? topology.devices.get(selectedId) : undefined;
  const inLab = route.view === 'lab' && run;
  const tab = route.view === 'sandbox' ? 'sandbox' : route.view === 'exam' ? 'exam' : route.view === 'pbq' ? 'pbq' : 'labs';
  const page = route.view === 'catalog' || route.view === 'exam' || route.view === 'pbq';

  return (
    <div className={`layout ${route.view}`}>
      <header>
        <h1>CCNA Simulator</h1>
        <nav className="tabs" aria-label="Mode">
          <button className={tab === 'sandbox' ? 'active' : ''} aria-current={tab === 'sandbox'} onClick={() => go('#/')}>
            Sandbox
          </button>
          <button className={tab === 'labs' ? 'active' : ''} aria-current={tab === 'labs'} onClick={() => go('#/labs')}>
            Labs
          </button>
          <button className={tab === 'exam' ? 'active' : ''} aria-current={tab === 'exam'} onClick={() => go('#/exam')}>
            Exam
          </button>
          <button className={tab === 'pbq' ? 'active' : ''} aria-current={tab === 'pbq'} onClick={() => go('#/pbq')}>
            PBQ
          </button>
        </nav>
        {route.view === 'sandbox' && (
          <div className="toolbar" role="toolbar" aria-label="Topology">
            <button className="add-device" onClick={() => addDevice('router')}>
              <DeviceIcon kind="router" size={22} /> + Router
            </button>
            <button className="add-device" onClick={() => addDevice('switch')}>
              <DeviceIcon kind="switch" size={22} /> + Switch
            </button>
            <button className="add-device" onClick={() => addDevice('pc')}>
              <DeviceIcon kind="pc" size={22} /> + PC
            </button>
            <button className="add-device" onClick={() => addDevice('laptop')}>
              <DeviceIcon kind="laptop" size={22} /> + Laptop
            </button>
            <button className="add-device" onClick={() => addDevice('server')}>
              <DeviceIcon kind="server" size={22} /> + Server
            </button>
            <button className="add-device" onClick={() => addDevice('wlc')}>
              <DeviceIcon kind="wlc" size={22} /> + WLC
            </button>
            <button className="add-device" onClick={() => addDevice('ap')}>
              <DeviceIcon kind="ap" size={22} /> + AP
            </button>
            <label className="cable-pick" title="The cable a drag between two devices fits">
              Cable
              <select value={cable} onChange={(e) => setCable(e.target.value as typeof cable)}>
                <option value="auto">Automatic</option>
                <option value="straight">Straight-through</option>
                <option value="crossover">Crossover</option>
              </select>
            </label>
            <span className="sep" />
            <button onClick={loadDemo}>Load demo</button>
            <button onClick={() => window.confirm('Start from an empty canvas?') && clear()}>Clear</button>
          </div>
        )}
        {!page && (
          <button className={capture.open ? 'active' : ''} aria-pressed={capture.open} onClick={() => (capture.open ? closeCapture() : openCapture(capture.link))}>
            Capture
          </button>
        )}
        {!page && (
          <span className="hint">
            {error ??
              (inLab
                ? 'Click a device to open its console, or a cable to capture its traffic. Objectives update as you type.'
                : 'Drag between devices to cable them. Click a device to open its console, or a cable to capture its traffic.')}
          </span>
        )}
      </header>

      {route.view === 'pbq' ? (
        <main className="catalog-wrap">
          <PbqView />
        </main>
      ) : route.view === 'exam' ? (
        <main className="catalog-wrap">
          <ExamView />
        </main>
      ) : route.view === 'catalog' ? (
        <main className="catalog-wrap">
          <LabCatalog onOpen={(id) => go(`#/labs/${id}`)} />
        </main>
      ) : (
        <>
          {inLab && (
            <aside className="lab-panel">
              <LabPanel onBack={() => go('#/labs')} onOpen={(id) => go(`#/labs/${id}`)} />
            </aside>
          )}
          <main className="canvas">
            <div className="flow">
              <TopologyCanvas key={inLab ? run.lab.id : 'sandbox'} />
            </div>
            {capture.open && <CapturePanel canEdit={!inLab} />}
          </main>
          <aside className="console">
            {selected ? (
              <>
                <div className="console-bar">
                  <span>
                    {selected.hostname} <small>{selected.kind}</small>
                  </span>
                  {selected instanceof WirelessController && (
                    <button aria-pressed={gui} onClick={() => setGui(!gui)}>
                      {gui ? 'CLI' : 'Web GUI'}
                    </button>
                  )}
                  {selected instanceof Router && (
                    <button title="Ctrl+Break: within a minute of a reload, stops the boot in ROMMON" onClick={sendBreak}>
                      Send Break
                    </button>
                  )}
                  {!inLab && <button onClick={() => removeDevice(selected.id)}>Delete device</button>}
                </div>
                {selected instanceof WirelessController && gui ? <WlcPanel wlc={selected} /> : <DeviceTerminal key={selected.id} device={selected} />}
              </>
            ) : inLab ? (
              <div className="empty">
                <p>No device selected.</p>
                <p>Click a device on the canvas to open its console, then work through the objectives in the lab sheet.</p>
              </div>
            ) : (
              <div className="empty">
                <p>No device selected.</p>
                <p>
                  Try the demo: open <b>PC1</b> and run <code>ping 192.168.30.10</code> or <code>tracert 192.168.30.10</code>, then open <b>R1</b> and run{' '}
                  <code>enable</code> and <code>show ip route</code>.
                </p>
                <p>
                  Ready for guided practice? Open the <a href="#/labs">Labs</a> tab.
                </p>
              </div>
            )}
          </aside>
        </>
      )}
    </div>
  );
}
