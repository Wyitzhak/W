const FIREBASE_PROJECT_ID = 'yitzhak-wolf---mortgages';
const FIREBASE_API_KEY = 'AIzaSyABHoKWzq6SUKHiExD9g7pvkt9kpMUZYEE';
const SITE_BASE = 'https://wyitzhak.github.io/W';
const ROOT_FOLDER_NAME = 'יצחק וולף – מסמכי משכנתא';
const SHEET_NAME = 'UploadRequests';
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const REQUEST_TTL_DAYS = 14;
const PREVIEW_TTL_MINUTES = 10;
const HEADERS = ['kind','tokenHash','sessionId','leadId','customerEmail','customerName','bank','createdAt','expiresAt','status','requestCode','fileId','fileName','mimeType','sizeBytes','uploadedAt','reminderSentAt','processedMessageIds','leadCollection'];

function doGet(e) {
  const mode = String((e && e.parameter && e.parameter.mode) || 'upload');
  if (mode === 'bridge') {
    return HtmlService.createHtmlOutputFromFile('Bridge').setTitle('שירות מסמכים – יצחק וולף').setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  }
  if (mode === 'preview') {
    const session = findSessionByToken_(String(e.parameter.token || ''), 'preview');
    if (!session || new Date(session.expiresAt).getTime() < Date.now()) {
      return HtmlService.createHtmlOutput('<div dir="rtl" style="font-family:Arial;padding:32px;text-align:center">קישור הצפייה אינו תקף או שפג תוקפו. פתחו את המסמך מחדש מתוך מערכת הניהול.</div>');
    }
    const file = DriveApp.getFileById(session.fileId);
    const blob = file.getBlob();
    const t = HtmlService.createTemplateFromFile('Preview');
    t.fileName = file.getName();
    t.mimeType = blob.getContentType() || 'application/octet-stream';
    t.base64Data = Utilities.base64Encode(blob.getBytes());
    return t.evaluate().setTitle('צפייה במסמך – יצחק וולף');
  }
  const t = HtmlService.createTemplateFromFile('Upload');
  t.uploadToken = String((e && e.parameter && e.parameter.token) || '');
  return t.evaluate().setTitle('העלאת דוח יתרות – יצחק וולף').setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/**
 * הרצה חד-פעמית מעורך Apps Script בחשבון Google של יצחק.
 * יוצרת תיקייה פרטית וגיליון מעקב. לא שולחת מיילים ולא יוצרת טריגרים.
 */
function setupUploadService() {
  const p = PropertiesService.getScriptProperties();
  if (!p.getProperty('TOKEN_PEPPER')) p.setProperty('TOKEN_PEPPER', Utilities.getUuid() + Utilities.getUuid());
  let folderId = p.getProperty('ROOT_FOLDER_ID');
  if (!folderId) {
    const folder = DriveApp.createFolder(ROOT_FOLDER_NAME);
    folder.setShareableByEditors(false);
    folderId = folder.getId();
    p.setProperty('ROOT_FOLDER_ID', folderId);
  }
  const rootCheck = DriveApp.getFolderById(folderId);
  if (rootCheck.getSharingAccess() !== DriveApp.Access.PRIVATE) {
    throw new Error('תיקיית המסמכים ב-Drive אינה פרטית. אין להמשיך לפני שמגדירים גישה פרטית בלבד.');
  }
  rootCheck.setShareableByEditors(false);
  let spreadsheetId = p.getProperty('REQUESTS_SHEET_ID');
  if (!spreadsheetId) {
    const ss = SpreadsheetApp.create('יצחק וולף – מעקב בקשות ומסמכי משכנתא');
    const sh = ss.getSheets()[0];
    sh.setName(SHEET_NAME);
    sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    sh.setFrozenRows(1);
    ensureRequestHeaders_(sh);
    spreadsheetId = ss.getId();
    p.setProperty('REQUESTS_SHEET_ID', spreadsheetId);
  }
  ensureRequestHeaders_(SpreadsheetApp.openById(spreadsheetId).getSheetByName(SHEET_NAME));
  const sheetFile = DriveApp.getFileById(spreadsheetId);
  if (sheetFile.getSharingAccess() !== DriveApp.Access.PRIVATE) {
    throw new Error('גיליון מעקב בקשות המסמכים אינו פרטי. אין להמשיך לפני הסרת שיתוף ציבורי.');
  }
  sheetFile.setShareableByEditors(false);
  if (!p.getProperty('OWNER_EMAIL')) {
    const email = Session.getEffectiveUser().getEmail();
    if (email) p.setProperty('OWNER_EMAIL', email);
  }
  // בקשת הרשאת שליחת דוא"ל בזמן ההתקנה, לפני שהלקוח הראשון ייכנס לתהליך.
  const remainingDailyQuota=MailApp.getRemainingDailyQuota();
  // תור בקשות הדוח פועל אוטומטית כל 15 דקות; תזכורת אחת נשלחת לאחר 48 שעות.
  const triggers=ScriptApp.getProjectTriggers();
  if(!triggers.some(x=>x.getHandlerFunction()==='processPendingBalanceRequests')) {
    ScriptApp.newTrigger('processPendingBalanceRequests').timeBased().everyMinutes(15).create();
  }
  if(!triggers.some(x=>x.getHandlerFunction()==='sendDocumentReminders')) {
    ScriptApp.newTrigger('sendDocumentReminders').timeBased().everyDays(1).atHour(10).create();
  }
  return { status:'ready', folderId:folderId, spreadsheetId:spreadsheetId, ownerEmail:p.getProperty('OWNER_EMAIL') || 'חסר', remainingDailyMailQuota:remainingDailyQuota, automaticRequestQueue:true, automaticReminder:true };
}

/** מריצים פעם אחת כדי לאשר שליחת מיילים דרך Gmail של בעל הסקריפט. */
function authorizeMailService() {
  return { status:'authorized', remainingDailyQuota:MailApp.getRemainingDailyQuota() };
}

/** הרשאה זו נדרשת רק אם רוצים לקלוט קבצים מצורפים מתשובות Gmail באופן אוטומטי. */
function authorizeGmailReplyImport() {
  const sample = GmailApp.search('in:anywhere has:attachment newer_than:1d',0,1);
  return { status:'authorized', sampleThreadsFound:sample.length, note:'הקוד מעבד רק הודעות עם קוד בקשה ייחודי ושולח תואם.' };
}

/** בדיקת גישה ל-Firestore מחשבון Google שמפעיל את הסקריפט. */
function testFirestoreConnection() {
  const email = PropertiesService.getScriptProperties().getProperty('OWNER_EMAIL') || Session.getEffectiveUser().getEmail();
  if (!email) throw new Error('לא זוהה חשבון Google מפעיל.');
  const response = firestoreRequest_('GET', 'admins/' + encodeURIComponent(email), null, null);
  return { status:'connected', projectId:FIREBASE_PROJECT_ID, account:email, adminDocumentFound:!!response.name };
}

/** מפעילים פעם אחת כדי לקלוט קבצים שהלקוחות מצרפים בתשובה למייל. */
function enableEmailReplyImporter() {
  const triggers = ScriptApp.getProjectTriggers();
  if (!triggers.some(x => x.getHandlerFunction() === 'processEmailReplies')) {
    ScriptApp.newTrigger('processEmailReplies').timeBased().everyMinutes(15).create();
  }
  return { status:'enabled', message:'נוצר טריגר שבודק כל 15 דקות הודעות עם קוד בקשה מתאים ושולח המסמך.' };
}

/** מפעילים פעם אחת כדי לשלוח אוטומטית בקשת דוח לכל פנייה חדשה מהמחשבון, לאחר הסכמה. */
function enablePendingBalanceRequests() {
  const triggers=ScriptApp.getProjectTriggers();
  if(!triggers.some(x=>x.getHandlerFunction()==='processPendingBalanceRequests')) {
    ScriptApp.newTrigger('processPendingBalanceRequests').timeBased().everyMinutes(15).create();
  }
  return {status:'enabled',message:'פניות חדשות מהמחשבון ייבדקו כל 15 דקות ותישלח בקשת דוח אוטומטית.'};
}

/** מפעילים פעם אחת כדי לשלוח תזכורת אחת אחרי 48 שעות, אם לא התקבל מסמך. */
function enableDocumentReminders() {
  const triggers = ScriptApp.getProjectTriggers();
  if (!triggers.some(x => x.getHandlerFunction() === 'sendDocumentReminders')) {
    ScriptApp.newTrigger('sendDocumentReminders').timeBased().everyDays(1).atHour(10).create();
  }
  return { status:'enabled' };
}

/** נקראת מתוך iframe מוסתר במערכת הניהול. */
function createBalanceRequest(payload) {
  const lock=LockService.getScriptLock();
  lock.waitLock(30000);
  try { return createBalanceRequestLocked_(payload); }
  finally { lock.releaseLock(); }
}

/** מימוש פנימי של יצירת בקשת דוח; נקרא תחת ScriptLock. */
function createBalanceRequestLocked_(payload) {
  payload=payload||{};
  const idToken=String(payload.idToken||'');
  const leadId=String(payload.leadId||'');
  if(!idToken||!/^[A-Za-z0-9_-]{8,150}$/.test(leadId))throw new Error('פרטי הבקשה אינם תקינים.');
  const user=verifyFirebaseIdToken_(idToken);
  if(!user.email||!user.emailVerified)throw new Error('נדרשת כניסה לחשבון צוות מאומת.');
  const leadDoc=firestoreRequest_('GET','crm_leads/'+leadId,null,idToken);
  const lead=decodeFields_(leadDoc.fields||{});
  return sendBalanceRequestForRecord_('crm_leads',leadId,lead,idToken);
}

/** תור אוטומטי: כל פנייה עם הסכמה וסטטוס queued מקבלת בקשת מסמך. */
function processPendingBalanceRequests() {
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(1000))return;
  try {
    let processed=0,failed=0;
    const maxPerRun=10;
    for(const collectionName of ['leads','crm_leads']) {
      const pending=queryQueuedMortgageRecords_(collectionName,25);
      for(const item of pending) {
        if(processed+failed>=maxPerRun)break;
        const lead=item.data;
        if(lead.leadSource!=='mortgage_calculator'||lead.mortgageFollowupConsent!==true||lead.mortgageDocumentStatus!=='queued')continue;
        if(collectionName==='leads'&&(lead.savedLeadId||lead.linkedLeadId))continue;
        try {
          const result=sendBalanceRequestForRecord_(collectionName,item.id,lead,null);
          if(result.sent)processed++;
        } catch(error) {
          failed++;
          console.error('Automatic document request failed for '+collectionName+'/'+item.id+': '+String(error.message||error));
        }
      }
      if(processed+failed>=maxPerRun)break;
    }
    return {processed:processed,failed:failed};
  } finally { lock.releaseLock(); }
}

