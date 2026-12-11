'use strict';
/* My Collections — single-file app: ZIP library, search, IndexedDB data layer, UI */
/* ===== ZIP ===== */
/* Minimal ZIP writer (store) + lazy reader (store/deflate) that slices Blobs, so big backups are not loaded fully in memory. */
const Zip=(()=>{
const T=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;T[n]=c>>>0}
const crc=u=>{let c=-1;for(let i=0;i<u.length;i++)c=T[(c^u[i])&255]^(c>>>8);return(~c)>>>0};
const enc=new TextEncoder(),dec=new TextDecoder();
class Writer{constructor(){this.p=[];this.c=[];this.o=0}
 async add(name,data){const u=data instanceof Blob?new Uint8Array(await data.arrayBuffer()):data,nb=enc.encode(name),cr=crc(u);
  const h=new DataView(new ArrayBuffer(30));h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(6,0x800,true);h.setUint16(12,0x21,true);h.setUint32(14,cr,true);h.setUint32(18,u.length,true);h.setUint32(22,u.length,true);h.setUint16(26,nb.length,true);
  this.p.push(h,nb,u);this.c.push({nb,cr,n:u.length,o:this.o});this.o+=30+nb.length+u.length}
 finish(){let cs=0;for(const e of this.c){const h=new DataView(new ArrayBuffer(46));h.setUint32(0,0x02014b50,true);h.setUint16(4,20,true);h.setUint16(6,20,true);h.setUint16(8,0x800,true);h.setUint16(14,0x21,true);h.setUint32(16,e.cr,true);h.setUint32(20,e.n,true);h.setUint32(24,e.n,true);h.setUint16(28,e.nb.length,true);h.setUint32(42,e.o,true);this.p.push(h,e.nb);cs+=46+e.nb.length}
  const f=new DataView(new ArrayBuffer(22));f.setUint32(0,0x06054b50,true);f.setUint16(8,this.c.length,true);f.setUint16(10,this.c.length,true);f.setUint32(12,cs,true);f.setUint32(16,this.o,true);this.p.push(f);return new Blob(this.p,{type:'application/zip'})}}
async function read(src){const B=src instanceof Blob?src:new Blob([src]),size=B.size,tl=Math.min(size,65557),tail=new DataView(await B.slice(size-tl).arrayBuffer());let e=-1;
 for(let i=tl-22;i>=0;i--)if(tail.getUint32(i,true)===0x06054b50){e=i;break}
 if(e<0)throw new Error('Not a ZIP');const n=tail.getUint16(e+10,true),cs=tail.getUint32(e+12,true),co=tail.getUint32(e+16,true);
 const cb=await B.slice(co,co+cs).arrayBuffer(),d=new DataView(cb),u=new Uint8Array(cb),m={};let p=0;
 for(let i=0;i<n;i++){if(d.getUint32(p,true)!==0x02014b50)throw new Error('Bad ZIP');const nl=d.getUint16(p+28,true),el=d.getUint16(p+30,true),cl=d.getUint16(p+32,true);
  m[dec.decode(u.subarray(p+46,p+46+nl))]={m:d.getUint16(p+10,true),cs:d.getUint32(p+20,true),o:d.getUint32(p+42,true)};p+=46+nl+el+cl}
 return{has:k=>k in m,names:()=>Object.keys(m),async get(k){const x=m[k];if(!x)throw new Error('Missing '+k);const lh=new DataView(await B.slice(x.o,x.o+30).arrayBuffer()),s=x.o+30+lh.getUint16(26,true)+lh.getUint16(28,true),raw=B.slice(s,s+x.cs);
  if(x.m===0)return new Uint8Array(await raw.arrayBuffer());if(x.m===8)return new Uint8Array(await new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());throw new Error('Unsupported ZIP method')}}}
return{Writer,read,crc}})();
/* ===== SEARCH ===== */
/* Global smart search: Arabic / English / French normalization, partial words, typo tolerance, full folder paths. */
const Search=(()=>{
const norm=x=>String(x||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f\u064B-\u065F\u0670\u0640]/g,'').replace(/[إأآٱ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/œ/g,'oe').replace(/æ/g,'ae').replace(/ß/g,'ss');
const tok=x=>norm(x).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
function lev(a,b,m){if(Math.abs(a.length-b.length)>m)return m+1;let p=Array.from({length:b.length+1},(_,i)=>i);
 for(let i=1;i<=a.length;i++){const c=[i];let mn=i;for(let j=1;j<=b.length;j++){const v=Math.min(p[j]+1,c[j-1]+1,p[j-1]+(a[i-1]===b[j-1]?0:1));c[j]=v;if(v<mn)mn=v}if(mn>m)return m+1;p=c}return p[b.length]}
function mt(q,ts,fz){let b=0;for(const x of ts){let s=0;
 if(x===q)s=1;else if(x.startsWith(q))s=.9;else if(x.includes(q))s=.7;
 else if(fz&&q.length>=3){const m=q.length>=7?2:1;if(lev(q,x,m)<=m)s=.6;else if(x.length>q.length&&lev(q,x.slice(0,q.length),m)<=m)s=.45}
 if(s>b){b=s;if(b===1)break}}return b}
const W={n:3,t:2,c:1.5,d:1};
function build(folders,photos){const by={},memo={};folders.forEach(f=>by[f.id]=f);
 const path=id=>{if(id in memo)return memo[id];const a=[];let f=by[id],g=0;while(f&&g++<1000){a.unshift(f.name);f=by[f.parentId]}return memo[id]=a.join(' ')};
 return{folders:folders.map(f=>({c:f,n:tok(f.name)})),docs:photos.map(p=>({p,full:norm(p.name),f:{n:tok(p.name),t:tok((p.keywords||[]).join(' ')),d:tok(p.description),c:tok(path(p.folderId))}}))}}
function query(ix,q,fz){const qs=tok(q);if(!qs.length)return{photos:[],folders:[]};const nq=norm(q).trim(),ph=[],fo=[];
 for(const d of ix.docs){let tot=0;for(const w of qs){let b=0;for(const k in W){const s=mt(w,d.f[k],fz)*W[k];if(s>b)b=s}if(!b){tot=0;break}tot+=b}
  if(tot){if(d.full===nq)tot+=10;else if(d.full.includes(nq))tot+=4;ph.push([tot,d.p])}}
 for(const o of ix.folders){let tot=0;for(const w of qs){const s=mt(w,o.n,fz);if(!s){tot=0;break}tot+=s}if(tot)fo.push([tot,o.c])}
 const f=a=>a.sort((x,y)=>y[0]-x[0]).map(x=>x[1]);return{photos:f(ph),folders:f(fo)}}
return{norm,tok,lev,build,query}})();
/* ===== DATABASE ===== */
/* Data layer: IndexedDB stores "folders", "photos", "settings" + ZIP backup. No DOM access. */
const DB=(()=>{
let db,ver=0;
const E=c=>Object.assign(new Error(c),{code:c});
const uid=()=>crypto.randomUUID?crypto.randomUUID():'id-'+Date.now().toString(36)+Math.random().toString(36).slice(2);
const rq=r=>new Promise((a,b)=>{r.onsuccess=()=>a(r.result);r.onerror=()=>b(r.error)});
const st=(n,m='readonly')=>db.transaction(n,m).objectStore(n);
const tx=(names,f)=>new Promise((a,b)=>{ver++;const x=db.transaction(names,'readwrite');let out;try{out=f(...names.map(n=>x.objectStore(n)))}catch(e){try{x.abort()}catch{}return b(e)}x.oncomplete=()=>a(out);x.onerror=x.onabort=()=>b(x.error||E('tx'))});
function open(){return new Promise((a,b)=>{const r=indexedDB.open('my-collections-folders',1);
 r.onupgradeneeded=()=>{const d=r.result;d.createObjectStore('folders',{keyPath:'id'}).createIndex('parentId','parentId');const p=d.createObjectStore('photos',{keyPath:'id'});p.createIndex('folderId','folderId');p.createIndex('createdAt','createdAt');d.createObjectStore('settings',{keyPath:'key'})};
 r.onsuccess=()=>{db=r.result;db.onversionchange=()=>db.close();a()};r.onerror=()=>b(r.error)})}
const clean=n=>{n=String(n??'').replace(/\s+/g,' ').trim().slice(0,100);if(!n)throw E('empty');return n};
const dup=(fs,name,pid,except)=>fs.some(f=>f.parentId===pid&&f.id!==except&&f.name.toLowerCase()===name.toLowerCase());
const folders=()=>rq(st('folders').getAll());
const byId=fs=>{const m={};fs.forEach(f=>m[f.id]=f);return m};
function descendants(fs,id){const kids={};fs.forEach(f=>{(kids[f.parentId]=kids[f.parentId]||[]).push(f.id)});const out=new Set(),q=[id];while(q.length){for(const c of kids[q.pop()]||[])if(!out.has(c)){out.add(c);q.push(c)}}return out}
function pathOf(by,id){const a=[];let f=by[id],g=0;while(f&&g++<10000){a.unshift(f);f=f.parentId?by[f.parentId]:null}return a}
async function mkFolder(name,parentId=null){name=clean(name);const fs=await folders();if(parentId&&!fs.some(f=>f.id===parentId))throw E('nofolder');if(dup(fs,name,parentId,null))throw E('dup');
 const now=Date.now(),f={id:uid(),name,parentId,createdAt:now,updatedAt:now};await tx(['folders'],s=>s.put(f));return f}
async function renameFolder(id,name){name=clean(name);const fs=await folders(),f=fs.find(x=>x.id===id);if(!f)throw E('nofolder');if(dup(fs,name,f.parentId,id))throw E('dup');f.name=name;f.updatedAt=Date.now();await tx(['folders'],s=>s.put(f));return f}
async function moveFolder(id,newParent){newParent=newParent||null;const fs=await folders(),f=fs.find(x=>x.id===id);if(!f)throw E('nofolder');
 if(newParent){if(newParent===id||descendants(fs,id).has(newParent))throw E('cycle');if(!fs.some(x=>x.id===newParent))throw E('nofolder')}
 if(f.parentId===newParent)return f;if(dup(fs,f.name,newParent,id))throw E('dup');f.parentId=newParent;f.updatedAt=Date.now();await tx(['folders'],s=>s.put(f));return f}
async function folderStats(id){const fs=await folders(),ds=descendants(fs,id);let np=0;for(const x of [id,...ds])np+=await countPhotos(x);return{folders:ds.size,photos:np}}
async function deleteFolder(id){const fs=await folders();if(!fs.some(f=>f.id===id))throw E('nofolder');const ids=[id,...descendants(fs,id)],pk=[];
 for(const x of ids)pk.push(...await rq(st('photos').index('folderId').getAllKeys(x)));
 await tx(['folders','photos'],(f,p)=>{ids.forEach(x=>f.delete(x));pk.forEach(k=>p.delete(k))});return{folders:ids.length-1,photos:pk.length}}
const countPhotos=fid=>rq(st('photos').index('folderId').count(fid));
const kws=k=>[...new Set((Array.isArray(k)?k:[]).map(x=>String(x).trim()).filter(Boolean))];
async function addPhoto(m,blob,thumb){const name=clean(m.name);if(!await rq(st('folders').get(m.folderId)))throw E('nofolder');const now=Date.now();
 const p={id:uid(),folderId:m.folderId,name,description:String(m.description||'').trim(),keywords:kws(m.keywords),imageBlob:blob,thumb:thumb||null,type:blob.type,createdAt:now,updatedAt:now};await tx(['photos'],s=>s.put(p));return p}
async function updatePhoto(id,patch){const p=await rq(st('photos').get(id));if(!p)throw E('nophoto');if('name'in patch)p.name=clean(patch.name);if('description'in patch)p.description=String(patch.description||'').trim();if('keywords'in patch)p.keywords=kws(patch.keywords);p.updatedAt=Date.now();await tx(['photos'],s=>s.put(p));return p}
async function movePhoto(id,folderId){const p=await rq(st('photos').get(id));if(!p)throw E('nophoto');if(!await rq(st('folders').get(folderId)))throw E('nofolder');p.folderId=folderId;p.updatedAt=Date.now();await tx(['photos'],s=>s.put(p));return p}
const deletePhoto=id=>tx(['photos'],s=>s.delete(id));
const photosIn=async fid=>(await rq(st('photos').index('folderId').getAll(fid))).sort((a,b)=>a.createdAt-b.createdAt);
const allPhotos=()=>rq(st('photos').getAll());
const recentPhotos=n=>new Promise((a,b)=>{const out=[],r=st('photos').index('createdAt').openCursor(null,'prev');r.onsuccess=()=>{const c=r.result;if(c&&out.length<n){out.push(c.value);c.continue()}else a(out)};r.onerror=()=>b(r.error)});
async function stats(){const fs=await folders();return{main:fs.filter(f=>!f.parentId).length,total:fs.length,photos:await rq(st('photos').count())}}
async function settings(){const o={};for(const r of await rq(st('settings').getAll()))o[r.key]=r.value;return o}
const setSetting=(key,value)=>tx(['settings'],s=>s.put({key,value}));
const ext=t=>t==='image/png'?'png':t==='image/webp'?'webp':'jpg';
async function exportZip(onp=()=>{}){const fs=await folders(),by=byId(fs),ps=await allPhotos(),w=new Zip.Writer(),tot=ps.length+1;let i=0;const pj=[];
 for(const p of ps){const file=`photos/${p.id}.${ext(p.type)}`;await w.add(file,p.imageBlob);pj.push({id:p.id,folderId:p.folderId,name:p.name,description:p.description,keywords:p.keywords||[],type:p.type,createdAt:p.createdAt,updatedAt:p.updatedAt,createdISO:new Date(p.createdAt).toISOString(),path:pathOf(by,p.folderId).map(f=>f.name).join('/'),file});onp(++i,tot)}
 const fj=fs.map(f=>({id:f.id,name:f.name,parentId:f.parentId,createdAt:f.createdAt,updatedAt:f.updatedAt,path:pathOf(by,f.id).map(x=>x.name).join('/')}));
 await w.add('data.json',new TextEncoder().encode(JSON.stringify({app:'my-collections',format:'folders',version:2,exported:new Date().toISOString(),folders:fj,photos:pj},null,1)));onp(tot,tot);return w.finish()}
async function importZip(file,onp=()=>{},mkThumb=async b=>null){let z,d;
 try{z=await Zip.read(file);d=JSON.parse(new TextDecoder().decode(await z.get('data.json')))}catch{throw E('badzip')}
 if(d.app!=='my-collections'||d.format!=='folders'||!Array.isArray(d.folders)||!Array.isArray(d.photos))throw E('badzip');
 const have=new Set((await folders()).map(f=>f.id)),inFile=new Set(d.folders.map(f=>f.id)),tot=d.photos.length+1;let nf=0,np=0,sk=0,i=0;
 await tx(['folders'],s=>{for(const f of d.folders){if(!f||!f.id||have.has(f.id))continue;s.put({id:f.id,name:String(f.name||'Folder').slice(0,100),parentId:f.parentId&&f.parentId!==f.id&&(have.has(f.parentId)||inFile.has(f.parentId))?f.parentId:null,createdAt:f.createdAt||Date.now(),updatedAt:f.updatedAt||Date.now()});nf++}});
 for(const f of d.folders)if(f&&f.id)have.add(f.id);onp(++i,tot);
 for(const p of d.photos){try{
  if(!p||!p.id||!have.has(p.folderId)||!z.has(p.file)||await rq(st('photos').getKey(p.id))){sk++}
  else{const blob=new Blob([await z.get(p.file)],{type:p.type||'image/jpeg'}),th=await mkThumb(blob);
   await tx(['photos'],s=>s.put({id:p.id,folderId:p.folderId,name:String(p.name||'Photo').slice(0,120),description:p.description||'',keywords:kws(p.keywords),imageBlob:blob,thumb:th||null,type:blob.type,createdAt:p.createdAt||Date.now(),updatedAt:p.updatedAt||Date.now()}));np++}}
  catch(e){if(e&&e.name==='QuotaExceededError')throw e;sk++}onp(++i,tot)}
 return{folders:nf,photos:np,skipped:sk}}
return{open,E,folders,byId,descendants,pathOf,mkFolder,renameFolder,moveFolder,folderStats,deleteFolder,countPhotos,addPhoto,updatePhoto,movePhoto,deletePhoto,photosIn,allPhotos,recentPhotos,stats,settings,setSetting,exportZip,importZip,get ver(){return ver}};
})();
/* ===== UI ===== */
const $=(s,r=document)=>r.querySelector(s);
const T={
en:{app:'My Collections',home:'Home',folders:'Folders',settings:'Settings',mainF:'Main folders',totalF:'All folders',photos:'photos',subf:'subfolders',recentP:'Recently added photos',recentF:'Recently opened folders',newF:'New folder',newSub:'New subfolder',gsearch:'Search photos, keywords, folders…',smart:'Tolerate spelling mistakes',name:'Folder name',rename:'Rename',move:'Move',del:'Delete',cancel:'Cancel',save:'Save',camera:'Camera',gallery:'Gallery',empty:'Nothing here yet.',noRes:'No results.',resP:'Photos',resF:'Folders',pname:'Photo name',pdesc:'Description (optional)',pkeys:'Keywords, separated by commas (optional)',newp:'Photo',editp:'Edit photo details',moveTo:'Move to…',top:'Top level (main folders)',cur:'(current)',delF:'Delete this folder with',and:'and',cantUndo:'This cannot be undone.',delP:'Delete this photo? This cannot be undone.',lang:'Language',theme:'Theme',dark:'Dark',light:'Light',storage:'Storage',used:'Used',persist:'Persistent storage',yes:'Granted',no:'Not granted (browser may clear data under pressure)',backup:'Backup & restore',exp:'Export ZIP',imp:'Import ZIP',exported:'Export finished',imported:'Import finished',added:'photos added',skipped:'skipped',saved:'Saved',moved:'Moved',quota:'Storage is full or unavailable.',fail:'Failed',badType:'Only JPG, PNG and WEBP are supported.',e_dup:'A folder with this name already exists here.',e_cycle:'A folder cannot be moved into itself or its subfolders.',e_empty:'Name is required.',e_nofolder:'Folder not found.',e_nophoto:'Photo not found.',e_badzip:'Invalid or unsupported backup file.',noPhotosHere:'No photos here. Use Camera or Gallery.',up:'Up'},
ar:{app:'مجموعاتي',home:'الرئيسية',folders:'المجلدات',settings:'الإعدادات',mainF:'المجلدات الرئيسية',totalF:'كل المجلدات',photos:'صور',subf:'مجلدات فرعية',recentP:'أحدث الصور المضافة',recentF:'المجلدات المفتوحة مؤخراً',newF:'مجلد جديد',newSub:'مجلد فرعي جديد',gsearch:'ابحث في الصور والكلمات المفتاحية والمجلدات…',smart:'تحمّل الأخطاء الإملائية',name:'اسم المجلد',rename:'إعادة تسمية',move:'نقل',del:'حذف',cancel:'إلغاء',save:'حفظ',camera:'الكاميرا',gallery:'المعرض',empty:'لا يوجد شيء هنا بعد.',noRes:'لا توجد نتائج.',resP:'الصور',resF:'المجلدات',pname:'اسم الصورة',pdesc:'الوصف (اختياري)',pkeys:'كلمات مفتاحية، افصل بينها بفاصلة (اختياري)',newp:'صورة',editp:'تعديل بيانات الصورة',moveTo:'نقل إلى…',top:'المستوى الأعلى (مجلدات رئيسية)',cur:'(الحالي)',delF:'حذف هذا المجلد مع',and:'و',cantUndo:'لا يمكن التراجع.',delP:'حذف هذه الصورة؟ لا يمكن التراجع.',lang:'اللغة',theme:'المظهر',dark:'داكن',light:'فاتح',storage:'التخزين',used:'المستخدم',persist:'التخزين الدائم',yes:'مفعّل',no:'غير مفعّل (قد يمسح المتصفح البيانات عند امتلاء الذاكرة)',backup:'النسخ الاحتياطي والاستعادة',exp:'تصدير ZIP',imp:'استيراد ZIP',exported:'اكتمل التصدير',imported:'اكتمل الاستيراد',added:'صور أضيفت',skipped:'تم تخطي',saved:'تم الحفظ',moved:'تم النقل',quota:'مساحة التخزين ممتلئة أو غير متاحة.',fail:'فشل',badType:'الصيغ المدعومة: JPG وPNG وWEBP فقط.',e_dup:'يوجد مجلد بهذا الاسم هنا بالفعل.',e_cycle:'لا يمكن نقل المجلد إلى نفسه أو إلى مجلداته الفرعية.',e_empty:'الاسم مطلوب.',e_nofolder:'المجلد غير موجود.',e_nophoto:'الصورة غير موجودة.',e_badzip:'ملف النسخ الاحتياطي غير صالح.',noPhotosHere:'لا توجد صور هنا. استخدم الكاميرا أو المعرض.',up:'أعلى'}};
const S={lang:(navigator.language||'').startsWith('ar')?'ar':'en',theme:'',smart:true,recent:[]};
const s={v:'home',fid:null,q:'',vl:[],vi:0,pl:[]};
const t=k=>T[S.lang][k]||T.en[k]||k;
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let FS=[],FM={},urls=[],tok=0,vurl=null,idx=null;
const u=b=>{const x=URL.createObjectURL(b);urls.push(x);return x};
const revoke=()=>{urls.forEach(x=>URL.revokeObjectURL(x));urls=[]};
const toast=m=>{const e=$('#toast');e.textContent=m;e.style.display='block';clearTimeout(toast.h);toast.h=setTimeout(()=>e.style.display='none',3500)};
const fail=e=>{console.error(e);toast(e&&e.code&&T.en['e_'+e.code]?t('e_'+e.code):e&&(e.name==='QuotaExceededError'||/quota/i.test(e.message||''))?t('quota'):t('fail')+(e&&e.message?': '+e.message:''))};
const modal=h=>{$('#modal').innerHTML=`<div class=mb><div class=md>${h}</div></div>`};
const closeM=()=>{$('#modal').innerHTML='';$('#modal').onclick=null};
const ask=(msg,label)=>new Promise(r=>{modal(`<p>${esc(msg)}</p><div class=row><button class=btn data-x=0>${t('cancel')}</button><button class="btn danger" data-x=1>${label||t('del')}</button></div>`);$('#modal').onclick=e=>{const b=e.target.closest('[data-x]');if(b){closeM();r(b.dataset.x==='1')}}});
const progress=l=>modal(`<h3>${esc(l)}</h3><progress id=pb max=100 value=0></progress>`);
const prog=(a,b)=>{const p=$('#pb');if(p)p.value=b?a*100/b:100};
const okT=f=>/^image\/(jpeg|png|webp)$/.test(f.type)||/\.(jpe?g|png|webp)$/i.test(f.name);
const mime=f=>/png/i.test(f.type)||/\.png$/i.test(f.name)?'image/png':/webp/i.test(f.type)||/\.webp$/i.test(f.name)?'image/webp':'image/jpeg';
async function mkThumb(b,max=360){try{const i=await createImageBitmap(b),k=Math.min(1,max/Math.max(i.width,i.height)),c=document.createElement('canvas');c.width=Math.round(i.width*k);c.height=Math.round(i.height*k);c.getContext('2d').drawImage(i,0,0,c.width,c.height);i.close&&i.close();return await new Promise(r=>c.toBlob(r,'image/jpeg',.8))||b}catch{return b}}
const parseTags=x=>[...new Set(String(x).split(/[,،;\n]+/).map(v=>v.trim()).filter(Boolean))];
const pathStr=id=>DB.pathOf(FM,id).map(f=>f.name).join(' / ');
const byName=(a,b)=>a.name.localeCompare(b.name,S.lang);
const kw=p=>(p.keywords||[]).length?`<div class=tgs>${p.keywords.map(x=>`<span class=tg>#${esc(x)}</span>`).join('')}</div>`:'';
const thumb=p=>u(p.thumb||p.imageBlob);
const getIdx=async()=>{if(!idx||idx.v!==DB.ver){const v=DB.ver,x=Search.build(await DB.folders(),await DB.allPhotos());idx={v,x}}return idx.x};
const noteRecent=async id=>{S.recent=[id,...(S.recent||[]).filter(x=>x!==id)].slice(0,6);try{await DB.setSetting('recent',S.recent)}catch{}};
const setS=async(k,v)=>{S[k]=v;try{await DB.setSetting(k,v)}catch(e){fail(e)}};

