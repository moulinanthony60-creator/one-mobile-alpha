const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const code = html.slice(html.indexOf('function v17Escape('), html.indexOf('function v17SetupObserver('));
const tapStart=html.indexOf(' function attachTikTokPlaybackControls()');
const tapCode=html.slice(tapStart,html.indexOf(' const observer=new MutationObserver',tapStart));

// Minimal DOM adapter for exercising the production player lifecycle without a browser.
class Element {
  constructor(tag) {
    this.tagName=tag.toUpperCase();this.children=[];this.dataset={};this.style={};this.attrs={};this.parentElement=null;this.className='';
    this.classList={contains:c=>this.className.split(/\s+/).includes(c),add:(...cs)=>{this.className=[...new Set([...this.className.split(/\s+/),...cs])].join(' ').trim();},remove:(...cs)=>{this.className=this.className.split(/\s+/).filter(c=>!cs.includes(c)).join(' ');}};
    if(tag==='iframe'){this.messages=[];this.contentWindow={postMessage:(data,origin)=>this.messages.push({data,origin})};}
  }
  get isConnected(){return this.tagName==='DOCUMENT'||!!this.parentElement?.isConnected;}
  get src(){return this._src;}
  set src(value){this._src=value;this.srcWrites=(this.srcWrites||0)+1;}
  get nextElementSibling(){return this.parentElement?.children[this.parentElement.children.indexOf(this)+1]||null;}
  get previousElementSibling(){return this.parentElement?.children[this.parentElement.children.indexOf(this)-1]||null;}
  setAttribute(name,value){this.attrs[name]=String(value);if(name.startsWith('data-'))this.dataset[name.slice(5).replace(/-([a-z])/g,(_,c)=>c.toUpperCase())]=String(value);}
  getAttribute(name){return name.startsWith('data-')?this.dataset[name.slice(5).replace(/-([a-z])/g,(_,c)=>c.toUpperCase())]??null:this.attrs[name]??null;}
  removeAttribute(name){delete this.attrs[name];if(name.startsWith('data-'))delete this.dataset[name.slice(5).replace(/-([a-z])/g,(_,c)=>c.toUpperCase())];}
  appendChild(child){child.remove();child.parentElement=this;this.children.push(child);return child;}
  remove(){if(this.parentElement){const p=this.parentElement;this.parentElement=null;p.children.splice(p.children.indexOf(this),1);}}
  replaceChildren(...nodes){for(const c of [...this.children])c.remove();for(const c of nodes)this.appendChild(c);}
  matches(selector){
    if(selector.includes(','))return selector.split(',').some(s=>this.matches(s.trim()));
    const attr=[...selector.matchAll(/\[([^=\]]+)(?:="([^"]*)")?\]/g)];
    if(!attr.every(([,k,v])=>v===undefined?this.getAttribute(k)!==null:this.getAttribute(k)===v))return false;
    selector=selector.replace(/\[[^\]]*\]/g,'');
    const classes=[...selector.matchAll(/\.([\w-]+)/g)].map(m=>m[1]);
    if(!classes.every(c=>this.classList.contains(c)))return false;
    const tag=selector.replace(/\.[\w-]+/g,'');return !tag||tag==='*'||this.tagName===tag.toUpperCase();
  }
  querySelectorAll(selector){
    if(selector.includes(','))return [...new Set(selector.split(',').flatMap(s=>this.querySelectorAll(s.trim())))];
    const parts=selector.split(' ');if(parts.length>1)return this.querySelectorAll(parts[0]).flatMap(n=>n.querySelectorAll(parts.slice(1).join(' ')));
    return this.children.flatMap(c=>[...(c.matches(selector)?[c]:[]),...c.querySelectorAll(selector)]);
  }
  querySelector(selector){return this.querySelectorAll(selector)[0]||null;}
  closest(selector){return this.matches(selector)?this:this.parentElement?.closest(selector)||null;}
  scrollIntoView(){this.scrolled=true;}
  select(){this.selected=true;}
  addEventListener(type,fn){(this.handlers??={})[type]=fn;}
}
function setup(count=3,soundPreference,legacyPreference){
  const document=new Element('document');document.hidden=false;document.createElement=tag=>new Element(tag);
  const feed=new Element('section');feed.id='vfeed';feed.className='vfeed show';document.appendChild(feed);
  document.getElementById=id=>id==='vfeed'?feed:null;
  const slides=[],items=new Map();
  for(let i=0;i<count;i++){
    const id=String(7000000000000000000n+BigInt(i));
    const slide=new Element('article');slide.className='vslide';slide.dataset={platform:'tiktok',id:'tt_ext_'+id};
    const media=new Element('div');media.className='vslideMedia';slide.appendChild(media);
    media.appendChild(new Element('img'));const button=new Element('button');button.className='vslidePlay';media.appendChild(button);
    feed.appendChild(slide);slides.push(slide);items.set(slide.dataset.id,{id:slide.dataset.id,p:'tiktok',tiktokId:id,creator:'Test',tiktokPlayable:true});
  }
  let clock=0,seq=0;const timers=new Map(),listeners=new Map(),opened=[],storage=new Map();
  if(soundPreference!==undefined)storage.set('one_tiktok_sound_v4',soundPreference);
  if(legacyPreference!==undefined)storage.set('one_tiktok_sound_v3',legacyPreference);
  const context={document,URL,console,performance:{now:()=>clock},Date:{now:()=>clock},location:{origin:'https://one.test',href:'https://one.test/',hostname:'one.test'},
    v17ActiveId:'',v17Muted:true,v17Volume:50,v17TwitchPlayers:{},localStorage:{getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value)},
    v17ItemById:id=>items.get(String(id)),platformName:p=>p,v1814NativeMuted:()=>true,v1814SoundAllowed:()=>true,v1814RememberSoundGesture(){},
    oneTTTrace(){},toast(){},learnFromItem(){},requestAnimationFrame:fn=>fn(),
    setTimeout:(fn,ms)=>{const id=++seq;timers.set(id,{at:clock+ms,fn});return id;},clearTimeout:id=>timers.delete(id),
    addEventListener:(type,fn)=>{if(!listeners.has(type))listeners.set(type,[]);listeners.get(type).push(fn);},open:url=>opened.push(url)};
  context.window=context;vm.createContext(context);vm.runInContext(code,context);vm.runInContext(tapCode,context);
  const tick=ms=>{clock+=ms;for(const [id,t]of [...timers])if(t.at<=clock&&timers.delete(id))t.fn();};
  const message=(frame,type,value,origin='https://www.tiktok.com')=>{for(const fn of listeners.get('message')||[])fn({source:frame.contentWindow,origin,data:{'x-tiktok-player':true,type,value}});};
  const playing=frame=>{message(frame,'onStateChange',1);message(frame,'onCurrentTime',{currentTime:0});message(frame,'onCurrentTime',{currentTime:.5});};
  const frame=slide=>slide.querySelector('iframe'),status=slide=>slide.querySelector('.oneTikTokStatus'),button=(slide,label)=>status(slide)?.querySelectorAll('button').find(b=>b.textContent===label);
  return {context,document,feed,slides,items,timers,tick,message,playing,frame,status,button,opened,storage};
}

// Audio-specific cases start after an observed native unmute in this visit.
function withNativeSound(r){
 r.context.v17ActivateSlide(r.slides[0]);const frame=r.frame(r.slides[0]);
 r.message(frame,'onMute',true);r.message(frame,'onMute',false);return r;
}

test('opening the feed requests audio even with deferred activation and respects a deliberate mute',()=>{
 for(const [active,pref,wantsSound]of [[false,'0',true],[true,'0',true],[true,'1',false]]){
  const r=setup(3,pref);r.context.navigator={userActivation:{isActive:active}};
  r.context.v17BeginTikTokAudio();
  r.context.v17ActivateSlide(r.slides[0]);assert.equal(new URL(r.frame(r.slides[0]).src).searchParams.get('muted'),wantsSound?'0':'1');
 }
});
test('the ONE sound control unmutes the active native player and carries sound to the next',()=>{
 const r=setup(3,'1');r.context.v17ActivateSlide(r.slides[0]);const first=r.frame(r.slides[0]);r.message(first,'onPlayerReady');r.playing(first);
 r.context.v1815TikTokSound(r.slides[0],true);assert.deepEqual(first.messages.map(m=>m.data.type),['mute','play','unMute']);
 assert.equal(r.storage.get('one_tiktok_sound_v4'),'0');const next=r.frame(r.slides[1]);r.message(next,'onPlayerReady');
 r.context.v17ActivateSlide(r.slides[1]);assert.equal(r.frame(r.slides[1]),next);
 assert.deepEqual(next.messages.slice(-2).map(m=>m.data.type),['unMute','play']);assert.equal(first.srcWrites,1);
});
test('an explicit sound choice during loading is applied once when the player becomes ready',()=>{
 const r=setup();r.context.v17ActivateSlide(r.slides[0]);const f=r.frame(r.slides[0]);
 r.context.v1815TikTokSound(r.slides[0],true);assert.equal(f.messages.length,0);
 r.message(f,'onPlayerReady');r.message(f,'onPlayerReady');assert.deepEqual(f.messages.map(m=>m.data.type),['unMute','play']);assert.equal(f.srcWrites,1);
});
test('the ONE mute control preserves silence on the following video and return',()=>{
 const r=setup();r.context.v17ActivateSlide(r.slides[0]);const first=r.frame(r.slides[0]);r.message(first,'onPlayerReady');r.playing(first);
 r.context.v1815TikTokSound(r.slides[0],true);r.context.v1815TikTokSound(r.slides[0],false);const unmuted=first.messages.filter(m=>m.data.type==='unMute').length;
 assert.equal(r.storage.get('one_tiktok_sound_v4'),'1');r.context.v17ActivateSlide(r.slides[1]);const next=r.frame(r.slides[1]);r.message(next,'onPlayerReady');
 assert.equal(new URL(next.src).searchParams.get('muted'),'1');assert.deepEqual(next.messages.map(m=>m.data.type),['mute','play']);
 r.context.v17ActivateSlide(r.slides[0]);assert.equal(r.frame(r.slides[0]),first);assert.equal(first.messages.filter(m=>m.data.type==='unMute').length,unmuted);
});
test('sound activation never resumes a deliberate pause or retries a provider error',()=>{
 for(const mode of ['paused','error']){
  const r=setup();r.context.v17ActivateSlide(r.slides[0]);const f=r.frame(r.slides[0]);r.message(f,'onPlayerReady');r.playing(f);
  if(mode==='paused')r.message(f,'onStateChange',2);else r.message(f,'onPlayerError',{errorCode:3001});
  const count=f.messages.length;r.context.v1815TikTokSound(r.slides[0],true);assert.equal(f.messages.length,count);
 }
});
test('hidden and background sound controls cannot change the active preference',()=>{
 for(const hidden of [false,true]){
  const r=setup();r.context.v17ActivateSlide(r.slides[0]);r.document.hidden=hidden;
  const s=r.slides[hidden?0:1],f=r.frame(s),count=f.messages.length;r.context.v1815TikTokSound(s,true);assert.equal(f.messages.length,count);
  r.document.hidden=false;r.context.v17ActivateSlide(r.slides[2]);assert.equal(new URL(r.frame(r.slides[2]).src).searchParams.get('muted'),'0');
 }
});
test('an initial unmuted notification cannot undo muted autoplay in a new visit',()=>{
 const r=setup(4,'1');r.context.v17ActivateSlide(r.slides[0]);const f=r.frame(r.slides[0]);
 r.message(f,'onMute',false);r.message(f,'onPlayerReady');r.playing(f);
 assert.equal(new URL(f.src).searchParams.get('muted'),'1');
 assert.deepEqual(f.messages.map(m=>m.data.type),['mute','play']);
 const next=r.frame(r.slides[1]);r.message(next,'onPlayerReady');r.context.v17ActivateSlide(r.slides[1]);
 assert.deepEqual(next.messages.slice(-2).map(m=>m.data.type),['mute','play']);
});

