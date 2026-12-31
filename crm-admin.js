import { config, MANAGERS } from './firebase-config.js';

const CDN = 'https://www.gstatic.com/firebasejs/10.12.2/';
const [{initializeApp}, A, F] = await Promise.all([
  import(CDN+'firebase-app.js'), import(CDN+'firebase-auth.js'), import(CDN+'firebase-firestore.js')
]);
const app = initializeApp(config);
if (config.appCheckSiteKey) {
 try {
  const AC = await import(CDN+'firebase-app-check.js');
  AC.initializeAppCheck(app, {
   provider: new AC.ReCaptchaV3Provider(config.appCheckSiteKey),
   isTokenAutoRefreshEnabled: true
  });
 } catch (appCheckError) {
  console.error('Firebase App Check initialization failed:', appCheckError);
 }
}
const auth = A.getAuth(app), db = F.getFirestore(app);
const $ = id => document.getElementById(id);
const state = {user:null,admin:false,manager:false,teamAdmin:false,canEdit:false,role:'',inbox:[],leads:[],team:[],view:'dashboard',quickFilter:'',selected:null,selectedType:null,prefs:{},unsubs:[],toastTimer:null,whatsapp:false,siteContent:null,siteContentPublished:false,popups:[],popupEditingId:null,popupImageData:'',popupElements:[],popupBackground:'navy'};
const statuses = {new:'חדש',contacted:'נוצר קשר',waiting_docs:'ממתין למסמכים',docs_received:'מסמכים התקבלו',review:'בדיקת תיק',offer:'הצעה נשלחה',waiting_client:'ממתין להחלטת לקוח',bank_process:'בתהליך מול הבנק',done:'הושלם',closed:'נסגר / לא רלוונטי'};
const esc = v => String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const manager = email => MANAGERS.some(x=>x.toLowerCase()===(email||'').toLowerCase());
const date = v => { if(!v)return null; const d=v?.toDate?v.toDate():new Date(v); return isNaN(d.getTime())?null:d; };
const dateText = v => date(v)?.toLocaleString('he-IL',{dateStyle:'short',timeStyle:'short'}) || 'טרם עודכן';
const dayText = v => date(v)?.toLocaleDateString('he-IL') || 'ללא תאריך';
const toast = msg => { $('toast').textContent=msg; $('toast').classList.remove('hidden'); clearTimeout(state.toastTimer); state.toastTimer=setTimeout(()=>$('toast').classList.add('hidden'),3800); };
const fail = (msg,e) => { console.error(msg,e); toast(msg+(e?.message?' '+e.message:'')); };
const norm = x => ({name:x.fullName||x.name||'פנייה ללא שם',phone:x.phone||'',email:x.customerEmail||x.email||'',topic:x.topic||'לא צוין',bank:x.bank||'לא צוין',notes:x.notes||'',details:x.details||''});
const openStatus = x => !['done','closed'].includes(x.status||'new');
const overdue = x => {const d=date(x.followUpAt);return !!d&&openStatus(x)&&d<new Date(new Date().setHours(0,0,0,0));};
const today = x => {const d=date(x.followUpAt),n=new Date();return !!d&&openStatus(x)&&d.toDateString()===n.toDateString();};
const stamp = () => F.serverTimestamp();
const ref = (col,id) => F.doc(db,col,id);
const getRow = (type,id) => (type==='inbox'?state.inbox:state.leads).find(x=>x.id===id);
function showLogin(error=''){ $('loginScreen').classList.remove('hidden');$('app').classList.add('hidden');$('loginError').textContent=error; }
function showApp(){ $('loginScreen').classList.add('hidden');$('app').classList.remove('hidden');$('currentUser').textContent=state.user?.email||'';$('dateLabel').textContent=new Date().toLocaleDateString('he-IL',{weekday:'long',day:'numeric',month:'long',year:'numeric'}); }
function stop(){state.unsubs.forEach(fn=>fn());state.unsubs=[];}
function setView(view){
  if(view==='site'&&!state.manager){toast('הגדרות האתר זמינות למנהלי־על בלבד.');return;}if(view==='team'&&!state.teamAdmin){toast('ניהול צוות זמין למנהלי צוות ומנהלי־על.');return;}
  state.view=view;
  const ids={dashboard:'dashboardView',inbox:'listView',leads:'listView',tasks:'tasksView',archive:'archiveView',trash:'trashView',team:'teamView',personal:'personalView',site:'siteView'};
  Object.values(ids).forEach(id=>$(id).classList.add('hidden'));
  $(ids[view]).classList.remove('hidden');
  document.querySelectorAll('[data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===view));
  if(view==='inbox'||view==='leads'){$('listHeading').textContent=view==='inbox'?'תיבת פניות':'רשימת לידים';$('listSub').textContent=view==='inbox'?'פניות חדשות שהתקבלו מהאתר.':'תיקים שנשמרו ומנוהלים במערכת.';$('listCaption').textContent=view==='inbox'?'פניות שהתקבלו':'לקוחות שנשמרו כלידים';$('filterStatus').classList.toggle('hidden',view==='inbox');$('filterOwner').classList.toggle('hidden',view==='inbox');$('filterPriority').classList.toggle('hidden',view==='inbox');renderList();}
  if(view==='dashboard')renderDashboard();
  if(view==='tasks')renderTasks();
  if(view==='archive')renderArchive();
  if(view==='trash')renderTrash();
  if(view==='team')renderTeam();
  if(view==='personal')loadPrefsToForm();
  if(view==='site'){paintSiteSetting();renderPopupList();}
}
function activeRows(){return state.view==='inbox'?state.inbox.filter(x=>!x.savedLeadId&&!x.archivedAt&&!x.deletedAt):state.leads.filter(x=>!x.archivedAt&&!x.deletedAt);}
function filteredRows(){
 let rows=activeRows(),q=$('search').value.trim().toLowerCase(),s=$('filterStatus').value,o=$('filterOwner').value,p=$('filterPriority').value;
 if(state.view==='leads'){if(s)rows=rows.filter(x=>(x.status||'new')===s);if(o)rows=rows.filter(x=>(x.assignedTo||'')===o);if(p)rows=rows.filter(x=>(x.priority||'normal')===p);}
 if(state.quickFilter==='unassigned')rows=rows.filter(x=>!x.assignedTo);
 if(state.quickFilter==='overdue')rows=rows.filter(overdue);
 if(state.quickFilter==='today')rows=rows.filter(today);
 if(state.view==='tasks'){rows=rows.filter(x=>openStatus(x)&&x.followUpAt);}
 return rows.filter(x=>{const d=norm(x);return !q||[d.name,d.phone,d.email,d.topic,d.bank,d.notes,d.details,x.nextAction,x.assignedTo].join(' ').toLowerCase().includes(q);});
}
function fillFilters(){
 const owners=[...new Set([...state.leads.map(x=>x.assignedTo),...MANAGERS,...state.team.map(x=>x.id)].filter(Boolean))];
 $('filterOwner').innerHTML='<option value="">כל האחראים</option>'+owners.map(x=>'<option value="'+esc(x)+'">'+esc(x)+'</option>').join('');
 $('taskOwner').innerHTML='<option value="">כל האחראים</option>'+owners.map(x=>'<option value="'+esc(x)+'">'+esc(x)+'</option>').join('');
 $('filterStatus').innerHTML='<option value="">כל הסטטוסים</option>'+Object.entries(statuses).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('');
}
function renderMetrics(){
 const inbox=state.inbox.filter(x=>!x.savedLeadId&&!x.archivedAt&&!x.deletedAt);
 const leads=state.leads.filter(x=>!x.archivedAt&&!x.deletedAt&&openStatus(x));
 $('mInbox').textContent=inbox.length;$('mLeads').textContent=leads.length;$('mToday').textContent=leads.filter(today).length;$('mOverdue').textContent=leads.filter(overdue).length;$('mUnassigned').textContent=leads.filter(x=>!x.assignedTo).length;
}
function renderList(){
 const rows=filteredRows().sort((a,b)=>(date(b.createdAt||b.updatedAt)?.getTime()||0)-(date(a.createdAt||a.updatedAt)?.getTime()||0));
 $('listCount').textContent=rows.length;
 if(state.prefs.list==='table'&&rows.length){
  $('items').innerHTML='<div class="tablewrap"><table><thead><tr><th>שם</th><th>טלפון</th><th>נושא</th><th>סטטוס</th><th>מעקב</th></tr></thead><tbody>'+rows.map(x=>{const d=norm(x),type=state.view==='inbox'?'inbox':'lead';return '<tr><td><button class="btn line small" data-open="'+type+'" data-id="'+esc(x.id)+'">'+esc(d.name)+'</button></td><td>'+esc(d.phone)+'</td><td>'+esc(d.topic)+'</td><td>'+(type==='inbox'?'פנייה חדשה':esc(statuses[x.status||'new']))+'</td><td>'+esc(dayText(x.followUpAt))+'</td></tr>';}).join('')+'</tbody></table></div>';
  return;
 }
 $('items').innerHTML=rows.length?rows.map(x=>{
  const d=norm(x),type=state.view==='inbox'?'inbox':'lead',sel=state.selected?.id===x.id&&state.selectedType===type;
  const badge=type==='inbox'?'<span class="chip">פנייה חדשה</span>':'<span class="chip">'+esc(statuses[x.status||'new'])+'</span>';
  return '<article class="item '+(sel?'selected':'')+'" data-open="'+type+'" data-id="'+esc(x.id)+'"><div class="itemtop"><div><div class="itemname">'+esc(d.name)+'</div><div class="meta">'+esc(d.phone)+' · '+esc(d.email)+'</div></div>'+badge+'</div><div class="excerpt">'+esc(d.topic)+(d.bank&&d.bank!=='לא צוין'?' · '+esc(d.bank):'')+'</div>'+(x.followUpAt?'<div class="meta">מעקב: '+esc(dayText(x.followUpAt))+'</div>':'')+'<div class="chips">'+(x.priority==='high'?'<span class="chip goldchip">עדיפות גבוהה</span>':'')+(x.assignedTo?'<span class="chip">'+esc(x.assignedTo)+'</span>':'')+'</div></article>';
 }).join(''):'<div class="empty"><div><h3>אין רשומות להצגה</h3><p>לא נמצאו פריטים התואמים לחיפוש או לסינון.</p></div></div>';
}
function info(label,value){return '<div class="infocell"><div class="infolabel">'+label+'</div><div class="infovalue">'+esc(value||'לא צוין')+'</div></div>';}
function mortgageCheckSection(row){
 const check=row?.mortgageCheck;if(!check)return '';
 const input=check.inputs||{},calc=check.calculation||{},result=check.result||{};
 const money=v=>'₪'+Math.round(Number(v)||0).toLocaleString('he-IL');
 const items=[
  info('תוצאת בדיקה',result.label||result.code||'לא צוין'),
  info('בנק',input.bank||row.bank||'לא צוין'),
  info('יתרה נוכחית',money(input.currentBalance)),
  info('החזר חודשי',money(input.monthlyPayment)),
  info('תקופה שנותרה',(input.remainingYears||'—')+' שנים'),
  info('ריבית משתמעת (אומדן)',Number(calc.estimatedAnnualRatePct||0).toFixed(2)+'%'),
  info('גרסת מנוע',check.engineVersion||'לא צוין'),
  info('מועד בדיקה',check.checkedAt?new Date(check.checkedAt).toLocaleString('he-IL'):'לא צוין')
 ].map(String).join('');
 return '<div class="section"><h3>בדיקת מחשבון מחזור</h3><div class="infogrid">'+items+'</div><p>'+esc(result.explanation||'')+'</p><p class="meta">נקודת ייחוס: '+esc(String(calc.referenceRatePct??'—'))+'% · פער סינון: '+esc(String(calc.minimumGapPct??'—'))+'% · נדרש אישור מקצועי לערכי הסינון: '+(check.configurationStatus==='requires_professional_confirmation'?'כן':'לא')+'</p></div>';
}
function mortgageActivitySection(row){
 const events=Array.isArray(row?.mortgageActivityLog)?row.mortgageActivityLog:[];
 if(!events.length)return '';
 const html=events.slice().sort((a,b)=>(date(a.createdAt)?.getTime()||0)-(date(b.createdAt)?.getTime()||0)).map(event=>
  '<div class="event"><strong>'+esc(event.message||event.type||'פעילות')+'</strong><small>מערכת המחשבון · '+esc(dateText(event.createdAt))+'</small>'+(event.note?'<p>'+esc(event.note)+'</p>':'')+'</div>'
 ).join('');
 return '<div class="section"><h3>היסטוריית תהליך</h3><div class="timeline">'+html+'</div></div>';
}
function mortgageDocumentsSection(row,leadId,collectionName='crm_leads'){
 const docs=Array.isArray(row?.mortgageDocuments)?row.mortgageDocuments:[];
 const docStatus=String(row?.mortgageDocumentStatus||'not_requested');
 const statusLabels={not_requested:'טרם נשלחה בקשה',queued:'בקשת דוח ממתינה לשליחה אוטומטית',request_preparing:'מכין בקשת מסמך',requested:'ממתין לדוח מהלקוח',received:'הדוח התקבל',send_failed:'שליחת הבקשה נכשלה',saved_needs_sync:'המסמך נשמר וממתין לסנכרון'};
 const statusChip='<div class="meta" style="margin:6px 0 10px">סטטוס מסמכים: <strong>'+esc(statusLabels[docStatus]||docStatus)+'</strong>'+(row?.mortgageDocumentRequestedAt?' · נשלח: '+esc(dateText(row.mortgageDocumentRequestedAt)):'')+'</div>';
 const size=v=>{const n=Number(v)||0;return n>=1048576?(n/1048576).toFixed(1)+'MB':Math.max(1,Math.round(n/1024))+'KB';};
 const rows=docs.slice().sort((a,b)=>(new Date(b.uploadedAt||0).getTime())-(new Date(a.uploadedAt||0).getTime())).map(d=>
  '<div class="item" style="margin-top:8px"><div class="itemtop"><div><div class="itemname">'+esc(d.fileName||'מסמך משכנתא')+'</div><div class="meta">'+esc(d.mimeType||'קובץ')+' · '+size(d.sizeBytes)+' · '+esc(dateText(d.uploadedAt))+'</div></div><span class="chip">התקבל</span></div><div class="actions" style="margin-top:8px"><button class="btn soft small" data-action="view-mortgage-document" data-id="'+esc(leadId)+'" data-fileid="'+esc(d.fileId||'')+'" data-collection="'+esc(collectionName)+'">צפייה / הורדה</button></div></div>'
 ).join('');
 return '<div class="section"><h3>מסמכים וסטטוס קבלה ('+docs.length+')</h3>'+statusChip+(rows||'<p class="meta">עדיין לא התקבל דוח יתרות. ניתן לשלוח ללקוח בקשה מתוך פעולות התיק.</p>')+'</div>';
}
let documentBridgeFrame=null,documentBridgeReady=false,documentBridgeWaiters=[],documentBridgePending=new Map();
function documentServiceUrl(){return String(config.documentUploadServiceUrl||'').trim();}
function ensureDocumentBridge(){
 const url=documentServiceUrl();if(!url)throw new Error('שירות העלאת המסמכים עדיין לא חובר. יש לפרוס את פרויקט Apps Script ולהגדיר את כתובת ה-Web App.');
 if(documentBridgeFrame)return documentBridgeFrame;
 documentBridgeFrame=document.createElement('iframe');
 documentBridgeFrame.id='iwDocumentServiceBridge';
 documentBridgeFrame.title='שירות מסמכים מאובטח';
 documentBridgeFrame.setAttribute('aria-hidden','true');
 documentBridgeFrame.style.cssText='position:absolute;width:1px;height:1px;border:0;opacity:0;pointer-events:none;left:-9999px;top:-9999px';
 documentBridgeFrame.src=url+(url.includes('?')?'&':'?')+'mode=bridge';
 document.body.appendChild(documentBridgeFrame);
 window.addEventListener('message',event=>{
  if(!documentBridgeFrame||event.source!==documentBridgeFrame.contentWindow)return;
  const data=event.data||{};
  if(data.channel==='iw-document-service-ready'){
   documentBridgeReady=true;documentBridgeWaiters.splice(0).forEach(resolve=>resolve());return;
  }
  if(data.channel==='iw-document-service'){
   const pending=documentBridgePending.get(data.requestId);if(!pending)return;
   clearTimeout(pending.timer);documentBridgePending.delete(data.requestId);
   if(data.ok)pending.resolve(data.result);else pending.reject(new Error(data.error||'שירות המסמכים החזיר שגיאה.'));
  }
 });
 return documentBridgeFrame;
}
async function callDocumentService(action,payload){
 const frame=ensureDocumentBridge();
 if(!documentBridgeReady)await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(new Error('שירות המסמכים לא הגיב. בדקו שכתובת ה-Web App נכונה ושהפריסה פעילה.')),20000);
  documentBridgeWaiters.push(()=>{clearTimeout(timer);resolve();});
 });
 const requestId='req-'+Date.now()+'-'+Math.random().toString(36).slice(2,10);
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{documentBridgePending.delete(requestId);reject(new Error('הבקשה לשירות המסמכים נמשכה זמן רב מדי. נסו שוב.'));},45000);
  documentBridgePending.set(requestId,{resolve,reject,timer});
  frame.contentWindow.postMessage({channel:'iw-document-service-request',requestId,action,payload},'*');
 });
}
async function sendMortgageBalanceRequest(id){
 const row=state.leads.find(x=>x.id===id);if(!row)throw new Error('תיק הלקוח לא נמצא.');
 if(!documentServiceUrl()){await openEmail(id,'balance');toast('טיוטת בקשת דוח נפתחה ידנית. חיבור המייל האוטומטי יושלם לאחר פריסת שירות המסמכים.');return;}
 if(!auth.currentUser)throw new Error('יש להתחבר מחדש למערכת הניהול.');
 const idToken=await auth.currentUser.getIdToken(true);
 const result=await callDocumentService('createBalanceRequest',{idToken,leadId:id});
 toast(result.warning ? 'המייל נשלח, אך עדכון הכרטיס דורש בדיקה.' : (result.message||'בקשת דוח היתרות נשלחה.'));
 if(result.warning)console.warn(result.warning);
 await renderDetail('lead',id);
}
async function viewMortgageDocument(leadId,fileId,collectionName='crm_leads'){
 const tab=window.open('about:blank','_blank');
 try{
  if(!auth.currentUser)throw new Error('יש להתחבר מחדש למערכת הניהול.');
  const idToken=await auth.currentUser.getIdToken(true);
  const result=await callDocumentService('createPreviewToken',{idToken,leadId,fileId,collectionName});
  if(!result?.url)throw new Error('לא התקבל קישור צפייה מאובטח.');
  if(tab)tab.location.href=result.url;else window.location.href=result.url;
 }catch(error){if(tab)tab.close();throw error;}
}
async function renderDetail(type,id){
 const row=getRow(type,id);
 if(!row){$('detail').innerHTML='<div class="empty"><div><h3>הרשומה אינה זמינה</h3><p>ייתכן שהנתונים השתנו. רעננו את הרשימה.</p></div></div>';return;}
 state.selected=row;state.selectedType=type;
 const d=norm(row);
 if(type==='inbox'){
  const actions=state.canEdit?'<button class="btn gold" data-action="save-lead" data-id="'+esc(id)+'">שמירה כליד</button><button class="btn soft" data-action="archive" data-type="inbox" data-id="'+esc(id)+'">העברה לארכיון</button><button class="btn danger" data-action="trash" data-type="inbox" data-id="'+esc(id)+'">העברה לאשפה</button>':'<span class="status">מצב צפייה בלבד</span>';
  $('detail').innerHTML='<div class="detailtitle"><div><h2>'+esc(d.name)+'</h2><p>פנייה שהתקבלה · '+esc(dateText(row.createdAt))+'</p></div><span class="chip">פנייה חדשה</span></div>'+
   '<div class="section"><h3>פרטי הפנייה</h3><div class="infogrid">'+info('טלפון',d.phone)+info('דוא״ל',d.email)+info('נושא',d.topic)+info('בנק',d.bank)+'</div><p>'+esc(d.notes||d.details||'לא נוספה הערה.')+'</p></div>'+
   mortgageCheckSection(row)+
   mortgageActivitySection(row)+
   mortgageDocumentsSection(row,id,'leads')+
   '<div class="section"><h3>פעולות</h3><div class="actions">'+actions+'</div><p class="meta">שמירה כליד יוצרת תיק לקוח אחד ומקשרת אותו לפנייה המקורית.</p></div>';
  return;
 }
 let acts=[];
 try{const snap=await F.getDocs(F.query(F.collection(db,'crm_leads',id,'activities')));acts=snap.docs.map(d=>({id:d.id,...d.data()}));}catch(e){console.warn('activity read failed',e);}
 const initialMortgageActivities=Array.isArray(row.mortgageActivityLog)?row.mortgageActivityLog:[];
 acts=acts.concat(initialMortgageActivities.map((a,i)=>({id:'mortgage-'+i,message:a.message||a.type||'פעילות משכנתא',type:a.type||'mortgage',note:a.note||'',actorEmail:'מערכת המחשבון',createdAt:a.createdAt||row.createdAt})));
 acts.sort((a,b)=>(date(b.createdAt)?.getTime()||0)-(date(a.createdAt)?.getTime()||0));
 const owners=[...new Set([...MANAGERS,...state.team.map(x=>x.id),state.user.email,row.assignedTo].filter(Boolean))];
 const ownerOptions='<option value="">לא הוקצה</option>'+owners.map(x=>'<option value="'+esc(x)+'" '+(row.assignedTo===x?'selected':'')+'>'+esc(x)+'</option>').join('');
 const editForm=state.canEdit?
  '<div class="formgrid"><label class="field">סטטוס<select id="editStatus" class="control">'+Object.entries(statuses).map(([k,v])=>'<option value="'+k+'" '+((row.status||'new')===k?'selected':'')+'>'+v+'</option>').join('')+'</select></label>'+
  '<label class="field">אחראי<select id="editOwner" class="control">'+ownerOptions+'</select></label>'+
  '<label class="field">עדיפות<select id="editPriority" class="control"><option value="normal" '+((row.priority||'normal')==='normal'?'selected':'')+'>רגילה</option><option value="high" '+(row.priority==='high'?'selected':'')+'>גבוהה</option><option value="low" '+(row.priority==='low'?'selected':'')+'>נמוכה</option></select></label>'+
  '<label class="field">תאריך מעקב<input id="editDate" type="date" class="control" value="'+esc(toInput(row.followUpAt))+'"></label>'+
  '<label class="field wide">הפעולה הבאה<input id="editNext" class="control" value="'+esc(row.nextAction||'')+'" placeholder="לדוגמה: להתקשר ולבקש דוח יתרות"></label>'+
  '<label class="field wide">סיכום שיחה / הערה<textarea id="editNote" class="control" placeholder="מה סוכם ומה השלב הבא?"></textarea></label></div>'+
  '<div class="actions" style="margin-top:12px"><button class="btn primary" data-action="save-lead-fields" data-id="'+esc(id)+'">שמירת שינויים</button><button class="btn soft" data-action="email-thanks" data-id="'+esc(id)+'">מייל תודה</button><button class="btn soft" data-action="email-balance" data-id="'+esc(id)+'">בקשת דוח יתרות</button></div>':
  '<p class="meta">לחשבון זה יש הרשאת צפייה בלבד. ניתן לצפות בפרטי התיק ובהיסטוריית הטיפול.</p>';
 const moreActions=state.canEdit?'<button class="btn soft" data-action="archive" data-type="lead" data-id="'+esc(id)+'">העברה לארכיון</button><button class="btn danger" data-action="trash" data-type="lead" data-id="'+esc(id)+'">העברה לאשפה</button>':'<span class="status">מצב צפייה בלבד</span>';
 $('detail').innerHTML='<div class="detailtitle"><div><h2>'+esc(d.name)+'</h2><p>תיק לקוח · נוצר '+esc(dateText(row.createdAt))+'</p></div><span class="chip">'+esc(statuses[row.status||'new'])+'</span></div>'+
  '<div class="section"><h3>פרטי הלקוח</h3><div class="infogrid">'+info('טלפון',d.phone)+info('דוא״ל',d.email)+info('בנק',d.bank)+info('נושא',d.topic)+'</div><div class="actions" style="margin-top:12px"><a class="btn soft" href="tel:'+esc(d.phone.replace(/[^+0-9]/g,''))+'">התקשרות</a>'+(state.canEdit?'<button class="btn line" data-action="email" data-id="'+esc(id)+'">העתקת מייל מעוצב</button>':'')+'</div></div>'+
  mortgageCheckSection(row)+
  mortgageDocumentsSection(row,id)+
  '<div class="section"><h3>ניהול התיק</h3>'+editForm+'</div>'+
  '<div class="section"><h3>היסטוריית טיפול</h3><div class="timeline">'+(acts.length?acts.map(a=>'<div class="event"><strong>'+esc(a.message||a.type||'פעילות')+'</strong><small>'+esc(a.actorEmail||'')+' · '+esc(dateText(a.createdAt))+'</small>'+(a.note?'<p>'+esc(a.note)+'</p>':'')+'</div>').join(''):'<p class="meta">עדיין לא תועדו פעולות בתיק.</p>')+'</div></div>'+
  '<div class="section"><h3>פעולות נוספות</h3><div class="actions">'+moreActions+'</div></div>';
}
function toInput(v){const d=date(v);if(!d)return '';const z=new Date(d.getTime()-d.getTimezoneOffset()*60000);return z.toISOString().slice(0,10);}
function renderDashboard(){
 renderMetrics();
 const prefs={...defaultPrefs(),...state.prefs};
 const tasks=state.leads.filter(x=>!x.archivedAt&&!x.deletedAt&&openStatus(x)&&x.followUpAt&&(prefs.notifyToday||!today(x))&&(prefs.notifyOverdue||!overdue(x))).sort((a,b)=>(date(a.followUpAt)?.getTime()||Infinity)-(date(b.followUpAt)?.getTime()||Infinity)).slice(0,6);
 $('dashTasks').innerHTML=tasks.length?tasks.map(x=>'<div class="event"><strong>'+esc(norm(x).name)+'</strong><small>'+esc(dayText(x.followUpAt))+' · '+esc(x.nextAction||'מעקב לקוח')+'</small></div>').join(''):'<p class="meta">אין כרגע משימות מתוזמנות.</p>';
 const inbox=state.inbox.filter(x=>!x.savedLeadId&&!x.archivedAt&&!x.deletedAt).slice(0,6);
 $('dashInbox').innerHTML=!prefs.notifyNew?'<p class="meta">הצגת הפניות החדשות כבויה בהעדפות האישיות.</p>':inbox.length?inbox.map(x=>'<div class="event"><strong>'+esc(norm(x).name)+'</strong><small>'+esc(dateText(x.createdAt))+' · '+esc(norm(x).topic)+'</small><button class="btn line small" data-open="inbox" data-id="'+esc(x.id)+'">פתיחת פנייה</button></div>').join(''):'<p class="meta">אין פניות חדשות.</p>';
}
function renderTasks(){
 const owner=$('taskOwner').value,rows=state.leads.filter(x=>!x.archivedAt&&!x.deletedAt&&openStatus(x)&&(!owner||x.assignedTo===owner)&&(state.quickFilter==='overdue'?overdue(x):state.quickFilter==='today'?today(x):true)).sort((a,b)=>(date(a.followUpAt)?.getTime()||Infinity)-(date(b.followUpAt)?.getTime()||Infinity));
 $('tasksList').innerHTML=rows.length?'<table><thead><tr><th>לקוח</th><th>מועד</th><th>פעולה הבאה</th><th>אחראי</th><th>סטטוס</th><th></th></tr></thead><tbody>'+rows.map(x=>'<tr><td><strong>'+esc(norm(x).name)+'</strong><div class="meta">'+esc(norm(x).phone)+'</div></td><td>'+esc(dayText(x.followUpAt))+(overdue(x)?' <span class="chip red">באיחור</span>':'')+(today(x)?' <span class="chip goldchip">היום</span>':'')+'</td><td>'+esc(x.nextAction||'לא הוגדרה פעולה')+'</td><td>'+esc(x.assignedTo||'לא הוקצה')+'</td><td>'+esc(statuses[x.status||'new'])+'</td><td><button class="btn line small" data-open="lead" data-id="'+esc(x.id)+'">פתיחת תיק</button></td></tr>').join('')+'</tbody></table>':'<div class="empty"><div><h3>אין משימות פתוחות</h3><p>כאשר יוגדר תאריך מעקב בתיק לקוח, הוא יופיע כאן.</p></div></div>';
}
function rowsTable(rows,type){
 return rows.length?'<table><thead><tr><th>שם</th><th>פרטי קשר</th><th>סוג</th><th>מועד העברה</th><th>פעולות</th></tr></thead><tbody>'+rows.map(x=>'<tr><td><strong>'+esc(norm(x).name)+'</strong></td><td>'+esc(norm(x).phone)+'<div class="meta">'+esc(norm(x).email)+'</div></td><td>'+ (type==='trash'?'באשפה':'בארכיון')+'</td><td>'+esc(dateText(type==='trash'?x.deletedAt:x.archivedAt))+'</td><td><button class="btn soft small" data-action="restore" data-type="'+esc(x._collection)+'" data-id="'+esc(x.id)+'">שחזור</button></td></tr>').join('')+'</tbody></table>':'<div class="empty"><div><h3>אין פריטים כאן</h3><p>הרשומות שיועברו לכאן יופיעו ברשימה.</p></div></div>';
}
function renderArchive(){const rows=[...state.inbox.filter(x=>x.archivedAt&&!x.deletedAt).map(x=>({...x,_collection:'leads'})),...state.leads.filter(x=>x.archivedAt&&!x.deletedAt).map(x=>({...x,_collection:'crm_leads'}))];$('archiveList').innerHTML=rowsTable(rows,'archive');}
function renderTrash(){const rows=[...state.inbox.filter(x=>x.deletedAt).map(x=>({...x,_collection:'leads'})),...state.leads.filter(x=>x.deletedAt).map(x=>({...x,_collection:'crm_leads'}))];$('trashList').innerHTML=rowsTable(rows,'trash');}
function renderTeam(){
 const fixed=MANAGERS.map(e=>'<div class="setting"><span><strong dir="ltr">'+esc(e)+'</strong><small>מנהל־על קבוע</small></span><span class="chip green">מנהל־על</span></div>').join('');
 const roleNames={viewer:'צופה',staff:'מטפל',manager:'מנהל צוות'};const added=state.team.filter(x=>!manager(x.id)).map(x=>'<div class="setting"><span><strong dir="ltr">'+esc(x.id)+'</strong><small>'+esc(roleNames[x.role||'staff']||'מטפל')+'</small></span><button class="btn danger small" data-action="remove-team" data-email="'+esc(x.id)+'">הסרה</button></div>').join('');
 $('teamList').innerHTML=fixed+added;
}
function defaultPrefs(){return {home:'dashboard',density:'comfortable',list:'cards',notifyNew:true,notifyToday:true,notifyOverdue:true,reminder:'08:30',signatureName:'',signatureRole:'יועץ משכנתאות',signaturePhone:'',template:'thanks',confirm:true,text:'normal',contrast:'normal'};}
function loadPrefsToForm(){
 const p={...defaultPrefs(),...state.prefs};
 const fields={prefHome:'home',prefDensity:'density',prefList:'list',prefNew:'notifyNew',prefToday:'notifyToday',prefOverdue:'notifyOverdue',prefReminder:'reminder',prefSignatureName:'signatureName',prefSignatureRole:'signatureRole',prefSignaturePhone:'signaturePhone',prefTemplate:'template',prefConfirm:'confirm',prefText:'text',prefContrast:'contrast'};
 for(const [id,key] of Object.entries(fields)){const el=$(id);if(el.type==='checkbox')el.checked=!!p[key];else el.value=p[key]??'';}
 $('prefStatus').classList.add('hidden');
}
async function savePrefs(){
 const p={home:$('prefHome').value,density:$('prefDensity').value,list:$('prefList').value,notifyNew:$('prefNew').checked,notifyToday:$('prefToday').checked,notifyOverdue:$('prefOverdue').checked,reminder:$('prefReminder').value,signatureName:$('prefSignatureName').value.trim(),signatureRole:$('prefSignatureRole').value.trim(),signaturePhone:$('prefSignaturePhone').value.trim(),template:$('prefTemplate').value,confirm:$('prefConfirm').checked,text:$('prefText').value,contrast:$('prefContrast').value,updatedAt:stamp()};
 try{await F.setDoc(ref('user_settings',state.user.uid),p,{merge:true});state.prefs=p;applyPrefs();$('prefStatus').textContent='ההעדפות נשמרו בהצלחה בחשבון שלך.';$('prefStatus').classList.remove('hidden');toast('ההעדפות נשמרו.');}catch(e){fail('לא ניתן לשמור העדפות. ייתכן שכללי Firestore החדשים עדיין לא פורסמו.',e);}
}
function applyPrefs(){
 document.body.classList.toggle('compact',state.prefs.density==='compact');
 document.body.classList.toggle('large-text',state.prefs.text==='large');
 document.body.classList.toggle('high-contrast',state.prefs.contrast==='high');
}
function defaultSiteContent(){
 return {announcementEnabled:false,announcementTitle:'',announcementText:'',announcementButtonText:'',announcementButtonUrl:'',heroLine1:'משכנתא זה תהליך,',heroLine2:'לא פעולה.',heroButtonText:'הכירו את משכנתא 360'};
}
function currentSiteContent(){
 return {
  announcementEnabled:$('siteAnnouncementEnabled').checked,
  announcementTitle:$('siteAnnouncementTitle').value.trim(),
  announcementText:$('siteAnnouncementText').value.trim(),
  announcementButtonText:$('siteAnnouncementButtonText').value.trim(),
  announcementButtonUrl:$('siteAnnouncementButtonUrl').value.trim(),
  heroLine1:$('siteHeroLine1').value.trim(),
  heroLine2:$('siteHeroLine2').value.trim(),
  heroButtonText:$('siteHeroButtonText').value.trim()
 };
}
function validPublicLink(value){
 return !value || /^https:\/\//i.test(value) || /^tel:\+?[0-9().\-\s]+$/i.test(value) || /^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(value);
}
function paintSitePreview(){
 const p=currentSiteContent();
 $('sitePreviewAnnouncement').classList.toggle('hidden',!p.announcementEnabled);
 $('sitePreviewTitle').textContent=p.announcementTitle||'כותרת המודעה תופיע כאן';
 $('sitePreviewText').textContent=p.announcementText||'תוכן ההודעה יוצג כאן לאחר שתקלידו אותו.';
 $('sitePreviewButton').textContent=p.announcementButtonText;
 $('sitePreviewButton').classList.toggle('hidden',!p.announcementButtonText);
 $('sitePreviewLine1').textContent=p.heroLine1||'שורת הכותרת הראשונה';
 $('sitePreviewLine2').textContent=p.heroLine2||'השורה המודגשת';
 $('sitePreviewHeroButton').textContent=p.heroButtonText||'כיתוב הכפתור';
}
function paintSiteSetting(){
 $('siteWhatsapp').checked=state.whatsapp;
 $('siteStatus').textContent=state.whatsapp?'פעיל — כפתורי WhatsApp מוצגים באתר':'כבוי — כפתורי WhatsApp מוסתרים';
 const p={...defaultSiteContent(),...(state.siteContent||{})};
 $('siteAnnouncementEnabled').checked=!!p.announcementEnabled;
 $('siteAnnouncementTitle').value=p.announcementTitle||'';
 $('siteAnnouncementText').value=p.announcementText||'';
 $('siteAnnouncementButtonText').value=p.announcementButtonText||'';
 $('siteAnnouncementButtonUrl').value=p.announcementButtonUrl||'';
 $('siteHeroLine1').value=p.heroLine1;
 $('siteHeroLine2').value=p.heroLine2;
 $('siteHeroButtonText').value=p.heroButtonText;
 $('siteContentStatus').textContent=state.siteContentPublished?'התוכן שפורסם נטען מ־Firebase':'אין עדיין תוכן מותאם — מוצגים ניסוחי ברירת המחדל';
 paintSitePreview();
}
async function saveSiteContent(){
 if(!state.manager)throw new Error('רק מנהלי־העל יכולים לפרסם תוכן באתר.');
 const data=currentSiteContent();
 if(data.announcementEnabled&&(!data.announcementTitle||!data.announcementText))throw new Error('כדי להציג מודעה יש למלא כותרת ותוכן.');
 if(data.announcementButtonText&&!data.announcementButtonUrl)throw new Error('הזנתם כיתוב לכפתור. יש להוסיף גם קישור.');
 if(data.announcementButtonUrl&&!data.announcementButtonText)throw new Error('הזנתם קישור. יש להוסיף גם כיתוב לכפתור.');
 if(!validPublicLink(data.announcementButtonUrl))throw new Error('הקישור אינו תקין. מותר להשתמש ב־https, בטלפון או בדוא״ל בלבד.');
 if(data.announcementTitle.length>90||data.announcementText.length>280||data.announcementButtonText.length>36||data.announcementButtonUrl.length>300)throw new Error('אחד משדות המודעה ארוך מהמותר.');
 if(data.heroLine1.length>70||data.heroLine2.length>70||data.heroButtonText.length>45)throw new Error('אחד מניסוחי אזור הפתיחה ארוך מהמותר.');
 const button=$('saveSiteContent');button.disabled=true;button.textContent='שומר ומפרסם…';
 try{
  const payload={...data,updatedAt:stamp(),updatedBy:state.user.email};
  await F.setDoc(ref('site_settings','public_content'),payload,{merge:true});
  state.siteContent=data;state.siteContentPublished=true;
  $('siteContentStatus').textContent='פורסם ונשמר בהצלחה';
  toast('תוכן האתר פורסם. האתר הציבורי יתעדכן אוטומטית.');
  paintSiteSetting();
 }finally{button.disabled=false;button.textContent='שמירת ופרסום שינויים';}
}

