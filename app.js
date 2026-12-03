import * as R from './remote.js';
const $=s=>document.querySelector(s),main=$('#main'),WD='일월화수목금토';
const WEATHER=['맑음','구름','흐림','비','눈','바람'],WORKS=['파종','정식','물주기','비료','방제','제초','가지치기','수확','기타'];
const pad=n=>String(n).padStart(2,'0'),ymd=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate()),parse=s=>{const[y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d)};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const newId=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,9);
const dText=s=>{const d=parse(s);return`${d.getFullYear()}년 ${d.getMonth()+1}월 ${d.getDate()}일 ${WD[d.getDay()]}요일`};
// 글에는 굵게(b)와 줄바꿈만 남긴다
const san=h=>{const doc=new DOMParser().parseFromString('<body>'+(h||''),'text/html'),w=n=>[...n.childNodes].map(c=>c.nodeType===3?esc(c.data):c.nodeType!==1||/^(SCRIPT|STYLE)$/.test(c.tagName)?'':c.tagName==='BR'?'<br>':/^(B|STRONG)$/.test(c.tagName)?`<b>${w(c)}</b>`:w(c)).join('');return w(doc.body)};
const plain=h=>new DOMParser().parseFromString((h||'').replace(/<br>/g,'\n'),'text/html').body.textContent;

// ===== 이 기기 저장(IndexedDB) =====
const db=await new Promise((ok,no)=>{const r=indexedDB.open('farm-diary',1);r.onupgradeneeded=()=>{const d=r.result;d.createObjectStore('entries',{keyPath:'id'});d.createObjectStore('photos',{keyPath:'id'}).createIndex('dirty','dirty');d.createObjectStore('kv')};r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)}).catch(()=>null);
if(!db){main.textContent='이 브라우저에서는 저장할 수 없어요. 시크릿 창이라면 일반 창에서 열어 주세요.';throw new Error('no idb')}
const tx=(st,mode,fn)=>new Promise((ok,no)=>{const t=db.transaction(st,mode),q=fn(t.objectStore(st));t.oncomplete=()=>ok(q?.result);t.onerror=t.onabort=()=>no(t.error)});
const put=(st,v,k)=>tx(st,'readwrite',s=>k===undefined?s.put(v):s.put(v,k)),get=(st,k)=>tx(st,'readonly',s=>s.get(k)),del=(st,k)=>tx(st,'readwrite',s=>s.delete(k));
const E=new Map((await tx('entries','readonly',s=>s.getAll())).map(e=>[e.id,e]));
const chan='BroadcastChannel' in window?new BroadcastChannel('farm-diary'):null;
const store=async e=>{const prev=E.get(e.id);E.set(e.id,e);try{await put('entries',e)}catch(x){if(E.get(e.id)===e)prev?E.set(e.id,prev):E.delete(e.id);throw x}chan?.postMessage(e.id)};
// 같은 기기에서 창을 두 개 열었을 때 서로 맞춘다
chan?.addEventListener('message',async m=>{const e=await get('entries',m.data);if(!e||ed?.id===e.id&&ed.changed)return;const was=E.get(e.id);E.set(e.id,e);if(ed?.id===e.id){if(was?.rev!==e.rev)openEditor(e.id)}else if(!ed)refresh()});
async function save(e){const n={...e,updated:Date.now(),rev:newId(),dirty:1};await store(n);later();return n}
const live=()=>[...E.values()].filter(e=>!e.deleted).sort((a,b)=>a.date<b.date?1:a.date>b.date?-1:b.created-a.created);
const imgs=e=>e.blocks.filter(b=>b.t==='i');
const anyDirty=()=>[...E.values()].some(e=>e.dirty);