test('startup keeps the poster across the old timeout, readiness and a stationary clock',()=>{
  const r=setup(),s=r.slides[0];r.context.v17ActivateSlide(s);const f=r.frame(s);r.tick(1000);
  assert.equal(r.document.querySelectorAll('iframe').length,3);
  assert.equal(new URL(f.src).searchParams.get('muted'),'0');assert.equal(new URL(f.src).searchParams.get('autoplay'),'1');
  for(const key of ['controls','play_button','progress_bar','volume_control','fullscreen_button'])assert.equal(new URL(f.src).searchParams.get(key),'1');
  assert.equal(f.style.opacity,'0');assert.equal(s.querySelector('img').style.opacity,'1');assert.equal(s.dataset.ttNativeInput,'0');
  r.tick(500);assert.equal(f.style.opacity,'0');assert.equal(f.style.pointerEvents,'none');assert.equal(s.querySelector('img').style.opacity,'1');
  assert.equal(s.dataset.ttManual,'1');assert.equal(s.dataset.ttControlsReady,'0');assert.equal(s.dataset.ttNativeInput,'0');assert.equal(s.dataset.ttVisualReady,'0');
  r.message(f,'onPlayerReady');assert.deepEqual(f.messages.map(m=>m.data.type),['unMute','play']);
  r.message(f,'onStateChange',1);r.message(f,'onCurrentTime',{currentTime:0});r.tick(3000);r.message(f,'onCurrentTime',{currentTime:0});assert.equal(f.style.opacity,'0');assert.equal(s.dataset.ttVisualReady,'0');
  r.playing(f);assert.equal(s.dataset.ttVisualReady,'1');
});
test('the startup action requests playback from the ready reader in the tap gesture',()=>{
 const r=setup(),s=r.slides[0];r.context.v17ActivateSlide(s);r.context.attachTikTokPlaybackControls();
 const f=r.frame(s);r.message(f,'onPlayerReady');const count=f.messages.length;
 s.querySelector('.oneTapPlayback').onclick({preventDefault(){},stopPropagation(){}});
 assert.equal(f.messages.length,count+1);assert.equal(f.messages.at(-1).data.type,'play');assert.equal(r.frame(s),f);
});
test('a cold playing reader reveals its first positive clock sample without reporting confirmed playback early',()=>{
 const r=setup(),s=r.slides[0];r.context.v17ActivateSlide(s);const f=r.frame(s);
 r.message(f,'onStateChange',1);r.message(f,'onCurrentTime',{currentTime:.18});
 assert.equal(f.style.opacity,'1');assert.equal(s.dataset.ttTimeAdvanced,'0');
 r.message(f,'onCurrentTime',{currentTime:.42});assert.equal(s.dataset.ttTimeAdvanced,'1');
});
test('a video loading longer than 4.5 seconds is retained and can recover after timeout',()=>{
  const r=setup(),s=r.slides[0];r.context.v17ActivateSlide(s);const f=r.frame(s);
  r.tick(4501);assert.equal(r.frame(s),f);assert.equal(r.status(s),null);
  r.tick(10500);assert.equal(r.frame(s),f);assert.match(r.status(s).querySelector('p').textContent,/plus de temps/);
  r.playing(f);assert.equal(r.status(s),null);assert.equal(f.style.opacity,'1');
});
test('autoplay refusal tries the same player once muted and retains native controls',()=>{
  const r=setup(3,'1'),s=r.slides[0];r.context.v17ActivateSlide(s);const old=r.frame(s);
  r.message(old,'onPlayerError',{errorCode:3002,errorType:'AUTOPLAY_ERROR'});const f=r.frame(s);
  assert.equal(f,old);assert.equal(f.dataset.oneManual,'1');assert.equal(new URL(f.src).searchParams.get('controls'),'1');
  assert.equal(new URL(f.src).searchParams.get('autoplay'),'1');assert.equal(f.style.opacity,'0');
  r.message(f,'onPlayerReady');assert.deepEqual(f.messages.map(m=>m.data.type),['mute','play']);
  r.message(f,'onPlayerError',{errorCode:3002});assert.equal(r.frame(s),f);assert.equal(f.style.opacity,'1');
  assert.deepEqual(f.messages.map(m=>m.data.type),['mute','play']);
  r.playing(f);assert.equal(r.status(s),null);
});
test('a loaded active player starts once without inventing a ready event',()=>{
 const r=setup(3,'1'),s=r.slides[0];r.context.v17ActivateSlide(s);const f=r.frame(s);f.onload();
 r.tick(99);assert.equal(f.messages.length,0);r.tick(1);
 assert.deepEqual(f.messages.map(m=>m.data.type),['mute','play']);
 assert.notEqual(f.dataset.oneReady,'1');assert.equal(s.dataset.ttTimeAdvanced,'0');
 assert.equal(f.srcWrites,1);r.tick(3000);assert.equal(f.messages.filter(m=>m.data.type==='play').length,1);
 r.playing(f);assert.equal(s.dataset.ttTimeAdvanced,'1');assert.equal(r.status(s),null);
});
test('a silent iframe can accept an audible start before its load event without losing the ready fallback',()=>{
 const r=setup(3,'0'),s=r.slides[0];r.context.v17BeginTikTokAudio();r.context.v17ActivateSlide(s);
 const f=r.frame(s);r.tick(2999);assert.equal(f.messages.length,0);
 r.tick(1);assert.deepEqual(f.messages.map(m=>m.data.type),['unMute','play']);assert.equal(f.dataset.onePlayPending,'1');
 r.playing(f);r.message(f,'onPlayerReady');f.onload();r.tick(6000);assert.equal(f.messages.filter(m=>m.data.type==='play').length,1);
 assert.equal(s.dataset.ttTimeAdvanced,'1');assert.equal(r.frame(s),f);
});
test('a loaded audible reader receives play early while a delayed API can still acknowledge or retry',()=>{
 for(const playsEarly of [true,false]){
  const r=setup(),s=r.slides[0];r.context.v17BeginTikTokAudio();r.context.v17ActivateSlide(s);
  const f=r.frame(s);f.onload();r.tick(100);
  assert.deepEqual(f.messages.map(m=>m.data.type),['unMute','play']);
  if(playsEarly)r.playing(f);
  r.tick(900);r.message(f,'onPlayerReady');
  assert.equal(f.messages.filter(m=>m.data.type==='play').length,playsEarly?1:2);
  assert(!f.messages.some(m=>m.data.type==='mute'));assert.equal(f.srcWrites,1);
 }
});
test('a late ready notification still resumes if the load-time command was ignored',()=>{
 const r=setup(3,'1'),s=r.slides[0];r.context.v17ActivateSlide(s);const f=r.frame(s);f.onload();r.tick(1200);
 assert.equal(f.messages.filter(m=>m.data.type==='play').length,1);assert.equal(f.dataset.onePlayPending,'1');
 r.message(f,'onPlayerReady');assert.equal(f.messages.filter(m=>m.data.type==='play').length,2);
 assert.equal(f.dataset.onePlayPending,'0');r.playing(f);r.tick(5000);
 assert.equal(f.messages.filter(m=>m.data.type==='play').length,2);assert.equal(f.srcWrites,1);
});
test('a preload without a command API becomes an autoplay active frame exactly once',()=>{
 for(const loaded of [false,true]){
  const r=setup(),s=r.slides[1];r.context.v17ActivateSlide(r.slides[0]);const old=r.frame(s);
  if(loaded)old.onload();r.tick(2000);
  assert.equal(old.messages.filter(m=>m.data.type==='play').length,0);
  r.context.v17ActivateSlide(s);const f=r.frame(s);
  assert.notEqual(f,old);assert.equal(old.isConnected,false);assert.equal(new URL(f.src).searchParams.get('autoplay'),'1');
  assert.equal(new URL(f.src).searchParams.get('muted'),'0');assert.equal(f.srcWrites,1);
  r.context.v17ActivateSlide(s);assert.equal(r.frame(s),f);r.message(old,'onPlayerReady');assert.notEqual(f.dataset.oneReady,'1');
  r.message(f,'onPlayerReady');r.playing(f);r.tick(3000);
  assert.equal(r.frame(s),f);assert.equal(s.dataset.ttTimeAdvanced,'1');assert.equal(f.messages.filter(m=>m.data.type==='play').length,1);
 }
});
test('load fallback respects user pause, hidden state, replacement, departure and provider errors',()=>{
 for(const mode of ['paused','hidden','replaced','departed','1001','2001','3001']){
  const r=setup(),s=r.slides[0];r.context.v17ActivateSlide(s);const f=r.frame(s);f.onload();
  if(mode==='paused')s.dataset.oneUserPaused='1';
  if(mode==='hidden')r.document.hidden=true;
  if(mode==='replaced')r.context.v17TikTokNativePlayer(s);
  if(mode==='departed')r.context.v17ActivateSlide(r.slides[1]);
  if(/^\d+$/.test(mode))r.message(f,'onPlayerError',{errorCode:Number(mode)});
  r.tick(1200);assert.equal(f.messages.filter(m=>m.data.type==='play').length,0,mode);
 }
});
test('explicit native retry can start a loaded player without ready',()=>{
 const r=setup(3,'1'),s=r.slides[0];r.context.v17ActivateSlide(s);r.context.v17TikTokNativePlayer(s);
 const f=r.frame(s);f.dataset.onePlayPending='1';f.onload();r.tick(1200);
 assert.deepEqual(f.messages.map(m=>m.data.type),['mute','play']);assert.equal(r.frame(s),f);
 assert.notEqual(f.dataset.oneReady,'1');assert.equal(f.srcWrites,1);
});
test('normal buffering does not convert an authorized audible start into muted playback',()=>{
 const r=withNativeSound(setup()),s=r.slides[0],f=r.frame(s);r.message(f,'onPlayerReady');r.message(f,'onStateChange',3);
 r.tick(3000);assert.deepEqual(f.messages.map(m=>m.data.type),['unMute','play']);assert.equal(f.dataset.oneAutoplayFallback,'0');
 r.playing(f);r.context.v17ActivateSlide(r.slides[1]);assert.equal(new URL(r.frame(r.slides[1]).src).searchParams.get('muted'),'0');
});
test('an explicit new player does not inherit the buffering state of the previous frame',()=>{
 const r=withNativeSound(setup()),s=r.slides[0];r.message(r.frame(s),'onStateChange',3);r.context.v17TikTokNativePlayer(s);
 const f=r.frame(s);f.dataset.onePlayPending='1';f.onload();r.tick(100);
 assert.deepEqual(f.messages.map(m=>m.data.type),['unMute','play']);r.tick(1100);
 assert.deepEqual(f.messages.slice(-2).map(m=>m.data.type),['unMute','play']);assert.notEqual(f.dataset.oneReady,'1');
});
test('a typed autoplay denial retains the audio choice and waits for a gesture even after a buffering state',()=>{
 const r=withNativeSound(setup()),s=r.slides[0],f=r.frame(s);r.message(f,'onPlayerReady');r.message(f,'onStateChange',3);
 r.message(f,'onPlayerError',{errorCode:3002});assert.deepEqual(f.messages.slice(-2).map(m=>m.data.type),['unMute','play']);
 r.tick(3000);assert.equal(f.messages.filter(m=>m.data.type==='play').length,1);assert.equal(f.srcWrites,1);
});
test('a ready player which silently refuses to start gets one muted attempt',()=>{
 const r=setup(3,'1'),s=r.slides[0];r.context.v17ActivateSlide(s);const f=r.frame(s);r.message(f,'onPlayerReady');
 r.tick(1199);assert.deepEqual(f.messages.map(m=>m.data.type),['mute','play']);r.tick(1);
 assert.deepEqual(f.messages.slice(-2).map(m=>m.data.type),['mute','play']);assert.equal(f.srcWrites,1);
 r.message(f,'onMute',true);r.playing(f);assert.equal(f.messages.filter(m=>m.data.type==='unMute').length,0);
 assert.equal(r.storage.get('one_tiktok_sound_v4'),'1');r.tick(3000);
 assert.equal(f.messages.filter(m=>m.data.type==='play').length,2);
});
test('autoplay refusal never silences the next video',()=>{
 const r=setup(),s=r.slides[0];r.context.v17ActivateSlide(s);const f=r.frame(s);
 r.message(f,'onPlayerError',{errorCode:3002});r.playing(f);
 const next=r.frame(r.slides[1]);r.message(next,'onPlayerReady');r.context.v17ActivateSlide(r.slides[1]);
 assert.deepEqual(next.messages.slice(-2).map(m=>m.data.type),['unMute','play']);
 assert.equal(r.storage.get('one_tiktok_sound_v4'),'0');
 // An explicit unmute in the native player restores the desired audible mode.
 r.message(next,'onMute',true);r.message(next,'onMute',false);
 r.context.v17ActivateSlide(r.slides[2]);const third=r.frame(r.slides[2]);r.message(third,'onPlayerReady');
 assert.deepEqual(third.messages.slice(-2).map(m=>m.data.type),['unMute','play']);
});
test('autoplay recovery respects hidden state, explicit pause, stale frames and provider errors',()=>{
 for(const mode of ['hidden','paused','stale','error']){
  const r=setup(),s=r.slides[0];r.context.v17ActivateSlide(s);const f=r.frame(s);r.message(f,'onPlayerReady');
  if(mode==='hidden')r.document.hidden=true;
  if(mode==='paused')s.dataset.oneUserPaused='1';
  if(mode==='stale')r.context.v17ActivateSlide(r.slides[1]);
  if(mode==='error')r.message(f,'onPlayerError',{errorCode:3001});
  const before=f.messages.length;r.tick(1200);
  assert(!f.messages.slice(before).some(m=>m.data.type==='play'),mode);
 }
});
test('invalid videos show a way forward without deleting catalogue entries',()=>{
  const r=setup(),s=r.slides[0];r.context.v17ActivateSlide(s);r.message(r.frame(s),'onPlayerError',{errorCode:1001});
  assert.equal(r.frame(s),null);assert.match(r.status(s).querySelector('p').textContent,/indisponible/);assert.equal(r.items.size,3);
  r.button(s,'Vidéo suivante').onclick({stopPropagation(){}});assert.equal(r.slides[1].dataset.active,'1');assert.equal(r.document.querySelectorAll('iframe').length,2);
});
test('transient and legacy errors allow retry and recovery',()=>{
  for(const [type,value]of [['onPlayerError',{errorCode:2001}],['onPlayerError',{errorCode:3001}],['onError',3]]){
    const r=setup(),s=r.slides[0];r.context.v17ActivateSlide(s);const f=r.frame(s);r.message(f,'onStateChange',1);r.message(f,type,value);
    assert.equal(r.frame(s),f);assert(r.button(s,'Réessayer'));
    r.playing(f);assert.equal(r.status(s),null);
    r.message(f,type,value);r.button(s,'Réessayer').onclick({stopPropagation(){}});assert.equal(r.frame(s).dataset.oneManual,'1');
  }
});
test('foreign, stale and hidden-frame events cannot change the current player',()=>{
  const r=setup(),s=r.slides[0];r.context.v17ActivateSlide(s);const f=r.frame(s);
  r.message(f,'onPlayerError',{errorCode:1001},'https://untrusted.test');assert.equal(r.frame(s),f);
  r.document.hidden=true;r.message(f,'onPlayerError',{errorCode:1001});assert.equal(r.frame(s),f);r.document.hidden=false;
  r.context.v17ActivateSlide(r.slides[1]);r.tick(20000);r.message(f,'onPlayerError',{errorCode:1001});
  assert.equal(r.status(s),null);assert(r.frame(r.slides[1]));assert.equal(r.document.querySelectorAll('iframe').length,2);
});
test('retry does not stack players and closing the feed cancels startup timers',()=>{
  const r=setup(),s=r.slides[0];r.context.v17ActivateSlide(s);const f=r.frame(s);
  r.context.v17ActivateTikTok(s);assert.notEqual(r.frame(s),f);assert.equal(r.document.querySelectorAll('iframe').length,3);
  r.context.v1815StopAllPlayers();r.tick(20000);assert.equal(r.document.querySelectorAll('iframe').length,0);assert.equal(r.status(s),null);
});
test('explicit pause prevents automatic play and timeout messages',()=>{
  const r=setup(),s=r.slides[0];r.context.v17ActivateSlide(s);const f=r.frame(s);s.dataset.oneUserPaused='1';
  r.message(f,'onPlayerReady');r.tick(20000);assert(!f.messages.some(m=>m.data.type==='play'));assert.equal(r.status(s),null);
});
test('external IDs resolve and malformed IDs are rejected',()=>{
  const r=setup();assert.equal(r.context.v17RawTikTokId({id:'tt_ext_123456789'}),'123456789');
  assert.equal(r.context.v17PlayerUrl({id:'tt_ext_invalid',p:'tiktok'}),'');
  const s=r.slides[0];r.items.get(s.dataset.id).tiktokId='invalid';r.context.v17ActivateSlide(s);
  assert.equal(r.frame(s),null);assert(r.button(s,'Vidéo suivante'));assert(r.button(s,'Ouvrir sur TikTok'));
});
test('returning to a failed player reloads it without restoring stale errors or pause state',()=>{
  const r=setup(),s=r.slides[0];r.context.v17ActivateSlide(s);const old=r.frame(s);
  r.message(old,'onPlayerError',{errorCode:3001});s.dataset.oneUserPaused='1';
  r.context.v17ActivateSlide(r.slides[1]);r.context.v17ActivateSlide(s);const f=r.frame(s);
  assert.notEqual(f,old);assert.equal(r.status(s),null);assert.equal(s.dataset.oneUserPaused,undefined);
  assert.equal(r.document.querySelectorAll('iframe').length,3);r.message(f,'onPlayerReady');
  assert.deepEqual(f.messages.map(m=>m.data.type),['unMute','play']);assert.equal(s.dataset.ttManual,'1');assert.equal(f.style.opacity,'0');r.playing(f);assert.equal(f.style.opacity,'1');
});
test('readiness and playing notifications keep the poster until playback advances',()=>{
  for(const event of ['onPlayerReady','onStateChange']){
    const r=setup(),s=r.slides[0];r.context.v17ActivateSlide(s);const f=r.frame(s);
    r.tick(100);r.message(f,event,event==='onStateChange'?1:undefined);assert.equal(f.style.opacity,'0');
    assert.equal(s.dataset.ttNativeInput,'0');
    r.tick(1500);assert.equal(f.style.opacity,'0');
    r.playing(f);assert.equal(s.dataset.ttNativeInput,'0');assert.equal(f.style.opacity,'1');
  }
});
test('a tap during the preview exposes native playback without sending an ignored play command',()=>{
  const r=setup(),s=r.slides[0];r.context.v17ActivateSlide(s);r.context.attachTikTokPlaybackControls();const f=r.frame(s),tap=s.querySelector('.oneTapPlayback');
  tap.onclick({preventDefault(){},stopPropagation(){}});
  assert.equal(f.style.opacity,'1');assert.equal(s.dataset.ttNativeInput,'1');assert.equal(f.messages.length,0);
});
test('the swipe surface ignores drag clicks and allows deliberate pause and resume after playback',()=>{
  const r=setup(),s=r.slides[0];r.context.v17ActivateSlide(s);r.context.attachTikTokPlaybackControls();const f=r.frame(s),tap=s.querySelector('.oneTapPlayback');
  r.playing(f);assert.equal(s.dataset.ttNativeInput,'0');const commandsBeforeDrag=f.messages.length;
  tap.handlers.pointerdown({clientX:100,clientY:300});tap.handlers.pointermove({clientX:100,clientY:100});
  tap.onclick({preventDefault(){},stopPropagation(){}});assert.equal(f.messages.length,commandsBeforeDrag);
  tap.handlers.pointerdown({clientX:100,clientY:300});tap.onclick({preventDefault(){},stopPropagation(){}});
  assert.equal(f.messages.at(-1).data.type,'pause');assert.equal(tap.getAttribute('aria-pressed'),'true');
  r.message(f,'onStateChange',2);r.context.v17SendTikTok(f,'play');assert.equal(f.messages.at(-1).data.type,'pause');
  tap.onclick({preventDefault(){},stopPropagation(){}});assert.equal(f.messages.at(-1).data.type,'play');
  assert.equal(f.messages.at(-1).origin,'https://www.tiktok.com');assert.equal(tap.getAttribute('aria-pressed'),'false');
  r.message(f,'onPlayerError',{errorCode:3002});assert.equal(s.dataset.ttNativeInput,'1');
  r.playing(f);assert.equal(s.dataset.ttNativeInput,'0');
});
test('a rapid swipe keeps the incoming poster when a previous reader reports progress',()=>{
  const r=setup(),s=r.slides[0];r.context.v17ActivateSlide(s);r.tick(1000);r.context.v17StepSlide(s,1);
  const next=r.slides[1],f=r.frame(next);r.tick(500);assert.equal(f.style.opacity,'0');
  r.playing(r.frame(s));r.tick(1000);assert.equal(f.style.opacity,'0');assert.equal(r.frame(s).dataset.onePreload,'1');assert.equal(r.frame(s).style.opacity,'0');
});
test('expired poster images are hidden while the native player remains recoverable',()=>{
  const r=setup(),s=r.slides[0],img=s.querySelector('img');img.complete=true;img.naturalWidth=0;
  r.context.v17ActivateSlide(s);assert.equal(img.style.visibility,'hidden');r.tick(1500);assert.equal(r.frame(s).style.opacity,'0');
  r.context.attachTikTokPlaybackControls();s.querySelector('.oneTapPlayback').onclick({preventDefault(){},stopPropagation(){}});assert.equal(r.frame(s).style.opacity,'1');
});
test('native player navigation works without scrolling inside the cross-origin iframe',()=>{
  const r=setup(),s=r.slides[0];r.context.v17ActivateSlide(s);const first=r.frame(s);r.message(first,'onPlayerReady');r.message(r.frame(r.slides[1]),'onPlayerReady');
  r.context.v17StepSlide(s,-1);assert.equal(r.frame(s),first);
  r.context.v17StepSlide(s,1);assert.equal(r.slides[1].dataset.active,'1');assert.equal(r.slides[1].scrolled,true);
  assert.equal(first.isConnected,true);assert.equal(r.document.querySelectorAll('iframe').length,3);
  r.context.v17StepSlide(r.slides[1],-1);assert.equal(s.dataset.active,'1');assert.equal(r.frame(s),first);
  r.context.v17StepSlide(r.slides[2],1);assert.equal(s.dataset.active,'1');
});
test('without a thumbnail a stationary incoming reader stays concealed and can recover in place',()=>{
 const r=setup(4);r.context.v17ActivateSlide(r.slides[0]);
 const slide=r.slides[1],frame=r.frame(slide);slide.querySelector('img').remove();
 r.message(frame,'onPlayerReady');r.context.v17StepSlide(r.slides[0],1);
 r.message(frame,'onStateChange',1);r.message(frame,'onCurrentTime',{currentTime:0});
 r.tick(1600);r.message(frame,'onCurrentTime',{currentTime:0});
 assert.equal(slide.dataset.ttControlsReady,'0');assert.equal(frame.style.opacity,'0');
 r.message(frame,'onCurrentTime',{currentTime:.2},'https://foreign.test');
 assert.equal(frame.style.opacity,'0');r.message(frame,'onCurrentTime',{currentTime:.2});
 assert.equal(slide.dataset.ttControlsReady,'1');assert.equal(frame.style.opacity,'1');assert.equal(r.frame(slide),frame);
});
test('preloading keeps exactly one previous and two next players around the active video',()=>{
  const r=setup(6);r.context.v17ActivateSlide(r.slides[2]);
  assert.deepEqual(r.slides.map((s,i)=>r.frame(s)?i:null).filter(i=>i!==null),[1,2,3,4]);
  for(const i of [1,3,4]){
    const f=r.frame(r.slides[i]);assert.equal(f.dataset.onePreload,'1');assert.equal(f.style.pointerEvents,'none');
    assert.equal(f.getAttribute('aria-hidden'),'true');assert.equal(new URL(f.src).searchParams.get('muted'),'1');
    assert.equal(new URL(f.src).searchParams.get('autoplay'),'0');assert.equal(f.messages.length,0);
  }
});
test('background players are muted and paused on ready or unexpected playback, never commanded to play',()=>{
  const r=setup(6);r.context.v17ActivateSlide(r.slides[2]);const f=r.frame(r.slides[3]);
  r.message(f,'onPlayerReady');assert.equal(f.dataset.oneReady,'1');
  r.message(f,'onStateChange',1);r.message(f,'onCurrentTime',{currentTime:.4});
  r.context.v17SendTikTok(f,'play',undefined,true);r.context.v17SendTikTok(f,'unMute',undefined,true);
  assert.deepEqual(f.messages.map(m=>m.data.type),['mute','pause','mute','pause','mute','pause']);
  assert.equal(r.status(r.slides[3]),null);
});
test('a ready preview keeps its poster and retains its picture only after it has played',()=>{
  const r=setup(6),s=r.slides[3];r.context.v17ActivateSlide(r.slides[2]);const f=r.frame(s),img=s.querySelector('img');
  assert.equal(f.style.opacity,'0');r.message(f,'onPlayerReady');
  assert.equal(f.style.opacity,'0');assert.notEqual(img.style.opacity,'0');assert.notEqual(s.dataset.ttControlsReady,'1');
  assert.equal(f.style.pointerEvents,'none');assert.equal(f.getAttribute('aria-hidden'),'true');
  assert.deepEqual(f.messages.map(m=>m.data.type),['mute','pause']);
  r.context.v17ActivateSlide(s);assert.equal(f.style.opacity,'0');r.playing(f);
  assert.equal(f.style.opacity,'1');assert.equal(img.style.opacity,'0');assert.equal(f.srcWrites,1);
  r.context.v17ActivateSlide(r.slides[4]);
  assert.equal(r.frame(s),f);assert.equal(f.style.opacity,'1');assert.equal(img.style.opacity,'0');assert.equal(s.dataset.ttControlsReady,'1');
  assert.equal(f.style.pointerEvents,'none');assert.equal(f.getAttribute('aria-hidden'),'true');
  r.context.v17ActivateSlide(s);
  assert.equal(r.frame(s),f);assert.equal(f.style.opacity,'1');assert.equal(img.style.opacity,'0');assert.equal(f.srcWrites,1);
});
test('a ready next player is promoted without changing its iframe or URL and resumes only once',()=>{
  const r=setup(6);r.context.v17ActivateSlide(r.slides[2]);
  const prev=r.frame(r.slides[1]),f=r.frame(r.slides[3]),next=r.frame(r.slides[4]);
  r.message(f,'onPlayerReady');const src=f.src;
  r.context.v17ActivateSlide(r.slides[3]);
  assert.equal(r.frame(r.slides[3]),f);assert.equal(f.src,src);assert.equal(f.srcWrites,1);
  assert.equal(f.style.opacity,'0');assert.equal(f.style.pointerEvents,'none');assert.equal(f.getAttribute('aria-hidden'),null);
  assert.deepEqual(r.slides.map((s,i)=>r.frame(s)?i:null).filter(i=>i!==null),[2,3,4,5]);
  assert.equal(prev.isConnected,false);assert.equal(r.frame(r.slides[4]),next);
  r.message(f,'onPlayerReady');f.onload();assert.equal(f.messages.filter(m=>m.data.type==='play').length,1);
});
test('promotion before ready keeps controls reachable on the replacement active player',()=>{
  const r=setup(6);r.context.v17ActivateSlide(r.slides[2]);const s=r.slides[3],old=r.frame(s);
  r.context.v17ActivateSlide(s);const f=r.frame(s);assert.notEqual(f,old);
  assert.equal(new URL(f.src).searchParams.get('autoplay'),'1');assert.equal(f.messages.filter(m=>m.data.type==='play').length,0);
  r.tick(1500);assert.equal(f.style.opacity,'0');assert.equal(s.dataset.ttNativeInput,'0');
  r.message(old,'onPlayerReady');assert.equal(f.messages.filter(m=>m.data.type==='play').length,0);
  r.message(f,'onPlayerReady');assert.equal(f.messages.filter(m=>m.data.type==='play').length,1);
  r.playing(f);assert.equal(s.dataset.ttNativeInput,'0');assert.equal(f.srcWrites,1);
});
test('returning to the previous healthy video retains the player and restores its known sound choice',()=>{
  const r=setup(6),s=r.slides[2];r.context.v17ActivateSlide(s);const f=r.frame(s);
  r.message(f,'onPlayerReady');r.playing(f);r.message(f,'onMute',true);r.message(f,'onMute',false);
  r.context.v17ActivateSlide(r.slides[3]);assert.equal(r.frame(s),f);assert.equal(f.dataset.onePreload,'1');
  r.message(f,'onMute',true);assert.equal(r.storage.get('one_tiktok_sound_v4'),'0');
  r.context.v17ActivateSlide(s);r.message(f,'onMute',false);r.playing(f);
  assert.equal(r.frame(s),f);assert.equal(f.srcWrites,1);assert.deepEqual(f.messages.slice(-2).map(m=>m.data.type),['unMute','play']);
});
test('enabling native sound carries to the next preloaded video exactly once',()=>{
  const r=setup(6),s=r.slides[0];r.context.v17ActivateSlide(s);const first=r.frame(s),next=r.frame(r.slides[1]);
  r.message(next,'onPlayerReady');r.message(next,'onMute',true);
  r.playing(first);r.message(first,'onMute',true);r.message(first,'onMute',false);
  assert.equal(r.storage.get('one_tiktok_sound_v4'),'0');
  r.context.v17ActivateSlide(r.slides[1]);r.message(next,'onMute',false);r.playing(next);
  r.message(next,'onCurrentTime',{currentTime:1});
  assert.equal(next.messages.filter(m=>m.data.type==='unMute').length,1);
  assert.equal(next.srcWrites,1);assert.equal(first.messages.at(-1).data.type,'pause');
  for(const sl of r.slides.slice(2))assert(!r.frame(sl)?.messages.some(m=>m.data.type==='unMute'));
});
test('preload mute notifications cannot replace the chosen sound preference',()=>{
  const r=setup(6,'0');r.context.v17ActivateSlide(r.slides[0]);const first=r.frame(r.slides[0]),next=r.frame(r.slides[1]);
  r.playing(first);r.message(first,'onMute',true);r.message(first,'onMute',false);
  r.message(next,'onPlayerReady');r.context.v17ActivateSlide(r.slides[1]);
  r.message(next,'onMute',true);r.message(first,'onMute',true);r.message(first,'onMute',false);
  assert.equal(r.storage.get('one_tiktok_sound_v4'),'0');
  r.playing(next);assert.deepEqual(next.messages.slice(-3).map(m=>m.data.type),['unMute','play','unMute']);
});
test('a deliberate native mute carries forward and overrides an older unmuted player',()=>{
  const r=setup(6,'0');r.context.v17ActivateSlide(r.slides[0]);const first=r.frame(r.slides[0]);
  r.playing(first);r.message(first,'onMute',true);r.message(first,'onMute',false);
  const next=r.frame(r.slides[1]);r.message(next,'onPlayerReady');r.message(next,'onMute',true);
  r.context.v17ActivateSlide(r.slides[1]);r.playing(next);r.message(next,'onMute',false);
  r.slides[1].dataset.ttNativeInput='1';r.document.activeElement=next;r.context.navigator={userActivation:{isActive:true}};r.tick(2100);
  r.message(next,'onMute',true);assert.equal(r.storage.get('one_tiktok_sound_v4'),'1');
  const unmuteCount=first.messages.filter(m=>m.data.type==='unMute').length;
  r.context.v17ActivateSlide(r.slides[0]);r.playing(first);
  assert.deepEqual(first.messages.slice(-2).map(m=>m.data.type),['mute','play']);
  assert.equal(first.messages.filter(m=>m.data.type==='unMute').length,unmuteCount);
  assert.equal(new URL(r.context.v17PlayerUrl(r.items.get(r.slides[5].dataset.id))).searchParams.get('muted'),'1');
});
test('saved audio preferences apply on the first frame of a new visit',()=>{
  for(const pref of ['0','1',undefined]){
    const r=setup(3,pref);r.context.v17ActivateSlide(r.slides[0]);const f=r.frame(r.slides[0]);
    r.message(f,'onPlayerReady');r.message(f,'onMute',true);r.playing(f);
    assert.equal(new URL(f.src).searchParams.get('muted'),pref??'0');
    assert.equal(f.messages.some(m=>m.data.type==='unMute'),pref!=='1');
    assert.equal(r.storage.get('one_tiktok_sound_v4'),pref??'0');
  }
});
test('early player volume notifications cannot store a mute',()=>{
  const r=setup(3);r.context.v17ActivateSlide(r.slides[0]);const f=r.frame(r.slides[0]);
  r.message(f,'onMute',true);r.message(f,'onMute',false);assert.equal(r.storage.get('one_tiktok_sound_v4'),'0');
  r.message(f,'onMute',true);assert.equal(r.storage.get('one_tiktok_sound_v4'),'0');
  r.playing(f);assert(f.messages.some(m=>m.data.type==='unMute'));
});
test('malformed or foreign sound notifications and blocked storage do not break playback',()=>{
  const r=setup(3);r.context.v17ActivateSlide(r.slides[0]);const f=r.frame(r.slides[0]);
  r.message(f,'onMute',false,'https://untrusted.test');
  for(const value of ['false',0,null,{}])r.message(f,'onMute',value);
  assert.equal(r.storage.get('one_tiktok_sound_v4'),'0');
  r.context.localStorage.setItem=()=>{throw Error('Storage denied');};
  r.message(f,'onMute',true);r.message(f,'onMute',false);r.playing(f);assert.equal(f.messages.at(-1).data.type,'unMute');
});
test('after native unmute: restoring sound does not retry after autoplay refusal or override a deliberate pause',()=>{
  const r=withNativeSound(setup(3,'0'));r.context.v17ActivateSlide(r.slides[0]);const f=r.frame(r.slides[0]);
  r.playing(f);r.message(f,'onPlayerError',{errorCode:3002});r.playing(f);
  assert.equal(f.messages.filter(m=>m.data.type==='unMute').length,1);assert.equal(r.frame(r.slides[0]),f);
  r.message(f,'onStateChange',2);r.message(f,'onCurrentTime',{currentTime:2});
  assert.equal(f.messages.filter(m=>m.data.type==='unMute').length,1);
});
test('refreshing the sound controls cannot mute TikTok using another platform preference',()=>{
  const r=setup(3,'0');r.context.v1814SoundAllowed=()=>false;
  r.context.v17ActivateSlide(r.slides[0]);const f=r.frame(r.slides[0]);r.playing(f);r.message(f,'onMute',false);
  const count=f.messages.length;r.context.v17ApplySound(r.slides[0]);
  assert.equal(f.messages.length,count);assert.equal(r.storage.get('one_tiktok_sound_v4'),'0');
});
test('after native unmute: a ready preload restores sound before play without any clock or playing event',()=>{
  const r=withNativeSound(setup(4,'0'));r.context.v17ActivateSlide(r.slides[0]);const s=r.slides[1],f=r.frame(s);
  r.message(f,'onPlayerReady');const before=f.messages.length;
  r.context.v17ActivateSlide(s);
  assert.deepEqual(f.messages.slice(before).map(m=>m.data.type),['unMute','play']);
  assert.equal(s.dataset.ttTimeAdvanced,'0');assert.equal(s.dataset.ttPlaying,'0');
  r.message(f,'onPlayerReady');f.onload();r.playing(f);
  assert.equal(f.messages.filter(m=>m.data.type==='unMute').length,1);
});
test('a fresh active player requests audible playback on ready for a saved audible choice',()=>{
  const r=setup(3,'0');r.context.v17ActivateSlide(r.slides[0]);const f=r.frame(r.slides[0]);
  assert.equal(f.messages.length,0);r.message(f,'onPlayerReady');
  assert.deepEqual(f.messages.map(m=>m.data.type),['unMute','play']);
  assert.equal(r.slides[0].dataset.ttTimeAdvanced,'0');
});
test('after native unmute: promotion before ready restores sound before play at the first ready notification',()=>{
  const r=withNativeSound(setup(3,'0'));r.context.v17ActivateSlide(r.slides[0]);const old=r.frame(r.slides[1]);
  r.context.v17ActivateSlide(r.slides[1]);const f=r.frame(r.slides[1]);assert.notEqual(f,old);assert.equal(f.messages.length,0);
  r.message(f,'onPlayerReady');
  assert.deepEqual(f.messages.map(m=>m.data.type),['unMute','play']);
});
test('immediate restoration respects deliberate mute, background visibility and pause',()=>{
  const r=setup(3,'1');r.context.v17ActivateSlide(r.slides[0]);const s=r.slides[0],f=r.frame(s);
  s.dataset.oneUserPaused='1';r.message(f,'onPlayerReady');assert.equal(f.messages.length,0);
  s.dataset.oneUserPaused='0';r.document.hidden=true;r.context.v17ResumeTikTokFrame(s);assert.equal(f.messages.length,0);
  r.document.hidden=false;r.context.v17ResumeTikTokFrame(s);
  assert.deepEqual(f.messages.map(m=>m.data.type),['mute','play']);
});
test('a missing ready event falls back to playing state without waiting for time progress',()=>{
  const r=setup(3,'0');r.context.v17ActivateSlide(r.slides[0]);const f=r.frame(r.slides[0]);
  r.message(f,'onStateChange',1);assert.deepEqual(f.messages.map(m=>m.data.type),['unMute']);
  assert.equal(r.slides[0].dataset.ttTimeAdvanced,'0');
});
test('a provider mute after playback and an autoplay denial never silence the next slide',()=>{
 const r=setup(24);r.context.v17ActivateSlide(r.slides[0]);
 for(const slide of r.slides){
  r.context.v17ActivateSlide(slide);const f=r.frame(slide),start=f.messages.length;
  r.message(f,'onPlayerReady');r.playing(f);r.message(f,'onMute',false);
  r.message(f,'onMute',true);r.message(f,'onMute',true);
  assert.equal(r.storage.get('one_tiktok_sound_v4'),'0');
  assert(!f.messages.slice(start).some(m=>m.data.type==='mute'));
  assert.equal(f.messages.at(-1).data.type,'unMute');
  r.message(f,'onPlayerError',{errorCode:3002});
  assert.equal(r.storage.get('one_tiktok_sound_v4'),'0');
 }
});
test('after native unmute: recorded TikTok startup sequence cannot persist its automatic remute as a user choice',()=>{
  // Live Chromium trace: unMute acknowledged, playing, then TikTok mutes on visibility.
  const r=withNativeSound(setup(3,'0'));r.context.v17ActivateSlide(r.slides[0]);const s=r.slides[1],f=r.frame(s);
  r.message(f,'onPlayerReady');r.message(f,'onMute',true);r.tick(6000);
  r.context.v17ActivateSlide(s);
  r.tick(38);r.message(f,'onMute',false);r.message(f,'onVolumeChange',100);
  r.tick(1);r.message(f,'onStateChange',1);
  r.tick(2);r.message(f,'onMute',true);r.message(f,'onVolumeChange',100);
  assert.equal(f.messages.at(-1).data.type,'unMute');
  assert.equal(f.messages.filter(m=>m.data.type==='unMute').length,2);
  assert.equal(f.messages.filter(m=>m.data.type==='play').length,1);
  assert.equal(r.storage.get('one_tiktok_sound_v4'),'0');
  r.message(f,'onMute',false);r.message(f,'onCurrentTime',{currentTime:0});r.message(f,'onCurrentTime',{currentTime:.5});
  r.message(f,'onMute',true);
  assert.equal(r.storage.get('one_tiktok_sound_v4'),'0','Unsolicited mute cannot change the preference');
  assert.equal(f.messages.filter(m=>m.data.type==='unMute').length,2);
});
test('a silent promoted reader rebuilds only on confirmed silence and restores its position',()=>{
 const r=setup(5,'0');r.context.v17ActivateSlide(r.slides[0]);const s=r.slides[1],f=r.frame(s);
 r.message(f,'onPlayerReady');r.context.v17ActivateSlide(s);r.playing(f);
 r.message(f,'onMute',false);r.message(f,'onVolumeChange',0);r.tick(180);
 assert.equal(f.messages.at(-1).data.type,'unMute');r.tick(900);
 const fresh=r.frame(s);assert.notEqual(fresh,f);assert.equal(new URL(fresh.src).searchParams.get('muted'),'0');
 r.message(fresh,'onPlayerReady');assert.deepEqual(fresh.messages.map(m=>m.data.type),['unMute','seekTo','play']);
 assert.equal(fresh.messages[1].data.value,.5);r.playing(fresh);r.message(fresh,'onVolumeChange',0);r.tick(2000);assert.equal(r.frame(s),fresh);
});
test('a swipe remute cannot persist mute and a delayed audio repair respects mute, pause, swipe and tab visibility',()=>{
 for(const mode of ['mute','pause','swipe','hidden','restored']){
  const r=setup(5,'0');r.context.v17ActivateSlide(r.slides[0]);const s=r.slides[1],f=r.frame(s);
  r.message(f,'onPlayerReady');r.context.v17ActivateSlide(s);r.playing(f);r.message(f,'onMute',false);
  r.document.activeElement=f;r.context.navigator={userActivation:{isActive:true}};
  r.message(f,'onMute',true);assert.equal(r.storage.get('one_tiktok_sound_v4'),'0');
  if(mode==='mute')r.context.v1815TikTokSound(s,false);
  if(mode==='pause')s.dataset.oneUserPaused='1';
  if(mode==='swipe')r.context.v17ActivateSlide(r.slides[2]);
  if(mode==='hidden')r.document.hidden=true;
  if(mode==='restored')r.message(f,'onMute',false);
  const count=f.messages.length;r.tick(180);r.tick(900);assert.equal(r.frame(s),f);
  assert(!f.messages.slice(count).some(m=>m.data.type==='unMute'),mode);
 }
});
test('after native unmute: startup audio repair is bounded and inactive players cannot trigger it',()=>{
  const r=withNativeSound(setup(3,'0'));r.context.v17ActivateSlide(r.slides[0]);const s=r.slides[0],f=r.frame(s);
  r.message(f,'onPlayerReady');r.message(f,'onMute',false);r.message(f,'onStateChange',1);
  r.message(f,'onMute',true);r.message(f,'onMute',true);r.message(f,'onMute',true);
  assert.equal(f.messages.filter(m=>m.data.type==='unMute').length,2);
  assert.equal(r.storage.get('one_tiktok_sound_v4'),'0');
  r.context.v17ActivateSlide(r.slides[1]);r.message(f,'onMute',true);
  assert.equal(f.messages.filter(m=>m.data.type==='unMute').length,2);
});
test('legacy preferences potentially overwritten by autoplay are reset once, later choices persist',()=>{
  for(const legacy of ['0','1']){
    const r=setup(3,undefined,legacy);r.context.v17ActivateSlide(r.slides[0]);const f=r.frame(r.slides[0]);
    r.message(f,'onPlayerReady');
    assert.equal(r.storage.get('one_tiktok_sound_v4'),'0');
    assert.equal(f.messages.filter(m=>['unMute','mute'].includes(m.data.type)).at(-1).data.type,'unMute');
  }
  const r=setup(3,'1','0');r.context.v17ActivateSlide(r.slides[0]);const f=r.frame(r.slides[0]);
  r.message(f,'onPlayerReady');assert.equal(f.messages.filter(m=>['unMute','mute'].includes(m.data.type)).at(-1).data.type,'mute');
  assert.equal(r.storage.get('one_tiktok_sound_v4'),'1');
});
test('a deliberately muted startup does not trigger audio repair',()=>{
  const r=setup(3,'1');r.context.v17ActivateSlide(r.slides[0]);const f=r.frame(r.slides[0]);
  r.message(f,'onPlayerReady');r.message(f,'onStateChange',1);r.message(f,'onMute',true);
  assert.equal(f.messages.filter(m=>m.data.type==='unMute').length,0);
  assert.equal(r.storage.get('one_tiktok_sound_v4'),'1');
});
test('after native unmute: an autoplay error stops startup audio repair without overwriting the sound preference',()=>{
  const r=withNativeSound(setup(3,'0'));r.context.v17ActivateSlide(r.slides[0]);const f=r.frame(r.slides[0]);
  r.message(f,'onPlayerReady');r.message(f,'onMute',false);r.message(f,'onStateChange',1);
  r.message(f,'onPlayerError',{errorCode:3002});r.message(f,'onMute',true);
  assert.equal(f.messages.filter(m=>m.data.type==='unMute').length,1);
  assert.equal(r.storage.get('one_tiktok_sound_v4'),'0');
});
test('rapid forward/backward navigation stays bounded and leaving the feed releases every preload',()=>{
  const r=setup(8);
  for(const i of [0,1,2,5,6,3,2,1]){
    r.context.v17ActivateSlide(r.slides[i]);assert(r.document.querySelectorAll('iframe').length<=4);
    assert.deepEqual(r.slides.map((s,j)=>r.frame(s)?j:null).filter(j=>j!==null),[i-1,i,i+1,i+2].filter(j=>j>=0&&j<r.slides.length));
  }
  const old=[...r.document.querySelectorAll('iframe')];r.document.hidden=true;r.context.v1815StopAllPlayers(null,true);r.tick(20000);
  for(const f of old)r.message(f,'onPlayerReady');
  assert.equal(r.document.querySelectorAll('iframe').length,0);assert.equal(r.timers.size,0);
});
test('an unavailable preloaded video is skipped on activation and is not repeatedly prefetched',()=>{
  const r=setup(6);r.context.v17ActivateSlide(r.slides[2]);const s=r.slides[3],f=r.frame(s);
  r.message(f,'onPlayerError',{errorCode:1001});assert.equal(r.status(s),null);
  r.context.v17ActivateSlide(s);assert.equal(r.frame(s),null);assert.equal(r.status(s),null);assert.equal(r.slides[4].dataset.active,'1');
  r.context.v17ActivateSlide(r.slides[4]);assert.equal(r.frame(s),null);assert.equal(r.items.size,6);
});