const popupPages={home:'עמוד הבית',m360:'משכנתא 360',calc:'מחשבון המשכנתא',about:'אודות',contact:'יצירת קשר'};
const popupBackgrounds=['navy','cream','gold','blue','pearl','sand'];
const popupElements=['logo','rings','goldline','dots','orbit'];
function defaultPopup(){return {name:'',enabled:false,pages:['home'],delaySeconds:5,title:'',body:'',imageDataUrl:'',background:'navy',elements:[],buttonText:'',linkType:'internal',linkTarget:'contact'};}
function popupValue(){
 const pages=[...document.querySelectorAll('input[name="popupPage"]:checked')].map(x=>x.value);
 return {
  name:$('popupAdName').value.trim(),enabled:$('popupAdEnabled').checked,
  pages:pages.includes('*')?['*']:pages.filter(x=>popupPages[x]),
  delaySeconds:Number($('popupDelay').value),
  title:$('popupTitle').value.trim(),body:$('popupBody').value.trim(),
  imageDataUrl:state.popupImageData||'',
  background:state.popupBackground,
  elements:[...state.popupElements],
  buttonText:$('popupButtonText').value.trim(),
  linkType:$('popupLinkType').value,
  linkTarget:$('popupLinkType').value==='internal' ? $('popupInternalTarget').value : $('popupExternalUrl').value.trim()
 };
}
function setPopupPages(pages){
 const chosen=pages?.length?pages:['home'];
 document.querySelectorAll('input[name="popupPage"]').forEach(x=>{
  x.checked=chosen.includes('*')?x.value==='*':chosen.includes(x.value);
 });
}
function setPopupBackground(value){
 state.popupBackground=popupBackgrounds.includes(value)?value:'navy';
 document.querySelectorAll('[data-popup-bg]').forEach(b=>b.classList.toggle('active',b.dataset.popupBg===state.popupBackground));
 renderPopupPreview();
}
function setPopupElements(values){
 state.popupElements=popupElements.filter(x=>(values||[]).includes(x));
 document.querySelectorAll('[data-popup-element]').forEach(b=>b.classList.toggle('active',state.popupElements.includes(b.dataset.popupElement)));
 renderPopupPreview();
}
function popupDecorMarkup(elements){
 return (elements||[]).map(el=>el==='logo'?'<img class="popup-decor-logo" src="./email-logo.svg" alt="">':'<span class="popup-decor-'+esc(el)+'"></span>').join('');
}
function renderPopupPreview(){
 const p=popupValue();
 const card=$('popupAdPreview');
 card.className='popup-preview-card popup-bg-'+(popupBackgrounds.includes(p.background)?p.background:'navy');
 const decor=$('popupPreviewDecor');
 decor.innerHTML=popupDecorMarkup(p.elements);
 $('popupPreviewTitle').textContent=p.title||'כותרת המודעה תופיע כאן';
 $('popupPreviewBody').textContent=p.body||'כאן תופיע תצוגה מקדימה של תוכן המודעה.';
 $('popupPreviewButton').textContent=p.linkType==='none'?'':(p.buttonText||'כיתוב הכפתור');
 $('popupPreviewButton').classList.toggle('hidden',p.linkType==='none'||!p.buttonText);
 const img=$('popupPreviewImage');
 if(p.imageDataUrl&&p.imageDataUrl.startsWith('data:image/png;base64,')){img.src=p.imageDataUrl;img.classList.remove('hidden');}
 else{img.removeAttribute('src');img.classList.add('hidden');}
}
function setPopupLinkMode(){
 const mode=$('popupLinkType').value;
 $('popupInternalWrap').classList.toggle('hidden',mode!=='internal');
 $('popupExternalWrap').classList.toggle('hidden',mode!=='external');
 $('popupButtonText').disabled=mode==='none';
 renderPopupPreview();
}
function renderPopupList(){
 const list=$('popupAdsList');
 if(!list)return;
 const rows=[...state.popups].sort((a,b)=>(date(b.updatedAt)?.getTime()||0)-(date(a.updatedAt)?.getTime()||0));
 $('popupAdsStatus').textContent=rows.length?rows.length+' מודעות שמורות':'עדיין לא נוצרו מודעות קופצות';
 list.innerHTML=rows.length?rows.map(p=>{
  const pages=(p.pages||[]).includes('*')?'כל העמודים':(p.pages||[]).map(x=>popupPages[x]||x).join(', ');
  return '<div class="popup-ad-row"><div class="popup-ad-row-main"><strong>'+esc(p.name||p.title||'מודעה ללא שם')+'</strong><div class="meta">'+esc(pages)+' · '+esc(Number(p.delaySeconds)||0)+' שניות השהיה</div><div class="chips"><span class="chip '+(p.enabled?'green':'')+'">'+(p.enabled?'פעילה':'כבויה')+'</span><span class="chip">'+esc(p.background||'navy')+'</span></div></div><div class="popup-ad-row-actions"><button type="button" class="btn line small" data-popup-action="edit" data-id="'+esc(p.id)+'">עריכה</button><button type="button" class="btn soft small" data-popup-action="toggle" data-id="'+esc(p.id)+'">'+(p.enabled?'כיבוי':'הפעלה')+'</button><button type="button" class="btn danger small" data-popup-action="delete" data-id="'+esc(p.id)+'">מחיקה</button></div></div>';
 }).join(''):'<div class="empty"><div><h3>אין עדיין מודעות קופצות</h3><p>צרו מודעה ראשונה ובחרו היכן ומתי תופיע.</p></div></div>';
}
function closePopupEditor(){
 state.popupEditingId=null;state.popupImageData='';state.popupElements=[];state.popupBackground='navy';
 $('popupAdEditor').classList.add('hidden');
 $('popupPngFile').value='';
}
function openPopupEditor(row=null){
 const p={...defaultPopup(),...(row||{})};
 state.popupEditingId=row?.id||null;
 state.popupImageData=p.imageDataUrl||'';
 $('popupAdEditor').classList.remove('hidden');
 $('popupEditorHeading').textContent=row?'עריכת מודעה':'יצירת מודעה חדשה';
 $('popupAdName').value=p.name||'';
 $('popupAdEnabled').checked=!!p.enabled;
 setPopupPages(p.pages);
 $('popupDelay').value=String([0,3,5,10,15,20,30,45,60].includes(Number(p.delaySeconds))?Number(p.delaySeconds):5);
 $('popupTitle').value=p.title||'';
 $('popupBody').value=p.body||'';
 $('popupButtonText').value=p.buttonText||'';
 $('popupLinkType').value=p.linkType||'internal';
 $('popupInternalTarget').value=popupPages[p.linkTarget]?p.linkTarget:'contact';
 $('popupExternalUrl').value=p.linkType==='external'?(p.linkTarget||''):'';
 setPopupBackground(p.background||'navy');
 setPopupElements(p.elements||[]);
 $('popupImageInfo').textContent=state.popupImageData?'תמונת PNG קיימת שמורה במודעה.':'לא נבחר קובץ.';
 setPopupLinkMode();
 renderPopupPreview();
 $('popupAdEditor').scrollIntoView({behavior:'smooth',block:'start'});
}
async function pngFileToDataUrl(file){
 if(!file||file.type!=='image/png'||!/\.png$/i.test(file.name))throw new Error('יש לבחור קובץ PNG בלבד.');
 const maxBytes=640*1024;
 let blob=file;
 if(file.size>maxBytes){
  if(typeof createImageBitmap!=='function')throw new Error('קובץ ה־PNG גדול מדי. יש להקטין אותו עד 640KB.');
  const bitmap=await createImageBitmap(file);
  const scale=Math.min(1,1400/bitmap.width,1400/bitmap.height);
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const ctx=canvas.getContext('2d');
  ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close?.();
  blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  if(!blob)throw new Error('לא ניתן להכין את תמונת ה־PNG להעלאה.');
 }
 if(blob.size>maxBytes)throw new Error('גם לאחר הקטנה הקובץ גדול מדי. יש להשתמש ב־PNG עד 640KB.');
 return await new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(String(reader.result||''));
  reader.onerror=()=>reject(new Error('לא ניתן לקרוא את קובץ התמונה.'));
  reader.readAsDataURL(blob);
 });
}
async function handlePopupPng(){
 const file=$('popupPngFile').files?.[0];if(!file)return;
 $('popupImageInfo').textContent='מכין את התמונה…';
 try{
  state.popupImageData=await pngFileToDataUrl(file);
  $('popupImageInfo').textContent='התמונה מוכנה לשמירה ('+Math.round((state.popupImageData.length*0.75)/1024)+'KB בקירוב).';
  renderPopupPreview();
 }catch(e){state.popupImageData='';$('popupImageInfo').textContent=e.message;toast(e.message);}
}
function validatePopup(p){
 if(!p.name)throw new Error('יש לתת למודעה שם פנימי.');
 if(!p.pages.length)throw new Error('יש לבחור לפחות עמוד אחד להצגת המודעה.');
 if(!Number.isInteger(p.delaySeconds)||p.delaySeconds<0||p.delaySeconds>60)throw new Error('זמן ההשהיה חייב להיות בין 0 ל־60 שניות.');
 if(!p.title)throw new Error('יש להזין כותרת למודעה.');
 if(!p.body)throw new Error('יש להזין תוכן למודעה.');
 if(!p.imageDataUrl.startsWith('data:image/png;base64,')||p.imageDataUrl.length>900000)throw new Error('יש להעלות תמונת PNG תקינה עד 640KB.');
 if(!popupBackgrounds.includes(p.background))throw new Error('יש לבחור רקע מהקטלוג.');
 if(p.elements.some(x=>!popupElements.includes(x)))throw new Error('נבחר אלמנט מיתוג לא מוכר.');
 if(p.linkType==='internal'&&!popupPages[p.linkTarget])throw new Error('יש לבחור עמוד יעד באתר.');
 if(p.linkType==='external'&&!/^https:\/\/\S+$/i.test(p.linkTarget))throw new Error('יש להזין כתובת חיצונית שמתחילה ב־https://.');
 if(p.linkType!=='none'&&!p.buttonText)throw new Error('יש להזין כיתוב לכפתור.');
 if(p.buttonText.length>36||p.title.length>90||p.body.length>420)throw new Error('אחד משדות הטקסט ארוך מהמותר.');
}
function popupPagesOverlap(a,b){
 if(a.includes('*')||b.includes('*'))return true;
 return a.some(x=>b.includes(x));
}
async function savePopupAd(){
 if(!state.manager)throw new Error('רק מנהל־על יכול לפרסם מודעות קופצות.');
 const p=popupValue();validatePopup(p);
 if(p.enabled){
  const conflict=state.popups.find(x=>x.id!==state.popupEditingId&&x.enabled&&popupPagesOverlap(x.pages||[],p.pages));
  if(conflict)throw new Error('כבר קיימת מודעה פעילה שמוצגת באחד העמודים שנבחרו ('+(conflict.name||conflict.title)+'). יש לכבות אותה או לבחור עמודים אחרים.');
 }
 const button=$('savePopupAd');button.disabled=true;button.textContent='שומר…';
 try{
  const payload={...p,frequency:'session',createdAt:state.popupEditingId?(state.popups.find(x=>x.id===state.popupEditingId)?.createdAt||stamp()):stamp(),updatedAt:stamp(),updatedBy:state.user.email};
  if(state.popupEditingId)await F.setDoc(ref('site_popups',state.popupEditingId),payload);
  else {const newRef=F.doc(F.collection(db,'site_popups'));await F.setDoc(newRef,payload);}
  toast('המודעה נשמרה. '+(p.enabled?'היא תופעל בעמודים שנבחרו.':'היא שמורה אך כבויה.'));
  closePopupEditor();
 }finally{button.disabled=false;button.textContent='שמירת המודעה';}
}
function previewPopupInOverlay(){
 renderPopupPreview();
 const overlay=$('popupPreviewOverlay');
 const p=popupValue();
 $('popupPreviewOverlayCard').className='popup-live-card popup-bg-'+p.background;
 $('popupPreviewOverlayDecor').innerHTML=popupDecorMarkup(p.elements);
 $('popupPreviewOverlayTitle').textContent=p.title||'כותרת המודעה';
 $('popupPreviewOverlayBody').textContent=p.body||'תוכן המודעה';
 const img=$('popupPreviewOverlayImage');
 if(p.imageDataUrl){img.src=p.imageDataUrl;img.classList.remove('hidden');}else{img.removeAttribute('src');img.classList.add('hidden');}
 $('popupPreviewOverlayButton').textContent=p.linkType==='none'?'':p.buttonText;
 $('popupPreviewOverlayButton').classList.toggle('hidden',p.linkType==='none'||!p.buttonText);
 overlay.classList.remove('hidden');
}
function closePopupPreview(){ $('popupPreviewOverlay').classList.add('hidden');}
async function togglePopupAd(id){
 const row=state.popups.find(x=>x.id===id);if(!row)throw new Error('המודעה לא נמצאה.');
 const enabled=!row.enabled;
 if(enabled){
  const conflict=state.popups.find(x=>x.id!==id&&x.enabled&&popupPagesOverlap(x.pages||[],row.pages||[]));
  if(conflict)throw new Error('כבר קיימת מודעה פעילה באחד העמודים האלה: '+(conflict.name||conflict.title));
 }
 await F.updateDoc(ref('site_popups',id),{enabled,updatedAt:stamp(),updatedBy:state.user.email});
 toast(enabled?'המודעה הופעלה.':'המודעה כובתה.');
}
async function deletePopupAd(id){
 const row=state.popups.find(x=>x.id===id);if(!row)return;
 if(!confirm('למחוק לצמיתות את המודעה "'+(row.name||row.title)+'"?'))return;
 await F.deleteDoc(ref('site_popups',id));
 toast('המודעה נמחקה.');
 if(state.popupEditingId===id)closePopupEditor();
}

