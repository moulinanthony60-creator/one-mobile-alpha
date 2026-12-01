/* Decode the first muted frames before a swipe, one neighbour at a time. */
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.ONETikTokPreload=api.install(root);
})(typeof globalThis==='object'?globalThis:this,function(){
 'use strict';
 const ORIGIN='https://www.tiktok.com';
 function install(host){
  const doc=host.document,attempted=new WeakSet(),upgradedFor=new WeakMap();
  const scroller=doc.getElementById('vfeedScroller');
  let warming=null,waitingForReady=null,timer=null,stopped=false;
  let resumeTimer=null,resumeFrame=null,resumePhase='',retried=false;
  let approaching=null,gestureTimer=null,touch=null,lastScroll=scroller?.scrollTop??0;
  const active=()=>doc.querySelector('.vslide[data-platform="tiktok"][data-active="1"]');
  function finish(keepReady=false,keepRequest=false){
   host.clearTimeout(timer);timer=null;
   const frame=warming;warming=null;waitingForReady=null;if(!frame)return;
   delete frame.dataset.oneWarming;
   // A swipe may promote this very frame. Never pause it after promotion.
   if(frame.isConnected&&frame.closest('.vslide')?.getAttribute('data-active')!=='1'){
    host.v17SendTikTok(frame,'mute');host.v17SendTikTok(frame,'pause');
    // During navigation a responsive reader can park even before its first timestamp.
    if(!keepRequest&&frame.dataset.oneMutedPreview==='1'&&(frame.dataset.oneReady!=='1'||(frame.dataset.oneWarm!=='1'&&keepReady!==true)))frame.remove();
   }
  }
  function interruptWarmup(){
   // A gesture can borrow the decoder before the other neighbour has a picture.
   // Let that reader resume preparation when it becomes the immediate next slide.
   if(warming&&warming.dataset.oneWarm!=='1')attempted.delete(warming);
   finish(true,true);
  }
  function canPreview(slide,frame){
   return !doc.hidden&&!host.navigator?.connection?.saveData&&doc.getElementById('vfeed')?.classList.contains('show')&&frame&&slide.dataset.oneUserPaused!=='1'&&!frame.dataset.onePreloadError;
  }
  function clearApproach(){
   host.clearTimeout(gestureTimer);gestureTimer=null;
   if(approaching&&warming?.closest('.vslide')===approaching)finish(true);
   approaching=null;
  }
  function resumeApproach(current){
   if(!approaching)return false;
   if(!current||!canPreview(current,current.querySelector('iframe'))||!host.v17TikTokNeighbors(current).includes(approaching)){
    clearApproach();return false;
   }
   const candidate=approaching.querySelector('iframe');
   if(candidate?.dataset.onePreload!=='1'||candidate.dataset.oneReady!=='1'||candidate.dataset.onePreloadError||!mutedEmbed(candidate))return false;
   if(warming!==candidate){
    if(warming)interruptWarmup();
    startMuted(candidate);
   }
   // Movement owns the deadline until promotion or until the gesture goes idle.
   host.clearTimeout(timer);timer=null;
   return true;
  }
  function track(current,target){
   if(target!==approaching)clearApproach();
   if(!target||target.dataset.platform!=='tiktok')return;
   approaching=target;
   host.clearTimeout(gestureTimer);
   gestureTimer=host.setTimeout(()=>{clearApproach();pump();},650);
   resumeApproach(current);
  }
  function onScroll(){
   const top=scroller.scrollTop,movement=top-lastScroll;
   lastScroll=top;
   if(!movement)return;
   touch=null; // Native scrolling now supplies the direction, including reversals.
   const current=active();
   if(!current){clearApproach();return;}
   const bounds=current.getBoundingClientRect();
   const offset=scroller.getBoundingClientRect().top-bounds.top;
   const toward=Math.abs(offset)>=1&&Math.abs(offset)<bounds.height&&Math.sign(offset)===Math.sign(movement);
   track(current,toward?(offset>0?current.nextElementSibling:current.previousElementSibling):null);
  }
  function touchStart(event){
   const point=event.touches.length===1&&event.touches[0],slide=active();
   const control=event.target?.closest?.('button,a,input,select,textarea');
   touch=point&&slide&&(!control||control.classList.contains('oneTapPlayback'))?{slide,x:point.clientX,y:point.clientY,lastY:point.clientY}:null;
  }
  function touchMove(event){
   if(!touch)return;
   if(event.touches.length!==1||active()!==touch.slide){touch=null;clearApproach();return;}
   const point=event.touches[0],dy=touch.y-point.clientY,step=touch.lastY-point.clientY;
   touch.lastY=point.clientY;
   if(!step)return;
   const vertical=Math.abs(dy)>=5&&Math.abs(dy)>Math.abs(point.clientX-touch.x)&&Math.sign(dy)===Math.sign(step);
   track(touch.slide,vertical?(dy>0?touch.slide.nextElementSibling:touch.slide.previousElementSibling):null);
  }
  function touchEnd(){touch=null;}
  function cancel(){touch=null;clearApproach();}
  function mutedEmbed(frame){
   try{
    const url=new URL(frame.src);
    return url.origin===ORIGIN&&url.searchParams.get('muted')==='1';
   }catch{return false;}
  }
  function limitPlayback(timeout,keepReady=false){
   host.clearTimeout(timer);
   timer=host.setTimeout(()=>{finish(keepReady);pump();},timeout);
  }
  function startMuted(frame,timeout){
   attempted.add(frame);warming=frame;frame.dataset.oneWarming='1';
   host.v17SendTikTok(frame,'mute');
   if(timeout)limitPlayback(timeout);
   playMutedPreview(frame);
  }
  function playMutedPreview(frame){
   try{frame.contentWindow.postMessage({'x-tiktok-player':true,type:'play'},ORIGIN);}
   catch{finish();}
  }
  // Reuse this autoplay iframe on promotion, even when the swipe precedes SDK readiness.
  function createNext(slide,next,create){
   const frame=slide.querySelector('iframe');
   const existing=next.querySelector('iframe'),upgraded=upgradedFor.get(frame);
   if(stopped||!canPreview(slide,frame)||upgraded?.has(next))return;
   if(existing){
    // Only replace an inert passive preview. Keep ready, failed, and in-flight autoplay readers.
    if(existing.dataset.onePreload!=='1'||existing.dataset.oneReady==='1'||existing.dataset.onePreloadError||!mutedEmbed(existing)||new URL(existing.src).searchParams.get('autoplay')!=='0')return;
   }
   if(warming)interruptWarmup();
   existing?.remove();
   const preview=create(next,true);
   if(!preview)return;
   if(upgraded)upgraded.add(next);else upgradedFor.set(frame,new WeakSet([next]));
   attempted.add(preview);warming=preview;waitingForReady=preview;
   preview.dataset.oneMutedPreview='1';preview.dataset.oneWarming='1';
   // Give an outstanding document request time to finish without restarting it at the swipe.
   timer=host.setTimeout(()=>{
    if(!preview.dataset.oneLoaded&&!preview.dataset.oneReady){limitPlayback(8000,true);return;}
    finish(true);pump();
   },4000);
   host.oneTTTrace?.('amorce silencieuse du prochain lecteur',next,preview);
   return preview;
  }
  function pump(){
   if(stopped)return;
   const slide=active(),frame=slide?.querySelector('iframe');
   if(resumeApproach(slide))return;
   const neighbours=slide?host.v17TikTokNeighbors(slide):[];
   const eligible=canPreview(slide,frame);
   const usable=eligible&&slide.dataset.ttPlaying==='1'&&(slide.dataset.ttTimeAdvanced==='1'||frame.dataset.oneWarm==='1'||frame._oneTTLastTime>0);
   const next=slide&&host.v17NextPlayableSlide(slide,1);
   const warmingNext=warming&&warming.closest('.vslide')===next;
   const early=eligible&&warmingNext;
   if(warming&&((!usable&&!early)||!warming.isConnected||!neighbours.includes(warming.closest('.vslide'))))finish(!!eligible);
   if(warming||!eligible)return;
   const preview=next?.querySelector('iframe');
   const second=usable?host.v17NextPlayableSlide(next,1):null;
   // Once the first neighbour has a picture, prepare the second while the current video is playing.
   const nextPrepared=preview?.dataset.oneWarm==='1'||preview?.dataset.oneHadPicture==='1';
   const forward=nextPrepared&&second?[next,second]:[next];
   for(const target of forward){
    const reader=target?.querySelector('iframe');
    if(!neighbours.includes(target)||frame.dataset.oneReady!=='1')continue;
    const needsReader=!reader||(reader.dataset.oneLoaded==='1'&&reader.dataset.oneReady!=='1');
    if(needsReader&&createNext(slide,target,host.v124PreloadTikTokSlide))return;
   }
   const order=usable?[next,second,...neighbours]:[next];
   const target=order.find(s=>neighbours.includes(s)&&s?.querySelector('iframe')?.dataset.oneReady==='1'&&!s.querySelector('iframe').dataset.onePreloadError&&!attempted.has(s.querySelector('iframe')));
   const candidate=target?.querySelector('iframe');
   if(!candidate||candidate.dataset.onePreload!=='1')return;
   if(!mutedEmbed(candidate))return;
   startMuted(candidate,1200);
   host.oneTTTrace?.('amorce préchargement',target,candidate);
  }
  function resetResume(){
   host.clearTimeout(resumeTimer);resumeTimer=null;resumeFrame=null;resumePhase='';retried=false;
  }
  function canRecover(slide,frame){
   if(slide.dataset.ttTimeAdvanced==='1'||slide.dataset.oneUserPaused==='1'||slide.dataset.ttState==='2'||
    doc.hidden||!frame.isConnected||frame.dataset.onePreloadError||active()!==slide||
    slide.querySelector('iframe')!==frame||!doc.getElementById('vfeed')?.classList.contains('show'))return false;
   const panel=slide.querySelector('.oneTikTokStatus');
   return !panel||panel.dataset.reason==='slow';
  }
  function watchFirstMotion(slide,frame){
   if(frame!==resumeFrame){resetResume();resumeFrame=frame;}
   if(!canRecover(slide,frame)){host.clearTimeout(resumeTimer);resumeTimer=null;resumePhase='';return;}
   const state=slide.dataset.ttState;
   const metadata=frame._oneTTDurationAtZero&&frame._oneTTLastTime===0;
   const phase=state==='1'?'playing':state==='3'?'buffering':metadata?'metadata':'';
   if(!phase||retried||phase===resumePhase)return;
   resumePhase=phase;host.clearTimeout(resumeTimer);
   const delay=phase==='playing'?500:3500;
   let baseline=frame._oneTTLastTime??0;
   resumeTimer=host.setTimeout(function check(){
    if(!canRecover(slide,frame))return;
    const time=frame._oneTTLastTime??0;
    if(time>baseline){baseline=time;resumeTimer=host.setTimeout(check,delay);return;}
    retried=true;
    host.oneTTTrace?.('relance sans progression initiale',slide,frame,{etat:phase});
    host.v17SendTikTok(frame,'play',undefined,true);
    // Keep the selected clip and its audio choice. Offer the normal retry if it stays stuck.
    resumeTimer=host.setTimeout(()=>{
     if(canRecover(slide,frame)&&(frame._oneTTLastTime??0)<=time&&!slide.querySelector('.oneTikTokStatus'))host.v17TikTokFallback(slide,'slow');
    },4500);
   },delay);
  }
  function message(event){
   const data=event.data;
   if(event.origin!==ORIGIN||data?.['x-tiktok-player']!==true)return;
   const frame=[...doc.querySelectorAll('.vslide[data-platform="tiktok"] iframe')].find(f=>f.contentWindow===event.source);
   if(!frame)return;
   const slide=frame.closest('.vslide');
   if(resumeFrame&&resumeFrame.closest('.vslide')!==active())resetResume();
   if(slide.getAttribute('data-active')==='1'){
    if(frame===warming)finish();
    watchFirstMotion(slide,frame);
   }
   if(frame===warming){
    const time=data.value?.currentTime??data.value;
    if(data.type==='onPlayerReady'&&frame===waitingForReady){
     waitingForReady=null;
     // Mobile browsers may defer declarative autoplay for an offscreen iframe.
     const current=active();
     if(current&&canPreview(current,current.querySelector('iframe'))&&host.v17TikTokNeighbors(current).includes(slide))playMutedPreview(frame);
    }else if(data.type==='onMute'&&data.value===false){host.v17SendTikTok(frame,'mute');clearApproach();finish();}
    else if(data.type==='onCurrentTime'&&typeof time==='number'&&Number.isFinite(time)&&time>.025){
     if(frame.dataset.oneWarm!=='1'){
      frame.dataset.oneWarm='1';
      host.v17ShowTikTokFrame(slide,frame);
      host.oneTTTrace?.('préchargement amorcé',slide,frame);
     }
     if(slide!==approaching)finish();
    }else if(data.type==='onError'||data.type==='onPlayerError'){clearApproach();finish();}
   }
   pump();
  }
  function suspend(){cancel();finish();resetResume();}
  function visibility(){if(doc.hidden)suspend();else pump();}
  const gestures={scroll:onScroll,touchstart:touchStart,touchmove:touchMove,touchend:touchEnd,touchcancel:cancel};
  for(const [type,handler] of Object.entries(gestures))scroller?.addEventListener(type,handler,{passive:true});
  host.addEventListener('message',message);doc.addEventListener('visibilitychange',visibility);host.addEventListener('pagehide',suspend);
  const initial=active(),initialFrame=initial?.querySelector('iframe');
  if(initialFrame)watchFirstMotion(initial,initialFrame);
  pump();
  return {createNext,resetUpgradeAttempts(frame){upgradedFor.delete(frame);},stop(){
   stopped=true;suspend();
   for(const [type,handler] of Object.entries(gestures))scroller?.removeEventListener?.(type,handler);
   host.removeEventListener?.('message',message);doc.removeEventListener?.('visibilitychange',visibility);host.removeEventListener?.('pagehide',suspend);
  }};
 }
 return {install};
});
