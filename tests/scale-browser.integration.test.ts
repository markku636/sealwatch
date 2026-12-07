import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {user,workspace,cleanup,prisma,base,type Identity,type Scope} from './helpers/http'
import {monitorDbInput} from '../server/utils/monitor-secrets'
import {mkdirSync} from 'node:fs'
process.env.APP_ENCRYPTION_KEY||='0123456789abcdef'.repeat(4)
test('desktop/mobile bounded monitor pages search beyond 201 and picker preserves 300 existing selections',{timeout:60000},async()=>{
 let owner:Identity|undefined,scope:Scope|undefined;const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']})
 try{
  owner=await user('scale-browser');scope=await workspace(owner,'Browser scale')
  const rows=await prisma.$queryRaw<{id:number}[]>`SELECT nextval(pg_get_serial_sequence('monitors','id'))::int AS id FROM generate_series(1,350)`,ids=rows.map(row=>row.id)
  await prisma.monitor.createMany({data:ids.map((id,index)=>monitorDbInput({id,...scope!,userId:owner!.id,name:`Browser ${String(index).padStart(4,'0')}`,active:false,type:'http',url:'http://127.0.0.1:9/?token=BROWSER_SCALE_SECRET'}))})
  const pageRecord=await prisma.statusPage.create({data:{userId:owner.id,workspaceId:scope.workspaceId,slug:'browser-scale-'+Date.now(),title:'Large status selection',groups:{create:{name:'Main',monitors:{create:ids.slice(0,300).map(monitorId=>({monitorId}))}}}}})
  const context=await browser.newContext({viewport:{width:1280,height:900}})
  await context.addCookies([...owner.cookie.split('; ').map(part=>{const i=part.indexOf('=');return {name:part.slice(0,i),value:part.slice(i+1),url:base}}),{name:'workspace_id',value:String(scope.workspaceId),url:base},{name:'environment_id',value:String(scope.environmentId),url:base}])
  await context.route('**/*',route=>['127.0.0.1','localhost'].includes(new URL(route.request().url()).hostname)?route.continue():route.abort())
  const page=await context.newPage(),errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));await page.goto(base+'/dashboard');await page.getByRole('heading',{name:/Monitor overview|監控總覽/}).waitFor({timeout:10000}).catch(async error=>{console.info('Scale browser initial page',page.url(),(await page.locator('body').innerText()).slice(0,1600),'errors',errors);await page.screenshot({path:'.data/validation-logs/scale-browser-failure.png',fullPage:true});throw error})
  // Socket connection state may be Offline in CI; the dashboard heading above is the real readiness signal.
  await page.getByRole('link',{name:'Browser 0000',exact:false}).first().waitFor();assert.ok(await page.locator('a[href^="/monitors/"]').count()<=26,'default page size is 24')
  // 每頁筆數可選；顯示「第 N／M 頁」（篩選後總數）
  // 選單可能早於 hydration 被改：沒生效就再選一次（先切回 24 再選 96）
  for(let attempt=0;attempt<3;attempt++){await page.getByTestId('monitor-page-size').first().selectOption(attempt?'24':'96');if(attempt)await page.getByTestId('monitor-page-size').first().selectOption('96');if(await page.waitForFunction(()=>document.querySelectorAll('a[href^="/monitors/"]').length>=90,null,{timeout:8000}).then(()=>true,()=>false))break}
  assert.match(await page.getByTestId('monitor-pagination').first().innerText(),/Page 1 of 4 · 350 monitors/)
  await page.getByRole('button',{name:'Next page',exact:true}).click();await page.getByRole('link',{name:'Browser 0096',exact:false}).first().waitFor()
  assert.match(await page.getByTestId('monitor-pagination').first().innerText(),/Page 2 of 4/)
  await page.locator('[data-search-input]').fill('Browser 0349');await page.getByRole('link',{name:'Browser 0349',exact:false}).first().waitFor()
  mkdirSync('.data/validation-logs',{recursive:true});await page.screenshot({path:'.data/validation-logs/scale-desktop.png',fullPage:true})
  await page.setViewportSize({width:390,height:844});await page.waitForTimeout(200);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth), 'mobile page must not overflow its viewport')
  await page.getByRole('button',{name:'Open navigation'}).click();await page.getByRole('link',{name:'Monitors',exact:true}).click();await page.locator('[data-search-input]').waitFor();await page.screenshot({path:'.data/validation-logs/scale-mobile.png',fullPage:true})
  // Canonical status editor must preserve the complete selected set while searching remote options.
  await page.setViewportSize({width:1280,height:900});await page.goto(base+`/status-pages/${pageRecord.slug}/edit`)
  await page.getByText('300 selected',{exact:true}).waitFor();await page.getByPlaceholder('Search monitors...').fill('Browser 0349');await page.locator('.dropdown-item').filter({hasText:'Browser 0349'}).click();await page.getByRole('button',{name:'Update Status Page',exact:true}).click();await page.waitForURL(base+'/status-pages');await page.getByText('Large status selection',{exact:true}).waitFor();const listResponse=await context.request.get(base+'/api/v1/status-pages');assert.equal(listResponse.status(),200);assert.deepEqual((await prisma.statusPageMonitor.findMany({where:{group:{statusPageId:pageRecord.id}},select:{monitorId:true}})).map(row=>row.monitorId).sort((a,b)=>a-b),[...ids.slice(0,300),ids[349]!].sort((a,b)=>a-b))
  assert.ok(!await page.content().then(html=>html.includes('BROWSER_SCALE_SECRET')))
  assert.deepEqual(errors,[])
 }finally{await browser.close();if(owner&&scope)await cleanup([owner],[scope])}
})