async function addActivity(id,message,type='note',note=''){
 const batch=F.writeBatch(db),leadRef=ref('crm_leads',id),activityRef=F.doc(F.collection(db,'crm_leads',id,'activities'));
 batch.set(activityRef,{message,type,note,actorEmail:state.user.email,createdAt:stamp()});
 batch.update(leadRef,{updatedAt:stamp(),lastActivityAt:stamp(),lastActivitySummary:message});
 await batch.commit();
}
async function saveLead(id){
 const inquiry=state.inbox.find(x=>x.id===id);if(!inquiry)throw new Error('הפנייה לא נמצאה.');
 if(inquiry.savedLeadId){setView('leads');await renderDetail('lead',inquiry.savedLeadId);return;}
 const leadId='inquiry-'+id.replace(/[^a-zA-Z0-9_-]/g,'_'),leadRef=ref('crm_leads',leadId),existing=await F.getDoc(leadRef);
 const d=norm(inquiry),batch=F.writeBatch(db);
 if(!existing.exists())batch.set(leadRef,{inquiryId:id,sourceInquiryId:id,fullName:d.name,phone:d.phone,customerEmail:d.email,topic:d.topic,bank:d.bank==='לא צוין'?'':d.bank,notes:d.notes,details:d.details,leadSource:inquiry.leadSource||'website_contact',mortgageCheck:inquiry.mortgageCheck||null,mortgageFollowupConsent:inquiry.mortgageFollowupConsent===true,mortgageFollowupConsentAt:inquiry.mortgageFollowupConsentAt||null,mortgageStage:inquiry.mortgageStage||null,mortgageDocumentStatus:inquiry.mortgageDocumentStatus||null,mortgageDocumentRequestedAt:inquiry.mortgageDocumentRequestedAt||null,mortgageDocumentRequestCode:inquiry.mortgageDocumentRequestCode||null,mortgageDocumentLastReceivedAt:inquiry.mortgageDocumentLastReceivedAt||null,mortgageDocuments:Array.isArray(inquiry.mortgageDocuments)?inquiry.mortgageDocuments:[],mortgageActivityLog:Array.isArray(inquiry.mortgageActivityLog)?inquiry.mortgageActivityLog:[],status:'new',priority:'normal',assignedTo:'',nextAction:inquiry.mortgageCheck?'השלמת דוח יתרות ובדיקת תיק':'יצירת קשר ראשוני',createdAt:stamp(),updatedAt:stamp(),lastActivityAt:inquiry.lastActivityAt||stamp(),lastActivitySummary:inquiry.lastActivitySummary||'התיק נוצר מפנייה באתר'});
 batch.update(ref('leads',id),{savedLeadId:leadId,linkedLeadId:leadId,savedAt:stamp()});
 await batch.commit();
 if(!existing.exists())await addActivity(leadId,'נוצר תיק לקוח מפנייה באתר','created','פרטי הפנייה הועתקו לתיק הלקוח.');
 toast('הפנייה נשמרה כליד ונקשרה לתיק הלקוח.');
 setView('leads');await renderDetail('lead',leadId);
}
async function saveLeadFields(id){
 const row=state.leads.find(x=>x.id===id);if(!row)throw new Error('תיק הלקוח לא נמצא.');
 const status=$('editStatus').value,owner=$('editOwner').value,priority=$('editPriority').value,follow=$('editDate').value,next=$('editNext').value.trim(),note=$('editNote').value.trim();
 const changes={status,assignedTo:owner,priority,followUpAt:follow?new Date(follow+'T12:00:00'):null,nextAction:next,updatedAt:stamp(),lastActivityAt:stamp(),lastActivitySummary:'פרטי הטיפול עודכנו'};
 await F.updateDoc(ref('crm_leads',id),changes);
 if(status!==(row.status||'new'))await addActivity(id,'סטטוס עודכן: '+(statuses[row.status||'new'])+' ← '+statuses[status],'status');
 if(note)await addActivity(id,'נוסף תיעוד צוות','note',note);
 toast('פרטי התיק נשמרו.');await renderDetail('lead',id);renderMetrics();
}
async function moveRecord(type,id,kind){
 const row=getRow(type,id);if(!row)throw new Error('הרשומה לא נמצאה.');
 const label=norm(row).name,action=kind==='trash'?'להעביר לאשפה':'להעביר לארכיון';
 if((state.prefs.confirm??true)&&!confirm('האם '+action+' את הרשומה של '+label+'? ניתן לשחזר אותה בהמשך.'))return;
 const collection=type==='inbox'?'leads':'crm_leads',data=kind==='trash'?{deletedAt:stamp(),deletedBy:state.user.email,deleteReason:'הועבר לאשפה מתוך מערכת הניהול',archivedAt:null}:{archivedAt:stamp(),archivedBy:state.user.email,archiveReason:'הועבר לארכיון מתוך מערכת הניהול'};
 await F.updateDoc(ref(collection,id),{...data,updatedAt:stamp()});
 toast(kind==='trash'?'הרשומה הועברה לאשפה.':'הרשומה הועברה לארכיון.');
 state.selected=null;state.selectedType=null;
 if(type==='lead'&&kind==='trash')try{await addActivity(id,'התיק הועבר לאשפה','trash');}catch(e){console.warn(e);}
 renderMetrics();if(state.view==='archive')renderArchive();else if(state.view==='trash')renderTrash();else renderList();$('detail').innerHTML='<div class="empty"><div><h3>הרשומה הועברה</h3><p>אפשר לשחזר אותה דרך אזור '+(kind==='trash'?'האשפה':'הארכיון')+'.</p></div></div>';
}
async function restoreRecord(collection,id){
 await F.updateDoc(ref(collection,id),{archivedAt:null,deletedAt:null,archivedBy:null,deletedBy:null,archiveReason:null,deleteReason:null,updatedAt:stamp()});
 toast('הרשומה שוחזרה לרשימת העבודה.');renderArchive();renderTrash();renderMetrics();
}
function emailContent(row,kind){
 const d=norm(row),name=d.name==='פנייה ללא שם'?'שלום רב':d.name;
 const greeting='שלום '+name+',';
 let subject=kind==='balance'?'בקשת דוח יתרות משכנתא':kind==='thanks'?'תודה על פנייתך ליצחק וולף':'עדכון בנוגע לפנייתך';
 let body=kind==='balance'?greeting+'\nכדי שנוכל להמשיך בבדיקת המשכנתא, נשמח לקבל דוח יתרות עדכני מהבנק.\nלאחר קבלת הדוח נוכל לבחון את הנתונים ולחזור אליך עם המשך התהליך.\n\nבברכה,\n':kind==='thanks'?greeting+'\nתודה שפנית ליצחק וולף – ייעוץ וניהול משכנתאות.\nקיבלנו את פנייתך והיא נכנסה לבדיקה ראשונית. ניצור איתך קשר בהמשך.\n\nבברכה,\n':greeting+'\nרצינו לעדכן שאנו ממשיכים בטיפול בפנייתך. ניצור קשר בהמשך עם עדכון נוסף.\n\nבברכה,\n';
 const p={...defaultPrefs(),...state.prefs};body+=(p.signatureName||'יצחק וולף')+'\n'+(p.signatureRole||'ייעוץ וניהול משכנתאות')+(p.signaturePhone?'\n'+p.signaturePhone:'');
 return {subject,body,to:d.email};
}
async function copyMail(row,kind){
 const m=emailContent(row,kind),logo=document.querySelector('.head .logo svg')?.outerHTML||'',html='<div dir="rtl" style="font-family:Arial,sans-serif;color:#1B3B5F;max-width:620px;line-height:1.8;text-align:right">'+logo+'<div style="border-right:4px solid #C59B27;padding:12px 18px;margin:18px 0">'+esc(m.body).replace(/\n/g,'<br>')+'</div></div>';
 try{await navigator.clipboard.write([new ClipboardItem({'text/html':new Blob([html],{type:'text/html'}),'text/plain':new Blob([m.body],{type:'text/plain'})})]);toast('המייל המעוצב הועתק. אפשר להדביק בג׳ימייל או באאוטלוק.');}
 catch(e){await navigator.clipboard.writeText(m.body);toast('הועתק נוסח המייל כטקסט. הדפדפן לא אפשר העתקת עיצוב.');}
}
async function openEmail(id,kind){
 const row=state.leads.find(x=>x.id===id);if(!row)throw new Error('תיק הלקוח לא נמצא.');
 const m=emailContent(row,kind);
 if(m.to){location.href='mailto:'+encodeURIComponent(m.to)+'?subject='+encodeURIComponent(m.subject)+'&body='+encodeURIComponent(m.body);}
 else{await navigator.clipboard.writeText(m.subject+'\n\n'+m.body);toast('אין כתובת דוא״ל בתיק. הנוסח הועתק ללוח.');}
 await addActivity(id,'הוכנה טיוטת מייל: '+m.subject,'email','המערכת פתחה טיוטה בתוכנת הדואר; יש ללחוץ שליחה בתוכנת הדואר.');
}
async function loadData(){
 stop();
 const user=state.user;
 let adminSnap=null;
 if(!manager(user.email)){
  try{
   adminSnap=await F.getDoc(ref('admins',user.email.toLowerCase()));
  }catch(error){
   throw new Error('לא ניתן לקרוא את רשומת ההרשאה של חשבונך. יש לפרסם ב-Firebase את כללי האבטחה המעודכנים מקובץ firestore.rules שב-GitHub. '+error.message);
  }
 }
 state.manager=manager(user.email);state.admin=state.manager||!!adminSnap?.exists();state.role=state.manager?'super_admin':(adminSnap?.data()?.role||'staff');state.canEdit=state.role!=='viewer';state.teamAdmin=state.manager||state.role==='manager';
 if(!state.admin){showLogin('החשבון '+user.email+' אינו מורשה למערכת הניהול.');await A.signOut(auth);return;}
 showApp();
 document.querySelectorAll('[data-manager-only]').forEach(x=>x.classList.toggle('hidden',!state.manager));document.querySelectorAll('[data-team-admin]').forEach(x=>x.classList.toggle('hidden',!state.teamAdmin));
 state.unsubs.push(F.onSnapshot(F.collection(db,'leads'),s=>{state.inbox=s.docs.map(d=>({id:d.id,...d.data()}));refresh();},e=>fail('לא ניתן לטעון את תיבת הפניות. בדקו הרשאות וכללי אבטחה.',e)));
 state.unsubs.push(F.onSnapshot(F.collection(db,'crm_leads'),s=>{state.leads=s.docs.map(d=>({id:d.id,...d.data()}));refresh();},e=>fail('לא ניתן לטעון את הלידים. בדקו הרשאות וכללי אבטחה.',e)));
 state.unsubs.push(F.onSnapshot(ref('user_settings',user.uid),s=>{state.prefs=s.exists()?s.data():defaultPrefs();applyPrefs();if(state.view==='personal')loadPrefsToForm();},e=>fail('לא ניתן לטעון העדפות. יש לפרסם את כללי user_settings ב-Firebase.',e)));
 if(state.teamAdmin)state.unsubs.push(F.onSnapshot(F.collection(db,'admins'),s=>{state.team=s.docs.map(d=>({id:d.id,...d.data()}));renderTeam();fillFilters();},e=>fail('לא ניתן לטעון את הצוות.',e)));
 state.unsubs.push(F.onSnapshot(ref('site_settings','contact_channels'),s=>{state.whatsapp=s.exists()&&s.data().whatsappEnabled===true;paintSiteSetting();},e=>fail('לא ניתן לקרוא הגדרות אתר.',e)));
 state.unsubs.push(F.onSnapshot(ref('site_settings','public_content'),s=>{state.siteContentPublished=s.exists();state.siteContent=s.exists()?s.data():defaultSiteContent();if(state.view==='site')paintSiteSetting();},e=>fail('לא ניתן לקרוא את תוכן האתר הציבורי. בדקו שכללי Firebase כוללים קריאת public_content.',e)));
state.unsubs.push(F.onSnapshot(F.collection(db,'site_popups'),s=>{
  state.popups=s.docs.map(d=>({id:d.id,...d.data()}));
  if(state.view==='site')renderPopupList();
 },e=>fail('לא ניתן לטעון את המודעות הקופצות. בדקו הרשאות Firestore.',e)));
  const p=state.prefs?.home||'dashboard';setView(p);
}
function refresh(){
 renderMetrics();fillFilters();
 if(state.view==='dashboard')renderDashboard();
 if(['inbox','leads'].includes(state.view))renderList();
 if(state.view==='tasks')renderTasks();
 if(state.view==='archive')renderArchive();
 if(state.view==='trash')renderTrash();
 if(state.selected&&((state.view==='inbox'&&state.selectedType==='inbox')||(state.view==='leads'&&state.selectedType==='lead'))){
  const type=state.selectedType,fresh=(type==='inbox'?state.inbox:state.leads).find(x=>x.id===state.selected.id);
  if(fresh){
   const signature=row=>JSON.stringify([
    row.mortgageDocuments||[],row.mortgageDocumentStatus||'',row.mortgageDocumentRequestedAt||null,
    row.mortgageDocumentRequestCode||'',row.mortgageDocumentLastReceivedAt||null,row.mortgageActivityLog||[]
   ]);
   const changed=signature(state.selected)!==signature(fresh);
   state.selected=fresh;
   if(changed)renderDetail(type==='inbox'?'inbox':'lead',fresh.id).catch(e=>console.warn('mortgage record detail refresh failed',e));
  }
 }
}
document.querySelectorAll('[data-view]').forEach(b=>b.addEventListener('click',()=>setView(b.dataset.view)));
document.querySelectorAll('[data-go]').forEach(b=>b.addEventListener('click',()=>setView(b.dataset.go)));
document.querySelectorAll('[data-metric]').forEach(b=>b.addEventListener('click',()=>{const v=b.dataset.metric;state.quickFilter=v==='today'||v==='overdue'||v==='unassigned'?v:'';setView(v==='inbox'?'inbox':v==='leads'||v==='unassigned'?'leads':'tasks');if(v==='unassigned')$('filterOwner').value='';if(['inbox','leads','unassigned'].includes(v))renderList();else renderTasks();}));
$('search').addEventListener('input',renderList);['filterStatus','filterOwner','filterPriority'].forEach(id=>$(id).addEventListener('change',renderList));$('taskOwner').addEventListener('change',renderTasks);
document.addEventListener('click',async e=>{
 const open=e.target.closest('[data-open]');if(open){const type=open.dataset.open,id=open.dataset.id;if(type==='inbox'||type==='lead'){if(type==='lead')setView('leads');else if(state.view!=='inbox')setView('inbox');await renderDetail(type,id);}return;}
 const btn=e.target.closest('[data-action]');if(!btn)return;const {action,id,type}=btn.dataset;
 try{
  if(['save-lead','save-lead-fields','archive','trash','restore','email-thanks','email-balance','remove-team'].includes(action)&&!state.canEdit)throw new Error('לחשבון זה יש הרשאת צפייה בלבד.');
  if(action==='save-lead')await saveLead(id);
  if(action==='save-lead-fields')await saveLeadFields(id);
  if(action==='archive'||action==='trash')await moveRecord(type,id,action);
  if(action==='restore')await restoreRecord(type,id);
  if(action==='email-thanks')await openEmail(id,'thanks');
  if(action==='email-balance')await sendMortgageBalanceRequest(id);
  if(action==='view-mortgage-document')await viewMortgageDocument(id,btn.dataset.fileid,btn.dataset.collection||'crm_leads');
  if(action==='email'){const row=state.leads.find(x=>x.id===id);if(row)await copyMail(row,state.prefs.template||'thanks');}
  if(action==='remove-team'){const email=btn.dataset.email;if(!state.teamAdmin)throw new Error('אין הרשאה להסיר משתמשים.');if(confirm('להסיר את '+email+' מהמערכת?')){await F.deleteDoc(ref('admins',email));toast('הגישה הוסרה.');}}
 }catch(err){fail('הפעולה לא הושלמה.',err);}
});

