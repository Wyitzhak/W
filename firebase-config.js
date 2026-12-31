// פרטי החיבור של אפליקציית האינטרנט ב-Firebase
export const config = {
  apiKey: "AIzaSyABHoKWzq6SUKHiExD9g7pvkt9kpMUZYEE",
  authDomain: "yitzhak-wolf---mortgages.firebaseapp.com",
  projectId: "yitzhak-wolf---mortgages",
  appId: "1:1019239342928:web:1340018b7d1de057324255",
  // Public reCAPTCHA v3 site key for Firebase App Check; set after registering the website.
  appCheckSiteKey: "",
  // נשאר false עד שאכיפת App Check הופעלה בפועל ב-Firebase Console.
  allowAnonymousMortgageSubmission: false,
  // כתובת Web App של Google Apps Script, מתווספת לאחר פריסה בחשבון של יצחק.
  documentUploadServiceUrl: ""
};
// יצחק הוא בעל האתר; גם חשבון המפתח מוגדר כמנהל-על
export const OWNER = "y0534154758@gmail.com";
export const MANAGERS = [OWNER, "eldg0583206@gmail.com"];
