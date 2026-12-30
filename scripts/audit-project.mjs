import { readFileSync } from 'node:fs';

const failures = [];
const warnings = [];
const passed = [];
const read = (path) => {
  try { return readFileSync(path, 'utf8'); }
  catch (error) {
    failures.push('Missing required file: ' + path + ' (' + error.message + ')');
    return '';
  }
};
const ok = (condition, message) => {
  if (condition) passed.push(message);
  else failures.push(message);
};
const warn = (condition, message) => {
  if (!condition) warnings.push(message);
};
const unique = (items) => [...new Set(items)];
const duplicates = (items) => unique(items.filter((item, index) => items.indexOf(item) !== index));

const site = read('index.html');
const admin = read('admin.html');
const auth = read('auth.js');
const rules = read('firestore.rules');
const config = read('firebase-config.js');
const firebaseJson = read('firebase.json');
const firebaserc = read('.firebaserc');
const workflow = read('.github/workflows/pages.yml');
const functions = read('functions/index.js');
const functionsPackage = read('functions/package.json');

function compileHtmlScripts(html, label) {
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  let parsed = 0;
  for (let index = 0; index < scripts.length; index += 1) {
    const attrs = scripts[index][1];
    const body = scripts[index][2];
    if (/\bsrc\s*=/.test(attrs)) continue;
    try {
      if (/\btype\s*=\s*["']module["']/.test(attrs)) {
        const stripped = body.replace(/^\s*import\s+\{[^}]+\}\s+from\s+['"][^'"]+['"];\s*/gm, '');
        const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
        new AsyncFunction(stripped);
      } else {
        new Function(body);
      }
      parsed += 1;
    } catch (error) {
      failures.push(label + ' inline script #' + index + ' syntax error: ' + error.message);
    }
  }
  ok(parsed > 0, label + ': inline JavaScript parses (' + parsed + ' scripts)');
}

compileHtmlScripts(site, 'Website');
compileHtmlScripts(admin, 'Admin');