$('newPopupAd').addEventListener('click',()=>openPopupEditor());
$('cancelPopupEdit').addEventListener('click',closePopupEditor);
$('savePopupAd').addEventListener('click',async()=>{try{await savePopupAd();}catch(e){fail('לא ניתן לשמור את המודעה.',e);}});
$('previewPopupAd').addEventListener('click',previewPopupInOverlay);
$('closePopupPreview').addEventListener('click',closePopupPreview);
$('popupPreviewOverlay').addEventListener('click',e=>{if(e.target.id==='popupPreviewOverlay')closePopupPreview();});
$('popupPngFile').addEventListener('change',handlePopupPng);
$('removePopupImage').addEventListener('click',()=>{state.popupImageData='';$('popupPngFile').value='';$('popupImageInfo').textContent='התמונה הוסרה מהמודעה.';renderPopupPreview();});
$('popupLinkType').addEventListener('change',setPopupLinkMode);
document.querySelectorAll('input[name="popupPage"]').forEach(el=>el.addEventListener('change',()=>{
 if(el.value==='*'&&el.checked)document.querySelectorAll('input[name="popupPage"]').forEach(x=>{if(x!==el)x.checked=false;});
 else if(el.checked){const all=document.getElementById('popupPageAll');if(all)all.checked=false;}
}));
document.querySelectorAll('[data-popup-bg]').forEach(b=>b.addEventListener('click',()=>setPopupBackground(b.dataset.popupBg)));
document.querySelectorAll('[data-popup-element]').forEach(b=>b.addEventListener('click',()=>{
 const key=b.dataset.popupElement;
 state.popupElements=state.popupElements.includes(key)?state.popupElements.filter(x=>x!==key):[...state.popupElements,key];
 state.popupElements=popupElements.filter(x=>state.popupElements.includes(x));
 document.querySelectorAll('[data-popup-element]').forEach(x=>x.classList.toggle('active',state.popupElements.includes(x.dataset.popupElement)));
 renderPopupPreview();
}));
['popupAdName','popupAdEnabled','popupDelay','popupTitle','popupBody','popupButtonText','popupInternalTarget','popupExternalUrl'].forEach(id=>{
 const el=$(id);el.addEventListener(el.type==='checkbox'||el.tagName==='SELECT'?'change':'input',renderPopupPreview);
});
document.addEventListener('click',async e=>{
 const button=e.target.closest('[data-popup-action]');
 if(!button)return;
 const id=button.dataset.id,action=button.dataset.popupAction;
 try{
  if(action==='edit'){const row=state.popups.find(x=>x.id===id);if(row)openPopupEditor(row);}
  if(action==='toggle')await togglePopupAd(id);
  if(action==='delete')await deletePopupAd(id);
 }catch(error){fail('פעולת המודעה לא הושלמה.',error);}
});

