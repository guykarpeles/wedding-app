import fs from "node:fs";
import path from "node:path";
import pkg from "whatsapp-web.js";
import qrcode from "qrcode-terminal";
import QRCode from "qrcode";
import { initializeApp } from "firebase/app";
import { getAuth, signInWithEmailAndPassword } from "firebase/auth";
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  query,
  where,
  onSnapshot,
  serverTimestamp
} from "firebase/firestore";

const { Client, LocalAuth, MessageMedia } = pkg;

// טעינת פרטי ההתחברות המאובטחים של הבוט מקובץ .env מקומי (לא נשמר ב-Git)
function loadLocalEnv() {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim();
    if (!process.env[key]) process.env[key] = val;
  }
}
loadLocalEnv();

// ============================================================================
// הגדרות השולח האוטומטי (תומך בריבוי חתונות במקביל!)
// ============================================================================

const MIN_DELAY_MS = 3500; // 3.5 שניות
const MAX_DELAY_MS = 6500; // 6.5 שניות
const FALLBACK_SITE_URL = "https://weddinglastcall.web.app";

const firebaseConfig = {
  apiKey: "AIzaSyDuGGPc1eMYCCIvjPczEcbwSiaVmwhxWpw",
  authDomain: "weddinglastcall.firebaseapp.com",
  projectId: "weddinglastcall",
  storageBucket: "weddinglastcall.firebasestorage.app",
  messagingSenderId: "367436323184",
  appId: "1:367436323184:web:7f962b6d40b3cc8a57d7b5"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const senderStatusRef = doc(db, "system", "whatsappSender");
const publicStatusRef = doc(db, "system", "whatsappStatus");

async function authenticateBot() {
  const email = process.env.SENDER_BOT_EMAIL;
  const password = process.env.SENDER_BOT_PASSWORD;
  if (!email || !password) {
    throw new Error("חסר קובץ .env עם SENDER_BOT_EMAIL ו-SENDER_BOT_PASSWORD בתיקיית whatsapp-sender");
  }
  await signInWithEmailAndPassword(auth, email, password);
  console.log("✓ אומת בהצלחה מול Firebase Auth (מצב מאובטח רב-חתונות)");
}

function formatPhoneForWhatsApp(rawPhone) {
  const digits = String(rawPhone || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("00972")) return "972" + digits.slice(5);
  if (digits.startsWith("0")) return "972" + digits.slice(1);
  return digits;
}

function randomDelayMs() {
  return Math.floor(Math.random() * (MAX_DELAY_MS - MIN_DELAY_MS + 1)) + MIN_DELAY_MS;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function detectLocalBrowserPath() {
  const candidates = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return undefined;
}

let currentStatus = "starting";
let connectedPhone = "";
let isProcessingJob = false;
let heartbeatTimer = null;
const pendingJobQueue = []; // [{ weddingId, jobId, job }]
const enqueuedJobKeys = new Set();

async function publishSenderStatus(status, extra = {}) {
  currentStatus = status;
  const nowMs = Date.now();
  try {
    await Promise.all([
      setDoc(
        senderStatusRef,
        {
          status,
          connectedPhone,
          lastHeartbeatMs: nowMs,
          updatedAt: serverTimestamp(),
          ...extra
        },
        { merge: true }
      ),
      setDoc(
        publicStatusRef,
        {
          status,
          lastHeartbeatMs: nowMs,
          updatedAt: serverTimestamp()
        },
        { merge: true }
      )
    ]);
  } catch (err) {
    console.error("שגיאה בעדכון סטטוס השולח ב-Firebase:", err.message);
  }
}

function startHeartbeat() {
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  heartbeatTimer = setInterval(() => {
    publishSenderStatus(currentStatus);
  }, 15000);
}

// ============================================================================
// אתחול לקוח WhatsApp Web
// ============================================================================

const executablePath = detectLocalBrowserPath();
const puppeteerConfig = {
  headless: false,
  defaultViewport: null,
  args: [
    "--no-sandbox",
    "--disable-setuid-sandbox",
    "--disable-dev-shm-usage",
    "--window-size=1024,768"
  ]
};
if (executablePath) {
  puppeteerConfig.executablePath = executablePath;
}

console.log("=========================================================");
console.log("  שולח וואטסאפ אוטומטי מרכזי (תומך בריבוי חתונות)");
console.log("=========================================================");
console.log("מאתחל חיבור ל-WhatsApp Web...");
if (executablePath) {
  console.log(`משתמש בדפדפן מותקן: ${executablePath}`);
}

const client = new Client({
  authStrategy: new LocalAuth({ dataPath: "./.wwebjs_auth" }),
  webVersionCache: { type: "none" },
  userAgent:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  puppeteer: puppeteerConfig
});

client.on("loading_screen", (percent, message) => {
  console.log(`טוען וואטסאפ: ${percent}% (${message})`);
});

client.on("change_state", (state) => {
  console.log(`מצב חיבור וואטסאפ: ${state}`);
});

client.on("qr", async (qr) => {
  console.log("\n📱 סרוק את קוד ה-QR הבא מהוואטסאפ בטלפון שלך:");
  qrcode.generate(qr, { small: true });
  let qrDataUrl = "";
  try {
    qrDataUrl = await QRCode.toDataURL(qr, { width: 280, margin: 2 });
  } catch (err) {
    console.error("שגיאה ביצירת תמונת QR:", err.message);
  }
  await publishSenderStatus("qr", { qrDataUrl });
  startHeartbeat();
});

client.on("authenticated", () => {
  console.log("✓ האימות הצליח! טוען את החיבור לוואטסאפ...");
  publishSenderStatus("starting", { qrDataUrl: "" });
});

client.on("auth_failure", (msg) => {
  console.error("✗ שגיאת אימות וואטסאפ:", msg);
  publishSenderStatus("offline", { qrDataUrl: "", lastError: "שגיאת אימות וואטסאפ" });
});

client.on("disconnected", (reason) => {
  console.warn("⚠ הוואטסאפ התנתק:", reason);
  publishSenderStatus("offline", { qrDataUrl: "", lastError: String(reason || "התנתק") });
});

client.on("ready", async () => {
  connectedPhone = client.info?.wid?.user || "";
  console.log("\n=========================================================");
  console.log(`✓ וואטסאפ מחובר ומוכן לכל החתונות! (מספר: ${connectedPhone || "מחובר"})`);
  console.log("מאזין למשימות שליחה מכל החתונות במערכת...");
  console.log("=========================================================\n");

  await publishSenderStatus("ready", { qrDataUrl: "" });
  startHeartbeat();
  listenAcrossAllWeddings();
});

// ============================================================================
// האזנה לכל החתונות (weddings/{weddingId}/sendJobs)
// ============================================================================

let unsubscribeWeddings = null;
const weddingJobListeners = new Map(); // weddingId -> unsubscribe fn

function listenAcrossAllWeddings() {
  if (unsubscribeWeddings) unsubscribeWeddings();

  unsubscribeWeddings = onSnapshot(
    collection(db, "weddings"),
    (snapshot) => {
      const currentWeddingIds = new Set();

      snapshot.forEach((docSnap) => {
        const weddingId = docSnap.id;
        currentWeddingIds.add(weddingId);

        if (!weddingJobListeners.has(weddingId)) {
          const jobsQuery = query(
            collection(db, "weddings", weddingId, "sendJobs"),
            where("status", "==", "queued")
          );
          const unsub = onSnapshot(
            jobsQuery,
            (jobsSnap) => {
              jobsSnap.forEach((jobSnap) => {
                const key = `${weddingId}/${jobSnap.id}`;
                if (!enqueuedJobKeys.has(key)) {
                  enqueuedJobKeys.add(key);
                  pendingJobQueue.push({
                    weddingId,
                    jobId: jobSnap.id,
                    job: jobSnap.data()
                  });
                }
              });
              drainJobQueue();
            },
            (err) => console.error(`שגיאה בהאזנה למשימות של חתונה ${weddingId}:`, err.message)
          );
          weddingJobListeners.set(weddingId, unsub);
          console.log(`📡 מאזין למשימות שליחה עבור חתונה: ${docSnap.data().title || weddingId}`);
        }
      });

      // ניקוי מאזינים של חתונות שנמחקו
      for (const [wId, unsub] of weddingJobListeners.entries()) {
        if (!currentWeddingIds.has(wId)) {
          unsub();
          weddingJobListeners.delete(wId);
        }
      }
    },
    (error) => {
      console.error("שגיאה בהאזנה לרשימת החתונות:", error.message);
    }
  );
}

async function drainJobQueue() {
  if (isProcessingJob) return;
  while (pendingJobQueue.length > 0) {
    const nextItem = pendingJobQueue.shift();
    await processSendJob(nextItem.weddingId, nextItem.jobId, nextItem.job);
  }
}

async function processSendJob(weddingId, jobId, job) {
  isProcessingJob = true;
  const jobRef = doc(db, "weddings", weddingId, "sendJobs", jobId);
  const guestIds = Array.isArray(job.guestIds) ? job.guestIds : [];
  const baseUrl = (job.baseUrl || FALLBACK_SITE_URL).replace(/\/+$/, "");
  const template =
    job.template ||
    "היי {name}! 💍\nאנחנו מתחתנים ונשמח ממש לחגוג איתך!\nלאישור הגעה מהיר לחץ/י על הקישור האישי שלך:\n{link}";

  let sentCount = 0;
  let failedCount = 0;
  const errors = [];
  let wasCancelled = false;

  console.log(`\n🚀 מתחיל שליחה אוטומטית לחתונה [${weddingId}] (${guestIds.length} מוזמנים)...`);
  await publishSenderStatus("sending", { activeJobId: `${weddingId}/${jobId}` });

  // טעינת תמונת ההזמנה של אותה חתונה אם סומנה שליחה עם תמונה
  let inviteMedia = null;
  if (job.includeImage) {
    try {
      const mediaSnap = await getDoc(doc(db, "weddings", weddingId, "media", "inviteImage"));
      if (mediaSnap.exists()) {
        const m = mediaSnap.data();
        if (m.mimeType && m.base64) {
          inviteMedia = new MessageMedia(m.mimeType, m.base64, m.fileName || "invitation.jpg");
          console.log(`🖼️  נמצאה תמונת הזמנה (${m.fileName || "invitation.jpg"}) — תישלח עם כל הודעה!`);
        }
      }
    } catch (mediaErr) {
      console.warn("⚠ לא ניתן היה לטעון תמונת הזמנה, ממשיך בשליחת טקסט בלבד:", mediaErr.message);
    }
  }

  try {
    await updateDoc(jobRef, {
      status: "running",
      total: guestIds.length,
      sent: 0,
      failed: 0,
      currentGuestName: "",
      errors: [],
      startedAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    for (let i = 0; i < guestIds.length; i++) {
      const freshJobSnap = await getDoc(jobRef);
      if (freshJobSnap.exists() && freshJobSnap.data().status === "cancelled") {
        console.log("⏹ השליחה נעצרה ידנית מלוח הניהול.");
        wasCancelled = true;
        break;
      }

      const guestId = guestIds[i];
      const guestRef = doc(db, "weddings", weddingId, "guests", guestId);
      const guestSnap = await getDoc(guestRef);

      if (!guestSnap.exists()) {
        failedCount += 1;
        errors.push({ guestId, name: "לא נמצא", phone: "", reason: "המוזמן נמחק מהמאגר" });
        continue;
      }

      const guest = guestSnap.data();
      const guestName = guest.fullName || "אורח";
      const formattedPhone = formatPhoneForWhatsApp(guest.phone);

      await updateDoc(jobRef, {
        currentGuestName: guestName,
        updatedAt: serverTimestamp()
      });

      if (!formattedPhone) {
        failedCount += 1;
        const reason = "מספר טלפון לא תקין";
        errors.push({ guestId, name: guestName, phone: guest.phone || "", reason });
        console.warn(`  ✗ [${i + 1}/${guestIds.length}] ${guestName} — ${reason}`);
        await updateDoc(guestRef, { lastSendError: reason }).catch(() => {});
      } else {
        try {
          const numberId = await client.getNumberId(formattedPhone);

          if (!numberId) {
            failedCount += 1;
            const reason = "המספר לא רשום בוואטסאפ";
            errors.push({ guestId, name: guestName, phone: guest.phone || "", reason });
            console.warn(`  ✗ [${i + 1}/${guestIds.length}] ${guestName} (${guest.phone}) — ${reason}`);
            await updateDoc(guestRef, { lastSendError: reason }).catch(() => {});
          } else {
            const inviteToken = guest.inviteToken || guestId;
            const personalLink = `${baseUrl}/?g=${encodeURIComponent(`${weddingId}.${inviteToken}`)}`;
            const message = template
              .replaceAll("{name}", guestName)
              .replaceAll("{link}", personalLink);

            if (inviteMedia) {
              await client.sendMessage(numberId._serialized, inviteMedia, { caption: message });
            } else {
              await client.sendMessage(numberId._serialized, message);
            }

            sentCount += 1;
            console.log(`  ✓ [${i + 1}/${guestIds.length}] נשלח בהצלחה אל ${guestName} (${guest.phone})`);

            await updateDoc(guestRef, {
              invitationSent: true,
              invitedAt: serverTimestamp(),
              lastSendError: ""
            });
          }
        } catch (sendErr) {
          failedCount += 1;
          const reason = sendErr?.message || "שגיאה בשליחה";
          errors.push({ guestId, name: guestName, phone: guest.phone || "", reason });
          console.error(`  ✗ [${i + 1}/${guestIds.length}] שגיאה בשליחה אל ${guestName}:`, reason);
          await updateDoc(guestRef, { lastSendError: reason }).catch(() => {});
        }
      }

      await updateDoc(jobRef, {
        sent: sentCount,
        failed: failedCount,
        errors,
        updatedAt: serverTimestamp()
      });

      if (i < guestIds.length - 1) {
        await sleep(randomDelayMs());
      }
    }

    if (!wasCancelled) {
      await updateDoc(jobRef, {
        status: "completed",
        sent: sentCount,
        failed: failedCount,
        currentGuestName: "",
        errors,
        completedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      console.log(`\n🎉 סבב השליחה לחתונה [${weddingId}] הסתיים! נשלחו: ${sentCount}, נכשלו: ${failedCount}\n`);
    }
  } catch (err) {
    console.error("שגיאה כללית במשימת השליחה:", err);
    await updateDoc(jobRef, {
      status: "failed",
      sent: sentCount,
      failed: failedCount,
      errors: [...errors, { guestId: "", name: "מערכת", phone: "", reason: err.message }],
      updatedAt: serverTimestamp()
    }).catch(() => {});
  } finally {
    isProcessingJob = false;
    await publishSenderStatus("ready", { activeJobId: null });
  }
}

async function shutdown() {
  console.log("\nמנתק את שולח הוואטסאפ...");
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  if (unsubscribeWeddings) unsubscribeWeddings();
  for (const unsub of weddingJobListeners.values()) unsub();
  await publishSenderStatus("offline", { activeJobId: null, qrDataUrl: "" });
  try {
    await client.destroy();
  } catch {
    // התעלמות
  }
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

(async () => {
  try {
    await authenticateBot();
    await publishSenderStatus("starting");
    client.initialize();
  } catch (err) {
    console.error("✗ שגיאת התחברות מאובטחת ל-Firebase:", err.message);
    process.exit(1);
  }
})();
