"""One mobile session on the deployed website. This test-only branch is never merged."""
from playwright.sync_api import sync_playwright
import time, json, statistics, urllib.request
URL = 'https://one-officiel.fr/'
# Wait for the deployed version before opening a fresh browser session.
for attempt in range(50):
    try:
        req=urllib.request.Request(URL+'sw.js?verify=startup'+str(attempt), headers={'Cache-Control':'no-cache'})
        with urllib.request.urlopen(req,timeout=10) as res:
            if b'v274-tiktok-network-retry' in res.read():break
    except OSError:pass
    time.sleep(5)
else:raise RuntimeError('The deployed service worker could not be verified')
print('DEPLOYED v274-tiktok-network-retry',flush=True)
init="""(()=>{
 if(location.origin==='https://www.tiktok.com'&&window!==top){
  setInterval(()=>{let v=document.querySelector('video');if(v)parent.postMessage({oneTestMedia:{t:v.currentTime,muted:v.muted,vol:v.volume,paused:v.paused,ready:v.readyState,audio:v.webkitAudioDecodedByteCount}},'https://one-officiel.fr')},120)
 }else if(location.origin==='https://one-officiel.fr'&&window===top){
  window.oneTestRecords=new WeakMap();addEventListener('message',e=>{if(e.origin==='https://www.tiktok.com'&&e.data?.oneTestMedia)oneTestRecords.set(e.source,{...e.data.oneTestMedia,at:performance.now()})})
 }
})()"""
expr="""(()=>{const s=document.querySelector('.vslide[data-active="1"]');if(!s)return {};const f=s.querySelector('iframe')?.contentWindow;return {id:s.dataset.id,next:s.nextElementSibling?.dataset.id,adv:s.dataset.ttTimeAdvanced,state:s.dataset.ttState,panel:s.querySelector('.oneTikTokStatus')?.dataset.reason,now:performance.now(),v:f&&oneTestRecords.get(f)}})()"""
with sync_playwright() as p:
    browser=p.chromium.launch(args=['--autoplay-policy=document-user-activation-required','--disable-features=PreloadMediaEngagementData,MediaEngagementBypassAutoplayPolicies'])
    ctx=browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True)
    ctx.add_init_script(init)
    page=ctx.new_page()
    page.goto(URL,wait_until='domcontentloaded',timeout=90000)
    page.wait_for_function('window.ONETikTokPreload && tiktokItems.length>=31',timeout=60000)
    cd=ctx.new_cdp_session(page)
    def read():
        r=cd.send('Runtime.evaluate',{'expression':expr,'returnByValue':True,'userGesture':False})
        if 'exceptionDetails' in r:raise RuntimeError(str(r))
        return r['result'].get('value') or {}
    page.evaluate("""()=>{const ids=['7682075083036183840','7659839277253102881'];const mix=oneMixCreators;oneMixCreators=(items,scope)=>{const a=mix(items,scope);if(scope!=='tiktok')return a;return [...ids.map(id=>a.find(x=>x.tiktokId===id)).filter(Boolean),...a.filter(x=>!ids.includes(x.tiktokId))]};window.testErrors=[];addEventListener('message',e=>{if(e.origin==='https://www.tiktok.com'&&['onError','onPlayerError'].includes(e.data?.type)){const f=[...document.querySelectorAll('.vslide iframe')].find(f=>f.contentWindow===e.source);testErrors.push([f?.closest('.vslide').dataset.id,e.data.type,e.data.value])}})}""")
    assert page.evaluate("ONETikTokAvailability.isHidden('7682075083036183840') && !tiktokItems.some(x=>x.tiktokId==='7682075083036183840')")
    print('INVALID_EXCLUDED',flush=True)
    page.get_by_text('TikTok',exact=True).filter(visible=True).first.tap()
    results=[]
    for n in range(31):
        prev=read()
        if n:
            box=page.locator('#vfeedScroller').bounding_box()
            for i in range(7):
                y=box['y']+box['height']*(.79-.56*i/6)
                cd.send('Input.dispatchTouchEvent',{'type':'touchStart' if i==0 else 'touchMove','touchPoints':[{'x':box['x']+box['width']*.38,'y':y}]})
                page.wait_for_timeout(40)
            cd.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
        start=time.monotonic();last=None;active_id=None;result='timeout';moving=False
        while time.monotonic()-start<15:
            s=read();v=s.get('v')
            if s.get('id') and (not n or s['id']!=prev.get('id')):
                if active_id!=s['id']:active_id=s['id'];last=None;moving=False
                if v and s['now']-v['at']<600:
                    if last and v['at']>last['at'] and v['t']>last['t']+.02 and not v['paused'] and v['ready']>=2 and s.get('adv')=='1':
                        moving=True
                        if not v['muted'] and v['vol']>0:result='playing_sound_on';break
                    last=v
            page.wait_for_timeout(115)
        if n and s.get('id')==prev.get('id'):result='no_navigation'
        elif result=='timeout' and moving:result='playing_sound_unconfirmed'
        row=dict(n=n,result=result,dt=round(time.monotonic()-start,2),id=s.get('id'),expected=s.get('id')==prev.get('next'),state=s.get('state'),panel=s.get('panel'))
        if n==0:assert row['id']=='tt_ext_7659839277253102881',row
        results.append(row);print('SWIPE',json.dumps(row),flush=True);page.wait_for_timeout(550)
    ok=[r for r in results[1:] if r['result']=='playing_sound_on']
    print('SWIPE_SUMMARY',json.dumps(dict(opening=results[0]['result'],nav=sum(r['expected'] for r in results[1:]),sound=len(ok),median=statistics.median(r['dt'] for r in ok) if ok else None,failed=[r['n'] for r in results[1:] if r['result']!='playing_sound_on'])),flush=True)
    print('ERROR_EVENTS',page.evaluate('testErrors'),flush=True)
    browser.close()