// ===== 다른 기기와 맞추기 =====
let user=null,busy=false,again=false,timer,unsub=null,state='',linked=false,ed=null;
const setState=t=>{state=t;$('#sync').textContent=t;document.querySelectorAll('.sync2').forEach(x=>x.textContent=t)};
const waiting=()=>setState(user?'기기에 저장됨 · 연결되면 올려요':'이 기기에 저장됨');
const later=(ms=1500)=>{clearTimeout(timer);if(!user||!navigator.onLine)waiting();else if(anyDirty())setState('올리는 중…');timer=setTimeout(sync,ms)};
const accept=r=>store({...r,base:r.rev,dirty:0});
async function sync(){
  if(!user||!navigator.onLine)return waiting();
  if(busy){again=true;return}
  busy=true;const u=user.uid;let failed=false;
  try{
    for(const id of await tx('photos','readonly',s=>s.index('dirty').getAllKeys(1))){const p=await get('photos',id);if(p){await R.putPhoto(u,id,p.blob);if(await get('photos',id))await put('photos',{...p,dirty:0})}}
    for(const e of [...E.values()].filter(e=>e.dirty)){
      const{dirty,base,...body}=e,r=await R.pushEntry(u,body,base??null);
      if(r.conflict){
        if(ed?.id===e.id)await flush();
        const c0=E.get(e.id);
        // 두 기기에서 같은 글을 고쳤으면 둘 다 남긴다
        if(!c0.deleted){const c={...c0,id:newId(),title:(c0.title||'제목 없음')+' (겹친 사본)',base:null,dirty:1,rev:newId()};await store(c);
          if(ed?.id===e.id){ed.id=c.id;$('#title').value=c.title;cur='e/'+c.id;history.replaceState(null,'','#'+cur)}
          toast('다른 기기에서 고친 글과 겹쳐서 사본을 남겼어요')}
        await accept(r.conflict);again=true}
      else{const c=E.get(e.id);await store({...c,base:e.rev,dirty:c.rev===e.rev?0:1})}}
    for(const id of await get('kv','delq')||[]){await R.delPhoto(u,id);await put('kv',(await get('kv','delq')).filter(x=>x!==id),'delq')}
    setState(anyDirty()?'올리는 중…':'인터넷에 저장됨');
  }catch(x){failed=true;console.warn(x);setState(x.code==='permission-denied'?'저장 권한이 없어요 · 로그인 계정 확인':x.code==='resource-exhausted'?'오늘 무료 사용량을 다 썼어요 · 기기에는 저장됨':'기기에 저장됨 · 다시 올릴게요')}
  busy=false;const more=again||anyDirty();again=false;
  if(failed){clearTimeout(timer);timer=setTimeout(sync,30000)}else if(more)later();
  refresh();
}
// 쓰는 중이거나 검색하는 중에는 화면을 새로 그리지 않는다
const refresh=()=>{if(!ed&&!/INPUT|TEXTAREA/.test(document.activeElement?.tagName||''))route(true)};
async function pulled(list,max){
  for(const r of list){
    if(ed?.id===r.id&&ed.changed&&E.get(r.id)?.rev!==r.rev)await flush();
    const c=E.get(r.id);
    if(c&&c.rev===r.rev){if(c.base!==r.rev||c.dirty)await store({...c,base:r.rev,dirty:0})}
    else if(!c||!c.dirty){await accept(r);if(ed?.id===r.id){if(r.deleted)location.hash='home';else openEditor(r.id)}}}
  await put('kv',max,'since');refresh();if(anyDirty())later()}
let pullQ=Promise.resolve(),connecting=false;
async function onUser(u){
  unsub?.();unsub=null;linked=true;
  if(u){const own=await get('kv','owner');
    if(own&&own!==u.uid){await R.signOut();toast('이 기기의 일지는 다른 구글 계정 것이에요. 처음 쓴 계정으로 로그인해 주세요');return}
    await put('kv',u.uid,'owner')}
  user=u;
  if(u)unsub=R.listen(u.uid,Math.max(0,(await get('kv','since')||0)-60000),(l,m)=>{pullQ=pullQ.then(()=>pulled(l,m)).catch(console.warn)},x=>{console.warn(x);setState('불러오지 못했어요 · 로그인 계정 확인')});
  later(0);refresh()}
async function link(){if(!R.ready||linked||connecting)return;connecting=true;try{await R.connect(onUser)}catch(x){console.warn(x)}connecting=false}
addEventListener('online',()=>{link();later(0)});addEventListener('offline',waiting);

// ===== 사진 =====
const urls=new Map();
async function photoUrl(id){if(urls.has(id))return urls.get(id);let p=await get('photos',id);
  if(!p&&user&&navigator.onLine){const b=await R.getPhoto(user.uid,id);if(b){p={id,blob:b,dirty:0};await put('photos',p)}}
  if(!p)return null;const u=URL.createObjectURL(p.blob);urls.set(id,u);return u}
const io=new IntersectionObserver(l=>l.forEach(async x=>{if(!x.isIntersecting)return;io.unobserve(x.target);try{const u=await photoUrl(x.target.dataset.p);if(u)x.target.src=u;else x.target.alt='사진은 인터넷에 연결되면 보여요'}catch(e){x.target.alt='사진을 불러오지 못했어요'}}),{rootMargin:'400px'});
const watch=()=>main.querySelectorAll('img[data-p]:not([src])').forEach(i=>io.observe(i));
const img=b=>`<img class="ph" data-p="${esc(b.p)}" alt="${esc(b.cap||'일지 사진')}"${b.w?` width="${+b.w}" height="${+b.h}"`:''}>`;
// 휴대폰 사진을 줄여서 저장 (원본·촬영 위치 정보는 남기지 않음)
async function shrink(file){let bmp;try{bmp=await createImageBitmap(file,{imageOrientation:'from-image'})}catch(e){bmp=new Image();bmp.src=URL.createObjectURL(file);await bmp.decode()}
  const W=bmp.naturalWidth||bmp.width,H=bmp.naturalHeight||bmp.height;
  for(let side=1600,q=.82;;){const k=Math.min(1,side/Math.max(W,H)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(W*k));c.height=Math.max(1,Math.round(H*k));
    const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(bmp,0,0,c.width,c.height);
    const b=await new Promise(r=>c.toBlob(r,'image/jpeg',q));if(!b)throw new Error('blob');
    if(b.size<=300000||side<500)return{blob:b,w:c.width,h:c.height};
    if(q>.6)q-=.1;else side=Math.round(side*.8)}}