/** שליחת בקשה ועדכון אותה רשומה; writeToken מעביר את בדיקת ההרשאות לכללי Firestore. */
function sendBalanceRequestForRecord_(collectionName,leadId,lead,writeToken) {
  if(!['leads','crm_leads'].includes(collectionName))throw new Error('סוג רשומת לקוח לא תקין.');
  const path=collectionName+'/'+leadId;
  if(writeToken)firestorePatch_(path,{updatedAt:{timestampValue:new Date().toISOString()}},['updatedAt'],writeToken);
  if(lead.mortgageDocumentStatus==='received'||(Array.isArray(lead.mortgageDocuments)&&lead.mortgageDocuments.length)) {
    return {sent:false,alreadyReceived:true,message:'כבר התקבל מסמך בכרטיס הלקוח.'};
  }
  const email=String(lead.customerEmail||lead.email||'').trim().toLowerCase();
  const name=String(lead.fullName||lead.name||'שלום רב').trim();
  const bank=String(lead.bank||'').trim();
  if(!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email))throw new Error('לא נמצאה בכרטיס הלקוח כתובת דוא״ל תקינה.');
  if(lead.mortgageDocumentStatus==='requested'&&lead.mortgageDocumentRequestCode) {
    const requestedAt=new Date(lead.mortgageDocumentRequestedAt||0).getTime();
    if(requestedAt&&Date.now()-requestedAt<REQUEST_TTL_DAYS*86400000) {
      return {sent:false,alreadySent:true,requestCode:lead.mortgageDocumentRequestCode,message:'בקשת דוח יתרות כבר נשלחה ללקוח.'};
    }
  }
  const active=findRecentRequest_(collectionName,leadId);
  if(active)return {sent:false,alreadySent:true,message:'בקשת דוח יתרות כבר נשלחה ללקוח לאחרונה.'};

  // מניעת שליחה כפולה במקרה שהפנייה המקורית כבר קיבלה מייל לפני שהועברה ל-CRM.
  if(collectionName==='crm_leads') {
    const sourceId=String(lead.sourceInquiryId||lead.inquiryId||'');
    if(sourceId) {
      try {
        const sourceResponse=firestoreRequest_('GET','leads/'+sourceId,null,writeToken);
        const sourceLead=decodeFields_(sourceResponse.fields||{});
        const sourceCode=String(sourceLead.mortgageDocumentRequestCode||'');
        const sourceSentAt=new Date(sourceLead.mortgageDocumentRequestedAt||0).getTime();
        if(sourceLead.mortgageDocumentStatus==='requested'&&sourceCode&&sourceSentAt&&Date.now()-sourceSentAt<REQUEST_TTL_DAYS*86400000) {
          const syncNow=new Date().toISOString();
          const syncPatch={
            mortgageDocumentStatus:{stringValue:'requested'},
            mortgageDocumentRequestedAt:{timestampValue:sourceLead.mortgageDocumentRequestedAt},
            mortgageDocumentRequestCode:{stringValue:sourceCode},
            updatedAt:{timestampValue:syncNow},
            lastActivityAt:{timestampValue:syncNow},
            lastActivitySummary:{stringValue:'בקשת דוח יתרות נשלחה כבר מהפנייה המקורית'}
          };
          firestorePatch_(path,syncPatch,Object.keys(syncPatch),writeToken);
          addActivity_(leadId,'בקשת דוח יתרות כבר נשלחה מהפנייה המקורית','document_request','לא נשלח מייל נוסף. קוד בקשה: '+sourceCode,writeToken);
          return {sent:false,alreadySent:true,requestCode:sourceCode,message:'בקשת הדוח כבר נשלחה לפנייה המקורית. לא נשלח מייל כפול.'};
        }
      } catch(sourceCheckError) {
        if(String(sourceCheckError.message||'').indexOf('(404)')<0)throw sourceCheckError;
      }
    }
  }

  const token=newToken_(),code=Utilities.getUuid().replace(/-/g,'').slice(0,12).toUpperCase(),created=new Date();
  const session={
    kind:'upload',tokenHash:tokenHash_(token),sessionId:code,leadId:leadId,leadCollection:collectionName,
    customerEmail:email,customerName:name,bank:bank,
    createdAt:created.toISOString(),expiresAt:new Date(created.getTime()+REQUEST_TTL_DAYS*86400000).toISOString(),
    status:'preparing',requestCode:code,fileId:'',fileName:'',mimeType:'',
    sizeBytes:'',uploadedAt:'',reminderSentAt:'',processedMessageIds:''
  };
  appendSession_(session);
  if(MailApp.getRemainingDailyQuota()<1) {
    updateSessionStatus_(code,'send_failed');
    const noQuota={mortgageDocumentStatus:{stringValue:'send_failed'},updatedAt:{timestampValue:new Date().toISOString()}};
    firestorePatch_(path,noQuota,Object.keys(noQuota),writeToken);
    throw new Error('מכסת שליחת המיילים היומית הסתיימה. ניתן לנסות שוב מחר.');
  }
  const mail=buildBalanceRequestEmail_(session,token,false);
  try {
    MailApp.sendEmail({
      to:email,subject:mail.subject,body:mail.text,htmlBody:mail.html,
      replyTo:PropertiesService.getScriptProperties().getProperty('OWNER_EMAIL')||undefined,
      name:'יצחק וולף – ייעוץ וניהול משכנתאות'
    });
  } catch(error) {
    updateSessionStatus_(code,'send_failed');
    const failed={mortgageDocumentStatus:{stringValue:'send_failed'},updatedAt:{timestampValue:new Date().toISOString()}};
    try{firestorePatch_(path,failed,Object.keys(failed),writeToken);}catch(syncError){console.error(syncError);}
    throw new Error('שליחת בקשת דוח היתרות לא הושלמה: '+String(error.message||error).slice(0,220));
  }
  updateSessionStatus_(code,'sent');

  const now=new Date().toISOString();
  const event={type:'document_request',message:'נשלחה בקשה לדוח יתרות לסילוק',note:'נשלח מייל מותאם לבנק '+(bank||'לא צוין')+'. קוד בקשה: '+code,createdAt:now};
  const patch={
    mortgageDocumentStatus:{stringValue:'requested'},
    mortgageDocumentRequestedAt:{timestampValue:now},
    mortgageDocumentRequestCode:{stringValue:code},
    updatedAt:{timestampValue:now},
    lastActivityAt:{timestampValue:now},
    lastActivitySummary:{stringValue:event.message}
  };
  const masks=Object.keys(patch);
  if(collectionName==='leads') {
    const history=Array.isArray(lead.mortgageActivityLog)?lead.mortgageActivityLog:[];
    history.push(event);
    patch.mortgageActivityLog=encodeValue_(history);
    masks.push('mortgageActivityLog');
  }
  let warning='';
  try {
    firestorePatch_(path,patch,masks,writeToken);
    if(collectionName==='crm_leads') {
      addActivity_(leadId,event.message,event.type,event.note,writeToken);
      const sourceId=String(lead.sourceInquiryId||lead.inquiryId||'');
      if(sourceId) {
        try {
          const source=firestoreRequest_('GET','leads/'+sourceId,null,writeToken);
          const sourceLead=decodeFields_(source.fields||{});
          const history=Array.isArray(sourceLead.mortgageActivityLog)?sourceLead.mortgageActivityLog:[];
          history.push(event);
          const sourcePatch={
            mortgageDocumentStatus:{stringValue:'requested'},
            mortgageDocumentRequestedAt:{timestampValue:now},
            mortgageDocumentRequestCode:{stringValue:code},
            mortgageActivityLog:encodeValue_(history),
            updatedAt:{timestampValue:now},
            lastActivityAt:{timestampValue:now},
            lastActivitySummary:{stringValue:event.message}
          };
          firestorePatch_('leads/'+sourceId,sourcePatch,Object.keys(sourcePatch),writeToken);
        } catch(sourceError) {
          warning='בקשת הדוח נשלחה, אך לא עודכנה הפנייה המקורית המקושרת: '+String(sourceError.message||sourceError).slice(0,120);
        }
      }
    }
  } catch(error) {
    warning='המייל נשלח, אך עדכון כרטיס הלקוח דורש בדיקה: '+String(error.message||error).slice(0,180);
  }
  return {sent:true,to:email,requestCode:code,message:'בקשת דוח היתרות נשלחה ללקוח.',warning:warning};
}