/* ---------- forms ---------- */
const nameForm=(title,val='')=>new Promise(r=>{modal(`<h3>${esc(title)}</h3><input id=nn type=text maxlength=100 value="${esc(val)}" placeholder="${t('name')}"><div class=row><button class=btn data-x=0>${t('cancel')}</button><button class="btn pri" data-x=1>${t('save')}</button></div>`);
 const go=()=>{const v=$('#nn').value.trim();if(!v)return toast(t('e_empty'));closeM();r(v)};
 $('#modal').onclick=e=>{const b=e.target.closest('[data-x]');if(!b)return;if(b.dataset.x==='1')go();else{closeM();r(null)}};$('#nn').onkeydown=e=>{if(e.key==='Enter')go()};$('#nn').focus()});
const pform=o=>new Promise(r=>{modal(`<h3>${esc(o.title)}</h3>${o.src?`<img src="${o.src}" alt="" style="width:100%;max-height:200px;object-fit:contain;border-radius:12px;margin-bottom:10px">`:''}<input id=pn type=text maxlength=120 placeholder="${t('pname')} *" value="${esc(o.name)}"><textarea id=pd rows=2 placeholder="${t('pdesc')}">${esc(o.description)}</textarea><input id=pk type=text placeholder="${t('pkeys')}" value="${esc(o.keywords.join(', '))}"><div class=row><button class=btn data-x=0>${t('cancel')}</button><button class="btn pri" data-x=1>${t('save')}</button></div>`);
 $('#modal').onclick=e=>{const b=e.target.closest('[data-x]');if(!b)return;if(b.dataset.x==='1'){const name=$('#pn').value.trim();if(!name)return toast(t('e_empty'));const v={name,description:$('#pd').value.trim(),keywords:parseTags($('#pk').value)};closeM();r(v)}else{closeM();r(null)}}});
