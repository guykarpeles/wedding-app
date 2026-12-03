import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app-check.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import {
  getFirestore,
  collection,
  query,
  where,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";
import {
  getAI,
  getGenerativeModel,
  GoogleAIBackend,
  Schema
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-ai.js";

const SUPER_ADMIN_EMAIL = "guy.karpeles@gmail.com";
const FALLBACK_SITE_URL = "https://weddinglastcall.web.app";
const RECAPTCHA_ENTERPRISE_SITE_KEY = "6Leb3DsuAAAAALfsw2eps6tS_K544LHj_x28FJjy";
const DEFAULT_WHATSAPP_TEMPLATE =
  "היי {name}! 💍\nאנחנו מתחתנים ונשמח ממש לחגוג איתך!\nלאישור הגעה מהיר לחץ/י על הקישור האישי שלך:\n{link}";
const LAST_WEDDING_STORAGE_KEY = "wedding_studio_selected_wedding_id";
const DEFAULT_GROOM_CATEGORIES = ["משפחה", "חברים מהבית", "חברי הורים", "חברים מהעבודה"];
const DEFAULT_BRIDE_CATEGORIES = ["משפחה", "חברים מהבית", "חברי הורים", "חברים מהעבודה"];
const ADD_NEW_CATEGORY_VALUE = "__ADD_NEW__";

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
const ai = getAI(app, {
  backend: new GoogleAIBackend(),
  useLimitedUseAppCheckTokens: true
});

const guestExtractionSchema = Schema.object({
  properties: {
    summary: Schema.string({ description: "משפט סיכום קצר וידידותי בעברית" }),
    guests: Schema.array({
      description: "רשימת כל המוזמנים שזוהו עם שם מלא ומספר טלפון",
      items: Schema.object({
        properties: {
          fullName: Schema.string({ description: "שם מלא נקי" }),
          phone: Schema.string({ description: "מספר טלפון ישראלי תקין" })
        },
        required: ["fullName", "phone"]
      })
    }),
    warnings: Schema.array({ description: "הערות או שמות ללא מספר", items: Schema.string() })
  },
  required: ["summary", "guests", "warnings"]
});

const AI_EXTRACTOR_MODELS = [
  "gemini-3-flash-preview",
  "gemini-3.8-flash",
  "gemini-3.1-flash-lite-preview"
];

function getGuestExtractorModel(modelName) {
  return getGenerativeModel(ai, {
    model: modelName,
    generationConfig: {
      temperature: 0.1,
      responseMimeType: "application/json",
      responseSchema: guestExtractionSchema
    }
  });
}

async function generateGuestExtractionWithFallback(parts) {
  let lastError = null;
  for (let i = 0; i < AI_EXTRACTOR_MODELS.length; i++) {
    const modelName = AI_EXTRACTOR_MODELS[i];
    try {
      const model = getGuestExtractorModel(modelName);
      return await model.generateContent(parts);
    } catch (err) {
      lastError = err;
      const msg = String(err?.message || "").toLowerCase();
      const isRetryable =
        msg.includes("500") ||
        msg.includes("503") ||
        msg.includes("429") ||
        msg.includes("high demand") ||
        msg.includes("overloaded") ||
        msg.includes("unavailable") ||
        msg.includes("resource_exhausted") ||
        msg.includes("internal");
      console.warn(`AI model ${modelName} failed:`, err?.message || err);
      if (!isRetryable || i === AI_EXTRACTOR_MODELS.length - 1) {
        throw err;
      }
    }
  }
  throw lastError;
}

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

// Auth Elements
const authOverlay = document.getElementById("auth-overlay");
const authCheckingView = document.getElementById("auth-checking-view");
const authSigninView = document.getElementById("auth-signin-view");
const authDeniedView = document.getElementById("auth-denied-view");
const authDeniedText = document.getElementById("auth-denied-text");
const authErrorAlert = document.getElementById("auth-error-alert");
const googleSigninBtn = document.getElementById("google-signin-btn");
const authSwitchAccountBtn = document.getElementById("auth-switch-account-btn");

// Dashboard & Wedding Switcher Elements
const adminDashboard = document.getElementById("admin-dashboard");
const studioTopbar = document.getElementById("studio-topbar");
const themeToggleBtn = document.getElementById("theme-toggle-btn");
const themeToggleIcon = document.getElementById("theme-toggle-icon");
const superAdminBadge = document.getElementById("super-admin-badge");
const rsvpLockedBadge = document.getElementById("rsvp-locked-badge");
const activeWeddingHeading = document.getElementById("active-wedding-heading");
const adminUserEmailEl = document.getElementById("admin-user-email");
const signoutBtn = document.getElementById("signout-btn");
const connectionStatus = document.getElementById("connection-status");
const dashboardAlert = document.getElementById("dashboard-alert");
const weddingSwitcherBar = document.getElementById("wedding-switcher-bar");
const weddingSwitcherSelect = document.getElementById("wedding-switcher-select");
const openNewWeddingBtn = document.getElementById("open-new-wedding-btn");
const emptyCreateWeddingBtn = document.getElementById("empty-create-wedding-btn");
const noWeddingsPanel = document.getElementById("no-weddings-panel");
const weddingWorkspace = document.getElementById("wedding-workspace");
const adminsTabBtn = document.getElementById("admins-tab-btn");

// New Wedding Modal Elements
const newWeddingModal = document.getElementById("new-wedding-modal");
const newWeddingCloseBtn = document.getElementById("new-wedding-close-btn");
const newWeddingCancelBtn = document.getElementById("new-wedding-cancel-btn");
const newWeddingForm = document.getElementById("new-wedding-form");
const newWeddingError = document.getElementById("new-wedding-error");
const newWeddingSubmitBtn = document.getElementById("new-wedding-submit-btn");
const nwName1 = document.getElementById("nw-name-1");
const nwName2 = document.getElementById("nw-name-2");
const nwDate = document.getElementById("nw-date");
const nwTime = document.getElementById("nw-time");
const nwVenue = document.getElementById("nw-venue");
const nwEmails = document.getElementById("nw-emails");

// Edit Guest Modal Elements
const editGuestModal = document.getElementById("edit-guest-modal");
const editGuestForm = document.getElementById("edit-guest-form");
const editGuestNameInput = document.getElementById("edit-guest-name");
const editGuestPhoneInput = document.getElementById("edit-guest-phone");
const editGuestSideSelect = document.getElementById("edit-guest-side");
const editGuestCategorySelect = document.getElementById("edit-guest-category");
const editGuestError = document.getElementById("edit-guest-error");
const editGuestSaveBtn = document.getElementById("edit-guest-save-btn");
const editGuestCloseBtn = document.getElementById("edit-guest-close-btn");
const editGuestCancelBtn = document.getElementById("edit-guest-cancel-btn");

// Categories Manager Modal Elements
const categoriesModal = document.getElementById("categories-modal");
const categoriesCloseBtn = document.getElementById("categories-close-btn");
const categoriesDoneBtn = document.getElementById("categories-done-btn");
const categoriesModalFeedback = document.getElementById("categories-modal-feedback");
const catGroomCountEl = document.getElementById("cat-groom-count");
const catBrideCountEl = document.getElementById("cat-bride-count");
const groomCategoriesListEl = document.getElementById("groom-categories-list");
const brideCategoriesListEl = document.getElementById("bride-categories-list");
const addGroomCategoryForm = document.getElementById("add-groom-category-form");
const newGroomCategoryInput = document.getElementById("new-groom-category-input");
const addBrideCategoryForm = document.getElementById("add-bride-category-form");
const newBrideCategoryInput = document.getElementById("new-bride-category-input");
const openCategoriesBtn = document.getElementById("open-categories-btn");
const tableManageCategoriesBtn = document.getElementById("table-manage-categories-btn");

// Studio Tabs
const studioTabThumb = document.getElementById("studio-tab-thumb");
const studioTabButtons = document.querySelectorAll(".studio-tab");
const tabPanels = {
  guests: document.getElementById("tab-panel-guests"),
  seating: document.getElementById("tab-panel-seating"),
  ai: document.getElementById("tab-panel-ai"),
  whatsapp: document.getElementById("tab-panel-whatsapp"),
  invite: document.getElementById("tab-panel-invite"),
  admins: document.getElementById("tab-panel-admins")
};
const guestsTableSection = document.getElementById("guests-table-section");
const waTabDot = document.getElementById("wa-tab-dot");

// Stats Elements
const statTotalHeadcount = document.getElementById("stat-total-headcount");
const statAdultsChildren = document.getElementById("stat-adults-children");
const statTotalInvited = document.getElementById("stat-total-invited");
const statAttendingCount = document.getElementById("stat-attending-count");
const statDeclinedCount = document.getElementById("stat-declined-count");
const statPendingCount = document.getElementById("stat-pending-count");
const statDietaryBreakdown = document.getElementById("stat-dietary-breakdown");

// Add Guest Elements
const addGuestForm = document.getElementById("add-guest-form");
const newGuestNameInput = document.getElementById("new-guest-name");
const newGuestPhoneInput = document.getElementById("new-guest-phone");
const newGuestSideSelect = document.getElementById("new-guest-side");
const newGuestCategorySelect = document.getElementById("new-guest-category");
const addGuestBtn = document.getElementById("add-guest-btn");
const importContactsBtn = document.getElementById("import-contacts-btn");
const vcfFileInput = document.getElementById("vcf-file-input");
const addGuestFeedback = document.getElementById("add-guest-feedback");
const toggleBulkBtn = document.getElementById("toggle-bulk-btn");
const bulkImportBox = document.getElementById("bulk-import-box");
const bulkGuestSideSelect = document.getElementById("bulk-guest-side");
const bulkGuestCategorySelect = document.getElementById("bulk-guest-category");
const bulkGuestsInput = document.getElementById("bulk-guests-input");
const bulkImportBtn = document.getElementById("bulk-import-btn");
const bulkCancelBtn = document.getElementById("bulk-cancel-btn");

// AI Bot Elements
const aiDropzone = document.getElementById("ai-dropzone");
const aiFileInput = document.getElementById("ai-file-input");
const aiFilesPreview = document.getElementById("ai-files-preview");
const aiPromptInput = document.getElementById("ai-prompt-input");
const aiAnalyzeBtn = document.getElementById("ai-analyze-btn");
const aiAnalyzeBtnText = document.getElementById("ai-analyze-btn-text");
const aiAnalyzeSpinner = document.getElementById("ai-analyze-spinner");
const aiClearBtn = document.getElementById("ai-clear-btn");
const aiFeedback = document.getElementById("ai-feedback");
const aiResultsPanel = document.getElementById("ai-results-panel");
const aiBotBubble = document.getElementById("ai-bot-bubble");
const aiWarningsBox = document.getElementById("ai-warnings-box");
const aiDefaultSideSelect = document.getElementById("ai-default-side");
const aiDefaultCategorySelect = document.getElementById("ai-default-category");
const aiExtractedList = document.getElementById("ai-extracted-list");
const aiAddSelectedBtn = document.getElementById("ai-add-selected-btn");
const aiDiscardResultsBtn = document.getElementById("ai-discard-results-btn");

// WhatsApp Template, Media & Broadcast Elements
const templateTextarea = document.getElementById("whatsapp-template");
const templateFeedback = document.getElementById("template-feedback");
const saveTemplateBtn = document.getElementById("save-template-btn");
const resetTemplateBtn = document.getElementById("reset-template-btn");
const templatePreviewText = document.getElementById("template-preview-text");
const templatePreviewImg = document.getElementById("template-preview-img");
const waImageInput = document.getElementById("wa-image-input");
const waUploadImageBtn = document.getElementById("wa-upload-image-btn");
const waRemoveImageBtn = document.getElementById("wa-remove-image-btn");
const waIncludeImageWrap = document.getElementById("wa-include-image-wrap");
const waIncludeImageCheckbox = document.getElementById("wa-include-image-checkbox");
const waImageFilename = document.getElementById("wa-image-filename");
const waMediaFeedback = document.getElementById("wa-media-feedback");
const senderDot = document.getElementById("sender-dot");
const senderStatusText = document.getElementById("sender-status-text");
const senderStatusHint = document.getElementById("sender-status-hint");
const waConnectBtn = document.getElementById("wa-connect-btn");
const waDisconnectBtn = document.getElementById("wa-disconnect-btn");
const qrScanBox = document.getElementById("qr-scan-box");
const qrScanImg = document.getElementById("qr-scan-img");
const sendAllUnsentBtn = document.getElementById("send-all-unsent-btn");
const sendEveryoneBtn = document.getElementById("send-everyone-btn");
const sendAllPendingBtn = document.getElementById("send-all-pending-btn");
const sendAllAttendingBtn = document.getElementById("send-all-attending-btn");
const autoSendProgressBox = document.getElementById("auto-send-progress");
const autoSendTitle = document.getElementById("auto-send-title");
const cancelAutoSendBtn = document.getElementById("cancel-auto-send-btn");
const autoSendBarFill = document.getElementById("auto-send-bar-fill");
const autoSendStats = document.getElementById("auto-send-stats");
const autoSendErrors = document.getElementById("auto-send-errors");

// Batch Fallback Modal Elements
const batchModal = document.getElementById("batch-modal");
const batchCloseBtn = document.getElementById("batch-close-btn");
const batchActiveView = document.getElementById("batch-active-view");
const batchDoneView = document.getElementById("batch-done-view");
const batchCounterText = document.getElementById("batch-counter-text");
const batchProgressFill = document.getElementById("batch-progress-fill");
const batchGuestName = document.getElementById("batch-guest-name");
const batchGuestPhone = document.getElementById("batch-guest-phone");
const batchMessagePreview = document.getElementById("batch-message-preview");
const batchSendLink = document.getElementById("batch-send-link");
const batchSkipBtn = document.getElementById("batch-skip-btn");
const batchStopBtn = document.getElementById("batch-stop-btn");
const batchDoneSummary = document.getElementById("batch-done-summary");
const batchDoneCloseBtn = document.getElementById("batch-done-close-btn");

// Table Elements
const sideFilterBar = document.getElementById("side-filter-bar");
const sidePillButtons = sideFilterBar.querySelectorAll(".side-pill");
const sideCountAllEl = document.getElementById("side-count-all");
const sideCountGroomEl = document.getElementById("side-count-groom");
const sideCountBrideEl = document.getElementById("side-count-bride");
const sideCountSharedEl = document.getElementById("side-count-shared");
const sideCountUnassignedEl = document.getElementById("side-count-unassigned");
const searchInput = document.getElementById("search-input");
const categoryFilter = document.getElementById("category-filter");
const statusFilter = document.getElementById("status-filter");
const dietaryFilter = document.getElementById("dietary-filter");
const sortSelect = document.getElementById("sort-select");
const visibleCountEl = document.getElementById("visible-count");
const exportExcelBtn = document.getElementById("export-excel-btn");
const exportPdfBtn = document.getElementById("export-pdf-btn");
const guestsTbody = document.getElementById("guests-tbody");
const emptyState = document.getElementById("empty-state");
const emptyStateText = document.getElementById("empty-state-text");

// Seating Planner Elements
const exportSeatingPdfBtn = document.getElementById("export-seating-pdf-btn");
const clearSeatingBtn = document.getElementById("clear-seating-btn");
const seatingFeedback = document.getElementById("seating-feedback");
const seatStatTablesEl = document.getElementById("seat-stat-tables");
const seatStatCapacityEl = document.getElementById("seat-stat-capacity");
const seatStatSeatedEl = document.getElementById("seat-stat-seated");
const seatStatUnassignedEl = document.getElementById("seat-stat-unassigned");
const seatStatFreeEl = document.getElementById("seat-stat-free");
const batchTablesCountInput = document.getElementById("batch-tables-count");
const batchTablesCapacityInput = document.getElementById("batch-tables-capacity");
const addBatchTablesBtn = document.getElementById("add-batch-tables-btn");
const addSingleTableBtn = document.getElementById("add-single-table-btn");
const deleteAllTablesBtn = document.getElementById("delete-all-tables-btn");
const seatIncludePendingCheckbox = document.getElementById("seat-include-pending-checkbox");
const seatAutoAddTablesCheckbox = document.getElementById("seat-auto-add-tables-checkbox");
const autoSeatBtn = document.getElementById("auto-seat-btn");
const seatingUnassignedBox = document.getElementById("seating-unassigned-box");
const unassignedGuestsCountEl = document.getElementById("unassigned-guests-count");
const seatingUnassignedListEl = document.getElementById("seating-unassigned-list");
const seatingTablesEmptyEl = document.getElementById("seating-tables-empty");
const seatingTablesGridEl = document.getElementById("seating-tables-grid");

// Event Editor Elements
const eventConfigForm = document.getElementById("event-config-form");
const eventConfigFeedback = document.getElementById("event-config-feedback");
const previewInviteLink = document.getElementById("preview-invite-link");
const cfgInviteModeSelect = document.getElementById("cfg-invite-mode");
const invitePageImageBox = document.getElementById("invite-page-image-box");
const invitePageImageInput = document.getElementById("invite-page-image-input");
const invitePageUploadBtn = document.getElementById("invite-page-upload-btn");
const invitePageRemoveBtn = document.getElementById("invite-page-remove-btn");
const invitePagePreviewImg = document.getElementById("invite-page-preview-img");
const invitePageMediaFeedback = document.getElementById("invite-page-media-feedback");
const cfgShowMetaWithImageCheckbox = document.getElementById("cfg-show-meta-with-image");
const cfgBadgeInput = document.getElementById("cfg-badge");
const cfgName1Input = document.getElementById("cfg-name-1");
const cfgName2Input = document.getElementById("cfg-name-2");
const cfgSubtitleInput = document.getElementById("cfg-subtitle");
const cfgEventDateInput = document.getElementById("cfg-event-date");
const cfgEventTimeInput = document.getElementById("cfg-event-time");
const cfgVenueInput = document.getElementById("cfg-venue");
const cfgWazeUrlInput = document.getElementById("cfg-waze-url");
const cfgFooterInput = document.getElementById("cfg-footer");
const cfgBitLinkInput = document.getElementById("cfg-bit-link");
const cfgBitPhoneInput = document.getElementById("cfg-bit-phone");
const cfgPayboxLinkInput = document.getElementById("cfg-paybox-link");
const cfgPayboxPhoneInput = document.getElementById("cfg-paybox-phone");
const saveEventConfigBtn = document.getElementById("save-event-config-btn");
const toggleRsvpLockBtn = document.getElementById("toggle-rsvp-lock-btn");
const rsvpLockHint = document.getElementById("rsvp-lock-hint");

// Per-Wedding Permissions Elements (Super-Admin only)
const addAdminForm = document.getElementById("add-admin-form");
const newAdminEmailInput = document.getElementById("new-admin-email");
const addAdminBtn = document.getElementById("add-admin-btn");
const adminManageFeedback = document.getElementById("admin-manage-feedback");
const adminsListEl = document.getElementById("admins-list");
const deleteWeddingBtn = document.getElementById("delete-wedding-btn");

// State
let currentUser = null;
let isSuperAdminUser = false;
let accessibleWeddings = []; // [{ id, ...data }]
let currentWeddingId = null;
let currentWeddingDoc = null;

let rawGuests = [];
let invitesByToken = new Map();
let allGuests = [];
let savedInviteMedia = null;
let savedPublicInviteMedia = null;
let seatingTables = [];
let engineStatusDoc = null;
let weddingWaDoc = null;
let activeJob = null;
let editingGuest = null;
let activeSideFilter = ""; // "" | "groom" | "bride" | "shared" | "unassigned"

let aiAttachedFiles = [];
let aiExtractedCandidates = [];
let batchQueue = [];
let batchIndex = 0;
let batchSentCount = 0;

let unsubscribeWeddingsList = null;
let unsubscribeEngineStatus = null;
let unsubscribeWeddingWaState = null;
let unsubscribeGuests = null;
let unsubscribeInvites = null;
let unsubscribeInviteMedia = null;
let unsubscribePublicInviteMedia = null;
let unsubscribeSeatingPlan = null;
let unsubscribeJobs = null;
let senderCheckInterval = null;

// =========================================================================
// מנוע אינטראקציה פיזיקלי (Apple Fluid Interfaces: Springs, 1:1 Drag, Momentum)
// =========================================================================

const THEME_STORAGE_KEY = "wedding_studio_theme";
const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

function prefersReducedMotion() {
  return reducedMotionQuery.matches;
}

function triggerHaptic(durationMs = 8) {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(durationMs);
    }
  } catch {}
}