/** שאילתת Firestore ממוקדת שמחזירה רק פניות הממתינות לבקשת דוח. */
function queryQueuedMortgageRecords_(collectionName,limit) {
  const response=firestoreRequest_('POST',':runQuery',{
    structuredQuery:{
      from:[{collectionId:collectionName}],
      where:{fieldFilter:{field:{fieldPath:'mortgageDocumentStatus'},op:'EQUAL',value:{stringValue:'queued'}}},
      limit:Math.max(1,Math.min(Number(limit)||25,100))
    }
  },null);
  return (Array.isArray(response)?response:[]).filter(x=>x.document).map(x=>{
    const name=String(x.document.name||'');
    return {id:name.split('/').pop(),data:decodeFields_(x.document.fields||{})};
  });
}

/** מחזיר את כל המסמכים בקולקציה, עם מעבר על כל עמודי Firestore. */
function listCollectionRecords_(collectionName) {
  const records=[];
  let pageToken='';
  do {
    const path=collectionName+'?pageSize=1000'+(pageToken?'&pageToken='+encodeURIComponent(pageToken):'');
    const response=firestoreRequest_('GET',path,null,null);
    (response.documents||[]).forEach(doc=>{
      const id=String(doc.name||'').split('/').pop();
      if(id)records.push({id:id,data:decodeFields_(doc.fields||{})});
    });
    pageToken=response.nextPageToken||'';
  } while(pageToken);
  return records;
}

