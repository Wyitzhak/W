import { config, OWNER } from './firebase-config.js';
const V = 'https://www.gstatic.com/firebasejs/10.12.2/';
if (!config.apiKey.startsWith('PASTE')) start();
async function start() {
  const { initializeApp } = await import(V + 'firebase-app.js');
  const A = await import(V + 'firebase-auth.js');
  const F = await import(V + 'firebase-firestore.js');
  const app = initializeApp(config), auth = A.getAuth(app), db = F.getFirestore(app);
  const login = () => A.signInWithPopup(auth, new A.GoogleAuthProvider());

  // entry screen: Google or guest
  let seen = false;
  try { seen = sessionStorage.getItem('entry') === '1'; } catch {}
  await auth.authStateReady();
  if (!seen && !auth.currentUser) {
    const d = document.createElement('div');
    d.dir = 'rtl';
    d.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#1A314A;display:flex;align-items:center;justify-content:center;padding:1.5rem;font-family:Heebo,sans-serif';
    d.innerHTML = '<div style="background:#FAF8F5;color:#1B3B5F;border-radius:24px;padding:2.5rem 1.5rem;max-width:22rem;width:100%;text-align:center"><h2 style="font-size:1.7rem;font-weight:800;margin:0 0 .5rem">ברוכים הבאים</h2><p style="margin:0 0 1.75rem">יצחק וולף – ייעוץ וניהול משכנתאות</p><button data-g style="width:100%;padding:.85rem;border-radius:999px;background:#1B3B5F;color:#fff;font-weight:700">כניסה עם גוגל</button><button data-s style="width:100%;padding:.85rem;margin-top:.75rem;font-weight:700;text-decoration:underline">המשך כאורח</button></div>';
    document.body.appendChild(d);
    const close = () => { try { sessionStorage.setItem('entry', '1'); } catch {} d.remove(); };
    d.querySelector('[data-s]').onclick = close;
    d.querySelector('[data-g]').onclick = () => login().then(close).catch(() => {});
  }

  // leaving details requires sign-in; signed-in submissions are saved
  const form = document.querySelector('#view-contact form');
  if (!form) return;
  form.addEventListener('submit', async (e) => {
    const val = (id) => (document.getElementById(id)?.value || '').trim();
    if (!val('fullName') || !val('phone')) return; // the site shows its own message
    const user = auth.currentUser;
    if (!user) {
      e.preventDefault(); e.stopImmediatePropagation();
      try { await login(); form.requestSubmit(); }
      catch { alert('כדי להשאיר פרטים צריך להתחבר עם חשבון גוגל.'); }
      return;
    }
    const details = [...form.querySelectorAll('input,select,textarea')]
      .filter((f) => f.value && (!['radio', 'checkbox'].includes(f.type) || f.checked))
      .map((f) => `${(f.labels?.[0]?.textContent || f.name || f.id).trim()}: ${f.value}`).join('\n').slice(0, 2900);
    F.addDoc(F.collection(db, 'leads'), { uid: user.uid, email: user.email, details, createdAt: F.serverTimestamp() })
      .catch(() => alert('הפנייה לא נשמרה. אפשר לפנות בוואטסאפ או במייל.'));
  }, true);
}