/* folder picker: resolves to folder id, '' (top level) or undefined (cancelled) */
const pick=({title,exclude=new Set(),root=false,cur=null})=>new Promise(r=>{const kids={};FS.forEach(f=>(kids[f.parentId||'']=kids[f.parentId||'']||[]).push(f));let h='';
 const walk=(pid,d)=>(kids[pid]||[]).sort(byName).forEach(f=>{const off=exclude.has(f.id);h+=`<button class=btn data-x="${f.id}" ${off?'disabled':''} style="padding-inline-start:${12+d*18}px">📁 ${esc(f.name)}${f.id===cur?' '+t('cur'):''}</button>`;walk(f.id,d+1)});
 walk('',0);modal(`<h3>${esc(title)}</h3><div class=tr>${root?`<button class=btn data-x="">🏠 ${t('top')}</button>`:''}${h||(root?'':`<p class=empty>${t('empty')}</p>`)}</div><button class=btn data-x="__c">${t('cancel')}</button>`);
 $('#modal').onclick=e=>{const b=e.target.closest('[data-x]');if(!b||b.disabled)return;closeM();r(b.dataset.x==='__c'?undefined:b.dataset.x)}});

/* ---------- views ---------- */
const rrow=f=>`<div class=fr data-act=openf data-id="${f.id}"><span class=fi>📁</span><div class=fm><b>${esc(f.name)}</b><small>${esc(pathStr(f.id))}</small></div></div>`;
async function searchHtml(){const q=s.q.trim();if(!q)return'';const r=Search.query(await getIdx(),q,S.smart);if(!r.photos.length&&!r.folders.length)return`<p class=empty>${t('noRes')}</p>`;
 return(r.folders.length?`<h3>${t('resF')}</h3>`+r.folders.slice(0,20).map(rrow).join(''):'')+(r.photos.length?`<h3>${t('resP')} (${r.photos.length})</h3>`+r.photos.slice(0,80).map(p=>`<div class=sr data-act=sres data-id="${p.id}" data-f="${p.folderId}"><img src="${thumb(p)}" alt=""><div><b>${esc(p.name)}</b><small>📁 ${esc(pathStr(p.folderId))}</small>${p.description?`<small>${esc(p.description)}</small>`:''}${kw(p)}</div></div>`).join(''):'')}