/** קישור צפייה קצר-תוקף נוצר רק לאחר בדיקת הרשאה וקיום הקובץ בתוך כרטיס הליד. */
function createPreviewToken(payload) {
  payload = payload || {};
  const idToken = String(payload.idToken || '');
  const leadId = String(payload.leadId || '');
  const fileId = String(payload.fileId || '');
  const collectionName = ['leads','crm_leads'].includes(String(payload.collectionName||'')) ? String(payload.collectionName) : 'crm_leads';
  if (!idToken || !/^[A-Za-z0-9_-]{8,150}$/.test(leadId) || !/^[A-Za-z0-9_-]{10,150}$/.test(fileId)) throw new Error('פרטי הצפייה אינם תקינים.');
  verifyFirebaseIdToken_(idToken);
  const doc = firestoreRequest_('GET',collectionName + '/' + leadId,null,idToken);
  const lead = decodeFields_(doc.fields || {});
  const files = Array.isArray(lead.mortgageDocuments) ? lead.mortgageDocuments : [];
  if (!files.some(x => String(x.fileId || '') === fileId)) throw new Error('המסמך אינו משויך לכרטיס הלקוח או שאין הרשאה לצפות בו.');
  const token = newToken_(), code = Utilities.getUuid().replace(/-/g,'').slice(0,12);
  const now = new Date();
  appendSession_({
    kind:'preview', tokenHash:tokenHash_(token), sessionId:code, leadId:leadId, leadCollection:collectionName,
    customerEmail:'', customerName:'', bank:'', createdAt:now.toISOString(),
    expiresAt:new Date(now.getTime()+PREVIEW_TTL_MINUTES*60000).toISOString(),
    status:'ready', requestCode:code, fileId:fileId, fileName:'', mimeType:'',
    sizeBytes:'', uploadedAt:'', reminderSentAt:'', processedMessageIds:''
  });
  return { url:ScriptApp.getService().getUrl() + '?mode=preview&token=' + encodeURIComponent(token) };
}

/** העלאת קובץ יחיד מטופס Apps Script. */
function uploadDocument(token, form) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let session;
  try {
    session = findSessionByToken_(String(token || ''),'upload');
    if (!session || session.status !== 'sent' || new Date(session.expiresAt).getTime() < Date.now()) {
      throw new Error('קישור ההעלאה אינו תקף או שפג תוקפו. בקשו קישור חדש.');
    }
    updateSessionStatus_(session.requestCode,'processing');
  } finally {
    lock.releaseLock();
  }
  try {
    const blob = form && form.document;
    if (!blob || typeof blob.getBytes !== 'function') throw new Error('לא נבחר קובץ להעלאה.');
    const saved = saveBlobForSession_(session,blob,'website');
    updateSessionUploaded_(session.requestCode,saved);
    try {
      persistDocumentToFirestore_(session.leadCollection||'crm_leads',session.leadId,saved,'התקבל מסמך מהלקוח דרך האתר');
      updateSessionStatus_(session.requestCode,'uploaded');
    } catch (error) {
      updateSessionStatus_(session.requestCode,'saved_needs_sync');
      notifyOwnerSyncIssue_(session,error);
    }
    // הקובץ כבר נשמר ב-Drive; מבטלים קישורים מקבילים גם אם סנכרון Firestore דורש טיפול.
    expireOtherUploadSessions_(session.leadId,session.requestCode,session.leadCollection||'crm_leads');
    sendReceiptEmail_(session.customerEmail,session.customerName,saved.fileName);
    return { status:'received', message:'המסמך התקבל. תודה! הוא נשמר באופן פרטי ויצורף לתיק שלך לבדיקה.' };
  } catch (error) {
    updateSessionStatus_(session.requestCode,'sent');
    throw error;
  }
}

/** קורא רק מיילים עם קוד בקשה ייחודי ובודק התאמה לכתובת הלקוח. */
function processEmailReplies() {
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(1000))return;
  try { processEmailRepliesLocked_(); }
  finally { lock.releaseLock(); }
}

/** סריקת Gmail בפועל; מופעלת רק מתוך wrapper עם נעילה. */
function processEmailRepliesLocked_() {
  const rows = requestsSheet_().getDataRange().getValues();
  if (rows.length < 2) return;
  for (let i=1;i<rows.length;i++) {
    const row = rowToObject_(rows[i]);
    if (row.kind !== 'upload' || row.status !== 'sent') continue;
    const code = 'IW-DOC-' + row.requestCode;
    const threads = GmailApp.search('in:anywhere has:attachment newer_than:30d subject:"' + code + '"',0,5);
    for (const thread of threads) {
      for (const msg of thread.getMessages()) {
        if (String(row.processedMessageIds || '').split(',').includes(msg.getId())) continue;
        if (extractEmail_(msg.getFrom()).toLowerCase() !== String(row.customerEmail).toLowerCase()) continue;
        const attachments = msg.getAttachments({includeInlineImages:false,includeAttachments:true});
        const savedFiles = [];
        for (const attachment of attachments.slice(0,5)) {
          try { savedFiles.push(saveBlobForSession_(row,attachment,'email')); } catch (e) { console.warn('Rejected attachment: '+e.message); }
        }
        if (!savedFiles.length) continue;
        updateSessionUploaded_(row.requestCode,savedFiles[0]);
        let syncFailed=false;
        savedFiles.forEach(file => {
          try { persistDocumentToFirestore_(row.leadCollection||'crm_leads',row.leadId,file,'התקבל מסמך מהלקוח במייל חוזר'); }
          catch (error) { syncFailed=true;notifyOwnerSyncIssue_(row,error); }
        });
        updateSessionStatus_(row.requestCode,syncFailed?'saved_needs_sync':'uploaded');
        expireOtherUploadSessions_(row.leadId,row.requestCode,row.leadCollection||'crm_leads');
        appendProcessedMessageId_(row.requestCode,msg.getId());
        sendReceiptEmail_(row.customerEmail,row.customerName,savedFiles.map(x=>x.fileName).join(', '));
        break;
      }
    }
  }
}