// ===== 공통 =====
let tt;
function toast(t,undo){const e=$('#toast');e.textContent=t;if(undo){const b=document.createElement('button');b.textContent='되돌리기';b.onclick=()=>{e.classList.remove('show');undo()};e.append(b)}e.classList.add('show');clearTimeout(tt);tt=setTimeout(()=>e.classList.remove('show'),undo?7000:3000)}
const tags=e=>{const l=[e.weather,e.crop,e.field,...e.works].filter(Boolean);return l.length?`<div class="tags">${l.map(x=>`<span class="tag">${esc(x)}</span>`).join('')}</div>`:''};
const text=e=>e.blocks.filter(b=>b.t!=='i').map(b=>plain(b.x)).filter(Boolean).join(' ');
const name=e=>esc(e.title||text(e).slice(0,30)||'제목 없음');
const card=(e,sm)=>{const c=imgs(e)[0];return`<a class="card${sm?' sm':''}" href="#v/${e.id}">${c?img({...c,w:0}):''}<div class="tx"><div class="dt">${dText(e.date)}</div><b>${name(e)}</b>${sm?'':`<p>${esc(text(e).slice(0,140))}</p>`}${tags(e)}</div></a>`};
const html=(h,keep)=>{const y=scrollY;main.innerHTML=h;watch();scrollTo(0,keep?y:0)};

// ===== 화면 =====
let shown=30;
function home(k){const l=live(),now=new Date(),day=d=>+new Date(now.getFullYear(),d.getMonth(),d.getDate()),near=l.filter(e=>{const d=parse(e.date);return d.getFullYear()<now.getFullYear()&&Math.abs(day(d)-day(now))<=4*864e5}).slice(0,3);
  html(`<p class="sync2">${esc(state)}</p><h1>${now.getMonth()+1}월 ${now.getDate()}일 ${WD[now.getDay()]}요일</h1>`+(near.length?'<h2>지난해 이맘때</h2>'+near.map(e=>card(e,1)).join(''):'')+(l.length?(near.length?'<h2>최근 일지</h2>':'')+l.slice(0,shown).map(e=>card(e)).join('')+(l.length>shown?'<button class="btn" data-a="more">더 보기</button>':''):'<div class="empty">아직 일지가 없어요.<br>오늘 밭에서 한 일을 적어 보세요.<br><br><a class="btn pri" href="#new">첫 일지 쓰기</a></div>'),k)}
let cy=new Date().getFullYear(),cm=new Date().getMonth(),cd=ymd(new Date());
function cal(k){const l=live(),days=new Set(l.map(e=>e.date)),first=new Date(cy,cm,1).getDay(),n=new Date(cy,cm+1,0).getDate(),t=ymd(new Date());
  let g=[...WD].map(w=>`<span>${w}</span>`).join('')+'<i></i>'.repeat(first);
  for(let d=1;d<=n;d++){const s=`${cy}-${pad(cm+1)}-${pad(d)}`;g+=`<button data-d="${s}" aria-label="${d}일${days.has(s)?' 일지 있음':''}" class="${days.has(s)?'has ':''}${s===t?'today ':''}${s===cd?'on':''}">${d}</button>`}
  html(`<div class="bar"><button class="btn" data-a="cp" aria-label="이전 달">‹</button><h1 class="sp" style="margin:0;text-align:center">${cy}년 ${cm+1}월</h1><button class="btn" data-a="cn" aria-label="다음 달">›</button></div><div class="cal">${g}</div><h2>${dText(cd)}</h2>${l.filter(e=>e.date===cd).map(e=>card(e,1)).join('')||'<p class="dt">이 날 일지가 없어요.</p>'}<a class="btn" href="#new/${cd}">이 날 일지 쓰기</a>`,k)}
const Q={q:'',work:'',crop:'',field:''};
const uniq=k=>[...new Set(live().map(e=>e[k]).filter(Boolean))];
function find(k){const ch=(n,l)=>l.length?`<h2>${{work:'작업',crop:'작물',field:'밭'}[n]}</h2><div class="chips">${l.map(x=>`<button data-q="${n}" data-x="${esc(x)}" class="${Q[n]===x?'on':''}" aria-pressed="${Q[n]===x}">${esc(x)}</button>`).join('')}</div>`:'';
  for(const n of ['crop','field'])if(Q[n]&&!uniq(n).includes(Q[n]))Q[n]='';
  html(`<h1>찾기</h1><input class="in" id="q" type="search" placeholder="제목, 내용, 작물, 밭 이름" aria-label="일지 검색" value="${esc(Q.q)}">`+ch('work',WORKS.filter(w=>w===Q.work||live().some(e=>e.works.includes(w))))+ch('crop',uniq('crop'))+ch('field',uniq('field'))+'<div id="res"></div>',k);results();if(k)scrollTo(0,scrollY)}
