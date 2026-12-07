import { expect, test } from '@playwright/test';
import { openDevice, terminal, typeLines } from './helpers';

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('.device-node')).toHaveCount(7);
});

test('loads the demo network', async ({ page }) => {
  await expect(page).toHaveTitle(/CCNA Simulator/);
  for (const name of ['R1', 'R2', 'SW1', 'PC1']) await expect(page.locator('.device-node .name', { hasText: name }).first()).toBeVisible();
  await expect(page.locator('.react-flow__edge')).not.toHaveCount(0);
});

test('PC1 pings across both routers', async ({ page }) => {
  await openDevice(page, 'PC1');
  await typeLines(page, 'ping 192.168.30.10');
  await expect(terminal(page)).toContainText('Ping statistics for 192.168.30.10');
  // The first ping loses packets while ARP resolves on each hop, just like real IOS; the second is clean.
  await expect(terminal(page)).toContainText('Reply from 192.168.30.10');
  await typeLines(page, 'ping 192.168.30.10');
  await expect(terminal(page)).toContainText('Received = 4, Lost = 0');
});

test('the router console speaks IOS', async ({ page }) => {
  await openDevice(page, 'R1');
  await typeLines(page, 'enable', 'show ip route');
  await expect(terminal(page)).toContainText('Gateway of last resort');
  await expect(terminal(page)).toContainText(/S\s+192\.168\.30\.0/);
  await typeLines(page, 'conf t', 'hostname EDGE1', 'end');
  await expect(page.locator('.console-bar')).toContainText('EDGE1');
  await expect(page.locator('.device-node .name', { hasText: 'EDGE1' })).toBeVisible();
});

test('Tab completes IOS keywords like a real console', async ({ page }) => {
  await openDevice(page, 'R1');
  await page.locator('.console .xterm-screen').click();
  await page.keyboard.type('en');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(terminal(page)).toContainText('R1#');
  for (const word of ['sh', 'ip', 'ro']) {
    await page.keyboard.type(word);
    await page.keyboard.press('Tab');
  }
  await expect(terminal(page)).toContainText('R1#show ip route');
  await page.keyboard.press('Enter');
  await expect(terminal(page)).toContainText('Gateway of last resort');
  // An ambiguous word is reprinted unchanged on a new line.
  await page.keyboard.type('c');
  await page.keyboard.press('Tab');
  await expect(terminal(page)).toContainText(/R1#c\s*R1#c/);
});

test('adds and deletes a device', async ({ page }) => {
  await page.getByRole('button', { name: '+ Router' }).click();
  await expect(page.locator('.device-node')).toHaveCount(8);
  await page.locator('.device-node').last().click();
  await page.getByRole('button', { name: 'Delete device' }).click();
  await expect(page.locator('.device-node')).toHaveCount(7);
});

test('captures packets crossing a cable', async ({ page }) => {
  await page.getByRole('button', { name: 'Capture' }).click();
  // PC1 pings across the network; its frames show up in the capture list.
  await openDevice(page, 'PC1');
  await typeLines(page, 'ping 192.168.30.10');
  const capture = page.locator('.capture');
  await expect(capture).toBeVisible();
  await expect(capture.locator('.capture-list tbody tr')).not.toHaveCount(0);
  // Filter down to ICMP and open a frame's detail.
  await capture.getByPlaceholder(/Filter/).fill('icmp');
  await expect(capture.locator('.capture-list tbody tr.proto-icmp').first()).toBeVisible();
  await capture.locator('.capture-list tbody tr').first().click();
  await expect(capture.locator('.capture-detail')).toContainText('Internet Protocol Version 4');
  // An invalid filter is flagged, not applied.
  await capture.getByPlaceholder(/Filter/).fill('nonsense ==');
  await expect(capture.locator('input.filter.invalid')).toBeVisible();
});

test('each console keeps its screen, mode and history when you switch devices', async ({ page }) => {
  await openDevice(page, 'R1');
  await typeLines(page, 'enable', 'conf t', 'line vty 0 4');
  await expect(terminal(page)).toContainText('R1(config-line)#');
  await page.keyboard.type('transport input');

  // Go and ping from a PC, as you would to test the config.
  await openDevice(page, 'PC1');
  await typeLines(page, 'ping 192.168.10.1');
  await expect(terminal(page)).toContainText('Ping statistics for 192.168.10.1');

  // Back on R1, the earlier commands, the config mode and the half-typed line are all still there.
  await page.locator('.device-node', { has: page.locator('.name', { hasText: /^R1$/ }) }).click();
  await expect(page.locator('.console-bar')).toContainText('R1');
  await expect(terminal(page)).toContainText('Connected to R1');
  await expect(terminal(page)).toContainText('R1(config)#line vty 0 4');
  await expect(terminal(page)).toContainText('R1(config-line)#transport input');
  await expect(terminal(page)).not.toContainText('Reply from');
  await page.keyboard.type(' ssh');
  await page.keyboard.press('Enter');
  // The up arrow recalls this device's own history, not PC1's ping.
  await page.keyboard.press('ArrowUp');
  await expect(terminal(page)).toContainText(/R1\(config-line\)#transport input ssh\s*$/m);
  await page.keyboard.press('ArrowUp');
  await expect(terminal(page)).toContainText(/R1\(config-line\)#line vty 0 4\s*$/m);
});
