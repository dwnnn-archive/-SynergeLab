// 선택적 UI 검증: Playwright와 Chromium이 설치된 환경에서 실행합니다.
// 정적 서버의 주소는 WIREFRAME_URL, 모듈 경로는 PLAYWRIGHT_MODULE로 지정할 수 있습니다.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const output = path.resolve(__dirname, '..');
const url = process.env.WIREFRAME_URL || 'http://127.0.0.1:3000/index.html';

(async () => {
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  const checks = [];
  page.on('pageerror', e => errors.push(e.message));
  async function check(name, test) { await test(); checks.push({ name, passed: true }); }
  try {
    await page.goto(url);
    await check('전체 12개 화면 표시', async () => assert.equal(await page.locator('.tile').count(), 12));
    await page.locator('#jury-tab').click();
    await check('심사위원 설명과 현재 구현 범위 표시', async () => {
      assert.equal(await page.locator('#jury').isVisible(), true);
      assert.match(await page.locator('#jury').innerText(), /AI·외부 API 미연결/);
      assert.match(await page.locator('#jury').innerText(), /실측 전/);
    });
    for (const [id, length] of [['kiosk', 6], ['recovery', 5], ['taxi', 6]]) {
      await check(`${id} 시연 ${length}개 장면과 설명 화면 복귀`, async () => {
        await page.locator(`[data-demo="${id}"]`).click();
        for (let i = 0; i < length; i++) {
          assert.match(await page.locator('#demo-run h2').innerText(), new RegExp(`${i + 1}/${length}`));
          assert.equal(await page.locator('#device .phone').isVisible(), true);
          if (id === 'kiosk' && i === 4) assert.equal(await page.locator('#device .marked').count(), 1);
          if (id === 'recovery' && i === 0) assert.match(await page.locator('#device h3').innerText(), /한 번 더/);
          if (id === 'recovery' && i === 1) assert.match(await page.locator('#device h3').innerText(), /카메라/);
          if (id === 'taxi' && i === 2) assert.match(await page.locator('#device h3').innerText(), /추가 요금/);
          if (id === 'taxi' && i === 4) assert.match(await page.locator('#device h3').innerText(), /범위 안/);
          await page.locator('[data-demo-action=next]').click();
        }
        assert.equal(await page.locator('#jury').isVisible(), true);
        assert.equal(await page.locator('#demo-run').isVisible(), false);
      });
    }
    await check('시연 이전 장면 이동 및 중간 종료', async () => {
      await page.locator('[data-demo=kiosk]').click();
      await page.locator('[data-demo-action=next]').click();
      await page.locator('[data-demo-action=prev]').click();
      assert.match(await page.locator('#demo-run h2').innerText(), /1\/6/);
      await page.locator('[data-demo-action=exit]').click();
      assert.equal(await page.locator('#jury').isVisible(), true);
    });
    await page.locator('#prototype').click();
    await check('직접 금액 수정 후 결과 재계산', async () => {
      await page.locator('#screenlist [data-go=amount]').click();
      await page.locator('#device [name=amount]').fill('45000');
      await page.getByRole('button', { name: '이 금액으로 비교하기', exact: true }).click();
      assert.match(await page.locator('#device h3').innerText(), /추가 요금/);
      await page.getByRole('button', { name: '금액 수정하기', exact: true }).click();
      await page.locator('#device [name=amount]').fill('25000');
      await page.getByRole('button', { name: '이 금액으로 비교하기', exact: true }).click();
      assert.match(await page.locator('#device h3').innerText(), /범위 안/);
    });
    await check('한국어 카드 저장과 재열람', async () => {
      await page.getByRole('button', { name: '기사님께 확인 요청', exact: true }).click();
      await page.getByRole('button', { name: '이 카드 저장하기', exact: true }).click();
      await page.locator('#device [data-go=saved]').click();
      assert.match(await page.locator('#device').innerText(), /이 금액에 어떤 추가 요금/);
    });
    await check('오류 상태 전환', async () => {
      await page.locator('#screenlist [data-go=action]').click();
      for (const variant of ['blur', 'unknown', 'network', 'loading']) {
        await page.locator(`[data-variant=${variant}]`).click();
        assert.equal(await page.locator('#device .marked').count(), 0);
      }
      await page.locator('#screenlist [data-go=comparison]').click();
      await page.locator('[data-variant=unavailable]').click();
      assert.match(await page.locator('#device h3').innerText(), /비교할/);
    });
    await check('390px 심사위원 설명 화면에 가로 넘침 없음', async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.locator('#jury-tab').click();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    });
    await check('390px 주요 모바일 화면에 가로 넘침 없음', async () => {
      await page.locator('#prototype').click();
      for (const id of ['welcome', 'home', 'capture', 'review', 'action', 'card', 'guide', 'transit', 'taxi', 'amount', 'comparison', 'saved']) {
        await page.locator(`#screenlist [data-go=${id}]`).click();
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, id);
        assert.equal(await page.locator('#device .screenbody').evaluate(e => e.scrollWidth > e.clientWidth), false, id);
      }
    });
    await check('모바일 발표자 제어 화면에 가로 넘침 없음', async () => {
      await page.locator('#jury-tab').click();
      await page.locator('[data-demo=taxi]').click();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    });
    await page.goto(url + '?view=jury');
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: path.join(output, '심사위원-설명.png'), fullPage: true });
    await check('브라우저 스크립트 오류 없음', async () => assert.deepEqual(errors, []));
    const report = {
      checkedAt: new Date().toISOString(),
      scope: 'HTML 와이어프레임 UI만 검증. 실제 AI·API·환율·요금·응답속도는 미검증.',
      browser: await browser.version(),
      sourceSha256: require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(output, 'index.html'))).digest('hex'),
      passed: checks.length, failed: 0, checks,
    };
    fs.writeFileSync(path.join(output, '검증결과.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ passed: checks.length, failed: 0 }));
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