/** תזכורת אחת לאחר 48 שעות, עם קישור חדש בתוקף. */
function sendDocumentReminders() {
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(1000))return;
  try { sendDocumentRemindersLocked_(); }
  finally { lock.releaseLock(); }
}

/** שליחת תזכורות בפועל; מופעלת רק מתוך wrapper עם נעילה. */
function sendDocumentRemindersLocked_() {
  const rows = requestsSheet_().getDataRange().getValues();
  if (rows.length < 2) return;
  const now = Date.now();
  for (let i=1;i<rows.length;i++) {
    const row = rowToObject_(rows[i]);
    if (row.kind !== 'upload' || row.status !== 'sent' || row.reminderSentAt) continue;
    if (now - new Date(row.createdAt).getTime() < 48*3600000 || new Date(row.expiresAt).getTime() < now) continue;
    if (MailApp.getRemainingDailyQuota() < 1) return;
    const token = newToken_(), code = Utilities.getUuid().replace(/-/g,'').slice(0,12).toUpperCase(), created = new Date();
    const reminder = Object.assign({},row,{
      tokenHash:tokenHash_(token),sessionId:code,requestCode:code,
      createdAt:created.toISOString(),expiresAt:new Date(created.getTime()+REQUEST_TTL_DAYS*86400000).toISOString(),
      status:'preparing',reminderSentAt:created.toISOString(),processedMessageIds:''
    });
    appendSession_(reminder);
    const mail = buildBalanceRequestEmail_(reminder,token,true);
    try {
      MailApp.sendEmail({to:row.customerEmail,subject:mail.subject,body:mail.text,htmlBody:mail.html,
        replyTo:PropertiesService.getScriptProperties().getProperty('OWNER_EMAIL') || undefined,
        name:'יצחק וולף – ייעוץ וניהול משכנתאות'});
      updateSessionStatus_(code,'sent');
      setCellByHeader_(i+1,'reminderSentAt',created.toISOString());
    } catch (error) {
      updateSessionStatus_(code,'send_failed');
      console.error('Document reminder failed: ' + String(error.message || error));
    }
  }
}

function buildBalanceRequestEmail_(session,token,isReminder) {
  const guide=bankGuide_(session.bank), uploadUrl=SITE_BASE+'/upload.html?token='+encodeURIComponent(token);
  const code='IW-DOC-'+session.requestCode;
  const owner=PropertiesService.getScriptProperties().getProperty('OWNER_EMAIL') || '';
  const replyUrl='mailto:'+encodeURIComponent(owner)+'?subject='+encodeURIComponent(code+' דוח יתרות לסילוק – '+session.customerName);
  const greeting=session.customerName?'שלום '+escapeHtml_(session.customerName)+',':'שלום רב,';
  const intro=isReminder?'תזכורת ידידותית: כדי להשלים את בדיקת המשכנתא, נשמח לקבל דוח יתרות לסילוק.':'כדי שנוכל להשלים את בדיקת המשכנתא ולבחון את האפשרויות בצורה מקצועית, נשמח לקבל דוח יתרות לסילוק עדכני מהבנק.';
  const subject=(isReminder?'תזכורת: ':'')+'בקשת דוח יתרות לסילוק המשכנתא – יצחק וולף '+code;
  const html='<div dir="rtl" style="margin:0;padding:28px 12px;background:#f5f2ec;font-family:Arial,sans-serif;color:#1B3B5F"><div style="max-width:640px;margin:auto;background:#fff;border:1px solid #e5e1d8;border-radius:18px;overflow:hidden"><div style="background:#1B3B5F;padding:24px 28px;color:#fff"><div style="font-size:12px;color:#d5b75c">יצחק וולף</div><div style="font-size:22px;font-weight:bold;margin-top:7px">ייעוץ וניהול משכנתאות</div></div><div style="padding:28px;line-height:1.8;text-align:right"><h2 style="font-size:22px;margin:0 0 14px">השלמת דוח יתרות לסילוק</h2><p>'+greeting+'</p><p>'+intro+'</p><div style="background:#f8f6f1;border-right:4px solid #C59B27;padding:16px 18px;margin:20px 0"><strong>למה הדוח חשוב?</strong><br>הדוח מפרט את מסלולי המשכנתא, הריביות, ההצמדות והיתרות לסילוק. הוא מאפשר לבצע בדיקה מדויקת יותר ולשמור תמונת מצב למעקב עתידי. העלאת הדוח אינה מחייבת ביצוע מחזור.</div><h3>איך מפיקים את הדוח בבנק שלך?</h3><p>'+escapeHtml_(guide.steps)+'</p>'+(guide.url?'<p><a href="'+guide.url+'" style="color:#1B3B5F;font-weight:bold">למדריך הרשמי של הבנק</a></p>':'')+'<div style="margin:26px 0;text-align:center"><a href="'+uploadUrl+'" style="display:inline-block;background:#C59B27;color:#142d45;text-decoration:none;font-weight:bold;padding:14px 24px;border-radius:28px;margin:5px">העלאת הדוח באתר</a><br><a href="'+replyUrl+'" style="display:inline-block;border:1px solid #1B3B5F;color:#1B3B5F;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:28px;margin:7px">שליחת הדוח במייל חוזר</a></div><p style="font-size:13px;color:#68798a">PDF, JPG או PNG עד 10MB. המסמך יישמר בתיקייה פרטית ויוצג רק לעובדים מורשים.</p><p>בברכה,<br><strong>יצחק וולף</strong><br>ייעוץ וניהול משכנתאות</p></div></div></div>';
  const text='שלום '+session.customerName+',\n\n'+intro+'\n\n'+guide.steps+(guide.url?'\nמדריך רשמי: '+guide.url:'')+'\n\nהעלאה באתר: '+uploadUrl+'\nשליחת דוח במייל חוזר: השב להודעה זו וצרף את הקובץ. יש להשאיר את קוד הבקשה בנושא: '+code+'\n\nבברכה,\nיצחק וולף – ייעוץ וניהול משכנתאות';
  return {subject:subject,html:html,text:text};
}