test('playing followed by buffering without time progress still exposes recovery',()=>{
  const r=setup(),s=r.slides[0];r.context.v17ActivateSlide(s);const f=r.frame(s);
  r.message(f,'onPlayerReady');r.message(f,'onStateChange',1);r.message(f,'onStateChange',3);
  r.tick(15001);
  assert(r.button(s,'Réessayer'),'a playing notification must not cancel the startup deadline');
  assert.equal(r.frame(s),f);assert.equal(f.style.opacity,'0');r.button(s,'Afficher le lecteur TikTok').onclick({stopPropagation(){}});assert.equal(s.dataset.ttNativeInput,'1');assert.equal(f.style.opacity,'1');
});
test('a cached timestamp repeated after a swipe cannot confirm playback',()=>{
  const r=setup(),s=r.slides[1];r.context.v17ActivateSlide(r.slides[0]);const f=r.frame(s);
  r.message(f,'onPlayerReady');r.message(f,'onCurrentTime',{currentTime:4});r.context.v17ActivateSlide(s);
  for(let i=0;i<4;i++){r.message(f,'onStateChange',1);r.message(f,'onCurrentTime',{currentTime:4});r.tick(4000);}
  assert(r.button(s,'Réessayer'),'a stalled clock must not hide the recovery controls');
  assert.equal(s.dataset.ttVisualReady,'0');assert.equal(f.srcWrites,1);
});
test('playback that freezes later remains recoverable without discarding the preload window',()=>{
  const r=setup(6),s=r.slides[2];r.context.v17ActivateSlide(s);const f=r.frame(s);
  r.message(f,'onStateChange',1);r.message(f,'onCurrentTime',{currentTime:0});r.message(f,'onCurrentTime',{currentTime:.5});
  r.tick(14000);r.message(f,'onCurrentTime',{currentTime:1});r.tick(14000);assert.equal(r.status(s),null);
  r.message(f,'onStateChange',3);r.tick(1001);
  assert(r.button(s,'Réessayer'));assert.equal(r.frame(s),f);
  assert.deepEqual(r.slides.map((v,i)=>r.frame(v)?i:null).filter(i=>i!==null),[1,2,3,4]);
});
test('a late pause from the preload resumes once after promotion and respects a deliberate pause',()=>{
 for(const mode of ['late','confirmed','user','native','expired']){
  const r=setup(),[first,s]=r.slides;r.context.v17ActivateSlide(first);const f=r.frame(s);
  r.message(f,'onPlayerReady');assert.equal(f.messages.at(-1).data.type,'pause');
  if(mode==='confirmed')r.message(f,'onStateChange',2);
  r.context.v17ActivateSlide(s);r.playing(f);
  if(mode==='user')s.dataset.oneUserPaused='1';
  if(mode==='native')r.context.v17ShowTikTokControls(s);
  if(mode==='expired')r.tick(2100);
  const before=f.messages.length;r.message(f,'onStateChange',2);
  assert.equal(f.messages.length,before+(mode==='late'?1:0));
  if(mode==='late'){assert.equal(f.messages.at(-1).data.type,'play');assert.notEqual(s.dataset.oneUserPaused,'1');}
  r.message(f,'onStateChange',2);assert.equal(s.dataset.oneUserPaused,'1');
 }
});
test('a delayed preload pause before playback cannot cancel the startup deadline',()=>{
  const r=setup(),s=r.slides[1];r.context.v17ActivateSlide(r.slides[0]);const f=r.frame(s);
  r.message(f,'onPlayerReady');r.context.v17ActivateSlide(s);r.message(f,'onStateChange',1);r.message(f,'onStateChange',2);
  r.tick(15001);assert(r.button(s,'Réessayer'));assert.equal(r.frame(s),f);
});
test('a deliberate pause suppresses recovery and resume starts a fresh deadline',()=>{
  const r=setup(),s=r.slides[0];r.context.v17ActivateSlide(s);r.context.attachTikTokPlaybackControls();const f=r.frame(s),tap=s.querySelector('.oneTapPlayback');
  r.playing(f);tap.onclick({preventDefault(){},stopPropagation(){}});r.message(f,'onStateChange',2);
  r.tick(30000);assert.equal(r.status(s),null);
  tap.onclick({preventDefault(){},stopPropagation(){}});r.tick(14999);assert.equal(r.status(s),null);
  r.tick(2);assert(r.button(s,'Réessayer'));
});
test('diagnostics are copied only after the user requests them and remain available if clipboard fails',async()=>{
  const r=setup(),s=r.slides[0];let copied=null;
  r.context.navigator={userAgent:'Test browser',clipboard:{writeText:async text=>{copied=text;}}};
  r.context.oneTikTokDiagnostic=[{event:'lecture sans progression',time:0}];
  r.context.v17ActivateSlide(s);r.tick(15001);assert(r.button(s,'Copier le diagnostic'));assert.equal(copied,null);
  await r.context.v17CopyTikTokDiagnostic(s);assert.match(copied,/Test browser/);assert.match(copied,/lecture sans progression/);
  r.context.navigator.clipboard.writeText=async()=>{throw new Error('denied');};
  await r.context.v17CopyTikTokDiagnostic(s);const box=r.status(s).querySelector('textarea');
  assert.equal(box.value,copied);assert.equal(box.selected,true);assert.equal(box.readOnly,true);
});