function results(){const q=Q.q.trim().toLowerCase(),l=live().filter(e=>(!Q.work||e.works.includes(Q.work))&&(!Q.crop||e.crop===Q.crop)&&(!Q.field||e.field===Q.field)&&(!q||[e.title,text(e),e.crop,e.field,e.weather,...e.works,...imgs(e).map(b=>b.cap)].join(' ').toLowerCase().includes(q)));
  $('#res').innerHTML=`<h2>${l.length}개</h2>`+(l.slice(0,100).map(e=>card(e,1)).join('')||'<div class="empty">맞는 일지가 없어요.</div>');watch()}
let inst=null;
addEventListener('beforeinstallprompt',e=>{e.preventDefault();inst=e;refresh()});
function more(k){const all=[...E.values()].filter(e=>!e.purged),ph=[...new Map(all.flatMap(imgs).map(b=>[b.p,b])).values()],mb=ph.reduce((s,b)=>s+(b.n||0),0)/1048576,tr=all.filter(e=>e.deleted).length;
  const s=!R.ready?'<b>이 기기에만 저장 중</b><p>인터넷 저장은 아직 설정하지 않았어요.</p>':user?`<b>${esc(user.name)}</b><p class="sync2" style="display:block">${esc(state)}</p><p></p><button class="btn" data-a="out">로그아웃</button>`:'<b>로그인하면 폰과 노트북이 같아져요</b><p>로그인 전에 쓴 일지도 함께 올라가요.</p><button class="btn pri" data-a="in">구글로 로그인</button>';
  html(`<h1>더보기</h1><div class="set">${s}</div><div class="set"><b>일지 ${live().length}개 · 사진 ${ph.length}장</b><p>사진 약 ${mb.toFixed(1)}MB${R.ready?' · 무료 공간은 약 1,000MB':''}</p></div>
  <div class="set"><b>백업</b><p>일지와 사진을 파일 하나로 저장해요. 불러와도 지금 있는 일지는 바뀌지 않아요.</p><div class="row"><button class="btn" data-a="bk">백업 파일 저장</button><button class="btn" data-a="bkin">백업 불러오기</button></div></div>
  <div class="set"><b>휴지통 ${tr}개</b><p>지운 일지는 직접 비울 때까지 남아 있어요.</p><a class="btn" href="#trash">휴지통 보기</a></div>${inst?'<button class="btn pri" data-a="inst">앱으로 설치</button>':''}`,k)}
function trash(k){const l=[...E.values()].filter(e=>e.deleted&&!e.purged);
  html('<div class="bar"><a class="btn" href="#more">뒤로</a></div><h1>휴지통</h1>'+(l.map(e=>`<div class="set"><div class="dt">${dText(e.date)}</div><b>${name(e)}</b><p></p><div class="row"><button class="btn" data-a="back" data-id="${e.id}">되살리기</button><button class="btn red" data-a="purge" data-id="${e.id}">완전히 지우기</button></div></div>`).join('')||'<div class="empty">휴지통이 비어 있어요.</div>'),k)}
const blk=(b,i)=>b.t==='i'?`<div class="blk i">${img(b)}${b.cap?`<div class="cap">${esc(b.cap)}</div>`:''}</div>`:b.t==='c'?`<div class="blk c${b.d?' done':''}"><input type="checkbox" data-ck="${i}" aria-label="${esc(plain(b.x))}"${b.d?' checked':''}><div class="rd">${san(b.x)}</div></div>`:`<div class="blk ${b.t==='h'?'h':'p'}"><div class="rd">${san(b.x)}</div></div>`;
function view(id,k){const e=E.get(id);if(!e||e.deleted){location.replace('#home');return}
  html(`<div class="bar"><button class="btn" data-a="prev">뒤로</button><span class="sp"></span><button class="btn red" data-a="del" data-id="${id}">삭제</button><a class="btn pri" href="#e/${id}">수정</a></div><div class="dt">${dText(e.date)}</div><h1>${name(e)}</h1>${tags(e)}<div style="margin-top:20px">${e.blocks.map(blk).join('')}</div>`,k)}

// ===== 글쓰기 =====
let saving=Promise.resolve(),st,from='',last=null;
const fresh=date=>({id:newId(),date:date||ymd(new Date()),title:'',weather:'',crop:'',field:'',works:[],blocks:[{t:'p',x:''}],created:Date.now(),deleted:false,base:null,dirty:0,isNew:true});
const edBlk=b=>{const d=document.createElement('div');d.className='blk '+b.t+(b.d?' done':'');
  if(b.t==='i'){d.dataset.b=JSON.stringify({p:b.p,w:b.w,h:b.h,n:b.n});d.innerHTML=img(b)+`<input class="cap" maxlength="200" placeholder="사진 설명" aria-label="사진 설명" value="${esc(b.cap)}"><div class="itool"><button data-m="-1" aria-label="위로">↑</button><button data-m="1" aria-label="아래로">↓</button><button data-m="0">빼기</button></div>`}
  else d.innerHTML=(b.t==='c'?`<input type="checkbox" aria-label="완료"${b.d?' checked':''}>`:'')+`<div contenteditable="true" role="textbox" aria-label="${{h:'소제목',c:'할 일'}[b.t]||'내용'}" data-ph="${{h:'소제목',c:'할 일'}[b.t]||''}">${san(b.x)}</div>`;
  return d};
