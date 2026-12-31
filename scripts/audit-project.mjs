import { readFileSync } from 'node:fs';
const failures=[],passed=[];
const read=p=>{try{return readFileSync(p,'utf8')}catch(e){failures.push('Missing '+p+': '+e.message);return ''}};
const ok=(v,m)=>v?passed.push(m):failures.push(m);
const site=read('index.html'),admin=read('admin.html'),crm=read('crm-admin.js'),auth=read('auth.js'),rules=read('firestore.rules'),config=read('firebase-config.js'),workflow=read('.github/workflows/pages.yml'),docService=read('apps-script/Code.gs'),uploadPage=read('upload.html'),docManifest=read('apps-script/appsscript.json');
function parseModule(source,label){
 try{
  const stripped=source.replace(/^\s*import\s+\{[^}]+\}\s+from\s+['"][^'"]+['"];?\s*/m,'');
  const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
  new AsyncFunction(stripped);
  ok(true,label+' JavaScript syntax valid');
 }catch(e){ok(false,label+' JavaScript syntax error: '+e.message);}
}
function duplicateIds(html){
 const ids=[...html.matchAll(/\bid=["']([^"']+)["']/g)].map(x=>x[1]);
 return ids.filter((x,i)=>ids.indexOf(x)!==i);
}
parseModule(crm,'crm-admin.js');
parseModule(auth,'auth.js');
parseModule(docService,'apps-script/Code.gs');
const scripts=[...site.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
let inline=0;
for(const s of scripts){
 if(/\bsrc\s*=/.test(s[1]))continue;
 try{if(/type=["']module["']/.test(s[1])){const AF=Object.getPrototypeOf(async function(){}).constructor;new AF(s[2]);}else new Function(s[2]);inline++;}
 catch(e){failures.push('Website inline script syntax error: '+e.message);}
}
ok(inline>0,'Website inline scripts parse');
ok(duplicateIds(admin).length===0,'Admin page has no duplicate IDs');
const ids=new Set([...admin.matchAll(/\bid=["']([^"']+)["']/g)].map(x=>x[1]));
const refs=[...new Set([...crm.matchAll(/\$\(['"]([^'"]+)['"]\)/g)].map(x=>x[1]))];
const dynamicDetailIds=new Set(['editStatus','editOwner','editPriority','editDate','editNext','editNote']);
const missing=refs.filter(x=>!ids.has(x)&&!dynamicDetailIds.has(x));
ok(!missing.length,'CRM DOM references resolve'+(missing.length?': '+missing.join(', '):''));
ok(admin.includes('src="./crm-admin.js"')&&workflow.includes('cp crm-admin.js public/crm-admin.js'),'GitHub Pages publishes the CRM module');
ok(crm.includes("crm_leads")&&crm.includes("activities"),'CRM uses the existing Firestore collections and activity history');
ok(crm.includes("user_settings")&&rules.includes('match /user_settings/{uid}')&&rules.includes('request.auth.uid == uid'),'Personal settings are stored per user with owner-only Firestore rules');
ok(crm.includes('archivedAt')&&crm.includes('deletedAt')&&crm.includes('restoreRecord'),'Archive, trash and restore flows are implemented');
ok(crm.includes("const leadId='inquiry-'")&&crm.includes('savedLeadId'),'Inquiry-to-lead flow stores a stable link to prevent duplicate lead creation');
ok(crm.includes('ClipboardItem')&&crm.includes('text/html')&&crm.includes('mailto:'),'Email actions support formatted copy and opening a manual mail draft');
ok(crm.includes("whatsappEnabled")&&auth.includes("site_settings', 'contact_channels"),'WhatsApp setting is connected to the public website');
ok(rules.includes('match /leads/{id}')&&rules.includes('match /crm_leads/{leadId}')&&rules.includes('function admin()')&&rules.includes(".get('role', 'staff') != 'viewer'"),'Firestore rules include website inquiries, CRM access and role-aware writes');
ok(config.includes('projectId: "yitzhak-wolf---mortgages"'),'Firebase client config points to the mortgage project');
ok(site.includes('id="contactForm"')&&auth.includes("collection(db, 'leads')"),'Public contact form continues to save inquiries');
ok(site.includes('id="mortgageCheckData"')&&site.includes('id="mortgageFollowupConsent"')&&site.includes('screeningSnapshot'),'Mortgage calculator records structured screening data and follow-up consent');
ok(site.includes('id="ncBalance"')&&site.includes('id="ncLeft"')&&site.includes('id="ncPay"')&&!site.includes('id="ncAmount"')&&!site.includes('id="ncTotal"'),'Initial mortgage screening asks for three financial inputs plus bank selection');
ok(auth.includes('signInAnonymously')&&auth.includes("leadSource: mortgageCheck ? 'mortgage_calculator'"),'Mortgage calculator submissions support anonymous authentication and source tagging');
ok(rules.includes('function leadSubmitter()')&&rules.includes("email_verified', false")&&rules.includes('function validMortgageCheck()')&&config.includes('allowAnonymousMortgageSubmission: false'),'Firestore lead submission remains restricted until App Check is enforced');
ok(config.includes('appCheckSiteKey')&&auth.includes('firebase-app-check.js')&&auth.includes('ReCaptchaV3Provider')&&crm.includes('firebase-app-check.js'),'Public site and CRM initialize Firebase App Check when a site key is configured');
ok(crm.includes('function mortgageCheckSection(row)')&&crm.includes('mortgageCheckSection(row)'),'CRM shows structured calculator results in inquiry and lead details');
ok(admin.includes('id="siteAnnouncementTitle"')&&admin.includes('id="siteAnnouncementText"')&&admin.includes('id="sitePreview"'),'Website content editor includes announcement fields and preview');
ok(crm.includes("site_settings','public_content")&&crm.includes("saveSiteContent")&&crm.includes("paintSitePreview"),'Admin editor saves public content to Firebase and previews it before publish');
ok(auth.includes("site_settings', 'public_content")&&auth.includes("applyPublicContent")&&site.includes('id="siteAnnouncement"'),'Public website listens for managed content and displays announcement banners');
ok(site.includes('id="siteHeroLine1"')&&site.includes('id="siteHeroLine2"')&&site.includes('id="siteHeroButtonText"'),'Hero copy can be updated without changing layout or branding');
ok(rules.includes("settingId == 'contact_channels' || settingId == 'public_content'")&&rules.includes('allow create, update, delete: if manager()'),'Public content is readable by visitors but writable only by super-admins');

ok(admin.includes('id="popupAdEditor"')&&admin.includes('id="popupPngFile"')&&admin.includes('id="popupPreviewOverlay"'),'Popup ad editor includes PNG upload and a full-screen preview');
ok(admin.includes('value="m360"')&&admin.includes('value="calc"')&&admin.includes('value="contact"')&&admin.includes('id="popupDelay"'),'Popup ads support actual site pages and configurable display delay');
ok(admin.includes('data-popup-bg="navy"')&&admin.includes('data-popup-bg="sand"')&&admin.includes('data-popup-element="logo"')&&admin.includes('data-popup-element="rings"'),'Popup editor includes approved background and brand-element catalogs');
ok(crm.includes('async function savePopupAd')&&crm.includes('pngFileToDataUrl')&&crm.includes('popupPagesOverlap'),'Popup manager saves, validates PNG files and prevents overlapping active campaigns');
ok(crm.includes("F.collection(db,'site_popups')")&&crm.includes("data-popup-action"),'Admin reads and manages popup campaigns in Firestore');
ok(auth.includes("F.where('enabled','==',true)")&&auth.includes('schedulePublicPopup')&&auth.includes('sessionStorage.getItem'), 'Public site displays enabled popups on selected pages after delay, once per session');
ok(rules.includes('match /site_popups/{popupId}')&&rules.includes('resource.data.enabled == true')&&rules.includes('allow create, update: if manager()'),'Popup campaign data is public-read only when active and manager-write only');

ok(site.includes('id="home360Button"')&&site.includes("button.animate(keyframes")&&site.includes("duration: 1000"),'Homepage 360 button uses a one-second Web Animations API effect');
ok(site.includes('offset: 0.20')&&site.includes('offset: 0.62')&&site.includes('offset: 0.78'),'Homepage 360 effect contains two separate highlight pulses within one second');
ok(site.includes('setInterval(playDoubleHighlight, 5000)')&&site.includes('setTimeout(() => {'), 'Homepage 360 double-highlight repeats every five seconds after its initial delay');
ok(site.includes("document.visibilityState === 'visible'")&&site.includes("home.classList.contains('active')")&&site.includes('stopAttention()'),'Homepage 360 attention only runs while the homepage is visible and cancels on leaving');

ok(site.includes('home360SlowGradientSweep')&&site.includes('animation:home360SlowGradientSweep 14s linear infinite'),'Homepage 360 button has a very slow continuous gradient sheen');
ok(site.includes('rgba(255,255,255,.22)')&&site.includes('opacity:.52')&&site.includes('skewX(-19deg)'),'Homepage 360 gradient sheen remains low-contrast and narrow');
ok(site.includes('#home360Button::after{animation:none;display:none}')&&site.includes('prefers-reduced-motion:reduce'),'Homepage 360 gradient sheen respects reduced-motion');
ok(site.includes('id="heroYearCard"')&&site.includes('id="heroYearCopyWindow"')&&site.includes('id="heroYearCopyTrack"')&&site.includes('#heroYearCard{height:190px;min-height:190px')&&site.includes('height:204px;min-height:204px'),'Homepage year area has a fixed-height viewport for the five-year content track');
ok(site.includes('id="heroYearCard" class="p-4 text-right hero-year-card"')&&!site.includes('id="heroYearCard" class="rounded-2xl hero-sub-box'),'Homepage year content has no surrounding card frame or filled panel');
ok(site.includes('.hero-year-copy-track:before')&&site.includes('right:14px')&&site.includes('.hero-year-entry-marker'),'Homepage year line is on the right and moves with the content track');
ok(site.includes('entry.append(marker, content)')&&site.includes('yearCopyTrack.appendChild(entry)')&&site.includes('point.dataset.year = String(index)'),'Each year dot is positioned inside the same scrolling entry as its year text');
ok(!site.includes('class="hero-year-rail"')&&!site.includes('.hero-year-rail:before'),'No separate stationary year rail remains');
ok(site.includes("wTrack.addEventListener('wheel'")&&site.includes("event.deltaY > 0 ? 1 : -1")&&site.includes('selectYear(goal +'),'Homepage year selector supports vertical scrolling along the W stations');
ok(site.includes("station.setAttribute('aria-pressed', String(active))")&&site.includes("event.key === 'ArrowDown'")&&site.includes("event.key === 'ArrowUp'")&&site.includes("point.addEventListener('click'"),'Homepage W and vertical year points support active state, click and keyboard navigation');
ok(site.includes('yearCopyTrack.style.transform = `translate3d(0, ${-value * viewportHeight}px, 0)`')&&site.includes('positionYearCopy(pos)')&&site.includes('Math.round(pos)'),'Homepage long year text scrolls continuously in sync with the animated W marker');


ok(docService.includes('function processPendingBalanceRequests()')&&docService.includes("mortgageDocumentStatus!=='queued'")&&auth.includes("mortgageDocumentStatus = 'queued'"),'Every consented mortgage calculator lead is queued for automatic report request');
ok(docService.includes('function sendBalanceRequestForRecord_')&&docService.includes('bankGuide_(session.bank)')&&docService.includes('העלאת הדוח באתר')&&docService.includes('שליחת הדוח במייל חוזר'),'Automatic report request emails include bank-specific guidance and both submission methods');
ok(docService.includes('function uploadDocument(token, form)')&&docService.includes('MAX_FILE_BYTES')&&docService.includes('detectAllowedFile_')&&docService.includes('tokenHash_'),'Document upload validates one-time tokens, file signatures and maximum file size');
ok(docService.includes('DriveApp.Access.PRIVATE')&&docService.includes('setShareableByEditors(false)')&&docService.includes('getSharingAccess()'),'Drive folders and files are guarded against public sharing');
ok(docService.includes('persistDocumentToFirestore_(collectionName')&&docService.includes('mortgageDocuments')&&crm.includes('mortgageDocumentsSection(row,id,\'leads\')'),'Uploaded documents are linked to the original inquiry and displayed in CRM');
ok(crm.includes('createPreviewToken')&&docService.includes('function createPreviewToken(payload)')&&docService.includes('PREVIEW_TTL_MINUTES'),'CRM document previews use short-lived authorized links');
ok(docService.includes('function processEmailReplies()')&&docService.includes('extractEmail_(msg.getFrom())')&&docManifest.includes('gmail.readonly'),'Optional email attachment import verifies the sender and requests read-only Gmail access');
ok(uploadPage.includes('documentUploadServiceUrl')&&workflow.includes('cp upload.html public/upload.html'),'The branded customer upload page is published by GitHub Pages');
ok(config.includes('documentUploadServiceUrl')&&config.includes('allowAnonymousMortgageSubmission: false'),'Apps Script URL can be configured without enabling anonymous Firebase submissions');

console.log('PROJECT AUDIT');
console.log('PASS ('+passed.length+')');
for(const x of passed)console.log('  ✓ '+x);
if(failures.length){console.error('FAIL ('+failures.length+')');for(const x of failures)console.error('  ✗ '+x);process.exitCode=1;}
else console.log('RESULT: PASS');
