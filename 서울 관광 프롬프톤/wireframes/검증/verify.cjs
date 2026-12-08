// HTML 시안의 브라우저 동작만 검증합니다. 실제 모델·API 품질 검증이 아닙니다.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const output=path.resolve(__dirname,'..'),url=process.env.WIREFRAME_URL||'http://127.0.0.1:3000/index.html';
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],checks=[];
 page.on('pageerror',e=>errors.push(e.message));
 const device=s=>page.locator('#device '+s),screen=id=>page.locator(`#screenlist [data-screen-nav=${id}]`).click();
 const click=s=>device(s).first().click(),variant=v=>page.locator(`[data-variant=${v}]`).click();
 const title=()=>device('h3').innerText(),body=()=>device('.screenbody').innerText();
 const waitScreen=id=>page.waitForSelector(`#device [data-screen="${id}"]`);
 const check=async(name,fn)=>{try{await fn();checks.push({name,passed:true});console.log('PASS '+name);}catch(e){checks.push({name,passed:false,error:e.message});throw e;}};
 const ids=['welcome','home','capture','review','processing','action','card','guide','transit','taxi','quote','amount','comparison','saved'];
 let failure;
 try{
 await page.goto(url);
 await check('한국어 검토 기본값·AI 한계·사진 없는 진입',async()=>{
  assert.match(await body(),/한국어 · 검토용/);assert.match(await body(),/잘못 읽을/);assert.equal(await device('[name=language]').count(),0);
  await click('[data-go=saved]');assert.match(await body(),/사진 없이도/);
 });
 await check('사진 선택→목적 확인→자동 처리→현재 사진 안내',async()=>{
  await click('[data-go=capture]');await click('[data-action=photo]');await click('[data-action=analyze]');
  assert.match(await title(),/준비/);await waitScreen('action');assert.equal(await device('.marked').count(),1);
  await click('[data-go=capture]');assert.equal(await device('.marked').count(),0);
 });
 await check('취소 후 늦은 응답이 안내 화면으로 전환하지 않음',async()=>{
  await click('[data-action=photo]');await click('[data-action=analyze]');await click('[data-action=cancel-analysis]');
  await page.waitForTimeout(1800);assert.match(await title(),/멈췄어요/);assert.equal(await device('.marked').count(),0);
  assert.ok(await page.evaluate(()=>state.rejectedResponses)>=1);
 });
 await check('새 사진 요청 중 이전 요청 결과 배제',async()=>{
  await click('[data-go=review]');await click('[data-action=analyze]');await click('[data-action=cancel-analysis]');
  await click('[data-go=review]');await click('[data-go=capture]');await click('[data-action=photo]');
  const imageId=await page.evaluate(()=>state.image.id);await click('[data-action=analyze]');await waitScreen('action');
  assert.equal(await page.evaluate(()=>state.run.image_id),imageId);assert.equal(await device('.marked').count(),1);
 });
 await check('지원되지 않은 사진 목적에서 버튼 표시 금지',async()=>{
  await screen('review');await device('[name=goal]').selectOption('언어 변경');await click('[data-action=analyze]');
  await page.waitForTimeout(1800);assert.match(await title(),/확실한 안내/);assert.equal(await device('.marked').count(),0);
  await click('[data-go=review]');assert.equal(await device('[name=goal]').inputValue(),'언어 변경');
 });
 await check('처리·재촬영·실패·취소·만료 상태와 복구',async()=>{
  for(const v of ['queued','running','retake_required','unable','failed','cancelled','expired']){await screen('processing');await variant(v);assert.equal(await device('.marked').count(),0);assert.ok((await title()).length>0);}
  await click('[data-go=capture]');assert.equal(await page.evaluate(()=>state.image),null);
  await screen('processing');await variant('failed');await click('[data-action=retry-analysis]');await waitScreen('action');
 });
 await check('사진 추가 질문은 사진 목적을 확인하고 같은 이미지로 재요청',async()=>{
  await screen('processing');await variant('needs_input');assert.equal(await device('[data-followup="포장 주문"]').count(),1);
  await click('[data-followup="포장 주문"]');await waitScreen('action');
 });
 await check('질문 빈 값 오류·예시 입력·불명확한 질문 추가 확인',async()=>{
  await screen('home');await click('[data-form=question] button');assert.equal(await device('[name=question]').getAttribute('aria-invalid'),'true');
  await click('[data-question="버스를 어떻게 이용해요?"]');assert.equal(await device('[data-form=question]').count(),1);
  await device('[name=question]').fill('무엇을 해야 하나요?');await click('[data-form=question] button');
  await page.waitForTimeout(1800);assert.match(await title(),/어떤 도움이/);await click('[data-followup="버스"]');await waitScreen('guide');
 });
 await check('택시 장소 후보·서로 다른 구간·중형 차종 확인 필수',async()=>{
  await page.goto(url);await click('[data-action=start]');await click('[data-go=taxi]');await click('[data-form=trip] button');
  assert.match(await device('#trip-error').innerText(),/모두 확인/);await device('[name=origin]').selectOption('seoul');await device('[name=destination]').selectOption('seoul');
  await click('[data-form=trip] button');assert.match(await device('#trip-error').innerText(),/다르게/);
  await device('[name=destination]').selectOption('hongdae');await click('[data-form=trip] button');assert.match(await device('#trip-error').innerText(),/중형택시/);
  await device('[name=standard]').check();await click('[data-form=trip] button');assert.equal(await device('[data-action=cancel-quote]').count(),1);
  await page.waitForSelector('#device [data-go=amount]');assert.match(await body(),/22,000–30,000/);
 });
 await check('금액 인식 후 자동 비교 없이 사용자 수정·확인',async()=>{
  await click('[data-go=amount]');await click('[data-action=read-amount]');await waitScreen('amount');
  assert.equal(await device('[name=amount]').inputValue(),'45000');assert.equal(await device('.range-result').count(),0);
  await device('[name=amount]').fill('0');await click('[data-form=amount] button');assert.equal(await device('[name=amount]').getAttribute('aria-invalid'),'true');
  await device('[name=amount]').fill('45000');await click('[data-form=amount] button');assert.match(await title(),/추가 요금/);
 });
 await check('수정 금액 반영·30% 경계·환산 반올림',async()=>{
  for(const [amount,re] of [['39000',/예상 상한/],['39001',/추가 요금/],['25000',/범위 안/]]){
   await click('[data-go=amount]');await device('[name=amount]').fill(amount);await click('[data-form=amount] button');assert.match(await title(),re);
  }assert.match(await device('.conversion').innerText(),/625.00/);
 });
 await check('환율 실패·범위 실패·범위 만료를 독립 표시',async()=>{
  await variant('fx_failed');assert.equal(await device('.range-result').count(),1);assert.equal(await device('.conversion').count(),0);
  for(const v of ['unavailable','expired']){await variant(v);assert.equal(await device('.range-result').count(),0);assert.equal(await device('.conversion').count(),1);}
  await click('[data-go=amount]');assert.match(await body(),/사용 가능한 예상 범위가 없어요/);await click('[data-form=amount] button');assert.equal(await device('.range-result').count(),0);
  await click('[data-action=refresh-quote]');await page.waitForSelector('#device [data-go=amount]');assert.match(await body(),/22,000–30,000/);
 });
 await check('이동 조건 수정 시 이전 견적·비교 무효화',async()=>{
  await click('[data-go=taxi]');await device('[name=destination]').selectOption('myeongdong');
  assert.equal(await page.evaluate(()=>state.quote),null);assert.equal(await page.evaluate(()=>state.comparison),null);
  await click('[data-form=trip] button');await click('[data-action=cancel-quote]');await page.waitForTimeout(1800);
  assert.equal(await device('[name=destination]').inputValue(),'myeongdong');assert.equal(await page.evaluate(()=>state.quote),null);
 });
 await check('버스 확인 전 결과 없음·조회·방향 변경 시 결과 제거',async()=>{
  await screen('transit');assert.equal(await device('.arrival-result').count(),0);await click('[data-form=transit] button');assert.match(await device('#transit-error').innerText(),/모두 선택/);
  await device('[name=stop]').selectOption('station');await device('[name=route]').selectOption('city');await click('[data-form=transit] button');await page.waitForSelector('#device .arrival-result');
  await device('[name=route]').selectOption('return');assert.equal(await device('.arrival-result').count(),0);
  for(const [v,re] of [['failed',/불러오지/],['empty',/도착정보가 없어요/],['expired',/시간이 지났어요/]]){await variant(v);assert.match(await body(),re);assert.equal(await device('.arrival-result').count(),0);}
  await click('[data-form=transit] button');await page.waitForSelector('#device .arrival-result');assert.match(await body(),/반대 방향/);
 });
 await check('의견 기록 실패에서 선택·사유 보존 및 재시도',async()=>{
  await screen('comparison');await page.locator('#feedback-fail').check();await click('[data-action=feedback][data-value=unclear]');
  assert.match(await device('.feedback-status').innerText(),/기록하지 못한/);assert.equal(await device('[data-value=unclear]').getAttribute('aria-pressed'),'true');
  await device('[data-reason=comparison]').selectOption('설명이 어려워요');await page.locator('#feedback-fail').uncheck();await click('[data-action=feedback-retry]');
  assert.match(await device('.feedback-status').innerText(),/선택을 기록/);assert.equal(await device('[data-reason=comparison]').inputValue(),'설명이 어려워요');
 });
 await check('카드 저장·초기화 취소·카드만 삭제·전체 초기화',async()=>{
  await click('[data-action=fare-card]');await click('[data-action=save]');await page.locator('#reset').click();await page.keyboard.press('Escape');
  await click('[data-go=saved]');assert.ok(await device('[data-phrase=fare]').count()>=1);await click('[data-action=clear-saved]');await page.locator('[data-reset=confirm]').click();
  assert.match(await body(),/아직 저장한 카드/);assert.equal(await page.evaluate(()=>state.trip.origin),'seoul');
  await page.locator('#reset').click();await page.locator('[data-reset=confirm]').click();assert.equal(await page.evaluate(()=>state.trip.origin),'');
 });
 await check('원화 선택 시 바트 환산 숨김',async()=>{
  await device('[name=currency]').selectOption('KRW');await screen('comparison');assert.equal(await device('.conversion').count(),0);
 });
 await check('전체 14개 화면·중복 ID 없음·정적 보드는 비활성',async()=>{
  await page.locator('#overview').click();assert.equal(await page.locator('.tile').count(),14);assert.equal(await page.locator('.tile [inert]').count(),14);
  assert.equal(await page.evaluate(()=>{const a=[...document.querySelectorAll('[id]')].map(e=>e.id);return a.length-new Set(a).size;}),0);
  await page.locator('#prototype').click();
 });
 await check('한국어 화면·입력 레이블·44px 버튼·중복 ID',async()=>{
  for(const id of ids){await screen(id);assert.doesNotMatch(await body(),/[\u0e00-\u0e7f\u3040-\u30ff]/);
   assert.deepEqual(await device('.phone').evaluate(root=>{const e=[];for(const x of root.querySelectorAll('input,select'))if(!x.labels?.length&&!x.getAttribute('aria-label'))e.push(x.name);for(const x of root.querySelectorAll('button'))if(x.getBoundingClientRect().height<44)e.push(x.textContent);return e;}),[],id);
   assert.equal(await page.evaluate(()=>{const a=[...document.querySelectorAll('[id]')].map(e=>e.id);return a.length-new Set(a).size;}),0,id);
  }
 });
 await check('키보드 시작·제목 초점·필드 오류 초점',async()=>{
  await page.goto(url);await device('[data-action=start]').focus();await page.keyboard.press('Enter');assert.equal(await page.evaluate(()=>document.activeElement.tagName),'H3');
  await screen('amount');await device('[name=amount]').fill('0');await device('[name=amount]').press('Enter');assert.equal(await page.evaluate(()=>document.activeElement.name),'amount');
 });
 for(const [id,n] of [['kiosk',7],['recovery',6],['taxi',8]])await check(`${id} 발표 시연 ${n}개 장면`,async()=>{
  await page.locator('#jury-tab').click();assert.match(await page.locator('#jury').innerText(),/실측 전/);await page.locator(`[data-demo=${id}]`).click();
  for(let i=0;i<n;i++){assert.match(await page.locator('#demo-run h2').innerText(),new RegExp(`${i+1}/${n}`));await page.locator('[data-demo-action=next]').click();}
  assert.equal(await page.locator('#jury').isVisible(),true);
 });
 await check('발표 이전·종료·초기화 취소 후 계속 진행',async()=>{
  await page.locator('[data-demo=kiosk]').click();await page.locator('#reset').click();await page.keyboard.press('Escape');
  await page.locator('[data-demo-action=next]').click();await page.locator('[data-demo-action=prev]').click();assert.match(await page.locator('#demo-run h2').innerText(),/1\/7/);await page.locator('[data-demo-action=exit]').click();
 });
 await check('320·390·768px 기본/큰 글자 14개 화면 가로 넘침 없음',async()=>{
  await page.locator('#prototype').click();for(const width of [320,390,768]){await page.setViewportSize({width,height:900});for(const large of [false,true]){
   if((await page.locator('#text-size').getAttribute('aria-pressed')==='true')!==large)await page.locator('#text-size').click();
   for(const id of ids){await screen(id);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`${width}/${large}/${id}`);assert.equal(await device('.screenbody').evaluate(e=>e.scrollWidth>e.clientWidth+1),false,`${width}/${large}/${id}/inner`);}
  }}await page.locator('#text-size').click();
 });
 await check('모바일 심사위원·발표 제어 가로 넘침 없음',async()=>{
  await page.setViewportSize({width:390,height:844});await page.locator('#jury-tab').click();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.locator('[data-demo=taxi]').click();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.locator('[data-demo-action=exit]').click();await page.locator('#prototype').click();
 });
 await check('주요 본문·주의·오류 문구 대비 4.5:1',async()=>{
  const pairs=[];async function collect(s){pairs.push(await device(s).first().evaluate(el=>{const rgb=x=>(x.match(/[\d.]+/g)||[]).map(Number);const fg=rgb(getComputedStyle(el).color);let node=el,bg;while(node){const c=rgb(getComputedStyle(node).backgroundColor);if(c.length===3||c[3]>0){bg=c;break;}node=node.parentElement;}return {fg,bg:bg||[255,255,255],label:el.className};}));}
  await screen('home');await collect('h3');await collect('.ai-note');await collect('.btn.primary');await screen('comparison');await variant('unavailable');await collect('.warn');await collect('.sample');await screen('amount');await device('[name=amount]').fill('0');await click('[data-form=amount] button');await collect('.field-error');
  const lum=a=>{const c=a.slice(0,3).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return .2126*c[0]+.7152*c[1]+.0722*c[2];};for(const p of pairs){const a=lum(p.fg),b=lum(p.bg);assert.ok((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5,p.label);}
 });
 await page.goto(url);await page.setViewportSize({width:390,height:844});await screen('home');await device('.phone').screenshot({path:path.join(output,'모바일-홈.png')});await screen('action');await device('.phone').screenshot({path:path.join(output,'모바일-안내.png')});
 await page.setViewportSize({width:1440,height:1000});await page.goto(url+'?snapshot=1');await page.screenshot({path:path.join(output,'주요화면.png'),fullPage:true});await page.goto(url+'?view=jury');await page.screenshot({path:path.join(output,'심사위원-설명.png'),fullPage:true});
 await check('브라우저 스크립트 오류 없음',async()=>{assert.deepEqual(errors,[]);});
 }catch(e){failure=e;}finally{
  fs.writeFileSync(path.join(output,'검증결과.json'),JSON.stringify({checkedAt:new Date().toISOString(),scope:'정적 HTTP 서버의 HTML UI만 검증. 실제 AI·API·환율·요금·응답속도·현지화·화면낭독기는 미검증.',notChecked:['file:// 직접 열기는 클라우드 Chromium 관리 정책으로 차단되어 미검증.'],browser:await browser.version(),sourceSha256:crypto.createHash('sha256').update(fs.readFileSync(path.join(output,'index.html'))).digest('hex'),passed:checks.filter(c=>c.passed).length,failed:checks.filter(c=>!c.passed).length,checks},null,2)+'\n');await browser.close();
 }if(failure)throw failure;
})().catch(e=>{console.error(e);process.exit(1);});