const readBlk=d=>d.classList.contains('i')?{t:'i',...JSON.parse(d.dataset.b),cap:d.querySelector('.cap').value}:{t:d.classList.contains('h')?'h':d.classList.contains('c')?'c':'p',x:san(d.querySelector('[contenteditable]').innerHTML),...(d.classList.contains('c')?{d:d.querySelector('input').checked}:{})};
const ce=d=>d?.querySelector('[contenteditable]');
function openEditor(id,date){const e=id?E.get(id):fresh(date);if(!e||e.deleted){location.replace('#home');return}
  ed={id:e.id,draft:structuredClone(e),changed:false};last=null;document.body.classList.add('editing');
  const pick=(k,l)=>`<div class="chips" data-k="${k}">${l.map(x=>`<button type="button" data-x="${esc(x)}" class="${(k==='works'?e.works:[e[k]]).includes(x)?'on':''}">${esc(x)}</button>`).join('')}</div>`,own=k=>{const l=uniq(k).slice(0,12);return(l.length?pick(k,l):'')+`<input class="in" data-k="${k}" maxlength="40" placeholder="${k==='crop'?'예: 고추':'예: 집 앞 밭'}" value="${esc(e[k])}" aria-label="${k==='crop'?'작물':'밭'}">`};
  html(`<div class="bar"><button class="btn" data-a="done">완료</button><span class="sp"></span><span class="dt" id="es">${e.isNew?'':'저장됨'}</span></div><input id="title" maxlength="100" placeholder="제목" aria-label="제목" value="${esc(e.title)}">
  <details class="meta"${e.isNew&&innerWidth>899?' open':''}><summary id="ms"></summary><div class="f"><span>날짜</span><input class="in" type="date" data-k="date" aria-label="날짜" value="${e.date}"></div><div class="f"><span>날씨</span>${pick('weather',WEATHER)}</div><div class="f"><span>한 일</span>${pick('works',WORKS)}</div><div class="f"><span>작물</span>${own('crop')}</div><div class="f"><span>밭</span>${own('field')}</div></details>
  <div id="ed"></div><div class="tool"><button class="p" data-t="photo">사진</button><button data-t="h">소제목</button><button data-t="bold">굵게</button><button data-t="c">체크</button></div>`);
  for(const b of e.blocks.length?e.blocks:[{t:'p',x:''}])$('#ed').append(edBlk(b));
  fixEd();watch();sumMeta()}
const sumMeta=()=>{const d=ed.draft,p=parse(d.date),r=[d.weather,d.crop,d.field,...d.works].filter(Boolean);$('#ms').textContent=[`${p.getMonth()+1}월 ${p.getDate()}일`,...r.length?r:['날씨·작물·밭·한 일 고르기']].join(' · ')+' ▾'};
// 맨 끝에는 늘 글을 쓸 수 있는 칸을 둔다
function fixEd(){const b=$('#ed');if(!ce(b.lastElementChild))b.append(edBlk({t:'p',x:''}));b.querySelectorAll('.blk.p [contenteditable]').forEach(x=>x.dataset.ph=b.children.length===1?'오늘 밭에서 한 일을 적어 보세요':'')}
const touch=()=>{if(!ed)return;ed.changed=true;$('#es').textContent='쓰는 중…';clearTimeout(st);st=setTimeout(flush,800)};
function collect(){const d=ed.draft,l=[...$('#ed').children].map(readBlk);while(l.length&&l.at(-1).t==='p'&&!plain(l.at(-1).x).trim())l.pop();return{...d,title:$('#title').value.trim(),blocks:l}}
const blank=d=>!d.title&&!d.blocks.some(b=>b.t==='i'||plain(b.x).trim())&&!d.weather&&!d.crop&&!d.field&&!d.works.length;
const flush=()=>saving=saving.then(async()=>{clearTimeout(st);if(!ed||!ed.changed)return;const me=ed,d=collect();if(!E.has(me.id)&&blank(d))return;
  me.changed=false;const c=E.get(me.id);delete d.isNew;
  try{await save({...d,id:me.id,base:c?c.base:null,deleted:false});if(ed===me&&!me.changed)$('#es').textContent='저장됨'}
  catch(x){console.warn(x);me.changed=true;if(ed===me)$('#es').textContent='저장 못 함';toast('저장하지 못했어요. 기기 저장공간을 확인해 주세요')}});