function bankGuide_(bank) {
  const b=String(bank||'').toLowerCase();
  if(b.indexOf('מזרחי')>=0)return {steps:'היכנסו לאתר הבנק לחשבון האישי. עברו אל הלוואות ומשכנתאות ← המשכנתא שלי ← טפסים ואישורים. הפיקו אישור יתרות משכנתא / דוח יתרות לסילוק והורידו אותו.',url:'https://www.mizrahi-tefahot.co.il/faq/balance-confirm/'};
  if(b.indexOf('לאומי')>=0)return {steps:'היכנסו לחשבון האישי באתר לאומי. בחרו הלוואות ומשכנתאות ← הזמנת מסמכי משכנתאות. בחרו „מידע לפירעון מוקדם ואישור יתרות לסילוק”. המסמך נשלח לתיבת הדואר באתר, לעיתים עד שני ימי עסקים.',url:'https://mortgage.leumi.co.il/Articles/97'};
  if(b.indexOf('דיסקונט')>=0)return {steps:'היכנסו לאתר דיסקונט ולחשבון המשכנתא. עברו לעולם המשכנתא ובחרו „לפירוט המשכנתא המלא כולל יתרה לסילוק על פי מרכיביה”. הורידו את הדוח.',url:'https://mortgage.discountbank.co.il/your-mortgage/balance-report'};
  if(b.indexOf('מרכנתיל')>=0)return {steps:'היכנסו לחשבון האישי באתר מרכנתיל ובחרו באזור המשכנתא צפייה בדוח היתרות. אם אינכם מוצאים את האפשרות, פנו למוקד המשכנתאות ובקשו „דוח אישור יתרות לסילוק המשכנתא”.',url:'https://mortgage.mercantile.co.il/mortgage-types/faq'};
  if(b.indexOf('הבינלאומי')>=0)return {steps:'התקשרו למוקד הבנק הבינלאומי *3009, בחרו בנושא משכנתאות ובקשו „דוח יתרות ודוח התנהלות” או „יתרה לסילוק”.',url:'https://www.fibi.co.il/media/ijhkbv2w/%D7%A0%D7%99%D7%AA%D7%95%D7%91-%D7%A9%D7%99%D7%97%D7%95%D7%AA.pdf'};
  if(b.indexOf('ירושלים')>=0)return {steps:'פנו למרכז שירות המשכנתאות של בנק ירושלים בטלפון 5726* או 076-8095143 ובקשו להפיק דוח יתרה לסילוק משכנתא.',url:'https://www.bankjerusalem.co.il/mortgage/mortgage-service-center'};
  if(b.indexOf('הפועלים')>=0)return {steps:'היכנסו לחשבון האישי באתר או באפליקציית בנק הפועלים וחפשו באזור המשכנתאות שירות מסמכים / יתרות לסילוק. אם האפשרות אינה זמינה, פנו למוקד המשכנתאות *2408 ובקשו „דוח יתרות לסילוק עדכני”.',url:'https://www.bankhapoalim.co.il/mortgage/mortgage-guide'};
  return {steps:'היכנסו לחשבון האישי באתר הבנק וחפשו באזור המשכנתאות „אישור יתרות לסילוק” או „דוח יתרות לסילוק”. אם אינכם מוצאים, פנו למוקד המשכנתאות ובקשו דוח עדכני הכולל פירוט של כל המסלולים והעמלות לסילוק.',url:''};
}

function saveBlobForSession_(session,blob,uploadVia) {
  const bytes=blob.getBytes();
  if(!bytes||!bytes.length)throw new Error('הקובץ ריק.');
  if(bytes.length>MAX_FILE_BYTES)throw new Error('גודל הקובץ חורג מ-10MB.');
  const detected=detectAllowedFile_(bytes);
  if(!detected)throw new Error('אפשר להעלות רק קובצי PDF, JPG או PNG תקינים.');
  const original=sanitizeFileName_(blob.getName?blob.getName():'מסמך');
  const stamp=Utilities.formatDate(new Date(),'Asia/Jerusalem','yyyyMMdd-HHmmss');
  const name=stamp+'-'+original.replace(/\.[^.]+$/,'')+'.'+detected.extension;
  const folder=getLeadFolder_(session.leadId,session.customerName);
  const file=folder.createFile(Utilities.newBlob(bytes,detected.mimeType,name));
  file.setShareableByEditors(false);
  if(file.getSharingAccess()!==DriveApp.Access.PRIVATE) {
    file.setTrashed(true);
    throw new Error('תיקיית הלקוח אינה פרטית. הקובץ הוסר ולא נשמר בתיקייה משותפת.');
  }
  return {fileId:file.getId(),fileName:file.getName(),mimeType:detected.mimeType,sizeBytes:bytes.length,uploadedAt:new Date().toISOString(),uploadedVia:uploadVia,requestCode:session.requestCode};
}
function detectAllowedFile_(bytes) {
  const u=bytes.map(x=>x&255);
  if(u.length>=5&&String.fromCharCode(u[0],u[1],u[2],u[3],u[4])==='%PDF-')return {mimeType:'application/pdf',extension:'pdf'};
  if(u.length>=3&&u[0]===255&&u[1]===216&&u[2]===255)return {mimeType:'image/jpeg',extension:'jpg'};
  if(u.length>=8&&u[0]===137&&u[1]===80&&u[2]===78&&u[3]===71&&u[4]===13&&u[5]===10&&u[6]===26&&u[7]===10)return {mimeType:'image/png',extension:'png'};
  return null;
}

function persistDocumentToFirestore_(collectionName,leadId,file,activityMessage) {
  if(!['leads','crm_leads'].includes(collectionName))throw new Error('סוג רשומת מסמך לא תקין.');
  appendDocumentToRecord_(collectionName,leadId,file,activityMessage);
  // אם הפנייה המקורית כבר הומרה, מעתיקים את אותו מסמך גם לכרטיס ה-CRM.
  const sourcePath=collectionName+'/'+leadId;
  const current=firestoreRequest_('GET',sourcePath,null,null);
  const record=decodeFields_(current.fields||{});
  if(collectionName==='leads') {
    const crmId=String(record.savedLeadId||record.linkedLeadId||'');
    if(crmId)appendDocumentToRecord_('crm_leads',crmId,file,activityMessage);
  } else {
    const inquiryId=String(record.sourceInquiryId||record.inquiryId||'');
    if(inquiryId)appendDocumentToRecord_('leads',inquiryId,file,activityMessage);
  }
}

