'use strict';
(() => {
  const LEGACY_STORE_KEY = 'alpfit-app-data-v1';
  const V2_CACHE_PREFIX = 'alpfit-v2-cache-';
  const V2_DIRTY_PREFIX = 'alpfit-v2-pending-';
  const APP_VERSION = 1; // Yerel veri şeması v1 kalır: mevcut kayıtlar silinmez.
  const APP_LABEL = '2.4';
  const $ = (selector) => document.querySelector(selector);
  const app = $('#app');
  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  };
  const uid = () => 'id_' + Math.random().toString(36).slice(2,10) + Date.now().toString(36);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const number = (value, fallback=0) => {const n = Number(value); return Number.isFinite(n) ? n : fallback;};
  const fmt = (num, digits=0) => number(num).toLocaleString('tr-TR',{maximumFractionDigits:digits});
  const round = value => Math.round(number(value)*10)/10;
  const dateLabel = date => new Date(date+'T12:00:00').toLocaleDateString('tr-TR',{day:'numeric',month:'long',weekday:'long'});
  const dateShort = date => new Date(date+'T12:00:00').toLocaleDateString('tr-TR',{day:'numeric',month:'short'});
  const offsetDate = (date, delta) => {const d = new Date(date+'T12:00:00'); d.setDate(d.getDate()+delta);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
  // Mevcut v1 kayıt anahtarı değişmiyor; sürüm yükseltme yalnızca eksik alanları ekler.
  const initialProfile = () => ({heightCm:'',weightKg:'',age:'',sex:'',activity:'moderate',goal:'maintain',confirmed:false});
  const initialDay = n => ({id:`day${n}`,name:`${n}. Gün`,focus:'Hareketleri ekle',exercises:[]});
  const ensureSevenDays = days => {
    // İlk 5 günün ve diğer tüm mevcut kayıtların ID'leri değiştirilmez.
    const output = Array.isArray(days) ? days.filter(day=>day&&typeof day==='object') : [];
    for(let n=output.length+1;n<=7;n++)output.push(initialDay(n));
    return output;
  };
  const emptyData = () => ({version:APP_VERSION,accent:'lime',goals:{calories:null,protein:null},
    days:[1,2,3,4,5,6,7].map(initialDay),workoutLogs:{},foodLogs:{},customFoods:[],weightLogs:{},profile:initialProfile()});
  function normalizeData(d){
    if(!d || d.version!==APP_VERSION || !Array.isArray(d.days) || !d.workoutLogs || !d.foodLogs || !d.goals) return emptyData();
    d.profile={...initialProfile(),...(d.profile||{})};
    d.days=ensureSevenDays(d.days);
    // Önceki 5 gün ve log ID'leri aynen korunur; yalnızca eksik günler eklenir.
    if(!d.weightLogs || typeof d.weightLogs!=='object') d.weightLogs={};
    if(!Array.isArray(d.customFoods)) d.customFoods=[];
    if(!['lime','blue','orange'].includes(d.accent))d.accent='lime';
    return d;
  }
  let data=emptyData();
  let view='home', selectedDate=today(), selectedDayId=data.days[0]?.id || 'day1', timerUntil=0, timerSeconds=0, toastTimeout=0;
  // Geçmiş kayıt kısayoluyla açılan tarih yalnızca o ekran ziyareti için geçerli.
  let historyOpen=false;
  const foodLibrary = [
    {id:'oats',name:'Yulaf ezmesi',emoji:'🥣',unit:'g',base:100,kcal:389,p:16.9,c:66.3,f:6.9},
    {id:'nesquik',name:'Nesquik gevrek (tahmini)',emoji:'🍫',unit:'g',base:100,kcal:382,p:8,c:77,f:3.1},
    {id:'milk',name:'Az yağlı süt',emoji:'🥛',unit:'ml',base:100,kcal:47,p:3.4,c:4.8,f:1.5},
    {id:'eggwhite',name:'Yumurta beyazı',emoji:'🥚',unit:'adet',base:1,kcal:17,p:3.6,c:0.2,f:0.1},
    {id:'chicken',name:'Tavuk göğsü, pişmiş',emoji:'🍗',unit:'g',base:100,kcal:165,p:31,c:0,f:3.6},
    {id:'rice',name:'Beyaz pirinç, pişmiş',emoji:'🍚',unit:'g',base:100,kcal:130,p:2.7,c:28.2,f:0.3},
    {id:'yogurt',name:'Yoğurt, sade',emoji:'🥄',unit:'g',base:100,kcal:61,p:3.5,c:4.7,f:3.3},
    {id:'banana',name:'Muz',emoji:'🍌',unit:'g',base:100,kcal:89,p:1.1,c:22.8,f:0.3},
    {id:'salmon',name:'Somon, pişmiş',emoji:'🐟',unit:'g',base:100,kcal:206,p:22.1,c:0,f:12.4},
    {id:'tuna',name:'Ton balığı, suda',emoji:'🐟',unit:'g',base:100,kcal:116,p:25.5,c:0,f:0.8},
    {id:'apple',name:'Elma',emoji:'🍎',unit:'g',base:100,kcal:52,p:0.3,c:13.8,f:0.2},
    {id:'bread',name:'Tam buğday ekmeği',emoji:'🍞',unit:'g',base:100,kcal:247,p:13,c:41,f:4.2}
  ];
  const foodById = id => [...foodLibrary,...data.customFoods].find(food => food.id===id);
  const meals = ['Öğün 1','Öğün 2','Ara öğün','Diğer'];
  // Her hesap kendi izole edilmiş yerel önbelleğine sahiptir. Sunucu asıl kaynaktır.
  const config=window.ALPFIT_CONFIG||{};
  const configReady=/^https:\/\/[^/]+\.supabase\.co$/.test(config.url||'') &&
    !!(config.anonKey||'').trim() && !String(config.anonKey).includes('_BURAYA');
  const client=configReady && window.supabase ? window.supabase.createClient(config.url,config.anonKey,{
    auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}
  }) : null;
  let currentUser=null, cloudRevision=0, syncTimer=0, syncRunning=false, dirtyCounter=0, savedCounter=0,
      syncBlocked=false, syncMessage='', loginLoading=false, userLoadPromise=null;
  let outgoingShares=[], incomingShares=[], inviteCode='', activeOwner='', sharedDays=[], sharedRevision=0;
  let pendingWorkoutImport=null;
  const cacheKey=()=>V2_CACHE_PREFIX+currentUser?.id;
  const pendingKey=()=>V2_DIRTY_PREFIX+currentUser?.id;
  function save(){
    if(!currentUser){toast('Önce hesabına giriş yap.');return false;}
    try {
      localStorage.setItem(cacheKey(),JSON.stringify(data));
      localStorage.setItem(pendingKey(),'1');
      dirtyCounter++;
      if(!syncBlocked)scheduleSync();
      else toast('Buluta gönderilemiyor. Değişiklikler yalnızca cihazda; önce JSON yedek al.');
      updateSyncIndicator();
      return true;
    }catch(err){toast('Yerel kayıt yapılamadı. Depolama alanını kontrol et.');return false;}
  }
  function scheduleSync(){clearTimeout(syncTimer);syncTimer=setTimeout(flushCloud,450);}
  function updateSyncIndicator(){
    const el=$('#sync-status');if(!el)return;
    let label='☁ Eşitlendi', color='var(--accent)';
    if(!currentUser){label='Hesap gerekli';color='var(--muted)';}
    else if(syncBlocked){label='⚠ Çakışma / Hata';color='var(--danger)';}
    else if(dirtyCounter>savedCounter || syncRunning){label='↗ Kaydediliyor';color='var(--sky)';}
    else if(!navigator.onLine){label='Çevrimdışı';color='var(--danger)';}
    el.textContent=label;el.style.color=color;
  }
  function isConflict(err){return /VERSION_CONFLICT|PROGRAM_CHANGED/.test(err?.message||'');}
  async function flushCloud(){
    if(!client||!currentUser||syncRunning||syncBlocked||dirtyCounter===savedCounter)return;
    if(!navigator.onLine){syncMessage='İnternet bağlantısı yok. Yerel yedek saklandı.';updateSyncIndicator();return;}
    syncRunning=true;const expected=cloudRevision, snapshot=JSON.parse(JSON.stringify(data));
    const generation=dirtyCounter, userId=currentUser.id;
    updateSyncIndicator();
    try{
      const {data:newRevision,error}=await client.rpc('alpfit_save_state',{p_payload:snapshot,p_expected:expected});
      if(error)throw error;
      if(currentUser?.id!==userId)return;
      cloudRevision=Number(newRevision);savedCounter=generation;syncMessage='';
      if(dirtyCounter===savedCounter)localStorage.removeItem(pendingKey());
    }catch(err){
      if(currentUser?.id!==userId)return;
      syncBlocked=true;
      syncMessage=isConflict(err)?'Başka bir cihazda yeni kayıtlar var. Yerel yedeğini indir, sonra buluttan yenile.':'Bulut kaydedemedi: '+err.message;
      toast(syncMessage);
    }finally{
      syncRunning=false;updateSyncIndicator();
      if(currentUser?.id===userId&&!syncBlocked&&dirtyCounter>savedCounter)scheduleSync();
    }
  }

  function toast(message){const el=$('#toast');el.textContent=message;el.classList.add('show');clearTimeout(toastTimeout);toastTimeout=setTimeout(()=>el.classList.remove('show'),2600);}
  function getDay(){return data.days.find(d=>d.id===selectedDayId) || data.days[0];}
  function sessionKey(dayId=selectedDayId,date=selectedDate){return `${date}|${dayId}`;}
  function getSession(dayId=selectedDayId,date=selectedDate){return data.workoutLogs[sessionKey(dayId,date)] || {sets:{},completedAt:null};}
  // V2.3: Geçmiş yalnızca hesabın mevcut workoutLogs kayıtlarından okunur.
  function workoutHistory(){
    return Object.entries(data.workoutLogs).flatMap(([key,log])=>{
      if(!log || typeof log!=='object')return [];
      const [keyDate,keyDay]=key.split('|');
      const date=log.date||keyDate,dayId=log.dayId||keyDay;
      const done=Object.values(log.sets||{}).filter(s=>s?.done===true).length;
      if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||(!done&&!log.completedAt))return [];
      return [{...log,date,dayId,done}];
    }).sort((a,b)=>b.date.localeCompare(a.date)||[b.lastSetAt||'',b.completedAt||''].sort().at(-1).localeCompare([a.lastSetAt||'',a.completedAt||''].sort().at(-1)));
  }
  function historyDate(date){return new Date(date+'T12:00:00').toLocaleDateString('tr-TR',{day:'numeric',month:'long',year:'numeric'});}
  function lastWorkoutCard(){
    const history=workoutHistory().filter(s=>s.date<=today()), log=history[0];
    if(!log)return `<div class="card last-workout"><div class="eyebrow">SON ANTRENMANIN</div><p class="hint">Henüz kaydedilmiş antrenman yok.</p></div>`;
    const i=data.days.findIndex(d=>d.id===log.dayId),day=data.days[i];
    const ambiguous=history.some(other=>other!==log&&other.date===log.date&&(!(other.lastSetAt||other.completedAt)||!(log.lastSetAt||log.completedAt)));
    return `<div class="card last-workout"><div class="eyebrow">SON ANTRENMANIN</div><div class="between"><div class="grow"><h3>${day?`Program ${i+1} · ${esc(day.name)}`:'Silinmiş program'}</h3><p class="hint">${esc(historyDate(log.date))} · ${log.done} set · ${log.completedAt?'Tamamlandı':'Set kaydı var, tamamlanmadı'}</p></div>${day?`<button class="secondary" data-action="open-last-workout" data-id="${esc(log.dayId)}" data-date="${esc(log.date)}">Kaydı aç →</button>`:''}</div>${ambiguous?'<p class="tiny muted">Bu tarihte birden fazla kayıt var; eski kayıtlarda seans sırası kesin olmayabilir.</p>':''}</div>`;
  }
  function recordedValue(value){return value!==''&&value!=null&&Number.isFinite(Number(value))&&Number(value)>=0;}
  function previousExercise(ex,history){
    for(const log of history){
      const prefix=ex.id+'-';
      const rows=Object.entries(log.sets||{}).filter(([key,r])=>key.startsWith(prefix)&&/^\d+$/.test(key.slice(prefix.length))&&r?.done===true)
        .map(([key,r])=>({index:Number(key.slice(prefix.length)),weight:recordedValue(r.weight)?Number(r.weight):null,reps:recordedValue(r.reps)?Number(r.reps):null})).sort((a,b)=>a.index-b.index);
      if(rows.length)return {date:log.date,rows,completed:!!log.completedAt};
    }
    return null;
  }
  function previousExerciseCard(prev){
    if(!prev)return '<div class="previous-exercise"><span class="tiny muted">Bu hareket için önceki set kaydı yok.</span></div>';
    return `<div class="previous-exercise"><div class="previous-label">ÖNCEKİ ANTRENMAN · ${esc(historyDate(prev.date))}${prev.completed?'':' · Tamamlanmadı'}</div><div class="previous-sets">${prev.rows.map(r=>`<span class="previous-set"><span>${r.index+1}. set</span><strong>${r.weight===null?'KG kaydedilmedi':`${fmt(r.weight,2)} kg`}${r.reps===null?'':` × ${fmt(r.reps)}`}</strong>${r.reps===null?'<span>Tekrar kaydedilmedi</span>':''}</span>`).join('')}</div></div>`;
  }
  function getFoods(date=selectedDate){return Array.isArray(data.foodLogs[date])?data.foodLogs[date]:[];}
  function nutritionTotals(date=selectedDate){return getFoods(date).reduce((a,item)=>{for(const k of ['kcal','p','c','f']) a[k]+=number(item[k])*number(item.amount)/number(item.base,100);return a;},{kcal:0,p:0,c:0,f:0});}
  function sessionStats(day,date=selectedDate){const log=getSession(day.id,date);const total=day.exercises.reduce((n,ex)=>n+number(ex.sets),0);const done=day.exercises.reduce((n,ex)=>n+Array.from({length:number(ex.sets)},(_,i)=>log.sets?.[ex.id+'-'+i]?.done?1:0).reduce((a,b)=>a+b,0),0);return {done,total,completed:!!log.completedAt};}
  const pct = (val,target) => target>0?Math.max(0,Math.min(100,Math.round(val/target*100))):0;
  function sectionTitle(text, extra=''){return `<div class="section-title"><h2>${text}</h2>${extra}</div>`;}
  function bodyEstimate(profile=data.profile){
    const h=number(profile.heightCm), w=number(profile.weightKg), age=number(profile.age);
    if(!(h>=130&&h<=220&&w>=30&&w<=250&&age>=18&&age<=90&&['male','female'].includes(profile.sex))) return null;
    const activityFactors={sedentary:1.2,light:1.375,moderate:1.55,high:1.725};
    const factor=activityFactors[profile.activity]||1.375;
    const rmr=10*w+6.25*h-5*age+(profile.sex==='male'?5:-161);
    const tdee=rmr*factor;
    const g=['lose','maintain','gain'].includes(profile.goal)?profile.goal:'maintain';
    const energyFactor={lose:.85,maintain:1,gain:1.08}[g];
    const proteinFactor={lose:2,maintain:1.6,gain:1.8}[g];
    return {bmi:w/((h/100)**2),rmr:Math.round(rmr),tdee:Math.round(tdee),
      calories:Math.round(tdee*energyFactor/10)*10,
      protein:Math.round(w*proteinFactor/5)*5,goal:g,proteinFactor};
  }
  function currentBmiInfo(){const x=bodyEstimate();return x?`<span class="pill muted-pill">VKİ ${fmt(x.bmi,1)}</span>`:'';}
  function goalsSummary(){const totals=nutritionTotals();const cals=data.goals.calories,p=data.goals.protein;
    const diffC=cals>0?(cals>=totals.kcal?`${fmt(cals-totals.kcal)} kcal kaldı`:`${fmt(totals.kcal-cals)} kcal üstünde`):'Hedef henüz ayarlanmadı';
    const diffP=p>0?(p>=totals.p?`${fmt(p-totals.p,1)} g kaldı`:`${fmt(totals.p-p,1)} g üstünde`):'Hedef henüz ayarlanmadı';
    return `<div class="stats">
    <div class="stat"><div class="lbl">🔥 Günlük kalori</div><div class="num">${fmt(totals.kcal)} <small>kcal</small></div><div class="sub">${cals ? `Hedef ${fmt(cals)} kcal · ${diffC}`:diffC}</div><div class="progress"><span style="width:${pct(totals.kcal,cals)}%"></span></div></div>
    <div class="stat"><div class="lbl">💪 Günlük protein</div><div class="num">${fmt(totals.p,1)} <small>g</small></div><div class="sub">${p ? `Hedef ${fmt(p)} g · ${diffP}`:diffP}</div><div class="progress"><span style="width:${pct(totals.p,p)}%"></span></div></div>
  </div>`;}
  function dateNav(){return `<div class="date-nav"><button class="mini-btn" data-action="prev-date" aria-label="Önceki gün">‹</button><input type="date" id="date-select" value="${esc(selectedDate)}" aria-label="Takip edilen tarih"><button class="mini-btn" data-action="next-date" aria-label="Sonraki gün">›</button><button class="mini-btn" data-action="today" title="Bugün" aria-label="Bugün">●</button></div>`;}
  function renderHome(){
    const sessions=Object.values(data.workoutLogs).filter(s=>s.completedAt).length;
    const logsToday=data.days.map(d=>({...sessionStats(d),day:d}));
    const anyFinished=logsToday.find(x=>x.completed), anyInProgress=logsToday.find(x=>x.done>0 && !x.completed);
    app.innerHTML = `<p class="eyebrow">KİŞİSEL TAKİP ASİSTANIN</p><h1>Her tekrar, <span style="color:var(--accent)">ileri.</span></h1><p class="lead">${esc(dateLabel(selectedDate))} · Antrenmanını ve beslenmeni tek yerden yönet.</p>
      <div class="hero"><div><div class="eyebrow" style="color:#3a5c0b">BUGÜNÜN PLANI</div><h2>${anyFinished?'Antrenman tamamlandı!':anyInProgress?'Güzel gidiyorsun. Devam!':'Hazırsan başlayalım.'}</h2><p>${anyFinished?esc(anyFinished.day.name)+' tamamlandı.':anyInProgress?`${anyInProgress.done} seti bitirdin.`:'Hareketlerini ve yediklerini kaydet. Küçük adımlar fark yaratır.'}</p><button class="secondary" data-nav="workout" style="margin-top:14px;background:#122008;color:#efffd8;border:0;min-height:38px">Antrenmana git →</button></div><div class="hero-art" aria-hidden="true">✦</div></div>
      ${lastWorkoutCard()}${dateNav()}${goalsSummary()}
      ${sectionTitle('Hızlı işlemler')}<div class="quick-grid">
      <button class="quick" data-nav="workout"><span class="emoji">🏋️</span><strong>Antrenman</strong><small>Set & ağırlık kaydet</small></button>
      <button class="quick" data-action="favorite-breakfast"><span class="emoji">🥣</span><strong>Kahvaltı ekle</strong><small>Hazır tarif, tek dokunuş</small></button>
      <button class="quick" data-action="open-food"><span class="emoji">🍽️</span><strong>Öğün kaydet</strong><small>Kalori & makrolar</small></button>
      <button class="quick" data-nav="progress"><span class="emoji">📈</span><strong>Gelişimim</strong><small>${sessions} tamamlanan antrenman</small></button>
      </div>
      ${sectionTitle('Programın',`<button class="ghost" data-nav="workout">Tümünü gör →</button>`)}
      ${data.days.map((d,i)=>{const s=sessionStats(d);return `<div class="card between"><div><div class="eyebrow" style="margin-bottom:6px">GÜN ${i+1}</div><h3>${esc(d.name)}</h3><p class="hint">${esc(d.focus)} · ${d.exercises.length} hareket</p></div><div style="text-align:right"><span class="pill ${s.completed?'':'muted-pill'}">${s.completed?'✓ Bitti':s.total?`${s.done}/${s.total} set`:'Boş'}</span><div style="margin-top:10px"><button class="secondary" data-action="select-day" data-id="${esc(d.id)}">Aç →</button></div></div></div>`;}).join('')}`;
  }
  function renderWorkout(){
    const day=getDay(), sess=getSession(), stats=sessionStats(day);
    const past=workoutHistory().filter(log=>log.dayId===day.id&&log.date<selectedDate);
    app.innerHTML=`<p class="eyebrow">ANTRENMAN TAKİBİ</p><h1>Programım</h1><p class="lead">7 ayrı programını düzenle; sabah ve akşam antrenmanlarına farklı isim verebilirsin.</p><div class="button-row" style="margin-bottom:14px"><button class="secondary" data-action="open-program-import">📋 Metin / TXT ile program aktar</button><button class="secondary" data-nav="shared">💑 Ortak program düzenleyici</button></div>${dateNav()}
      ${selectedDate!==today()?`<div class="card between last-workout"><div class="grow"><strong>Geçmiş / seçili tarih</strong><p class="hint">${esc(historyDate(selectedDate))} · Değişiklikler bu tarihe kaydedilir.</p></div><button class="secondary" data-action="today">Bugüne dön</button></div>`:''}
      <div class="chips">${data.days.map((d,i)=>`<button class="${d.id===day.id?'active':''}" data-action="select-day" data-id="${esc(d.id)}">${esc(d.name)}</button>`).join('')}</div>
      <div class="card"><div class="between"><div><div class="eyebrow">SEÇİLİ GÜN</div><h2>${esc(day.name)}</h2><p class="hint">${esc(day.focus)}</p></div><button class="icon-mini" data-action="edit-day" title="Günü düzenle" aria-label="Günü düzenle">✎</button></div>
      <div class="kpi-list"><span class="pill">${day.exercises.length} hareket</span><span class="pill">${stats.done} / ${stats.total} set</span>${sess.completedAt?'<span class="pill">✓ Tamamlandı</span>':''}</div><div class="progress"><span style="width:${pct(stats.done,stats.total)}%"></span></div></div>
      ${sectionTitle('Hareketler',`<button class="secondary" data-action="add-exercise">+ Hareket ekle</button>`)}
      ${day.exercises.length?day.exercises.map((ex,k)=>renderExercise(ex,k,sess,past)).join(''):`<div class="empty"><div class="emoji">🏋️</div><strong>Bu günün hareketleri henüz eklenmedi</strong><p>Önce konuştuğumuz programın ayrıntıları burada mevcut değil. Hareketlerini ekleyerek gerçek programını oluşturabilirsin.</p><button class="primary" data-action="add-exercise">+ İlk hareketi ekle</button></div>`}
      ${day.exercises.length?`<div class="button-row"><button class="primary" data-action="complete-session">${sess.completedAt?'✓ Tamamlandı · Tekrar kaydet':'✓ Antrenmanı tamamla'}</button></div>`:''}
      <p class="hint" style="margin-top:16px">Setleri işaretlediğinde kayıt otomatik saklanır. Ağırlık ve tekrar alanlarını da değiştirebilirsin. ${sess.completedAt?'Tamamlanan seansı değiştirebilirsin.':''}</p>`;
  }
  function renderExercise(ex,index,sess,past){
    const prev=previousExercise(ex,past);
    const sets=number(ex.sets), keys=Array.from({length:sets},(_,i)=>`${ex.id}-${i}`);
    const done=keys.filter(k=>sess.sets?.[k]?.done).length;
    return `<div class="card exercise"><div class="exercise-head"><div class="exercise-icon">${index+1}</div><div class="grow"><h3>${esc(ex.name)}</h3><div class="exercise-meta">${sets} set · ${esc(ex.reps)} tekrar · ${number(ex.rest)} sn dinlenme</div></div><div class="exercise-actions"><button class="icon-mini" data-action="edit-exercise" data-id="${esc(ex.id)}" title="Düzenle" aria-label="Hareketi düzenle">✎</button><button class="icon-mini" data-action="delete-exercise" data-id="${esc(ex.id)}" title="Sil" aria-label="Hareketi sil">✕</button></div></div>
      ${previousExerciseCard(prev)}
      <div class="set-head"><span>SET</span><span>KG</span><span>TEKRAR</span><span>BİTTİ</span></div>
      ${keys.map((key,i)=>{const s=sess.sets?.[key]||{}, prior=prev?.rows.find(r=>r.index===i);return `<div class="set-row ${s.done?'done':''}"><span class="set-n">${i+1}. set</span><div class="set-weight"><input type="number" inputmode="decimal" min="0" max="1000" step="0.5" placeholder="—" aria-label="${esc(ex.name)} ${i+1}. set kilo" data-set-field="weight" data-exid="${esc(ex.id)}" data-setindex="${i}" value="${esc(s.weight ?? ex.weight ?? '')}">${prior?.weight!=null?`<span class="prior-weight">Önceki: ${fmt(prior.weight,2)} kg</span>`:''}</div><input type="number" inputmode="numeric" min="0" max="1000" step="1" placeholder="${esc(ex.reps)}" aria-label="${esc(ex.name)} ${i+1}. set tekrar" data-set-field="reps" data-exid="${esc(ex.id)}" data-setindex="${i}" value="${esc(s.reps ?? '')}"><div class="set-check"><input type="checkbox" aria-label="${esc(ex.name)} ${i+1}. set tamamlandı" data-set-field="done" data-exid="${esc(ex.id)}" data-setindex="${i}" ${s.done?'checked':''}></div></div>`;}).join('')}
      <div class="between" style="margin-top:14px"><span class="tiny muted">${done}/${sets} set tamamlandı</span><button class="ghost" style="min-height:34px;padding:6px 10px" data-action="start-rest" data-seconds="${number(ex.rest,90)}">⏱ ${number(ex.rest,90)} sn dinlenme</button></div></div>`;
  }
  function renderNutrition(){
    const totals=nutritionTotals(), items=getFoods();
    app.innerHTML=`<p class="eyebrow">BESLENME TAKİBİ</p><h1>Beslenmem</h1><p class="lead">Öğünlerini kaydet; kalori ve makrolarını gör. Değerler yaklaşık hesaplanır.</p>${dateNav()}${goalsSummary()}
      <div class="macro-row"><div class="macro"><strong>${fmt(totals.c,1)} g</strong><small>Karbonhidrat</small></div><div class="macro"><strong>${fmt(totals.f,1)} g</strong><small>Yağ</small></div><div class="macro"><strong>${fmt(totals.p,1)} g</strong><small>Protein</small></div></div>
      ${sectionTitle('Hızlı ekle')}<div class="card"><div class="between" style="align-items:flex-start"><div class="grow"><h3>🥣 Alıştığım kahvaltı</h3><p class="hint">50 g yulaf + 50 g Nesquik gevrek + 200 ml az yağlı süt</p><p class="hint">Yumurta beyazını ayrıca ekleyebilirsin.</p></div><button class="primary" data-action="favorite-breakfast">+ Ekle</button></div></div>
      <div class="button-row"><button class="primary" data-action="open-food">+ Besin ekle</button><button class="secondary" data-action="food-library">📚 Besin Kütüphanem</button></div>
      ${meals.map(meal=>{
         const list=items.filter(item=>item.meal===meal);const subtotal=list.reduce((a,it)=>{const n=number(it.amount)/number(it.base,100);a.kcal+=number(it.kcal)*n;a.p+=number(it.p)*n;return a;},{kcal:0,p:0});
         return `${sectionTitle(esc(meal),`<span class="small muted">${fmt(subtotal.kcal)} kcal · ${fmt(subtotal.p,1)} g protein</span>`)}<div class="card">${list.length?list.map(item=>foodRow(item)).join(''):`<div class="small muted">Bu öğünde henüz kayıt yok.</div>`}</div>`;
      }).join('')}
      <p class="hint">Besin değerleri ürün, marka ve pişirme şekline göre değişir. Paket üzerindeki değerleri temel alarak kendi besinini tanımlayabilirsin.</p>`;
  }
  // V2.2: Besin kütüphanesi sadece kullanıcının kendi customFoods alanını değiştirir.
  // Geçmiş öğünler ayrı besin bilgisi kopyalarıdır; düzenleme/silme bunları etkilemez.
  function renderFoodLibrary(){
    const mine=[...data.customFoods].sort((a,b)=>a.name.localeCompare(b.name,'tr'));
    const listItem=(food,editable)=>`<div class="library-item" data-food-card data-search="${esc(food.name.toLocaleLowerCase('tr-TR'))}">
      <div class="food-icon">${esc(food.emoji||'🍽️')}</div>
      <div class="grow library-info"><div class="food-name">${esc(food.name)}</div>
        <div class="food-desc">${fmt(food.kcal,1)} kcal · ${fmt(food.p,1)} g protein · ${fmt(food.c,1)} g karbonhidrat · ${fmt(food.f,1)} g yağ</div>
        <div class="food-desc">${fmt(food.base,1)} ${esc(food.unit)} için</div></div>
      <div class="library-actions">${editable?`<button class="secondary library-btn" data-action="edit-custom-food" data-id="${esc(food.id)}" aria-label="${esc(food.name)} düzenle">✎ Düzenle</button>
      <button class="danger-button library-btn" data-action="delete-custom-food" data-id="${esc(food.id)}" aria-label="${esc(food.name)} sil">✕ Sil</button>`:
      `<button class="secondary library-btn" data-action="copy-default-food" data-id="${esc(food.id)}" aria-label="${esc(food.name)} kopyala">+ Kopyala</button>`}</div></div>`;
    app.innerHTML=`<div class="library-head"><div><p class="eyebrow">BESLENME · KİŞİSEL LİSTE</p><h1>Besin Kütüphanem</h1></div>
      <button class="secondary" data-nav="nutrition">← Beslenmeye dön</button></div>
      <p class="lead">Kendi besinlerini düzenle veya sil. Hazır besinleri kopyalayarak kendi değerlerini oluşturabilirsin.</p>
      <div class="card library-search-card"><label for="food-library-search">Besin ara</label>
        <input id="food-library-search" type="search" autocomplete="off" placeholder="Örn. tavuk, protein tozu, süt…" aria-label="Besinlerde ara">
      </div>
      ${sectionTitle('Benim besinlerim',`<span class="small muted">${mine.length} besin</span>`)}
      <div class="button-row" style="margin-bottom:12px"><button class="primary" data-action="custom-food">+ Yeni besin oluştur</button></div>
      <div class="card library-section" data-library-section>${mine.length?mine.map(f=>listItem(f,true)).join(''):'<p class="hint">Henüz özel besin tanımlamadın. Yukarıdaki butonla ilk besinini ekleyebilirsin.</p>'}</div>
      ${sectionTitle('Hazır besinler',`<span class="small muted">${foodLibrary.length} besin</span>`)}
      <div class="card library-section" data-library-section>${foodLibrary.map(f=>listItem(f,false)).join('')}</div>
      <p class="hint">Kütüphaneden silinen veya düzenlenen besinler geçmiş öğün kayıtlarını değiştirmez. Hazır besinler silinmez; kişisel kopyaları düzenlenebilir.</p>`;
  }
  function foodRow(it){const kcal=number(it.kcal)*number(it.amount)/number(it.base,100); const p=number(it.p)*number(it.amount)/number(it.base,100);
    return `<div class="food-item"><div class="food-icon">${esc(it.emoji||'🍽️')}</div><div class="grow"><div class="food-name">${esc(it.name)}</div><div class="food-desc">${fmt(it.amount,1)} ${esc(it.unit)} · ${fmt(p,1)} g protein</div></div><div class="food-cal">${fmt(kcal)}<small>kcal</small></div><button class="icon-mini" data-action="edit-food-entry" data-id="${esc(it.id)}" title="Düzenle" aria-label="Düzenle">✎</button><button class="icon-mini" data-action="delete-food-entry" data-id="${esc(it.id)}" title="Sil" aria-label="Sil">✕</button></div>`;
  }
  function renderProgress(){
    const allSessions=Object.entries(data.workoutLogs).map(([key,log])=>({key,...log})).filter(log=>log.completedAt).sort((a,b)=>(b.completedAt||'').localeCompare(a.completedAt||''));
    const weightEntries=Object.entries(data.weightLogs).filter(([,w])=>number(w)>0).sort(([a],[b])=>a.localeCompare(b));
    const last14=Array.from({length:14},(_,i)=>offsetDate(today(),i-13)); const values=last14.map(d=>nutritionTotals(d).kcal); const maxV=Math.max(1,...values);
    const bars=last14.map((day,i)=>`<div class="bar-day" title="${esc(dateShort(day))}: ${fmt(values[i])} kcal"><div class="bar" style="height:${Math.max(2,Math.round(values[i]/maxV*112))}px"></div><small>${i%2===0?esc(new Date(day+'T12:00:00').getDate()):'·'}</small></div>`).join('');
    const totalSets=allSessions.reduce((a,s)=>a+Object.values(s.sets||{}).filter(x=>x.done).length,0);
    app.innerHTML=`<p class="eyebrow">İLERLEME TABLOSU</p><h1>Gelişimim</h1><p class="lead">Kaydettiğin verilerle ilerlemeni takip et.</p><div class="stats"><div class="stat"><div class="lbl">Bitirilen antrenman</div><div class="num">${allSessions.length}</div></div><div class="stat"><div class="lbl">Tamamlanan set</div><div class="num">${totalSets}</div></div></div>
       ${sectionTitle('Vücut ağırlığı',`<button class="secondary" data-action="add-weight">+ Kilo kaydet</button>`)}
       <div class="card"><div class="kpi-list" style="margin-top:0;margin-bottom:12px">${currentBmiInfo()}<button class="ghost" data-nav="settings" style="min-height:32px;padding:5px 10px">Boy / hedef hesabı →</button></div>${weightEntries.length?weightChart(weightEntries.slice(-15)):'<div class="empty" style="margin:0"><div class="emoji">⚖️</div><strong>Henüz kilo kaydı yok</strong><p>Ölçüm eklediğinde değişimi grafik üzerinde göreceksin.</p></div>'}${weightEntries.length?`<div class="between"><span class="small muted">Son ölçüm: ${esc(dateShort(weightEntries.at(-1)[0]))}</span><strong>${fmt(weightEntries.at(-1)[1],1)} kg</strong></div>`:''}</div>
       ${sectionTitle('Son 14 gün · Kalori')}<div class="card"><div class="bars">${bars}</div><p class="chart-note">Çubuklar kaydettiğin öğünlerin toplamını gösterir; boş günler sıfırdır.</p></div>
       ${sectionTitle('Antrenman geçmişi')}<div class="card">${allSessions.length?allSessions.slice(0,20).map(log=>{const day=data.days.find(d=>d.id===log.dayId);const done=Object.values(log.sets||{}).filter(x=>x.done).length;return `<div class="food-item"><div class="food-icon">✓</div><div class="grow"><div class="food-name">${esc(day?.name||'Silinmiş gün')}</div><div class="food-desc">${esc(dateShort(log.date))} · ${done} set</div></div><span class="pill">Bitti</span></div>`;}).join(''):'<p class="small muted" style="margin:0">Henüz tamamlanan antrenman yok.</p>'}</div>`;
  }
  function weightChart(entries){
    if(entries.length<2) return `<p class="small muted">Grafik için ikinci ölçümü ekle. İlk kayıt: ${fmt(entries[0][1],1)} kg.</p>`;
    const weights=entries.map(([,w])=>number(w)); const low=Math.min(...weights)-0.7, high=Math.max(...weights)+0.7;const width=330,height=135,pad=18;
    const pts=entries.map(([,w],i)=>({x:pad+(width-2*pad)*i/(entries.length-1),y:height-pad-(number(w)-low)/(high-low)*(height-2*pad)}));
    return `<svg class="weight-svg" viewBox="0 0 ${width} ${height+14}" role="img" aria-label="Vücut ağırlığı gelişim grafiği"><line x1="18" y1="${height-pad}" x2="312" y2="${height-pad}" stroke="#485950"/><polyline fill="none" stroke="var(--accent)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" points="${pts.map(p=>`${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}"/>${pts.map(p=>`<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4" fill="var(--accent)"/>`).join('')}<text x="18" y="${height+9}" fill="#92a29e" font-size="10">${esc(dateShort(entries[0][0]))}</text><text x="312" y="${height+9}" fill="#92a29e" font-size="10" text-anchor="end">${esc(dateShort(entries.at(-1)[0]))}</text></svg>`;
  }
  function renderSettings(){
    const p=data.profile||initialProfile(), estimate=p.confirmed?bodyEstimate(p):null;
    const goalNames={lose:'Yağ kaybı / kilo verme',maintain:'Kiloyu koruma',gain:'Kas kazanımı'};
    const goalDesc={lose:'Günlük enerji ihtiyacından yaklaşık %15 düşük',maintain:'Tahmini günlük enerji ihtiyacı kadar',gain:'Günlük enerji ihtiyacından yaklaşık %8 yüksek'};
    app.innerHTML=`<p class="eyebrow">KİŞİSELLEŞTİRME</p><h1>Ayarlar</h1><p class="lead">Vücut ölçülerine ve hedefine göre kalori ile protein ihtiyacını tahmin et.</p>
      ${sectionTitle('Vücut analizim')}<div class="card"><form data-form="body-profile">
      <div class="two-cols"><div class="field"><label for="profile-height">Boy (cm)</label><input id="profile-height" name="height" type="number" inputmode="decimal" min="130" max="220" step="0.1" required value="${esc(p.heightCm)}"></div><div class="field"><label for="profile-weight">Kilo (kg)</label><input id="profile-weight" name="weight" type="number" inputmode="decimal" min="30" max="250" step="0.1" required value="${esc(p.weightKg)}"></div></div>
      <div class="two-cols"><div class="field"><label for="profile-age">Yaş</label><input id="profile-age" name="age" type="number" min="18" max="90" step="1" inputmode="numeric" required value="${esc(p.age)}"></div><div class="field"><label for="profile-sex">Hesaplamada kullanılan cinsiyet</label><select id="profile-sex" name="sex"><option value="male" ${p.sex==='male'?'selected':''}>Erkek</option><option value="female" ${p.sex==='female'?'selected':''}>Kadın</option></select></div></div>
      <div class="field"><label for="profile-activity">Günlük hareketlilik düzeyi</label><select id="profile-activity" name="activity">
      <option value="sedentary" ${p.activity==='sedentary'?'selected':''}>Düşük · çoğunlukla oturuyorum</option>
      <option value="light" ${p.activity==='light'?'selected':''}>Hafif · gün içinde biraz hareket</option>
      <option value="moderate" ${p.activity==='moderate'?'selected':''}>Orta · hareketli yaşam + düzenli spor</option>
      <option value="high" ${p.activity==='high'?'selected':''}>Yüksek · çok hareketli yaşam / yoğun spor</option></select><p class="hint">Haftada 5 antrenman yapmak tek başına yüksek aktivite anlamına gelmez; gün boyu hareketini de hesaba kat.</p></div>
      <div class="field"><label for="profile-goal">Hedefim</label><select id="profile-goal" name="goal"><option value="lose" ${p.goal==='lose'?'selected':''}>Yağ kaybı / kilo verme</option><option value="maintain" ${p.goal==='maintain'?'selected':''}>Kilomu koruma</option><option value="gain" ${p.goal==='gain'?'selected':''}>Kas kazanımı</option></select></div>
      <button type="submit" class="primary wide">📐 Boy-kilo analizimi hesapla</button><p class="hint">Her hesap kendi boyunu, kilosunu ve yaşını girer. Hedefler hesabına özel kalır.</p></form></div>
      ${estimate?`<div class="card analysis-results"><div class="between"><h3>Hedefine göre tahmini sonuç</h3><span class="pill">${esc(goalNames[estimate.goal])}</span></div>
      <div class="analysis-grid"><div><span class="small muted">Vücut kitle indeksi</span><strong>${fmt(estimate.bmi,1)}</strong><span class="tiny muted">kg/m² (kas oranını göstermez)</span></div><div><span class="small muted">Dinlenme enerjisi</span><strong>${fmt(estimate.rmr)}</strong><span class="tiny muted">kcal/gün</span></div><div><span class="small muted">Tahmini günlük ihtiyaç</span><strong>${fmt(estimate.tdee)}</strong><span class="tiny muted">kcal/gün</span></div></div>
      <p class="hint">${goalDesc[estimate.goal]}. Protein hesabı: ${fmt(estimate.proteinFactor,1)} g/kg.</p>
      <div class="suggestion"><div><span class="tiny">GÜNLÜK KALORİ</span><strong>${fmt(estimate.calories)} <small>kcal</small></strong></div><div><span class="tiny">GÜNLÜK PROTEİN</span><strong>${fmt(estimate.protein)} <small>g</small></strong></div></div>
      <button class="primary wide" data-action="apply-estimate">✓ Önerilen hedefleri beslenmeye uygula</button>
      <p class="hint">Hesaplama mevcut günlük hedeflerini otomatik değiştirmez. Bu butona basarsan uygular. Kilo veya aktivite değişiminde yeniden hesaplayabilirsin.</p></div>`:`<div class="card soft"><p class="small" style="margin:0">Boy, kilo, yaş ve hedef bilgilerini kontrol edip <strong>Hesapla</strong> tuşuna bas. Sonucu onayladıktan sonra beslenme ekranına aktarabilirsin.</p></div>`}
      ${sectionTitle('Günlük hedefler · elle düzenle')}<div class="card"><form data-form="goals"><div class="two-cols"><div class="field"><label for="goal-calories">Kalori (kcal)</label><input id="goal-calories" name="calories" type="number" inputmode="numeric" min="0" max="10000" placeholder="Henüz belirlenmedi" value="${data.goals.calories??''}"></div><div class="field"><label for="goal-protein">Protein (g)</label><input id="goal-protein" name="protein" type="number" inputmode="decimal" min="0" max="1000" step="0.1" placeholder="Henüz belirlenmedi" value="${data.goals.protein??''}"></div></div><button type="submit" class="secondary wide">Hedefleri elle kaydet</button><p class="hint">Otomatik önerileri kullanmak istemiyorsan kalori ve protein hedeflerini kendin girebilirsin.</p></form></div>
      ${sectionTitle('Tema rengi')}<div class="card"><div class="color-choice">${[['lime','#b8fb5b','Yeşil'],['blue','#8edcff','Mavi'],['orange','#ffc17f','Turuncu']].map(([id,color,name])=>`<button data-action="accent" data-id="${id}" class="${data.accent===id?'selected':''}"><span class="swatch" style="background:${color}"></span>${name}</button>`).join('')}</div></div>
      ${sectionTitle('Veri yedekleme')}<div class="card"><h3>📦 Kayıtların sende kalsın</h3><p class="hint" style="margin-bottom:16px">Kayıtlar hesaba bağlı bulutta saklanır. Yine de düzenli JSON yedek al. Eski v1.1 yedeğini içeri aktarabilirsin.</p><div class="button-row"><button class="primary" data-action="export">↓ Yedek indir</button><button class="secondary" data-action="import">↑ Yedek yükle</button></div></div>
      ${renderCloudSettings()}
      ${sectionTitle('Hakkında')}<div class="card"><h3>ALP FIT v${APP_LABEL}</h3><p class="hint">Ücretsiz plan üzerinde hesaplarla bulut senkronizasyonu. Giriş ve senkronizasyon için internet gerekir. Ortak erişim yalnızca program tanımlarını kapsar.</p><p class="hint">Besin değerleri yaklaşık tahminidir. Kalori hesabı Mifflin–St Jeor formülü ve aktivite katsayısı kullanır; bireysel ihtiyaçtan farklı olabilir. Protein miktarı sağlıklı, direnç egzersizi yapan yetişkinler için genel hedef niteliğindedir. VKİ kas/yağ ayrımı yapmaz. Tıbbi öneri yerine geçmez.</p></div>
      <div class="card"><h3 style="color:var(--danger)">Tehlikeli bölge</h3><p class="hint" style="margin-bottom:12px">Sıfırlamak hesabındaki antrenman, yemek ve kilo kayıtlarını bulutta da siler. Önce yedek al.</p><button class="danger-button" data-action="reset">Tüm verileri sıfırla</button></div>`;
  }
  function render(){
    if(!currentUser){renderAuth();return;}
    document.documentElement.dataset.accent=data.accent||'lime';
    $('#today-chip').textContent=new Date().toLocaleDateString('tr-TR',{day:'numeric',month:'short'}).toUpperCase();
    const tabs=[['home','⌂','Ana Sayfa'],['workout','▣','Antrenman'],['nutrition','◉','Beslenme'],['progress','▥','Gelişim'],['settings','⚙','Ayarlar']];
    $('#bottom-nav').innerHTML=tabs.map(([id,ico,label])=>`<button class="nav-link ${view===id?'active':''}" data-nav="${id}" aria-current="${view===id?'page':'false'}"><span class="nav-icon" aria-hidden="true">${ico}</span>${label}</button>`).join('');
    ({home:renderHome,workout:renderWorkout,nutrition:renderNutrition,'food-library':renderFoodLibrary,progress:renderProgress,settings:renderSettings,shared:renderShared}[view]||renderHome)();
    updateSyncIndicator();
    if(syncBlocked)app.insertAdjacentHTML('afterbegin',`<div class="sync-warning"><strong>⚠ Senkronizasyon sorunu</strong><p>${esc(syncMessage)} Kayıt yapmadan önce Ayarlar'a git.</p><button class="secondary" data-nav="settings">Ayarları aç</button></div>`);
  }
  function openDialog(title,body){$('#dialog-title').textContent=title;$('#dialog-content').innerHTML=body;$('#dialog-backdrop').hidden=false;document.body.style.overflow='hidden';const el=$('#dialog-content input, #dialog-content select');if(el) setTimeout(()=>el.focus(),80);}
  function closeDialog(){$('#dialog-backdrop').hidden=true;$('#dialog-content').innerHTML='';document.body.style.overflow='';pendingWorkoutImport=null;}
  function moveTo(tab,recordDate=null){
    if(recordDate!==null){selectedDate=recordDate;historyOpen=true;}
    else {
      if(tab==='home'||historyOpen)selectedDate=today();
      historyOpen=false;
    }
    view=tab;closeDialog();render();window.scrollTo({top:0,behavior:'instant'});
  }
  function editDay(){const d=getDay();openDialog('Antrenman gününü düzenle',`<form data-form="edit-day"><div class="field"><label>Gün adı</label><input name="name" maxlength="45" required value="${esc(d.name)}" placeholder="Örn. Göğüs & Triceps"></div><div class="field"><label>Odak / açıklama</label><input name="focus" maxlength="90" value="${esc(d.focus)}" placeholder="Örn. Üst vücut"></div><button class="primary wide" type="submit">Kaydet</button></form>`);}
  function exerciseForm(ex){const editing=!!ex;openDialog(editing?'Hareketi düzenle':'Yeni hareket ekle',`<form data-form="exercise" data-exid="${editing?esc(ex.id):''}">
      <div class="field"><label>Hareket adı</label><input name="name" required maxlength="70" placeholder="Örn. Bench Press" value="${esc(ex?.name||'')}"></div>
      <div class="two-cols"><div class="field"><label>Set sayısı</label><input type="number" name="sets" min="1" max="15" required value="${number(ex?.sets,3)}"></div><div class="field"><label>Tekrar hedefi</label><input type="text" name="reps" maxlength="15" required placeholder="Örn. 10-12" value="${esc(ex?.reps||'10')}"></div></div>
      <div class="two-cols"><div class="field"><label>Başlangıç ağırlığı (kg)</label><input type="number" name="weight" min="0" max="1000" step="0.5" inputmode="decimal" placeholder="İsteğe bağlı" value="${esc(ex?.weight??'')}"></div><div class="field"><label>Dinlenme (saniye)</label><input type="number" name="rest" min="10" max="900" required value="${number(ex?.rest,90)}"></div></div>
      <p class="hint" style="margin-bottom:16px">Hareketi ekledikten sonra her setin gerçek ağırlık ve tekrarını ayrıca girebilirsin.</p><button type="submit" class="primary wide">${editing?'Değişiklikleri kaydet':'Hareketi ekle'}</button></form>`);}
  // METİN / TXT İLE TOPLU PROGRAM AKTARIMI
  function showProgramImport(shared=false){
    if(!window.ALPFIT_IMPORTER){toast('Aktarım modülü yüklenemedi. Sayfayı yenile.');return;}
    if(shared&&!activeOwner){toast('Önce paylaşılan programı aç.');return;}
    const days=shared?sharedDays:data.days;
    const defaultIndex=shared?0:Math.max(0,days.findIndex(d=>d.id===selectedDayId));
    pendingWorkoutImport=null;
    openDialog(shared?'Paylaşılan programa metin aktar':'Metin / TXT ile program aktar',`<form data-form="program-import-preview" id="program-import-form">
      <p class="hint" style="margin:0 0 13px">ChatGPT'den aldığın hareketleri yapıştırabilir veya Not Defteri'ndeki .txt dosyasını seçebilirsin. Önce önizleme, sonra onay.</p>
      <div class="field"><label for="program-txt-file">Metin dosyası (isteğe bağlı)</label><input id="program-txt-file" type="file" accept=".txt,.md,.csv,text/plain,text/markdown,text/csv" aria-label="TXT dosyası seç"></div>
      <div class="field"><label for="program-text">Antrenman programını buraya yapıştır</label><textarea id="program-text" name="programText" rows="9" maxlength="120000" required placeholder="Gün 1 - Sabah · Göğüs\nBench Press | 4x10 | 60 kg | 90 sn\nIncline Dumbbell Press | 3x12 | 20 kg | 90 sn\n\nGün 2 - Akşam · Bacak\nSquat | 4x8 | 80 kg | 120 sn"></textarea></div>
      <div class="field"><label>Hangi program(lar)a aktarılsın?</label><select name="target"><option value="auto">Gün 1–7 başlıklarına göre; başlık yoksa seçili güne</option>${days.map((d,i)=>`<option value="${i}" ${i===defaultIndex?'':''}>Yalnızca ${esc(d.name)}</option>`).join('')}</select></div>
      <div class="field"><label>Var olan hareketlere ne yapılsın?</label><select name="strategy"><option value="append">Eksik hareketleri ekle (önerilen)</option><option value="replace">İlgili günün hareketleriyle değiştir</option></select></div>
      <label class="import-check"><input type="checkbox" name="rename" value="1"><span>Gün başlıklarını program adı olarak kullan (mevcut isimler değişebilir)</span></label>
      <p class="hint" style="margin-top:9px">Örnek: <code>Gün 1 - Sabah</code> ve altına <code>Bench Press | 4x10 | 60 kg | 90 sn</code>. Her program ayrı "Gün" başlığıyla başlayabilir. Sadece hareket listesi de yapıştırabilirsin.</p>
      <div id="program-import-preview" aria-live="polite"></div><button type="submit" class="secondary wide">🔎 Aktarımı önizle</button>
    </form>`);
  }
  function createImportPlan(parsed,target,strategy,rename,shared){
    const src=shared?sharedDays:data.days;
    const next=JSON.parse(JSON.stringify(src));
    const buckets=new Map();let ignored=0;
    const currentIndex=shared?0:Math.max(0,src.findIndex(d=>d.id===selectedDayId));
    for(const group of parsed.groups){
      const index=target==='auto'?(group.dayIndex??currentIndex):Number(target);
      if(!Number.isInteger(index)||index<0||index>=next.length){ignored+=group.exercises.length;continue;}
      if(!buckets.has(index))buckets.set(index,{exercises:[],title:''});
      const bucket=buckets.get(index);
      if(group.title)bucket.title=group.title;
      bucket.exercises.push(...group.exercises);
    }
    let added=0,duplicates=0,replaced=0,tooMany=0;
    for(const [i,bucket] of buckets){
      const day=next[i];const existing=day.exercises||[];
      if(rename && bucket.title)day.name=String(`${i+1}. Gün · ${bucket.title}`).slice(0,45);
      const known=new Set(strategy==='append'?existing.map(ex=>window.ALPFIT_IMPORTER.normalizeName(ex.name)):[]);
      const oldByName=new Map(existing.map(ex=>[window.ALPFIT_IMPORTER.normalizeName(ex.name),ex]));
      const result=strategy==='replace'?[]:[...existing];
      for(const item of bucket.exercises){
        const key=window.ALPFIT_IMPORTER.normalizeName(item.name);
        if(known.has(key)){duplicates++;continue;}
        if(result.length>=60){tooMany++;continue;}
        const reused=strategy==='replace'?oldByName.get(key):null;
        result.push({...item,id:reused?.id||uid()});known.add(key);added++;
      }
      if(strategy==='replace')replaced+=existing.length;
      day.exercises=result;
    }
    return {days:next,added,duplicates,replaced,tooMany,ignored,affected:[...buckets.keys()].sort((a,b)=>a-b)};
  }
  function previewProgramImport(form){
    try{
      const fd=new FormData(form),raw=String(fd.get('programText')||'').trim();
      if(!raw){toast('Önce program metnini yapıştır ya da .txt dosyası seç.');return;}
      const parsed=window.ALPFIT_IMPORTER.parseWorkoutText(raw);
      const target=String(fd.get('target')),strategy=String(fd.get('strategy')),rename=fd.has('rename');
      const shared=!!activeOwner && view==='shared';
      if(!parsed.matched){pendingWorkoutImport=null;$('#program-import-preview').innerHTML='<div class="form-errors">Hareket okunamadı. Aşağıdaki örneği kullan: Bench Press | 4x10 | 60 kg | 90 sn</div>';return;}
      const plan=createImportPlan(parsed,target,strategy,rename,shared);
      const dayList=shared?sharedDays:data.days;
      const mismatch=target!=='auto' && parsed.hasDayHeaders;
      pendingWorkoutImport={userId:currentUser?.id,owner:shared?activeOwner:'',revision:shared?sharedRevision:cloudRevision,plan,shared};
      $('#program-import-preview').innerHTML=`<div class="import-preview"><h3>Önizleme · ${parsed.matched} hareket tanındı</h3>
        <p class="hint">${plan.added} hareket aktarılacak · ${plan.duplicates} tekrar eden atlanacak${plan.replaced?` · ${plan.replaced} mevcut hareket değişecek`:''}${plan.tooMany?` · ${plan.tooMany} limit nedeniyle atlandı`:''}${plan.ignored?` · ${plan.ignored} başlık/limit uyumsuzluğu nedeniyle atlandı`:''}</p>
        ${mismatch?'<div class="import-warning">⚠ Metinde farklı gün başlıkları var. Seçimin nedeniyle hepsi aynı programa aktarılacak.</div>':''}
        ${plan.affected.map(i=>`<div class="import-day"><strong>${esc(dayList[i]?.name||`${i+1}. Gün`)}</strong><span>${plan.days[i].exercises.length} toplam hareket</span><div>${plan.days[i].exercises.slice(0,5).map(ex=>`<span class="import-move">${esc(ex.name)} · ${ex.sets}×${esc(ex.reps)}</span>`).join('')}${plan.days[i].exercises.length>5?`<small>+${plan.days[i].exercises.length-5} hareket</small>`:''}</div></div>`).join('')}
        ${parsed.skipped.length?`<div class="import-warning">⚠ ${parsed.skipped.length} satır tanınmadı: ${parsed.skipped.slice(0,4).map(esc).join(' · ')}. Lütfen kaydetmeden önce metni kontrol et.</div>`:''}
        ${strategy==='replace'?'<div class="import-warning">Mevcut hareket listeleri değişecek. Önce Ayarlar → Yedek indir kullanman önerilir. Geçmiş set kayıtları silinmez, ancak kaldırılan hareketlerle eşleşmeyebilir.</div>':''}
        <button type="button" class="primary wide" data-action="confirm-program-import" ${plan.added===0?'disabled':''}>✓ ${plan.added} hareketi kaydet</button></div>`;
      $('#program-import-preview').scrollIntoView({behavior:'smooth',block:'nearest'});
    }catch(error){pendingWorkoutImport=null;$('#program-import-preview').innerHTML=`<div class="form-errors">${esc(error.message)}</div>`;}
  }
  async function confirmProgramImport(){
    const draft=pendingWorkoutImport;
    if(!draft||!currentUser || draft.userId!==currentUser.id){toast('Önce aktarımı önizle.');return;}
    if((draft.shared?activeOwner:'')!==draft.owner){toast('Aktarım hedefi değişmiş; yeniden önizle.');return;}
    if((draft.shared?sharedRevision:cloudRevision)!==draft.revision){toast('Program başka cihazda değişmiş. Yeniden önizle.');return;}
    if(draft.shared){
      pendingWorkoutImport=null;
      await persistSharedDays(draft.plan.days);
      return;
    }
    if(syncBlocked||syncRunning||dirtyCounter!==savedCounter){toast('Önce üstte ☁ Eşitlendi görünmesini bekle. Sonra yeniden önizle.');return;}
    if(!draft.plan.added){toast('Aktarılacak yeni hareket bulunamadı.');return;}
    if(!confirm(`${draft.plan.added} hareket, ${draft.plan.affected.length} programa ${draft.plan.replaced?'MEVCUT HAREKETLERİ DEĞİŞTİREREK':'eklenerek'} kaydedilecek. Devam?`))return;
    const oldDays=data.days;data.days=draft.plan.days;
    if(!save()){data.days=oldDays;toast('Kaydedilemedi; yerel depolama sorununu kontrol et.');return;}
    closeDialog();render();toast(`${draft.plan.added} hareket kaydedildi. Bulut eşitleniyor…`);
  }
  function getFoodQuantity(food){return food.unit==='adet'?1:food.id==='milk'?200:food.id==='oats'||food.id==='nesquik'?50:100;}
  function foodForm(entry){const edit=!!entry;const foods=[...foodLibrary,...data.customFoods];
    openDialog(edit?'Öğün kaydını düzenle':'Besin kaydet',`<form data-form="food-entry" data-entryid="${esc(entry?.id||'')}">
      ${edit?`<div class="field"><label>Besin</label><input value="${esc(entry.name)}" disabled></div>`:`<div class="field"><label>Besin seç</label><select name="foodid" required>${foods.map(f=>`<option value="${esc(f.id)}">${esc(f.name)}</option>`).join('')}</select></div>`}
      <div class="two-cols"><div class="field"><label>Miktar <span id="unit-label">(${esc(entry?.unit||'g')})</span></label><input name="amount" type="number" min="0.1" max="10000" step="0.1" inputmode="decimal" required value="${esc(entry?.amount ?? 50)}"></div><div class="field"><label>Hangi öğün?</label><select name="meal">${meals.map(m=>`<option ${entry?.meal===m?'selected':''}>${esc(m)}</option>`).join('')}</select></div></div>
      <p class="hint" style="margin-bottom:16px">Kalori ve makrolar miktara göre hesaplanır. Etiket bilgileri yaklaşık olabilir.</p>
      <button type="submit" class="primary wide">${edit?'Kaydı güncelle':'Öğüne ekle'}</button></form>`);
    if(!edit){const sel=$('#dialog-content [name=foodid]');const update=()=>{const f=foodById(sel.value);$('#unit-label').textContent=`(${f?.unit||'g'})`;$('#dialog-content [name=amount]').value=getFoodQuantity(f);};sel.addEventListener('change',update);update();}
  }
  function customFoodForm(existing=null,copySource=null){
    const source=existing||copySource;
    const editing=!!existing;
    const name=source?(copySource?source.name+' (özel)':source.name):'';
    openDialog(editing?'Besinimi düzenle':copySource?'Hazır besini kopyala':'Yeni besin tanımla',`<form data-form="custom-food" data-foodid="${esc(existing?.id||'')}" data-emoji="${esc(source?.emoji||'🍽️')}">
      <div class="field"><label>Besin adı</label><input name="name" required maxlength="90" value="${esc(name)}" placeholder="Örn. Kullandığım protein tozu"></div>
      <div class="two-cols"><div class="field"><label>Birim</label><select name="unit">${[['g','Gram'],['ml','Mililitre'],['adet','Adet']].map(([u,label])=>`<option value="${u}" ${source?.unit===u?'selected':''}>${label}</option>`).join('')}</select></div>
      <div class="field"><label>Bilgiler hangi miktar için?</label><input name="base" type="number" min="0.1" max="10000" step="0.1" value="${esc(source?.base??100)}" required></div></div>
      <div class="two-cols"><div class="field"><label>Kalori (kcal)</label><input name="kcal" type="number" min="0" max="10000" step="0.1" required value="${esc(source?.kcal??0)}"></div><div class="field"><label>Protein (g)</label><input name="p" type="number" min="0" max="1000" step="0.1" required value="${esc(source?.p??0)}"></div><div class="field"><label>Karbonhidrat (g)</label><input name="c" type="number" min="0" max="1000" step="0.1" required value="${esc(source?.c??0)}"></div><div class="field"><label>Yağ (g)</label><input name="f" type="number" min="0" max="1000" step="0.1" required value="${esc(source?.f??0)}"></div></div>
      <p class="hint" style="margin-bottom:15px">Etikette yazan 100 g, 100 ml veya porsiyon değerlerini kullan. Değişiklikler gelecekte eklediğin öğünler için geçerli olur; geçmiş öğünler korunur.</p>
      <button type="submit" class="primary wide">${editing?'Değişiklikleri kaydet':'Besin kütüphaneme ekle'}</button></form>`);
  }
  function weightForm(){openDialog('Vücut ağırlığı kaydet',`<form data-form="weight"><div class="field"><label>Ölçüm tarihi</label><input type="date" name="date" value="${esc(selectedDate)}" required></div><div class="field"><label>Ağırlık (kg)</label><input type="number" name="weight" min="20" max="400" step="0.1" inputmode="decimal" required placeholder="Örn. 78,5" value="${esc(data.weightLogs[selectedDate]??'')}"></div><button class="primary wide" type="submit">Ölçümü kaydet</button></form>`);}
  function addFood(food,amount,meal='Öğün 1'){
    (data.foodLogs[selectedDate] ||= []).push({id:uid(),meal,name:food.name,emoji:food.emoji,unit:food.unit,base:food.base,amount, kcal:food.kcal,p:food.p,c:food.c,f:food.f});
  }
  function setValue(exid,setIndex,field,value,target){
    const log=(data.workoutLogs[sessionKey()] ||= {date:selectedDate,dayId:selectedDayId,sets:{},completedAt:null});
    const key=`${exid}-${setIndex}`;const record=(log.sets[key] ||= {});
    if(field==='done') {
      record.done=!!value;
      if(record.done){
        // Görünür ağırlığı kaydet: program varsayılanı gösterilip değiştirilmemiş olsa bile.
        const row=target?.closest('.set-row');
        const weight=row?.querySelector('[data-set-field="weight"]')?.value;
        const reps=row?.querySelector('[data-set-field="reps"]')?.value;
        if(recordedValue(weight))record.weight=Number(weight);
        if(recordedValue(reps))record.reps=Number(reps);
        log.lastSetAt=new Date().toISOString();
      }
    } else record[field]=value===''?'':Math.max(0,number(value));
    save(); if(field==='done') render();
  }
  function openRest(seconds){timerSeconds=Math.min(900,Math.max(10,number(seconds,90)));timerUntil=Date.now()+timerSeconds*1000;updateRest();toast(`${timerSeconds} saniyelik dinlenme başladı`);}
  function updateRest(){const remain=Math.max(0,Math.ceil((timerUntil-Date.now())/1000));const el=$('#timer-floating');if(!timerUntil){el.hidden=true;return;}
    if(remain===0){timerUntil=0;el.hidden=true;toast('Dinlenme bitti, sıradaki sete geç!');if('vibrate' in navigator) navigator.vibrate([160,70,160]);return;}
    el.hidden=false;const m=String(Math.floor(remain/60)).padStart(2,'0'), s=String(remain%60).padStart(2,'0');el.innerHTML=`<div class="between"><div><div class="tiny" style="font-weight:900;letter-spacing:.8px">DİNLENME SAYACI</div><strong style="font-size:23px;letter-spacing:1px">${m}:${s}</strong></div><button data-action="stop-rest">Durdur ✕</button></div>`;
  }
  setInterval(updateRest,500);
  function exportBackup(){const content=JSON.stringify({format:'ALP-FIT-BACKUP',exportedAt:new Date().toISOString(),data},null,2);const blob=new Blob([content],{type:'application/json'});const u=URL.createObjectURL(blob);const a=document.createElement('a');a.href=u;a.download=`alp-fit-yedek-${today()}.json`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),4000);toast('Yedek dosyası oluşturuldu.');}
  function validBackup(parsed){const d=parsed?.format==='ALP-FIT-BACKUP'?parsed.data:parsed;
    if(!d||d.version!==1||!Array.isArray(d.days)||d.days.length<1||d.days.length>10||!d.goals||typeof d.workoutLogs!=='object'||!d.workoutLogs||typeof d.foodLogs!=='object'||!d.foodLogs||typeof d.weightLogs!=='object'||!d.weightLogs||!Array.isArray(d.customFoods))throw Error('ALP FIT yedeği değil.');
    for(const day of d.days){if(typeof day.name!=='string'||!Array.isArray(day.exercises)||day.exercises.length>80)throw Error('Geçersiz antrenman listesi.');for(const ex of day.exercises){if(!Number.isFinite(Number(ex.sets))||Number(ex.sets)>15||Number(ex.sets)<1)throw Error('Hatalı set sayısı.');}}
    d.goals.calories=d.goals.calories==null?null:Math.min(10000,Math.max(0,number(d.goals.calories)));
    d.goals.protein=d.goals.protein==null?null:Math.min(1000,Math.max(0,number(d.goals.protein)));
    d.accent=['lime','blue','orange'].includes(d.accent)?d.accent:'lime';return d;
  }
  async function importBackup(file){if(!file)return;if(file.size>2_000_000){toast('Dosya çok büyük (maksimum 2 MB).');return;}
    try{const parsed=JSON.parse(await file.text());const next=validBackup(parsed);if(!confirm('Bu yedek, şu anki bütün kayıtlarının üzerine yazacak. Devam edilsin mi?'))return;data=normalizeData(next);selectedDayId=data.days[0].id;save();render();toast('Yedek alındı, buluta gönderiliyor.');}catch(e){toast('Yedek açılamadı: '+e.message);}finally{$('#import-file').value='';}
  }
  function renderAuth(){
    $('#bottom-nav').innerHTML='';
    $('#today-chip').textContent='';
    updateSyncIndicator();
    const ready=!!client;
    app.innerHTML=`<div class="auth-wrap"><p class="eyebrow">ALP FIT CLOUD · V2.4</p><h1>İki hesap.<br><span style="color:var(--accent)">Tek uygulama.</span></h1><p class="lead">Bilgisayardan programını kur, iPhone'dan takip et. Her kullanıcının verisi ayrıdır.</p>
    ${!ready?`<div class="card"><h3>⚙ İlk kurulum gerekli</h3><p class="hint">Supabase bağlantısı henüz ayarlanmadı. Bilgisayarında <strong>config.js</strong> dosyasına Project URL ve <strong>publishable / anon</strong> anahtarını yaz. Önce <strong>supabase-setup.sql</strong> dosyasını Supabase SQL Editor'da çalıştır.</p><p class="hint">Asla secret veya service_role anahtarını ekleme.</p></div>`:
    `<div class="card"><h3>Hesabına giriş yap</h3><p class="hint" style="margin:9px 0 16px">Her kişi kendi e-postası ve şifresiyle giriş yapacak.</p>
    <form data-form="auth"><div class="field"><label>E-posta</label><input type="email" name="email" autocomplete="email" required placeholder="ornek@eposta.com"></div>
    <div class="field"><label>Şifre</label><input type="password" name="password" autocomplete="current-password" minlength="6" required placeholder="En az 6 karakter"></div>
    <div class="field"><label>İşlem</label><select name="mode"><option value="login">Giriş yap</option><option value="signup">Yeni hesap oluştur</option></select></div>
    <button class="primary wide" type="submit" ${loginLoading?'disabled':''}>${loginLoading?'Bağlanılıyor…':'Devam et →'}</button></form><p class="hint" style="margin-top:14px">İki hesabı Supabase Dashboard → Authentication → Users altında oluşturmak en kolay yoldur. Ücretsiz varsayılan e-posta servisi sınırlıdır; rehbere bak.</p></div>`}
    <div class="card soft"><p class="small" style="margin:0">🔒 Eşinin antrenmanlarını düzenlemek için onun uygulamasından oluşturacağı tek kullanımlık izin kodunu girmen gerekir. Kilo, beslenme ve set kayıtları paylaşılmaz.</p></div></div>`;
  }
  async function authSubmit(email,password,mode){
    if(!client||loginLoading)return;
    loginLoading=true;renderAuth();
    try{
      const result=mode==='signup'?await client.auth.signUp({email,password,options:{emailRedirectTo:location.origin+location.pathname}}):
        await client.auth.signInWithPassword({email,password});
      if(result.error)throw result.error;
      if(result.data?.session)await startUser(result.data.session.user);
      else toast('Hesap oluşturuldu. E-postana gelen doğrulama bağlantısını aç, ardından giriş yap.');
    }catch(err){toast('Giriş yapılamadı: '+err.message);}
    finally{loginLoading=false;if(!currentUser)renderAuth();}
  }
  async function bootCloud(){
    if('serviceWorker' in navigator && location.protocol.startsWith('http'))
      navigator.serviceWorker.register('./sw.js').catch(()=>{});
    if(!client){renderAuth();return;}
    app.innerHTML='<div class="card"><h2>☁ ALP FIT hesabın yükleniyor…</h2></div>';
    client.auth.onAuthStateChange((event,session)=>{
      if(event==='SIGNED_OUT'){clearSession();return;}
      if((event==='SIGNED_IN'||event==='INITIAL_SESSION')&&session?.user?.id!==currentUser?.id){
        // Auth callback içinde Supabase sorgusu başlatma: callback sonrası sıraya koy.
        setTimeout(()=>startUser(session.user).catch(err=>toast('Hesap açılamadı: '+err.message)),0);
      }
    });
    const {data:{session},error}=await client.auth.getSession();
    if(error){toast(error.message);renderAuth();return;}
    if(session?.user)await startUser(session.user);
    else renderAuth();
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshFromCloud(false);});
    window.addEventListener('online',()=>{updateSyncIndicator();if(dirtyCounter!==savedCounter)scheduleSync();else refreshFromCloud(false);});
    setInterval(()=>{if(!document.hidden)refreshFromCloud(false);},30000);
  }
  async function startUser(user){
    if(currentUser?.id===user.id)return;
    if(userLoadPromise)return userLoadPromise;
    userLoadPromise=(async()=>{
      app.innerHTML='<div class="card"><h2>☁ Kişisel kayıtlar yükleniyor…</h2></div>';
      let result=await client.from('alpfit_states').select('payload,revision').eq('user_id',user.id).maybeSingle();
      if(result.error)throw result.error;
      if(!result.data){
        const created=await client.from('alpfit_states').insert({user_id:user.id,payload:emptyData()});
        if(created.error&&created.error.code!=='23505')throw created.error;
        result=await client.from('alpfit_states').select('payload,revision').eq('user_id',user.id).single();
        if(result.error)throw result.error;
      }
      currentUser=user;
      cloudRevision=Number(result.data.revision);
      dirtyCounter=0;savedCounter=0;syncBlocked=false;syncMessage='';activeOwner='';
      // Tamamlanmamış yerel düzenlemeyi kullanıcı onayı olmadan bulut kaydıyla ezme.
      const hasPending=localStorage.getItem(pendingKey())==='1';
      const needsSevenDays=Array.isArray(result.data.payload?.days) && result.data.payload.days.length<7;
      if(hasPending){
        try{data=normalizeData(JSON.parse(localStorage.getItem(cacheKey())));}
        catch{data=normalizeData(result.data.payload);}
        syncBlocked=true;
        syncMessage='Bu cihazda henüz eşitlenmemiş kayıtlar var. Yedek indir veya bulutu yeniden yükle.';
      }else{
        data=normalizeData(result.data.payload);
        localStorage.setItem(cacheKey(),JSON.stringify(data));
      }
      selectedDayId=data.days[0]?.id||'day1';selectedDate=today();historyOpen=false;view='home';render();
      if(needsSevenDays && !hasPending)save(); // 6. ve 7. gün buluta da güvenli şekilde eklenir.
      await loadShares();
      if(syncBlocked)toast(syncMessage);
    })();
    try{return await userLoadPromise;}
    catch(err){currentUser=null;renderAuth();throw err;}
    finally{userLoadPromise=null;}
  }
  function clearSession(){
    clearTimeout(syncTimer);currentUser=null;data=emptyData();cloudRevision=0;dirtyCounter=0;
    savedCounter=0;syncBlocked=false;syncMessage='';outgoingShares=[];incomingShares=[];inviteCode='';
    activeOwner='';sharedDays=[];renderAuth();
  }
  async function logoutUser(){
    if(syncRunning||dirtyCounter!==savedCounter){
      if(!confirm('Bulutta henüz kaydedilmemiş değişiklik olabilir. Önce yedek indirmen önerilir. Yine de çıkılsın mı?'))return;
    }
    const {error}=await client.auth.signOut();if(error)toast(error.message);else clearSession();
  }
  async function refreshFromCloud(showMessage=false,discard=false){
    if(!currentUser||!client)return;
    if(!showMessage&&!discard&&/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName||''))return;
    if((syncBlocked||dirtyCounter!==savedCounter||syncRunning)&&!discard){
      if(showMessage)toast('Önce eşitleme sorunu çözülmeli. Yerel yedeğini indir.');return;
    }
    const userId=currentUser.id;
    try{
      const {data:row,error}=await client.from('alpfit_states').select('payload,revision').eq('user_id',userId).single();
      if(error)throw error;
      if(currentUser?.id!==userId)return;
      if(discard||Number(row.revision)!==cloudRevision){
        const needsSevenDays=Array.isArray(row.payload?.days) && row.payload.days.length<7;
        data=normalizeData(row.payload);cloudRevision=Number(row.revision);syncBlocked=false;syncMessage='';dirtyCounter=0;savedCounter=0;
        localStorage.setItem(cacheKey(),JSON.stringify(data));localStorage.removeItem(pendingKey());
        selectedDayId=data.days.find(d=>d.id===selectedDayId)?.id||data.days[0].id;
        render();if(needsSevenDays)save();if(showMessage)toast('Bulut kayıtları yüklendi.');
      }else if(showMessage)toast('Tüm kayıtların güncel.');
    }catch(err){if(showMessage)toast('Yenileme hatası: '+err.message);}
  }
  function importLegacy(){
    if(!localStorage.getItem(LEGACY_STORE_KEY)){toast('Bu tarayıcıda eski ALP FIT kaydı bulunmadı. JSON dosyanı Yedek yükle ile aktarabilirsin.');return;}
    try{
      const legacy=validBackup(JSON.parse(localStorage.getItem(LEGACY_STORE_KEY)));
      if(!confirm('Bu tarayıcıdaki eski v1.x kayıtlarını BU HESABA aktaracağız. Mevcut bulut kayıtlarının üzerine yazılacak. Önce yedek aldın mı?'))return;
      data=normalizeData(legacy);save();render();toast('Eski kayıt buluta gönderiliyor.');
    }catch(err){toast('Eski kayıt açılamadı: '+err.message);}
  }
  async function loadShares(){
    if(!currentUser)return;
    const [out,inc]=await Promise.all([
      client.from('alpfit_shares').select('owner_id,editor_id,program_label,created_at').eq('owner_id',currentUser.id),
      client.from('alpfit_shares').select('owner_id,editor_id,program_label,created_at').eq('editor_id',currentUser.id)
    ]);
    if(out.error||inc.error){toast('Paylaşımlar alınamadı: '+(out.error||inc.error).message);return;}
    outgoingShares=out.data||[];incomingShares=inc.data||[];
    if(view==='shared'||view==='settings')render();
  }
  function renderCloudSettings(){
    const legacyAvailable=!!localStorage.getItem(LEGACY_STORE_KEY);
    const warning=syncBlocked?`<div class="sync-warning"><strong>⚠ Bulut eşitlemesi durduruldu</strong><p>${esc(syncMessage)}</p><div class="button-row"><button class="secondary" data-action="cloud-export-pending">Yerel yedek indir</button><button class="secondary" data-action="cloud-retry">Tekrar dene</button></div><button style="margin-top:8px" class="danger-button wide" data-action="cloud-discard-pending">Yerel değişiklikleri bırak · Buluttan yeniden yükle</button></div>`:'';
    return `${sectionTitle('Hesabım & bulut')}<div class="card"><h3>☁ ${esc(currentUser?.email||'Hesabım')}</h3><p class="hint">Bu hesabın verileri diğer cihazlarda aynı e-posta ve şifreyle görünür. İkinizin hesapları ayrıdır.</p>${warning}<div class="button-row" style="margin-top:15px"><button class="secondary" data-action="cloud-refresh">↻ Buluttan yenile</button><button class="ghost" data-action="cloud-logout">Çıkış yap</button></div>
    ${legacyAvailable?'<button class="secondary wide" style="margin-top:10px" data-action="legacy-import">↑ Bu tarayıcıdaki eski v1.x kayıtlarını aktar</button>':''}<div class="line"></div><form data-form="password-change"><h3 style="margin-bottom:10px">Şifremi değiştir</h3><div class="field"><label>Yeni şifre (en az 8 karakter)</label><input name="password1" type="password" minlength="8" autocomplete="new-password" required></div><div class="field"><label>Yeni şifreyi tekrar yaz</label><input name="password2" type="password" minlength="8" autocomplete="new-password" required></div><button class="secondary wide" type="submit">Şifreyi değiştir</button></form></div>
    ${sectionTitle('Program paylaşımı · yalnızca antrenman')}<div class="card"><p class="small">Eşin, <strong>kendi hesabından</strong> izin kodu üretip sana gönderebilir. Kodu sen kendi hesabında girersin. Yalnızca programındaki gün ve hareketleri düzenleyebilirsin; kilo, beslenme ve geçmiş setler paylaşılmaz.</p>
    <div class="field"><label>Başkasına göstereceğim programın adı</label><input id="share-label" maxlength="60" placeholder="Örn. Eşimin programı" value="Antrenman programım"></div>
    <button class="secondary wide" data-action="new-share-code">+ Tek kullanımlık izin kodu oluştur (15 dk)</button>
    ${inviteCode?`<div class="code-share"><label>Kodunu güvenerek paylaşacağın kişiye ilet</label><input readonly value="${esc(inviteCode)}" aria-label="Paylaşım kodu"><button class="ghost wide" data-action="copy-share-code">Kodu kopyala</button></div>`:''}
    <div class="line"></div><form data-form="redeem-share"><div class="field"><label>Bana verilen paylaşım kodu</label><input name="code" placeholder="24 karakterlik kod" maxlength="24" required autocomplete="off"></div><button type="submit" class="primary wide">✓ İzin kodunu kullan</button></form>
    ${outgoingShares.length?`<div class="line"></div><h3 style="margin-bottom:10px">İzin verdiğim hesaplar</h3>${outgoingShares.map(s=>`<div class="share-row"><span class="small">${esc(s.program_label)}<br><span class="muted tiny">Kullanıcı ${esc(s.editor_id.slice(0,8))}…</span></span><button class="danger-button" data-action="revoke-share" data-id="${esc(s.editor_id)}">İzni kaldır</button></div>`).join('')}`:''}
    ${incomingShares.length?`<div class="line"></div><button class="secondary wide" data-nav="shared">💑 Düzenleyebildiğim programları aç (${incomingShares.length})</button>`:''}
    </div>`;
  }
  async function changePassword(p1,p2){
    if(!currentUser)return;
    if(p1.length<8||p1!==p2){toast('Şifre en az 8 karakter olmalı ve iki giriş aynı olmalı.');return;}
    const {error}=await client.auth.updateUser({password:p1});
    if(error){toast('Şifre değiştirilemedi: '+error.message);return;}
    render();toast('Şifren güncellendi.');
  }
  async function createShareCode(){
    if(!currentUser)return;
    const label=$('#share-label')?.value?.trim()||'Ortak antrenman';
    if(!confirm('Bu kodu alan kişi, senin antrenman programındaki gün ve hareketleri düzenleyebilir. Kilo, beslenme ve set geçmişine erişemez. İzin verecek misin?'))return;
    const {data:code,error}=await client.rpc('alpfit_create_share_code',{p_label:label});
    if(error){toast('Kod üretilemedi: '+error.message);return;}
    inviteCode=code;render();toast('Kod 15 dakika geçerli ve tek kullanımlık.');
  }
  async function redeemShareCode(code){
    if(!currentUser)return;
    const {error}=await client.rpc('alpfit_redeem_share_code',{p_code:code.trim().toUpperCase()});
    if(error){toast('Kod kabul edilmedi: '+error.message);return;}
    await loadShares();moveTo('shared');toast('İzin alındı. Programları görebilirsin.');
  }
  async function revokeShare(editorId){
    if(!confirm('Bu hesabın antrenman programını düzenleme izni iptal edilsin mi?'))return;
    const {error}=await client.from('alpfit_shares').delete().eq('owner_id',currentUser.id).eq('editor_id',editorId);
    if(error){toast('İzin kaldırılamadı: '+error.message);return;}
    await loadShares();toast('Program düzenleme izni kaldırıldı.');
  }
  function renderShared(){
    app.innerHTML=`<p class="eyebrow">ORTAK YÖNETİM</p><h1>Paylaşılan programlar</h1><p class="lead">İzin verilen kullanıcıların yalnızca program tanımlarını değiştirebilirsin.</p>
    ${!incomingShares.length?'<div class="empty"><div class="emoji">🔐</div><strong>Henüz izin verilen program yok</strong><p>Eşin Ayarlar bölümünden izin kodu üretip sana gönderebilir.</p><button class="secondary" data-nav="settings">Ayarlar & izin kodları →</button></div>':''}
    ${incomingShares.map(s=>`<div class="card between"><div><h3>${esc(s.program_label)}</h3><p class="hint">Program sahibi: ${esc(s.owner_id.slice(0,8))}…</p></div><button class="secondary" data-action="shared-open" data-id="${esc(s.owner_id)}">Düzenle →</button></div>`).join('')}
    ${activeOwner?`<div class="card"><div class="between"><h2>Program düzenleyici</h2><button class="ghost" data-action="shared-close">Kapat ✕</button></div><p class="hint" style="margin-top:9px">Kaydettiğinde karşı tarafın günleri ve hareketleri güncellenir. Tamamlanan setler ve kişisel veriler değişmez.</p><button class="secondary wide" style="margin-top:12px" data-action="open-shared-program-import">📋 Bu programa metin / TXT aktar</button></div>
    ${sharedDays.map((day,i)=>`<div class="card"><div class="between"><div><h3>${esc(day.name)}</h3><p class="hint">${esc(day.focus||'')} · ${(day.exercises||[]).length} hareket</p></div><button class="icon-mini" data-action="shared-edit-day" data-index="${i}">✎</button></div><div class="line"></div>
    ${(day.exercises||[]).map((ex,k)=>`<div class="share-row"><span class="small"><strong>${esc(ex.name)}</strong><br><span class="muted">${Number(ex.sets)} set × ${esc(ex.reps)} tekrar · ${Number(ex.rest||90)} sn</span></span><div class="flex"><button class="icon-mini" data-action="shared-edit-exercise" data-index="${i}" data-exindex="${k}" aria-label="Hareket düzenle">✎</button><button class="icon-mini" data-action="shared-delete-exercise" data-index="${i}" data-exindex="${k}" aria-label="Hareket sil">✕</button></div></div>`).join('')}
    <button class="ghost wide" style="margin-top:12px" data-action="shared-add-exercise" data-index="${i}">+ Hareket ekle</button></div>`).join('')}`:''}
    <button class="secondary" data-nav="workout">← Kendi programıma dön</button>`;
  }
  async function openShared(ownerId){
    const {data:program,error}=await client.rpc('alpfit_read_shared_program',{p_owner:ownerId});
    if(error){toast('Ortak program açılamadı: '+error.message);return;}
    if(!Array.isArray(program.days)){toast('Ortak program geçersiz.');return;}
    sharedDays=ensureSevenDays(program.days);sharedRevision=Number(program.revision);activeOwner=ownerId;
    moveTo('shared');
  }
  async function persistSharedDays(nextDays){
    if(!activeOwner)return;
    const {data:nextRevision,error}=await client.rpc('alpfit_update_shared_program',{
      p_owner:activeOwner,p_expected:sharedRevision,p_days:nextDays
    });
    if(error){
      if(isConflict(error)){
        toast('Program başka cihazda değişti. Güncel program yeniden açılıyor.');await openShared(activeOwner);
      }else toast('Program kaydedilemedi: '+error.message);
      return;
    }
    sharedDays=nextDays;sharedRevision=Number(nextRevision);closeDialog();render();toast('Paylaşılan program kaydedildi.');
  }
  function showSharedDayForm(i){
    const d=sharedDays[i];if(!d)return;
    openDialog('Ortak program · gün',`<form data-form="shared-day"><input type="hidden" name="index" value="${i}"><div class="field"><label>Gün adı</label><input name="name" maxlength="45" required value="${esc(d.name)}"></div><div class="field"><label>Odak</label><input name="focus" maxlength="90" value="${esc(d.focus||'')}"></div><button class="primary wide" type="submit">Kaydet</button></form>`);
  }
  function updateSharedDay(i,name,focus){
    if(!name||name.length>45||!sharedDays[i])return;
    const arr=JSON.parse(JSON.stringify(sharedDays));arr[i].name=name;arr[i].focus=focus;
    persistSharedDays(arr);
  }
  function showSharedExerciseForm(i,k){
    const ex=k>=0?sharedDays[i]?.exercises?.[k]:null;if(!sharedDays[i])return;
    openDialog(k>=0?'Ortak hareket düzenle':'Ortak programa hareket ekle',`<form data-form="shared-exercise"><input type="hidden" name="dayindex" value="${i}"><input type="hidden" name="exindex" value="${k}">
    <div class="field"><label>Hareket</label><input name="name" maxlength="70" required value="${esc(ex?.name||'')}"></div>
    <div class="two-cols"><div class="field"><label>Set</label><input name="sets" type="number" min="1" max="15" required value="${Number(ex?.sets||3)}"></div><div class="field"><label>Tekrar</label><input name="reps" maxlength="20" required value="${esc(ex?.reps||'10-12')}"></div></div>
    <div class="two-cols"><div class="field"><label>Başlangıç kg</label><input name="weight" type="number" min="0" max="1000" step="0.5" value="${esc(ex?.weight??'')}"></div><div class="field"><label>Dinlenme (sn)</label><input name="rest" type="number" min="10" max="900" value="${Number(ex?.rest||90)}"></div></div>
    <button class="primary wide" type="submit">Kaydet</button></form>`);
  }
  function updateSharedExercise(di,ei,name,sets,reps,weight,rest){
    const i=Number(di),k=Number(ei),day=sharedDays[i];
    if(!day||!name||!reps||Number(sets)<1||Number(sets)>15||name.length>70)return;
    const arr=JSON.parse(JSON.stringify(sharedDays));
    const ex={id:k>=0?arr[i].exercises[k].id:uid(),name,sets:Number(sets),reps,
      weight:weight===''?'':Number(weight),rest:Number(rest||90)};
    if(k>=0)arr[i].exercises[k]=ex;else arr[i].exercises.push(ex);
    persistSharedDays(arr);
  }
  function removeSharedExercise(i,k){
    if(!sharedDays[i]?.exercises?.[k])return;
    if(!confirm('Bu hareket ortak programdan silinsin mi?'))return;
    const arr=JSON.parse(JSON.stringify(sharedDays));arr[i].exercises.splice(k,1);persistSharedDays(arr);
  }

  document.addEventListener('click',e=>{
    if(e.target.id==='dialog-backdrop') {closeDialog();return;}
    const close=e.target.closest('[data-close-dialog]');if(close){closeDialog();return;}
    const nav=e.target.closest('[data-nav]');if(nav){moveTo(nav.dataset.nav);return;}
    const btn=e.target.closest('[data-action]');if(!btn)return;
    const action=btn.dataset.action, id=btn.dataset.id;
    switch(action){
      case 'cloud-refresh': refreshFromCloud(true);break;
      case 'cloud-retry': syncBlocked=false;syncMessage='';scheduleSync();render();toast('Senkronizasyon yeniden deneniyor.');break;
      case 'cloud-export-pending': exportBackup();break;
      case 'cloud-discard-pending': if(confirm('Yerel kaydedilmemiş değişiklikleri bırakıp buluttaki sürümü açmak istiyor musun? Önce yedeğini al.'))refreshFromCloud(true,true);break;
      case 'cloud-logout': logoutUser();break;
      case 'legacy-import': importLegacy();break;
      case 'new-share-code': createShareCode();break;
      case 'copy-share-code': if(inviteCode)navigator.clipboard?.writeText(inviteCode).then(()=>toast('Kod kopyalandı.')).catch(()=>toast('Kodu seçerek kopyala.'));break;
      case 'revoke-share': revokeShare(id);break;
      case 'shared-open': openShared(id);break;
      case 'shared-close': activeOwner='';sharedDays=[];moveTo('shared');break;
      case 'shared-edit-day': showSharedDayForm(Number(btn.dataset.index));break;
      case 'shared-add-exercise': showSharedExerciseForm(Number(btn.dataset.index),-1);break;
      case 'shared-edit-exercise': showSharedExerciseForm(Number(btn.dataset.index),Number(btn.dataset.exindex));break;
      case 'shared-delete-exercise': removeSharedExercise(Number(btn.dataset.index),Number(btn.dataset.exindex));break;
      case 'open-program-import': showProgramImport(false);break;
      case 'open-shared-program-import': showProgramImport(true);break;
      case 'confirm-program-import': confirmProgramImport();break;
      case 'prev-date': selectedDate=offsetDate(selectedDate,-1);render();break;
      case 'next-date': selectedDate=offsetDate(selectedDate,1);render();break;
      case 'today': selectedDate=today();historyOpen=false;render();break;
      case 'select-day':selectedDayId=id;moveTo('workout');break;
      case 'open-last-workout':if(data.days.some(d=>d.id===id)&&/^\d{4}-\d{2}-\d{2}$/.test(btn.dataset.date||'')){selectedDayId=id;moveTo('workout',btn.dataset.date);}break;
      case 'edit-day':editDay();break;
      case 'add-exercise':exerciseForm(null);break;
      case 'edit-exercise':exerciseForm(getDay().exercises.find(ex=>ex.id===id));break;
      case 'delete-exercise':if(confirm('Bu hareketi programdan silmek istiyor musun? Geçmişteki kayıtların yedekte kalır.')){getDay().exercises=getDay().exercises.filter(ex=>ex.id!==id);save();render();toast('Hareket silindi.');}break;
      case 'start-rest':openRest(btn.dataset.seconds);break;
      case 'stop-rest':timerUntil=0;updateRest();break;
      case 'complete-session':{
        const day=getDay(),s=sessionStats(day);
        if(s.done<1){toast('Önce en az bir seti tamamla.');break;}
        const log=data.workoutLogs[sessionKey()];log.completedAt=new Date().toISOString();save();render();toast('Antrenman kaydedildi! 💪');break;
      }
      case 'favorite-breakfast':{
        if(!confirm('50 g yulaf, 50 g Nesquik gevrek ve 200 ml az yağlı sütü Öğün 1’e ekleyelim mi?'))break;
        addFood(foodById('oats'),50);addFood(foodById('nesquik'),50);addFood(foodById('milk'),200);save();render();toast('Kahvaltı eklendi!');break;
      }
      case 'open-food':foodForm(null);break;
      case 'custom-food':customFoodForm();break;
      case 'food-library':moveTo('food-library');break;
      case 'edit-custom-food':{
        const food=data.customFoods.find(f=>f.id===id);
        if(food)customFoodForm(food);
        break;
      }
      case 'copy-default-food':{
        const food=foodLibrary.find(f=>f.id===id);
        if(food)customFoodForm(null,food);
        break;
      }
      case 'delete-custom-food':{
        const food=data.customFoods.find(f=>f.id===id);
        if(!food)break;
        if(!confirm(`“${food.name}” kütüphaneden silinsin mi? Geçmiş öğün kayıtların korunacak.`))break;
        data.customFoods=data.customFoods.filter(f=>f.id!==id);
        save();render();toast('Besin kütüphaneden silindi.');break;
      }
      case 'edit-food-entry':foodForm(getFoods().find(it=>it.id===id));break;
      case 'delete-food-entry':if(confirm('Bu öğün kaydı silinsin mi?')){data.foodLogs[selectedDate]=getFoods().filter(it=>it.id!==id);save();render();toast('Kayıt silindi.');}break;
      case 'add-weight':weightForm();break;
      case 'apply-estimate':{const estimate=bodyEstimate();if(!estimate || !data.profile.confirmed){toast('Önce vücut analizini hesapla.');break;}data.goals={calories:estimate.calories,protein:estimate.protein};save();render();toast('Kalori ve protein hedeflerin güncellendi!');break;}
      case 'accent':data.accent=id;save();render();toast('Tema güncellendi.');break;
      case 'export':exportBackup();break;
      case 'import':$('#import-file').click();break;
      case 'reset':if(confirm('TÜM kayıtlar silinecek. Önce yedek aldın mı?')&&confirm('Son kararın mı? Bütün veriler sıfırlanacak.')){data=emptyData();selectedDayId=data.days[0].id;selectedDate=today();save();moveTo('home');toast('Veriler sıfırlandı.');}break;
    }
  });
  document.addEventListener('input',e=>{
    if(e.target.id==='food-library-search'){
      const needle=e.target.value.toLocaleLowerCase('tr-TR').trim();
      document.querySelectorAll('[data-food-card]').forEach(row=>{
        row.hidden=!row.dataset.search.includes(needle);
      });
      return;
    }
    if(e.target.closest('#program-import-form')){
      pendingWorkoutImport=null;
      const preview=$('#program-import-preview');
      if(preview)preview.innerHTML='<p class="hint">Metin değişti. Yeniden önizle.</p>';
    }
  });
  document.addEventListener('change',async e=>{
    const target=e.target;
    if(target.id==='program-txt-file'){
      const file=target.files?.[0];if(!file)return;
      if(file.size>120000){toast('Metin dosyası en fazla 120 KB olabilir.');target.value='';return;}
      if(!/\.(txt|md|csv)$/i.test(file.name)){toast('Lütfen .txt, .md veya .csv yükle.');target.value='';return;}
      try{$('#program-text').value=await file.text();pendingWorkoutImport=null;
        $('#program-import-preview').innerHTML='<p class="hint">Dosya okundu. Aktarımı önizle düğmesine bas.</p>';
      }catch(err){toast('Dosya okunamadı.');}return;
    }
    if(target.closest('#program-import-form')){
      pendingWorkoutImport=null;
      $('#program-import-preview').innerHTML='<p class="hint">Seçim değişti. Yeniden önizle.</p>';
      return;
    }
    if(target.id==='date-select'){if(/^\d{4}-\d{2}-\d{2}$/.test(target.value)){selectedDate=target.value;render();}return;}
    if(target.dataset.setField){setValue(target.dataset.exid,target.dataset.setindex,target.dataset.setField,target.type==='checkbox'?target.checked:target.value,target);return;}
  });
  document.addEventListener('submit',e=>{
    const form=e.target.closest('form[data-form]');if(!form)return;e.preventDefault();const fd=new FormData(form);const val=name=>String(fd.get(name)??'').trim();
    switch(form.dataset.form){
      case 'auth': authSubmit(val('email'),val('password'),val('mode'));break;
      case 'program-import-preview': previewProgramImport(form);break;
      case 'password-change': changePassword(val('password1'),val('password2'));break;
      case 'redeem-share': redeemShareCode(val('code'));break;
      case 'shared-day': updateSharedDay(Number(val('index')),val('name'),val('focus'));break;
      case 'shared-exercise': updateSharedExercise(val('dayindex'),val('exindex'),val('name'),val('sets'),val('reps'),val('weight'),val('rest'));break;
      case 'body-profile':{
        const profile={heightCm:number(val('height')),weightKg:number(val('weight')),age:number(val('age')),
          sex:val('sex'),activity:val('activity'),goal:val('goal'),confirmed:true};
        if(!bodyEstimate(profile) || !['sedentary','light','moderate','high'].includes(profile.activity) || !['lose','maintain','gain'].includes(profile.goal)){
          toast('Boy, kilo, yaş ve aktivite bilgilerini kontrol et.');return;
        }
        data.profile=profile;save();render();toast('Analizin hesaplandı. Hedefi uygulamak için aşağıdaki butona bas.');
        break;
      }
      case 'goals': data.goals={calories:val('calories')?Math.max(0,number(val('calories'))):null,protein:val('protein')?Math.max(0,number(val('protein'))):null};save();render();toast('Hedefler kaydedildi.');break;
      case 'edit-day':{const day=getDay();day.name=val('name');day.focus=val('focus')||'Kişisel program';save();closeDialog();render();toast('Gün güncellendi.');break;}
      case 'exercise':{
        const day=getDay(),id=form.dataset.exid;const ex={id:id||uid(),name:val('name'),sets:Math.min(15,Math.max(1,number(val('sets'),3))),reps:val('reps'),weight:val('weight')===''?'':number(val('weight')),rest:Math.min(900,Math.max(10,number(val('rest'),90)))};
        if(!ex.name||!ex.reps){toast('Hareket adı ve tekrar sayısı gerekli.');return;}
        if(id){const i=day.exercises.findIndex(x=>x.id===id);if(i>=0)day.exercises[i]=ex;}else day.exercises.push(ex);
        save();closeDialog();render();toast(id?'Hareket güncellendi.':'Hareket eklendi.');break;
      }
      case 'food-entry':{
        const id=form.dataset.entryid, amount=number(val('amount'));if(amount<=0||amount>10000){toast('Geçerli miktar gir.');return;}
        const meal=val('meal');if(!meals.includes(meal))return;
        if(id){const item=getFoods().find(x=>x.id===id);if(!item)return;item.amount=amount;item.meal=meal;}
        else{const food=foodById(val('foodid'));if(!food){toast('Besin bulunamadı.');return;}addFood(food,amount,meal);}
        save();closeDialog();render();toast(id?'Öğün güncellendi.':'Besin eklendi.');break;
      }
      case 'custom-food':{
        const id=form.dataset.foodid;
        const previous=id?data.customFoods.find(f=>f.id===id):null;
        if(id&&!previous){toast('Düzenlenecek besin bulunamadı.');return;}
        const names=['base','kcal','p','c','f'];
        if(names.some(k=>val(k)===''||!Number.isFinite(Number(val(k)))||Number(val(k))<0)){
          toast('Besin değerleri sıfır veya pozitif sayı olmalı.');return;
        }
        const f={id:id||uid(),name:val('name'),emoji:previous?.emoji||form.dataset.emoji||'🍽️',unit:val('unit'),
          base:Number(val('base')),kcal:Number(val('kcal')),p:Number(val('p')),c:Number(val('c')),f:Number(val('f'))};
        if(!f.name||f.name.length>90||f.base<=0||f.base>10000||f.kcal>10000||['p','c','f'].some(k=>f[k]>1000)||!['g','ml','adet'].includes(f.unit)){
          toast('Besin bilgilerini kontrol et.');return;
        }
        if(previous){
          const index=data.customFoods.findIndex(food=>food.id===id);
          data.customFoods[index]=f;
        }else data.customFoods.push(f);
        save();closeDialog();render();toast(previous?'Besin güncellendi. Geçmiş öğünler korunuyor.':'Besin kütüphanene eklendi.');break;
      }
      case 'weight':{
        const date=val('date'),weight=number(val('weight'));if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||weight<20||weight>400){toast('Geçerli tarih ve kilo gir.');return;}
        data.weightLogs[date]=weight;const dates=Object.keys(data.weightLogs).sort();if(dates.at(-1)===date){data.profile.weightKg=weight;data.profile.confirmed=false;}save();closeDialog();render();toast('Kilo kaydı eklendi. Güncel hedef için analizi yeniden hesapla.');break;
      }
    }
  });
  $('#import-file').addEventListener('change',e=>importBackup(e.target.files?.[0]));
  document.addEventListener('keydown',e=>{if(e.key==='Escape')closeDialog();});
  if('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('./sw.js').catch(()=>{});
  bootCloud();
})();