async function leave(){if(!ed)return true;if(ed.changed)await flush();if(ed?.changed&&!(blank(collect())&&!E.has(ed.id))&&!confirm('저장하지 못한 내용이 있어요. 그래도 나갈까요?'))return false;ed=null;document.body.classList.remove('editing');return true}
const focusAt=(el,start)=>{if(!el)return;el.focus();const r=document.createRange();r.selectNodeContents(el);r.collapse(start);const s=getSelection();s.removeAllRanges();s.addRange(r)};
main.addEventListener('focusin',e=>{const b=e.target.closest?.('#ed .blk');if(b)last=b});
const curBlk=()=>last?.isConnected?last:$('#ed').lastElementChild;
main.addEventListener('beforeinput',e=>{const el=e.target.closest?.('[contenteditable]');if(!el||e.isComposing&&e.inputType!=='insertParagraph')return;
  const b=el.parentElement,sel=getSelection();if(!sel.rangeCount)return;
  if(e.inputType==='insertParagraph'){e.preventDefault();const isC=b.classList.contains('c');
    if(isC&&!el.textContent.trim()){const n=edBlk({t:'p',x:''});b.replaceWith(n);focusAt(ce(n),true);touch();return}
    const r=sel.getRangeAt(0);r.deleteContents();const tail=document.createRange();tail.selectNodeContents(el);tail.setStart(r.endContainer,r.endOffset);
    const box=document.createElement('div');box.append(tail.extractContents());const n=edBlk({t:isC?'c':'p',x:box.innerHTML});b.after(n);fixEd();focusAt(ce(n),true);n.scrollIntoView({block:'nearest'});touch()}
  else if(e.inputType==='deleteContentBackward'){const r=sel.getRangeAt(0),pre=document.createRange();pre.selectNodeContents(el);pre.setEnd(r.startContainer,r.startOffset);if(!r.collapsed||pre.toString())return;
    e.preventDefault();
    if(!b.classList.contains('p')){const n=edBlk({t:'p',x:el.innerHTML});b.replaceWith(n);focusAt(ce(n),true);touch();return}
    const p=b.previousElementSibling;if(!p)return;const pe=ce(p);
    if(!pe){if(!el.textContent&&b.nextElementSibling)b.remove();fixEd();touch();return}
    if(!pe.textContent)pe.innerHTML='';
    const at=pe.childNodes.length;while(el.firstChild)pe.append(el.firstChild);b.remove();pe.focus();const q=document.createRange();q.setStart(pe,at);q.collapse(true);sel.removeAllRanges();sel.addRange(q);fixEd();touch()}
  else if(/^format/.test(e.inputType)&&e.inputType!=='formatBold')e.preventDefault()});
main.addEventListener('paste',e=>{const el=e.target.closest?.('[contenteditable]');if(!el)return;e.preventDefault();
  const fs=[...e.clipboardData.files].filter(f=>f.type.startsWith('image/'));if(fs.length){addPhotos(fs);return}
  const l=e.clipboardData.getData('text/plain').replace(/\r/g,'').split('\n');document.execCommand('insertText',false,l[0]);
  let b=el.parentElement;for(const t of l.slice(1)){const n=edBlk({t:'p',x:esc(t)});b.after(n);b=n}
  if(l.length>1)focusAt(ce(b),false);fixEd();touch()});
// 노트북에서 사진을 끌어다 놓기
main.addEventListener('dragover',e=>{if(ed)e.preventDefault()});
main.addEventListener('drop',e=>{if(!ed)return;e.preventDefault();const fs=[...(e.dataTransfer?.files||[])].filter(f=>f.type.startsWith('image/'));if(fs.length)addPhotos(fs)});
async function addPhotos(files){const me=ed;let at=curBlk(),bad=0;$('#es').textContent='사진 넣는 중…';
  for(const f of files){try{const s=await shrink(f),id=newId();await put('photos',{id,blob:s.blob,dirty:1});
      if(ed!==me){toast('글쓰기를 닫아서 남은 사진은 넣지 않았어요');return}
      if(!at?.isConnected)at=$('#ed').lastElementChild;
      const n=edBlk({t:'i',p:id,w:s.w,h:s.h,n:s.blob.size,cap:''}),t=ce(at);
      if(t&&!t.textContent&&at.classList.contains('p'))at.replaceWith(n);else at.after(n);
      at=n;watch();touch()}catch(x){console.warn(x);bad++}}
  if(ed!==me)return;fixEd();if(at?.nextElementSibling)last=at.nextElementSibling;if(bad)toast(`사진 ${bad}장을 넣지 못했어요`);if(!ed.changed&&E.has(ed.id))$('#es').textContent='저장됨'}
main.addEventListener('input',e=>{if(e.target.id==='q'){Q.q=e.target.value;results();return}if(!ed)return;const k=e.target.dataset.k;
  if(k){if(k==='date'&&!e.target.value)return;ed.draft[k]=e.target.value.trim();if(k!=='date')main.querySelectorAll(`.chips[data-k="${k}"] button`).forEach(b=>b.classList.toggle('on',b.dataset.x===ed.draft[k]));sumMeta()}
  if(e.target.type==='checkbox')e.target.parentElement.classList.toggle('done',e.target.checked);
  touch()});