test('an unavailable active video advances once while retaining catalogue entries',()=>{
  const r=setup(6),s=r.slides[0];r.context.v17ActivateSlide(s);
  r.message(r.frame(s),'onPlayerError',{errorCode:1001});
  assert.match(r.status(s).querySelector('p').textContent,/Passage à la suivante/);
  r.tick(1499);assert.equal(s.dataset.active,'1');r.tick(1);assert.equal(r.slides[1].dataset.active,'1');
  assert.equal(r.items.size,6);assert.equal(r.frame(s),null);
});
test('interaction with the unavailable panel cancels automatic navigation',()=>{
  for(const interaction of ['pointerdown','focusin','Rester ici']){
    const r=setup(),s=r.slides[0];r.context.v17ActivateSlide(s);r.message(r.frame(s),'onPlayerError',{errorCode:1001});
    if(interaction==='Rester ici')r.button(s,interaction).onclick({stopPropagation(){}});else r.status(s).handlers[interaction]();
    r.tick(2000);assert.equal(s.dataset.active,'1');assert(r.button(s,'Ouvrir sur TikTok'));assert(r.button(s,'Copier le diagnostic'));
  }
});
test('network, autoplay and timeout failures are not remembered as unavailable or auto-skipped',()=>{
  for(const code of [2001,3001,3002,null]){
    const r=setup(),s=r.slides[0];r.context.v17ActivateSlide(s);if(code)r.message(r.frame(s),'onPlayerError',{errorCode:code});
    r.tick(20000);assert.equal(s.dataset.active,'1');assert.equal(r.context.v17TikTokIsUnavailable(r.items.get(s.dataset.id)),false);
  }
});
test('preloading and navigation skip known unavailable slots in both directions',()=>{
  const r=setup(8);r.context.v17ActivateSlide(r.slides[2]);
  r.message(r.frame(r.slides[3]),'onPlayerError',{errorCode:1001});
  r.context.v17StepSlide(r.slides[2],1);assert.equal(r.slides[4].dataset.active,'1');
  assert.deepEqual(r.slides.map((s,i)=>r.frame(s)?i:null).filter(i=>i!==null),[2,4,5,6]);
  r.context.v17ActivateSlide(r.slides[3]);assert.equal(r.slides[2].dataset.active,'1');assert.equal(r.frame(r.slides[3]),null);
  assert.deepEqual(r.slides.map((s,i)=>r.frame(s)?i:null).filter(i=>i!==null),[1,2,4,5]);
});
test('failed preloads are replaced with a bounded number of background requests',()=>{
  const r=setup(10);r.context.v17ActivateSlide(r.slides[2]);
  r.message(r.frame(r.slides[3]),'onPlayerError',{errorCode:1001});
  assert.deepEqual(r.slides.map((s,i)=>r.frame(s)?i:null).filter(i=>i!==null),[1,2,4,5]);
  r.message(r.frame(r.slides[4]),'onPlayerError',{errorCode:1001});
  assert.deepEqual(r.slides.map((s,i)=>r.frame(s)?i:null).filter(i=>i!==null),[1,2,5,6]);
  r.message(r.frame(r.slides[5]),'onPlayerError',{errorCode:1001});assert.equal(r.frame(r.slides[7]),null);
  assert.equal(r.slides[2].dataset.active,'1');assert.equal(r.status(r.slides[2]),null);
});
test('three consecutive failures stop automatic navigation until real playback recovers',()=>{
  const r=setup(8);r.context.v17ActivateSlide(r.slides[0]);
  for(let i=0;i<3;i++){r.message(r.frame(r.slides[i]),'onPlayerError',{errorCode:1001});r.tick(1500);assert.equal(r.slides[i+1].dataset.active,'1');}
  r.message(r.frame(r.slides[3]),'onPlayerError',{errorCode:1001});r.tick(2000);assert.equal(r.slides[3].dataset.active,'1');
  r.context.v17ActivateSlide(r.slides[4]);r.playing(r.frame(r.slides[4]));
  r.message(r.frame(r.slides[4]),'onPlayerError',{errorCode:1001});r.tick(1500);assert.equal(r.slides[5].dataset.active,'1');
});
test('unavailable evidence expires and matches both personal and shared item IDs',()=>{
  const r=setup(),s=r.slides[0],item=r.items.get(s.dataset.id);r.context.v17ActivateSlide(s);
  r.message(r.frame(s),'onPlayerError',{errorCode:1001});r.button(s,'Rester ici').onclick({stopPropagation(){}});
  assert.equal(r.context.v17TikTokIsUnavailable({p:'tiktok',id:'tt_'+item.tiktokId}),true);
  r.tick(10*60*1000+1);assert.equal(r.context.v17TikTokIsUnavailable(item),false);
  r.context.v17ActivateSlide(r.slides[1]);r.context.v17ActivateSlide(s);assert(r.frame(s));assert.equal(r.items.size,3);
});
test('last unavailable video stays recoverable and leaving the feed cancels auto-skip',()=>{
  const last=setup(1),s=last.slides[0];last.context.v17ActivateSlide(s);last.message(last.frame(s),'onPlayerError',{errorCode:1001});last.tick(2000);
  assert.equal(s.dataset.active,'1');assert(last.button(s,'Ouvrir sur TikTok'));
  const r=setup();r.context.v17ActivateSlide(r.slides[0]);r.message(r.frame(r.slides[0]),'onPlayerError',{errorCode:1001});
  r.context.v1815StopAllPlayers();r.feed.classList.remove('show');r.tick(2000);assert.equal(r.document.querySelectorAll('iframe').length,0);assert.equal(r.timers.size,0);
});
test('rebuilding the automatic feed excludes unavailable videos and explains an exhausted catalogue',()=>{
  const r=setup(),source=[...r.items.values()];
  const getElementById=r.document.getElementById;r.document.getElementById=id=>id==='vfeedScroller'?r.feed:getElementById(id);
  Object.assign(r.context,{verticalFeedMode:'tiktok',tiktokItems:source,purgeMockContent(){},oneMixCreators:xs=>xs,recommendationReason:()=>'',state:{liked:new Set(),saved:new Set(),disliked:new Set()},oneStableContent:(root,html)=>{root.innerHTML=html;return false;}});
  vm.runInContext(html.slice(html.indexOf('function renderVerticalFeed(){'),html.indexOf('async function v17ToggleFullscreen(){')),r.context);
  r.context.v17RememberTikTokUnavailable(r.slides[0]);r.context.renderVerticalFeed();
  assert(!r.feed.innerHTML.includes('data-id="'+source[0].id+'"'));assert(r.feed.innerHTML.includes('data-id="'+source[1].id+'"'));
  for(const s of r.slides)r.context.v17RememberTikTokUnavailable(s);r.context.renderVerticalFeed();
  assert.match(r.feed.innerHTML,/Vidéos temporairement indisponibles/);assert.equal(r.items.size,3);
  r.tick(10*60*1000+1);r.context.renderVerticalFeed();assert(r.feed.innerHTML.includes('data-id="'+source[0].id+'"'));
});