// Apple exact rubber-banding (§9)
function appleRubberband(overshoot, dimension, constant = 0.55) {
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

// Apple exact exponential momentum projection (§6)
function appleProject(initialVelocityPxPerSec, decelerationRate = 0.992) {
  return (initialVelocityPxPerSec / 1000) * decelerationRate / (1 - decelerationRate);
}

// Interruptible, velocity-carrying 1D Spring (WWDC 2018 damping + response parameterization)
function createSpringDriver(initialValue = 0) {
  const state = { value: initialValue, velocity: 0, rafId: null };

  return {
    get value() { return state.value; },
    get velocity() { return state.velocity; },
    stop() {
      if (state.rafId !== null) {
        cancelAnimationFrame(state.rafId);
        state.rafId = null;
      }
    },
    setImmediate(val) {
      this.stop();
      state.value = val;
      state.velocity = 0;
    },
    animateTo(target, { damping = 1.0, response = 0.34, velocity, onUpdate, onComplete } = {}) {
      this.stop();
      if (typeof velocity === "number" && Number.isFinite(velocity)) {
        state.velocity = velocity;
      }
      if (prefersReducedMotion()) {
        state.value = target;
        state.velocity = 0;
        if (onUpdate) onUpdate(target);
        if (onComplete) onComplete();
        return;
      }

      const omega = (2 * Math.PI) / Math.max(0.08, response);
      const stiffness = omega * omega;
      const dampingCoeff = 2 * damping * omega;
      let lastTime = performance.now();

      const tick = (now) => {
        const dt = Math.min((now - lastTime) / 1000, 0.032);
        lastTime = now;
        const subDt = dt / 2;
        for (let i = 0; i < 2; i++) {
          const displacement = state.value - target;
          const force = -stiffness * displacement - dampingCoeff * state.velocity;
          state.velocity += force * subDt;
          state.value += state.velocity * subDt;
        }
        if (onUpdate) onUpdate(state.value);

        if (Math.abs(state.value - target) < 0.15 && Math.abs(state.velocity) < 0.6) {
          state.value = target;
          state.velocity = 0;
          state.rafId = null;
          if (onUpdate) onUpdate(target);
          if (onComplete) onComplete();
          return;
        }
        state.rafId = requestAnimationFrame(tick);
      };

      state.rafId = requestAnimationFrame(tick);
    }
  };
}

// Adaptive Light / Dark Mode Toggle (§14 smooth transition, §16 Craft)
function applyStudioTheme(mode) {
  const root = document.documentElement;
  if (mode === "dark" || mode === "light") {
    root.setAttribute("data-theme", mode);
  } else {
    root.removeAttribute("data-theme");
  }
  const isDark =
    mode === "dark" ||
    (!mode && window.matchMedia("(prefers-color-scheme: dark)").matches);
  if (themeToggleIcon) themeToggleIcon.textContent = isDark ? "☀️" : "🌙";
  if (themeToggleBtn) {
    themeToggleBtn.setAttribute("aria-label", isDark ? "מעבר למצב בהיר" : "מעבר למצב כהה");
  }
}

try {
  applyStudioTheme(localStorage.getItem(THEME_STORAGE_KEY) || "");
} catch {
  applyStudioTheme("");
}

if (themeToggleBtn) {
  themeToggleBtn.addEventListener("click", () => {
    const currentlyDark =
      document.documentElement.getAttribute("data-theme") === "dark" ||
      (!document.documentElement.getAttribute("data-theme") &&
        window.matchMedia("(prefers-color-scheme: dark)").matches);
    const nextTheme = currentlyDark ? "light" : "dark";
    applyStudioTheme(nextTheme);
    try { localStorage.setItem(THEME_STORAGE_KEY, nextTheme); } catch {}
    triggerHaptic(6);
  });
}

// Interruptible Spring-Driven Segmented Control Thumb (§3, §4)
const tabThumbXSpring = createSpringDriver(0);
const tabThumbWSpring = createSpringDriver(0);
let tabThumbInitialized = false;

function updateStudioTabThumb(immediate = false) {
  if (!studioTabThumb) return;
  const activeBtn = document.querySelector(".studio-tab.is-active");
  if (!activeBtn || activeBtn.offsetWidth === 0) return;

  const targetX = activeBtn.offsetLeft;
  const targetW = activeBtn.offsetWidth;

  const paintThumb = () => {
    studioTabThumb.style.transform = `translate3d(${tabThumbXSpring.value}px, 0, 0)`;
    studioTabThumb.style.width = `${Math.max(0, tabThumbWSpring.value)}px`;
    studioTabThumb.style.opacity = "1";
  };

  if (immediate || !tabThumbInitialized || prefersReducedMotion()) {
    tabThumbXSpring.setImmediate(targetX);
    tabThumbWSpring.setImmediate(targetW);
    tabThumbInitialized = true;
    paintThumb();
    return;
  }

  tabThumbXSpring.animateTo(targetX, { damping: 1.0, response: 0.3, onUpdate: paintThumb });
  tabThumbWSpring.animateTo(targetW, { damping: 1.0, response: 0.3, onUpdate: paintThumb });
}

window.addEventListener("resize", () => updateStudioTabThumb(true), { passive: true });
document.fonts?.ready?.then(() => updateStudioTabThumb(true));

// Interactive 1:1 Gesture-Driven Modal Sheets (§2, §3, §4, §5, §6, §7, §9, §12)
const fluidModalControllers = new Map();

function syncModalBodyClass() {
  const anyOpen = Array.from(fluidModalControllers.values()).some((c) => c.isOpen);
  document.body.classList.toggle("has-active-modal", anyOpen);
}

function registerFluidModal(overlayEl, onAfterClose) {
  if (!overlayEl) return null;
  const card = overlayEl.querySelector(".modal-card");
  const grabber = overlayEl.querySelector(".sheet-grabber-zone");
  const ySpring = createSpringDriver(28);
  const scaleSpring = createSpringDriver(0.96);
  let isOpen = false;
  let isDragging = false;
  let pointerId = null;
  let startClientY = 0;
  let startPresentationY = 0;
  let history = [];

  const renderCard = () => {
    if (!card) return;
    const y = ySpring.value;
    const s = scaleSpring.value;
    card.style.transform = `translate3d(0, ${y}px, 0) scale(${s})`;
    const dismissRatio = Math.max(0, Math.min(1, y / 260));
    overlayEl.style.opacity = String(Math.max(0.08, 1 - dismissRatio * 0.85));
  };

  const controller = {
    get isOpen() { return isOpen; },
    open() {
      isOpen = true;
      overlayEl.classList.remove("hidden");
      syncModalBodyClass();
      if (prefersReducedMotion()) {
        ySpring.setImmediate(0);
        scaleSpring.setImmediate(1);
        if (card) card.style.transform = "";
        overlayEl.style.opacity = "1";
        return;
      }
      if (ySpring.value < 1 && scaleSpring.value > 0.99) {
        ySpring.setImmediate(28);
        scaleSpring.setImmediate(0.965);
      }
      renderCard();
      ySpring.animateTo(0, { damping: 1.0, response: 0.34, onUpdate: renderCard });
      scaleSpring.animateTo(1, { damping: 1.0, response: 0.34, onUpdate: renderCard });
    },
    close(releaseVelocity = 0) {
      if (!isOpen && overlayEl.classList.contains("hidden")) return;
      isOpen = false;
      syncModalBodyClass();
      if (prefersReducedMotion()) {
        overlayEl.classList.add("hidden");
        if (onAfterClose) onAfterClose();
        return;
      }
      const exitY = Math.max(220, (card?.offsetHeight || 360) * 0.65);
      ySpring.animateTo(exitY, {
        damping: 1.0,
        response: 0.28,
        velocity: Math.max(0, releaseVelocity),
        onUpdate: renderCard,
        onComplete: () => {
          if (!isOpen) {
            overlayEl.classList.add("hidden");
            overlayEl.style.opacity = "";
            if (card) card.style.transform = "";
            ySpring.setImmediate(28);
            scaleSpring.setImmediate(0.965);
            if (onAfterClose) onAfterClose();
          }
        }
      });
      scaleSpring.animateTo(0.96, { damping: 1.0, response: 0.28, onUpdate: renderCard });
    }
  };

  if (grabber && card) {
    grabber.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      // Interrupt any in-flight spring from its LIVE presentation value (§3)
      ySpring.stop();
      scaleSpring.stop();
      isOpen = true;
      syncModalBodyClass();
      isDragging = true;
      pointerId = e.pointerId;
      startClientY = e.clientY;
      startPresentationY = ySpring.value;
      history = [{ y: e.clientY, t: performance.now() }];
      try { grabber.setPointerCapture(pointerId); } catch {}
    });

    grabber.addEventListener("pointermove", (e) => {
      if (!isDragging || e.pointerId !== pointerId) return;
      const now = performance.now();
      history.push({ y: e.clientY, t: now });
      while (history.length > 5 && now - history[0].t > 120) history.shift();

      const rawY = startPresentationY + (e.clientY - startClientY);
      const boundedY = rawY < 0
        ? appleRubberband(rawY, Math.max(260, card.offsetHeight || 360), 0.55)
        : rawY;
      ySpring.setImmediate(boundedY);
      scaleSpring.setImmediate(1);
      renderCard();
    });

    const finishDrag = (e) => {
      if (!isDragging || e.pointerId !== pointerId) return;
      isDragging = false;
      try { grabber.releasePointerCapture(pointerId); } catch {}
      pointerId = null;

      let velocityPxPerSec = 0;
      if (history.length >= 2) {
        const first = history[0];
        const last = history[history.length - 1];
        const dt = (last.t - first.t) / 1000;
        if (dt > 0.005) velocityPxPerSec = (last.y - first.y) / dt;
      }

      const currentY = ySpring.value;
      const projectedY = currentY + appleProject(velocityPxPerSec, 0.992);
      const dismissThreshold = Math.min(180, (card.offsetHeight || 360) * 0.34);

      if ((projectedY > dismissThreshold && velocityPxPerSec >= -150) || velocityPxPerSec > 750) {
        triggerHaptic(8);
        controller.close(velocityPxPerSec);
      } else {
        // Snap back with exact velocity handoff & gentle momentum bounce (§4, §5)
        const hasMomentum = Math.abs(velocityPxPerSec) > 180;
        ySpring.animateTo(0, {
          damping: hasMomentum ? 0.82 : 1.0,
          response: 0.34,
          velocity: velocityPxPerSec,
          onUpdate: renderCard
        });
        scaleSpring.animateTo(1, { damping: 1.0, response: 0.3, onUpdate: renderCard });
      }
    };

    grabber.addEventListener("pointerup", finishDrag);
    grabber.addEventListener("pointercancel", finishDrag);
  }

  fluidModalControllers.set(overlayEl, controller);
  return controller;
}

const newWeddingSheet = registerFluidModal(newWeddingModal);
const editGuestSheet = registerFluidModal(editGuestModal, () => { editingGuest = null; });
const categoriesSheet = registerFluidModal(categoriesModal);
const batchSheet = registerFluidModal(batchModal);

// Keyboard Escape closes the topmost open sheet (§14, §16 Wayfinding)
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  for (const controller of fluidModalControllers.values()) {
    if (controller.isOpen) {
      controller.close();
      break;
    }
  }
});

// =========================================================================
// כלי עזר וניווט לשוניות
// =========================================================================

function switchStudioTab(tabName) {
  if (tabName === "admins" && !isSuperAdminUser) tabName = "guests";
  studioTabButtons.forEach((btn) => {
    const isActive = btn.dataset.tab === tabName;
    btn.classList.toggle("is-active", isActive);
    btn.setAttribute("aria-selected", String(isActive));
  });
  Object.entries(tabPanels).forEach(([key, el]) => {
    if (el) el.classList.toggle("hidden", key !== tabName);
  });
  guestsTableSection.classList.toggle("hidden", tabName !== "guests" && tabName !== "ai");
  updateStudioTabThumb(false);
}

studioTabButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    triggerHaptic(5);
    switchStudioTab(btn.dataset.tab);
  });
});

function generateSecureToken() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function getSiteBaseUrl() {
  if (window.location.protocol === "http:" || window.location.protocol === "https:") {
    return window.location.origin;
  }
  return FALLBACK_SITE_URL;
}

function getPersonalInviteLink(guest) {
  const token = guest.inviteToken || guest.id;
  return `${getSiteBaseUrl()}/?g=${encodeURIComponent(`${currentWeddingId}.${token}`)}`;
}

function normalizePhoneDigits(rawPhone) {
  return String(rawPhone || "").replace(/\D/g, "");
}

function isValidIsraeliPhone(rawPhone) {
  const digits = normalizePhoneDigits(rawPhone);
  if (/^05\d{8}$/.test(digits) || /^9725\d{8}$/.test(digits)) return true;
  if (/^0[23489]\d{7}$/.test(digits) || /^972[23489]\d{7}$/.test(digits)) return true;
  return false;
}

function formatPhoneForWhatsApp(rawPhone) {
  const digits = normalizePhoneDigits(rawPhone);
  if (!digits) return "";
  if (digits.startsWith("00972")) return "972" + digits.slice(5);
  if (digits.startsWith("0")) return "972" + digits.slice(1);
  return digits;
}

function getGuestTableNumber(guest) {
  if (!guest?.tableId) return "";
  const found = seatingTables.find((t) => t.id === guest.tableId);
  return found ? String(found.number) : "";
}

function buildPersonalizedMessage(guest) {
  const template = templateTextarea.value || DEFAULT_WHATSAPP_TEMPLATE;
  const tableNum = getGuestTableNumber(guest) || "טרם שובץ";
  return template
    .replaceAll("{name}", guest.fullName || "")
    .replaceAll("{link}", getPersonalInviteLink(guest))
    .replaceAll("{table}", tableNum);
}

function buildWhatsAppUrl(guest) {
  const formattedPhone = formatPhoneForWhatsApp(guest.phone);
  const encodedMessage = encodeURIComponent(buildPersonalizedMessage(guest));
  return `https://wa.me/${formattedPhone}?text=${encodedMessage}`;
}

function showFeedback(el, message, isError = false) {
  el.textContent = message;
  el.className = isError ? "alert alert-error" : "alert alert-success";
  el.classList.remove("hidden");
}

function isValidEmailAddress(email) {
  return /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(email);
}

// =========================================================================
// ניהול חתונות (יצירה, בחירה, מעבר ומחיקה)
// =========================================================================

function stopWeddingListeners() {
  if (unsubscribeGuests) { unsubscribeGuests(); unsubscribeGuests = null; }
  if (unsubscribeInvites) { unsubscribeInvites(); unsubscribeInvites = null; }
  if (unsubscribeInviteMedia) { unsubscribeInviteMedia(); unsubscribeInviteMedia = null; }
  if (unsubscribePublicInviteMedia) { unsubscribePublicInviteMedia(); unsubscribePublicInviteMedia = null; }
  if (unsubscribeSeatingPlan) { unsubscribeSeatingPlan(); unsubscribeSeatingPlan = null; }
  if (unsubscribeWeddingWaState) { unsubscribeWeddingWaState(); unsubscribeWeddingWaState = null; }
  if (unsubscribeJobs) { unsubscribeJobs(); unsubscribeJobs = null; }
}

function stopAllListeners() {
  stopWeddingListeners();
  if (unsubscribeWeddingsList) { unsubscribeWeddingsList(); unsubscribeWeddingsList = null; }
  if (unsubscribeEngineStatus) { unsubscribeEngineStatus(); unsubscribeEngineStatus = null; }
  if (senderCheckInterval) { clearInterval(senderCheckInterval); senderCheckInterval = null; }
}

function selectWedding(weddingId) {
  if (!weddingId) return;
  const found = accessibleWeddings.find((w) => w.id === weddingId);
  if (!found) return;

  const changedWedding = currentWeddingId !== weddingId;
  currentWeddingId = weddingId;
  currentWeddingDoc = found;

  try { localStorage.setItem(LAST_WEDDING_STORAGE_KEY, weddingId); } catch {}

  weddingSwitcherSelect.value = weddingId;
  activeWeddingHeading.textContent = found.title || "ניהול חתונה";
  previewInviteLink.href = `index.html?w=${encodeURIComponent(weddingId)}`;

  populateEventConfigForm(found);
  renderRsvpLockUI(Boolean(found.rsvpLocked));
  renderWeddingAdminsList(found.adminEmails || []);

  if (changedWedding) {
    templateTextarea.value = found.whatsappTemplate || DEFAULT_WHATSAPP_TEMPLATE;
    activeSideFilter = "";
    categoryFilter.value = "";
    sortSelect.value = "newest";
    newGuestSideSelect.value = "";
    bulkGuestSideSelect.value = "";
    aiDefaultSideSelect.value = "";
    rawGuests = [];
    invitesByToken = new Map();
    allGuests = [];
    savedInviteMedia = null;
    savedPublicInviteMedia = null;
    seatingTables = [];
    weddingWaDoc = null;
    activeJob = null;
    clearAiWorkspace();
    renderInviteMediaUI();
    renderPublicInviteMediaUI();
    renderSenderStatus();
    renderActiveJob(null);
    refreshAllCategoryUI();
    rebuildMergedGuests();
    startActiveWeddingListeners(weddingId);
  } else {
    refreshAllCategoryUI();
    updateTemplatePreview();
  }
}

function startActiveWeddingListeners(weddingId) {
  stopWeddingListeners();

  unsubscribeGuests = onSnapshot(
    collection(db, "weddings", weddingId, "guests"),
    (snapshot) => {
      const list = [];
      snapshot.forEach((docSnap) => list.push({ id: docSnap.id, ...docSnap.data() }));
      list.sort((a, b) => {
        const tA = a.createdAt?.toMillis ? a.createdAt.toMillis() : Number.MAX_SAFE_INTEGER;
        const tB = b.createdAt?.toMillis ? b.createdAt.toMillis() : Number.MAX_SAFE_INTEGER;
        return tB - tA;
      });
      rawGuests = list;
      connectionStatus.innerHTML =
        '<span class="live-dot" aria-hidden="true"></span><span>מחובר מאובטח ומתעדכן בזמן אמת</span>';
      rebuildMergedGuests();
    },
    (err) => {
      console.error("Guests listener error:", err);
      dashboardAlert.textContent = "לא ניתן לטעון את רשימת המוזמנים לחתונה זו.";
      dashboardAlert.classList.remove("hidden");
    }
  );

  unsubscribeInvites = onSnapshot(
    collection(db, "weddings", weddingId, "invites"),
    (snapshot) => {
      const nextMap = new Map();
      snapshot.forEach((docSnap) => nextMap.set(docSnap.id, docSnap.data()));
      invitesByToken = nextMap;
      rebuildMergedGuests();
    },
    (err) => console.error("Invites listener error:", err)
  );

  unsubscribeInviteMedia = onSnapshot(
    doc(db, "weddings", weddingId, "media", "inviteImage"),
    (snap) => {
      savedInviteMedia = snap.exists() ? snap.data() : null;
      renderInviteMediaUI();
    },
    () => {
      savedInviteMedia = null;
      renderInviteMediaUI();
    }
  );

  unsubscribePublicInviteMedia = onSnapshot(
    doc(db, "weddingPublicMedia", weddingId),
    (snap) => {
      savedPublicInviteMedia = snap.exists() ? snap.data() : null;
      renderPublicInviteMediaUI();
    },
    () => {
      savedPublicInviteMedia = null;
      renderPublicInviteMediaUI();
    }
  );

  unsubscribeSeatingPlan = onSnapshot(
    doc(db, "weddings", weddingId, "seating", "plan"),
    (snap) => {
      const data = snap.exists() ? snap.data() : null;
      seatingTables = Array.isArray(data?.tables) ? data.tables : [];
      renderSeatingPlanner();
      updateTemplatePreview();
    },
    () => {
      seatingTables = [];
      renderSeatingPlanner();
    }
  );

  unsubscribeWeddingWaState = onSnapshot(
    doc(db, "weddings", weddingId, "whatsapp", "state"),
    (snap) => {
      weddingWaDoc = snap.exists() ? snap.data() : null;
      renderSenderStatus();
    },
    () => {
      weddingWaDoc = null;
      renderSenderStatus();
    }
  );

  unsubscribeJobs = onSnapshot(
    collection(db, "weddings", weddingId, "sendJobs"),
    (snapshot) => {
      if (snapshot.empty) {
        renderActiveJob(null);
        return;
      }
      const jobs = [];
      snapshot.forEach((docSnap) => jobs.push({ id: docSnap.id, ...docSnap.data() }));
      jobs.sort((a, b) => {
        const tA = a.createdAt?.toMillis ? a.createdAt.toMillis() : Number.MAX_SAFE_INTEGER;
        const tB = b.createdAt?.toMillis ? b.createdAt.toMillis() : Number.MAX_SAFE_INTEGER;
        return tB - tA;
      });
      const latest = jobs[0];
      const isRecentCompleted =
        latest.updatedAt?.toMillis && Date.now() - latest.updatedAt.toMillis() < 10 * 60 * 1000;
      if (latest.status === "queued" || latest.status === "running" || isRecentCompleted) {
        renderActiveJob(latest);
      } else {
        renderActiveJob(null);
      }
    },
    (err) => console.error("sendJobs listener error:", err)
  );
}

function renderWeddingSwitcher() {
  weddingSwitcherSelect.innerHTML = "";
  accessibleWeddings.forEach((w) => {
    const opt = document.createElement("option");
    opt.value = w.id;
    opt.textContent = w.eventDate ? `${w.title} — ${w.eventDate}` : w.title;
    weddingSwitcherSelect.appendChild(opt);
  });

  const showBar = isSuperAdminUser || accessibleWeddings.length > 1;
  weddingSwitcherBar.classList.toggle("hidden", !showBar);
  openNewWeddingBtn.classList.toggle("hidden", !isSuperAdminUser);
  adminsTabBtn.classList.toggle("hidden", !isSuperAdminUser);
  superAdminBadge.classList.toggle("hidden", !isSuperAdminUser);

  if (accessibleWeddings.length === 0) {
    if (isSuperAdminUser) {
      authOverlay.classList.add("hidden");
      adminDashboard.classList.remove("hidden");
      weddingWorkspace.classList.add("hidden");
      noWeddingsPanel.classList.remove("hidden");
      activeWeddingHeading.textContent = "ניהול חתונות";
    } else {
      authDeniedText.textContent = `החשבון ${currentUser?.email || ""} אינו משויך לאף חתונה במערכת.`;
      showAuthView("denied");
    }
    return;
  }

  noWeddingsPanel.classList.add("hidden");
  weddingWorkspace.classList.remove("hidden");
  authOverlay.classList.add("hidden");
  adminDashboard.classList.remove("hidden");
  requestAnimationFrame(() => updateStudioTabThumb(true));

  const savedId = localStorage.getItem(LAST_WEDDING_STORAGE_KEY);
  const targetId =
    (currentWeddingId && accessibleWeddings.some((w) => w.id === currentWeddingId) && currentWeddingId) ||
    (savedId && accessibleWeddings.some((w) => w.id === savedId) && savedId) ||
    accessibleWeddings[0].id;

  selectWedding(targetId);
}

weddingSwitcherSelect.addEventListener("change", () => {
  selectWedding(weddingSwitcherSelect.value);
});

// יצירת חתונה חדשה (מנהל-על בלבד)
function openNewWeddingModal() {
  newWeddingError.classList.add("hidden");
  newWeddingForm.reset();
  nwTime.value = "19:30 | חופה בשעה 20:30";
  newWeddingSheet.open();
  nwName1.focus();
}

function closeNewWeddingModal() {
  newWeddingSheet.close();
}

openNewWeddingBtn.addEventListener("click", openNewWeddingModal);
emptyCreateWeddingBtn.addEventListener("click", openNewWeddingModal);
newWeddingCloseBtn.addEventListener("click", closeNewWeddingModal);
newWeddingCancelBtn.addEventListener("click", closeNewWeddingModal);
newWeddingModal.addEventListener("click", (e) => { if (e.target === newWeddingModal) closeNewWeddingModal(); });

newWeddingForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!isSuperAdminUser) return;
  newWeddingError.classList.add("hidden");

  const name1 = nwName1.value.trim();
  const name2 = nwName2.value.trim();
  const eventDate = nwDate.value.trim();
  const eventTime = nwTime.value.trim();
  const venue = nwVenue.value.trim();
  const rawEmails = nwEmails.value.trim();

  if (!name1 || !eventDate || !eventTime || !venue) {
    newWeddingError.textContent = "אנא מלאו שם, תאריך, שעה ומיקום.";
    newWeddingError.classList.remove("hidden");
    return;
  }

  const adminEmails = [];
  if (rawEmails) {
    for (const piece of rawEmails.split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean)) {
      if (!isValidEmailAddress(piece)) {
        newWeddingError.textContent = `כתובת האימייל "${piece}" אינה תקינה.`;
        newWeddingError.classList.remove("hidden");
        return;
      }
      if (!adminEmails.includes(piece)) adminEmails.push(piece);
    }
  }

  const title = name2 ? `${name1} & ${name2}` : name1;
  const publicFields = {
    badge: "הזמנה לחתונה",
    coupleName1: name1,
    coupleName2: name2,
    subtitle: "מתרגשים להזמין אתכם לחגוג איתנו את הרגע המיוחד שלנו",
    eventDate,
    eventTime,
    venue,
    wazeUrl: "",
    footerText: "נשמח לחגוג יחד אתכם ♥",
    rsvpLocked: false,
    updatedAt: serverTimestamp()
  };

  newWeddingSubmitBtn.disabled = true;
  newWeddingSubmitBtn.textContent = "יוצר חתונה...";

  try {
    const docRef = await addDoc(collection(db, "weddings"), {
      title,
      adminEmails,
      ...publicFields,
      whatsappTemplate: DEFAULT_WHATSAPP_TEMPLATE,
      groomCategories: [...DEFAULT_GROOM_CATEGORIES],
      brideCategories: [...DEFAULT_BRIDE_CATEGORIES],
      createdAt: serverTimestamp()
    });
    await setDoc(doc(db, "weddingPublic", docRef.id), publicFields);
    closeNewWeddingModal();
    try { localStorage.setItem(LAST_WEDDING_STORAGE_KEY, docRef.id); } catch {}
    currentWeddingId = null; // מאלץ מעבר נקי לחתונה החדשה ברגע שתיטען
  } catch (err) {
    console.error("Error creating wedding:", err);
    newWeddingError.textContent = "שגיאה ביצירת החתונה. אנא נסו שוב.";
    newWeddingError.classList.remove("hidden");
  } finally {
    newWeddingSubmitBtn.disabled = false;
    newWeddingSubmitBtn.textContent = "צור חתונה";
  }
});

// מחיקת חתונה (מנהל-על בלבד)
deleteWeddingBtn.addEventListener("click", async () => {
  if (!isSuperAdminUser || !currentWeddingId || !currentWeddingDoc) return;
  const confirmed = window.confirm(
    `האם למחוק את החתונה "${currentWeddingDoc.title}"? הפעולה תמחק את פרטי החתונה מהרשימה.`
  );
  if (!confirmed) return;

  try {
    const idToDelete = currentWeddingId;
    currentWeddingId = null;
    await deleteDoc(doc(db, "weddings", idToDelete));
    await deleteDoc(doc(db, "weddingPublic", idToDelete)).catch(() => {});
  } catch (err) {
    console.error("Error deleting wedding:", err);
    alert("אירעה שגיאה במחיקת החתונה.");
  }
});

// =========================================================================
// ניהול צדדים (חתן / כלה) וקטגוריות מותאמות אישית לכל חתונה
// =========================================================================

function getSideLabel(side) {
  if (side === "groom") return "חתן";
  if (side === "bride") return "כלה";
  if (side === "shared") return "משותף";
  return "";
}

function getSideCategoriesList(side) {
  const groomList = Array.isArray(currentWeddingDoc?.groomCategories)
    ? currentWeddingDoc.groomCategories
    : DEFAULT_GROOM_CATEGORIES;
  const brideList = Array.isArray(currentWeddingDoc?.brideCategories)
    ? currentWeddingDoc.brideCategories
    : DEFAULT_BRIDE_CATEGORIES;

  if (side === "groom") return [...groomList];
  if (side === "bride") return [...brideList];
  return Array.from(new Set([...groomList, ...brideList]));
}

async function addCustomCategoryToSide(side, rawName) {
  if (!currentWeddingId) return "";
  const cleanName = String(rawName || "").trim().slice(0, 60);
  if (!cleanName) return "";

  const targetSide = side === "bride" ? "bride" : "groom";
  const fieldName = targetSide === "bride" ? "brideCategories" : "groomCategories";
  const currentList = getSideCategoriesList(targetSide);

  if (currentList.includes(cleanName)) return cleanName;
  if (currentList.length >= 40) {
    alert("ניתן להוסיף עד 40 קטגוריות לכל צד.");
    return "";
  }

  const nextList = [...currentList, cleanName];
  await updateDoc(doc(db, "weddings", currentWeddingId), {
    [fieldName]: nextList,
    updatedAt: serverTimestamp()
  });
  if (currentWeddingDoc) currentWeddingDoc[fieldName] = nextList;
  refreshAllCategoryUI();
  return cleanName;
}

async function removeCustomCategoryFromSide(side, categoryName) {
  if (!currentWeddingId) return;
  const targetSide = side === "bride" ? "bride" : "groom";
  const fieldName = targetSide === "bride" ? "brideCategories" : "groomCategories";
  const currentList = getSideCategoriesList(targetSide);
  const nextList = currentList.filter((c) => c !== categoryName);

  await updateDoc(doc(db, "weddings", currentWeddingId), {
    [fieldName]: nextList,
    updatedAt: serverTimestamp()
  });
  if (currentWeddingDoc) currentWeddingDoc[fieldName] = nextList;
  refreshAllCategoryUI();
}

function populateCategorySelect(selectEl, side, selectedValue = "", includeAddNew = true) {
  if (!selectEl) return;
  const prev = selectedValue !== undefined && selectedValue !== null ? selectedValue : selectEl.value;
  const optionsList = getSideCategoriesList(side);

  // Include any categories already used by guests on this side so nothing disappears
  allGuests.forEach((g) => {
    if (g.category && (!side || g.side === side) && !optionsList.includes(g.category)) {
      optionsList.push(g.category);
    }
  });
  if (prev && prev !== ADD_NEW_CATEGORY_VALUE && !optionsList.includes(prev)) {
    optionsList.push(prev);
  }

  selectEl.innerHTML = "";
  const emptyOpt = document.createElement("option");
  emptyOpt.value = "";
  emptyOpt.textContent = "ללא קטגוריה";
  selectEl.appendChild(emptyOpt);

  optionsList.forEach((cat) => {
    const opt = document.createElement("option");
    opt.value = cat;
    opt.textContent = cat;
    selectEl.appendChild(opt);
  });

  if (includeAddNew) {
    const addOpt = document.createElement("option");
    addOpt.value = ADD_NEW_CATEGORY_VALUE;
    addOpt.textContent = "+ הוסף קטגוריה חדשה...";
    selectEl.appendChild(addOpt);
  }

  selectEl.value = prev && prev !== ADD_NEW_CATEGORY_VALUE ? prev : "";
}

function wireSideAndCategoryPair(sideSelectEl, catSelectEl, onChangeCallback) {
  let lastValidCat = "";
  sideSelectEl.addEventListener("change", () => {
    const currentCat = catSelectEl.value === ADD_NEW_CATEGORY_VALUE ? "" : catSelectEl.value;
    populateCategorySelect(catSelectEl, sideSelectEl.value, currentCat, true);
    lastValidCat = catSelectEl.value;
    if (onChangeCallback) onChangeCallback();
  });

  catSelectEl.addEventListener("change", async () => {
    if (catSelectEl.value === ADD_NEW_CATEGORY_VALUE) {
      const targetSide = sideSelectEl.value === "bride" ? "bride" : "groom";
      const sideHebrew = targetSide === "bride" ? "צד כלה" : "צד חתן";
      const entered = window.prompt(`שם הקטגוריה החדשה להוספה תחת ${sideHebrew}:`);
      const clean = String(entered || "").trim().slice(0, 60);
      if (!clean) {
        catSelectEl.value = lastValidCat;
        return;
      }
      try {
        if (!sideSelectEl.value) sideSelectEl.value = targetSide;
        const created = await addCustomCategoryToSide(targetSide, clean);
        populateCategorySelect(catSelectEl, sideSelectEl.value, created, true);
        catSelectEl.value = created;
        lastValidCat = created;
        if (onChangeCallback) onChangeCallback();
      } catch (err) {
        console.error("Inline add category error:", err);
        alert("לא ניתן היה לשמור את הקטגוריה החדשה.");
        catSelectEl.value = lastValidCat;
      }
    } else {
      lastValidCat = catSelectEl.value;
      if (onChangeCallback) onChangeCallback();
    }
  });
}

function renderCategoriesManager() {
  const renderSideList = (side, containerEl) => {
    containerEl.innerHTML = "";
    const list = getSideCategoriesList(side);
    if (list.length === 0) {
      const empty = document.createElement("span");
      empty.className = "field-hint";
      empty.textContent = "אין עדיין קטגוריות לצד זה. הוסיפו למטה!";
      containerEl.appendChild(empty);
      return;
    }

    list.forEach((cat) => {
      const count = allGuests.filter((g) => g.side === side && g.category === cat).length;
      const chip = document.createElement("span");
      chip.className = "category-chip";

      const label = document.createElement("span");
      label.textContent = cat;

      const countSpan = document.createElement("span");
      countSpan.className = "category-chip-count";
      countSpan.textContent = `(${count})`;

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "category-chip-remove";
      removeBtn.setAttribute("aria-label", `הסר קטגוריה ${cat}`);
      removeBtn.textContent = "×";
      removeBtn.addEventListener("click", async () => {
        categoriesModalFeedback.classList.add("hidden");
        try {
          await removeCustomCategoryFromSide(side, cat);
        } catch (err) {
          console.error("Remove category error:", err);
          showFeedback(categoriesModalFeedback, "שגיאה בהסרת הקטגוריה.", true);
        }
      });

      chip.append(label, countSpan, removeBtn);
      containerEl.appendChild(chip);
    });
  };

  const groomGuests = allGuests.filter((g) => g.side === "groom").length;
  const brideGuests = allGuests.filter((g) => g.side === "bride").length;
  catGroomCountEl.textContent = `${groomGuests} מוזמנים`;
  catBrideCountEl.textContent = `${brideGuests} מוזמנים`;

  renderSideList("groom", groomCategoriesListEl);
  renderSideList("bride", brideCategoriesListEl);
}

function renderSideAndCategoryFilters() {
  let groom = 0, bride = 0, shared = 0, unassigned = 0;
  allGuests.forEach((g) => {
    if (g.side === "groom") groom += 1;
    else if (g.side === "bride") bride += 1;
    else if (g.side === "shared") shared += 1;
    else unassigned += 1;
  });

  sideCountAllEl.textContent = allGuests.length.toLocaleString("he-IL");
  sideCountGroomEl.textContent = groom.toLocaleString("he-IL");
  sideCountBrideEl.textContent = bride.toLocaleString("he-IL");
  sideCountSharedEl.textContent = shared.toLocaleString("he-IL");
  sideCountUnassignedEl.textContent = unassigned.toLocaleString("he-IL");

  sidePillButtons.forEach((btn) => {
    btn.classList.toggle("is-active", (btn.dataset.side || "") === activeSideFilter);
  });

  // Update category filter dropdown for the currently selected side
  const prevCat = categoryFilter.value;
  const relevantSide = activeSideFilter === "groom" || activeSideFilter === "bride" ? activeSideFilter : "";
  const categoriesSet = new Set(getSideCategoriesList(relevantSide));
  allGuests.forEach((g) => {
    if (!g.category) return;
    if (activeSideFilter === "groom" && g.side !== "groom") return;
    if (activeSideFilter === "bride" && g.side !== "bride") return;
    if (activeSideFilter === "shared" && g.side !== "shared") return;
    if (activeSideFilter === "unassigned" && g.side) return;
    categoriesSet.add(g.category);
  });

  categoryFilter.innerHTML = "";
  const allOpt = document.createElement("option");
  allOpt.value = "";
  allOpt.textContent = "כל הקטגוריות";
  categoryFilter.appendChild(allOpt);

  Array.from(categoriesSet).forEach((cat) => {
    const count = allGuests.filter((g) => {
      if (activeSideFilter === "groom" && g.side !== "groom") return false;
      if (activeSideFilter === "bride" && g.side !== "bride") return false;
      if (activeSideFilter === "shared" && g.side !== "shared") return false;
      if (activeSideFilter === "unassigned" && g.side) return false;
      return g.category === cat;
    }).length;
    const opt = document.createElement("option");
    opt.value = cat;
    opt.textContent = `${cat} (${count})`;
    categoryFilter.appendChild(opt);
  });

  const noneOpt = document.createElement("option");
  noneOpt.value = "__NONE__";
  noneOpt.textContent = "ללא קטגוריה";
  categoryFilter.appendChild(noneOpt);

  if (prevCat && (prevCat === "__NONE__" || categoriesSet.has(prevCat))) {
    categoryFilter.value = prevCat;
  } else {
    categoryFilter.value = "";
  }
}

function refreshAllCategoryUI() {
  populateCategorySelect(newGuestCategorySelect, newGuestSideSelect.value, newGuestCategorySelect.value, true);
  populateCategorySelect(bulkGuestCategorySelect, bulkGuestSideSelect.value, bulkGuestCategorySelect.value, true);
  populateCategorySelect(aiDefaultCategorySelect, aiDefaultSideSelect.value, aiDefaultCategorySelect.value, true);
  if (!editGuestModal.classList.contains("hidden")) {
    populateCategorySelect(editGuestCategorySelect, editGuestSideSelect.value, editGuestCategorySelect.value, true);
  }
  renderCategoriesManager();
  renderSideAndCategoryFilters();
}

function openCategoriesModal() {
  categoriesModalFeedback.classList.add("hidden");
  renderCategoriesManager();
  categoriesSheet.open();
}

function closeCategoriesModal() {
  categoriesSheet.close();
}

openCategoriesBtn.addEventListener("click", openCategoriesModal);
tableManageCategoriesBtn.addEventListener("click", openCategoriesModal);
categoriesCloseBtn.addEventListener("click", closeCategoriesModal);
categoriesDoneBtn.addEventListener("click", closeCategoriesModal);
categoriesModal.addEventListener("click", (e) => {
  if (e.target === categoriesModal) closeCategoriesModal();
});

async function handleAddCategoryFormSubmit(event, side, inputEl) {
  event.preventDefault();
  categoriesModalFeedback.classList.add("hidden");
  const name = inputEl.value.trim();
  if (!name) return;
  try {
    const existing = getSideCategoriesList(side);
    if (existing.includes(name)) {
      showFeedback(categoriesModalFeedback, `הקטגוריה "${name}" כבר קיימת תחת צד ${getSideLabel(side)}.`, true);
      return;
    }
    await addCustomCategoryToSide(side, name);
    inputEl.value = "";
    inputEl.focus();
    showFeedback(categoriesModalFeedback, `הקטגוריה "${name}" נוספה תחת צד ${getSideLabel(side)}!`, false);
  } catch (err) {
    console.error("Add category error:", err);
    showFeedback(categoriesModalFeedback, "שגיאה בהוספת הקטגוריה.", true);
  }
}

addGroomCategoryForm.addEventListener("submit", (e) => handleAddCategoryFormSubmit(e, "groom", newGroomCategoryInput));
addBrideCategoryForm.addEventListener("submit", (e) => handleAddCategoryFormSubmit(e, "bride", newBrideCategoryInput));

wireSideAndCategoryPair(newGuestSideSelect, newGuestCategorySelect);
wireSideAndCategoryPair(bulkGuestSideSelect, bulkGuestCategorySelect);
wireSideAndCategoryPair(editGuestSideSelect, editGuestCategorySelect);
wireSideAndCategoryPair(aiDefaultSideSelect, aiDefaultCategorySelect, () => {
  const defSide = aiDefaultSideSelect.value || "";
  const defCat = aiDefaultCategorySelect.value === ADD_NEW_CATEGORY_VALUE ? "" : (aiDefaultCategorySelect.value || "");
  aiExtractedCandidates.forEach((c) => {
    c.side = defSide;
    c.category = defCat;
  });
});

sidePillButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    activeSideFilter = btn.dataset.side || "";
    renderSideAndCategoryFilters();
    renderGuestsTable();
  });
});

// =========================================================================
// איחוד מוזמנים + הוספה + עריכה + מחיקה
// =========================================================================

function rebuildMergedGuests() {
  allGuests = rawGuests.map((guest) => {
    const invite = guest.inviteToken ? invitesByToken.get(guest.inviteToken) : null;
    return {
      ...guest,
      side: guest.side || "",
      category: guest.category || "",
      status: invite?.status || "pending",
      adultsCount: invite ? Number(invite.adultsCount) || 0 : 0,
      childrenCount: invite ? Number(invite.childrenCount) || 0 : 0,
      dietary: invite?.dietary || "ללא הגבלה",
      notes: invite ? (invite.notes || "") : "",
      respondedAt: invite?.respondedAt || null
    };
  });

  renderSummaryCards(allGuests);
  renderCategoriesManager();
  renderSideAndCategoryFilters();
  renderSeatingPlanner();
  updateTemplatePreview();
  renderGuestsTable();
}

async function createGuestRecord(fullName, phone, side = "", category = "") {
  if (!currentWeddingId) throw new Error("לא נבחרה חתונה");
  const inviteToken = generateSecureToken();
  const cleanSide = ["groom", "bride", "shared"].includes(side) ? side : "";
  const cleanCategory = String(category || "").trim().slice(0, 60);

  await setDoc(doc(db, "weddings", currentWeddingId, "invites", inviteToken), {
    displayName: fullName,
    status: "pending",
    adultsCount: 0,
    childrenCount: 0,
    dietary: "ללא הגבלה",
    notes: "",
    respondedAt: null
  });

  await addDoc(collection(db, "weddings", currentWeddingId, "guests"), {
    fullName,
    phone,
    side: cleanSide,
    category: cleanCategory,
    inviteToken,
    invitationSent: false,
    invitedAt: null,
    lastSendError: "",
    createdAt: serverTimestamp()
  });
}

addGuestForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  addGuestFeedback.classList.add("hidden");

  const fullName = newGuestNameInput.value.trim();
  const phone = newGuestPhoneInput.value.trim();

  if (fullName.length < 2) {
    showFeedback(addGuestFeedback, "אנא הזינו שם מלא (לפחות 2 תווים).", true);
    newGuestNameInput.focus();
    return;
  }

  if (!isValidIsraeliPhone(phone)) {
    showFeedback(addGuestFeedback, "אנא הזינו מספר טלפון ישראלי תקין (לדוגמה: 050-1234567).", true);
    newGuestPhoneInput.focus();
    return;
  }

  const normalizedNew = formatPhoneForWhatsApp(phone);
  const duplicate = allGuests.find((g) => formatPhoneForWhatsApp(g.phone) === normalizedNew);
  if (duplicate) {
    showFeedback(addGuestFeedback, `המספר הזה כבר קיים במאגר תחת השם "${duplicate.fullName}".`, true);
    return;
  }

  addGuestBtn.disabled = true;
  addGuestBtn.textContent = "מוסיף...";

  const side = newGuestSideSelect.value || "";
  const category = newGuestCategorySelect.value === ADD_NEW_CATEGORY_VALUE ? "" : (newGuestCategorySelect.value || "");

  try {
    await createGuestRecord(fullName, phone, side, category);
    newGuestNameInput.value = "";
    newGuestPhoneInput.value = "";
    newGuestNameInput.focus();
    showFeedback(addGuestFeedback, `"${fullName}" נוסף למאגר בהצלחה!`, false);
  } catch (error) {
    console.error("Error adding guest:", error);
    showFeedback(addGuestFeedback, "אירעה שגיאה בהוספת המוזמן. אנא נסו שוב.", true);
  } finally {
    addGuestBtn.disabled = false;
    addGuestBtn.textContent = "+ הוסף למאגר";
  }
});

// =========================================================================
// ייבוא מהיר מאנשי קשר בטלפון (Contact Picker API) או מקובץ vCard (.vcf)
// =========================================================================

function formatPhoneDisplayBrowser(rawPhone) {
  const digits = normalizePhoneDigits(rawPhone);
  let local = digits;
  if (local.startsWith("00972")) local = "0" + local.slice(5);
  else if (local.startsWith("972")) local = "0" + local.slice(3);
  if (/^05\d{8}$/.test(local)) return `${local.slice(0, 3)}-${local.slice(3)}`;
  if (/^0[23489]\d{7}$/.test(local)) return `${local.slice(0, 2)}-${local.slice(2)}`;
  if (digits.length >= 7 && digits.length <= 15) return String(rawPhone || "").trim().slice(0, 25);
  return "";
}