main.addEventListener('mousedown',e=>{if(e.target.closest('.tool button'))e.preventDefault()});

// ===== 누르기 =====
main.addEventListener('click',async ev=>{const t=ev.target,a=t.closest('[data-a]'),id=a?.dataset.id;
  if(t.matches('.blk img[src]')){$('#zoom img').src=t.src;$('#zoom').showModal();return}
  if(t.dataset.ck!==undefined){const e=E.get(cur.slice(2));t.parentElement.classList.toggle('done',t.checked);if(e)await save({...e,blocks:e.blocks.map((b,i)=>i===+t.dataset.ck?{...b,d:t.checked}:b)});return}
  if(ed){const x=t.closest('.chips button');
    if(x){const k=x.parentElement.dataset.k,v=x.dataset.x,d=ed.draft;if(k==='works')d.works=d.works.includes(v)?d.works.filter(y=>y!==v):[...d.works,v];else d[k]=d[k]===v?'':v;
      const i=main.querySelector(`input[data-k="${k}"]`);if(i)i.value=d[k];x.parentElement.querySelectorAll('button').forEach(b=>b.classList.toggle('on',k==='works'?d.works.includes(b.dataset.x):d[k]===b.dataset.x));sumMeta();touch();return}
    const m=t.closest('[data-m]');
    if(m){const b=m.closest('.blk'),n=+m.dataset.m;
      if(!n){const nx=b.nextElementSibling;b.remove();fixEd();toast('사진을 뺐어요',()=>{if(!$('#ed'))return;if(nx?.isConnected)nx.before(b);else $('#ed').append(b);fixEd();touch()})}
      else if(n<0)b.previousElementSibling?.before(b);else b.nextElementSibling?.after(b);
      fixEd();touch();return}
    const tl=t.closest('[data-t]');
    if(tl){const k=tl.dataset.t;if(k==='photo'){$('#pick').click();return}
      const b=curBlk(),el=ce(b);
      if(k==='bold'){if(el&&document.activeElement===el){document.execCommand('styleWithCSS',false,false);document.execCommand('bold');touch()}else toast('굵게 할 글을 먼저 골라 주세요');return}
      const n=edBlk({t:b.classList.contains(k)?'p':k,x:el?el.innerHTML:''});if(el)b.replaceWith(n);else b.after(n);fixEd();focusAt(ce(n),false);touch();return}
    if(t.id==='ed'){focusAt(ce(t.lastElementChild),false);return}}
  const d=t.closest('[data-d]');if(d){cd=d.dataset.d;cal(true);return}
  const q=t.closest('[data-q]');if(q){const k=q.dataset.q;Q[k]=Q[k]===q.dataset.x?'':q.dataset.x;find(true);return}
  if(!a)return;const act=a.dataset.a;
  if(act==='more'){shown+=30;home(true)}
  else if(act==='cp'||act==='cn'){const x=new Date(cy,cm+(act==='cp'?-1:1),1);cy=x.getFullYear();cm=x.getMonth();cal(true)}
  else if(act==='prev'){if(history.length>1)history.back();else location.hash='home'}
  else if(act==='done'){const eid=ed.id;await flush();if(from==='v/'+eid)history.back();else location.replace(E.has(eid)?'#v/'+eid:'#home')}
  else if(act==='del'){await save({...E.get(id),deleted:true});location.replace('#home');toast('휴지통으로 옮겼어요',async()=>{await save({...E.get(id),deleted:false});refresh()})}
  else if(act==='back'){await save({...E.get(id),deleted:false});trash(true);toast('되살렸어요')}
  else if(act==='purge'){if(!confirm('이 일지와 사진을 완전히 지울까요? 되돌릴 수 없어요.'))return;
    const e=E.get(id),keep=new Set([...E.values()].filter(x=>x.id!==id).flatMap(imgs).map(b=>b.p)),gone=imgs(e).map(b=>b.p).filter(p=>!keep.has(p));
    await save({...e,title:'',crop:'',field:'',weather:'',works:[],blocks:[],deleted:true,purged:true});for(const p of gone)await del('photos',p);
    if(R.ready)await put('kv',[...(await get('kv','delq')||[]),...gone],'delq');trash(true)}
  else if(act==='in'){if(!linked){link();toast('인터넷 연결을 확인하고 잠시 뒤 다시 눌러 주세요');return}
    try{await R.signIn()}catch(x){console.warn(x);if(!/popup-closed|cancelled/.test(x.code||''))toast(/blocked/.test(x.code)?'팝업이 막혔어요. 브라우저에서 팝업을 허용해 주세요':'로그인하지 못했어요')}}
  else if(act==='out'){if(anyDirty()&&!confirm('아직 올리지 못한 일지가 있어요. 이 기기에는 남아 있어요. 로그아웃할까요?'))return;await R.signOut();toast('로그아웃했어요. 일지는 이 기기에 남아 있어요')}
  else if(act==='inst'){inst.prompt();await inst.userChoice;inst=null;more(true)}
  else if(act==='bkin')$('#bkfile').click();
  else if(act==='bk'){a.disabled=true;a.textContent='만드는 중…';try{await backup()}catch(x){console.warn(x);toast('백업하지 못했어요')}more(true)}
});
$('#zoom').addEventListener('click',()=>$('#zoom').close());
$('#pick').addEventListener('change',e=>{const f=[...e.target.files];e.target.value='';if(ed&&f.length)addPhotos(f)});

