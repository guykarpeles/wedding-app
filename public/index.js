import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app-check.js";
import {
  getAuth,
  signInAnonymously
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import {
  getFirestore,
  doc,
  getDoc,
  updateDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

const RECAPTCHA_ENTERPRISE_SITE_KEY = "6Leb3DsuAAAAALfsw2eps6tS_K544LHj_x28FJjy";

const firebaseConfig = {
  apiKey: "AIzaSyDuGGPc1eMYCCIvjPczEcbwSiaVmwhxWpw",
  authDomain: "weddinglastcall.firebaseapp.com",
  projectId: "weddinglastcall",
  storageBucket: "weddinglastcall.firebasestorage.app",
  messagingSenderId: "367436323184",
  appId: "1:367436323184:web:7f962b6d40b3cc8a57d7b5"
};

if (
  typeof self !== "undefined" &&
  (location.hostname === "localhost" || location.hostname === "127.0.0.1")
) {
  self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
}

const app = initializeApp(firebaseConfig);
initializeAppCheck(app, {
  provider: new ReCaptchaEnterpriseProvider(RECAPTCHA_ENTERPRISE_SITE_KEY),
  isTokenAutoRefreshEnabled: true
});
const auth = getAuth(app);
const db = getFirestore(app);

// Event Header Elements
const invitationImageBlock = document.getElementById("invitation-image-block");
const invitationHeroImg = document.getElementById("invitation-hero-img");
const invitationTextBlock = document.getElementById("invitation-text-block");
const invitationMetaBlock = document.getElementById("invitation-meta-block");
const eventBadgeEl = document.getElementById("event-badge");
const eventNamesEl = document.getElementById("event-names");
const eventSubtitleEl = document.getElementById("event-subtitle");
const eventDateEl = document.getElementById("event-date");
const eventTimeEl = document.getElementById("event-time");
const eventVenueEl = document.getElementById("event-venue");
const eventWazeLinkEl = document.getElementById("event-waze-link");
const addCalendarBtn = document.getElementById("add-calendar-btn");
const eventFooterEl = document.getElementById("event-footer");
const countdownStrip = document.getElementById("countdown-strip");
const cdDays = document.getElementById("cd-days");
const cdHours = document.getElementById("cd-hours");
const cdMins = document.getElementById("cd-mins");

// RSVP Elements
const loadingState = document.getElementById("loading-state");
const invalidLinkState = document.getElementById("invalid-link-state");
const invalidLinkMessage = document.getElementById("invalid-link-message");
const rsvpLockedState = document.getElementById("rsvp-locked-state");
const rsvpLockedNote = document.getElementById("rsvp-locked-note");
const formContainer = document.getElementById("rsvp-form-container");
const guestGreetingName = document.getElementById("guest-greeting-name");
const alreadyRespondedBadge = document.getElementById("already-responded-badge");
const form = document.getElementById("rsvp-form");
const formAlert = document.getElementById("form-alert");

const choiceYes = document.getElementById("choice-yes");
const choiceNo = document.getElementById("choice-no");
const radioInputs = form.querySelectorAll('input[name="attendance"]');
const attendanceError = document.getElementById("attendance-error");
const attendingDetails = document.getElementById("attending-details");

const adultsMinusBtn = document.getElementById("adults-minus");
const adultsPlusBtn = document.getElementById("adults-plus");
const adultsValueEl = document.getElementById("adults-value");
const childrenMinusBtn = document.getElementById("children-minus");
const childrenPlusBtn = document.getElementById("children-plus");
const childrenValueEl = document.getElementById("children-value");

const dietarySelect = document.getElementById("dietary");
const notesGroup = document.getElementById("dietary-notes-group");
const notesInput = document.getElementById("notes");

const submitBtn = document.getElementById("submit-btn");
const submitBtnText = document.getElementById("submit-btn-text");
const submitSpinner = document.getElementById("submit-spinner");

const confirmationBox = document.getElementById("confirmation-box");
const confirmationIcon = document.getElementById("confirmation-icon");
const confirmationTitle = document.getElementById("confirmation-title");
const confirmationMessage = document.getElementById("confirmation-message");
const summaryName = document.getElementById("summary-name");
const summaryStatus = document.getElementById("summary-status");
const summaryCountsRow = document.getElementById("summary-counts-row");
const summaryCounts = document.getElementById("summary-counts");
const summaryDietaryRow = document.getElementById("summary-dietary-row");
const summaryDietary = document.getElementById("summary-dietary");
const giftBox = document.getElementById("gift-box");
const giftButtonsRow = document.getElementById("gift-buttons-row");
const giftCopyToast = document.getElementById("gift-copy-toast");
const editRsvpBtn = document.getElementById("edit-rsvp-btn");
const celebrationCanvas = document.getElementById("celebration-canvas");

let currentGuestId = null;
let currentInviteDocRef = null;
let currentGuest = null;
let currentEventConfig = {
  badge: "הזמנה לחתונה",
  coupleName1: "נועה",
  coupleName2: "דניאל",
  eventDate: "יום חמישי, 15.10.2026",
  eventTime: "19:30 | חופה בשעה 20:30",
  venue: 'גן האירועים "השדה הירוק", רחוב הגנים 12, תל אביב'
};
let countdownTimer = null;
let selectedAttendance = "";
let adultsCount = 1;
let childrenCount = 0;
let isSubmitting = false;

// =========================================================================
// ספירה לאחור + שמירה ליומן (.ics) + אנימציית עלי כותרת עדינה
// =========================================================================

function parseEventDateTime(dateStr, timeStr) {
  const dMatch = String(dateStr || "").match(/(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
  if (!dMatch) return null;
  const day = Number(dMatch[1]);
  const month = Number(dMatch[2]) - 1;
  const year = Number(dMatch[3]);
  const tMatch = String(timeStr || "").match(/(\d{1,2}):(\d{2})/);
  const hours = tMatch ? Number(tMatch[1]) : 19;
  const mins = tMatch ? Number(tMatch[2]) : 30;
  const dt = new Date(year, month, day, hours, mins, 0);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function setupCountdownAndCalendar(cfg) {
  if (countdownTimer) clearInterval(countdownTimer);
  const targetDate = parseEventDateTime(cfg.eventDate, cfg.eventTime);
  if (!targetDate) {
    countdownStrip.classList.add("hidden");
    addCalendarBtn.classList.add("hidden");
    return;
  }

  addCalendarBtn.classList.remove("hidden");

  const updateCountdown = () => {
    const diff = targetDate.getTime() - Date.now();
    if (diff <= 0) {
      countdownStrip.classList.add("hidden");
      return;
    }
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
    const mins = Math.floor((diff / (1000 * 60)) % 60);
    cdDays.textContent = String(days);
    cdHours.textContent = String(hours).padStart(2, "0");
    cdMins.textContent = String(mins).padStart(2, "0");
    countdownStrip.classList.remove("hidden");
  };

  updateCountdown();
  countdownTimer = setInterval(updateCountdown, 30000);
}

addCalendarBtn.addEventListener("click", () => {
  const targetDate = parseEventDateTime(currentEventConfig.eventDate, currentEventConfig.eventTime);
  if (!targetDate) return;
  const endDate = new Date(targetDate.getTime() + 5 * 60 * 60 * 1000);
  const fmt = (d) =>
    `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}T${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}00`;
  const titleNames = currentEventConfig.coupleName2
    ? `${currentEventConfig.coupleName1} ו${currentEventConfig.coupleName2}`
    : currentEventConfig.coupleName1;
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Wedding RSVP//HE",
    "BEGIN:VEVENT",
    `DTSTART:${fmt(targetDate)}`,
    `DTEND:${fmt(endDate)}`,
    `SUMMARY:${currentEventConfig.badge || "חתונה"} — ${titleNames}`,
    `LOCATION:${(currentEventConfig.venue || "").replace(/,/g, "\\,")}`,
    `DESCRIPTION:${currentEventConfig.eventTime || ""}`,
    "END:VEVENT",
    "END:VCALENDAR"
  ].join("\r\n");

  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "wedding-event.ics";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

function launchCelebrationPetals() {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const ctx = celebrationCanvas.getContext("2d");
  if (!ctx) return;
  celebrationCanvas.width = window.innerWidth;
  celebrationCanvas.height = window.innerHeight;
  celebrationCanvas.classList.remove("hidden");

  const colors = ["#9e7b4b", "#c8ad82", "#263d32", "#d8c3a5", "#5b7360"];
  const particles = Array.from({ length: 48 }, () => ({
    x: Math.random() * celebrationCanvas.width,
    y: -20 - Math.random() * 140,
    vx: (Math.random() - 0.5) * 2.2,
    vy: 2.2 + Math.random() * 2.6,
    size: 5 + Math.random() * 6,
    rot: Math.random() * Math.PI * 2,
    vrot: (Math.random() - 0.5) * 0.12,
    color: colors[Math.floor(Math.random() * colors.length)],
    opacity: 0.9
  }));

  let frames = 0;
  const tick = () => {
    frames += 1;
    ctx.clearRect(0, 0, celebrationCanvas.width, celebrationCanvas.height);
    let alive = false;
    for (const p of particles) {
      p.x += p.vx + Math.sin(frames * 0.05 + p.rot) * 0.6;
      p.y += p.vy;
      p.rot += p.vrot;
      if (frames > 95) p.opacity = Math.max(0, p.opacity - 0.025);
      if (p.opacity > 0 && p.y < celebrationCanvas.height + 20) {
        alive = true;
        ctx.save();
        ctx.globalAlpha = p.opacity;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.ellipse(0, 0, p.size, p.size * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
    if (alive && frames < 160) {
      requestAnimationFrame(tick);
    } else {
      ctx.clearRect(0, 0, celebrationCanvas.width, celebrationCanvas.height);
      celebrationCanvas.classList.add("hidden");
    }
  };
  requestAnimationFrame(tick);
}

function applyEventConfig(cfg) {
  if (!cfg) return;
  currentEventConfig = { ...currentEventConfig, ...cfg };

  if (cfg.badge) eventBadgeEl.textContent = cfg.badge;

  if (cfg.coupleName1) {
    eventNamesEl.innerHTML = "";
    eventNamesEl.appendChild(document.createTextNode(cfg.coupleName1));
    if (cfg.coupleName2) {
      const amp = document.createElement("span");
      amp.className = "amp";
      amp.textContent = "&";
      eventNamesEl.append(" ", amp, " ", document.createTextNode(cfg.coupleName2));
    }
    const titleNames = cfg.coupleName2 ? `${cfg.coupleName1} & ${cfg.coupleName2}` : cfg.coupleName1;
    document.title = `${titleNames} | אישור הגעה`;
  }

  if (typeof cfg.subtitle === "string") {
    eventSubtitleEl.textContent = cfg.subtitle;
    eventSubtitleEl.classList.toggle("hidden", !cfg.subtitle.trim());
  }
  if (cfg.eventDate) eventDateEl.textContent = cfg.eventDate;
  if (cfg.eventTime) eventTimeEl.textContent = cfg.eventTime;
  if (cfg.venue) eventVenueEl.textContent = cfg.venue;
  if (typeof cfg.footerText === "string" && cfg.footerText.trim()) {
    eventFooterEl.textContent = cfg.footerText;
  }

  if (typeof cfg.wazeUrl === "string" && cfg.wazeUrl.startsWith("https://")) {
    eventWazeLinkEl.href = cfg.wazeUrl;
    eventWazeLinkEl.classList.remove("hidden");
  } else {
    eventWazeLinkEl.classList.add("hidden");
  }

  setupCountdownAndCalendar(currentEventConfig);
  renderGiftButtons(currentEventConfig);
}

function applyInvitationImageDisplay(cfg, mediaDoc) {
  const useImage = cfg?.inviteMode === "image" && Boolean(mediaDoc?.base64);
  if (useImage) {
    invitationHeroImg.src = `data:${mediaDoc.mimeType || "image/jpeg"};base64,${mediaDoc.base64}`;
    invitationImageBlock.classList.remove("hidden");
    invitationTextBlock.classList.add("hidden");
    const showMeta = cfg?.showMetaWithImage !== false;
    invitationMetaBlock.classList.toggle("hidden", !showMeta);
  } else {
    invitationImageBlock.classList.add("hidden");
    invitationTextBlock.classList.remove("hidden");
    invitationMetaBlock.classList.remove("hidden");
  }
}

function showGiftToast(message) {
  if (!giftCopyToast) return;
  giftCopyToast.textContent = message;
  giftCopyToast.classList.remove("hidden");
}

function createGiftAppButton({ appKey, title, subtitle, directLink, phone, fallbackAppUrl }) {
  const hasDirect = typeof directLink === "string" && directLink.startsWith("https://");
  const cleanPhone = String(phone || "").trim();

  const el = document.createElement(hasDirect ? "a" : "button");
  el.className = `gift-app-btn gift-app-${appKey}`;
  if (hasDirect) {
    el.href = directLink;
    el.target = "_blank";
    el.rel = "noopener noreferrer";
  } else {
    el.type = "button";
  }

  const badge = document.createElement("span");
  badge.className = `gift-app-logo gift-logo-${appKey}`;
  badge.setAttribute("aria-hidden", "true");
  badge.textContent = appKey === "bit" ? "bit" : "PayBox";

  const textWrap = document.createElement("span");
  textWrap.className = "gift-app-text";
  const mainSpan = document.createElement("span");
  mainSpan.className = "gift-app-title";
  mainSpan.textContent = title;
  const subSpan = document.createElement("span");
  subSpan.className = "gift-app-sub";
  subSpan.textContent = subtitle || (hasDirect ? "פתיחה ישירה באפליקציה ↗" : cleanPhone);
  if (!hasDirect && cleanPhone) subSpan.dir = "ltr";
  textWrap.append(mainSpan, subSpan);

  el.append(badge, textWrap);

  if (!hasDirect && cleanPhone) {
    el.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(cleanPhone);
        showGiftToast(`המספר ${cleanPhone} הועתק ✓ — הדביקו באפליקציית ${title} לשליחת המתנה`);
      } catch {
        showGiftToast(`מספר להעברה ב-${title}: ${cleanPhone}`);
      }
      if (fallbackAppUrl) {
        window.open(fallbackAppUrl, "_blank", "noopener,noreferrer");
      }
    });
  } else if (hasDirect && cleanPhone) {
    el.addEventListener("click", () => {
      navigator.clipboard?.writeText(cleanPhone).catch(() => {});
    });
  }

  return el;
}

function renderGiftButtons(cfg) {
  if (!giftBox || !giftButtonsRow) return;
  giftButtonsRow.innerHTML = "";
  giftCopyToast.classList.add("hidden");

  const bitLink = String(cfg?.bitLink || "").trim();
  const bitPhone = String(cfg?.bitPhone || "").trim();
  const payboxLink = String(cfg?.payboxLink || "").trim();
  const payboxPhone = String(cfg?.payboxPhone || "").trim();

  const hasBit = bitLink.startsWith("https://") || bitPhone.length >= 7;
  const hasPaybox = payboxLink.startsWith("https://") || payboxPhone.length >= 7;

  if (!hasBit && !hasPaybox) {
    giftBox.classList.add("hidden");
    return;
  }

  if (hasBit) {
    giftButtonsRow.appendChild(createGiftAppButton({
      appKey: "bit",
      title: "ביט (bit)",
      subtitle: bitLink.startsWith("https://") ? (bitPhone ? `למספר ${bitPhone} ↗` : "פתיחה ישירה ב-bit ↗") : `העתק מספר (${bitPhone}) ופתח bit`,
      directLink: bitLink,
      phone: bitPhone,
      fallbackAppUrl: "https://www.bitpay.co.il/app/"
    }));
  }

  if (hasPaybox) {
    giftButtonsRow.appendChild(createGiftAppButton({
      appKey: "paybox",
      title: "פייבוקס (PayBox)",
      subtitle: payboxLink.startsWith("https://") ? (payboxPhone ? `למספר ${payboxPhone} ↗` : "פתיחה ישירה ב-PayBox ↗") : `העתק מספר (${payboxPhone}) ופתח PayBox`,
      directLink: payboxLink,
      phone: payboxPhone,
      fallbackAppUrl: "https://payboxapp.com/"
    }));
  }

  giftBox.classList.remove("hidden");
}

// =========================================================================
// לוגיקת טופס אישור ההגעה
// =========================================================================

function updateCounterUI() {
  adultsValueEl.textContent = String(adultsCount);
  childrenValueEl.textContent = String(childrenCount);
  adultsMinusBtn.disabled = adultsCount <= 1;
  adultsPlusBtn.disabled = adultsCount >= 10;
  childrenMinusBtn.disabled = childrenCount <= 0;
  childrenPlusBtn.disabled = childrenCount >= 10;
}

adultsMinusBtn.addEventListener("click", () => { if (adultsCount > 1) { adultsCount -= 1; updateCounterUI(); } });
adultsPlusBtn.addEventListener("click", () => { if (adultsCount < 10) { adultsCount += 1; updateCounterUI(); } });
childrenMinusBtn.addEventListener("click", () => { if (childrenCount > 0) { childrenCount -= 1; updateCounterUI(); } });
childrenPlusBtn.addEventListener("click", () => { if (childrenCount < 10) { childrenCount += 1; updateCounterUI(); } });

function setAttendanceSelection(value) {
  selectedAttendance = value;
  choiceYes.classList.toggle("selected-yes", value === "attending");
  choiceNo.classList.toggle("selected-no", value === "declined");
  attendingDetails.classList.toggle("hidden", value !== "attending");
  radioInputs.forEach((radio) => { radio.checked = radio.value === value; });
  attendanceError.textContent = "";
  attendanceError.classList.remove("visible");
}

radioInputs.forEach((radio) => {
  radio.addEventListener("change", () => setAttendanceSelection(radio.value));
});

dietarySelect.addEventListener("change", () => {
  if (dietarySelect.value === "אחר") {
    notesGroup.classList.remove("hidden");
    notesInput.focus();
  } else {
    notesGroup.classList.add("hidden");
    notesInput.value = "";
  }
});

function showFormAlert(message) {
  formAlert.textContent = message;
  formAlert.classList.remove("hidden");
}

function setLoadingState(loading) {
  submitBtn.disabled = loading;
  submitBtnText.textContent = loading
    ? "שומר תשובה..."
    : currentGuest?.status && currentGuest.status !== "pending"
      ? "עדכון אישור הגעה"
      : "שליחת אישור הגעה";
  submitSpinner.classList.toggle("hidden", !loading);
}

function formatCountsSummary(adults, children) {
  const parts = [adults === 1 ? "מבוגר 1" : `${adults} מבוגרים`];
  if (children > 0) parts.push(children === 1 ? "ילד 1" : `${children} ילדים`);
  return parts.join(" + ");
}

function showConfirmation(status, adults, children, dietary, notes) {
  const isAttending = status === "attending";
  const guestName = currentGuest.displayName || "אורח יקר";

  confirmationIcon.classList.toggle("declined", !isAttending);
  confirmationTitle.textContent = isAttending
    ? `איזה כיף ${guestName}! אישור ההגעה נקלט`
    : `תודה שעדכנת, ${guestName}`;
  confirmationMessage.textContent = isAttending
    ? "אנחנו ממש מתרגשים ושמחים שתחגגו איתנו! מחכים לראות אתכם באירוע."
    : "מצטערים שלא תוכלו להגיע, אבל ממש מעריכים שעדכנתם אותנו מראש. תמיד אפשר לעדכן אם משהו ישתנה.";

  summaryName.textContent = guestName;
  summaryStatus.textContent = isAttending ? "מגיע/ה בשמחה" : "לא מגיע/ה";

  if (isAttending) {
    summaryCountsRow.classList.remove("hidden");
    summaryDietaryRow.classList.remove("hidden");
    summaryCounts.textContent = formatCountsSummary(adults, children);
    summaryDietary.textContent = notes ? `${dietary} (${notes})` : dietary;
    launchCelebrationPetals();
  } else {
    summaryCountsRow.classList.add("hidden");
    summaryDietaryRow.classList.add("hidden");
  }

  formContainer.classList.add("hidden");
  confirmationBox.classList.remove("hidden");
  confirmationBox.scrollIntoView({ behavior: "smooth", block: "center" });
}

editRsvpBtn.addEventListener("click", () => {
  confirmationBox.classList.add("hidden");
  formContainer.classList.remove("hidden");
  setLoadingState(false);
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (isSubmitting || !currentGuestId) return;

  formAlert.classList.add("hidden");

  if (selectedAttendance !== "attending" && selectedAttendance !== "declined") {
    attendanceError.textContent = "אנא בחרו האם תגיעו לאירוע או לא.";
    attendanceError.classList.add("visible");
    return;
  }

  const isAttending = selectedAttendance === "attending";
  const finalAdults = isAttending ? adultsCount : 0;
  const finalChildren = isAttending ? childrenCount : 0;
  const finalDietary = isAttending ? dietarySelect.value : "ללא הגבלה";
  const finalNotes = isAttending && finalDietary === "אחר" ? notesInput.value.trim() : "";

  isSubmitting = true;
  setLoadingState(true);

  try {
    await updateDoc(currentInviteDocRef, {
      status: selectedAttendance,
      adultsCount: finalAdults,
      childrenCount: finalChildren,
      dietary: finalDietary,
      notes: finalNotes,
      respondedAt: serverTimestamp()
    });

    currentGuest = {
      ...currentGuest,
      status: selectedAttendance,
      adultsCount: finalAdults,
      childrenCount: finalChildren,
      dietary: finalDietary,
      notes: finalNotes
    };
    alreadyRespondedBadge.classList.remove("hidden");
    showConfirmation(selectedAttendance, finalAdults, finalChildren, finalDietary, finalNotes);
  } catch (error) {
    console.error("Error updating guest RSVP:", error);
    if (error?.code === "permission-denied") {
      showFormAlert("מועד אישורי ההגעה נסגר על ידי בעלי השמחה — לעדכונים אנא פנו אליהם ישירות.");
    } else {
      showFormAlert("אירעה שגיאה בשמירת התשובה. אנא בדקו את החיבור לאינטרנט ונסו שוב.");
    }
    setLoadingState(false);
  } finally {
    isSubmitting = false;
  }
});

async function loadGuestFromUrl() {
  setupCountdownAndCalendar(currentEventConfig);
  const params = new URLSearchParams(window.location.search);
  const rawG = (params.get("g") || "").trim();
  const previewWeddingId = (params.get("w") || "").trim();

  // פורמט רב-חתונות: ?g=<weddingId>.<inviteToken> (תומך גם בפורמט ישן ?g=<token>)
  let weddingId = previewWeddingId;
  let inviteToken = rawG;
  if (rawG.includes(".")) {
    const dotIdx = rawG.indexOf(".");
    weddingId = rawG.slice(0, dotIdx).trim();
    inviteToken = rawG.slice(dotIdx + 1).trim();
  }

  try {
    if (!auth.currentUser) {
      await signInAnonymously(auth);
    }

    const configPromise = weddingId
      ? getDoc(doc(db, "weddingPublic", weddingId)).catch(() => null)
      : Promise.resolve(null);
    const mediaPromise = weddingId
      ? getDoc(doc(db, "weddingPublicMedia", weddingId)).catch(() => null)
      : Promise.resolve(null);

    if (!weddingId || !inviteToken || inviteToken.length < 16) {
      const [cfgSnap, mediaSnap] = await Promise.all([configPromise, mediaPromise]);
      if (cfgSnap?.exists()) {
        applyEventConfig(cfgSnap.data());
        applyInvitationImageDisplay(cfgSnap.data(), mediaSnap?.exists() ? mediaSnap.data() : null);
      }
      loadingState.classList.add("hidden");
      invalidLinkState.classList.remove("hidden");
      return;
    }

    currentInviteDocRef = doc(db, "weddings", weddingId, "invites", inviteToken);

    const [cfgSnap, mediaSnap, snap] = await Promise.all([
      configPromise,
      mediaPromise,
      getDoc(currentInviteDocRef)
    ]);

    if (cfgSnap?.exists()) {
      applyEventConfig(cfgSnap.data());
      applyInvitationImageDisplay(cfgSnap.data(), mediaSnap?.exists() ? mediaSnap.data() : null);
    }

    if (!snap.exists()) {
      loadingState.classList.add("hidden");
      invalidLinkMessage.textContent =
        "הקישור שנפתח לא נמצא במערכת. ייתכן שהקישור שגוי — אנא פנו אל בעלי השמחה.";
      invalidLinkState.classList.remove("hidden");
      return;
    }

    currentGuestId = snap.id;
    currentGuest = snap.data();

    const isLocked = currentEventConfig.rsvpLocked === true;
    const hasResponded = currentGuest.status === "attending" || currentGuest.status === "declined";

    if (isLocked) {
      loadingState.classList.add("hidden");
      if (hasResponded) {
        editRsvpBtn.classList.add("hidden");
        rsvpLockedNote.classList.remove("hidden");
        showConfirmation(
          currentGuest.status,
          Number(currentGuest.adultsCount) || 0,
          Number(currentGuest.childrenCount) || 0,
          currentGuest.dietary || "ללא הגבלה",
          currentGuest.notes || ""
        );
      } else {
        rsvpLockedState.classList.remove("hidden");
      }
      return;
    }

    guestGreetingName.textContent = currentGuest.displayName || "אורח יקר";

    if (hasResponded) {
      alreadyRespondedBadge.classList.remove("hidden");
      setAttendanceSelection(currentGuest.status);
      adultsCount = Math.max(1, Math.min(10, Number(currentGuest.adultsCount) || 1));
      childrenCount = Math.max(0, Math.min(10, Number(currentGuest.childrenCount) || 0));
      dietarySelect.value = currentGuest.dietary || "ללא הגבלה";
      if (dietarySelect.value === "אחר") {
        notesGroup.classList.remove("hidden");
        notesInput.value = currentGuest.notes || "";
      }
      submitBtnText.textContent = "עדכון אישור הגעה";
    } else {
      adultsCount = 1;
      childrenCount = 0;
    }

    updateCounterUI();
    loadingState.classList.add("hidden");
    formContainer.classList.remove("hidden");
  } catch (error) {
    console.error("Error fetching guest:", error);
    loadingState.classList.add("hidden");
    invalidLinkMessage.textContent =
      "לא הצלחנו לטעון את ההזמנה כרגע. אנא בדקו את החיבור לאינטרנט ונסו לרענן את הדף.";
    invalidLinkState.classList.remove("hidden");
  }
}

loadGuestFromUrl();
  