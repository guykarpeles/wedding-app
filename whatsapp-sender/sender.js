import fs from "node:fs";
import path from "node:path";
import pkg from "whatsapp-web.js";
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
// מנוע וואטסאפ רב-חתונות — סשן וואטסאפ פרטי + QR נפרד לכל חתונה!
// ============================================================================

const MIN_DELAY_MS = 3500;
const MAX_DELAY_MS = 6500;
const FALLBACK_SITE_URL = "https://weddinglastcall.web.app";
const AUTH_DATA_PATH = path.resolve(process.cwd(), ".wwebjs_auth");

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
const engineStatusRef = doc(db, "system", "whatsappStatus");

async function authenticateBot() {
  const email = process.env.SENDER_BOT_EMAIL;
  const password = process.env.SENDER_BOT_PASSWORD;
  if (!email || !password) {
    throw new Error("חסר קובץ .env עם SENDER_BOT_EMAIL ו-SENDER_BOT_PASSWORD בתיקיית whatsapp-sender");
  }
  await signInWithEmailAndPassword(auth, email, password);
  console.log("✓ אומת בהצלחה מול Firebase Auth (מנוע רב-סשנים פרטי לכל חתונה)");
}

function safeClientId(weddingId) {
  return String(weddingId || "default").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 60);
}

