import { expect, test } from '@playwright/test';

test('practise a drag-and-drop PBQ with partial credit', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'PBQ', exact: true }).click();
  await expect(page).toHaveURL(/#\/pbq$/);
  await expect(page.locator('.pbq-hero h2')).toContainText('Hands-on questions');

  await page.getByRole('button', { name: 'DNS record types' }).click();
  // Click to pick a token up, click a slot to drop it.
  await page.locator('.pbq-pool .pbq-token', { hasText: /^MX$/ }).click();
  await page.getByRole('button', { name: 'Answer for: Tell other domains where to deliver email for branch.lab' }).click();
  await expect(page.locator('.pbq-pool .pbq-token', { hasText: /^MX$/ })).toHaveCount(0);
  // Drag works too.
  await page.locator('.pbq-pool .pbq-token', { hasText: /^CNAME$/ }).dragTo(page.getByRole('button', { name: 'Answer for: Map www.branch.lab to 192.0.2.80' }));

  await page.getByRole('button', { name: 'Check answer' }).click();
  await expect(page.getByRole('status')).toContainText('1 / 6 correct');
  await expect(page.locator('.pbq-slot.bad').first()).toContainText('Correct:');

  // The attempt is remembered on the home page.
  await page.getByRole('button', { name: 'End session' }).click();
  await page.getByRole('button', { name: 'Back to trainer' }).click();
  await expect(page.locator('.pbq-stats')).toContainText('1/');
  await expect(page.locator('.pbq-bank tr', { hasText: 'DNS record types' })).toContainText('Weak');
});

test('a CLI simulation is graded by the live network', async ({ page }) => {
  await page.goto('./#/pbq');
  await page.getByRole('button', { name: 'Add a branch router to OSPF' }).click();
  await page.getByRole('tab', { name: 'R3' }).click();
  await page.locator('.pbq-lab-console .xterm-screen').click();
  for (const line of ['enable', 'conf t', 'router ospf 1', 'router-id 3.3.3.3', 'network 10.0.13.0 0.0.0.3 area 0', 'network 192.168.3.0 0.0.0.255 area 0', 'passive-interface g0/0', 'end']) {
    await page.keyboard.type(line);
    await page.keyboard.press('Enter');
  }
  await expect(page.locator('.pbq-lab-console .xterm-rows')).toContainText('FULL');
  // Switching to another console tab and back keeps R3's screen.
  await page.getByRole('tab', { name: 'R1' }).click();
  await expect(page.locator('.pbq-lab-console .xterm-rows')).toContainText('Connected to R1');
  await page.getByRole('tab', { name: 'R3' }).click();
  await expect(page.locator('.pbq-lab-console .xterm-rows')).toContainText('FULL');
  await page.getByLabel("R3's route to 192.168.1.0/24 shows [110/2]. What is the 2?").selectOption({ index: 2 });
  await page.getByRole('button', { name: 'Check answer' }).click();
  await expect(page.getByRole('status')).toContainText('6 / 7 correct');
  await expect(page.locator('.pbq-tasks li.ok')).toHaveCount(5);
});

test('a test-centre exam has mark for review, item review and a scaled score', async ({ page }) => {
  await page.goto('./#/pbq');
  await page.getByRole('button', { name: 'Start a practice exam' }).click();
  await page.getByLabel('Questions').selectOption('3');
  await page.getByRole('button', { name: 'Begin exam' }).click();

  await expect(page.locator('.tc-bar')).toContainText('Question 1 of 3');
  await expect(page.getByRole('timer')).toContainText(/Time remaining 1[45]:\d\d/);
  // No title, objective or type on the exam screen.
  await expect(page.locator('.pbq-pills')).toHaveCount(0);
  await page.getByLabel('Mark for review').check();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('.tc-bar')).toContainText('Question 2 of 3');

  await page.getByRole('button', { name: 'Item review' }).click();
  const rows = page.locator('.tc-review tbody tr');
  await expect(rows.nth(0)).toContainText('Marked');
  await expect(rows.nth(2)).toContainText('Unseen');

  page.on('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'End exam' }).click();
  await expect(page.getByRole('status')).toContainText('/ 1000');
  await expect(page.locator('.pbq-review > li')).toHaveCount(3);
  await page.locator('.pbq-review-head').first().click();
  await expect(page.locator('.pbq-review-body')).toBeVisible();
});

test('the exam is marked when time runs out', async ({ page }) => {
  await page.clock.install();
  await page.goto('./#/pbq');
  await page.getByRole('button', { name: 'Start a practice exam' }).click();
  await page.getByLabel('Questions').selectOption('3');
  await page.getByLabel('Minutes per question').selectOption('3');
  await page.getByRole('button', { name: 'Begin exam' }).click();
  await expect(page.locator('.tc-bar')).toContainText('Question 1 of 3');
  await page.clock.fastForward('09:01');
  await expect(page.getByRole('status')).toContainText('/ 1000');
});