function appendDocumentToRecord_(collectionName,leadId,file,activityMessage) {
  const path=collectionName+'/'+leadId;
  const current=firestoreRequest_('GET',path,null,null);
  const fields=current.fields||{};
  const oldDocs=decodeValue_(fields.mortgageDocuments);
  const docs=Array.isArray(oldDocs)?oldDocs:[];
  if(!docs.some(x=>String(x.fileId||'')===file.fileId))docs.push(file);
  const now=new Date().toISOString();
  const patch={
    mortgageDocuments:encodeValue_(docs),
    mortgageDocumentStatus:{stringValue:'received'},
    mortgageDocumentLastReceivedAt:{timestampValue:now},
    updatedAt:{timestampValue:now},
    lastActivityAt:{timestampValue:now},
    lastActivitySummary:{stringValue:activityMessage}
  };
  if(collectionName==='leads') {
    const history=Array.isArray(decodeValue_(fields.mortgageActivityLog))?decodeValue_(fields.mortgageActivityLog):[];
    if(!history.some(x=>x.type==='document_received'&&x.note&&String(x.note).includes(file.fileName))) {
      history.push({type:'document_received',message:'דוח יתרות התקבל',note:activityMessage+': '+file.fileName,createdAt:now});
    }
    patch.mortgageActivityLog=encodeValue_(history);
  }
  firestorePatch_(path,patch,Object.keys(patch),null);
  if(collectionName==='crm_leads') {
    addActivity_(leadId,'דוח יתרות התקבל','document_received',activityMessage+': '+file.fileName+' ('+Math.round(file.sizeBytes/1024)+'KB)',null);
  }
}
function addActivity_(leadId,message,type,note,idToken) {
  const id=Utilities.getUuid().replace(/-/g,'');
  const fields={
    message:{stringValue:message},type:{stringValue:type},note:{stringValue:note||''},
    actorEmail:{stringValue:'מערכת המסמכים – יצחק וולף'},
    createdAt:{timestampValue:new Date().toISOString()}
  };
  firestoreCreate_('crm_leads/'+leadId+'/activities',id,fields,idToken);
}
function verifyFirebaseIdToken_(idToken) {
  const r=UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key='+encodeURIComponent(FIREBASE_API_KEY),{
    method:'post',contentType:'application/json',payload:JSON.stringify({idToken:idToken}),muteHttpExceptions:true
  });
  if(r.getResponseCode()!==200)throw new Error('לא ניתן לאמת את המשתמש במערכת.');
  const data=JSON.parse(r.getContentText()),user=data.users&&data.users[0];
  if(!user||user.disabled||user.emailVerified!==true)throw new Error('חשבון הצוות אינו מאומת או אינו פעיל.');
  return {email:String(user.email||'').toLowerCase(),uid:user.localId,emailVerified:user.emailVerified};
}
function firestoreRequest_(method,path,body,idToken) {
  const documentBase='https://firestore.googleapis.com/v1/projects/'+FIREBASE_PROJECT_ID+'/databases/(default)/documents';
  const url=documentBase+(String(path).charAt(0)===':'?path:'/'+path);
  const options={method:method.toLowerCase(),headers:{Authorization:'Bearer '+(idToken||ScriptApp.getOAuthToken())},muteHttpExceptions:true};
  if(body){options.contentType='application/json';options.payload=JSON.stringify(body);}
  const r=UrlFetchApp.fetch(url,options),status=r.getResponseCode();
  if(status<200||status>=300)throw new Error('שגיאת חיבור למסד הנתונים ('+status+'): '+String(r.getContentText()||'').slice(0,250));
  return r.getContentText()?JSON.parse(r.getContentText()):{};
}
function firestorePatch_(path,fields,updateFields,idToken) {
  const masks=updateFields.map(x=>'updateMask.fieldPaths='+encodeURIComponent(x)).join('&');
  return firestoreRequest_('PATCH',path+'?'+masks,{
    name:'projects/'+FIREBASE_PROJECT_ID+'/databases/(default)/documents/'+path,
    fields:fields
  },idToken);
}
function firestoreCreate_(collectionPath,id,fields,idToken) {
  return firestoreRequest_('POST',collectionPath+'?documentId='+encodeURIComponent(id),{fields:fields},idToken);
}
function decodeFields_(fields) { const o={};Object.keys(fields||{}).forEach(k=>o[k]=decodeValue_(fields[k]));return o; }
function decodeValue_(v) {
  if(!v)return null;
  if(Object.prototype.hasOwnProperty.call(v,'stringValue'))return v.stringValue;
  if(Object.prototype.hasOwnProperty.call(v,'integerValue'))return Number(v.integerValue);
  if(Object.prototype.hasOwnProperty.call(v,'doubleValue'))return Number(v.doubleValue);
  if(Object.prototype.hasOwnProperty.call(v,'booleanValue'))return v.booleanValue;
  if(Object.prototype.hasOwnProperty.call(v,'timestampValue'))return v.timestampValue;
  if(Object.prototype.hasOwnProperty.call(v,'arrayValue'))return (v.arrayValue.values||[]).map(decodeValue_);
  if(Object.prototype.hasOwnProperty.call(v,'mapValue'))return decodeFields_(v.mapValue.fields||{});
  return null;
}
function encodeValue_(v) {
  if(v===null||v===undefined)return {nullValue:null};
  if(Array.isArray(v))return {arrayValue:{values:v.map(encodeValue_)}};
  if(typeof v==='string')return {stringValue:v};
  if(typeof v==='boolean')return {booleanValue:v};
  if(typeof v==='number')return Number.isInteger(v)?{integerValue:String(v)}:{doubleValue:v};
  if(typeof v==='object'){const f={};Object.keys(v).forEach(k=>f[k]=encodeValue_(v[k]));return {mapValue:{fields:f}};}
  return {nullValue:null};
}