async function homeV(){const st=await DB.stats(),rp=await DB.recentPhotos(12),rf=(S.recent||[]).map(id=>FM[id]).filter(Boolean),q=s.q.trim();
 return `<h1>${t('app')}</h1><input id=q type=search placeholder="${t('gsearch')}" value="${esc(s.q)}"><div class=chips><button class="chip ${S.smart?'on':''}" data-act=smart>${S.smart?'✓ ':''}${t('smart')}</button></div><div id=res>${await searchHtml()}</div>
<div id=dash ${q?'hidden':''}><div class=stats><div><b>${st.main}</b>${t('mainF')}</div><div><b>${st.total}</b>${t('totalF')}</div><div><b>${st.photos}</b>${t('photos')}</div></div>
<div class=row><button class="btn pri" data-act=newroot>📁＋ ${t('newF')}</button></div>${rf.length?`<h3>${t('recentF')}</h3>${rf.map(rrow).join('')}`:''}
<h3>${t('recentP')}</h3>${rp.length?`<div class=pg>${rp.map(p=>`<img data-act=sres data-id="${p.id}" data-f="${p.folderId}" src="${thumb(p)}" alt="${esc(p.name)}">`).join('')}</div>`:`<p class=empty>${t('empty')}</p>`}</div>`}
async function frow(f){const kids=FS.filter(x=>x.parentId===f.id).length,np=await DB.countPhotos(f.id);
 return `<div class=fr data-act=openf data-id="${f.id}"><span class=fi>📁</span><div class=fm><b>${esc(f.name)}</b><small>${kids} ${t('subf')} · ${np} ${t('photos')}</small></div><button class=ib data-act=fmenu data-id="${f.id}" aria-label="menu">⋮</button></div>`}