test('first visit requests sound on the active reader and keeps its neighbours silent',()=>{
  const r=setup(3);r.context.v17ActivateSlide(r.slides[0]);const f=r.frame(r.slides[0]);
  r.message(f,'onPlayerReady');
  assert.equal(f.messages.filter(m=>['unMute','mute'].includes(m.data.type)).at(-1)?.data.type,'unMute');
  assert.equal(r.slides[0].dataset.ttTimeAdvanced,'0');
  for(const s of r.slides.slice(1))assert(!r.frame(s)?.messages.some(m=>m.data.type==='unMute'));
});
test('after native unmute: cold-start automatic mute before playing cannot overwrite the sound preference',()=>{
  const r=withNativeSound(setup(3,'0'));r.context.v17ActivateSlide(r.slides[0]);const f=r.frame(r.slides[0]);
  r.message(f,'onPlayerReady');r.message(f,'onMute',false);
  r.message(f,'onMute',true);
  assert.equal(r.storage.get('one_tiktok_sound_v4'),'0');
  assert.equal(f.messages.filter(m=>m.data.type==='unMute').length,1,'Wait for playback before the one startup repair');
  r.message(f,'onStateChange',1);
  assert.equal(f.messages.filter(m=>m.data.type==='unMute').length,2);
  r.message(f,'onMute',false);r.message(f,'onCurrentTime',{currentTime:0});r.message(f,'onCurrentTime',{currentTime:.5});
  r.message(f,'onMute',true);
  assert.equal(r.storage.get('one_tiktok_sound_v4'),'0','Unsolicited mute cannot change the preference');
});
test('after native unmute: cold-start audio recovery does not override a player error',()=>{
  const r=withNativeSound(setup(3,'0'));r.context.v17ActivateSlide(r.slides[0]);const f=r.frame(r.slides[0]);
  r.message(f,'onPlayerReady');r.message(f,'onMute',false);
  r.message(f,'onPlayerError',{errorCode:3002});r.message(f,'onMute',true);r.message(f,'onStateChange',1);
  assert.equal(r.storage.get('one_tiktok_sound_v4'),'0');
  assert.equal(f.messages.filter(m=>m.data.type==='unMute').length,1);
});

test('after native unmute: deferred startup repair stays silent while hidden, inactive or deliberately paused',()=>{
  for(const mode of ['hidden','inactive','paused']){
    const r=withNativeSound(setup(3,'0'));r.context.v17ActivateSlide(r.slides[0]);const s=r.slides[0],f=r.frame(s);
    r.message(f,'onPlayerReady');r.message(f,'onMute',false);r.message(f,'onMute',true);
    s.dataset.ttPlaying='1';
    if(mode==='hidden')r.document.hidden=true;
    if(mode==='inactive')r.context.v17ActivateSlide(r.slides[1]);
    if(mode==='paused')s.dataset.oneUserPaused='1';
    r.context.v17RepairTikTokStartupSound(s);
    assert.equal(f.messages.filter(m=>m.data.type==='unMute').length,1,mode);
  }
});


