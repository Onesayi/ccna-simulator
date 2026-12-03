import { describe, expect, it } from 'vitest';
import { IosDevice, LABS, LabRun, configFile, resetMacAllocator } from '../src';

/**
 * Every lab's solved configuration must survive `write memory` and a reload: the startup-config
 * replays without errors and comes back as the same running configuration.
 */
describe('saved configurations reload cleanly', () => {
  for (const lab of LABS) {
    it(lab.id, () => {
      resetMacAllocator();
      const run = new LabRun(lab);
      run.applySolution();
      for (const d of run.topology.devices.values()) {
        if (!(d instanceof IosDevice)) continue;
        const saved = configFile(d);
        d.startupConfig = saved;
        d.reload();
        run.topology.converge();
        const errors = d.bootText.split('\n').filter((l, i, all) => l.startsWith('% ') || all[i + 1]?.startsWith('% '));
        expect(errors.join(' / ').slice(0, 1500), `${lab.id} ${d.hostname}`).toBe('');
        expect(configFile(d), `${lab.id} ${d.hostname}`).toBe(saved);
      }
    });
  }
});