async function foldV(){if(s.fid&&!FM[s.fid])s.fid=null;const path=DB.pathOf(FM,s.fid),subs=FS.filter(f=>(f.parentId||null)===s.fid).sort(byName),ps=s.fid?await DB.photosIn(s.fid):[];s.pl=ps;
 const cr=`<div class=crumbs><button data-act=openf data-id="">🏠 ${t('folders')}</button>${path.map(f=>`<span class=sep>›</span><button data-act=openf data-id="${f.id}">${esc(f.name)}</button>`).join('')}</div>`;
 const top=s.fid?`<div class=bar><button class="ib flip" data-act=openf data-id="${FM[s.fid].parentId||''}" aria-label="${t('up')}">←</button><h1>${esc(FM[s.fid].name)}</h1><button class=ib data-act=fmenu data-id="${s.fid}" aria-label="menu">⋮</button></div>`:`<h1>${t('folders')}</h1>`;
 return top+cr+`<div class=row><button class="btn pri" data-act=newf>📁＋ ${t(s.fid?'newSub':'newF')}</button></div>`+(s.fid?`<div class=row><button class=btn data-act=cam>📷 ${t('camera')}</button><button class=btn data-act=gal>🖼 ${t('gallery')}</button></div>`:'')
 +(await Promise.all(subs.map(frow))).join('')+(ps.length?`<div class=pg>${ps.map((p,i)=>`<img data-act=view data-i=${i} src="${thumb(p)}" alt="${esc(p.name)}">`).join('')}</div>`:(s.fid&&!subs.length?`<p class=empty>${t('noPhotosHere')}</p>`:!s.fid&&!subs.length?`<p class=empty>${t('empty')}</p>`:''))}