$('savePrefs').addEventListener('click',savePrefs);
$('resetPrefs').addEventListener('click',()=>{if(!confirm('לאפס את ההעדפות האישיות לברירת המחדל?'))return;state.prefs=defaultPrefs();loadPrefsToForm();applyPrefs();F.setDoc(ref('user_settings',state.user.uid),state.prefs,{merge:true}).then(()=>toast('ההעדפות אופסו ונשמרו.')).catch(e=>fail('לא ניתן לאפס העדפות.',e));});
function markSiteDraft(){
 paintSitePreview();
 $('siteContentStatus').textContent='יש שינויים שלא פורסמו';
}
['siteAnnouncementEnabled','siteAnnouncementTitle','siteAnnouncementText','siteAnnouncementButtonText','siteAnnouncementButtonUrl','siteHeroLine1','siteHeroLine2','siteHeroButtonText'].forEach(id=>{
 const element=$(id);
 element.addEventListener(element.type==='checkbox'?'change':'input',markSiteDraft);
});
$('saveSiteContent').addEventListener('click',async()=>{
 try{await saveSiteContent();}
 catch(e){fail('לא ניתן לפרסם את תוכן האתר.',e);}
});
$('siteWhatsapp').addEventListener('change',async e=>{
 if(!state.manager){e.target.checked=state.whatsapp;return;}
 const value=e.target.checked;e.target.disabled=true;
 try{await F.setDoc(ref('site_settings','contact_channels'),{whatsappEnabled:value,updatedAt:stamp(),updatedBy:state.user.email},{merge:true});state.whatsapp=value;paintSiteSetting();toast(value?'כפתורי WhatsApp הופעלו.':'כפתורי WhatsApp הוסתרו באתר.');}
 catch(err){e.target.checked=state.whatsapp;fail('לא ניתן לשמור הגדרת WhatsApp.',err);}finally{e.target.disabled=false;}
});
$('addTeam').addEventListener('click',async()=>{
 if(!state.teamAdmin)return;const email=$('teamEmail').value.trim().toLowerCase();const role=$('teamRole').value;
 if(!/^[^\\s@]+@gmail\\.com$/.test(email)){toast('יש להזין כתובת Gmail תקינה.');return;}
 if(manager(email)){toast('החשבון כבר מוגדר כמנהל־על.');return;}
 try{await F.setDoc(ref('admins',email),{addedBy:state.user.email,addedAt:stamp(),role},{merge:true});$('teamEmail').value='';toast('איש הצוות נוסף עם הרשאת '+({viewer:'צופה',staff:'מטפל',manager:'מנהל צוות'}[role])+'.');}catch(e){fail('לא ניתן להוסיף איש צוות.',e);}
});
$('loginBtn').addEventListener('click',async()=>{try{await A.signInWithPopup(auth,new A.GoogleAuthProvider());}catch(e){showLogin('הכניסה לא הושלמה: '+e.message);}});
$('logoutBtn').addEventListener('click',()=>A.signOut(auth));
A.onAuthStateChanged(auth,user=>{state.user=user;if(!user){stop();showLogin();return;}loadData().catch(e=>showLogin('שגיאה בטעינת המערכת: '+e.message));});