// Replay the repeated unavailable-slot callbacks reported by the Android diagnostic.
const navigation=require('../ui/tiktok-navigation.js');
function navigationSetup(soundPreference,count=8){
 const r=setup(count,soundPreference),root=new Element('div');root.style.scrollBehavior='smooth';
 r.document.getElementById=id=>id==='vfeed'?r.feed:id==='vfeedScroller'?root:null;
 root.removeEventListener=(type,fn)=>{if(root.handlers?.[type]===fn)delete root.handlers[type];};
 const created=[];const create=r.document.createElement;
 r.document.createElement=tag=>{const node=create(tag);if(tag==='iframe')created.push(node);return node;};
 const scrolls=[];
 for(const s of r.slides)s.scrollIntoView=options=>{s.scrolled=true;scrolls.push({slide:s,options,behavior:root.style.scrollBehavior});};
 return {...r,root,created,scrolls,install:()=>navigation.install(r.context)};
}
test('diagnostic replay: the original redirect alternates between two healthy neighbours',()=>{
 const r=navigationSetup();r.context.v17ActivateSlide(r.slides[2]);r.context.v17RememberTikTokUnavailable(r.slides[3]);
 r.context.v17ActivateSlide(r.slides[3]);assert.equal(r.slides[4].dataset.active,'1');
 r.context.v17ActivateSlide(r.slides[3]);assert.equal(r.slides[2].dataset.active,'1');
});
test('repeated stale unavailable callbacks keep one destination without recreating preloads',()=>{
 const r=navigationSetup();r.install();r.context.v17ActivateSlide(r.slides[2]);r.context.v17RememberTikTokUnavailable(r.slides[3]);
 r.context.v17ActivateSlide(r.slides[3]);const created=r.created.length,frame=r.frame(r.slides[4]);
 for(let i=0;i<20;i++){r.tick(80);r.context.v17ActivateSlide(r.slides[3]);}
 assert.equal(r.slides[4].dataset.active,'1');assert.equal(r.frame(r.slides[4]),frame);assert.equal(r.created.length,created);
 assert.equal(r.scrolls.length,1);assert.equal(r.scrolls[0].options.behavior,'instant');assert.equal(r.document.querySelectorAll('iframe').length,4);
});
test('a fresh user gesture permits backward navigation across the same unavailable slot',()=>{
 const r=navigationSetup();r.install();r.context.v17ActivateSlide(r.slides[2]);r.context.v17RememberTikTokUnavailable(r.slides[3]);
 r.context.v17ActivateSlide(r.slides[3]);assert.equal(r.slides[4].dataset.active,'1');
 r.root.handlers.pointerdown();r.context.v17ActivateSlide(r.slides[3]);assert.equal(r.slides[2].dataset.active,'1');
 const created=r.created.length;
 for(let i=0;i<12;i++)r.context.v17ActivateSlide(r.slides[3]);
 assert.equal(r.slides[2].dataset.active,'1');assert.equal(r.created.length,created);
});
test('step navigation cancels inherited smooth scrolling and ignores crossed failed slots',()=>{
 const r=navigationSetup();r.install();r.context.v17ActivateSlide(r.slides[2]);r.context.v17RememberTikTokUnavailable(r.slides[3]);
 r.context.v17StepSlide(r.slides[2],1);assert.equal(r.slides[4].dataset.active,'1');
 assert.equal(r.scrolls[0].behavior,'auto');assert.equal(r.root.style.scrollBehavior,'smooth');
 const created=r.created.length;for(let i=0;i<15;i++)r.context.v17ActivateSlide(r.slides[3]);
 assert.equal(r.slides[4].dataset.active,'1');assert.equal(r.created.length,created);
 r.root.handlers.wheel();r.context.v17StepSlide(r.slides[4],-1);assert.equal(r.slides[2].dataset.active,'1');
 r.context.v17ActivateSlide(r.slides[3]);assert.equal(r.slides[2].dataset.active,'1');
});
test('a persistent startup playback error replaces only the active reader once without skipping',()=>{
 const r=navigationSetup();r.install();const s=r.slides[2];r.context.v17ActivateSlide(s);const frame=r.frame(s),created=r.created.length;
 r.message(frame,'onPlayerError',{errorCode:3001,errorType:'PLAYBACK_ERROR'});r.tick(20000);
 assert.equal(s.dataset.active,'1');assert.notEqual(r.frame(s),frame);assert.equal(r.created.length,created+1);assert.equal(r.scrolls.length,0);
 assert.equal(r.context.v17TikTokIsUnavailable(r.items.get(s.dataset.id)),false);
});
test('after native unmute: the navigation guard preserves immediate sound and stops automatic skips on the first failure',()=>{
 const r=navigationSetup();r.install();withNativeSound(r);r.context.v17ActivateSlide(r.slides[0]);let frame=r.frame(r.slides[0]);
 r.message(frame,'onPlayerReady');assert(frame.messages.some(m=>m.data.type==='unMute'));
 const created=r.created.length;
 r.message(frame,'onPlayerError',{errorCode:1001});r.tick(20000);
 assert.equal(r.slides[0].dataset.active,'1');assert.equal(r.created.length,created);assert.equal(r.scrolls.length,0);
 assert(!r.button(r.slides[0],'Rester ici'));assert(!r.status(r.slides[0]).querySelector('p').textContent.includes('Passage'));
 r.button(r.slides[0],'Vidéo suivante').onclick({stopPropagation(){}});
 assert.equal(r.slides[1].dataset.active,'1');assert.equal(r.document.querySelectorAll('iframe').length,3);
});