function decodeQuotedPrintableUtf8Browser(str) {
  const cleaned = String(str || "").replace(/=\r?\n/g, "");
  const bytes = [];
  const encoder = new TextEncoder();
  for (let i = 0; i < cleaned.length; i++) {
    if (cleaned[i] === "=" && /^[0-9A-Fa-f]{2}$/.test(cleaned.slice(i + 1, i + 3))) {
      bytes.push(parseInt(cleaned.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      const code = cleaned.charCodeAt(i);
      if (code < 128) bytes.push(code);
      else for (const b of encoder.encode(cleaned[i])) bytes.push(b);
    }
  }
  return new TextDecoder("utf-8").decode(new Uint8Array(bytes));
}

function parseVCardTextBrowser(vcfContent) {
  const blocks = String(vcfContent || "").match(/BEGIN:VCARD[\s\S]*?END:VCARD/gi) || [];
  const contacts = [];

  for (const block of blocks) {
    const unfolded = block.replace(/=\r?\n/g, "").replace(/\r?\n[ \t]/g, "");
    const lines = unfolded.split(/\r?\n/);
    let fnName = "";
    let nName = "";
    const rawPhones = [];

    for (const line of lines) {
      const colonIdx = line.indexOf(":");
      if (colonIdx === -1) continue;
      const header = line.slice(0, colonIdx).toUpperCase();
      let value = line.slice(colonIdx + 1).trim();
      if (!value) continue;

      if (header.includes("QUOTED-PRINTABLE")) {
        value = decodeQuotedPrintableUtf8Browser(value);
      }
      value = value.replace(/\\,/g, ",").replace(/\\;/g, ";").replace(/\\n/gi, " ").trim();
      const baseKey = header.split(";")[0].replace(/^ITEM\d+\./, "");

      if (baseKey === "FN" && !fnName) {
        fnName = value;
      } else if (baseKey === "N" && !nName) {
        const parts = value.split(";").map((s) => s.trim()).filter(Boolean);
        if (parts.length >= 2) nName = `${parts[1]} ${parts[0]}`.trim();
        else if (parts.length === 1) nName = parts[0];
      } else if (baseKey === "TEL") {
        const waidMatch = header.match(/WAID=(\d{7,15})/);
        if (waidMatch) rawPhones.push(waidMatch[1]);
        rawPhones.push(value);
      }
    }

    const fullName = (fnName || nName || "").replace(/\s+/g, " ").trim().slice(0, 100);
    let phone = "";
    for (const candidate of rawPhones) {
      if (/^9725\d{8}$/.test(formatPhoneForWhatsApp(candidate))) {
        phone = formatPhoneDisplayBrowser(candidate);
        break;
      }
    }
    if (!phone) {
      for (const candidate of rawPhones) {
        const formatted = formatPhoneDisplayBrowser(candidate);
        if (formatted) { phone = formatted; break; }
      }
    }
    if (fullName || phone) contacts.push({ fullName, phone });
  }
  return contacts;
}

async function importParsedContactsBatch(rawContacts) {
  addGuestFeedback.classList.add("hidden");
  if (!rawContacts || rawContacts.length === 0) {
    showFeedback(addGuestFeedback, "לא נמצאו אנשי קשר תקינים בקובץ או בבחירה.", true);
    return;
  }

  const existingPhones = new Set(allGuests.map((g) => formatPhoneForWhatsApp(g.phone)));
  const side = newGuestSideSelect.value || "";
  const category = newGuestCategorySelect.value === ADD_NEW_CATEGORY_VALUE ? "" : (newGuestCategorySelect.value || "");
  const toCreate = [];
  let dupCount = 0;
  let invalidCount = 0;

  for (const item of rawContacts) {
    const name = String(item.fullName || "").trim().slice(0, 100);
    const phone = formatPhoneDisplayBrowser(item.phone || "");
    const norm = formatPhoneForWhatsApp(phone);
    if (name.length < 1 || !norm || phone.length < 7) {
      invalidCount += 1;
      continue;
    }
    if (existingPhones.has(norm)) {
      dupCount += 1;
      continue;
    }
    existingPhones.add(norm);
    toCreate.push({ name, phone });
  }

  if (toCreate.length === 0) {
    const reason = dupCount > 0 ? `כל ${dupCount} אנשי הקשר כבר קיימים במאגר.` : "לא נמצאו אנשי קשר עם מספר טלפון תקין.";
    showFeedback(addGuestFeedback, reason, true);
    return;
  }

  importContactsBtn.disabled = true;
  importContactsBtn.textContent = `מייבא ${toCreate.length} אנשי קשר...`;
  try {
    await Promise.all(toCreate.map((c) => createGuestRecord(c.name, c.phone, side, category)));
    triggerHaptic(12);
    const notes = [];
    if (dupCount > 0) notes.push(`${dupCount} כבר היו במאגר`);
    if (invalidCount > 0) notes.push(`${invalidCount} ללא מספר תקין`);
    const extra = notes.length > 0 ? ` (${notes.join(", ")})` : "";
    showFeedback(addGuestFeedback, `מעולה! נוספו ${toCreate.length} מוזמנים ישירות מאנשי הקשר${extra}!`, false);
  } catch (err) {
    console.error("Import contacts error:", err);
    showFeedback(addGuestFeedback, "שגיאה בייבוא אנשי הקשר.", true);
  } finally {
    importContactsBtn.disabled = false;
    importContactsBtn.textContent = "📇 ייבוא מאנשי קשר";
  }
}

importContactsBtn.addEventListener("click", async () => {
  addGuestFeedback.classList.add("hidden");
  const supportsContactPicker = "contacts" in navigator && "ContactsManager" in window;
  if (supportsContactPicker) {
    try {
      const picked = await navigator.contacts.select(["name", "tel"], { multiple: true });
      if (!picked || picked.length === 0) return;
      const mapped = picked.map((entry) => {
        const name = Array.isArray(entry.name) ? (entry.name[0] || "") : String(entry.name || "");
        const tels = Array.isArray(entry.tel) ? entry.tel : [];
        let phone = "";
        for (const t of tels) {
          if (/^9725\d{8}$/.test(formatPhoneForWhatsApp(t))) { phone = t; break; }
        }
        if (!phone && tels.length > 0) phone = tels[0];
        return { fullName: name, phone };
      });
      await importParsedContactsBatch(mapped);
      return;
    } catch (err) {
      if (err?.name === "AbortError") return;
      // Fallback to .vcf file picker if Contact Picker fails on this browser
    }
  }
  vcfFileInput.click();
});

vcfFileInput.addEventListener("change", async () => {
  const files = Array.from(vcfFileInput.files || []);
  vcfFileInput.value = "";
  if (files.length === 0) return;

  const allParsed = [];
  for (const file of files) {
    try {
      const text = await file.text();
      allParsed.push(...parseVCardTextBrowser(text));
    } catch {}
  }
  await importParsedContactsBatch(allParsed);
});

toggleBulkBtn.addEventListener("click", () => {
  bulkImportBox.classList.toggle("hidden");
  if (!bulkImportBox.classList.contains("hidden")) bulkGuestsInput.focus();
});

bulkCancelBtn.addEventListener("click", () => {
  bulkImportBox.classList.add("hidden");
  bulkGuestsInput.value = "";
});

bulkImportBtn.addEventListener("click", async () => {
  addGuestFeedback.classList.add("hidden");
  const rawText = bulkGuestsInput.value.trim();
  if (!rawText) {
    showFeedback(addGuestFeedback, "אנא הדביקו לפחות שורה אחת של שם ומספר טלפון.", true);
    return;
  }

  const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const existingPhones = new Set(allGuests.map((g) => formatPhoneForWhatsApp(g.phone)));
  const toAdd = [];
  let skippedCount = 0;

  for (const line of lines) {
    const phoneMatch = line.match(/(\+?972[\s\-]?\d[\d\s\-]{7,9}|0\d[\d\s\-]{7,9})/);
    if (!phoneMatch) { skippedCount += 1; continue; }
    const phone = phoneMatch[0].trim();
    const name = line.replace(phoneMatch[0], "").replace(/^[\s,\-–—|;:]+|[\s,\-–—|;:]+$/g, "").trim();
    const formatted = formatPhoneForWhatsApp(phone);
    if (name.length < 2 || !isValidIsraeliPhone(phone) || existingPhones.has(formatted)) {
      skippedCount += 1;
      continue;
    }
    existingPhones.add(formatted);
    toAdd.push({ name, phone });
  }

  if (toAdd.length === 0) {
    showFeedback(addGuestFeedback, "לא נמצאו שורות חדשות תקינות לייבוא.", true);
    return;
  }

  bulkImportBtn.disabled = true;
  bulkImportBtn.textContent = `מייבא ${toAdd.length} מוזמנים...`;

  const bulkSide = bulkGuestSideSelect.value || "";
  const bulkCategory = bulkGuestCategorySelect.value === ADD_NEW_CATEGORY_VALUE ? "" : (bulkGuestCategorySelect.value || "");

  try {
    await Promise.all(toAdd.map((item) => createGuestRecord(item.name, item.phone, bulkSide, bulkCategory)));
    bulkGuestsInput.value = "";
    bulkImportBox.classList.add("hidden");
    const skipMsg = skippedCount > 0 ? ` (${skippedCount} דולגו)` : "";
    showFeedback(addGuestFeedback, `נוספו ${toAdd.length} מוזמנים למאגר בהצלחה!${skipMsg}`, false);
  } catch (error) {
    console.error("Bulk import error:", error);
    showFeedback(addGuestFeedback, "אירעה שגיאה בייבוא הרשימה.", true);
  } finally {
    bulkImportBtn.disabled = false;
    bulkImportBtn.textContent = "ייבוא כל הרשימה למאגר";
  }
});

// =========================================================================
// בוט AI להוספת מוזמנים (Firebase AI Logic - Gemini 3.8 Flash)
// =========================================================================

const MAX_AI_FILE_BYTES = 15 * 1024 * 1024;
const MAX_AI_FILES = 6;

function isTextFile(file) {
  const name = (file.name || "").toLowerCase();
  return file.type.startsWith("text/") || name.endsWith(".csv") || name.endsWith(".txt") || name.endsWith(".vcf");
}

function isSupportedAiFile(file) {
  const name = (file.name || "").toLowerCase();
  return file.type.startsWith("image/") || file.type === "application/pdf" || name.endsWith(".pdf") || isTextFile(file);
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("קריאת הקובץ נכשלה"));
    reader.readAsDataURL(file);
  });
}

async function addAiFiles(fileList) {
  aiFeedback.classList.add("hidden");
  for (const file of Array.from(fileList || [])) {
    if (aiAttachedFiles.length >= MAX_AI_FILES) {
      showFeedback(aiFeedback, `ניתן לצרף עד ${MAX_AI_FILES} קבצים בבת אחת.`, true);
      break;
    }
    if (!isSupportedAiFile(file)) {
      showFeedback(aiFeedback, `הקובץ "${file.name}" אינו נתמך.`, true);
      continue;
    }
    if (file.size > MAX_AI_FILE_BYTES) {
      showFeedback(aiFeedback, `הקובץ "${file.name}" גדול מ-15MB.`, true);
      continue;
    }
    let previewDataUrl = "";
    if (file.type.startsWith("image/")) {
      try { previewDataUrl = await readFileAsDataUrl(file); } catch {}
    }
    aiAttachedFiles.push({ id: generateSecureToken().slice(0, 12), file, previewDataUrl });
  }
  renderAiFilesPreview();
}

function renderAiFilesPreview() {
  aiFilesPreview.innerHTML = "";
  const hasFiles = aiAttachedFiles.length > 0;
  aiFilesPreview.classList.toggle("hidden", !hasFiles);
  aiClearBtn.classList.toggle("hidden", !hasFiles && !aiPromptInput.value.trim() && aiExtractedCandidates.length === 0);

  aiAttachedFiles.forEach((item) => {
    const chip = document.createElement("div");
    chip.className = "ai-file-chip";
    if (item.previewDataUrl) {
      const img = document.createElement("img");
      img.className = "ai-file-thumb";
      img.src = item.previewDataUrl;
      img.alt = item.file.name || "צילום מסך";
      chip.appendChild(img);
    }
    const nameSpan = document.createElement("span");
    nameSpan.className = "ai-file-name";
    nameSpan.textContent = item.file.name || "צילום מסך";
    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "ai-file-remove";
    removeBtn.textContent = "×";
    removeBtn.addEventListener("click", () => {
      aiAttachedFiles = aiAttachedFiles.filter((f) => f.id !== item.id);
      renderAiFilesPreview();
    });
    chip.append(nameSpan, removeBtn);
    aiFilesPreview.appendChild(chip);
  });
}

aiDropzone.addEventListener("click", () => aiFileInput.click());
aiDropzone.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); aiFileInput.click(); } });
aiFileInput.addEventListener("change", async () => { await addAiFiles(aiFileInput.files); aiFileInput.value = ""; });
aiDropzone.addEventListener("dragover", (e) => { e.preventDefault(); aiDropzone.classList.add("is-dragover"); });
aiDropzone.addEventListener("dragleave", () => aiDropzone.classList.remove("is-dragover"));
aiDropzone.addEventListener("drop", async (e) => {
  e.preventDefault();
  aiDropzone.classList.remove("is-dragover");
  if (e.dataTransfer?.files?.length) await addAiFiles(e.dataTransfer.files);
});

window.addEventListener("paste", async (event) => {
  if (adminDashboard.classList.contains("hidden") || !currentWeddingId) return;
  const items = event.clipboardData?.items;
  if (!items) return;
  const pastedImages = [];
  for (const item of items) {
    if (item.kind === "file" && item.type.startsWith("image/")) {
      const blob = item.getAsFile();
      if (blob) {
        const ext = (blob.type.split("/")[1] || "png").replace(/[^a-z0-9]/gi, "");
        pastedImages.push(new File([blob], `screenshot-${Date.now()}.${ext}`, { type: blob.type }));
      }
    }
  }
  if (pastedImages.length > 0) {
    switchStudioTab("ai");
    await addAiFiles(pastedImages);
    showFeedback(aiFeedback, 'הודבק צילום מסך! לחץ על "נתח וחלץ מוזמנים".', false);
  }
});

function clearAiWorkspace() {
  aiAttachedFiles = [];
  aiExtractedCandidates = [];
  aiPromptInput.value = "";
  aiFeedback.classList.add("hidden");
  aiResultsPanel.classList.add("hidden");
  renderAiFilesPreview();
}

aiClearBtn.addEventListener("click", clearAiWorkspace);
aiDiscardResultsBtn.addEventListener("click", () => {
  aiExtractedCandidates = [];
  aiResultsPanel.classList.add("hidden");
  renderAiFilesPreview();
});

function normalizeExtractedPhoneDisplay(rawPhone) {
  let local = normalizePhoneDigits(rawPhone);
  if (local.startsWith("00972")) local = "0" + local.slice(5);
  else if (local.startsWith("972")) local = "0" + local.slice(3);
  if (/^05\d{8}$/.test(local)) return `${local.slice(0, 3)}-${local.slice(3)}`;
  if (/^0[23489]\d{7}$/.test(local)) return `${local.slice(0, 2)}-${local.slice(2)}`;
  return String(rawPhone || "").trim();
}

function updateAiConfirmButtonLabel() {
  const count = aiExtractedCandidates.filter((c) => c.selected).length;
  aiAddSelectedBtn.textContent = `✓ הוסף ${count} מוזמנים מסומנים למאגר`;
  aiAddSelectedBtn.disabled = count === 0;
}

function renderAiExtractedResults(summary, warnings) {
  aiBotBubble.textContent = summary || `הבוט זיהה ${aiExtractedCandidates.length} מוזמנים.`;
  if (Array.isArray(warnings) && warnings.length > 0) {
    aiWarningsBox.innerHTML = "";
    const title = document.createElement("strong");
    title.textContent = "הערות מהבוט:";
    const ul = document.createElement("ul");
    warnings.forEach((w) => { const li = document.createElement("li"); li.textContent = w; ul.appendChild(li); });
    aiWarningsBox.append(title, ul);
    aiWarningsBox.classList.remove("hidden");
  } else {
    aiWarningsBox.classList.add("hidden");
  }

  aiExtractedList.innerHTML = "";
  if (aiExtractedCandidates.length === 0) {
    const emptyMsg = document.createElement("p");
    emptyMsg.className = "field-hint";
    emptyMsg.textContent = "לא נמצאו מוזמנים עם שם ומספר טלפון.";
    aiExtractedList.appendChild(emptyMsg);
  } else {
    aiExtractedCandidates.forEach((candidate) => {
      const row = document.createElement("div");
      row.className = candidate.isDuplicate ? "ai-extracted-row is-duplicate" : "ai-extracted-row";

      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = candidate.selected;
      checkbox.addEventListener("change", () => { candidate.selected = checkbox.checked; updateAiConfirmButtonLabel(); });

      const nameInput = document.createElement("input");
      nameInput.type = "text";
      nameInput.className = "form-control";
      nameInput.value = candidate.fullName;
      nameInput.maxLength = 100;
      nameInput.addEventListener("input", () => { candidate.fullName = nameInput.value.trim(); });

      const phoneInput = document.createElement("input");
      phoneInput.type = "tel";
      phoneInput.className = "form-control ai-phone-field";
      phoneInput.dir = "ltr";
      phoneInput.value = candidate.phone;
      phoneInput.maxLength = 20;

      const statusBadge = document.createElement("span");
      const refreshRowBadge = () => {
        const validPhone = isValidIsraeliPhone(candidate.phone);
        const isDup = allGuests.some((g) => formatPhoneForWhatsApp(g.phone) === formatPhoneForWhatsApp(candidate.phone));
        candidate.isDuplicate = isDup;
        row.classList.toggle("is-duplicate", isDup);
        if (isDup) { statusBadge.className = "ai-row-status status-badge status-pending"; statusBadge.textContent = "כבר במאגר"; }
        else if (!validPhone) { statusBadge.className = "ai-row-status status-badge status-declined"; statusBadge.textContent = "בדוק מספר"; }
        else { statusBadge.className = "ai-row-status status-badge status-attending"; statusBadge.textContent = "מוכן להוספה"; }
      };
      phoneInput.addEventListener("input", () => { candidate.phone = phoneInput.value.trim(); refreshRowBadge(); });
      refreshRowBadge();

      row.append(checkbox, nameInput, phoneInput, statusBadge);
      aiExtractedList.appendChild(row);
    });
  }

  updateAiConfirmButtonLabel();
  aiResultsPanel.classList.remove("hidden");
  aiClearBtn.classList.remove("hidden");
}

aiAnalyzeBtn.addEventListener("click", async () => {
  aiFeedback.classList.add("hidden");
  const userPrompt = aiPromptInput.value.trim();
  if (aiAttachedFiles.length === 0 && !userPrompt) {
    showFeedback(aiFeedback, "אנא העלו לפחות קובץ/צילום מסך אחד או כתבו טקסט לניתוח.", true);
    return;
  }

  aiAnalyzeBtn.disabled = true;
  aiAnalyzeBtnText.textContent = "הבוט מנתח את הקבצים...";
  aiAnalyzeSpinner.classList.remove("hidden");

  try {
    const parts = [{
      text:
        "אתה עוזר חכם לניהול רשימת מוזמנים לחתונה בישראל. חלץ את כל האנשים (שם מלא ומספר טלפון) מהקבצים, צילומי המסך או הטקסט. " +
        "המר מספרי טלפון ישראליים לפורמט נקי (050-1234567). נקה אימוג׳ים מהשמות, אל תמציא מספרים, וציין ב-warnings שמות בלי טלפון."
    }];
    if (userPrompt) parts.push({ text: `הוראות או טקסט מהמשתמש:\n${userPrompt}` });

    for (const item of aiAttachedFiles) {
      if (isTextFile(item.file)) {
        parts.push({ text: `תוכן הקובץ "${item.file.name}":\n${(await item.file.text()).slice(0, 60000)}` });
      } else {
        const dataUrl = item.previewDataUrl || (await readFileAsDataUrl(item.file));
        parts.push({
          inlineData: {
            data: dataUrl.split(",")[1],
            mimeType: item.file.type || (item.file.name.toLowerCase().endsWith(".pdf") ? "application/pdf" : "image/png")
          }
        });
      }
    }

    const result = await generateGuestExtractionWithFallback(parts);
    const parsed = JSON.parse(result.response.text());
    const existingPhones = new Set(allGuests.map((g) => formatPhoneForWhatsApp(g.phone)));
    const seenInBatch = new Set();

    const defaultAiSide = aiDefaultSideSelect.value || "";
    const defaultAiCategory = aiDefaultCategorySelect.value === ADD_NEW_CATEGORY_VALUE ? "" : (aiDefaultCategorySelect.value || "");
    aiExtractedCandidates = [];
    for (const entry of parsed.guests || []) {
      const cleanName = String(entry.fullName || "").trim();
      const cleanPhone = normalizeExtractedPhoneDisplay(entry.phone || "");
      if (!cleanName && !cleanPhone) continue;
      const norm = formatPhoneForWhatsApp(cleanPhone);
      if (norm && seenInBatch.has(norm)) continue;
      if (norm) seenInBatch.add(norm);
      const isDuplicate = Boolean(norm && existingPhones.has(norm));
      aiExtractedCandidates.push({
        fullName: cleanName,
        phone: cleanPhone,
        side: defaultAiSide,
        category: defaultAiCategory,
        isDuplicate,
        selected: cleanName.length >= 2 && isValidIsraeliPhone(cleanPhone) && !isDuplicate
      });
    }
    renderAiExtractedResults(parsed.summary, parsed.warnings || []);
  } catch (error) {
    console.error("AI extraction error:", error);
    showFeedback(aiFeedback, `אירעה שגיאה בניתוח הקבצים: ${error.message || "נסו שוב."}`, true);
  } finally {
    aiAnalyzeBtn.disabled = false;
    aiAnalyzeBtnText.textContent = "✨ נתח וחלץ מוזמנים";
    aiAnalyzeSpinner.classList.add("hidden");
  }
});

aiAddSelectedBtn.addEventListener("click", async () => {
  aiFeedback.classList.add("hidden");
  const existingPhones = new Set(allGuests.map((g) => formatPhoneForWhatsApp(g.phone)));
  const toCreate = [];
  let skipped = 0;

  for (const c of aiExtractedCandidates) {
    if (!c.selected) continue;
    const name = c.fullName.trim();
    const phone = c.phone.trim();
    const norm = formatPhoneForWhatsApp(phone);
    if (name.length < 2 || !isValidIsraeliPhone(phone) || existingPhones.has(norm)) { skipped += 1; continue; }
    existingPhones.add(norm);
    toCreate.push({ name, phone, side: c.side || "", category: c.category || "" });
  }

  if (toCreate.length === 0) {
    showFeedback(aiFeedback, "לא נבחרו מוזמנים חדשים תקינים להוספה.", true);
    return;
  }

  aiAddSelectedBtn.disabled = true;
  aiAddSelectedBtn.textContent = `מוסיף ${toCreate.length} מוזמנים...`;

  try {
    await Promise.all(toCreate.map((item) => createGuestRecord(item.name, item.phone, item.side, item.category)));
    const skippedNote = skipped > 0 ? ` (${skipped} דולגו)` : "";
    clearAiWorkspace();
    showFeedback(aiFeedback, `מעולה! הבוט הוסיף ${toCreate.length} מוזמנים למאגר בהצלחה${skippedNote}!`, false);
  } catch (error) {
    console.error("AI batch save error:", error);
    showFeedback(aiFeedback, "אירעה שגיאה בשמירת המוזמנים.", true);
    updateAiConfirmButtonLabel();
  }
});

