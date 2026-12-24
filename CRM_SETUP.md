# חיבור מערכת הניהול לשליחת מיילים

## מה כבר מוכן בקוד

- ניהול שלבי טיפול בתיק לקוח.
- משימת המשך, תאריך מעקב, אחראי ועדיפות.
- תיעוד פעולות ושיחות.
- מסך ניסוח מיילים עם תבניות.
- היסטוריית מיילים לכל תיק, כולל הצלחה או כישלון בשליחה.
- פונקציית שרת מאובטחת ששולחת מייל רק לכתובת הדוא"ל השמורה בתיק הלקוח.

## מה נדרש להפעלה בפועל

שליחת מייל מתוך האתר דורשת שירות שרת פעיל וחשבון SMTP. פרטי הדואר נשמרים ב-Firebase Secrets ולא בקוד האתר.

**חשוב לגבי חיוב:** פריסת Firebase Cloud Functions דורשת פרויקט בתוכנית Blaze (חיוב לפי שימוש). יש לבדוק את תנאי החיוב ולהגדיר התראות תקציב לפני ההפעלה. אין צורך להעביר ל-ChatGPT סיסמאות או פרטי SMTP.

## הכנת שרת השליחה

1. יש לוודא שלפרויקט Firebase `yitzhak-wolf---mortgages` מופעלת תוכנית Blaze ושחשבון החיוב מוגדר.
2. יש לקבל מספק הדואר את פרטי SMTP:
   - כתובת שרת SMTP (Host)
   - פורט (בדרך כלל 587 או 465)
   - שם משתמש
   - סיסמה או סיסמת אפליקציה
   - כתובת שולח מאומתת
   - כתובת להשבת מיילים (Reply-To), אם שונה
3. להוריד את קובצי הפרויקט מ-GitHub באמצעות Code → Download ZIP ולחלץ את התיקייה במחשב.
4. להתקין Node.js 20 ומעלה ואת Firebase CLI. לאחר התקנת Node.js, לפתוח חלון Terminal / שורת פקודה ולהריץ:

```bash
npm install -g firebase-tools
```

5. לפתוח Terminal בתוך תיקיית הפרויקט שחולצה ולהריץ:

```bash
firebase login
npm install --prefix functions
```

6. לשמור את פרטי SMTP כ-Secrets. כל פקודה תבקש להקליד ערך באופן מאובטח:

```bash
firebase functions:secrets:set SMTP_HOST
firebase functions:secrets:set SMTP_PORT
firebase functions:secrets:set SMTP_USER
firebase functions:secrets:set SMTP_PASSWORD
firebase functions:secrets:set MAIL_FROM
firebase functions:secrets:set MAIL_REPLY_TO
```

דוגמה לפורמט של MAIL_FROM: `Izchak Wolf <mail@your-domain.co.il>`. יש להשתמש רק בכתובת שאומתה אצל ספק הדואר.

7. לפרוס את כללי האבטחה ואת פונקציית השליחה:

```bash
firebase deploy --only firestore:rules,functions:sendCrmEmail
```

8. לאחר שהפריסה הסתיימה בהצלחה, לפתוח תיק לקוח עם כתובת מייל תקינה ולשלוח תחילה הודעת בדיקה לכתובת שבשליטתכם.

## אבטחה והתנהגות

- הפונקציה בודקת שהמשתמש מחובר ומורשה.
- הפונקציה אינה מקבלת כתובת נמען חופשית מהדפדפן; היא שולחת רק לכתובת השמורה בתיק הלקוח.
- תוכן המייל, הנמען, סטטוס השליחה ומזהה ההודעה נשמרים בתיק הלקוח.
- משתמשי האתר אינם יכולים לכתוב ישירות להיסטוריית המיילים.
- סטטוס "נשלח בהצלחה" יוצג רק לאחר שספק הדואר קיבל את ההודעה לשליחה.

## תקלות נפוצות

- `functions/not-found`: פונקציית השליחה עדיין לא נפרסה, או שהאזור שונה.
- `functions/permission-denied`: המשתמש אינו מוגדר כמנהל מורשה ב-Firebase.
- `functions/internal`: פרטי SMTP שגויים, כתובת שולח לא מאומתת או בעיית תקשורת מול ספק הדואר.
- `Missing or insufficient permissions`: יש לפרוס את הקובץ המעודכן `firestore.rules`.