function recoverySetup(soundPreference){
 const r=navigationSetup(soundPreference);
 const stop=r.install();
 return {...r,stop};
}
const preload = require('../ui/tiktok-preload.js');
test('vertical swipes on the video advance one item and preserve mute; sideways drags do nothing',()=>{
 const r=recoverySetup('1'),active=r.slides[2];r.context.v17ActivateSlide(active);
 const start=html.indexOf("const root=document.getElementById('vfeedScroller');let startX");
 const end=html.indexOf('\n})();',start);assert(start>0&&end>start);
 r.root.querySelector=()=>r.slides.find(slide=>slide.dataset.active==='1');
 r.root.getBoundingClientRect=()=>({left:0,right:390,top:0,bottom:844});
 r.root.contains=slide=>r.slides.includes(slide);r.document.elementFromPoint=()=>active;
 vm.runInContext(html.slice(start,end),r.context);
 const target=new Element('button');target.className='oneTapPlayback';
 const swipe=(dx,dy,scroll=0)=>{
  r.root.scrollTop=0;
  r.root.handlers.touchstart({target,touches:[{clientX:180,clientY:400}]});
  r.root.scrollTop=scroll;
  r.root.handlers.touchend({target,touches:[],changedTouches:[{clientX:180+dx,clientY:400+dy}]});
 };
 swipe(120,-35);assert.equal(active.dataset.active,'1');assert.equal(r.scrolls.length,0);
 swipe(2,-110,84);assert.equal(active.dataset.active,'1');assert.equal(r.scrolls.length,0,'native snap finishes without a second scroll request');
 r.root.clientHeight=800;active.offsetTop=140;
 swipe(2,-490,300);assert.equal(r.slides[3].dataset.active,'1');assert.equal(r.scrolls.length,1,'a full second swipe completes the interrupted snap');
 r.context.v17ActivateSlide(active);active.offsetTop=0;
 swipe(6,-90);assert.equal(r.slides[3].dataset.active,'1');assert.equal(r.scrolls.length,2);
 assert.equal(r.storage.get('one_tiktok_sound_v4'),'1');
 assert.equal(new URL(r.frame(r.slides[3]).src).searchParams.get('muted'),'1');
});
test('ten swipes through sixty videos reset only the ten readers outside the sliding window',()=>{
 const r=setup(60),restored=[];
 const restore=r.context.v17RestoreSlide;
 r.context.v17RestoreSlide=slide=>{restored.push(slide);restore(slide);};
 r.context.v17ActivateSlide(r.slides[1]);
 for(let i=2;i<12;i++)r.context.v17StepSlide(r.slides[i-1],1);
 assert.deepEqual(restored,r.slides.slice(0,10));
 assert.equal(r.document.querySelectorAll('iframe').length,4);
});
test('progress keeps one visual deadline, and a later stall can still recover in place',()=>{
 const r=setup(),slide=r.slides[0];
 r.context.v17ActivateSlide(slide);const frame=r.frame(slide);
 r.message(frame,'onPlayerReady');r.playing(frame);const timer=slide._ttVisualTimer;
 let reveals=0;const reveal=r.context.v121RevealTikTokFrame;
 r.context.v121RevealTikTokFrame=s=>{reveals++;reveal(s);};
 for(let i=1;i<=60;i++){r.tick(100);r.message(frame,'onCurrentTime',{currentTime:.5+i*.1});}
 assert.equal(slide._ttVisualTimer,timer);assert.equal(reveals,0);
 r.tick(9000);assert.equal(r.status(slide),null);
 r.tick(6001);assert(r.button(slide,'Réessayer'));
 r.message(frame,'onCurrentTime',{currentTime:6.6});
 assert.equal(reveals,1);assert.equal(r.status(slide),null);assert.equal(r.frame(slide),frame);
});
function unresponsivePreview(){
 const r=recoverySetup('0');r.warming=preload.install(r.context);
 const [active,next,second]=r.slides;r.context.v17ActivateSlide(active);
 const original=r.frame(next);original.onload();
 return {r,active,next,second,original};
}
test('an inert next preview decodes muted, parks, then resumes the same reader on swipe',()=>{
 const {r,active,next,second,original}=unresponsivePreview();
 r.context.navigator={userActivation:{isActive:true}};r.context.v17BeginTikTokAudio();
 r.playing(r.frame(active));const warm=r.frame(next);
 assert.notEqual(warm,original);assert.equal(original.isConnected,false);
 assert.equal(new URL(warm.src).searchParams.get('autoplay'),'1');
 assert.equal(new URL(warm.src).searchParams.get('muted'),'1');
 assert.equal(new URL(r.frame(second).src).searchParams.get('autoplay'),'0');
 warm.onload();r.message(warm,'onPlayerReady');r.message(warm,'onPlayerReady');
 assert.equal(warm.messages.filter(m=>m.data.type==='play').length,1);
 assert(!warm.messages.some(m=>['unMute','pause'].includes(m.data.type)));
 r.message(warm,'onCurrentTime',{currentTime:.14});assert.equal(warm.dataset.oneWarm,'1');
 assert.equal(warm.messages.at(-1).data.type,'pause');
 r.context.v17StepSlide(active,1);assert.equal(r.frame(next),warm);
 assert.deepEqual(warm.messages.slice(-2).map(m=>m.data.type),['unMute','play']);
 r.playing(warm);r.tick(4500);assert.equal(r.frame(next),warm);r.warming.stop();
});
test('a stalled muted upgrade times out once and the next swipe can cold-start normally',()=>{
 const {r,active,next}=unresponsivePreview();r.playing(r.frame(active));
 const upgraded=r.frame(next);r.tick(4000);assert(upgraded.isConnected);r.tick(8000);assert(!upgraded.isConnected);
 r.context.v120PrewarmAround(active);const passive=r.frame(next);passive.onload();
 r.playing(r.frame(active));assert.equal(r.frame(next),passive);
 r.context.v17StepSlide(active,1);assert.notEqual(r.frame(next),passive);
 assert.equal(new URL(r.frame(next).src).searchParams.get('autoplay'),'1');r.warming.stop();
});
test('two quick swipes reuse the playable second neighbour without waiting for the middle player to answer',()=>{
 for(const firstPlaying of [false,true]){
  const r=recoverySetup();r.context.ONETikTokPreload=preload.install(r.context);
  const [a,b,c]=r.slides;r.context.v17ActivateSlide(a);
  assert.equal(r.frame(c),null);
  const middle=r.frame(b);
  if(firstPlaying){
   r.message(middle,'onPlayerReady');r.message(middle,'onCurrentTime',{currentTime:.1});r.playing(r.frame(a));
   assert.equal(r.frame(c).dataset.oneWarming,'1');
  }else assert.equal(r.frame(c),null);
  const before=r.frame(c);r.context.v17StepSlide(a,1);const third=r.frame(c);
  if(firstPlaying)assert.equal(third,before);else assert(third);
  assert.equal(b.dataset.ttTimeAdvanced,'0');assert.equal(new URL(third.src).searchParams.get('autoplay'),'1');
  r.context.v17StepSlide(b,1);assert.equal(r.frame(c),third);
  r.message(third,'onPlayerReady');assert(third.messages.some(m=>m.data.type==='play'));
  assert.equal(third.srcWrites,1);r.context.ONETikTokPreload.stop();
 }
});
test('a responsive neighbour that is still buffering at its deadline parks for the swipe',()=>{
 const {r,active,next}=unresponsivePreview();r.playing(r.frame(active));const f=r.frame(next);
 f.onload();r.message(f,'onPlayerReady');r.tick(4000);
 assert.equal(r.frame(next),f);assert.equal(f.messages.at(-1).data.type,'pause');
 r.context.v17StepSlide(active,1);assert.equal(r.frame(next),f);assert.equal(f.messages.at(-1).data.type,'play');
 r.warming.stop();
});
test('fast swipes, a hidden tab, and data saver keep speculative playback bounded',()=>{
 for(const mode of ['swipe','hidden','saveData']){
  const {r,active,next,original}=unresponsivePreview();
  r.context.navigator={connection:{saveData:mode==='saveData'}};r.playing(r.frame(active));
  const warm=r.frame(next);
  if(mode==='saveData')assert.equal(warm,original);
  if(mode==='hidden'){r.document.hidden=true;r.document.handlers.visibilitychange();assert(!warm.isConnected);}
  if(mode==='swipe'){
   r.context.v17StepSlide(active,1);assert.equal(r.frame(next),warm);
   warm.onload();r.message(warm,'onPlayerReady');r.playing(warm);const count=warm.messages.length;
   r.tick(5000);assert.equal(r.frame(next),warm);assert(!warm.messages.slice(count).some(m=>m.data.type==='pause'));
  }
  r.warming.stop();
 }
});
test('twenty-one forward transitions use one reader per clip and resume without a manual tap',()=>{
 const r=navigationSetup('1',22);r.install();r.context.ONETikTokPreload=preload.install(r.context);
 r.context.v17ActivateSlide(r.slides[0]);
 for(const [i,slide] of r.slides.entries()){
  const f=r.frame(slide);
  if(i)r.context.v17StepSlide(r.slides[i-1],1);
  assert.equal(r.frame(slide),f);r.message(f,'onPlayerReady');r.playing(f);
  assert(f.messages.some(m=>m.data.type==='play'));assert.equal(slide.dataset.ttVisualReady,'1');
  const next=r.frame(r.slides[i+1]||slide);
  if(i+1<r.slides.length){r.message(next,'onPlayerReady');r.message(next,'onCurrentTime',{currentTime:.1});}
  assert(r.document.querySelectorAll('iframe').length<=4);
 }
 assert.equal(r.created.length,r.slides.length);r.context.ONETikTokPreload.stop();
});
test('first forward swipe retains the original muted autoplay request even before either API is ready',()=>{
 const r=recoverySetup();r.context.ONETikTokPreload=preload.install(r.context);
 const [current,next,second]=r.slides;r.context.v17ActivateSlide(current);
 const f=r.frame(next);
 assert.equal(new URL(f.src).searchParams.get('autoplay'),'1');assert.equal(new URL(f.src).searchParams.get('muted'),'1');
 assert.equal(r.frame(second),null);
 assert.equal(f.dataset.oneWarming,'1');assert.equal(current.dataset.ttTimeAdvanced,'0');
 r.context.v17StepSlide(current,1);r.message(f,'onPlayerReady');r.tick(4100);
 assert.equal(r.frame(next),f);assert.equal(f.srcWrites,1);
 assert(f.messages.some(m=>m.data.type==='play'));assert(!f.messages.some(m=>m.data.type==='pause'));
 r.context.ONETikTokPreload.stop();
});
test('a swipe toward the ready neighbour keeps the second document request in flight',()=>{
 const r=recoverySetup();r.context.ONETikTokPreload=preload.install(r.context);
 const [s,next,second]=r.slides;r.context.v17ActivateSlide(s);r.playing(r.frame(s));
 const f=r.frame(next);r.message(f,'onPlayerReady');r.message(f,'onCurrentTime',{currentTime:.2});
 const pending=r.frame(second);assert(pending);assert.notEqual(pending.dataset.oneReady,'1');
 r.root.handlers.touchstart({touches:[{clientX:0,clientY:160}]});
 r.root.handlers.touchmove({touches:[{clientX:0,clientY:130}]});
 assert.equal(r.frame(second),pending);r.context.v17StepSlide(s,1);
 r.message(pending,'onPlayerReady');r.playing(f);r.message(pending,'onCurrentTime',{currentTime:.2});
 assert.equal(pending.dataset.oneWarm,'1');assert.equal(r.frame(second),pending);
 r.context.ONETikTokPreload.stop();
});
test('data saver leaves the next autoplay disabled from its first request',()=>{
 const r=recoverySetup();r.context.navigator={connection:{saveData:true}};
 r.context.ONETikTokPreload=preload.install(r.context);r.context.v17ActivateSlide(r.slides[0]);
 const f=r.frame(r.slides[1]);r.message(f,'onPlayerReady');r.playing(r.frame(r.slides[0]));
 assert.equal(new URL(f.src).searchParams.get('autoplay'),'0');assert(!f.messages.some(m=>m.data.type==='play'));
 r.context.ONETikTokPreload.stop();
});
function preloadSetup(){
 const r=recoverySetup();r.warming=preload.install(r.context);r.context.v17ActivateSlide(r.slides[2]);
 for(const i of [1,3,4])r.message(r.frame(r.slides[i]),'onPlayerReady');
 return r;
}
test('the next video decodes immediately while the other neighbours wait for visible progress',()=>{
 const r=preloadSetup(),a=r.frame(r.slides[2]),next=r.frame(r.slides[3]),second=r.frame(r.slides[4]),previous=r.frame(r.slides[1]);
 r.message(a,'onPlayerReady');r.message(a,'onStateChange',1);
 assert.equal(next.dataset.oneWarming,'1');
 assert(![second,previous].some(f=>f.messages.some(m=>m.data.type==='play')));
 r.playing(a);assert.equal(next.dataset.oneWarming,'1');
 assert(!second.messages.some(m=>m.data.type==='play'));assert(!previous.messages.some(m=>m.data.type==='play'));
 r.message(next,'onStateChange',1);assert.equal(next.messages.at(-1).data.type,'mute');
 r.message(next,'onCurrentTime',{currentTime:.1});
 assert.equal(next.dataset.oneWarm,'1');assert.equal(next.dataset.oneWarming,undefined);
 assert.deepEqual(next.messages.slice(-2).map(m=>m.data.type),['mute','pause']);assert.equal(second.dataset.oneWarming,'1');
 r.message(second,'onCurrentTime',{currentTime:.1});assert.equal(previous.dataset.oneWarming,'1');
 r.message(previous,'onCurrentTime',{currentTime:.1});
 for(const f of [next,second,previous]){assert.equal(f.messages.filter(m=>m.data.type==='play').length,1);assert(!f.messages.some(m=>m.data.type==='unMute'));assert.equal(f.closest('.vslide').dataset.ttTimeAdvanced,undefined);}
 assert.equal(r.created.length,4);r.warming.stop();
});
test('an incoming picture moves in silence during a swipe and parks if the gesture reverses or stalls',()=>{
 const r=preloadSetup(),current=r.slides[2],next=r.frame(r.slides[3]);
 r.root.getBoundingClientRect=()=>({top:0});current.getBoundingClientRect=()=>({top:-r.root.scrollTop,height:800});
 const scroll=top=>{r.root.scrollTop=top;r.root.handlers.scroll();};
 r.playing(r.frame(current));r.message(next,'onCurrentTime',{currentTime:.1});
 assert.equal(next.style.opacity,'1');assert.equal(next.style.pointerEvents,'none');
 const playCount=()=>next.messages.filter(m=>m.data.type==='play').length;
 scroll(30);assert.equal(playCount(),2);assert.equal(next.dataset.oneWarming,'1');
 r.message(next,'onCurrentTime',{currentTime:.25});assert.equal(next.dataset.oneWarming,'1');
 scroll(10);assert.equal(next.messages.at(-1).data.type,'pause');assert.equal(current.dataset.active,'1');
 scroll(50);r.tick(650);assert.equal(next.messages.at(-1).data.type,'pause');
 scroll(70);assert.equal(playCount(),4);assert(!next.messages.some(m=>m.data.type==='unMute'));
 scroll(0);r.context.navigator={connection:{saveData:true}};scroll(50);assert.equal(playCount(),4);
 r.warming.stop();
});
test('touch direction resumes a parked picture before the first scroll; continued scrolling renews its idle deadline',()=>{
 const r=preloadSetup(),current=r.slides[2],next=r.frame(r.slides[3]);
 r.root.getBoundingClientRect=()=>({top:0});current.getBoundingClientRect=()=>({top:-r.root.scrollTop,height:800});
 r.message(next,'onCurrentTime',{currentTime:.2});
 const touch=(x,y)=>({touches:[{clientX:x,clientY:y}]});
 r.root.handlers.touchstart(touch(80,450));r.root.handlers.touchmove(touch(75,449));
 assert.equal(next.messages.at(-1).data.type,'pause');
 r.root.handlers.touchmove(touch(80,440));assert.equal(next.messages.at(-1).data.type,'play');
 for(const top of [20,90,260]){
  r.tick(450);r.root.scrollTop=top;r.root.handlers.scroll();assert.equal(next.dataset.oneWarming,'1');
 }
 r.tick(650);assert.equal(next.messages.at(-1).data.type,'pause');
 r.warming.stop();
});
test('a late-ready neighbour starts during the same gesture, and a cancelled gesture leaves it parked',()=>{
 for(const cancelled of [true,false]){
  const r=recoverySetup();r.warming=preload.install(r.context);const [s,next]=r.slides;
  r.context.v17ActivateSlide(s);const f=r.frame(next);
  r.root.handlers.touchstart({touches:[{clientX:0,clientY:160}]});
  r.root.handlers.touchmove({touches:[{clientX:0,clientY:140}]});
  if(cancelled)r.root.handlers.touchcancel();
  r.message(f,'onPlayerReady');r.message(f,'onCurrentTime',{currentTime:.12});
  assert.equal(f.dataset.oneWarming,cancelled?undefined:'1');
  r.warming.stop();
 }
});
test('a promoted picture reporting playing with a stalled clock gets one retry while real motion, pause and buffering are respected',()=>{
 for(const state of ['stalled','moving','paused','buffering','away']){
  const r=preloadSetup(),s=r.slides[3],f=r.frame(s);
  r.message(f,'onCurrentTime',{currentTime:.1});r.context.v17ActivateSlide(s);
  r.message(f,'onStateChange',1);const count=()=>f.messages.filter(m=>m.data.type==='play').length,before=count();
  if(state==='moving')r.playing(f);
  if(state==='paused'){s.dataset.oneUserPaused='1';r.message(f,'onStateChange',2);}
  if(state==='buffering')r.message(f,'onStateChange',3);
  if(state==='away')r.context.v17ActivateSlide(r.slides[4]);
  r.tick(520);r.tick(520);assert.equal(count(),before+(state==='stalled'?1:0));
  r.warming.stop();
 }
});
test('a cold player at zero retries once, retaining audio and exposing retry if it still stalls',()=>{
 for(const state of ['playing','buffering','metadata']){
  const r=recoverySetup('0');r.context.ONETikTokPreload=preload.install(r.context);
  r.context.v17BeginTikTokAudio();const s=r.slides[0];r.context.v17ActivateSlide(s);
  const f=r.frame(s);r.message(f,'onPlayerReady');const count=()=>f.messages.filter(m=>m.data.type==='play').length;
  if(state!=='metadata')r.message(f,'onStateChange',state==='playing'?1:3);
  const delay=state==='playing'?500:3500;
  for(let i=0;i<5;i++){r.message(f,'onCurrentTime',{currentTime:0,duration:82});r.tick(delay/5);}
  assert.equal(count(),2,state);assert(!f.messages.some(m=>m.data.type==='mute'));assert.equal(r.frame(s),f);
  r.tick(4500);
  if(state==='playing')assert(r.button(s,'Réessayer'));
  else{assert.notEqual(r.frame(s),f);assert.equal(new URL(r.frame(s).src).searchParams.get('muted'),'0');}
  r.tick(16000);assert(r.button(s,'Réessayer'));assert.equal(count(),2);
  r.context.ONETikTokPreload.stop();
 }
});
test('an unresponsive foreground document restarts once, preserving the neighbour, choice and original deadline',()=>{
 for(const pref of ['0','1']){
  const r=setup(3,pref),[s,next]=r.slides;r.context.v17ActivateSlide(s);
  const old=r.frame(s),neighbour=r.frame(next);r.tick(3000);r.tick(3500);
  const fresh=r.frame(s);assert.notEqual(fresh,old);assert.equal(r.frame(next),neighbour);
  assert.equal(new URL(fresh.src).searchParams.get('muted'),pref);assert(new URL(fresh.src).searchParams.has('one_retry'));
  r.message(old,'onPlayerReady');r.tick(3000);r.tick(5499);assert.equal(r.status(s),null);
  r.tick(1);assert.equal(r.frame(s),fresh);assert(r.button(s,'Réessayer'));
 }
});
test('a startup restart leaves hidden, departed, offline, paused and responsive players alone',()=>{
 for(const mode of ['progress','hidden','departed','offline','pause','native','positive time']){
  const r=setup(),s=r.slides[0];r.context.v17ActivateSlide(s);const f=r.frame(s);
  if(mode==='progress')r.playing(f);
  if(mode==='hidden')r.document.hidden=true;
  if(mode==='departed')r.context.v17ActivateSlide(r.slides[1]);
  if(mode==='offline')r.context.navigator={onLine:false};
  if(mode==='pause')s.dataset.oneUserPaused='1';
  if(mode==='native')r.context.v17ShowTikTokControls(s);
  if(mode==='positive time')r.message(f,'onCurrentTime',{currentTime:.15});
  r.tick(3000);r.tick(3500);assert.equal(r.frame(s),f,mode);
 }
});
test('a reader that arrives after the slow panel can still recover when it reports buffering at zero',()=>{
 const r=preloadSetup(),s=r.slides[2],f=r.frame(s);
 r.tick(15001);assert.equal(r.status(s).dataset.reason,'slow');r.message(f,'onPlayerReady');
 r.message(f,'onStateChange',3);const count=f.messages.filter(m=>m.data.type==='play').length;
 r.tick(3500);assert.equal(f.messages.filter(m=>m.data.type==='play').length,count+1);
 r.playing(f);assert.equal(s.dataset.ttTimeAdvanced,'1');assert.equal(r.status(s),null);r.warming.stop();
});
test('zero-clock recovery leaves paused, hidden, departed, progressing and failed readers alone',()=>{
 for(const cause of ['pause','hidden','away','progress','error']){
  const r=preloadSetup(),s=r.slides[2],f=r.frame(s);r.message(f,'onPlayerReady');r.message(f,'onStateChange',3);
  if(cause==='pause'){s.dataset.oneUserPaused='1';r.message(f,'onStateChange',2);}
  if(cause==='hidden')r.document.hidden=true;
  if(cause==='away')r.context.v17StepSlide(s,1);
  if(cause==='progress')r.playing(f);
  if(cause==='error')r.message(f,'onPlayerError',{errorCode:3001});
  const cmds=f.messages.length;r.tick(3500);r.tick(4500);
  assert(!f.messages.slice(cmds).some(m=>m.data.type==='play'),cause);r.warming.stop();
 }
});
test('interrupting the second warmup for a gesture does not strand the next ready reader',()=>{
 const r=preloadSetup(),current=r.slides[2],next=r.frame(r.slides[3]),second=r.frame(r.slides[4]);
 r.playing(r.frame(current));r.message(next,'onCurrentTime',{currentTime:.1});
 assert.equal(second.dataset.oneWarming,'1');
 r.root.handlers.touchstart({touches:[{clientX:30,clientY:300}]});
 r.root.handlers.touchmove({touches:[{clientX:30,clientY:240}]});
 assert.equal(second.messages.at(-1).data.type,'pause');
 r.context.v17StepSlide(current,1);r.playing(next);
 assert.equal(second.dataset.oneWarming,'1');assert.equal(second.messages.at(-1).data.type,'play');
 r.message(second,'onCurrentTime',{currentTime:.1});assert.equal(second.dataset.oneWarm,'1');
 r.warming.stop();
});
test('a quick swipe can start a ready neighbour even while the foreground video is still loading',()=>{
 const r=preloadSetup(),current=r.slides[2],next=r.frame(r.slides[3]);
 r.root.getBoundingClientRect=()=>({top:0});current.getBoundingClientRect=()=>({top:-40,height:800});
 r.root.scrollTop=40;r.root.handlers.scroll();r.message(next,'onCurrentTime',{currentTime:.1});
 assert.equal(next.dataset.oneWarming,'1');assert.equal(next.style.opacity,'1');
 r.context.v17StepSlide(current,1);const count=next.messages.length;r.tick(700);
 assert.equal(r.frame(r.slides[3]),next);assert(!next.messages.slice(count).some(m=>m.data.type==='pause'));
 r.warming.stop();
});
test('warmup deadlines stop a silent player without retrying or creating more iframes',()=>{
 const r=preloadSetup();r.playing(r.frame(r.slides[2]));
 for(const i of [3,4,1]){const f=r.frame(r.slides[i]);assert.equal(f.dataset.oneWarming,'1');r.tick(1200);assert.deepEqual(f.messages.slice(-2).map(m=>m.data.type),['mute','pause']);assert.equal(f.dataset.oneWarming,undefined);}
 r.tick(1200);assert.equal(r.created.length,4);
 for(const i of [1,3,4])assert.equal(r.frame(r.slides[i]).messages.filter(m=>m.data.type==='play').length,1);
 r.warming.stop();
});
test('swiping promotes the warmed iframe without a delayed pause or URL reload',()=>{
 const r=preloadSetup();r.playing(r.frame(r.slides[2]));const next=r.frame(r.slides[3]);
 r.context.v17StepSlide(r.slides[2],1);assert.equal(r.frame(r.slides[3]),next);
 const before=next.messages.length;r.tick(1200);
 assert(!next.messages.slice(before).some(m=>m.data.type==='pause'));assert.equal(next.srcWrites,1);assert.equal(next.dataset.oneWarming,undefined);
 r.warming.stop();
});
test('foreign messages cannot finish warmup and hiding the feed cancels it',()=>{
 const r=preloadSetup();r.playing(r.frame(r.slides[2]));const next=r.frame(r.slides[3]);
 r.message(next,'onCurrentTime',{currentTime:1},'https://foreign.test');assert.equal(next.dataset.oneWarming,'1');
 r.document.hidden=true;r.document.handlers.visibilitychange();assert.equal(next.dataset.oneWarming,undefined);
 assert.deepEqual(next.messages.slice(-2).map(m=>m.data.type),['mute','pause']);r.tick(5000);
 assert(!r.frame(r.slides[4]).messages.some(m=>m.data.type==='play'));r.warming.stop();
});
test('active authentication failure stops warmup and never becomes a catalogue withdrawal',()=>{
 const r=preloadSetup(),s=r.slides[2],a=r.frame(s);r.playing(a);const next=r.frame(r.slides[3]);
 r.message(a,'onPlayerError',{errorCode:3001,errorType:'PLAYBACK_ERROR'});r.tick(1200);
 assert.equal(next.isConnected,false);assert.equal(next.dataset.oneWarming,undefined);
 assert.equal(r.document.querySelectorAll('iframe').length,1);assert.equal(r.context.v17TikTokIsUnavailable(r.items.get(s.dataset.id)),false);
 assert.equal(s.dataset.active,'1');r.warming.stop();
});
test('a lone startup abort resumes the same clip and refreshes the document at most once',()=>{
 for(const pref of ['0','1']){
  const r=recoverySetup(pref),s=r.slides[0];r.context.v17ActivateSlide(s);
  const old=r.frame(s),next=r.frame(r.slides[1]);r.message(old,'onError',1);
  r.tick(449);assert.equal(r.frame(r.slides[1]),next);
  r.tick(1);assert.equal(r.frame(s),old);assert.equal(old.messages.at(-1).data.type,'play');
  r.tick(2500);const fresh=r.frame(s),url=new URL(fresh.src);assert.notEqual(fresh,old);
  assert.equal(url.pathname,new URL(old.src).pathname);assert(url.searchParams.has('one_retry'));
  assert.equal(url.searchParams.get('muted'),pref);r.message(fresh,'onError',1);r.tick(450);
  assert.equal(r.frame(s),fresh);assert(r.button(s,'Réessayer'));assert.equal(r.scrolls.length,0);
 }
});
test('a network retry retains only a parked, decoded neighbour for the following swipe',()=>{
 const r=preloadSetup(),s=r.slides[2],f=r.frame(s),next=r.frame(r.slides[3]);
 r.playing(f);r.message(next,'onPlayerReady');r.message(next,'onCurrentTime',{currentTime:.15});
 assert.equal(next.dataset.oneWarm,'1');assert.notEqual(next.dataset.oneWarming,'1');
 const plays=next.messages.filter(m=>m.data.type==='play').length;
 r.message(f,'onPlayerError',{errorCode:3001});r.context.v120PrewarmAround(s);
 assert.equal(r.frame(r.slides[3]),next);assert.equal(r.frame(r.slides[4]),null);
 assert.equal(next.messages.filter(m=>m.data.type==='play').length,plays);
 r.context.v17StepSlide(s,1);assert.equal(r.frame(r.slides[3]),next);assert.equal(next.srcWrites,1);
 r.warming.stop();
});
test('phone replay: legacy abort then INVALID_VIDEO keeps the next ready players through rapid swipes',()=>{
 const r=recoverySetup();r.context.v17ActivateSlide(r.slides[0]);const bad=r.frame(r.slides[0]),next=r.frame(r.slides[1]),second=r.frame(r.slides[2]);
 r.message(next,'onPlayerReady');r.message(second,'onPlayerReady');
 r.message(bad,'onError',1);assert.equal(r.frame(r.slides[1]),next);assert.equal(r.frame(r.slides[2]),second);
 r.tick(2);r.message(bad,'onPlayerError',{errorCode:1001,errorType:'INVALID_VIDEO'});
 assert.equal(r.frame(r.slides[0]),null);assert.equal(r.frame(r.slides[1]),next);assert.equal(r.frame(r.slides[2]),second);
 assert.equal(r.scrolls.length,0);assert.equal(r.created.length,3);
 r.context.v17StepSlide(r.slides[0],1);assert.equal(r.frame(r.slides[1]),next);
 assert.deepEqual(next.messages.slice(-2).map(m=>m.data.type),['unMute','play']);
 // Swipe again before two seconds of viewing: preloading still works.
 r.context.v17StepSlide(r.slides[1],1);assert.equal(r.frame(r.slides[2]),second);
 assert.equal(second.srcWrites,1);assert.equal(r.document.querySelectorAll('iframe').length,4);
 assert.deepEqual(second.messages.slice(-2).map(m=>m.data.type),['unMute','play']);
});
test('the first activation starts one active player with paused two-ahead and one-behind preloads',()=>{
 const r=recoverySetup();r.context.v17ActivateSlide(r.slides[2]);
 const f=r.frame(r.slides[2]);assert.equal(new URL(f.src).searchParams.get('autoplay'),'1');
 assert.equal(new URL(f.src).searchParams.get('muted'),'0');assert.equal(f.srcWrites,1);
 assert.equal(r.document.querySelectorAll('iframe').length,4);assert.equal(r.created.length,4);
 for(const i of [1,3,4]){const bg=r.frame(r.slides[i]);assert(bg);assert.equal(new URL(bg.src).searchParams.get('autoplay'),'0');assert.equal(new URL(bg.src).searchParams.get('muted'),'1');r.message(bg,'onPlayerReady');assert.deepEqual(bg.messages.map(m=>m.data.type),['mute','pause']);}
 r.message(f,'onPlayerReady');r.message(f,'onPlayerReady');assert.deepEqual(f.messages.map(m=>m.data.type),['unMute','play']);
});
test('a playback failure releases background frames without reloading or leaving the active one',()=>{
 const r=recoverySetup();const s=r.slides[2];r.context.v17ActivateSlide(s);const f=r.frame(s),created=r.created.length;
 r.message(f,'onPlayerError',{errorCode:3001,errorType:'PLAYBACK_ERROR'});
 assert.equal(r.document.querySelectorAll('iframe').length,1);assert.equal(r.frame(s),f);assert.equal(r.created.length,created);
 r.context.v120PrewarmAround(s);r.context.v124PreloadTikTokSlide(r.slides[3]);
 assert.equal(r.document.querySelectorAll('iframe').length,1);assert.equal(r.created.length,created);
 r.context.v17StepSlide(s,1);assert.equal(r.slides[3].dataset.active,'1');
 assert.equal(r.frame(s),null);assert(r.frame(r.slides[4]));
});
function exhaustStartupRetry(r,s,f){
 r.message(f,'onPlayerError',{errorCode:3001});r.tick(2500);const fresh=r.frame(s);
 assert.notEqual(fresh,f);assert.equal(r.status(s),null);
 r.message(fresh,'onPlayerError',{errorCode:3001});return fresh;
}
test('explicit retry creates one active frame and requests sound then playback only once',()=>{
 const r=recoverySetup();const s=r.slides[2];r.context.v17ActivateSlide(s);let f=r.frame(s);
 exhaustStartupRetry(r,s,f);const button=r.button(s,'Réessayer');assert(button);
 const click=()=>button.onclick({stopPropagation(){}});const before=r.created.length;click();f=r.frame(s);
 assert.equal(r.created.length,before+1);assert.equal(r.document.querySelectorAll('iframe').length,1);
 assert.equal(new URL(f.src).searchParams.get('autoplay'),'1');r.message(f,'onPlayerReady');r.message(f,'onPlayerReady');
 assert.deepEqual(f.messages.map(m=>m.data.type),['unMute','play']);click();assert.equal(r.created.length,before+1);
});
test('visible active time progression restores preloading without waiting for telemetry or two seconds',()=>{
 const r=recoverySetup();const s=r.slides[2];r.context.v17ActivateSlide(s);const f=r.frame(s);
 r.message(f,'onPlayerError',{errorCode:3001});r.message(f,'onStateChange',1);
 r.message(f,'onCurrentTime',{currentTime:0});r.message(f,'onCurrentTime',{currentTime:0});assert.equal(r.document.querySelectorAll('iframe').length,1);
 r.message(f,'onCurrentTime',{currentTime:.5},'https://foreign.test');assert.equal(r.document.querySelectorAll('iframe').length,1);
 r.document.hidden=true;r.message(f,'onCurrentTime',{currentTime:.5});assert.equal(r.document.querySelectorAll('iframe').length,1);
 r.document.hidden=false;s.dataset.oneUserPaused='1';r.message(f,'onCurrentTime',{currentTime:1});assert.equal(r.document.querySelectorAll('iframe').length,1);
 s.dataset.oneUserPaused='0';r.message(f,'onCurrentTime',{currentTime:1});assert.equal(r.document.querySelectorAll('iframe').length,1);
 r.message(f,'onCurrentTime',{currentTime:1.5});
 r.context.v120PrewarmAround(s);r.context.v124PreloadTikTokSlide(r.slides[3]);
 assert.equal(r.document.querySelectorAll('iframe').length,4);assert.equal(r.created.length,7);assert.equal(r.frame(s),f);
 for(const i of [1,3,4])assert(r.frame(r.slides[i]));
 r.tick(20000);assert.equal(r.document.querySelectorAll('iframe').length,1);assert.equal(r.frame(s),f);
});
test('repeated server or playback errors after genuine progress keep the position and surface retry',()=>{
 for(const code of [2001,3001]){
  const r=recoverySetup();const s=r.slides[2];r.context.v17ActivateSlide(s);const f=r.frame(s),created=r.created.length;
  r.playing(f);const start=f.messages.length;
  for(let i=0;i<6;i++){r.message(f,'onPlayerError',{errorCode:code});r.tick(400);}
  assert.equal(r.status(s),null);r.tick(100);assert(r.button(s,'Réessayer'));
  assert.equal(f.messages.slice(start).filter(m=>m.data.type==='play').length,1);
  assert.equal(r.created.length,created);assert.equal(r.frame(s),f);assert.equal(s.dataset.active,'1');
  assert.equal(r.context.v17TikTokIsUnavailable(r.items.get(s.dataset.id)),false);
 }
});
test('confirmed progress after the transient error cancels its pending panel and replacement',()=>{
 const r=recoverySetup();const s=r.slides[2];r.context.v17ActivateSlide(s);const f=r.frame(s);
 r.message(f,'onPlayerError',{errorCode:3001});r.message(f,'onStateChange',1);
 r.message(f,'onCurrentTime',{currentTime:.2});r.message(f,'onCurrentTime',{currentTime:.5});r.tick(3000);
 assert.equal(r.frame(s),f);assert.equal(r.status(s),null);assert.equal(s.dataset.ttTimeAdvanced,'1');
});
test('swiping or pausing during an interrupted start cancels automatic replacement',()=>{
 for(const action of ['swipe','pause']){
  const r=recoverySetup();const s=r.slides[2];r.context.v17ActivateSlide(s);const f=r.frame(s);
  r.message(f,'onPlayerError',{errorCode:2001});
  if(action==='swipe')r.context.v17StepSlide(s,1);else s.dataset.oneUserPaused='1';
  const created=r.created.length;r.tick(3000);assert.equal(r.created.length,created);assert.equal(r.status(s),null);
 }
});
test('single-player retry respects a deliberately saved mute before requesting play',()=>{
 const r=recoverySetup('1'),s=r.slides[2];r.context.v17ActivateSlide(s);
 exhaustStartupRetry(r,s,r.frame(s));r.button(s,'Réessayer').onclick({stopPropagation(){}});
 const f=r.frame(s);r.message(f,'onPlayerReady');assert.deepEqual(f.messages.map(m=>m.data.type),['mute','play']);
 assert.equal(r.storage.get('one_tiktok_sound_v4'),'1');
});