// =========================================================================
// תבנית הודעה, תמונה מצורפת ושליחה אוטומטית
// =========================================================================

function updateTemplatePreview() {
  const sampleGuest = allGuests[0] || {
    id: "example",
    inviteToken: "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4",
    fullName: "גיא כהן"
  };
  templatePreviewText.textContent = buildPersonalizedMessage(sampleGuest);

  const showImg = Boolean(savedInviteMedia?.base64 && waIncludeImageCheckbox.checked);
  if (showImg) {
    templatePreviewImg.src = `data:${savedInviteMedia.mimeType || "image/jpeg"};base64,${savedInviteMedia.base64}`;
    templatePreviewImg.classList.remove("hidden");
  } else {
    templatePreviewImg.classList.add("hidden");
  }
}

function refreshAllWhatsAppLinks() {
  guestsTbody.querySelectorAll("a[data-guest-id]").forEach((link) => {
    const guest = allGuests.find((g) => g.id === link.dataset.guestId);
    if (guest) link.href = buildWhatsAppUrl(guest);
  });
}

templateTextarea.addEventListener("input", () => {
  updateTemplatePreview();
  refreshAllWhatsAppLinks();
});

saveTemplateBtn.addEventListener("click", async () => {
  if (!currentWeddingId) return;
  templateFeedback.classList.add("hidden");
  saveTemplateBtn.disabled = true;
  try {
    await updateDoc(doc(db, "weddings", currentWeddingId), {
      whatsappTemplate: templateTextarea.value,
      updatedAt: serverTimestamp()
    });
    showFeedback(templateFeedback, "תבנית ההודעה נשמרה עבור חתונה זו!", false);
  } catch (err) {
    console.error("Save template error:", err);
    showFeedback(templateFeedback, "שגיאה בשמירת התבנית.", true);
  } finally {
    saveTemplateBtn.disabled = false;
  }
});

resetTemplateBtn.addEventListener("click", () => {
  templateTextarea.value = DEFAULT_WHATSAPP_TEMPLATE;
  updateTemplatePreview();
  refreshAllWhatsAppLinks();
});

function renderInviteMediaUI() {
  const hasMedia = Boolean(savedInviteMedia?.base64);
  waUploadImageBtn.textContent = hasMedia ? "🖼️ החלף תמונה" : "🖼️ העלה תמונה";
  waRemoveImageBtn.classList.toggle("hidden", !hasMedia);
  waIncludeImageWrap.classList.toggle("hidden", !hasMedia);
  if (hasMedia) waImageFilename.textContent = savedInviteMedia.fileName || "invitation.jpg";
  updateTemplatePreview();
}

