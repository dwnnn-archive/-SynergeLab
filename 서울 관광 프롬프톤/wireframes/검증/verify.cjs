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
    await page.locator('#overview').click();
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
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(url);
    const screen = async id => page.locator(`#screenlist [data-go=${id}]`).click();
    const device = selector => page.locator('#device ' + selector);
    await check('진입 시 AI 한계 고지와 사진 없는 대체 경로', async () => {
      assert.match(await device('.screenbody').innerText(), /잘못 읽을 수/);
      assert.match(await device('.screenbody').innerText(), /실제 AI는 연결 전/);
      await device('[data-go=saved]').click();
      assert.match(await device('.screenbody').innerText(), /사진 없이 바로/);
    });
    await check('언어·통화 설정 복귀 시 보존 및 미지원 환산 구분', async () => {
      await screen('welcome');
      await device('[name=language]').selectOption('영어');
      await device('[name=currency]').selectOption('USD');
      await device('[data-action=start]').click();
      await device('[data-go=welcome]').click();
      assert.equal(await device('[name=language]').inputValue(), '영어');
      assert.equal(await device('[name=currency]').inputValue(), 'USD');
      await screen('comparison');
      assert.match(await device('.screenbody').innerText(), /달러 환산은 준비 중/);
      assert.doesNotMatch(await device('.screenbody').innerText(), /약 ฿/);
      await screen('welcome');
      await device('[name=currency]').selectOption('THB');
      await device('[data-action=start]').click();
    });
    await check('지원하지 않는 질문은 입력 보존과 수정 안내', async () => {
      await device('[name=question]').fill('오늘 날씨는 어때요?');
      await device('[data-form=question] button').click();
      assert.equal(await device('[name=question]').inputValue(), '오늘 날씨는 어때요?');
      assert.equal(await device('[name=question]').getAttribute('aria-invalid'), 'true');
      assert.match(await device('#question-error').innerText(), /이 체험에서는/);
    });
    await check('질문 예시는 자동 전송 없이 입력 후 확인', async () => {
      await device('[data-question="지하철을 어떻게 타요?"]').click();
      assert.equal(await device('[name=question]').inputValue(), '지하철을 어떻게 타요?');
      assert.equal(await device('[data-form=question]').count(), 1);
      await device('[data-form=question] button').click();
      assert.match(await device('.step').first().innerText(), /열차 방향/);
    });
    await check('분석 중 취소와 오류 재시도에서 목적 보존', async () => {
      await screen('review');
      await device('[name=goal]').selectOption('언어 변경');
      await device('[data-action=analyze]').click();
      assert.equal(await device('.marked').count(), 0);
      await device('[data-go=review]').click();
      assert.equal(await device('[name=goal]').inputValue(), '언어 변경');
      await device('[name=goal]').selectOption('포장 주문');
      await device('[data-action=analyze]').click();
      await device('[data-action=cancel-analysis]').click();
      assert.equal(await device('[name=goal]').inputValue(), '포장 주문');
      await device('[data-action=analyze]').click();
      await page.locator('[data-variant=network]').click();
      await device('[data-action=retry-analysis]').click();
      assert.equal(await device('[data-action=normal]').count(), 1);
      assert.match(await page.locator('#screen-status').innerText(), /포장 주문/);
    });
    await check('이동 조건 오류 표시·기존 입력 보존·차종 명시 확인', async () => {
      await screen('taxi');
      await device('[name=origin]').fill('');
      await device('[name=destination]').fill('명동역');
      await device('[data-form=trip] button').click();
      assert.match(await device('[data-error=trip]').innerText(), /모두 입력/);
      assert.equal(await device('[name=destination]').inputValue(), '명동역');
      await screen('home');await screen('taxi');
      assert.equal(await device('[name=origin]').inputValue(), '');
      assert.equal(await device('[name=destination]').inputValue(), '명동역');
      await device('[name=origin]').fill('서울역');
      await device('[data-form=trip] button').click();
      assert.match(await device('[data-error=trip]').innerText(), /차종을 확인/);
      await device('[name=standard]').check();
      await device('[data-form=trip] button').click();
      assert.match(await device('.trip-summary').innerText(), /서울역 → 명동역/);
    });
    await check('잘못된 금액을 계산하지 않고 필드 오류·초안 보존', async () => {
      await device('[name=amount]').fill('0');
      await device('[data-form=amount] button').click();
      assert.match(await device('[data-error=amount]').innerText(), /정수로 입력/);
      assert.equal(await device('[name=amount]').getAttribute('aria-invalid'), 'true');
      await device('[name=amount]').fill('27000');
      await screen('home');await screen('amount');
      assert.equal(await device('[name=amount]').inputValue(), '27000');
      await device('[data-form=amount] button').click();
      assert.match(await device('h3').innerText(), /범위 안/);
      assert.match(await device('.amount').innerText(), /27,000/);
    });
    await check('의견 처리 고지·선택 상태·선택적 사유·수정 경로', async () => {
      assert.match(await device('.feedback').innerText(), /서버로 보내지/);
      await device('[data-feedback=unclear]').click();
      assert.equal(await device('[data-feedback=unclear]').getAttribute('aria-pressed'), 'true');
      assert.match(await device('.feedback-status').innerText(), /그대로 따라 하지/);
      assert.equal(await device('[data-feedback-reason]').getAttribute('required'), null);
      await device('[data-feedback-reason]').selectOption('금액·조건이 달라요');
      await device('.feedback [data-go=amount]').click();
      assert.equal(await device('[name=amount]').inputValue(), '27000');
    });
    await check('초기화 취소·확인과 저장 카드 삭제 범위', async () => {
      await screen('card');await device('[data-action=save]').click();
      await page.locator('#reset').click();
      assert.equal(await page.locator('#reset-dialog').isVisible(), true);
      await page.locator('[data-reset=cancel]').click();
      await screen('saved');
      assert.match(await device('.screenbody').innerText(), /저장한 카드/);
      await device('[data-action=clear-saved]').click();
      assert.match(await page.locator('#reset-dialog').innerText(), /이동 조건은 유지/);
      await page.locator('[data-reset=confirm]').click();
      assert.match(await device('.screenbody').innerText(), /아직 저장한 카드가 없어요/);
      await screen('taxi');assert.equal(await device('[name=destination]').inputValue(), '명동역');
      await page.locator('#reset').click();await page.locator('[data-reset=confirm]').click();
      await screen('taxi');assert.equal(await device('[name=destination]').inputValue(), '홍대입구역');
    });
    await check('시연 중 초기화 취소 후 다음 장면 계속 진행', async () => {
      await page.locator('#jury-tab').click();await page.locator('[data-demo=kiosk]').click();
      await page.locator('#reset').click();await page.keyboard.press('Escape');
      await page.locator('[data-demo-action=next]').click();
      assert.match(await page.locator('#demo-run h2').innerText(), /2\/6/);
      await page.locator('[data-demo-action=exit]').click();
    });
    await check('키보드로 시작·화면 제목 초점·입력·오류 수정', async () => {
      await page.goto(url);
      await device('[data-action=start]').focus();await page.keyboard.press('Enter');
      assert.equal(await page.evaluate(() => document.activeElement.tagName), 'H3');
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement.dataset.go), 'capture');
      await page.keyboard.press('Enter');
      assert.equal(await page.evaluate(() => document.activeElement.tagName), 'H3');
      await screen('amount');
      await device('[name=amount]').focus();await page.keyboard.press('ControlOrMeta+A');await page.keyboard.type('0');await page.keyboard.press('Enter');
      assert.equal(await page.evaluate(() => document.activeElement.name), 'amount');
      assert.equal(await device('[name=amount]').getAttribute('aria-invalid'), 'true');
    });
    await check('입력 레이블·버튼 최소 44px·중복 ID 없음', async () => {
      for (const id of ['welcome','home','capture','review','action','card','guide','transit','taxi','amount','comparison','saved']) {
        await screen(id);
        const failures = await device('.phone').evaluate(root => {
          const errors=[];
          for(const el of root.querySelectorAll('input,select'))if(!el.labels?.length&&!el.getAttribute('aria-label'))errors.push('missing label: '+el.name);
          for(const el of root.querySelectorAll('button'))if(el.getBoundingClientRect().height<44)errors.push('small button: '+el.textContent);
          return errors;
        });
        assert.deepEqual(failures, [], id);
        assert.equal(await page.evaluate(() => {const ids=[...document.querySelectorAll('[id]')].map(e=>e.id);return ids.length!==new Set(ids).size;}), false, id);
      }
    });
    await check('320·390·768px 기본 및 큰 글자 화면 재배치', async () => {
      for(const width of [320,390,768]){
        await page.setViewportSize({width,height:900});
        for(const large of [false,true]){
          const enabled=await page.locator('#text-size').getAttribute('aria-pressed')==='true';
          if(enabled!==large)await page.locator('#text-size').click();
          for(const id of ['welcome','home','capture','review','action','card','guide','transit','taxi','amount','comparison','saved']){
            await screen(id);
            assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`${width} ${large} ${id}`);
            assert.equal(await device('.screenbody').evaluate(e=>e.scrollWidth>e.clientWidth+1),false,`${width} ${large} ${id} inner`);
          }
        }
      }
      await page.locator('#text-size').click();
    });
    await check('주요 글자·버튼·주의 문구 색상 대비 4.5:1 이상', async () => {
      const pairs=[];
      async function collect(selector){pairs.push(await device(selector).first().evaluate(el=>{
        const rgb=value=>(value.match(/[\d.]+/g)||[]).map(Number);
        const fg=rgb(getComputedStyle(el).color);let node=el,bg;
        while(node){const color=rgb(getComputedStyle(node).backgroundColor);if(color.length===3||color[3]>0){bg=color;break;}node=node.parentElement;}
        return {fg,bg:bg||[255,255,255],label:el.className||el.tagName};
      }));}
      await screen('home');await collect('h3');await collect('.tiny');await collect('.btn.primary');
      await screen('comparison');await page.locator('[data-variant=unavailable]').click();await collect('.warn');await collect('.sample');
      await screen('amount');await device('[name=amount]').fill('0');await device('[data-form=amount] button').click();await collect('.field-error');
      function luminance(rgb){const c=rgb.slice(0,3).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return .2126*c[0]+.7152*c[1]+.0722*c[2];}
      for(const {fg,bg,label} of pairs){const a=luminance(fg),b=luminance(bg);assert.ok((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5,label);}
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await screen('home');
    await device('.phone').screenshot({path:path.join(output,'모바일-홈.png')});
    await screen('action');
    await device('.phone').screenshot({path:path.join(output,'모바일-안내.png')});
    await page.goto(url+'?snapshot=1');await page.setViewportSize({width:1440,height:1000});
    await page.screenshot({path:path.join(output,'주요화면.png'),fullPage:true});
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