const fmt=n=>n>1e9?(n/1e9).toFixed(2)+' GB':(n/1e6).toFixed(1)+' MB';
async function setV(){let e={},pe=false;try{e=await navigator.storage.estimate()}catch{}try{pe=await navigator.storage.persisted()}catch{}const st=await DB.stats(),dk=document.documentElement.dataset.theme==='dark';
 return `<h1>${t('settings')}</h1><div class=set><h3>${t('lang')}</h3><div class=row><button class="btn ${S.lang==='en'?'pri':''}" data-act=lang data-k=en>English</button><button class="btn ${S.lang==='ar'?'pri':''}" data-act=lang data-k=ar>العربية</button></div></div>
<div class=set><h3>${t('theme')}</h3><div class=row><button class="btn ${dk?'':'pri'}" data-act=theme data-k=light>☀ ${t('light')}</button><button class="btn ${dk?'pri':''}" data-act=theme data-k=dark>🌙 ${t('dark')}</button></div></div>
<div class=set><h3>${t('storage')}</h3><p class=muted>${t('totalF')}: ${st.total} · ${t('photos')}: ${st.photos}</p><p class=muted>${t('used')}: ${e.usage!=null?fmt(e.usage)+(e.quota?' / '+fmt(e.quota):''):'—'}</p><p class=muted>${t('persist')}: ${pe?'✅ '+t('yes'):'⚠ '+t('no')}</p></div>
<div class=set><h3>${t('backup')}</h3><div class=row><button class="btn pri" data-act=exp>⬇ ${t('exp')}</button><button class=btn data-act=imp>⬆ ${t('imp')}</button></div></div>`}
async function render(){const k=++tok;revoke();let h;
 try{FS=await DB.folders();FM=DB.byId(FS);h=s.v==='fold'?await foldV():s.v==='set'?await setV():await homeV()}catch(e){return fail(e)}
 if(k!==tok)return;$('#view').innerHTML=h;document.querySelectorAll('#nav button').forEach(b=>b.classList.toggle('on',b.dataset.v===s.v))}