function compressImageForWhatsApp(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("לא ניתן לקרוא את קובץ התמונה"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("קובץ התמונה אינו תקין"));
      img.onload = () => {
        const maxDim = 1200;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) { height = Math.round((height * maxDim) / width); width = maxDim; }
          else { width = Math.round((width * maxDim) / height); height = maxDim; }
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        let quality = 0.85;
        let base64 = canvas.toDataURL("image/jpeg", quality).split(",")[1];
        while (base64.length > 720000 && quality > 0.45) {
          quality -= 0.1;
          base64 = canvas.toDataURL("image/jpeg", quality).split(",")[1];
        }
        if (base64.length > 780000) { reject(new Error("התמונה גדולה מדי גם לאחר דחיסה.")); return; }
        const baseName = (file.name || "invitation").replace(/\.[^.]+$/, "").slice(0, 80);
        resolve({ mimeType: "image/jpeg", base64, fileName: `${baseName}.jpg` });
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

waUploadImageBtn.addEventListener("click", () => waImageInput.click());
waImageInput.addEventListener("change", async () => {
  if (!currentWeddingId) return;
  waMediaFeedback.classList.add("hidden");
  const file = waImageInput.files?.[0];
  waImageInput.value = "";
  if (!file) return;
  if (!file.type.startsWith("image/")) { showFeedback(waMediaFeedback, "אנא בחרו קובץ תמונה בלבד.", true); return; }

  waUploadImageBtn.disabled = true;
  waUploadImageBtn.textContent = "מעלה ושומר...";
  try {
    const compressed = await compressImageForWhatsApp(file);
    await setDoc(doc(db, "weddings", currentWeddingId, "media", "inviteImage"), {
      mimeType: compressed.mimeType,
      base64: compressed.base64,
      fileName: compressed.fileName,
      updatedAt: serverTimestamp()
    });
    waIncludeImageCheckbox.checked = true;
    showFeedback(waMediaFeedback, "התמונה נשמרה עבור חתונה זו!", false);
  } catch (err) {
    console.error("Save media error:", err);
    showFeedback(waMediaFeedback, err.message || "שגיאה בשמירת התמונה.", true);
  } finally {
    waUploadImageBtn.disabled = false;
    renderInviteMediaUI();
  }
});

waRemoveImageBtn.addEventListener("click", async () => {
  if (!currentWeddingId || !window.confirm("להסיר את התמונה המצורפת מחתונה זו?")) return;
  waRemoveImageBtn.disabled = true;
  try {
    await deleteDoc(doc(db, "weddings", currentWeddingId, "media", "inviteImage"));
    showFeedback(waMediaFeedback, "התמונה הוסרה.", false);
  } catch (err) {
    showFeedback(waMediaFeedback, "שגיאה בהסרת התמונה.", true);
  } finally {
    waRemoveImageBtn.disabled = false;
  }
});

waIncludeImageCheckbox.addEventListener("change", updateTemplatePreview);

async function markInvitationSent(guestId) {
  if (!currentWeddingId) return;
  try {
    await updateDoc(doc(db, "weddings", currentWeddingId, "guests", guestId), {
      invitationSent: true,
      invitedAt: serverTimestamp()
    });
  } catch {}
}

// Batch Fallback Modal
function openBatchModal(guestsList) {
  if (!guestsList.length) return;
  batchQueue = [...guestsList];
  batchIndex = 0;
  batchSentCount = 0;
  batchActiveView.classList.remove("hidden");
  batchDoneView.classList.add("hidden");
  renderCurrentBatchStep();
  batchSheet.open();
}

function renderCurrentBatchStep() {
  if (batchIndex >= batchQueue.length) {
    batchActiveView.classList.add("hidden");
    batchDoneView.classList.remove("hidden");
    batchDoneSummary.textContent = `נפתחו הודעות וואטסאפ ל-${batchSentCount} מתוך ${batchQueue.length} מוזמנים.`;
    return;
  }
  const guest = batchQueue[batchIndex];
  const total = batchQueue.length;
  batchCounterText.textContent = `מוזמן ${batchIndex + 1} מתוך ${total}`;
  batchProgressFill.style.width = `${Math.round((batchIndex / total) * 100)}%`;
  batchGuestName.textContent = guest.fullName;
  batchGuestPhone.textContent = guest.phone;
  batchMessagePreview.textContent = buildPersonalizedMessage(guest);
  batchSendLink.href = buildWhatsAppUrl(guest);
}

batchSendLink.addEventListener("click", () => {
  const guest = batchQueue[batchIndex];
  if (!guest) return;
  batchSendLink.href = buildWhatsAppUrl(guest);
  markInvitationSent(guest.id);
  batchSentCount += 1;
  batchIndex += 1;
  setTimeout(renderCurrentBatchStep, 150);
});
batchSkipBtn.addEventListener("click", () => { batchIndex += 1; renderCurrentBatchStep(); });
[batchCloseBtn, batchStopBtn, batchDoneCloseBtn].forEach((b) => b.addEventListener("click", () => batchSheet.close()));
batchModal.addEventListener("click", (e) => { if (e.target === batchModal) batchSheet.close(); });

// Per-Wedding Private WhatsApp Status & QR Control
function isEngineOnline() {
  if (!engineStatusDoc) return false;
  const lastBeat = Number(engineStatusDoc.lastHeartbeatMs) || 0;
  return Date.now() - lastBeat < 45000 && engineStatusDoc.status === "ready";
}

function isAutoSenderOnline() {
  if (!isEngineOnline() || !weddingWaDoc) return false;
  const status = weddingWaDoc.status;
  const lastBeat = Number(weddingWaDoc.lastHeartbeatMs) || 0;
  return Date.now() - lastBeat < 45000 && (status === "ready" || status === "sending");
}

function renderSenderStatus() {
  const engineUp = isEngineOnline();
  const waStatus = weddingWaDoc?.status || "offline";
  const waFresh = Date.now() - (Number(weddingWaDoc?.lastHeartbeatMs) || 0) < 45000;
  const isConnected = engineUp && waFresh && (waStatus === "ready" || waStatus === "sending");
  const isWaitingQr = engineUp && waFresh && waStatus === "qr";
  const isConnecting = engineUp && (weddingWaDoc?.command === "connect" || (waFresh && waStatus === "connecting"));

  waConnectBtn.classList.add("hidden");
  waDisconnectBtn.classList.add("hidden");
  qrScanBox.classList.add("hidden");

  if (!engineUp) {
    senderDot.className = "sender-dot offline";
    senderStatusText.textContent = "שרת שליחת הוואטסאפ כבוי כרגע";
    senderStatusHint.innerHTML = isSuperAdminUser
      ? 'הפעל את <span class="code-chip">start-sender.bat</span> במחשב כדי לאפשר לכל חתונה לחבר את הוואטסאפ שלה.'
      : "שרת השליחה אינו פעיל כרגע — ניתן להשתמש בשליחה הידנית או להמתין שמנהל המערכת יפעיל אותו.";
    waTabDot.classList.add("hidden");
    return;
  }

  if (isConnected) {
    senderDot.className = "sender-dot online";
    const phoneLabel = weddingWaDoc.connectedPhone ? ` (${weddingWaDoc.connectedPhone})` : "";
    senderStatusText.textContent =
      waStatus === "sending"
        ? `הוואטסאפ של חתונה זו מחובר ושולח עכשיו${phoneLabel}`
        : `הוואטסאפ הפרטי של חתונה זו מחובר ומוכן${phoneLabel}`;
    senderStatusHint.textContent = "ההודעות של חתונה זו נשלחות ישירות מהמספר הזה!";
    waDisconnectBtn.classList.remove("hidden");
    waTabDot.classList.remove("hidden");
  } else if (isWaitingQr) {
    senderDot.className = "sender-dot qr";
    senderStatusText.textContent = "ממתין לסריקת קוד ה-QR הפרטי של חתונה זו";
    senderStatusHint.textContent = "סרוק את קוד ה-QR למטה מהוואטסאפ של החתן/הכלה.";
    waDisconnectBtn.classList.remove("hidden");
    waTabDot.classList.remove("hidden");
    if (weddingWaDoc?.qrDataUrl) {
      qrScanImg.src = weddingWaDoc.qrDataUrl;
      qrScanBox.classList.remove("hidden");
    }
  } else if (isConnecting) {
    senderDot.className = "sender-dot qr";
    senderStatusText.textContent = "מאתחל חיבור וואטסאפ פרטי לחתונה זו...";
    senderStatusHint.textContent = "מייצר קוד QR ייחודי עבורכם, אנא המתינו מספר שניות...";
    waTabDot.classList.remove("hidden");
  } else {
    senderDot.className = "sender-dot offline";
    senderStatusText.textContent = "עדיין לא חובר וואטסאפ לחתונה זו";
    senderStatusHint.textContent =
      weddingWaDoc?.lastError
        ? `הודעה אחרונה: ${weddingWaDoc.lastError}`
        : "לחצו על הכפתור כדי לקבל קוד QR ולחבר את הוואטסאפ הפרטי שלכם.";
    waConnectBtn.classList.remove("hidden");
    waTabDot.classList.add("hidden");
  }
}

waConnectBtn.addEventListener("click", async () => {
  if (!currentWeddingId) return;
  waConnectBtn.disabled = true;
  try {
    await setDoc(
      doc(db, "weddings", currentWeddingId, "whatsapp", "state"),
      {
        command: "connect",
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
  } catch (err) {
    console.error("Connect WA error:", err);
    alert(`שגיאה בבקשת חיבור הוואטסאפ (${err?.code || err?.message || "unknown"}). נסה לרענן את הדף (Ctrl+Shift+R).`);
  } finally {
    waConnectBtn.disabled = false;
  }
});

waDisconnectBtn.addEventListener("click", async () => {
  if (!currentWeddingId) return;
  if (!window.confirm("לנתק את הוואטסאפ המחובר לחתונה זו?")) return;
  waDisconnectBtn.disabled = true;
  try {
    await setDoc(
      doc(db, "weddings", currentWeddingId, "whatsapp", "state"),
      {
        command: "disconnect",
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
  } catch (err) {
    console.error("Disconnect WA error:", err);
    alert("שגיאה בניתוק הוואטסאפ.");
  } finally {
    waDisconnectBtn.disabled = false;
  }
});

function renderActiveJob(job) {
  activeJob = job;
  if (!job) { autoSendProgressBox.classList.add("hidden"); return; }

  const total = Number(job.total) || 0;
  const sent = Number(job.sent) || 0;
  const failed = Number(job.failed) || 0;
  const processed = sent + failed;
  const pct = total > 0 ? Math.min(100, Math.round((processed / total) * 100)) : 0;
  const isRunning = job.status === "queued" || job.status === "running";

  autoSendProgressBox.classList.remove("hidden");
  autoSendBarFill.style.width = `${pct}%`;
  cancelAutoSendBtn.classList.toggle("hidden", !isRunning);

  if (job.status === "queued") autoSendTitle.textContent = `ממתין לתחילת שליחה אוטומטית (${total} מוזמנים)...`;
  else if (job.status === "running") autoSendTitle.textContent = `שולח אוטומטית (${processed}/${total})${job.currentGuestName ? ` — כרגע: ${job.currentGuestName}` : ""}`;
  else if (job.status === "completed") autoSendTitle.textContent = `השליחה האוטומטית הסתיימה! (${sent} נשלחו בהצלחה)`;
  else if (job.status === "cancelled") autoSendTitle.textContent = `השליחה נעצרה (${sent} נשלחו)`;
  else autoSendTitle.textContent = "השליחה הופסקה עקב שגיאה";

  autoSendStats.textContent = `נשלחו בהצלחה: ${sent}  |  נכשלו: ${failed}  |  סה״כ בסבב: ${total}`;

  const jobErrors = Array.isArray(job.errors) ? job.errors : [];
  if (jobErrors.length > 0) {
    autoSendErrors.innerHTML = "";
    const h = document.createElement("strong");
    h.textContent = `מספרים שלא ניתן היה לשלוח אליהם (${jobErrors.length}):`;
    const ul = document.createElement("ul");
    jobErrors.forEach((e) => { const li = document.createElement("li"); li.textContent = `${e.name || "מוזמן"} (${e.phone || "-"}): ${e.reason || "שגיאה"}`; ul.appendChild(li); });
    autoSendErrors.append(h, ul);
    autoSendErrors.classList.remove("hidden");
  } else {
    autoSendErrors.classList.add("hidden");
  }
}

async function startAutoSendJob(targetGuests, mode) {
  if (!targetGuests.length || !currentWeddingId) return;
  if (activeJob && (activeJob.status === "queued" || activeJob.status === "running")) {
    alert("כבר יש משימת שליחה אוטומטית פעילה לחתונה זו.");
    return;
  }

  if (!isAutoSenderOnline()) {
    const useManual = window.confirm(
      "שולח הוואטסאפ האוטומטי לא פועל כרגע.\nרוצה לפתוח את אשף השליחה הידנית אחד-אחד במקום?"
    );
    if (useManual) openBatchModal(targetGuests);
    return;
  }

  const willIncludeImage = Boolean(savedInviteMedia?.base64 && waIncludeImageCheckbox.checked);
  const modeLabels = {
    unsent: "לכל מי שטרם נשלחה אליו הודעה",
    all: "לכל המוזמנים בחתונה זו",
    pending: "לכל מי שטרם אישר הגעה",
    attending: "לכל מי שאישר הגעה"
  };
  const confirmed = window.confirm(
    `לשלוח עכשיו אוטומטית בוואטסאפ ${modeLabels[mode]}${willIncludeImage ? " (כולל התמונה המצורפת 🖼️)" : ""} (${targetGuests.length} מוזמנים)?`
  );
  if (!confirmed) return;

  try {
    await addDoc(collection(db, "weddings", currentWeddingId, "sendJobs"), {
      mode,
      template: templateTextarea.value || DEFAULT_WHATSAPP_TEMPLATE,
      baseUrl: getSiteBaseUrl(),
      guestIds: targetGuests.map((g) => g.id),
      includeImage: willIncludeImage,
      status: "queued",
      total: targetGuests.length,
      sent: 0,
      failed: 0,
      currentGuestName: "",
      errors: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  } catch (err) {
    console.error("Error creating sendJob:", err);
    alert("אירעה שגיאה ביצירת משימת השליחה.");
  }
}

cancelAutoSendBtn.addEventListener("click", async () => {
  if (!activeJob?.id || !currentWeddingId) return;
  cancelAutoSendBtn.disabled = true;
  try {
    await updateDoc(doc(db, "weddings", currentWeddingId, "sendJobs", activeJob.id), {
      status: "cancelled",
      updatedAt: serverTimestamp()
    });
  } finally {
    cancelAutoSendBtn.disabled = false;
  }
});

sendAllUnsentBtn.addEventListener("click", () => startAutoSendJob(allGuests.filter((g) => !g.invitationSent), "unsent"));
sendEveryoneBtn.addEventListener("click", () => startAutoSendJob([...allGuests], "all"));
sendAllPendingBtn.addEventListener("click", () => startAutoSendJob(allGuests.filter((g) => (g.status || "pending") === "pending"), "pending"));
sendAllAttendingBtn.addEventListener("click", () => startAutoSendJob(allGuests.filter((g) => g.status === "attending"), "attending"));

// =========================================================================
// סטטיסטיקות, טבלה ועריכת מוזמן
// =========================================================================

function renderSummaryCards(guests) {
  let totalAdults = 0, totalChildren = 0, attendingCount = 0, declinedCount = 0, pendingCount = 0, unsentCount = 0;
  const dietaryCategories = ["צמחוני", "טבעוני", "ללא גלוטן", "אחר", "ללא הגבלה"];
  const dietaryCounts = Object.fromEntries(dietaryCategories.map((c) => [c, 0]));

  guests.forEach((g) => {
    const status = g.status || "pending";
    if (!g.invitationSent) unsentCount += 1;
    if (status === "attending") {
      attendingCount += 1;
      totalAdults += Number(g.adultsCount) || 0;
      totalChildren += Number(g.childrenCount) || 0;
      const d = g.dietary || "ללא הגבלה";
      dietaryCounts[Object.prototype.hasOwnProperty.call(dietaryCounts, d) ? d : "אחר"] += 1;
    } else if (status === "declined") declinedCount += 1;
    else pendingCount += 1;
  });

  statTotalHeadcount.textContent = (totalAdults + totalChildren).toLocaleString("he-IL");
  statAdultsChildren.textContent = `מבוגרים: ${totalAdults.toLocaleString("he-IL")} | ילדים: ${totalChildren.toLocaleString("he-IL")}`;
  statTotalInvited.textContent = guests.length.toLocaleString("he-IL");
  statAttendingCount.textContent = attendingCount.toLocaleString("he-IL");
  statDeclinedCount.textContent = declinedCount.toLocaleString("he-IL");
  statPendingCount.textContent = pendingCount.toLocaleString("he-IL");

  sendAllUnsentBtn.textContent = `שלח למי שטרם נשלח אליו (${unsentCount})`;
  sendAllUnsentBtn.disabled = unsentCount === 0;
  sendEveryoneBtn.textContent = `שלח לכולם (${guests.length})`;
  sendEveryoneBtn.disabled = guests.length === 0;
  sendAllPendingBtn.textContent = `שלח למי שטרם אישר הגעה (${pendingCount})`;
  sendAllPendingBtn.disabled = pendingCount === 0;
  sendAllAttendingBtn.textContent = `שלח למי שכן אישר הגעה (${attendingCount})`;
  sendAllAttendingBtn.disabled = attendingCount === 0;

  statDietaryBreakdown.innerHTML = "";
  dietaryCategories.forEach((cat) => {
    const pill = document.createElement("span");
    pill.className = "dietary-pill";
    const strong = document.createElement("strong");
    strong.textContent = dietaryCounts[cat].toLocaleString("he-IL");
    pill.append(document.createTextNode(`${cat}: `), strong);
    statDietaryBreakdown.appendChild(pill);
  });
}

function getFilteredGuests() {
  const q = searchInput.value.trim().toLowerCase();
  const st = statusFilter.value;
  const dt = dietaryFilter.value;
  const cat = categoryFilter.value;
  const sortMode = sortSelect.value || "newest";

  const filtered = allGuests.filter((g) => {
    const status = g.status || "pending";
    if (activeSideFilter === "unassigned") {
      if (g.side) return false;
    } else if (activeSideFilter) {
      if (g.side !== activeSideFilter) return false;
    }

    if (cat === "__NONE__") {
      if (g.category) return false;
    } else if (cat) {
      if (g.category !== cat) return false;
    }

    if (st === "unsent") { if (g.invitationSent) return false; }
    else if (st && status !== st) return false;
    if (dt && (status !== "attending" || (g.dietary || "ללא הגבלה") !== dt)) return false;
    if (!q) return true;
    return [g.fullName, g.phone, getSideLabel(g.side), g.category, g.dietary, g.notes]
      .join(" ")
      .toLowerCase()
      .includes(q);
  });

  if (sortMode === "newest") return filtered;

  const sideOrder = { groom: 0, bride: 1, shared: 2, "": 3 };
  const statusOrder = { attending: 0, pending: 1, declined: 2 };

  return [...filtered].sort((a, b) => {
    if (sortMode === "category") {
      const sDiff = (sideOrder[a.side || ""] ?? 3) - (sideOrder[b.side || ""] ?? 3);
      if (sDiff !== 0) return sDiff;
      const catA = a.category || "\uFFFF";
      const catB = b.category || "\uFFFF";
      const cDiff = catA.localeCompare(catB, "he");
      if (cDiff !== 0) return cDiff;
      return (a.fullName || "").localeCompare(b.fullName || "", "he");
    }
    if (sortMode === "name") {
      return (a.fullName || "").localeCompare(b.fullName || "", "he");
    }
    if (sortMode === "status") {
      const stDiff = (statusOrder[a.status || "pending"] ?? 1) - (statusOrder[b.status || "pending"] ?? 1);
      if (stDiff !== 0) return stDiff;
      return (a.fullName || "").localeCompare(b.fullName || "", "he");
    }
    if (sortMode === "headcount") {
      const hA = a.status === "attending" ? (Number(a.adultsCount) || 0) + (Number(a.childrenCount) || 0) : -1;
      const hB = b.status === "attending" ? (Number(b.adultsCount) || 0) + (Number(b.childrenCount) || 0) : -1;
      if (hB !== hA) return hB - hA;
      return (a.fullName || "").localeCompare(b.fullName || "", "he");
    }
    return 0;
  });
}

function createWhatsAppIconSvg() {
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("width", "15"); svg.setAttribute("height", "15");
  svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("fill", "currentColor");
  const path = document.createElementNS(svgNS, "path");
  path.setAttribute("d", "M20.52 3.48A11.86 11.86 0 0 0 12.06 0C5.49 0 .14 5.35.14 11.92c0 2.1.55 4.15 1.59 5.96L0 24l6.29-1.65a11.88 11.88 0 0 0 5.77 1.47h.01c6.57 0 11.92-5.35 11.92-11.92 0-3.18-1.24-6.17-3.47-8.42z");
  svg.appendChild(path);
  return svg;
}

function renderGuestsTable() {
  const filtered = getFilteredGuests();
  visibleCountEl.textContent = filtered.length.toLocaleString("he-IL");
  guestsTbody.innerHTML = "";

  if (filtered.length === 0) {
    emptyState.classList.remove("hidden");
    emptyStateText.textContent = allGuests.length === 0 ? "המאגר ריק כרגע. הוסף מוזמנים למעלה כדי להתחיל!" : "לא נמצאו מוזמנים התואמים לחיפוש.";
    return;
  }
  emptyState.classList.add("hidden");

  const fragment = document.createDocumentFragment();
  filtered.forEach((guest) => {
    const status = guest.status || "pending";
    const tr = document.createElement("tr");

    const tdName = document.createElement("td");
    tdName.dataset.label = "שם מלא וסטטוס";
    const nameWrap = document.createElement("div");
    const nameSpan = document.createElement("span");
    nameSpan.className = "guest-name";
    nameSpan.textContent = guest.fullName || "ללא שם";
    nameWrap.appendChild(nameSpan);

    const badge = document.createElement("span");
    if (status === "attending") { badge.className = "status-badge status-attending"; badge.textContent = "מגיע/ה"; }
    else if (status === "declined") { badge.className = "status-badge status-declined"; badge.textContent = "לא מגיע/ה"; }
    else { badge.className = "status-badge status-pending"; badge.textContent = "טרם ענה"; }
    nameWrap.appendChild(badge);

    if (guest.invitationSent) {
      const sentTag = document.createElement("span");
      sentTag.className = "sent-tag";
      sentTag.textContent = " • נשלחה הזמנה ✓";
      nameWrap.appendChild(sentTag);
    }
    if (guest.lastSendError) {
      const errTag = document.createElement("span");
      errTag.className = "guest-error-tag";
      errTag.textContent = `⚠ ${guest.lastSendError}`;
      nameWrap.appendChild(errTag);
    }
    tdName.appendChild(nameWrap);

    const tdCategory = document.createElement("td");
    tdCategory.dataset.label = "צד וקטגוריה";
    if (guest.side || guest.category) {
      const catWrap = document.createElement("div");
      catWrap.className = "guest-cat-wrap";
      if (guest.side) {
        const sideBadge = document.createElement("span");
        sideBadge.className = `side-badge side-badge-${guest.side}`;
        sideBadge.textContent = getSideLabel(guest.side);
        catWrap.appendChild(sideBadge);
      }
      if (guest.category) {
        const catTag = document.createElement("span");
        catTag.className = "category-sub-tag";
        catTag.textContent = guest.category;
        catWrap.appendChild(catTag);
      }
      tdCategory.appendChild(catWrap);
    } else {
      const mutedCat = document.createElement("span");
      mutedCat.className = "guests-count-muted";
      mutedCat.textContent = "—";
      tdCategory.appendChild(mutedCat);
    }

    const tdPhone = document.createElement("td");
    tdPhone.dataset.label = "טלפון";
    const phoneSpan = document.createElement("span");
    phoneSpan.className = "guest-phone";
    phoneSpan.textContent = guest.phone || "-";
    tdPhone.appendChild(phoneSpan);

    const tdCounts = document.createElement("td");
    tdCounts.dataset.label = "מבוגרים / ילדים";
    if (status === "attending") {
      const a = Number(guest.adultsCount) || 0, c = Number(guest.childrenCount) || 0;
      const detail = document.createElement("span");
      detail.className = "guests-count-detail";
      detail.textContent = `${a === 1 ? "מבוגר 1" : `${a} מבוגרים`}${c > 0 ? (c === 1 ? " + ילד 1" : ` + ${c} ילדים`) : ""}`;
      tdCounts.appendChild(detail);
    } else {
      const m = document.createElement("span"); m.className = "guests-count-muted"; m.textContent = "—"; tdCounts.appendChild(m);
    }

    const tdDietary = document.createElement("td");
    tdDietary.dataset.label = "תזונה / הערות";
    if (status === "attending") {
      const dw = document.createElement("div");
      const dv = guest.dietary || "ללא הגבלה";
      const dt = document.createElement("span");
      dt.className = dv !== "ללא הגבלה" ? "dietary-tag special" : "dietary-tag";
      dt.textContent = dv;
      dw.appendChild(dt);
      if (guest.notes) { const ns = document.createElement("span"); ns.className = "guest-notes"; ns.textContent = guest.notes; dw.appendChild(ns); }
      tdDietary.appendChild(dw);
    } else {
      const m = document.createElement("span"); m.className = "guests-count-muted"; m.textContent = "—"; tdDietary.appendChild(m);
    }

    const tdActions = document.createElement("td");
    tdActions.dataset.label = "פעולות";
    const actionsDiv = document.createElement("div");
    actionsDiv.className = "row-actions";

    const waLink = document.createElement("a");
    waLink.className = guest.invitationSent ? "btn btn-sm btn-whatsapp is-sent" : "btn btn-sm btn-whatsapp";
    waLink.href = buildWhatsAppUrl(guest);
    waLink.target = "_blank";
    waLink.rel = "noopener noreferrer";
    waLink.dataset.guestId = guest.id;
    const waLbl = document.createElement("span");
    waLbl.textContent = guest.invitationSent ? "שלח שוב" : "שלח וואטסאפ";
    waLink.append(createWhatsAppIconSvg(), waLbl);
    waLink.addEventListener("click", () => { waLink.href = buildWhatsAppUrl(guest); markInvitationSent(guest.id); });

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "btn btn-sm btn-secondary";
    editBtn.textContent = "ערוך";
    editBtn.addEventListener("click", () => openEditGuestModal(guest));

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "btn btn-sm btn-secondary";
    copyBtn.textContent = "העתק לינק";
    copyBtn.addEventListener("click", async () => {
      const link = getPersonalInviteLink(guest);
      try { await navigator.clipboard.writeText(link); copyBtn.textContent = "הועתק ✓"; setTimeout(() => { copyBtn.textContent = "העתק לינק"; }, 1800); }
      catch { window.prompt("העתיקו את הקישור האישי:", link); }
    });

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "btn btn-sm btn-danger-outline";
    deleteBtn.textContent = "מחק";
    deleteBtn.addEventListener("click", () => handleDeleteGuest(guest, deleteBtn));

    actionsDiv.append(waLink, editBtn, copyBtn, deleteBtn);
    tdActions.appendChild(actionsDiv);

    tr.append(tdName, tdCategory, tdPhone, tdCounts, tdDietary, tdActions);
    fragment.appendChild(tr);
  });
  guestsTbody.appendChild(fragment);
}

function openEditGuestModal(guest) {
  editingGuest = guest;
  editGuestNameInput.value = guest.fullName || "";
  editGuestPhoneInput.value = guest.phone || "";
  editGuestSideSelect.value = guest.side || "";
  populateCategorySelect(editGuestCategorySelect, guest.side || "", guest.category || "", true);
  editGuestError.classList.add("hidden");
  editGuestSaveBtn.disabled = false;
  editGuestSaveBtn.textContent = "שמור שינויים";
  editGuestSheet.open();
  editGuestNameInput.focus();
  editGuestNameInput.select();
}

function closeEditGuestModal() {
  editGuestSheet.close();
}

editGuestCloseBtn.addEventListener("click", closeEditGuestModal);
editGuestCancelBtn.addEventListener("click", closeEditGuestModal);
editGuestModal.addEventListener("click", (e) => { if (e.target === editGuestModal) closeEditGuestModal(); });

editGuestForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!editingGuest || !currentWeddingId) return;
  editGuestError.classList.add("hidden");

  const fullName = editGuestNameInput.value.trim();
  const phone = editGuestPhoneInput.value.trim();
  if (fullName.length < 2) { editGuestError.textContent = "אנא הזינו שם מלא."; editGuestError.classList.remove("hidden"); return; }
  if (!isValidIsraeliPhone(phone)) { editGuestError.textContent = "מספר טלפון ישראלי אינו תקין."; editGuestError.classList.remove("hidden"); return; }

  const norm = formatPhoneForWhatsApp(phone);
  const dup = allGuests.find((g) => g.id !== editingGuest.id && formatPhoneForWhatsApp(g.phone) === norm);
  if (dup) { editGuestError.textContent = `המספר כבר שייך ל"${dup.fullName}".`; editGuestError.classList.remove("hidden"); return; }

  editGuestSaveBtn.disabled = true;
  editGuestSaveBtn.textContent = "שומר...";
  try {
    const side = editGuestSideSelect.value || "";
    const category = editGuestCategorySelect.value === ADD_NEW_CATEGORY_VALUE ? "" : (editGuestCategorySelect.value || "");
    const updates = { fullName, phone, side, category };
    if (formatPhoneForWhatsApp(editingGuest.phone) !== norm) updates.lastSendError = "";
    await updateDoc(doc(db, "weddings", currentWeddingId, "guests", editingGuest.id), updates);
    if (editingGuest.inviteToken) {
      await updateDoc(doc(db, "weddings", currentWeddingId, "invites", editingGuest.inviteToken), { displayName: fullName }).catch(() => {});
    }
    closeEditGuestModal();
    showFeedback(addGuestFeedback, `הפרטים של "${fullName}" עודכנו בהצלחה!`, false);
  } catch (err) {
    console.error("Edit guest error:", err);
    editGuestError.textContent = "שגיאה בעדכון הפרטים.";
    editGuestError.classList.remove("hidden");
    editGuestSaveBtn.disabled = false;
    editGuestSaveBtn.textContent = "שמור שינויים";
  }
});

async function handleDeleteGuest(guest, btn) {
  if (!currentWeddingId || !window.confirm(`למחוק את "${guest.fullName}" מהמאגר?`)) return;
  btn.disabled = true;
  btn.textContent = "מוחק...";
  try {
    await deleteDoc(doc(db, "weddings", currentWeddingId, "guests", guest.id));
    if (guest.inviteToken) {
      await deleteDoc(doc(db, "weddings", currentWeddingId, "invites", guest.inviteToken)).catch(() => {});
    }
  } catch (err) {
    console.error("Delete guest error:", err);
    alert("שגיאה במחיקת המוזמן.");
    btn.disabled = false;
    btn.textContent = "מחק";
  }
}

searchInput.addEventListener("input", renderGuestsTable);
categoryFilter.addEventListener("change", renderGuestsTable);
statusFilter.addEventListener("change", renderGuestsTable);
dietaryFilter.addEventListener("change", renderGuestsTable);
sortSelect.addEventListener("change", renderGuestsTable);

// =========================================================================
// ייצוא רשימת המוזמנים לקובץ אקסל (Excel UTF-8 BOM CSV) ו-PDF מעוצב בעברית
// =========================================================================

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeCsvCell(value) {
  let str = String(value ?? "");
  // הגנה מפני CSV Formula Injection באקסל
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

function getStatusHebrew(status) {
  if (status === "attending") return "מגיע/ה";
  if (status === "declined") return "לא מגיע/ה";
  return "טרם ענה";
}

function getSafeExportFileName(ext) {
  const title = (currentWeddingDoc?.title || "wedding-guests")
    .replace(/[\\/:*?"<>|]/g, "")
    .replace(/\s+/g, "-")
    .trim();
  const today = new Date().toISOString().slice(0, 10);
  return `${title || "guests"}-${today}.${ext}`;
}

exportExcelBtn.addEventListener("click", () => {
  const list = getFilteredGuests();
  if (list.length === 0) {
    alert("אין מוזמנים לייצוא ברשימה הנוכחית.");
    return;
  }

  const headers = [
    "שם מלא",
    "צד",
    "קטגוריה",
    "שולחן",
    "טלפון",
    "סטטוס הגעה",
    "מבוגרים",
    "ילדים",
    "סה״כ מגיעים",
    "העדפת תזונה",
    "הערות תזונה",
    "נשלחה הזמנה"
  ];

  let sumAdults = 0;
  let sumChildren = 0;

  const rows = list.map((g) => {
    const isAttending = g.status === "attending";
    const adults = isAttending ? (Number(g.adultsCount) || 0) : 0;
    const children = isAttending ? (Number(g.childrenCount) || 0) : 0;
    sumAdults += adults;
    sumChildren += children;

    return [
      g.fullName || "",
      getSideLabel(g.side),
      g.category || "",
      getGuestTableNumber(g) ? `שולחן ${getGuestTableNumber(g)}` : "",
      g.phone || "",
      getStatusHebrew(g.status),
      adults,
      children,
      adults + children,
      isAttending ? (g.dietary || "ללא הגבלה") : "",
      isAttending ? (g.notes || "") : "",
      g.invitationSent ? "כן" : "לא"
    ].map(escapeCsvCell).join(",");
  });

  const summaryRow = [
    `סה״כ (${list.length} רשומות)`,
    "",
    "",
    "",
    "",
    "",
    sumAdults,
    sumChildren,
    sumAdults + sumChildren,
    "",
    "",
    ""
  ].map(escapeCsvCell).join(",");

  // UTF-8 BOM (\uFEFF) כדי ש-Excel יפתח עברית בצורה מושלמת ללא ג׳יבריש
  const csvContent = "\uFEFF" + [headers.map(escapeCsvCell).join(","), ...rows, "", summaryRow].join("\r\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = getSafeExportFileName("csv");
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

exportPdfBtn.addEventListener("click", () => {
  const list = getFilteredGuests();
  if (list.length === 0) {
    alert("אין מוזמנים לייצוא ברשימה הנוכחית.");
    return;
  }

  let totalAdults = 0;
  let totalChildren = 0;
  let attendingRows = 0;
  let declinedRows = 0;
  let pendingRows = 0;
  const dietaryCounts = { "צמחוני": 0, "טבעוני": 0, "ללא גלוטן": 0, "אחר": 0, "ללא הגבלה": 0 };

  const tableRowsHtml = list.map((g, idx) => {
    const st = g.status || "pending";
    const isAttending = st === "attending";
    const adults = isAttending ? (Number(g.adultsCount) || 0) : 0;
    const children = isAttending ? (Number(g.childrenCount) || 0) : 0;
    if (isAttending) {
      attendingRows += 1;
      totalAdults += adults;
      totalChildren += children;
      const d = g.dietary || "ללא הגבלה";
      dietaryCounts[Object.prototype.hasOwnProperty.call(dietaryCounts, d) ? d : "אחר"] += 1;
    } else if (st === "declined") {
      declinedRows += 1;
    } else {
      pendingRows += 1;
    }

    const dietaryText = isAttending
      ? `${escapeHtml(g.dietary || "ללא הגבלה")}${g.notes ? ` (${escapeHtml(g.notes)})` : ""}`
      : "—";

    const statusClass =
      st === "attending" ? "st-yes" : st === "declined" ? "st-no" : "st-wait";

    const sideText = getSideLabel(g.side);
    const catParts = [sideText, g.category].filter(Boolean).map(escapeHtml).join(" • ");

    return `
      <tr>
        <td>${idx + 1}</td>
        <td><strong>${escapeHtml(g.fullName || "")}</strong></td>
        <td>${catParts || "—"}</td>
        <td dir="ltr" style="text-align:left;">${escapeHtml(g.phone || "")}</td>
        <td><span class="badge ${statusClass}">${escapeHtml(getStatusHebrew(st))}</span></td>
        <td>${isAttending ? adults : "—"}</td>
        <td>${isAttending ? children : "—"}</td>
        <td>${dietaryText}</td>
      </tr>
    `;
  }).join("");

  const weddingTitle = escapeHtml(currentWeddingDoc?.title || "רשימת מוזמנים");
  const weddingMeta = [currentWeddingDoc?.eventDate, currentWeddingDoc?.venue]
    .filter(Boolean)
    .map(escapeHtml)
    .join("  •  ");
  const exportDate = new Intl.DateTimeFormat("he-IL", {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit"
  }).format(new Date());

  const dietarySummaryHtml = Object.entries(dietaryCounts)
    .filter(([, count]) => count > 0)
    .map(([label, count]) => `<span class="pill">${escapeHtml(label)}: <strong>${count}</strong></span>`)
    .join(" ");

  const reportHtml = `<!DOCTYPE html>
<html lang="he" dir="rtl">
<head>
  <meta charset="UTF-8">
  <title>רשימת מוזמנים — ${weddingTitle}</title>
  <style>
@page { size: A4; margin: 14mm; }
* { box-sizing: border-box; margin: 0; padding: 0; }
body { font-family: "Segoe UI", Arial, sans-serif; color: #1e1b18; direction: rtl; font-size: 12px; line-height: 1.45; }
.header { border-bottom: 2px solid #263d32; padding-bottom: 10px; margin-bottom: 14px; display: flex; justify-content: space-between; align-items: flex-end; }
.header h1 { font-size: 22px; color: #263d32; margin-bottom: 3px; }
.header .meta { font-size: 12px; color: #575049; }
.header .date { font-size: 11px; color: #8a8076; }
.summary-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 12px; }
.box { border: 1px solid #dfd6c7; background: #faf8f4; border-radius: 6px; padding: 8px 10px; }
.box .lbl { font-size: 10px; color: #8a8076; display: block; }
.box .val { font-size: 18px; font-weight: 700; color: #1e1b18; }
.box .sub { font-size: 10px; color: #575049; }
.dietary-bar { margin-bottom: 14px; font-size: 11px; }
.pill { display: inline-block; border: 1px solid #dfd6c7; background: #f5f0e7; padding: 2px 8px; border-radius: 999px; margin-left: 6px; }
table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
thead { display: table-header-group; }
th { background: #263d32; color: #ffffff; padding: 7px 8px; text-align: right; font-weight: 600; }
td { padding: 6px 8px; border-bottom: 1px solid #e5ddd0; vertical-align: middle; }
tr:nth-child(even) td { background: #fcfaf6; }
.badge { display: inline-block; padding: 2px 7px; border-radius: 999px; font-size: 10px; font-weight: 700; }
.st-yes { background: #e3f3e8; color: #1d5c38; }
.st-no { background: #fbe9e9; color: #9e3b3b; }
.st-wait { background: #fef3dc; color: #8f5d14; }
  </style>
</head>
<body>
  <div class="header">
<div>
  <h1>רשימת מוזמנים — ${weddingTitle}</h1>
  <div class="meta">${weddingMeta}</div>
</div>
<div class="date">הופק בתאריך: ${escapeHtml(exportDate)}</div>
  </div>

  <div class="summary-grid">
<div class="box">
  <span class="lbl">סה״כ מגיעים בפועל</span>
  <div class="val">${totalAdults + totalChildren}</div>
  <span class="sub">מבוגרים: ${totalAdults} | ילדים: ${totalChildren}</span>
</div>
<div class="box">
  <span class="lbl">רשומות בדוח</span>
  <div class="val">${list.length}</div>
  <span class="sub">מוזמנים</span>
</div>
<div class="box">
  <span class="lbl">אישרו הגעה</span>
  <div class="val">${attendingRows}</div>
  <span class="sub">לא מגיעים: ${declinedRows}</span>
</div>
<div class="box">
  <span class="lbl">טרם ענו</span>
  <div class="val">${pendingRows}</div>
  <span class="sub">ממתינים לתשובה</span>
</div>
  </div>

  ${dietarySummaryHtml ? `<div class="dietary-bar"><strong>התפלגות תזונה (מגיעים):</strong> ${dietarySummaryHtml}</div>` : ""}

  <table>
<thead>
  <tr>
    <th style="width: 30px;">#</th>
    <th>שם מלא</th>
    <th>צד וקטגוריה</th>
    <th>טלפון</th>
    <th>סטטוס</th>
    <th>מבוגרים</th>
    <th>ילדים</th>
    <th>תזונה / הערות</th>
  </tr>
</thead>
<tbody>
  ${tableRowsHtml}
</tbody>
  </table>
</body>
</html>`;

  // הדפסה / שמירה כ-PDF דרך iframe נסתר (עובד בכל דפדפן בלי חסימת חלונות קופצים ועם עברית RTL מושלמת!)
  let printFrame = document.getElementById("pdf-print-frame");
  if (printFrame) printFrame.remove();
  printFrame = document.createElement("iframe");
  printFrame.id = "pdf-print-frame";
  printFrame.style.position = "fixed";
  printFrame.style.right = "-9999px";
  printFrame.style.width = "0";
  printFrame.style.height = "0";
  printFrame.style.border = "0";
  document.body.appendChild(printFrame);

  const frameDoc = printFrame.contentWindow.document;
  frameDoc.open();
  frameDoc.write(reportHtml);
  frameDoc.close();

  setTimeout(() => {
    printFrame.contentWindow.focus();
    printFrame.contentWindow.print();
  }, 250);
});

// =========================================================================
// עריכת פרטי ההזמנה, תמונת הזמנה מותאמת ומתנות Bit / PayBox
// =========================================================================

function renderPublicInviteMediaUI() {
  const hasMedia = Boolean(savedPublicInviteMedia?.base64);
  invitePageUploadBtn.textContent = hasMedia ? "🖼️ החלף תמונת הזמנה" : "🖼️ העלה תמונת הזמנה";
  invitePageRemoveBtn.classList.toggle("hidden", !hasMedia);
  if (hasMedia) {
    invitePagePreviewImg.src = `data:${savedPublicInviteMedia.mimeType || "image/jpeg"};base64,${savedPublicInviteMedia.base64}`;
    invitePagePreviewImg.classList.remove("hidden");
  } else {
    invitePagePreviewImg.classList.add("hidden");
  }
}

function toggleInviteModeBox() {
  invitePageImageBox.classList.toggle("hidden", cfgInviteModeSelect.value !== "image");
}

cfgInviteModeSelect.addEventListener("change", toggleInviteModeBox);
invitePageUploadBtn.addEventListener("click", () => invitePageImageInput.click());

invitePageImageInput.addEventListener("change", async () => {
  if (!currentWeddingId) return;
  invitePageMediaFeedback.classList.add("hidden");
  const file = invitePageImageInput.files?.[0];
  invitePageImageInput.value = "";
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    showFeedback(invitePageMediaFeedback, "אנא בחרו קובץ תמונה בלבד.", true);
    return;
  }

  invitePageUploadBtn.disabled = true;
  invitePageUploadBtn.textContent = "מעלה ושומר...";
  try {
    const compressed = await compressImageForWhatsApp(file);
    await setDoc(doc(db, "weddingPublicMedia", currentWeddingId), {
      mimeType: compressed.mimeType,
      base64: compressed.base64,
      fileName: compressed.fileName,
      updatedAt: serverTimestamp()
    });
    cfgInviteModeSelect.value = "image";
    toggleInviteModeBox();
    showFeedback(invitePageMediaFeedback, "תמונת ההזמנה הועלתה! לחצו למטה 'שמור פרטי הזמנה' כדי להפעיל אותה אצל האורחים.", false);
  } catch (err) {
    console.error("Save public invite media error:", err);
    showFeedback(invitePageMediaFeedback, err.message || "שגיאה בשמירת תמונת ההזמנה.", true);
  } finally {
    invitePageUploadBtn.disabled = false;
    renderPublicInviteMediaUI();
  }
});

invitePageRemoveBtn.addEventListener("click", async () => {
  if (!currentWeddingId || !window.confirm("להסיר את תמונת ההזמנה שהועלתה? ההזמנה תחזור לתצוגה הטקסטואלית.")) return;
  invitePageRemoveBtn.disabled = true;
  try {
    await deleteDoc(doc(db, "weddingPublicMedia", currentWeddingId));
    cfgInviteModeSelect.value = "text";
    toggleInviteModeBox();
    showFeedback(invitePageMediaFeedback, "תמונת ההזמנה הוסרה.", false);
  } catch (err) {
    showFeedback(invitePageMediaFeedback, "שגיאה בהסרת התמונה.", true);
  } finally {
    invitePageRemoveBtn.disabled = false;
  }
});

function populateEventConfigForm(cfg) {
  if (!cfg) return;
  cfgInviteModeSelect.value = cfg.inviteMode === "image" ? "image" : "text";
  cfgShowMetaWithImageCheckbox.checked = cfg.showMetaWithImage !== false;
  toggleInviteModeBox();
  cfgBadgeInput.value = cfg.badge || "הזמנה לחתונה";
  cfgName1Input.value = cfg.coupleName1 || "";
  cfgName2Input.value = cfg.coupleName2 || "";
  cfgSubtitleInput.value = cfg.subtitle || "";
  cfgEventDateInput.value = cfg.eventDate || "";
  cfgEventTimeInput.value = cfg.eventTime || "";
  cfgVenueInput.value = cfg.venue || "";
  cfgWazeUrlInput.value = cfg.wazeUrl || "";
  cfgFooterInput.value = cfg.footerText || "";
  cfgBitLinkInput.value = cfg.bitLink || "";
  cfgBitPhoneInput.value = cfg.bitPhone || "";
  cfgPayboxLinkInput.value = cfg.payboxLink || "";
  cfgPayboxPhoneInput.value = cfg.payboxPhone || "";
}

eventConfigForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!currentWeddingId) return;
  eventConfigFeedback.classList.add("hidden");

  const inviteMode = cfgInviteModeSelect.value === "image" ? "image" : "text";
  const showMetaWithImage = Boolean(cfgShowMetaWithImageCheckbox.checked);
  const badge = cfgBadgeInput.value.trim();
  const coupleName1 = cfgName1Input.value.trim();
  const coupleName2 = cfgName2Input.value.trim();
  const subtitle = cfgSubtitleInput.value.trim();
  const eventDate = cfgEventDateInput.value.trim();
  const eventTime = cfgEventTimeInput.value.trim();
  const venue = cfgVenueInput.value.trim();
  const wazeUrl = cfgWazeUrlInput.value.trim();
  const footerText = cfgFooterInput.value.trim();
  const bitLink = cfgBitLinkInput.value.trim();
  const bitPhone = cfgBitPhoneInput.value.trim();
  const payboxLink = cfgPayboxLinkInput.value.trim();
  const payboxPhone = cfgPayboxPhoneInput.value.trim();

  if (!badge || !coupleName1 || !eventDate || !eventTime || !venue) {
    showFeedback(eventConfigFeedback, "אנא מלאו את כל שדות החובה.", true);
    return;
  }
  if (wazeUrl && !wazeUrl.startsWith("https://")) {
    showFeedback(eventConfigFeedback, "קישור הניווט חייב להתחיל ב-https://.", true);
    return;
  }
  if (bitLink && !bitLink.startsWith("https://")) {
    showFeedback(eventConfigFeedback, "קישור ה-bit חייב להתחיל ב-https://.", true);
    return;
  }
  if (payboxLink && !payboxLink.startsWith("https://")) {
    showFeedback(eventConfigFeedback, "קישור ה-PayBox חייב להתחיל ב-https://.", true);
    return;
  }
  if (inviteMode === "image" && !savedPublicInviteMedia?.base64) {
    showFeedback(eventConfigFeedback, "בחרתם מצב 'תמונת הזמנה' — אנא העלו קודם את קובץ תמונת ההזמנה למעלה.", true);
    return;
  }

  const title = coupleName2 ? `${coupleName1} & ${coupleName2}` : coupleName1;
  const publicPayload = {
    badge, coupleName1, coupleName2, subtitle,
    eventDate, eventTime, venue, wazeUrl, footerText,
    inviteMode, showMetaWithImage,
    bitLink, bitPhone, payboxLink, payboxPhone,
    rsvpLocked: Boolean(currentWeddingDoc?.rsvpLocked),
    updatedAt: serverTimestamp()
  };

  saveEventConfigBtn.disabled = true;
  saveEventConfigBtn.textContent = "שומר...";
  try {
    await Promise.all([
      updateDoc(doc(db, "weddings", currentWeddingId), { title, ...publicPayload }),
      setDoc(doc(db, "weddingPublic", currentWeddingId), publicPayload)
    ]);
    showFeedback(eventConfigFeedback, "פרטי ההזמנה, התצוגה וקישורי המתנות נשמרו ומתעדכנים מיד אצל האורחים!", false);
  } catch (err) {
    console.error("Save eventConfig error:", err);
    showFeedback(eventConfigFeedback, "שגיאה בשמירת פרטי ההזמנה.", true);
  } finally {
    saveEventConfigBtn.disabled = false;
    saveEventConfigBtn.textContent = "שמור פרטי הזמנה";
  }
});

// =========================================================================
// סידור שולחנות והושבה אוטומטית חכמה לפי צד וקטגוריות
// =========================================================================

function getGuestSeatCount(guest, includePending) {
  const st = guest.status || "pending";
  if (st === "attending") {
    return Math.max(1, (Number(guest.adultsCount) || 0) + (Number(guest.childrenCount) || 0));
  }
  if (includePending && st === "pending") return 1;
  return 0;
}

function getGuestSeatingGroupLabel(guest) {
  const sideLabel = getSideLabel(guest.side);
  const cat = String(guest.category || "").trim();
  if (sideLabel && cat) return `${sideLabel} • ${cat}`;
  if (sideLabel) return `צד ${sideLabel}`;
  if (cat) return cat;
  return "כללי";
}

async function saveSeatingTables(nextTables) {
  if (!currentWeddingId) return;
  const sanitized = nextTables.map((t, idx) => ({
    id: String(t.id || `tbl_${Date.now()}_${idx}`),
    number: Number(t.number) || idx + 1,
    name: String(t.name || "").trim().slice(0, 80),
    capacity: Math.max(1, Math.min(40, Number(t.capacity) || 10))
  }));
  seatingTables = sanitized;
  await setDoc(doc(db, "weddings", currentWeddingId, "seating", "plan"), {
    tables: sanitized,
    updatedAt: serverTimestamp()
  });
}

async function assignGuestToTable(guestId, tableId) {
  if (!currentWeddingId || !guestId) return;
  await updateDoc(doc(db, "weddings", currentWeddingId, "guests", guestId), {
    tableId: tableId || ""
  });
}

function renderSeatingPlanner() {
  if (!seatingTablesGridEl) return;
  const includePending = Boolean(seatIncludePendingCheckbox?.checked);
  const tables = [...seatingTables].sort((a, b) => (a.number || 0) - (b.number || 0));
  const validTableIds = new Set(tables.map((t) => t.id));

  const eligibleGuests = allGuests
    .map((g) => ({ guest: g, seats: getGuestSeatCount(g, includePending) }))
    .filter((item) => item.seats > 0);

  const seatedByTable = new Map(tables.map((t) => [t.id, []]));
  const unassigned = [];

  eligibleGuests.forEach((item) => {
    const tid = item.guest.tableId;
    if (tid && validTableIds.has(tid)) {
      seatedByTable.get(tid).push(item);
    } else {
      unassigned.push(item);
    }
  });

  const totalCapacity = tables.reduce((sum, t) => sum + (Number(t.capacity) || 10), 0);
  let totalSeatedSeats = 0;
  seatedByTable.forEach((arr) => {
    arr.forEach((item) => { totalSeatedSeats += item.seats; });
  });
  const totalUnassignedSeats = unassigned.reduce((sum, item) => sum + item.seats, 0);
  const freeSeats = Math.max(0, totalCapacity - totalSeatedSeats);

  seatStatTablesEl.textContent = tables.length.toLocaleString("he-IL");
  seatStatCapacityEl.textContent = totalCapacity.toLocaleString("he-IL");
  seatStatSeatedEl.textContent = totalSeatedSeats.toLocaleString("he-IL");
  seatStatUnassignedEl.textContent = totalUnassignedSeats.toLocaleString("he-IL");
  seatStatFreeEl.textContent = freeSeats.toLocaleString("he-IL");

  // Render Unassigned Pool
  unassignedGuestsCountEl.textContent = `${unassigned.length} רשומות / ${totalUnassignedSeats} מקומות`;
  seatingUnassignedListEl.innerHTML = "";
  if (unassigned.length === 0) {
    const msg = document.createElement("p");
    msg.className = "field-hint";
    msg.textContent =
      eligibleGuests.length === 0
        ? "אין עדיין מוזמנים מאשרים לשיבוץ (ניתן לסמן 'כלול גם טרם ענו' למעלה לתכנון מוקדם)."
        : "מעולה! כל המוזמנים משובצים בשולחנות 🎉";
    seatingUnassignedListEl.appendChild(msg);
  } else {
    const frag = document.createDocumentFragment();
    unassigned.forEach(({ guest, seats }) => {
      const pill = document.createElement("div");
      pill.className = "unassigned-guest-pill";

      const meta = document.createElement("div");
      meta.className = "unassigned-guest-meta";
      const nameEl = document.createElement("span");
      nameEl.className = "unassigned-guest-name";
      nameEl.textContent = guest.fullName || "ללא שם";

      const subEl = document.createElement("div");
      subEl.className = "unassigned-guest-sub";
      const seatTag = document.createElement("span");
      seatTag.textContent = seats === 1 ? "מקום 1" : `${seats} מקומות`;
      if (guest.status !== "attending") seatTag.textContent += " (טרם ענה)";
      subEl.appendChild(seatTag);
      if (guest.side || guest.category) {
        const grp = document.createElement("span");
        grp.className = guest.side ? `side-badge side-badge-${guest.side}` : "category-sub-tag";
        grp.textContent = getGuestSeatingGroupLabel(guest);
        subEl.appendChild(grp);
      }
      meta.append(nameEl, subEl);

      const sel = document.createElement("select");
      sel.className = "form-control seating-mini-select";
      sel.setAttribute("aria-label", `שבץ את ${guest.fullName} לשולחן`);
      const ph = document.createElement("option");
      ph.value = "";
      ph.textContent = tables.length ? "בחר שולחן..." : "צור שולחנות";
      sel.appendChild(ph);
      tables.forEach((t) => {
        const used = (seatedByTable.get(t.id) || []).reduce((s, x) => s + x.seats, 0);
        const opt = document.createElement("option");
        opt.value = t.id;
        opt.textContent = `שולחן ${t.number}${t.name ? ` — ${t.name}` : ""} (${used}/${t.capacity})`;
        sel.appendChild(opt);
      });
      sel.disabled = tables.length === 0;
      sel.addEventListener("change", async () => {
        if (!sel.value) return;
        sel.disabled = true;
        try {
          await assignGuestToTable(guest.id, sel.value);
          triggerHaptic(6);
        } catch (err) {
          console.error("Assign table error:", err);
          sel.disabled = false;
        }
      });

      pill.append(meta, sel);
      frag.appendChild(pill);
    });
    seatingUnassignedListEl.appendChild(frag);
  }

  // Render Table Cards
  seatingTablesGridEl.innerHTML = "";
  seatingTablesEmptyEl.classList.toggle("hidden", tables.length > 0);
  if (tables.length === 0) return;

  const gridFrag = document.createDocumentFragment();
  tables.forEach((table) => {
    const seatedList = seatedByTable.get(table.id) || [];
    const usedSeats = seatedList.reduce((s, x) => s + x.seats, 0);
    const cap = Number(table.capacity) || 10;
    const isOver = usedSeats > cap;
    const isFull = usedSeats === cap && cap > 0;
    const pct = Math.min(100, Math.round((usedSeats / Math.max(1, cap)) * 100));

    const card = document.createElement("article");
    card.className = `table-card${isOver ? " is-over" : isFull ? " is-full" : ""}`;

    // Header: Number + Editable Name + Capacity + Delete
    const top = document.createElement("div");
    top.className = "table-card-top";

    const numBadge = document.createElement("span");
    numBadge.className = "table-num-badge";
    numBadge.textContent = String(table.number);
    numBadge.title = `שולחן ${table.number}`;

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "table-name-input";
    nameInput.value = table.name || "";
    nameInput.placeholder = `שם שולחן ${table.number} (למשל: חברים מהבית)`;
    nameInput.maxLength = 80;
    nameInput.addEventListener("change", async () => {
      const next = seatingTables.map((t) => (t.id === table.id ? { ...t, name: nameInput.value.trim() } : t));
      await saveSeatingTables(next).catch(() => {});
    });

    const capInput = document.createElement("input");
    capInput.type = "number";
    capInput.className = "form-control table-cap-input";
    capInput.value = String(cap);
    capInput.min = "1";
    capInput.max = "40";
    capInput.title = "מקומות בשולחן";
    capInput.setAttribute("aria-label", `מקומות בשולחן ${table.number}`);
    capInput.addEventListener("change", async () => {
      const newCap = Math.max(1, Math.min(40, parseInt(capInput.value, 10) || 10));
      capInput.value = String(newCap);
      const next = seatingTables.map((t) => (t.id === table.id ? { ...t, capacity: newCap } : t));
      await saveSeatingTables(next).catch(() => {});
    });

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "table-delete-btn";
    delBtn.setAttribute("aria-label", `מחק שולחן ${table.number}`);
    delBtn.textContent = "×";
    delBtn.addEventListener("click", async () => {
      if (!window.confirm(`למחוק את שולחן ${table.number}? המוזמנים שיושבים בו יחזרו לרשימת הממתינים.`)) return;
      const toUnseat = allGuests.filter((g) => g.tableId === table.id);
      const next = seatingTables.filter((t) => t.id !== table.id);
      await Promise.all([
        saveSeatingTables(next),
        ...toUnseat.map((g) => assignGuestToTable(g.id, ""))
      ]);
    });

    top.append(numBadge, nameInput, capInput, delBtn);

    // Capacity bar
    const capRow = document.createElement("div");
    capRow.className = `table-cap-row${isOver ? " is-over" : ""}`;
    const capText = document.createElement("span");
    capText.textContent = isOver
      ? `חריגה! ${usedSeats} מתוך ${cap} מקומות`
      : `${usedSeats} / ${cap} מקומות`;
    const freeText = document.createElement("span");
    freeText.textContent = isOver ? `+${usedSeats - cap} עודף` : `${cap - usedSeats} פנויים`;
    capRow.append(capText, freeText);

    const bar = document.createElement("div");
    bar.className = "table-cap-bar";
    const fill = document.createElement("div");
    fill.className = `table-cap-fill${isOver ? " is-over" : isFull ? " is-full" : ""}`;
    fill.style.width = `${pct}%`;
    bar.appendChild(fill);

    // Seated guests list
    const listEl = document.createElement("div");
    listEl.className = "table-guests-list";
    if (seatedList.length === 0) {
      const empty = document.createElement("span");
      empty.className = "field-hint";
      empty.textContent = "שולחן פנוי";
      listEl.appendChild(empty);
    } else {
      seatedList.forEach(({ guest, seats }) => {
        const row = document.createElement("div");
        row.className = "table-guest-row";

        const info = document.createElement("div");
        info.className = "table-guest-info";
        const gName = document.createElement("span");
        gName.className = "table-guest-name";
        gName.textContent = `${guest.fullName} (${seats})`;

        const gSub = document.createElement("div");
        gSub.className = "table-guest-sub";
        if (guest.side || guest.category) {
          const tag = document.createElement("span");
          tag.className = guest.side ? `side-badge side-badge-${guest.side}` : "category-sub-tag";
          tag.textContent = getGuestSeatingGroupLabel(guest);
          gSub.appendChild(tag);
        }
        if (guest.status === "attending" && guest.dietary && guest.dietary !== "ללא הגבלה") {
          const dt = document.createElement("span");
          dt.textContent = guest.dietary;
          gSub.appendChild(dt);
        }
        info.append(gName, gSub);

        const acts = document.createElement("div");
        acts.className = "table-guest-actions";

        const moveSel = document.createElement("select");
        moveSel.className = "form-control table-move-select";
        moveSel.setAttribute("aria-label", `העבר את ${guest.fullName} לשולחן אחר`);
        tables.forEach((other) => {
          const opt = document.createElement("option");
          opt.value = other.id;
          opt.textContent = `שולחן ${other.number}`;
          if (other.id === table.id) opt.selected = true;
          moveSel.appendChild(opt);
        });
        moveSel.addEventListener("change", async () => {
          await assignGuestToTable(guest.id, moveSel.value).catch(() => {});
          triggerHaptic(6);
        });

        const unseatBtn = document.createElement("button");
        unseatBtn.type = "button";
        unseatBtn.className = "table-unseat-btn";
        unseatBtn.title = "הסר מהשולחן";
        unseatBtn.setAttribute("aria-label", `הסר את ${guest.fullName} מהשולחן`);
        unseatBtn.textContent = "×";
        unseatBtn.addEventListener("click", async () => {
          await assignGuestToTable(guest.id, "").catch(() => {});
        });

        acts.append(moveSel, unseatBtn);
        row.append(info, acts);
        listEl.appendChild(row);
      });
    }

    card.append(top, capRow, bar, listEl);
    gridFrag.appendChild(card);
  });
  seatingTablesGridEl.appendChild(gridFrag);
}

seatIncludePendingCheckbox.addEventListener("change", renderSeatingPlanner);

addBatchTablesBtn.addEventListener("click", async () => {
  if (!currentWeddingId) return;
  seatingFeedback.classList.add("hidden");
  const count = Math.max(1, Math.min(80, parseInt(batchTablesCountInput.value, 10) || 5));
  const capacity = Math.max(2, Math.min(40, parseInt(batchTablesCapacityInput.value, 10) || 10));
  if (seatingTables.length + count > 150) {
    showFeedback(seatingFeedback, "ניתן להגדיר עד 150 שולחנות לחתונה.", true);
    return;
  }

  const maxNum = seatingTables.reduce((m, t) => Math.max(m, Number(t.number) || 0), 0);
  const newOnes = [];
  for (let i = 1; i <= count; i++) {
    newOnes.push({
      id: `tbl_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
      number: maxNum + i,
      name: "",
      capacity
    });
  }

  addBatchTablesBtn.disabled = true;
  try {
    await saveSeatingTables([...seatingTables, ...newOnes]);
    triggerHaptic(8);
    showFeedback(seatingFeedback, `נוספו ${count} שולחנות של ${capacity} מקומות בהצלחה!`, false);
  } catch (err) {
    console.error("Add batch tables error:", err);
    showFeedback(seatingFeedback, "שגיאה ביצירת השולחנות.", true);
  } finally {
    addBatchTablesBtn.disabled = false;
  }
});

addSingleTableBtn.addEventListener("click", async () => {
  if (!currentWeddingId) return;
  const rawName = window.prompt("שם לשולחן החדש (אופציונלי, למשל: משפחת חתן VIP):", "");
  if (rawName === null) return;
  const rawCap = window.prompt("כמה מקומות בשולחן?", String(batchTablesCapacityInput.value || "10"));
  if (rawCap === null) return;
  const cap = Math.max(1, Math.min(40, parseInt(rawCap, 10) || 10));
  const maxNum = seatingTables.reduce((m, t) => Math.max(m, Number(t.number) || 0), 0);
  const newTable = {
    id: `tbl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    number: maxNum + 1,
    name: rawName.trim().slice(0, 80),
    capacity: cap
  };
  await saveSeatingTables([...seatingTables, newTable]).catch(() => {});
});

deleteAllTablesBtn.addEventListener("click", async () => {
  if (!currentWeddingId || seatingTables.length === 0) return;
  if (!window.confirm("למחוק את כל השולחנות ולאפס את כל השיבוצים?")) return;
  const seatedGuests = allGuests.filter((g) => g.tableId);
  await Promise.all([
    saveSeatingTables([]),
    ...seatedGuests.map((g) => assignGuestToTable(g.id, ""))
  ]);
  showFeedback(seatingFeedback, "כל השולחנות נמחקו.", false);
});

clearSeatingBtn.addEventListener("click", async () => {
  if (!currentWeddingId) return;
  const seatedGuests = allGuests.filter((g) => g.tableId);
  if (seatedGuests.length === 0) return;
  if (!window.confirm("לאפס את שיבוץ כל המוזמנים מהשולחנות (השולחנות עצמם יישמרו)?")) return;
  await Promise.all(seatedGuests.map((g) => assignGuestToTable(g.id, "")));
  showFeedback(seatingFeedback, "השיבוץ אופס — כל המוזמנים חזרו לרשימת הממתינים.", false);
});

// אלגוריתם השיבוץ האוטומטי החכם לפי צד וקטגוריות!
autoSeatBtn.addEventListener("click", async () => {
  if (!currentWeddingId) return;
  seatingFeedback.classList.add("hidden");

  const includePending = Boolean(seatIncludePendingCheckbox.checked);
  const autoAddTables = Boolean(seatAutoAddTablesCheckbox.checked);
  const defaultCap = Math.max(2, Math.min(40, parseInt(batchTablesCapacityInput.value, 10) || 10));

  const eligible = allGuests
    .map((g) => ({ guest: g, seats: getGuestSeatCount(g, includePending) }))
    .filter((item) => item.seats > 0);

  if (eligible.length === 0) {
    showFeedback(
      seatingFeedback,
      "אין כרגע מוזמנים מאשרים לשיבוץ. סמנו 'כלול גם טרם ענו' אם תרצו לבצע תכנון מוקדם.",
      true
    );
    return;
  }

  if (seatingTables.length === 0 && !autoAddTables) {
    showFeedback(seatingFeedback, "אנא הוסיפו קודם שולחנות (או סמנו 'הוסף שולחנות אוטומטית אם חסר מקום').", true);
    return;
  }

  autoSeatBtn.disabled = true;
  autoSeatBtn.textContent = "משבץ אוטומטית לפי קטגוריות...";

  try {
    // 1. קבוצות לפי (צד + קטגוריה), ממוין לפי צד (חתן -> כלה -> משותף -> כללי) וגודל קבוצה
    const sideRank = { groom: 0, bride: 1, shared: 2, "": 3 };
    const groupsMap = new Map();
    eligible.forEach((item) => {
      const key = `${item.guest.side || ""}||${(item.guest.category || "").trim()}`;
      if (!groupsMap.has(key)) {
        groupsMap.set(key, {
          key,
          side: item.guest.side || "",
          label: getGuestSeatingGroupLabel(item.guest),
          items: [],
          totalSeats: 0
        });
      }
      const grp = groupsMap.get(key);
      grp.items.push(item);
      grp.totalSeats += item.seats;
    });

    const groups = Array.from(groupsMap.values()).sort((a, b) => {
      const sDiff = (sideRank[a.side] ?? 3) - (sideRank[b.side] ?? 3);
      if (sDiff !== 0) return sDiff;
      return b.totalSeats - a.totalSeats;
    });

    // 2. אתחול מבנה שולחנות וירטואלי
    const workingTables = [...seatingTables]
      .sort((a, b) => (a.number || 0) - (b.number || 0))
      .map((t) => ({
        ...t,
        used: 0,
        groupCounts: new Map(),
        sides: new Set()
      }));

    let nextNumber = workingTables.reduce((m, t) => Math.max(m, Number(t.number) || 0), 0) + 1;
    const newAssignments = new Map(); // guestId -> tableId
    let unseatedCount = 0;

    const createAutoTable = (minSeats) => {
      const tbl = {
        id: `tbl_${Date.now()}_${nextNumber}_${Math.random().toString(36).slice(2, 5)}`,
        number: nextNumber++,
        name: "",
        capacity: Math.max(defaultCap, minSeats),
        used: 0,
        groupCounts: new Map(),
        sides: new Set()
      };
      workingTables.push(tbl);
      return tbl;
    };

    // 3. שיבוץ כל קבוצה תוך שמירת משפחות יחד ושמירת קטגוריות יחד באותו שולחן!
    for (const grp of groups) {
      // משפחות גדולות קודם כדי למלא אופטימלית בלי לפצל אף משפחה
      grp.items.sort((a, b) => b.seats - a.seats);

      for (const { guest, seats } of grp.items) {
        // עדיפות 1: שולחן שכבר יושבת בו אותה קטגוריה ויש בו מקום
        let target = workingTables.find(
          (t) => t.groupCounts.has(grp.label) && t.capacity - t.used >= seats
        );

        // עדיפות 2: שולחן ריק לחלוטין (כדי לא לערבב קטגוריות שונות כשיש שולחנות פנויים!)
        if (!target) {
          target = workingTables.find((t) => t.used === 0 && t.capacity - t.used >= seats);
        }

        // עדיפות 3: אם מותר להוסיף שולחנות אוטומטית והקבוצה גדולה — פתחו שולחן חדש לקטגוריה הזו
        if (!target && autoAddTables && workingTables.length < 150) {
          // קודם נבדוק אם יש שולחן מאותו צד עם מקום פנוי ונותרו מעט אנשים (שיתוף חכם של קבוצות קטנות מאותו צד)
          const sameSideShare = workingTables.find(
            (t) => grp.side && t.sides.has(grp.side) && t.capacity - t.used >= seats && grp.totalSeats <= Math.floor(t.capacity * 0.5)
          );
          target = sameSideShare || createAutoTable(seats);
        }

        // עדיפות 4: התאמה הטובה ביותר בשולחן קיים עם מקום (קודם מאותו צד, אחרת הכי מתאים)
        if (!target) {
          const sameSideFit = workingTables
            .filter((t) => t.capacity - t.used >= seats && (!grp.side || t.sides.has(grp.side)))
            .sort((a, b) => (a.capacity - a.used) - (b.capacity - b.used));
          const anyFit = workingTables
            .filter((t) => t.capacity - t.used >= seats)
            .sort((a, b) => (a.capacity - a.used) - (b.capacity - b.used));
          target = sameSideFit[0] || anyFit[0] || null;
        }

        if (target) {
          target.used += seats;
          target.groupCounts.set(grp.label, (target.groupCounts.get(grp.label) || 0) + seats);
          if (grp.side) target.sides.add(grp.side);
          newAssignments.set(guest.id, target.id);
        } else {
          unseatedCount += 1;
        }
      }
    }

    // 4. מתן שם אוטומטי ברור לכל שולחן לפי הקטגוריות שיושבות בו!
    const updatedTables = workingTables.map((t) => {
      let autoName = t.name;
      if (t.groupCounts.size > 0) {
        const sortedLabels = Array.from(t.groupCounts.entries())
          .sort((a, b) => b[1] - a[1])
          .map(([lbl]) => lbl);
        autoName = sortedLabels.slice(0, 2).join(" + ").slice(0, 80);
      }
      return { id: t.id, number: t.number, name: autoName, capacity: t.capacity };
    });

    await saveSeatingTables(updatedTables);

    // עדכון tableId רק למוזמנים שהשולחן שלהם השתנה
    const guestUpdates = [];
    allGuests.forEach((g) => {
      const nextTableId = newAssignments.get(g.id) || "";
      if ((g.tableId || "") !== nextTableId) {
        guestUpdates.push(assignGuestToTable(g.id, nextTableId));
      }
    });
    await Promise.all(guestUpdates);

    triggerHaptic(14);
    const seatedGuestsCount = newAssignments.size;
    const unseatedNote = unseatedCount > 0 ? ` (${unseatedCount} לא נכנסו — הוסיפו שולחנות או סמנו הוספה אוטומטית)` : "";
    showFeedback(
      seatingFeedback,
      `✨ שובצו אוטומטית ${seatedGuestsCount} רשומות ל-${updatedTables.filter((_, i) => workingTables[i].used > 0).length} שולחנות לפי צד וקטגוריות!${unseatedNote}`,
      unseatedCount > 0
    );
  } catch (err) {
    console.error("Auto seat error:", err);
    showFeedback(seatingFeedback, "אירעה שגיאה בשיבוץ האוטומטי.", true);
  } finally {
    autoSeatBtn.disabled = false;
    autoSeatBtn.textContent = "✨ שבץ אוטומטית לפי קטגוריות";
  }
});

// ייצוא דוח סידור שולחנות מסודר להדפסה / PDF לאולם
exportSeatingPdfBtn.addEventListener("click", () => {
  const includePending = Boolean(seatIncludePendingCheckbox.checked);
  const tables = [...seatingTables].sort((a, b) => (a.number || 0) - (b.number || 0));
  if (tables.length === 0) {
    alert("אין עדיין שולחנות לייצוא.");
    return;
  }

  const weddingTitle = escapeHtml(currentWeddingDoc?.title || "סידור שולחנות");
  const weddingMeta = [currentWeddingDoc?.eventDate, currentWeddingDoc?.venue].filter(Boolean).map(escapeHtml).join("  •  ");
  const exportDate = new Intl.DateTimeFormat("he-IL", { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date());

  const cardsHtml = tables.map((t) => {
    const seated = allGuests
      .map((g) => ({ guest: g, seats: getGuestSeatCount(g, includePending) }))
      .filter((x) => x.seats > 0 && x.guest.tableId === t.id);
    const used = seated.reduce((s, x) => s + x.seats, 0);
    const rows = seated.length === 0
      ? `<tr><td colspan="4" style="color:#888;text-align:center;">שולחן פנוי</td></tr>`
      : seated.map(({ guest, seats }) => `
          <tr>
            <td><strong>${escapeHtml(guest.fullName || "")}</strong></td>
            <td>${escapeHtml(getGuestSeatingGroupLabel(guest))}</td>
            <td>${seats}</td>
            <td>${guest.status === "attending" ? escapeHtml(guest.dietary || "ללא הגבלה") + (guest.notes ? ` (${escapeHtml(guest.notes)})` : "") : "טרם ענה"}</td>
          </tr>
        `).join("");

    return `
      <div class="tbl-block">
        <div class="tbl-head">
          <span><strong>שולחן ${t.number}</strong>${t.name ? ` — ${escapeHtml(t.name)}` : ""}</span>
          <span>${used} / ${t.capacity} מקומות</span>
        </div>
        <table>
          <thead><tr><th>שם מלא</th><th>קטגוריה</th><th style="width:60px;">מקומות</th><th>תזונה / הערות</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;
  }).join("");

  const html = `<!DOCTYPE html>
<html lang="he" dir="rtl">
<head>
  <meta charset="UTF-8">
  <title>סידור שולחנות — ${weddingTitle}</title>
  <style>
    @page { size: A4; margin: 12mm; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: "Segoe UI", Arial, sans-serif; direction: rtl; font-size: 12px; color: #1d1d1f; }
    .hdr { border-bottom: 2px solid #0071e3; padding-bottom: 8px; margin-bottom: 14px; display: flex; justify-content: space-between; align-items: flex-end; }
    .hdr h1 { font-size: 20px; }
    .tbl-block { break-inside: avoid; margin-bottom: 14px; border: 1px solid #d2d2d7; border-radius: 8px; overflow: hidden; }
    .tbl-head { background: #f5f5f7; padding: 7px 10px; display: flex; justify-content: space-between; font-size: 13px; border-bottom: 1px solid #d2d2d7; }
    table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
    th { background: #fafafa; text-align: right; padding: 5px 8px; border-bottom: 1px solid #e5e5ea; color: #555; }
    td { padding: 5px 8px; border-bottom: 1px solid #f0f0f5; }
  </style>
</head>
<body>
  <div class="hdr">
    <div><h1>סידור שולחנות — ${weddingTitle}</h1><div>${weddingMeta}</div></div>
    <div>הופק: ${escapeHtml(exportDate)}</div>
  </div>
  ${cardsHtml}
</body>
</html>`;

  let printFrame = document.getElementById("pdf-print-frame");
  if (printFrame) printFrame.remove();
  printFrame = document.createElement("iframe");
  printFrame.id = "pdf-print-frame";
  printFrame.style.position = "fixed";
  printFrame.style.right = "-9999px";
  printFrame.style.width = "0";
  printFrame.style.height = "0";
  printFrame.style.border = "0";
  document.body.appendChild(printFrame);

  const frameDoc = printFrame.contentWindow.document;
  frameDoc.open();
  frameDoc.write(html);
  frameDoc.close();
  setTimeout(() => {
    printFrame.contentWindow.focus();
    printFrame.contentWindow.print();
  }, 250);
});

function renderRsvpLockUI(isLocked) {
  rsvpLockedBadge.classList.toggle("hidden", !isLocked);
  if (isLocked) {
    toggleRsvpLockBtn.className = "btn btn-primary btn-sm";
    toggleRsvpLockBtn.textContent = "🔓 פתח אישורי הגעה מחדש";
    rsvpLockHint.textContent =
      "אישורי ההגעה נעולים כרגע ברמת השרת — אורחים לא יכולים לשלוח או לשנות כמויות דרך הקישור האישי.";
  } else {
    toggleRsvpLockBtn.className = "btn btn-danger-outline btn-sm";
    toggleRsvpLockBtn.textContent = "🔒 נעל אישורי הגעה";
    rsvpLockHint.textContent =
      "כאשר אישורי ההגעה פתוחים, אורחים יכולים לאשר ולעדכן פרטים דרך הלינק האישי. נעילה חוסמת שינויים ברמת השרת.";
  }
}

toggleRsvpLockBtn.addEventListener("click", async () => {
  if (!currentWeddingId || !currentWeddingDoc) return;
  const currentlyLocked = Boolean(currentWeddingDoc.rsvpLocked);
  const nextLocked = !currentlyLocked;
  const msg = nextLocked
    ? "לנעול את אישורי ההגעה לחתונה זו? אורחים לא יוכלו לשלוח או לעדכן תשובות עד שתפתחו מחדש."
    : "לפתוח מחדש את אישורי ההגעה לחתונה זו?";
  if (!window.confirm(msg)) return;

  toggleRsvpLockBtn.disabled = true;
  try {
    const publicPayload = {
      badge: currentWeddingDoc.badge || "הזמנה לחתונה",
      coupleName1: currentWeddingDoc.coupleName1 || "חוגג",
      coupleName2: currentWeddingDoc.coupleName2 || "",
      subtitle: currentWeddingDoc.subtitle || "",
      eventDate: currentWeddingDoc.eventDate || "",
      eventTime: currentWeddingDoc.eventTime || "",
      venue: currentWeddingDoc.venue || "",
      wazeUrl: currentWeddingDoc.wazeUrl || "",
      footerText: currentWeddingDoc.footerText || "",
      inviteMode: currentWeddingDoc.inviteMode === "image" ? "image" : "text",
      showMetaWithImage: currentWeddingDoc.showMetaWithImage !== false,
      bitLink: currentWeddingDoc.bitLink || "",
      bitPhone: currentWeddingDoc.bitPhone || "",
      payboxLink: currentWeddingDoc.payboxLink || "",
      payboxPhone: currentWeddingDoc.payboxPhone || "",
      rsvpLocked: nextLocked,
      updatedAt: serverTimestamp()
    };
    await Promise.all([
      updateDoc(doc(db, "weddings", currentWeddingId), {
        rsvpLocked: nextLocked,
        updatedAt: serverTimestamp()
      }),
      setDoc(doc(db, "weddingPublic", currentWeddingId), publicPayload)
    ]);
    showFeedback(
      eventConfigFeedback,
      nextLocked ? "אישורי ההגעה ננעלו בהצלחה ברמת השרת 🔒" : "אישורי ההגעה נפתחו מחדש 🔓",
      false
    );
  } catch (err) {
    console.error("Toggle RSVP lock error:", err);
    showFeedback(eventConfigFeedback, "אירעה שגיאה בשינוי מצב הנעילה.", true);
  } finally {
    toggleRsvpLockBtn.disabled = false;
  }
});

// =========================================================================
// הרשאות לחתונה הפעילה (מנהל-על בלבד)
// =========================================================================

function renderWeddingAdminsList(emails) {
  adminsListEl.innerHTML = "";
  const safeEmails = Array.isArray(emails) ? emails : [];

  const superRow = document.createElement("div");
  superRow.className = "admin-row";
  const superEmail = document.createElement("span");
  superEmail.className = "admin-row-email";
  superEmail.textContent = SUPER_ADMIN_EMAIL;
  const superBadge = document.createElement("span");
  superBadge.className = "status-badge status-attending";
  superBadge.textContent = "מנהל מערכת (גישה לכל החתונות)";
  superRow.append(superEmail, superBadge);
  adminsListEl.appendChild(superRow);

  safeEmails.forEach((email) => {
    const row = document.createElement("div");
    row.className = "admin-row";
    const span = document.createElement("span");
    span.className = "admin-row-email";
    span.textContent = email;

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "btn btn-sm btn-danger-outline";
    removeBtn.textContent = "הסר הרשאה";
    removeBtn.addEventListener("click", async () => {
      if (!isSuperAdminUser || !currentWeddingId) return;
      if (!window.confirm(`להסיר את הגישה של ${email} מחתונה זו?`)) return;
      const nextEmails = safeEmails.filter((e) => e !== email);
      await updateDoc(doc(db, "weddings", currentWeddingId), {
        adminEmails: nextEmails,
        updatedAt: serverTimestamp()
      });
    });

    row.append(span, removeBtn);
    adminsListEl.appendChild(row);
  });
}

addAdminForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!isSuperAdminUser || !currentWeddingId || !currentWeddingDoc) return;
  adminManageFeedback.classList.add("hidden");

  const email = newAdminEmailInput.value.trim().toLowerCase();
  if (!isValidEmailAddress(email)) {
    showFeedback(adminManageFeedback, "אנא הזינו כתובת אימייל תקינה.", true);
    return;
  }
  if (email === SUPER_ADMIN_EMAIL) {
    showFeedback(adminManageFeedback, "מנהל המערכת כבר מחובר אוטומטית לכל החתונות.", false);
    return;
  }

  const existing = Array.isArray(currentWeddingDoc.adminEmails) ? currentWeddingDoc.adminEmails : [];
  if (existing.includes(email)) {
    showFeedback(adminManageFeedback, "האימייל הזה כבר מורשה לחתונה זו.", true);
    return;
  }

  addAdminBtn.disabled = true;
  try {
    await updateDoc(doc(db, "weddings", currentWeddingId), {
      adminEmails: [...existing, email],
      updatedAt: serverTimestamp()
    });
    newAdminEmailInput.value = "";
    showFeedback(adminManageFeedback, `${email} קיבל הרשאת ניהול לחתונה זו בלבד!`, false);
  } catch (err) {
    console.error("Add wedding admin error:", err);
    showFeedback(adminManageFeedback, "שגיאה בהוספת המייל המורשה.", true);
  } finally {
    addAdminBtn.disabled = false;
  }
});

// =========================================================================
// אימות Google וטעינת החתונות המורשות למשתמש
// =========================================================================

function showAuthView(viewName) {
  authOverlay.classList.remove("hidden");
  adminDashboard.classList.add("hidden");
  authCheckingView.classList.toggle("hidden", viewName !== "checking");
  authSigninView.classList.toggle("hidden", viewName !== "signin");
  authDeniedView.classList.toggle("hidden", viewName !== "denied");
}

googleSigninBtn.addEventListener("click", async () => {
  authErrorAlert.classList.add("hidden");
  googleSigninBtn.disabled = true;
  try {
    await signInWithPopup(auth, googleProvider);
  } catch (err) {
    console.error("Google Sign-In error:", err);
    if (err.code !== "auth/popup-closed-by-user") {
      authErrorAlert.textContent = "לא ניתן היה להשלים את ההתחברות עם Google.";
      authErrorAlert.classList.remove("hidden");
    }
  } finally {
    googleSigninBtn.disabled = false;
  }
});

async function handleSignOut() {
  stopAllListeners();
  currentWeddingId = null;
  currentWeddingDoc = null;
  accessibleWeddings = [];
  await signOut(auth).catch(() => {});
}

signoutBtn.addEventListener("click", handleSignOut);
authSwitchAccountBtn.addEventListener("click", handleSignOut);

onAuthStateChanged(auth, (user) => {
  stopAllListeners();
  currentUser = user;
  currentWeddingId = null;
  currentWeddingDoc = null;
  accessibleWeddings = [];

  if (!user || user.isAnonymous || !user.email || !user.emailVerified) {
    showAuthView("signin");
    return;
  }

  showAuthView("checking");
  const normalizedEmail = user.email.toLowerCase();
  isSuperAdminUser = normalizedEmail === SUPER_ADMIN_EMAIL;
  adminUserEmailEl.textContent = user.email;

  // מנהל-על טוען את כל החתונות; כל משתמש אחר טוען אך ורק חתונות שבהן המייל שלו מורשה
  const weddingsQuery = isSuperAdminUser
    ? collection(db, "weddings")
    : query(collection(db, "weddings"), where("adminEmails", "array-contains", normalizedEmail));

  unsubscribeWeddingsList = onSnapshot(
    weddingsQuery,
    (snapshot) => {
      const list = [];
      snapshot.forEach((docSnap) => list.push({ id: docSnap.id, ...docSnap.data() }));
      list.sort((a, b) => {
        const tA = a.createdAt?.toMillis ? a.createdAt.toMillis() : Number.MAX_SAFE_INTEGER;
        const tB = b.createdAt?.toMillis ? b.createdAt.toMillis() : Number.MAX_SAFE_INTEGER;
        return tB - tA;
      });
      accessibleWeddings = list;
      renderWeddingSwitcher();
    },
    (error) => {
      console.error("Weddings query error:", error);
      authDeniedText.textContent = `אין לחשבון ${user.email} הרשאת גישה.`;
      showAuthView("denied");
    }
  );

  // האזנה לסטטוס מנוע הוואטסאפ הכללי (האם השרת במחשב דלוק)
  unsubscribeEngineStatus = onSnapshot(
    doc(db, "system", "whatsappStatus"),
    (snap) => {
      engineStatusDoc = snap.exists() ? snap.data() : null;
      renderSenderStatus();
    },
    () => {
      engineStatusDoc = null;
      renderSenderStatus();
    }
  );

  senderCheckInterval = setInterval(renderSenderStatus, 10000);
});
  