// ===== 백업 =====
const b64=b=>new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=no;r.readAsDataURL(b)});
async function backup(){const list=[...E.values()].filter(e=>!e.purged).map(({dirty,base,...e})=>e),ids=[...new Set(list.flatMap(imgs).map(b=>b.p))],parts=[`{"app":"farm-diary","v":1,"entries":${JSON.stringify(list)},"photos":{`];let n=0,miss=0;
  for(const id of ids){let p=null;try{await photoUrl(id);p=await get('photos',id)}catch(x){}if(!p){miss++;continue}parts.push((n++?',':'')+JSON.stringify(id)+':'+JSON.stringify(await b64(p.blob)))}
  parts.push('}}');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(parts,{type:'application/json'}));a.download=`농사일지-백업-${ymd(new Date())}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
  toast(miss?`백업했지만 사진 ${miss}장은 빠졌어요. 인터넷에 연결하고 다시 해 주세요`:'백업 파일을 저장했어요')}
$('#bkfile').addEventListener('change',async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;let j;try{j=JSON.parse(await f.text())}catch(x){}
  if(j?.app!=='farm-diary'||!Array.isArray(j.entries)){toast('농사일지 백업 파일이 아니에요');return}
  let n=0;const s=(v,m=100)=>String(v??'').slice(0,m),okId=x=>typeof x==='string'&&/^[a-z0-9]{5,40}$/.test(x);
  try{for(const x of j.entries){if(!x||!okId(x.id)||E.has(x.id)&&!E.get(x.id).purged||!/^\d{4}-\d\d-\d\d$/.test(x.date)||!Array.isArray(x.blocks))continue;
    const old=E.get(x.id),blocks=x.blocks.filter(b=>b&&(b.t==='i'?okId(b.p):['p','h','c'].includes(b.t))).map(b=>b.t==='i'?{t:'i',p:b.p,w:+b.w||0,h:+b.h||0,n:+b.n||0,cap:s(b.cap,200)}:{t:b.t,x:san(s(b.x,50000)),...(b.t==='c'?{d:!!b.d}:{})});
    for(const b of blocks)if(b.t==='i'&&!await get('photos',b.p)){const u=j.photos?.[b.p];if(typeof u==='string'&&/^data:image\/(jpeg|png|webp);base64,/.test(u))await put('photos',{id:b.p,blob:await(await fetch(u)).blob(),dirty:1})}
    const back=new Set(blocks.filter(b=>b.t==='i').map(b=>b.p));await put('kv',(await get('kv','delq')||[]).filter(p=>!back.has(p)),'delq');
    await save({id:x.id,date:x.date,title:s(x.title),weather:s(x.weather,20),crop:s(x.crop,40),field:s(x.field,40),works:Array.isArray(x.works)?x.works.map(w=>s(w,20)).slice(0,20):[],blocks,created:+x.created||Date.now(),deleted:!!x.deleted,base:old?.base??null});n++}
    toast(n?`일지 ${n}개를 불러왔어요`:'새로 불러올 일지가 없어요')}catch(x){console.warn(x);toast(`${n}개만 불러왔어요. 기기 저장공간을 확인해 주세요`)}
  route(true)});

// ===== 이동 =====
let cur='';
async function route(keep){const h=location.hash.slice(1)||'home';
  if(ed&&h===cur)return;
  if(ed&&!await leave()){history.pushState(null,'','#'+cur);return}
  const same=cur===h,[v,id]=h.split('/');if(!same)from=cur;cur=h;
  document.querySelectorAll('nav a').forEach(a=>{const on=a.dataset.v===v;a.classList.toggle('on',on);on?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current')});
  const k=keep===true&&same;
  if(v==='v')view(id,k);else if(v==='e')openEditor(id);else if(v==='new')openEditor(null,/^\d{4}-\d\d-\d\d$/.test(id)?id:null);else({cal,find,more,trash}[v]||home)(k)}
addEventListener('hashchange',()=>route());
document.addEventListener('visibilitychange',()=>{if(document.hidden){if(ed?.changed)flush()}else{link();later(0);refresh()}});
addEventListener('pagehide',()=>{if(ed?.changed)flush()});
setState('이 기기에 저장됨');route();link();
navigator.storage?.persist?.().catch(()=>{});
navigator.serviceWorker?.register('sw.js').catch(()=>{});