function getLeadFolder_(leadId,name) {
  const root=DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('ROOT_FOLDER_ID'));
  if(root.getSharingAccess()!==DriveApp.Access.PRIVATE)throw new Error('תיקיית המסמכים הראשית אינה פרטית.');
  const folderName=leadId+' – '+sanitizeFileName_(name||'לקוח').slice(0,45);
  const it=root.getFoldersByName(folderName);
  if(it.hasNext()){
    const existing=it.next();
    if(existing.getSharingAccess()!==DriveApp.Access.PRIVATE)throw new Error('תיקיית הלקוח אינה פרטית.');
    existing.setShareableByEditors(false);
    return existing;
  }
  const folder=root.createFolder(folderName);
  folder.setShareableByEditors(false);
  if(folder.getSharingAccess()!==DriveApp.Access.PRIVATE)throw new Error('לא ניתן ליצור תיקיית לקוח פרטית.');
  return folder;
}
function ensureRequestHeaders_(sheet) {
  const lastColumn=Math.max(1,sheet.getLastColumn());
  const existing=sheet.getRange(1,1,1,lastColumn).getValues()[0].map(String);
  HEADERS.forEach(header=>{
    if(existing.indexOf(header)<0){
      const next=sheet.getLastColumn()+1;
      sheet.getRange(1,next).setValue(header);
      existing.push(header);
    }
  });
}
function requestsSheet_() {
  const id=PropertiesService.getScriptProperties().getProperty('REQUESTS_SHEET_ID');
  if(!id)throw new Error('יש להריץ setupUploadService מתוך עורך Apps Script.');
  return SpreadsheetApp.openById(id).getSheetByName(SHEET_NAME);
}
function appendSession_(s) { requestsSheet_().appendRow(HEADERS.map(h=>s[h]===undefined?'':s[h])); }
function rowToObject_(row) { const o={};HEADERS.forEach((h,i)=>o[h]=row[i]);return o; }
function findSessionByToken_(token,kind) {
  if(!token||token.length<24)return null;
  const hash=tokenHash_(token),rows=requestsSheet_().getDataRange().getValues();
  for(let i=rows.length-1;i>=1;i--){const x=rowToObject_(rows[i]);if(x.kind===kind&&x.tokenHash===hash)return x;}
  return null;
}
function findRecentRequest_(collectionName,leadId) {
  const rows=requestsSheet_().getDataRange().getValues(),cutoff=Date.now()-86400000;
  for(let i=rows.length-1;i>=1;i--){
    const x=rowToObject_(rows[i]);
    if(x.kind==='upload'&&x.leadId===leadId&&(x.leadCollection||'crm_leads')===collectionName&&['sent','preparing','processing','reminded','uploaded','saved_needs_sync'].includes(x.status)&&new Date(x.createdAt).getTime()>cutoff)return x;
  }
  return null;
}
function updateSessionStatus_(code,status){setCellByHeaderForCode_(code,'status',status);}
function expireOtherUploadSessions_(leadId,exceptCode,collectionName) {
  const sh=requestsSheet_(),rows=sh.getDataRange().getValues();
  for(let i=rows.length-1;i>=1;i--){
    const item=rowToObject_(rows[i]);
    if(item.kind==='upload'&&item.leadId===leadId&&(item.leadCollection||'crm_leads')===collectionName&&item.requestCode!==exceptCode&&['sent','preparing','processing'].includes(item.status)){
      setCellByHeader_(i+1,'status','expired');
    }
  }
}
function updateSessionUploaded_(code,file){
  ['fileId','fileName','mimeType','sizeBytes','uploadedAt'].forEach(k=>setCellByHeaderForCode_(code,k,file[k]));
}
function setCellByHeader_(row,header,value){requestsSheet_().getRange(row,HEADERS.indexOf(header)+1).setValue(value);}
function setCellByHeaderForCode_(code,header,value){
  const sh=requestsSheet_(),rows=sh.getDataRange().getValues(),col=HEADERS.indexOf('requestCode');
  for(let i=rows.length-1;i>=1;i--)if(rows[i][col]===code){setCellByHeader_(i+1,header,value);return;}
}
function appendProcessedMessageId_(code,id) {
  const sh=requestsSheet_(),rows=sh.getDataRange().getValues(),col=HEADERS.indexOf('processedMessageIds')+1,codeCol=HEADERS.indexOf('requestCode');
  for(let i=rows.length-1;i>=1;i--)if(rows[i][codeCol]===code){const old=String(rows[i][col-1]||'');sh.getRange(i+1,col).setValue(old?old+','+id:id);return;}
}
function newToken_(){return Utilities.getUuid().replace(/-/g,'')+Utilities.getUuid().replace(/-/g,'');}
function tokenHash_(token){
  const pepper=PropertiesService.getScriptProperties().getProperty('TOKEN_PEPPER');
  return Utilities.computeHmacSha256Signature(token,pepper).map(b=>('0'+(b&255).toString(16)).slice(-2)).join('');
}
function sanitizeFileName_(name){return String(name||'document').replace(/[\\\\/:*?"<>|#%{}~]/g,'_').replace(/[\\r\\n]/g,' ').trim().slice(0,100)||'document';}
function extractEmail_(from){const m=String(from||'').match(/<([^>]+)>/);return (m?m[1]:String(from||'')).trim();}
function sendReceiptEmail_(to,name,fileName) {
  if(!to||MailApp.getRemainingDailyQuota()<1)return;
  const greeting=name?'שלום '+escapeHtml_(name)+',':'שלום רב,';
  const html='<div dir="rtl" style="font-family:Arial,sans-serif;color:#1B3B5F;line-height:1.8"><h2>המסמך התקבל בהצלחה</h2><p>'+greeting+'</p><p>קיבלנו את המסמך <strong>'+escapeHtml_(fileName)+'</strong>. הוא נשמר באופן פרטי ויצורף לתיק שלך לבדיקה.</p><p>בברכה,<br>יצחק וולף – ייעוץ וניהול משכנתאות</p></div>';
  try {
    MailApp.sendEmail({to:to,subject:'אישור קבלת מסמך – יצחק וולף',body:'המסמך התקבל: '+fileName,htmlBody:html,name:'יצחק וולף – ייעוץ וניהול משכנתאות'});
  } catch (error) {
    console.error('Receipt email failed; document remains stored: ' + String(error.message || error));
  }
}
function notifyOwnerSyncIssue_(session,error){
  const owner=PropertiesService.getScriptProperties().getProperty('OWNER_EMAIL');
  if(!owner||MailApp.getRemainingDailyQuota()<1)return;
  MailApp.sendEmail(owner,'נדרשת השלמת סנכרון מסמך במערכת','המסמך נשמר ב-Drive אך לא סונכרן ל-Firebase.\nליד: '+session.leadId+'\nשם: '+session.customerName+'\nשגיאה: '+String(error.message||error).slice(0,400));
}
function escapeHtml_(v){return String(v||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