function chrome(){document.documentElement.lang=S.lang;document.documentElement.dir=S.lang==='ar'?'rtl':'ltr';document.title=t('app');
 document.documentElement.dataset.theme=S.theme||(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light');
 $('#nav').innerHTML=[['home','🏠','home'],['fold','📁','folders'],['set','⚙','settings']].map(([v,i,k])=>`<button data-act=nav data-v=${v}><i>${i}</i>${t(k)}</button>`).join('')}

/* ---------- photos ---------- */
async function addFiles(files,fid){files=[...files];const good=files.filter(okT);if(good.length<files.length)toast(t('badType'));let n=0;
 for(let i=0;i<good.length;i++){const f=good[i],src=URL.createObjectURL(f);
  const r=await pform({title:good.length>1?`${t('newp')} ${i+1}/${good.length}`:t('newp'),src,name:'',description:'',keywords:[]});URL.revokeObjectURL(src);if(!r)break;
  try{const b=new Blob([await f.arrayBuffer()],{type:mime(f)});await DB.addPhoto({folderId:fid,...r},b,await mkThumb(b));n++}catch(e){fail(e);break}}
 if(n)toast(`${n} ${t('added')}`);render()}
async function openPhoto(id,fid){s.v='fold';s.fid=fid;await noteRecent(fid);await render();s.vl=s.pl;s.vi=s.pl.findIndex(p=>p.id===id);if(s.vi>=0)showV()}
async function showV(){const p=s.vl[s.vi];if(!p)return;if(vurl)URL.revokeObjectURL(vurl);vurl=URL.createObjectURL(p.imageBlob);
 $('#viewer').innerHTML=`<div class=vt><button data-act=vc aria-label=close>✕</button><span>${s.vi+1}/${s.vl.length}</span><button style="visibility:hidden"></button></div><div id=vs><img id=vimg src="${vurl}" alt=""></div><div class=vn><b>${esc(p.name)}</b><div>📁 ${esc(pathStr(p.folderId))}</div>${p.description?`<div>${esc(p.description)}</div>`:''}${kw(p)}</div><div class=vb><button data-act=vp>‹</button><button data-act=vedit>✎</button><button data-act=vmv>⇄</button><button data-act=vdel>🗑</button><button data-act=vn>›</button></div>`;
 $('#viewer').hidden=false;zoom()}
function closeV(){$('#viewer').hidden=true;$('#viewer').innerHTML='';if(vurl)URL.revokeObjectURL(vurl);vurl=null;render()}
function zoom(){const im=$('#vimg'),bx=$('#vs');let z={s:1,x:0,y:0},g=null,last=0;const ap=()=>{if(z.s<=1)z.x=z.y=0;im.style.transform=`translate(${z.x}px,${z.y}px) scale(${z.s})`};
 const d=q=>Math.hypot(q[0].clientX-q[1].clientX,q[0].clientY-q[1].clientY);
 bx.ontouchstart=e=>{if(e.touches.length===2)g={d:d(e.touches),s:z.s};else{g={x:e.touches[0].clientX-z.x,y:e.touches[0].clientY-z.y};const n=Date.now();if(n-last<300){z={s:z.s>1?1:2.5,x:0,y:0};ap()}last=n}};
 bx.ontouchmove=e=>{if(!g)return;e.preventDefault();if(e.touches.length===2&&g.d)z.s=Math.min(6,Math.max(1,g.s*d(e.touches)/g.d));else if(z.s>1&&g.x!==undefined&&e.touches.length===1){z.x=e.touches[0].clientX-g.x;z.y=e.touches[0].clientY-g.y}ap()};
 bx.ontouchend=()=>{g=null};bx.onwheel=e=>{e.preventDefault();z.s=Math.min(6,Math.max(1,z.s*(e.deltaY<0?1.15:.87)));ap()};bx.ondblclick=()=>{z={s:z.s>1?1:2.5,x:0,y:0};ap()}}
const step=d=>{if(!s.vl.length)return;s.vi=(s.vi+d+s.vl.length)%s.vl.length;showV()};
const afterRemove=()=>{s.vl.splice(s.vi,1);if(!s.vl.length)return closeV();s.vi%=s.vl.length;showV()};

/* ---------- backup ---------- */
async function saveBlob(b,name){const C=window.Capacitor&&window.Capacitor.Plugins;
 if(C&&C.Filesystem&&C.Share){const data=await new Promise((a,r)=>{const f=new FileReader();f.onload=()=>a(String(f.result).split(',')[1]);f.onerror=()=>r(f.error);f.readAsDataURL(b)});const w=await C.Filesystem.writeFile({path:name,data,directory:'CACHE'});await C.Share.share({title:name,url:w.uri});return}
 const a=document.createElement('a');a.href=URL.createObjectURL(b);a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000)}