try {
  const authWithoutImport = auth.replace(/^\s*import\s+\{\s*config\s*\}\s+from\s+['"]\.\/firebase-config\.js['"];\s*/m, '');
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  new AsyncFunction(authWithoutImport);
  passed.push('auth.js module syntax valid');
} catch (error) {
  failures.push('auth.js syntax error: ' + error.message);
}

try {
  new Function(functions);
  passed.push('Cloud Functions JavaScript syntax valid');
} catch (error) {
  failures.push('functions/index.js syntax error: ' + error.message);
}

function checkNoDuplicateIds(html, label) {
  const ids = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map((match) => match[1]);
  const repeated = duplicates(ids);
  ok(repeated.length === 0, label + ': no duplicate static IDs' + (repeated.length ? ' (' + repeated.join(', ') + ')' : ''));
}
checkNoDuplicateIds(site, 'Website');
checkNoDuplicateIds(admin, 'Admin');

const siteIds = new Set([...site.matchAll(/\bid=["']([^"']+)["']/g)].map((match) => match[1]));
const siteRefs = unique([
  ...[...site.matchAll(/getElementById\(['"]([^'"]+)['"]\)/g)].map((match) => match[1]),
  ...[...auth.matchAll(/getElementById\(['"]([^'"]+)['"]\)/g)].map((match) => match[1])
]).filter((id) => id !== 'replayChoreoBtn'); // optional legacy replay control is guarded by a null check
const missingSiteRefs = siteRefs.filter((id) => !siteIds.has(id));
ok(missingSiteRefs.length === 0, 'Website and auth.js DOM references resolve' + (missingSiteRefs.length ? ': ' + missingSiteRefs.join(', ') : ''));

const adminIds = new Set([...admin.matchAll(/\bid=["']([^"']+)["']/g)].map((match) => match[1]));
const adminRefs = unique([...admin.matchAll(/\$\(['"]([^'"]+)['"]\)/g)].map((match) => match[1]));
const missingAdminRefs = adminRefs.filter((id) => !adminIds.has(id) && !new RegExp('id=["\\x27]' + id + '["\\x27]').test(admin));
ok(missingAdminRefs.length === 0, 'Admin DOM references resolve' + (missingAdminRefs.length ? ': ' + missingAdminRefs.join(', ') : ''));

const actionNames = unique([...admin.matchAll(/data-action=["']([^"']+)["']/g)].map((match) => match[1]));
const actionBranches = unique([...admin.matchAll(/action === '([^']+)'/g)].map((match) => match[1]));
const missingActions = actionNames.filter((action) => !actionBranches.includes(action));
ok(missingActions.length === 0, 'Every rendered data-action has a handler' + (missingActions.length ? ': ' + missingActions.join(', ') : ''));

const requiredPublicFiles = ['index.html', 'admin.html', 'auth.js', 'firebase-config.js', 'email-logo.svg'];
const copiedFiles = [...workflow.matchAll(/cp\s+(\S+)\s+public\/(\S+)/g)].map((match) => match[1]);
const missingDeployFiles = requiredPublicFiles.filter((path) => !copiedFiles.includes(path));
ok(missingDeployFiles.length === 0, 'GitHub Pages publishes every required public file' + (missingDeployFiles.length ? ': ' + missingDeployFiles.join(', ') : ''));

const formFields = ['uid', 'email', 'fullName', 'phone', 'customerEmail', 'topic', 'bank', 'notes', 'details', 'source', 'createdAt'];
const fieldsMissingInAuth = formFields.filter((field) => !auth.includes(field));
const fieldsMissingInRules = formFields.filter((field) => !rules.includes("'" + field + "'"));
ok(fieldsMissingInAuth.length === 0 && fieldsMissingInRules.length === 0, 'Contact form fields match the Firestore allow-list' +
  ((fieldsMissingInAuth.length || fieldsMissingInRules.length) ? ': auth missing [' + fieldsMissingInAuth.join(', ') + '], rules missing [' + fieldsMissingInRules.join(', ') + ']' : ''));

const maxRules = [
  ['fullName', 120],
  ['phone', 30],
  ['customerEmail', 254],
  ['topic', 80],
  ['bank', 80],
  ['notes', 1000]
];
const maxProblems = maxRules.filter(([field, max]) => !rules.includes(field + '.size() <= ' + max));
ok(maxProblems.length === 0, 'Firestore string limits are enforced for submitted contact fields');

ok(auth.includes('fullName.length > 120') &&
   auth.includes('phone.length > 30') &&
   auth.includes('customerEmail.length > 254') &&
   auth.includes('notes.length > 1000'), 'Client-side validation matches Firestore limits');

ok(auth.includes('attributeFilter: [\'href\', \'aria-label\', \'title\']') &&
   auth.includes('characterData: true') &&
   auth.includes('attributes: true'), 'WhatsApp blocker observes dynamically changed links and labels');
ok(!auth.includes('המשך כאורח') && auth.includes('המשך לעיון באתר') &&
   auth.includes('לשליחת פנייה דרך הטופס נדרשת כניסה'), 'Welcome screen clearly distinguishes browsing from authenticated form submission');

ok(site.includes('id="customerEmail"') && site.includes('id="bank"') &&
   site.includes("const email = value('customerEmail')") && site.includes("const bank = value('bank')"),
   'Copy-inquiry action includes email and bank fields');
ok(site.includes('copied = document.execCommand(\'copy\')') &&
   site.includes('copied ? \'הפנייה הועתקה ללוח בהצלחה\''), 'Copy-inquiry fallback reports success only when copy succeeds');

ok(admin.includes("currentUser?.email || ''"), 'Team users can assign a lead to themselves');
ok(admin.includes("firestore.onSnapshot(firestore.collection(db,'crm_leads')") &&
   admin.includes("timestamp(b.updatedAt || b.createdAt)") &&
   admin.includes("timestamp(a.updatedAt || a.createdAt)"), 'CRM list includes legacy documents without updatedAt and sorts with createdAt fallback');
ok(admin.includes("firestore.onSnapshot(firestore.collection(db,'leads')") &&
   admin.includes("timestamp(b.createdAt || b.savedAt)") &&
   admin.includes("timestamp(a.createdAt || a.savedAt)"), 'Inbox list includes legacy inquiries without createdAt and sorts with savedAt fallback');
ok(admin.includes("const q = firestore.collection(db,'crm_leads',id,'activities')") &&
   admin.includes("(asDate(b.createdAt)?.getTime() || 0) - (asDate(a.createdAt)?.getTime() || 0)"), 'Activity history includes legacy entries and sorts locally');
ok(admin.includes("e.target.value=oldStatus;") && admin.includes("לא ניתן לעדכן סטטוס"), 'Failed CRM status changes revert in the UI');

ok(admin.includes('const EMAIL_LOGO_SVG =') &&
   admin.includes('width="5" bgcolor="#C59B27"'), 'Email layout contains the embedded original logo and permanent right-side process rail');
const doubleEscapedNewline = String.fromCharCode(92, 92, 110);
ok(!admin.includes(doubleEscapedNewline),
   'Admin email history does not store double-escaped newline markers');

const configEmails = unique([...config.matchAll(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)].map((match) => match[0].toLowerCase())).sort();
const rulesEmails = unique([...rules.matchAll(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)].map((match) => match[0].toLowerCase())).sort();
const functionEmails = unique([...functions.matchAll(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)].map((match) => match[0].toLowerCase())).sort();
ok(JSON.stringify(configEmails) === JSON.stringify(rulesEmails) &&
   JSON.stringify(configEmails) === JSON.stringify(functionEmails),
   'Super-admin allow-lists match in client config, Firestore rules, and Cloud Function');

try {
  const runtime = JSON.parse(firebaseJson).functions.runtime;
  const engine = JSON.parse(functionsPackage).engines.node;
  ok(runtime === 'nodejs' + engine, 'Firebase Functions runtime matches package engine (' + runtime + ')');
} catch (error) {
  failures.push('Firebase runtime configuration is invalid: ' + error.message);
}

const firebaseProject = JSON.parse(firebaserc).projects.default;
ok(config.includes('projectId: "' + firebaseProject + '"'), 'Firebase client config matches the CLI project (' + firebaseProject + ')');

ok(rules.includes('request.resource.data.createdAt == request.time') &&
   rules.includes('function admin()') &&
   rules.includes('match /crm_leads/{leadId}') &&
   rules.includes('match /activities/{activityId}') &&
   rules.includes('match /email_messages/{messageId}'),
   'Firestore access model contains expected lead, CRM, and audit-history rules');

warn(admin.includes('httpsCallable'),
  'Cloud Function sendCrmEmail exists but is not connected to the current admin UI; current supported email flow remains copy/paste or mailto draft.');
ok(site.includes('מניחה ריבית ממוצעת אחת') &&
   site.includes('ריבית הייחוס במחשבון היא 4.8%') &&
   site.includes('לנתוני הריבית באתר בנק ישראל'), 'Mortgage calculator explains its single-rate assumption and links to official benchmark data');

warn(!site.includes('const REF = 4.8'),
  'Mortgage calculator still uses a hard-coded 4.8% reference rate; it needs periodic manual validation against current Bank of Israel data.');
warn(!site.includes('https://cdn.tailwindcss.com'),
  'Website loads Tailwind from the external Play CDN; a compiled local stylesheet would reduce runtime CDN dependency.');

console.log('PROJECT AUDIT');
console.log('PASS (' + passed.length + ')');
for (const message of passed) console.log('  ✓ ' + message);
if (warnings.length) {
  console.log('WARN (' + warnings.length + ')');
  for (const message of warnings) console.log('  ! ' + message);
}
if (failures.length) {
  console.error('FAIL (' + failures.length + ')');
  for (const message of failures) console.error('  ✗ ' + message);
  process.exitCode = 1;
} else {
  console.log('RESULT: PASS');
}
