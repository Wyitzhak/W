import { config } from './firebase-config.js';

const FIREBASE_VERSION = '10.12.2';
const CDN = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/`;

if (config?.apiKey && !config.apiKey.startsWith('PASTE')) {
  start().catch((error) => {
    console.error('Firebase initialization failed:', error);
    showFeedback('לא הצלחנו להתחבר למערכת הפניות. רעננו את העמוד ונסו שוב.');
  });
}

function showFeedback(message, isError = false) {
  const box = document.getElementById('formFeedback');
  if (!box) return;
  box.classList.remove('hidden');
  box.textContent = message;
  box.style.borderColor = isError ? '#B91C1C' : '#C59B27';
}

async function start() {
  const [{ initializeApp }, A, F] = await Promise.all([
    import(CDN + 'firebase-app.js'),
    import(CDN + 'firebase-auth.js'),
    import(CDN + 'firebase-firestore.js')
  ]);

  const app = initializeApp(config);
  let appCheckReady = false;
  if (config.appCheckSiteKey) {
    try {
      const AC = await import(CDN + 'firebase-app-check.js');
      AC.initializeAppCheck(app, {
        provider: new AC.ReCaptchaV3Provider(config.appCheckSiteKey),
        isTokenAutoRefreshEnabled: true
      });
      appCheckReady = true;
    } catch (appCheckError) {
      console.error('Firebase App Check initialization failed:', appCheckError);
    }
  }
  const auth = A.getAuth(app);
  const db = F.getFirestore(app);

  // WhatsApp contact links are disabled by default for this site.
  // A manager may switch them on from the admin settings screen.
  const whatsappStyle = document.createElement('style');
  whatsappStyle.textContent = '.site-whatsapp-off [data-whatsapp-cta="true"]{display:none!important}';
  document.head.appendChild(whatsappStyle);

  const markWhatsAppControls = () => {
    document.querySelectorAll('a,button,[role="button"]').forEach((element) => {
      const href = (element.getAttribute('href') || '').toLowerCase();
      const label = [
        element.textContent || '',
        element.getAttribute('aria-label') || '',
        element.getAttribute('title') || ''
      ].join(' ').toLowerCase();
      if (/wa\.me|wa\.link|whatsapp\.com|whatsapp:/.test(href) || /וואטסאפ|whatsapp/.test(label)) {
        element.setAttribute('data-whatsapp-cta', 'true');
      }
    });
  };

  const setWhatsAppEnabled = (enabled) => {
    document.documentElement.classList.toggle('site-whatsapp-off', !enabled);
    markWhatsAppControls();
  };

  // Default is OFF until Firebase confirms an explicit ON value.
  setWhatsAppEnabled(false);
  const whatsappObserver = new MutationObserver(markWhatsAppControls);
  // Detect WhatsApp controls added later or changed in place by dynamic page scripts.
  // data-whatsapp-cta is intentionally excluded from the attribute filter to avoid loops.
  whatsappObserver.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['href', 'aria-label', 'title'],
    characterData: true
  });
  F.onSnapshot(F.doc(db, 'site_settings', 'contact_channels'), (snapshot) => {
    const enabled = snapshot.exists() && snapshot.data().whatsappEnabled === true;
    setWhatsAppEnabled(enabled);
  }, (error) => {
    console.warn('Could not load public contact channel settings; WhatsApp stays disabled.', error);
    setWhatsAppEnabled(false);
  });

  // Editable public copy and announcement banner. The public client can read this
  // document; only authorized site managers can change it through Firestore rules.
  const safePublicUrl = (value) => {
    const url = String(value || '').trim();
    return /^https:\/\//i.test(url) ||
      /^tel:\+?[0-9().\-\s]+$/i.test(url) ||
      /^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(url);
  };

  const applyPublicContent = (data = {}) => {
    const setText = (id, value, fallback) => {
      const el = document.getElementById(id);
      if (el) el.textContent = typeof value === 'string' && value.trim() ? value : fallback;
    };
    setText('siteHeroLine1', data.heroLine1, 'משכנתא זה תהליך,');
    setText('siteHeroLine2', data.heroLine2, 'לא פעולה.');
    setText('siteHeroButtonText', data.heroButtonText, 'הכירו את משכנתא 360');

    const banner = document.getElementById('siteAnnouncement');
    const title = document.getElementById('siteAnnouncementTitle');
    const body = document.getElementById('siteAnnouncementText');
    const button = document.getElementById('siteAnnouncementButton');
    const enabled = data.announcementEnabled === true &&
      String(data.announcementTitle || '').trim() &&
      String(data.announcementText || '').trim();
    if (banner) banner.classList.toggle('hidden', !enabled);
    if (title) title.textContent = enabled ? String(data.announcementTitle).slice(0, 90) : '';
    if (body) body.textContent = enabled ? String(data.announcementText).slice(0, 280) : '';
    const label = String(data.announcementButtonText || '').trim().slice(0, 36);
    const href = String(data.announcementButtonUrl || '').trim().slice(0, 300);
    const showButton = !!enabled && !!label && safePublicUrl(href);
    if (button) {
      button.classList.toggle('hidden', !showButton);
      if (showButton) {
        button.textContent = label;
        button.href = href;
        button.target = /^https:\/\//i.test(href) ? '_blank' : '_self';
      } else {
        button.removeAttribute('href');
        button.textContent = '';
      }
    }
  };

  applyPublicContent();
  F.onSnapshot(F.doc(db, 'site_settings', 'public_content'), (snapshot) => {
    applyPublicContent(snapshot.exists() ? snapshot.data() : {});
  }, (error) => {
    console.warn('Could not load public website content; original site copy remains active.', error);
    applyPublicContent();
  });


  // Popup campaigns are public content, selected by the page currently shown.
  // Each active campaign is displayed once per browser session after its configured delay.
  const popupPageNames = ['home','m360','calc','about','contact'];
  let publicPopupAds = [];
  let popupTimer = null;
  let popupLastPage = '';
  let popupOverlay = null;
  let popupEscapeHandler = null;
  let popupPreviousOverflow = '';
  let popupShownId = '';

  const popupBgStyles = {
    navy: 'linear-gradient(145deg,#1A314A,#0F233A)',
    cream: 'linear-gradient(145deg,#FAF8F5,#F3EDE4)',
    gold: 'linear-gradient(145deg,#E5C76B,#C59B27)',
    blue: 'linear-gradient(145deg,#1B3B5F,#52769A)',
    pearl: 'linear-gradient(145deg,#fff,#e8edf2)',
    sand: 'linear-gradient(145deg,#E7DCCB,#FAF8F5)'
  };
  const popupTextColors = {navy:'#fff',cream:'#1B3B5F',gold:'#0F233A',blue:'#fff',pearl:'#1B3B5F',sand:'#1B3B5F'};
  const popupSafeImage = value => typeof value === 'string' &&
    value.startsWith('data:image/png;base64,') && value.length <= 900000;

  const getActivePopupPage = () => {
    const active = document.querySelector('.page-view.active');
    const page = active?.id?.replace(/^view-/, '') || 'home';
    return popupPageNames.includes(page) ? page : 'home';
  };
  const popupWasShown = id => {
    try { return sessionStorage.getItem('site-popup-seen-' + id) === '1'; }
    catch { return popupShownId === id; }
  };
  const markPopupShown = id => {
    popupShownId = id;
    try { sessionStorage.setItem('site-popup-seen-' + id, '1'); } catch {}
  };

  const makePopupDecor = (parent, elements = [], background = 'navy') => {
    (Array.isArray(elements) ? elements : []).forEach(kind => {
      if (!['logo','rings','goldline','dots','orbit'].includes(kind)) return;
      if (kind === 'logo') {
        const logo = document.createElement('img');
        logo.src = './email-logo.svg';
        logo.alt = '';
        logo.className = 'site-popup-decor-logo';
        parent.appendChild(logo);
      } else {
        const shape = document.createElement('span');
        shape.className = 'site-popup-decor-' + kind;
        parent.appendChild(shape);
      }
    });
  };

  const closePublicPopup = () => {
    if (popupEscapeHandler) document.removeEventListener('keydown',popupEscapeHandler);
    popupEscapeHandler = null;
    if (popupOverlay) popupOverlay.remove();
    popupOverlay = null;
    document.body.style.overflow = popupPreviousOverflow;
  };

  const showPublicPopup = ad => {
    if (popupOverlay || !ad || !ad.id || !popupSafeImage(ad.imageDataUrl)) return;
    if (!popupBgStyles[ad.background]) return;
    popupOverlay = document.createElement('div');
    popupOverlay.className = 'site-popup-overlay';
    popupOverlay.setAttribute('role','dialog');
    popupOverlay.setAttribute('aria-modal','true');
    popupOverlay.setAttribute('aria-label',String(ad.title || 'הודעה'));
    const card = document.createElement('div');
    card.className = 'site-popup-card popup-bg-' + ad.background;
    card.style.background = popupBgStyles[ad.background];
    card.style.color = popupTextColors[ad.background] || '#fff';
    const decor = document.createElement('div');
    decor.className = 'site-popup-decor';
    makePopupDecor(decor,ad.elements,ad.background);
    const close = document.createElement('button');
    close.type = 'button';close.className='site-popup-close';close.textContent='×';
    close.setAttribute('aria-label','סגירת המודעה');
    close.addEventListener('click',closePublicPopup);
    const content = document.createElement('div');
    content.className='site-popup-content';
    const image = document.createElement('img');
    image.className='site-popup-image';image.src=ad.imageDataUrl;
    image.alt=String(ad.title||'תמונה במודעה').slice(0,90);
    const title = document.createElement('h2');
    title.textContent=String(ad.title||'').slice(0,90);
    const body = document.createElement('p');
    body.textContent=String(ad.body||'').slice(0,420);
    content.append(image,title,body);
    if(ad.linkType!=='none' && String(ad.buttonText||'').trim()){
      const button = document.createElement('a');
      button.className='site-popup-cta';
      button.textContent=String(ad.buttonText).slice(0,36);
      if(ad.linkType==='internal' && popupPageNames.includes(ad.linkTarget)){
        button.href='#';
        button.addEventListener('click',event=>{
          event.preventDefault();
          closePublicPopup();
          const nav = document.querySelector('[data-nav="' + ad.linkTarget + '"]');
          if(nav)nav.click();
        });
      } else if(ad.linkType==='external' && /^https:\/\/\S+$/i.test(String(ad.linkTarget||''))){
        button.href=ad.linkTarget;
        button.target='_blank';
        button.rel='noopener noreferrer';
        button.addEventListener('click',closePublicPopup);
      } else {
        button.removeAttribute('href');
        button.classList.add('site-popup-cta-disabled');
      }
      content.appendChild(button);
    }
    card.append(decor,close,content);
    popupOverlay.appendChild(card);
    popupOverlay.addEventListener('click',event=>{if(event.target===popupOverlay)closePublicPopup();});
    popupPreviousOverflow=document.body.style.overflow;
    document.body.style.overflow='hidden';
    document.body.appendChild(popupOverlay);
    popupEscapeHandler=event=>{if(event.key==='Escape')closePublicPopup();};
    document.addEventListener('keydown',popupEscapeHandler);
    close.focus({preventScroll:true});
    markPopupShown(ad.id);
  };

  const schedulePublicPopup = (force = false) => {
    const page = getActivePopupPage();
    if (!force && page === popupLastPage) return;
    popupLastPage = page;
    clearTimeout(popupTimer);
    if (popupOverlay) return;
    const candidates = publicPopupAds.filter(ad =>
      ad.enabled === true &&
      Array.isArray(ad.pages) &&
      (ad.pages.includes('*') || ad.pages.includes(page)) &&
      !popupWasShown(ad.id)
    );
    const ad = candidates[0];
    if (!ad) return;
    const delay = Math.max(0,Math.min(60,Number(ad.delaySeconds)||0))*1000;
    popupTimer = setTimeout(()=>{
      if(getActivePopupPage()!==page || popupWasShown(ad.id) || popupOverlay)return;
      showPublicPopup(ad);
    },delay);
  };

  const popupStyle = document.createElement('style');
  popupStyle.textContent = `
    .site-popup-overlay{position:fixed;inset:0;z-index:10050;background:rgba(5,17,30,.78);backdrop-filter:blur(5px);display:grid;place-items:center;padding:18px;animation:sitePopupFade .22s ease-out}
    .site-popup-card{position:relative;isolation:isolate;width:min(560px,100%);max-height:min(90vh,820px);overflow:auto;border-radius:25px;padding:32px 28px;display:grid;place-items:center;box-shadow:0 28px 90px rgba(0,0,0,.42);animation:sitePopupRise .28s ease-out}
    .site-popup-content{position:relative;z-index:2;width:100%;display:grid;justify-items:center;gap:14px;text-align:center}
    .site-popup-image{max-width:100%;width:auto;height:auto;max-height:280px;object-fit:contain}
    .site-popup-content h2{font-family:Heebo,sans-serif;font-weight:900;font-size:clamp(23px,5vw,34px);line-height:1.2;margin:0}
    .site-popup-content p{font-family:Assistant,sans-serif;font-size:16px;line-height:1.8;white-space:pre-wrap;margin:0;max-width:38em}
    .site-popup-cta{display:inline-flex;align-items:center;justify-content:center;background:#C59B27;color:#0F233A!important;border-radius:999px;padding:11px 25px;font-family:Heebo,sans-serif;font-weight:800;font-size:14px;text-decoration:none!important;margin-top:4px;transition:transform .18s,filter .18s}
    .site-popup-cta:hover{transform:translateY(-2px);filter:brightness(1.05)}
    .popup-bg-cream .site-popup-cta,.popup-bg-pearl .site-popup-cta,.popup-bg-sand .site-popup-cta{background:#1B3B5F;color:#fff!important}
    .site-popup-cta-disabled{opacity:.5;pointer-events:none}
    .site-popup-close{position:absolute;z-index:5;left:13px;top:12px;width:36px;height:36px;border:1px solid currentColor;border-radius:50%;background:rgba(255,255,255,.18);color:inherit;font-size:28px;line-height:1;cursor:pointer}
    .site-popup-decor{position:absolute;inset:0;z-index:1;overflow:hidden;pointer-events:none}
    .site-popup-decor-logo{position:absolute;top:18px;right:18px;width:118px;max-height:42px;object-fit:contain;opacity:.2;filter:brightness(0) invert(1)}
    .site-popup-decor-rings:before,.site-popup-decor-rings:after{content:"";position:absolute;width:190px;height:190px;border:2px solid rgba(229,199,107,.34);border-radius:50%;right:-72px;bottom:-76px}
    .site-popup-decor-rings:after{width:145px;height:145px;right:-49px;bottom:-53px}
    .site-popup-decor-goldline:before{content:"";position:absolute;width:70%;height:2px;background:#E5C76B;bottom:28px;right:0;opacity:.75}
    .site-popup-decor-dots{position:absolute;left:25px;bottom:24px;width:72px;height:20px;background:radial-gradient(circle,#E5C76B 2px,transparent 3px) 0 0/16px 16px}
    .site-popup-decor-orbit:before,.site-popup-decor-orbit:after{content:"";position:absolute;width:160px;height:160px;border:2px solid rgba(229,199,107,.34);border-radius:50%;left:-70px;top:-65px}
    .site-popup-decor-orbit:after{width:110px;height:110px;left:-45px;top:-40px}
    .popup-bg-cream .site-popup-decor-logo,.popup-bg-pearl .site-popup-decor-logo,.popup-bg-sand .site-popup-decor-logo{filter:none;opacity:.12}
    .popup-bg-cream .site-popup-decor-rings:before,.popup-bg-cream .site-popup-decor-rings:after,.popup-bg-pearl .site-popup-decor-rings:before,.popup-bg-pearl .site-popup-decor-rings:after,.popup-bg-sand .site-popup-decor-rings:before,.popup-bg-sand .site-popup-decor-rings:after{border-color:rgba(27,59,95,.18)}
    @keyframes sitePopupFade{from{opacity:0}to{opacity:1}}
    @keyframes sitePopupRise{from{opacity:0;transform:translateY(14px) scale(.98)}to{opacity:1;transform:translateY(0) scale(1)}}
    @media(max-width:520px){.site-popup-card{padding:28px 18px;border-radius:18px;max-height:92vh}.site-popup-content p{font-size:14px}.site-popup-image{max-height:220px}}
    @media(prefers-reduced-motion:reduce){.site-popup-overlay,.site-popup-card{animation:none}}
  `;
  document.head.appendChild(popupStyle);

  F.onSnapshot(F.query(F.collection(db,'site_popups'),F.where('enabled','==',true)),snapshot=>{
    publicPopupAds=snapshot.docs.map(doc=>({id:doc.id,...doc.data()}))
      .filter(ad=>ad.id && Array.isArray(ad.pages) && popupSafeImage(ad.imageDataUrl) && popupBgStyles[ad.background])
      .sort((a,b)=>(a.createdAt?.seconds||0)-(b.createdAt?.seconds||0));
    popupLastPage='';
    schedulePublicPopup(true);
  },error=>console.warn('Could not load public popup ads.',error));

  const pageNodes=[...document.querySelectorAll('.page-view')];
  if(pageNodes.length){
    const popupPageObserver=new MutationObserver(()=>schedulePublicPopup());
    pageNodes.forEach(node=>popupPageObserver.observe(node,{attributes:true,attributeFilter:['class']}));
  }
  document.addEventListener('click',event=>{
    if(event.target.closest('[data-nav]'))setTimeout(()=>schedulePublicPopup(),80);
  });
  schedulePublicPopup(true);

  const login = () => A.signInWithPopup(auth, new A.GoogleAuthProvider());

  let seen = false;
  try { seen = sessionStorage.getItem('entry') === '1'; } catch {}
  await auth.authStateReady();

  if (!seen && !auth.currentUser) {
    const overlay = document.createElement('div');
    overlay.dir = 'rtl';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#1A314A;display:flex;align-items:center;justify-content:center;padding:1.5rem;font-family:Heebo,sans-serif';
    overlay.innerHTML = '<div style="background:#FAF8F5;color:#1B3B5F;border-radius:24px;padding:2.5rem 1.5rem;max-width:22rem;width:100%;text-align:center"><h2 style="font-size:1.7rem;font-weight:800;margin:0 0 .5rem">ברוכים הבאים</h2><p style="margin:0 0 .75rem">יצחק וולף – ייעוץ וניהול משכנתאות</p><p style="font-size:.9rem;line-height:1.6;margin:0 0 1.5rem">אפשר לעיין באתר ללא התחברות. בעת שליחת פנייה ייתכן שתידרש התחברות מאובטחת לצורך שמירת הפרטים במערכת.</p><button data-google style="width:100%;padding:.85rem;border-radius:999px;background:#1B3B5F;color:#fff;font-weight:700">כניסה עם גוגל</button><button data-guest style="width:100%;padding:.85rem;margin-top:.75rem;font-weight:700;text-decoration:underline">המשך לעיון באתר</button></div>';
    document.body.appendChild(overlay);

    const close = () => {
      try { sessionStorage.setItem('entry', '1'); } catch {}
      overlay.remove();
    };
    overlay.querySelector('[data-guest]').addEventListener('click', close);
    overlay.querySelector('[data-google]').addEventListener('click', async () => {
      try { await login(); close(); }
      catch (error) { showFeedback('הכניסה עם Google לא הושלמה. אפשר לנסות שוב בעת שליחת הפנייה.'); }
    });
  }

  const form = document.getElementById('contactForm');
  if (!form) return;

  const submitButton = form.querySelector('button[type="submit"]');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();

    const value = (id) => (document.getElementById(id)?.value || '').trim();
    const fullName = value('fullName');
    const phone = value('phone');
    const customerEmail = value('customerEmail').toLowerCase();
    const topic = value('topic');
    const bank = value('bank') || value('ncBank');
    const notes = value('notes');
    const mortgageCheckRaw = value('mortgageCheckData');
    let mortgageCheck = null;
    if (mortgageCheckRaw) {
      try { mortgageCheck = JSON.parse(mortgageCheckRaw); }
      catch { showFeedback('נתוני הבדיקה לא נקראו כראוי. חזרו למחשבון ובצעו בדיקה מחדש.', true); return; }
      if (!document.getElementById('mortgageFollowupConsent')?.checked) {
        showFeedback('כדי לשמור את נתוני המשכנתא ולהמשיך במעקב, יש לאשר את תנאי השמירה והפנייה.', true);
        return;
      }
    }

    if (!fullName || !phone || !customerEmail) {
      showFeedback('נא למלא שם מלא, טלפון וכתובת דוא״ל.', true);
      return;
    }
    if (fullName.length > 120 || phone.length > 30 || customerEmail.length > 254 || notes.length > 1000) {
      showFeedback('אחד השדות ארוך מהמותר. שם עד 120 תווים, טלפון עד 30, דוא״ל עד 254 והערה עד 1,000 תווים.', true);
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
      showFeedback('כתובת הדוא״ל אינה תקינה. בדקו אותה ונסו שוב.', true);
      return;
    }

    const originalLabel = submitButton?.textContent || 'שליחת פנייה';
    if (submitButton) {
      submitButton.disabled = true;
      submitButton.textContent = 'שולחים את הפנייה...';
    }

    try {
      let user = auth.currentUser;
      const anonymousSubmissionAllowed = appCheckReady && config.allowAnonymousMortgageSubmission === true;
      if (user?.isAnonymous && !anonymousSubmissionAllowed) {
        await A.signOut(auth);
        user = null;
      }
      if (!user) {
        if (mortgageCheck && anonymousSubmissionAllowed) {
          try {
            const credential = await A.signInAnonymously(auth);
            user = credential?.user || auth.currentUser;
          } catch (authError) {
            if (authError?.code === 'auth/operation-not-allowed') {
              throw new Error('שליחת פנייה כאורח עדיין אינה מופעלת. יש להפעיל Firebase Authentication > Anonymous ולהחיל את firestore.rules המעודכן.');
            }
            throw authError;
          }
        } else {
          showFeedback(mortgageCheck
            ? 'כדי לשמור את נתוני בדיקת המשכנתא, יש להתחבר באמצעות חשבון Google בשלב זה.'
            : 'כדי לשלוח פנייה יש להתחבר באמצעות חשבון Google.');
          const credential = await login();
          user = credential?.user || auth.currentUser;
        }
      }
      if (!user) throw new Error('לא ניתן לאמת את הפנייה.');

      const details = [
        'שם מלא: ' + fullName,
        'טלפון: ' + phone,
        'דוא״ל ליצירת קשר: ' + customerEmail,
        'נושא הפנייה: ' + (topic || 'לא צוין'),
        bank ? 'בנק: ' + bank : '',
        notes ? 'הערות ונתוני מחשבון: ' + notes : ''
      ].filter(Boolean).join('\n').slice(0, 2900);

      const leadRecord = {
        uid: user.uid,
        email: user.email || '',
        fullName,
        phone,
        customerEmail,
        topic: topic || 'לא צוין',
        bank: bank || '',
        notes: notes || '',
        details,
        source: 'website',
        leadSource: mortgageCheck ? 'mortgage_calculator' : 'website_contact',
        createdAt: F.serverTimestamp()
      };
      if (mortgageCheck) {
        leadRecord.mortgageCheck = mortgageCheck;
        leadRecord.mortgageFollowupConsent = true;
        leadRecord.mortgageFollowupConsentAt = F.serverTimestamp();
        leadRecord.mortgageStage = 'initial_screening_completed';
        leadRecord.mortgageDocumentStatus = 'queued';
        leadRecord.mortgageActivityLog = [{
          type: 'initial_screening',
          message: 'הבדיקה הראשונית הושלמה',
          note: 'תוצאה: ' + String(mortgageCheck?.result?.label || mortgageCheck?.result?.code || 'נדרש בירור'),
          createdAt: new Date().toISOString()
        }];
      }
      await F.addDoc(F.collection(db, 'leads'), leadRecord);

      showFeedback(mortgageCheck
        ? 'תודה ' + fullName + ', נתוני המשכנתא ותוצאת הבדיקה נשמרו במערכת. נוכל להמשיך בבדיקת התיק לאחר קבלת דוח היתרות.'
        : 'תודה ' + fullName + ', הפנייה נקלטה ונשמרה במערכת. צוות יצחק וולף יחזור אליכם.');
      form.reset();
      const consentWrap = document.getElementById('mortgageFollowupConsentWrap');
      if (consentWrap) consentWrap.classList.add('hidden');
      const mortgageDataField = document.getElementById('mortgageCheckData');
      if (mortgageDataField) mortgageDataField.value = '';
      const consentField = document.getElementById('mortgageFollowupConsent');
      if (consentField) { consentField.checked = false; consentField.required = false; }
    } catch (error) {
      console.error('Lead submission failed:', error);
      showFeedback(error?.message || 'לא הצלחנו לשמור את הפנייה. בדקו את החיבור ונסו שוב. אם הבעיה נמשכת, אפשר ליצור קשר בטלפון או בדוא״ל שמופיעים באתר.', true);
    } finally {
      if (submitButton) {
        submitButton.disabled = false;
        submitButton.textContent = originalLabel;
      }
    }
  }, true);
}
