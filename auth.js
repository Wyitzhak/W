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

  const login = () => A.signInWithPopup(auth, new A.GoogleAuthProvider());

  let seen = false;
  try { seen = sessionStorage.getItem('entry') === '1'; } catch {}
  await auth.authStateReady();

  if (!seen && !auth.currentUser) {
    const overlay = document.createElement('div');
    overlay.dir = 'rtl';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#1A314A;display:flex;align-items:center;justify-content:center;padding:1.5rem;font-family:Heebo,sans-serif';
    overlay.innerHTML = '<div style="background:#FAF8F5;color:#1B3B5F;border-radius:24px;padding:2.5rem 1.5rem;max-width:22rem;width:100%;text-align:center"><h2 style="font-size:1.7rem;font-weight:800;margin:0 0 .5rem">ברוכים הבאים</h2><p style="margin:0 0 .75rem">יצחק וולף – ייעוץ וניהול משכנתאות</p><p style="font-size:.9rem;line-height:1.6;margin:0 0 1.5rem">אפשר לעיין באתר ללא התחברות. לשליחת פנייה דרך הטופס נדרשת כניסה עם חשבון Google.</p><button data-google style="width:100%;padding:.85rem;border-radius:999px;background:#1B3B5F;color:#fff;font-weight:700">כניסה עם גוגל</button><button data-guest style="width:100%;padding:.85rem;margin-top:.75rem;font-weight:700;text-decoration:underline">המשך לעיון באתר</button></div>';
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
      if (!user) {
        showFeedback('כדי לשלוח פנייה יש להתחבר באמצעות חשבון Google.');
        const credential = await login();
        user = credential?.user || auth.currentUser;
      }
      if (!user) throw new Error('Google sign-in did not complete.');

      const details = [
        'שם מלא: ' + fullName,
        'טלפון: ' + phone,
        'דוא״ל ליצירת קשר: ' + customerEmail,
        'נושא הפנייה: ' + (topic || 'לא צוין'),
        bank ? 'בנק: ' + bank : '',
        notes ? 'הערות ונתוני מחשבון: ' + notes : ''
      ].filter(Boolean).join('\n').slice(0, 2900);

      await F.addDoc(F.collection(db, 'leads'), {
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
        createdAt: F.serverTimestamp()
      });

      showFeedback('תודה ' + fullName + ', הפנייה נקלטה ונשמרה במערכת. צוות יצחק וולף יתחיל בבדיקה ראשונית ויחזור אליכם.');
      form.reset();
    } catch (error) {
      console.error('Lead submission failed:', error);
      showFeedback('לא הצלחנו לשמור את הפנייה. בדקו שהתחברתם עם Google ונסו שוב. אם הבעיה נמשכת, אפשר ליצור קשר בטלפון או בדוא״ל שמופיעים באתר.', true);
    } finally {
      if (submitButton) {
        submitButton.disabled = false;
        submitButton.textContent = originalLabel;
      }
    }
  }, true);
}
