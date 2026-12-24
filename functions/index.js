const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');
const admin = require('firebase-admin');
const nodemailer = require('nodemailer');

admin.initializeApp();
const db = admin.firestore();

const SMTP_HOST = defineSecret('SMTP_HOST');
const SMTP_PORT = defineSecret('SMTP_PORT');
const SMTP_USER = defineSecret('SMTP_USER');
const SMTP_PASSWORD = defineSecret('SMTP_PASSWORD');
const MAIL_FROM = defineSecret('MAIL_FROM');
const MAIL_REPLY_TO = defineSecret('MAIL_REPLY_TO');

const SUPER_ADMINS = [
  'y0534154758@gmail.com',
  'eldg0583206@gmail.com'
];

exports.sendCrmEmail = onCall({
  region: 'europe-west1',
  timeoutSeconds: 60,
  memory: '256MiB',
  secrets: [SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, MAIL_FROM, MAIL_REPLY_TO]
}, async (request) => {
  if (!request.auth || request.auth.token.email_verified !== true) {
    throw new HttpsError('unauthenticated', 'יש להתחבר לחשבון מאומת כדי לשלוח מייל.');
  }

  const actorEmail = String(request.auth.token.email || '').toLowerCase();
  const isSuperAdmin = SUPER_ADMINS.includes(actorEmail);
  if (!isSuperAdmin) {
    const teamDoc = await db.collection('admins').doc(actorEmail).get();
    if (!teamDoc.exists) {
      throw new HttpsError('permission-denied', 'אין הרשאה לשלוח מיילים ממערכת הניהול.');
    }
  }

  const leadId = String(request.data?.leadId || '').trim();
  const subject = String(request.data?.subject || '').replace(/[\r\n]+/g, ' ').trim();
  const body = String(request.data?.body || '').trim();
  const requestId = String(request.data?.requestId || '').trim();

  if (!leadId || leadId.length > 150) throw new HttpsError('invalid-argument', 'מזהה תיק הלקוח אינו תקין.');
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(requestId)) throw new HttpsError('invalid-argument', 'מזהה בקשת השליחה אינו תקין.');
  if (!subject || subject.length > 200) throw new HttpsError('invalid-argument', 'נושא המייל חסר או ארוך מדי.');
  if (!body || body.length > 12000) throw new HttpsError('invalid-argument', 'תוכן המייל חסר או ארוך מדי.');

  const leadRef = db.collection('crm_leads').doc(leadId);
  const leadSnap = await leadRef.get();
  if (!leadSnap.exists) throw new HttpsError('not-found', 'תיק הלקוח לא נמצא.');
  const lead = leadSnap.data() || {};
  const to = String(lead.customerEmail || lead.email || '').trim();
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    throw new HttpsError('failed-precondition', 'בתיק הלקוח לא קיימת כתובת דוא"ל תקינה.');
  }

  const emailRef = leadRef.collection('email_messages').doc(requestId);
  try {
    await emailRef.create({
      to,
      subject,
      body,
      status: 'processing',
      requestedBy: actorEmail,
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    });
  } catch (error) {
    if (error.code === 6 || error.code === 'already-exists') {
      const existing = await emailRef.get();
      return { status: existing.data()?.status || 'processing', duplicate: true };
    }
    throw error;
  }

  let result;
  try {
    const port = Number(SMTP_PORT.value() || 587);
    const transporter = nodemailer.createTransport({
      host: SMTP_HOST.value(),
      port,
      secure: port === 465,
      auth: {
        user: SMTP_USER.value(),
        pass: SMTP_PASSWORD.value()
      }
    });

    result = await transporter.sendMail({
      from: MAIL_FROM.value(),
      to,
      replyTo: MAIL_REPLY_TO.value() || MAIL_FROM.value(),
      subject,
      text: body
    });
  } catch (error) {
    const safeMessage = String(error?.message || 'שגיאה לא ידועה בשליחת המייל').slice(0, 500);
    await emailRef.update({
      status: 'failed',
      error: safeMessage,
      completedAt: admin.firestore.FieldValue.serverTimestamp()
    }).catch(() => {});

    const failedActivity = leadRef.collection('activities').doc();
    await failedActivity.set({
      message: 'שליחת מייל נכשלה',
      type: 'email_failed',
      note: 'ניסיון שליחה אל ' + to + '\\nנושא: ' + subject + '\\nסיבה: ' + safeMessage,
      actorEmail,
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    }).catch(() => {});

    throw new HttpsError('internal', 'שליחת המייל נכשלה: ' + safeMessage);
  }

  // ברגע שספק הדואר אישר קבלה, המייל נחשב כנשלח.
  // תקלת תיעוד לא תהפוך שליחה מוצלחת לשגיאת שליחה מדומה.
  let trackingWarning = '';
  await emailRef.update({
    status: 'sent',
    messageId: result.messageId || '',
    sentAt: admin.firestore.FieldValue.serverTimestamp()
  }).catch((error) => {
    trackingWarning = 'המייל נשלח, אך עדכון סטטוס המייל נכשל: ' + String(error?.message || error);
  });

  const activityRef = leadRef.collection('activities').doc();
  const batch = db.batch();
  batch.update(leadRef, {
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    lastActivityAt: admin.firestore.FieldValue.serverTimestamp(),
    lastActivitySummary: 'נשלח מייל ללקוח: ' + subject
  });
  batch.set(activityRef, {
    message: 'נשלח מייל ללקוח',
    type: 'email_sent',
    note: 'אל: ' + to + '\\nנושא: ' + subject,
    actorEmail,
    createdAt: admin.firestore.FieldValue.serverTimestamp()
  });
  await batch.commit().catch((error) => {
    trackingWarning = trackingWarning || ('המייל נשלח, אך עדכון יומן הפעולות נכשל: ' + String(error?.message || error));
  });

  return { status: 'sent', to, messageId: result.messageId || '', trackingWarning };
  }
});