function hasSavedSessionOnDisk(weddingId) {
  const sessionDir = path.join(AUTH_DATA_PATH, `session-${safeClientId(weddingId)}`);
  return fs.existsSync(sessionDir);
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

const executablePath = detectLocalBrowserPath();

// ============================================================================
// ניהול סטטוס מנוע השליחה המרכזי (system/whatsappStatus)
// ============================================================================

let engineHeartbeatTimer = null;

async function publishEngineStatus(status) {
  try {
    await setDoc(
      engineStatusRef,
      {
        status,
        lastHeartbeatMs: Date.now(),
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
  } catch (err) {
    console.error("שגיאה בעדכון סטטוס המנוע:", err.message);
  }
}

// ============================================================================
// ניהול סשנים נפרדים לכל חתונה (weddingId -> session)
// ============================================================================

const sessions = new Map(); // weddingId -> { client, status, connectedPhone, isSending, jobQueue, enqueuedJobIds }
const weddingWatchers = new Map(); // weddingId -> { unsubState, unsubJobs, title }

async function updateWeddingWaState(weddingId, patch) {
  const stateRef = doc(db, "weddings", weddingId, "whatsapp", "state");
  try {
    await setDoc(
      stateRef,
      {
        lastHeartbeatMs: Date.now(),
        updatedAt: serverTimestamp(),
        ...patch
      },
      { merge: true }
    );
  } catch (err) {
    console.error(`[${weddingId}] שגיאה בעדכון סטטוס וואטסאפ:`, err.message);
  }
}

async function startWeddingSession(weddingId) {
  const existing = sessions.get(weddingId);
  if (existing && ["connecting", "qr", "ready", "sending"].includes(existing.status)) {
    console.log(`[${weddingId}] סשן וואטסאפ כבר פעיל (${existing.status}).`);
    await updateWeddingWaState(weddingId, { command: "none", status: existing.status });
    return;
  }

  const label = weddingWatchers.get(weddingId)?.title || weddingId;
  console.log(`\n🔌 [${label}] פותח סשן וואטסאפ פרטי חדש...`);

  const puppeteerConfig = {
    headless: true,
    defaultViewport: null,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-blink-features=AutomationControlled"
    ]
  };
  if (executablePath) {
    puppeteerConfig.executablePath = executablePath;
  }

  const client = new Client({
    authStrategy: new LocalAuth({
      clientId: safeClientId(weddingId),
      dataPath: AUTH_DATA_PATH
    }),
    webVersionCache: { type: "none" },
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    puppeteer: puppeteerConfig
  });

  const session = {
    client,
    status: "connecting",
    connectedPhone: "",
    isSending: false,
    jobQueue: [],
    enqueuedJobIds: new Set()
  };
  sessions.set(weddingId, session);

  await updateWeddingWaState(weddingId, {
    status: "connecting",
    command: "none",
    qrDataUrl: "",
    lastError: ""
  });

  client.on("qr", async (qr) => {
    session.status = "qr";
    let qrDataUrl = "";
    try {
      qrDataUrl = await QRCode.toDataURL(qr, { width: 280, margin: 2 });
    } catch (err) {
      console.error(`[${label}] שגיאה ביצירת QR:`, err.message);
    }
    console.log(`📱 [${label}] נוצר QR אישי חדש — מוצג כעת בלוח הניהול של החתונה!`);
    await updateWeddingWaState(weddingId, {
      status: "qr",
      qrDataUrl,
      command: "none",
      lastError: ""
    });
  });

  client.on("authenticated", async () => {
    session.status = "connecting";
    console.log(`✓ [${label}] האימות הצליח! מסיים טעינת וואטסאפ...`);
    await updateWeddingWaState(weddingId, {
      status: "connecting",
      qrDataUrl: "",
      command: "none"
    });
  });

  client.on("auth_failure", async (msg) => {
    session.status = "offline";
    console.error(`✗ [${label}] שגיאת אימות:`, msg);
    await updateWeddingWaState(weddingId, {
      status: "offline",
      qrDataUrl: "",
      connectedPhone: "",
      command: "none",
      lastError: "שגיאת אימות וואטסאפ — נסה לחבר מחדש"
    });
    sessions.delete(weddingId);
  });

  client.on("disconnected", async (reason) => {
    session.status = "offline";
    console.warn(`⚠ [${label}] וואטסאפ התנתק:`, reason);
    await updateWeddingWaState(weddingId, {
      status: "offline",
      qrDataUrl: "",
      connectedPhone: "",
      command: "none",
      lastError: `התנתק (${reason || "disconnected"})`
    });
    try { await client.destroy(); } catch {}
    sessions.delete(weddingId);
  });

  client.on("ready", async () => {
    session.status = "ready";
    session.connectedPhone = client.info?.wid?.user || "";
    console.log(`✅ [${label}] הוואטסאפ הפרטי מחובר ומוכן! (מספר: ${session.connectedPhone || "מחובר"})`);
    await updateWeddingWaState(weddingId, {
      status: "ready",
      connectedPhone: session.connectedPhone,
      qrDataUrl: "",
      command: "none",
      lastError: ""
    });
    drainWeddingJobQueue(weddingId);
  });

  try {
    await client.initialize();
  } catch (err) {
    console.error(`✗ [${label}] שגיאה בהפעלת דפדפן וואטסאפ:`, err.message);
    await updateWeddingWaState(weddingId, {
      status: "offline",
      qrDataUrl: "",
      command: "none",
      lastError: err.message || "שגיאה בהפעלת חיבור וואטסאפ"
    });
    sessions.delete(weddingId);
  }
}

async function disconnectWeddingSession(weddingId) {
  const label = weddingWatchers.get(weddingId)?.title || weddingId;
  console.log(`🔌 [${label}] מנתק את סשן הוואטסאפ הפרטי...`);
  const session = sessions.get(weddingId);
  sessions.delete(weddingId);

  if (session?.client) {
    try { await session.client.logout(); } catch {}
    try { await session.client.destroy(); } catch {}
  }

  // מחיקת תיקיית הסשן המקומית כדי לאפשר סריקת QR של מספר אחר
  const sessionDir = path.join(AUTH_DATA_PATH, `session-${safeClientId(weddingId)}`);
  try {
    fs.rmSync(sessionDir, { recursive: true, force: true });
  } catch {}

  await updateWeddingWaState(weddingId, {
    status: "offline",
    connectedPhone: "",
    qrDataUrl: "",
    activeJobId: null,
    command: "none",
    lastError: ""
  });
}

// ============================================================================
// ביצוע משימות שליחה מתוך הסשן הפרטי של כל חתונה
// ============================================================================

async function drainWeddingJobQueue(weddingId) {
  const session = sessions.get(weddingId);
  if (!session || session.isSending || session.status !== "ready") return;

  while (session.jobQueue.length > 0) {
    const nextJob = session.jobQueue.shift();
    await processWeddingSendJob(weddingId, session, nextJob.jobId, nextJob.job);
  }
}

async function processWeddingSendJob(weddingId, session, jobId, job) {
  session.isSending = true;
  session.status = "sending";
  const label = weddingWatchers.get(weddingId)?.title || weddingId;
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

  console.log(`\n🚀 [${label}] מתחיל שליחה מהוואטסאפ הפרטי (${session.connectedPhone}) ל-${guestIds.length} מוזמנים...`);
  await updateWeddingWaState(weddingId, { status: "sending", activeJobId: jobId });

  let inviteMedia = null;
  if (job.includeImage) {
    try {
      const mediaSnap = await getDoc(doc(db, "weddings", weddingId, "media", "inviteImage"));
      if (mediaSnap.exists()) {
        const m = mediaSnap.data();
        if (m.mimeType && m.base64) {
          inviteMedia = new MessageMedia(m.mimeType, m.base64, m.fileName || "invitation.jpg");
          console.log(`🖼️  [${label}] מצרף תמונת הזמנה (${m.fileName || "invitation.jpg"})`);
        }
      }
    } catch (mediaErr) {
      console.warn(`⚠ [${label}] לא ניתן לטעון תמונה:`, mediaErr.message);
    }
  }

  // טעינת מפת שולחנות לצורך החלפת המשתנה {table} בהודעות יום האירוע
  const tableNumberById = new Map();
  try {
    const seatingSnap = await getDoc(doc(db, "weddings", weddingId, "seating", "plan"));
    if (seatingSnap.exists()) {
      const tablesArr = seatingSnap.data()?.tables;
      if (Array.isArray(tablesArr)) {
        tablesArr.forEach((t) => {
          if (t?.id && t?.number !== undefined) tableNumberById.set(t.id, String(t.number));
        });
      }
    }
  } catch {}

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
        console.log(`⏹ [${label}] השליחה נעצרה ידנית.`);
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

      await updateDoc(jobRef, { currentGuestName: guestName, updatedAt: serverTimestamp() });

      if (!formattedPhone) {
        failedCount += 1;
        const reason = "מספר טלפון לא תקין";
        errors.push({ guestId, name: guestName, phone: guest.phone || "", reason });
        await updateDoc(guestRef, { lastSendError: reason }).catch(() => {});
      } else {
        try {
          const numberId = await session.client.getNumberId(formattedPhone);
          if (!numberId) {
            failedCount += 1;
            const reason = "המספר לא רשום בוואטסאפ";
            errors.push({ guestId, name: guestName, phone: guest.phone || "", reason });
            await updateDoc(guestRef, { lastSendError: reason }).catch(() => {});
          } else {
            const inviteToken = guest.inviteToken || guestId;
            const personalLink = `${baseUrl}/?g=${encodeURIComponent(`${weddingId}.${inviteToken}`)}`;
            const tableNum = (guest.tableId && tableNumberById.get(guest.tableId)) || "טרם שובץ";
            const message = template
              .replaceAll("{name}", guestName)
              .replaceAll("{link}", personalLink)
              .replaceAll("{table}", tableNum);

            if (inviteMedia) {
              await session.client.sendMessage(numberId._serialized, inviteMedia, { caption: message });
            } else {
              await session.client.sendMessage(numberId._serialized, message);
            }

            sentCount += 1;
            console.log(`  ✓ [${label}] [${i + 1}/${guestIds.length}] נשלח אל ${guestName}`);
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
      console.log(`🎉 [${label}] הסבב הסתיים! נשלחו: ${sentCount}, נכשלו: ${failedCount}`);
    }
  } catch (err) {
    console.error(`שגיאה במשימה [${label}]:`, err);
    await updateDoc(jobRef, {
      status: "failed",
      sent: sentCount,
      failed: failedCount,
      errors: [...errors, { guestId: "", name: "מערכת", phone: "", reason: err.message }],
      updatedAt: serverTimestamp()
    }).catch(() => {});
  } finally {
    session.isSending = false;
    session.status = "ready";
    await updateWeddingWaState(weddingId, { status: "ready", activeJobId: null });
  }
}

// ============================================================================
// האזנה לכל החתונות, פקודות חיבור/ניתוק, ומשימות שליחה
// ============================================================================

let unsubscribeWeddings = null;

function watchWedding(weddingId, title) {
  if (weddingWatchers.has(weddingId)) {
    weddingWatchers.get(weddingId).title = title;
    return;
  }

  console.log(`📡 עוקב אחרי חתונה: ${title || weddingId}`);

  // 1. האזנה לפקודות "חבר וואטסאפ" / "נתק וואטסאפ" מהדפדפן של החתונה
  const stateRef = doc(db, "weddings", weddingId, "whatsapp", "state");
  const unsubState = onSnapshot(
    stateRef,
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data();
      if (data.command === "connect") {
        startWeddingSession(weddingId);
      } else if (data.command === "disconnect") {
        disconnectWeddingSession(weddingId);
      }
    },
    (err) => console.error(`[${weddingId}] שגיאת האזנה לסטטוס:`, err.message)
  );

  // 2. האזנה למשימות שליחה של חתונה זו בלבד
  const jobsQuery = query(
    collection(db, "weddings", weddingId, "sendJobs"),
    where("status", "==", "queued")
  );
  const unsubJobs = onSnapshot(
    jobsQuery,
    async (snap) => {
      if (snap.empty) return;
      const session = sessions.get(weddingId);
      if (!session || (session.status !== "ready" && session.status !== "sending")) {
        // אם אין וואטסאפ מחובר לחתונה זו, נעדכן שגיאה ברורה במקום לשלוח ממספר אחר!
        for (const jobSnap of snap.docs) {
          await updateDoc(doc(db, "weddings", weddingId, "sendJobs", jobSnap.id), {
            status: "failed",
            errors: [{ guestId: "", name: "מערכת", phone: "", reason: "הוואטסאפ של חתונה זו לא מחובר — יש לחבר QR קודם" }],
            updatedAt: serverTimestamp()
          }).catch(() => {});
        }
        return;
      }

      snap.forEach((jobSnap) => {
        if (!session.enqueuedJobIds.has(jobSnap.id)) {
          session.enqueuedJobIds.add(jobSnap.id);
          session.jobQueue.push({ jobId: jobSnap.id, job: jobSnap.data() });
        }
      });
      drainWeddingJobQueue(weddingId);
    },
    (err) => console.error(`[${weddingId}] שגיאת האזנה למשימות:`, err.message)
  );

  weddingWatchers.set(weddingId, { unsubState, unsubJobs, title });

  // אם כבר יש סשן וואטסאפ שמור בדיסק לחתונה זו — מחבר אותו אוטומטית!
  if (hasSavedSessionOnDisk(weddingId)) {
    startWeddingSession(weddingId);
  }
}

function listenAcrossAllWeddings() {
  unsubscribeWeddings = onSnapshot(
    collection(db, "weddings"),
    (snapshot) => {
      const activeIds = new Set();
      snapshot.forEach((docSnap) => {
        activeIds.add(docSnap.id);
        watchWedding(docSnap.id, docSnap.data().title || docSnap.id);
      });

      // ניקוי חתונות שנמחקו
      for (const [wId, watcher] of weddingWatchers.entries()) {
        if (!activeIds.has(wId)) {
          watcher.unsubState();
          watcher.unsubJobs();
          weddingWatchers.delete(wId);
          disconnectWeddingSession(wId);
        }
      }
    },
    (err) => console.error("שגיאה בהאזנה לחתונות:", err.message)
  );
}

function startHeartbeats() {
  if (engineHeartbeatTimer) clearInterval(engineHeartbeatTimer);
  engineHeartbeatTimer = setInterval(() => {
    publishEngineStatus("ready");
    for (const [weddingId, session] of sessions.entries()) {
      if (session.status !== "offline") {
        updateWeddingWaState(weddingId, { status: session.status });
      }
    }
  }, 15000);
}

async function shutdown() {
  console.log("\nמכבה את מנוע הוואטסאפ הרב-חתונתי...");
  if (engineHeartbeatTimer) clearInterval(engineHeartbeatTimer);
  if (unsubscribeWeddings) unsubscribeWeddings();
  for (const w of weddingWatchers.values()) {
    w.unsubState();
    w.unsubJobs();
  }
  await publishEngineStatus("offline");
  for (const [weddingId, session] of sessions.entries()) {
    await updateWeddingWaState(weddingId, { status: "offline", qrDataUrl: "", activeJobId: null });
    try { await session.client.destroy(); } catch {}
  }
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

(async () => {
  try {
    console.log("=========================================================");
    console.log("  מנוע וואטסאפ רב-חתונות — QR וחשבון פרטי לכל חתונה");
    console.log("=========================================================");
    await authenticateBot();
    await publishEngineStatus("ready");
    startHeartbeats();
    listenAcrossAllWeddings();
    console.log("✅ המנוע מוכן! כל חתונה יכולה עכשיו לחבר את הוואטסאפ הפרטי שלה בלוח הניהול.\n");
  } catch (err) {
    console.error("✗ שגיאה בהפעלת המנוע:", err.message);
    process.exit(1);
  }
})();