async function doExport(){try{progress(t('exp'));const b=await DB.exportZip(prog);await saveBlob(b,`my-collections-${new Date().toISOString().slice(0,10)}.zip`);closeM();toast(t('exported'))}catch(e){closeM();fail(e)}}
async function doImport(f){try{progress(t('imp'));const r=await DB.importZip(f,prog,mkThumb);closeM();toast(`${t('imported')}: ${r.folders} ${t('subf')}, ${r.photos} ${t('photos')}, ${r.skipped} ${t('skipped')}`)}catch(e){closeM();fail(e)}render()}

/* ---------- events ---------- */
const sheet=id=>modal(`<h3>📁 ${esc(FM[id].name)}</h3><div class=sheet><button class=btn data-act=fren data-id="${id}">✎ ${t('rename')}</button><button class=btn data-act=fmov data-id="${id}">⇄ ${t('move')}</button><button class="btn danger" data-act=fdel data-id="${id}">🗑 ${t('del')}</button><button class=btn data-act=mc>${t('cancel')}</button></div>`);
document.addEventListener('click',async e=>{const el=e.target.closest('[data-act]');if(!el)return;const a=el.dataset.act,id=el.dataset.id;
 try{switch(a){
 case'nav':s.v=el.dataset.v;return render();
 case'openf':s.v='fold';s.fid=id||null;if(id)await noteRecent(id);return render();
 case'smart':await setS('smart',!S.smart);return render();
 case'newroot':case'newf':{const n=await nameForm(t(a==='newf'&&s.fid?'newSub':'newF'));if(n==null)return;await DB.mkFolder(n,a==='newf'?s.fid:null);if(a==='newroot')s.q='';return render()}
 case'fmenu':return sheet(id);case'mc':return closeM();
 case'fren':{closeM();const n=await nameForm(t('rename'),FM[id].name);if(n==null)return;await DB.renameFolder(id,n);return render()}
 case'fmov':{closeM();const f=FM[id],ex=new Set([id,...DB.descendants(FS,id)]),to=await pick({title:t('moveTo'),exclude:ex,root:true,cur:f.parentId});if(to===undefined)return;await DB.moveFolder(id,to||null);toast(t('moved'));return render()}
 case'fdel':{closeM();const f=FM[id],stt=await DB.folderStats(id);if(!await ask(`${t('delF')} ${stt.folders} ${t('subf')} ${t('and')} ${stt.photos} ${t('photos')}? ${t('cantUndo')}`))return;
  const gone=new Set([id,...DB.descendants(FS,id)]);await DB.deleteFolder(id);if(gone.has(s.fid))s.fid=f.parentId||null;return render()}
 case'cam':$('#cam').click();return;case'gal':$('#gal').click();return;
 case'view':s.vl=s.pl;s.vi=+el.dataset.i;return showV();
 case'sres':return openPhoto(id,el.dataset.f);
 case'vc':return closeV();case'vp':return step(-1);case'vn':return step(1);
 case'vedit':{const p=s.vl[s.vi],r=await pform({title:t('editp'),src:vurl,name:p.name,description:p.description||'',keywords:p.keywords||[]});if(r){Object.assign(p,await DB.updatePhoto(p.id,r));toast(t('saved'));showV()}return}
 case'vmv':{const p=s.vl[s.vi],to=await pick({title:t('moveTo'),exclude:new Set([p.folderId]),cur:p.folderId});if(!to)return;await DB.movePhoto(p.id,to);toast(t('moved'));afterRemove();return}
 case'vdel':if(await ask(t('delP'))){await DB.deletePhoto(s.vl[s.vi].id);afterRemove()}return;
 case'lang':await setS('lang',el.dataset.k);chrome();return render();
 case'theme':await setS('theme',el.dataset.k);chrome();return render();
 case'exp':return doExport();case'imp':$('#imp').click();return}}catch(err){fail(err)}});
let qh;document.addEventListener('input',e=>{if(e.target.id!=='q')return;s.q=e.target.value;clearTimeout(qh);qh=setTimeout(async()=>{const r=$('#res');if(!r)return;try{r.innerHTML=await searchHtml();$('#dash').hidden=!!s.q.trim()}catch(err){fail(err)}},120)});
for(const i of['cam','gal'])$('#'+i).onchange=e=>{const f=e.target.files;if(f.length&&s.fid)addFiles(f,s.fid);e.target.value=''};
$('#imp').onchange=e=>{const f=e.target.files[0];e.target.value='';if(f)doImport(f)};
(async()=>{try{await DB.open();Object.assign(S,await DB.settings())}catch(e){$('#view').textContent='IndexedDB unavailable: '+(e&&e.message);return}
 chrome();try{if(navigator.storage&&navigator.storage.persist)await navigator.storage.persist()}catch{}
 if('serviceWorker'in navigator)navigator.serviceWorker.register('service-worker.js').catch(()=>{});render()})();