test('installing after an open feed retains the bounded window and active player',()=>{
 const r=navigationSetup();r.context.v17ActivateSlide(r.slides[2]);const f=r.frame(r.slides[2]),created=r.created.length;
 assert.equal(r.document.querySelectorAll('iframe').length,4);r.install();
 assert.equal(r.document.querySelectorAll('iframe').length,4);assert.equal(r.frame(r.slides[2]),f);assert.equal(r.created.length,created);
});
test('forward and backward swipes retain only the 2+1 window and reuse the adjacent frame',()=>{
 const r=recoverySetup();let peak=0;
 for(const slide of r.slides){const media=slide.querySelector('.vslideMedia'),append=media.appendChild;
  media.appendChild=function(child){const result=append.call(this,child);peak=Math.max(peak,r.document.querySelectorAll('iframe').length);return result;};}
 let previous=2;r.context.v17ActivateSlide(r.slides[previous]);
 for(const i of [3,4,3,2,1,2]){const ready=r.frame(r.slides[i]);assert(ready);r.message(ready,'onPlayerReady');r.context.v17ActivateSlide(r.slides[i]);assert.equal(r.frame(r.slides[i]),ready);assert.equal(r.document.querySelectorAll('iframe').length,4);const expected=[i-1,i,i+1,i+2];assert.deepEqual(r.slides.map((s,n)=>r.frame(s)?n:null).filter(n=>n!==null),expected);previous=i;}
 assert.equal(peak,4);
});
test('error handling never dispatches an automatic next request even through a stale callback',()=>{
 const r=recoverySetup();const s=r.slides[2];r.context.v17ActivateSlide(s);const f=r.frame(s),created=r.created.length;
 r.message(f,'onPlayerError',{errorCode:1001});r.context.v17StepSlide(s,1,true);r.tick(20000);
 assert.equal(s.dataset.active,'1');assert.equal(r.created.length,created);assert.equal(r.scrolls.length,0);
});

test('TikTok uses standard browser sessions for active players, neighbours and explicit retry',()=>{
 const r=recoverySetup(),create=r.document.createElement,src=Object.getOwnPropertyDescriptor(Element.prototype,'src');
 r.document.createElement=tag=>{const node=create(tag);if(tag==='iframe'){
  node.credentialless=false;
  Object.defineProperty(node,'src',{get(){return src.get.call(this);},set(value){this.credentiallessAtNavigation=this.credentialless;src.set.call(this,value);}});
 }return node;};
 const s=r.slides[0];r.context.v17ActivateSlide(s);let f=r.frame(s);
 assert.equal(f.credentialless,false);assert.equal(f.credentiallessAtNavigation,false);assert.equal(f.srcWrites,1);
 assert(r.document.querySelectorAll('iframe').every(frame=>frame.credentiallessAtNavigation===false));
 exhaustStartupRetry(r,s,f);r.button(s,'Réessayer').onclick({stopPropagation(){}});f=r.frame(s);
 assert.equal(f.credentiallessAtNavigation,false);assert.equal(f.srcWrites,1);assert.equal(r.document.querySelectorAll('iframe').length,1);
 r.message(f,'onPlayerReady');assert.deepEqual(f.messages.map(m=>m.data.type),['unMute','play']);
});
test('unsupported browsers keep their normal player and other providers do not receive TikTok session isolation',()=>{
 const legacy=recoverySetup();legacy.context.v17ActivateSlide(legacy.slides[0]);assert(!('credentialless' in legacy.frame(legacy.slides[0])));
 const r=setup(),create=r.document.createElement;
 r.document.createElement=tag=>{const node=create(tag);if(tag==='iframe')node.credentialless=false;return node;};
 const s=r.slides[0];s.dataset.platform='youtube';r.items.set(s.dataset.id,{id:s.dataset.id,p:'youtube',videoId:'abcdefghijk'});
 r.context.v17ActivateSlide(s);assert.equal(r.frame(s).credentialless,false);assert.match(r.frame(s).src,/youtube-nocookie\.com/);
});
