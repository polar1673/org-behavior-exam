/* ==================== EXAM PLATFORM ENGINE (VANILLA ES6+) ==================== */
const DATA_URL = "data/exam-data.json";
const LOGO_SRC = (typeof window !== "undefined" && window.__INLINE_LOGO_SRC__)
  ? window.__INLINE_LOGO_SRC__
  : "assets/logo.png";
const LETTERS = ["أ", "ب", "ج", "د"];

let APP_CONFIG = {
  courseName: "السلوك الإداري",
  courseSubtitle: "الفرقة الأولى • كلية التجارة جامعة بنها",
  courseCode: "OB",
  storageKey: "ob_polar_state_v1",
  mockDurationSec: 7200,
  mockQuestionCount: 40,
  csvFilename: "نتائج_امتحان_السلوك_الإداري.csv",
  apiUrl: ""
};

let UNITS = [];
let UNIT_BY_ID = {};
let QUESTIONS = [];
let MOCK_IDS = [];
let ESSAYS = [];
let Q_BY_ID = {};
let ESSAY_BY_ID = {};
let MOCK_ID_SET = new Set();

let API_URL = "";
let STORAGE_KEY = APP_CONFIG.storageKey;
let MOCK_TOTAL = 0;
let MOCK_DURATION_SEC = APP_CONFIG.mockDurationSec;

function isCloudConfigured_() {
  return typeof API_URL === "string" && /^https?:\/\//i.test(API_URL.trim());
}

function toNum_(val, fallback) {
  const n = Number(val);
  return Number.isFinite(n) ? n : (fallback === undefined ? 0 : fallback);
}

function isPlainObj_(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function handleCardKey_(e, fn) {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    fn();
  }
}

function generateClientId_() {
  return "u_" + Math.random().toString(36).slice(2, 10) + "_" + Date.now().toString(36);
}

function getUnitKey_(unit) {
  if (unit && unit.key) return String(unit.key);
  return "unit" + String(unit ? unit.id : 0);
}

function getUnitShortName_(unit) {
  if (!unit || !unit.name) return "وحدة";
  const parts = String(unit.name).split(":");
  return parts[0].trim();
}

function createDefaultState_() {
  return {
    theme: "dark",
    studentName: "",
    clientId: generateClientId_(),
    lastAutoSyncedCount: 0,
    bestSyncedScore: 0,
    skipNamePrompt: false,
    resetAt: 0,
    stateUpdatedAt: 0,
    trainAns: {},
    essayAns: {},
    essayDrafts: {},
    mistakes: {},
    mock: null
  };
}

let state = createDefaultState_();
let homeUnit = "all"; // 'all' | 'pri1' | unit.id (number)
let homeType = "all"; // 'all' | 'mcq' | 'tf'

let session = {
  mode: "train",
  title: "",
  customBaseTitle: "صمّم امتحانك",
  list: [],
  idx: 0,
  timerHandle: null,
  reviewItems: [],
  retryAns: {},
  customAns: {},
  customDurationSec: 0,
  customEndsAt: null,
  customTimerHandle: null
};

let customConfig = {
  unitIds: new Set(),
  count: "all", // '10' | '20' | '30' | 'all'
  type: "all",  // 'all' | 'mcq' | 'tf'
  shuffle: true,
  timerMins: 0
};

let lastWeakestUnitId = null;

let essayIdx = 0;
let essayCardFilter = "all"; // 'all' | unit.id (number)
const essayOptionOrder = {};
let modalCallback = null;

/* ==================== UNIT BREAKDOWN HELPERS ==================== */
function computeUnitBreakdown_(questionsList, ansMap, onlyAnswered) {
  return UNITS.map(u => {
    let ok = 0;
    let solved = 0;
    let total = 0;
    questionsList.forEach(q => {
      if (q.unit !== u.id) return;
      total++;
      const ch = ansMap ? ansMap[q.id] : undefined;
      if (ch !== undefined) {
        solved++;
        if (ch === q.ans) ok++;
      }
    });
    return {
      id: u.id,
      key: getUnitKey_(u),
      name: u.name,
      shortName: getUnitShortName_(u),
      ok,
      solved,
      total,
      denom: onlyAnswered ? solved : total
    };
  });
}

function buildUnitScoresMap_(breakdown) {
  const map = {};
  breakdown.forEach(b => {
    map[b.key] = {
      id: b.id,
      name: b.name,
      shortName: b.shortName,
      ok: b.ok,
      solved: b.solved,
      total: b.total
    };
  });
  return map;
}

function formatUnitScoresText_(row, fallbackBreakdownList) {
  if (isPlainObj_(row.unitScores)) {
    const parts = [];
    UNITS.forEach(u => {
      const key = getUnitKey_(u);
      const entry = row.unitScores[key];
      if (entry === undefined) return;
      const shortName = getUnitShortName_(u);
      if (typeof entry === "number") {
        parts.push(`${shortName}: ${toNum_(entry, 0)}`);
      } else if (isPlainObj_(entry)) {
        const ok = toNum_(entry.ok, 0);
        const tot = toNum_(entry.total, 0);
        parts.push(tot > 0 ? `${shortName}: ${ok}/${tot}` : `${shortName}: ${ok}`);
      }
    });
    if (parts.length) return parts.join(" • ");
  }
  if (Array.isArray(fallbackBreakdownList) && fallbackBreakdownList.length) {
    return fallbackBreakdownList.map(b => `${b.shortName}: ${b.ok}/${b.denom}`).join(" • ");
  }
  return "";
}

function getRowUnitScoreCell_(row, unit) {
  const key = getUnitKey_(unit);
  if (isPlainObj_(row.unitScores) && row.unitScores[key] !== undefined) {
    const entry = row.unitScores[key];
    if (typeof entry === "number") return `${toNum_(entry, 0)}`;
    if (isPlainObj_(entry)) {
      const ok = toNum_(entry.ok, 0);
      const tot = toNum_(entry.total, 0);
      return tot > 0 ? `${ok} / ${tot}` : `${ok}`;
    }
  }
  return "—";
}

function formatDurationLabel_(sec) {
  const mins = Math.max(1, Math.round(sec / 60));
  if (mins === 60) return "ساعة (60 دقيقة)";
  if (mins === 120) return "ساعتان (120 دقيقة)";
  return `${mins} دقيقة`;
}

function formatQuestionsCount_(n) {
  if (n === 1) return "سؤال واحد";
  if (n === 2) return "سؤالان";
  if (n >= 3 && n <= 10) return `${n} أسئلة`;
  return `${n} سؤالاً`;
}

/* ==================== INIT, VALIDATION & STORAGE ==================== */
function sanitizeState_(rawObj) {
  let repaired = false;
  const clean = createDefaultState_();

  if (!isPlainObj_(rawObj)) {
    return { state: clean, repaired: rawObj !== null && rawObj !== undefined };
  }

  if (rawObj.theme === "dark" || rawObj.theme === "light") clean.theme = rawObj.theme;
  else if (rawObj.theme !== undefined) repaired = true;

  if (typeof rawObj.studentName === "string") clean.studentName = rawObj.studentName.slice(0, 50);
  else if (rawObj.studentName !== undefined) repaired = true;

  if (typeof rawObj.clientId === "string" && rawObj.clientId.trim().length > 0) {
    clean.clientId = rawObj.clientId.trim();
  } else {
    repaired = true;
  }

  if (typeof rawObj.lastAutoSyncedCount === "number" && Number.isFinite(rawObj.lastAutoSyncedCount) && rawObj.lastAutoSyncedCount >= 0) {
    clean.lastAutoSyncedCount = Math.floor(rawObj.lastAutoSyncedCount);
  } else if (rawObj.lastAutoSyncedCount !== undefined) {
    repaired = true;
  }

  if (typeof rawObj.bestSyncedScore === "number" && Number.isFinite(rawObj.bestSyncedScore) && rawObj.bestSyncedScore >= 0) {
    clean.bestSyncedScore = Math.floor(rawObj.bestSyncedScore);
  } else if (rawObj.bestSyncedScore !== undefined) {
    repaired = true;
  }

  if (typeof rawObj.skipNamePrompt === "boolean") clean.skipNamePrompt = rawObj.skipNamePrompt;
  else if (rawObj.skipNamePrompt !== undefined) repaired = true;

  if (typeof rawObj.resetAt === "number" && Number.isFinite(rawObj.resetAt) && rawObj.resetAt >= 0) {
    clean.resetAt = rawObj.resetAt;
  }
  if (typeof rawObj.stateUpdatedAt === "number" && Number.isFinite(rawObj.stateUpdatedAt) && rawObj.stateUpdatedAt >= 0) {
    clean.stateUpdatedAt = rawObj.stateUpdatedAt;
  }

  if (isPlainObj_(rawObj.trainAns)) {
    Object.keys(rawObj.trainAns).forEach(id => {
      const q = Q_BY_ID[id];
      const v = rawObj.trainAns[id];
      if (q && Number.isInteger(v) && v >= 0 && v < q.opts.length) {
        clean.trainAns[id] = v;
      } else {
        repaired = true;
      }
    });
  } else if (rawObj.trainAns !== undefined) {
    repaired = true;
  }

  if (isPlainObj_(rawObj.essayAns)) {
    Object.keys(rawObj.essayAns).forEach(id => {
      const e = ESSAY_BY_ID[id];
      const v = rawObj.essayAns[id];
      if (e && Number.isInteger(v) && v >= 0 && v < e.mcq_opts.length) {
        clean.essayAns[id] = v;
      } else {
        repaired = true;
      }
    });
  } else if (rawObj.essayAns !== undefined) {
    repaired = true;
  }

  if (isPlainObj_(rawObj.mistakes)) {
    Object.keys(rawObj.mistakes).forEach(id => {
      if (Q_BY_ID[id] && rawObj.mistakes[id] === true) {
        clean.mistakes[id] = true;
      } else {
        repaired = true;
      }
    });
  } else if (rawObj.mistakes !== undefined) {
    repaired = true;
  }

  if (isPlainObj_(rawObj.essayDrafts)) {
    Object.keys(rawObj.essayDrafts).forEach(id => {
      const v = rawObj.essayDrafts[id];
      if (ESSAY_BY_ID[id] && typeof v === "string" && v.trim().length > 0) {
        clean.essayDrafts[id] = v;
      } else {
        repaired = true;
      }
    });
  } else if (rawObj.essayDrafts !== undefined) {
    repaired = true;
  }

  if (rawObj.mock === null || rawObj.mock === undefined) {
    clean.mock = null;
  } else if (!isPlainObj_(rawObj.mock)) {
    clean.mock = null;
    repaired = true;
  } else {
    const m = rawObj.mock;
    const cm = {
      ans: {},
      flags: {},
      idx: 0,
      mockTotal: Number.isInteger(m.mockTotal) ? m.mockTotal : 0,
      remainingSec: MOCK_DURATION_SEC,
      endsAt: null,
      submitted: false
    };

    if (isPlainObj_(m.ans)) {
      Object.keys(m.ans).forEach(id => {
        const q = Q_BY_ID[id];
        const v = m.ans[id];
        if (MOCK_ID_SET.has(id) && q && Number.isInteger(v) && v >= 0 && v < q.opts.length) {
          cm.ans[id] = v;
        } else {
          repaired = true;
        }
      });
    } else if (m.ans !== undefined) {
      repaired = true;
    }

    if (isPlainObj_(m.flags)) {
      Object.keys(m.flags).forEach(id => {
        if (MOCK_ID_SET.has(id) && m.flags[id] === true) {
          cm.flags[id] = true;
        } else {
          repaired = true;
        }
      });
    } else if (m.flags !== undefined) {
      repaired = true;
    }

    if (Number.isInteger(m.idx) && m.idx >= 0 && m.idx < MOCK_TOTAL) {
      cm.idx = m.idx;
    } else if (typeof m.idx === "number" && Number.isFinite(m.idx) && MOCK_TOTAL > 0) {
      cm.idx = Math.max(0, Math.min(MOCK_TOTAL - 1, Math.floor(m.idx)));
      repaired = true;
    }

    if (typeof m.submitted === "boolean") {
      cm.submitted = m.submitted;
    } else if (m.submitted !== undefined) {
      repaired = true;
    }

    if (cm.submitted) {
      cm.remainingSec = 0;
      cm.endsAt = (typeof m.endsAt === "number" && Number.isFinite(m.endsAt) && m.endsAt > 0) ? m.endsAt : Date.now();
    } else if (typeof m.endsAt === "number" && Number.isFinite(m.endsAt) && m.endsAt > 0) {
      cm.endsAt = m.endsAt;
      cm.remainingSec = Math.max(0, Math.min(MOCK_DURATION_SEC, Math.ceil((m.endsAt - Date.now()) / 1000)));
    } else if (typeof m.remainingSec === "number" && Number.isFinite(m.remainingSec)) {
      repaired = true;
      if (m.remainingSec <= 0) {
        cm.remainingSec = 0;
        cm.endsAt = Date.now() - 1000;
      } else {
        const clamped = Math.min(MOCK_DURATION_SEC, Math.round(m.remainingSec));
        cm.remainingSec = clamped;
        cm.endsAt = Date.now() + clamped * 1000;
      }
    } else {
      repaired = true;
      cm.remainingSec = MOCK_DURATION_SEC;
      cm.endsAt = Date.now() + MOCK_DURATION_SEC * 1000;
    }

    clean.mock = cm;
  }

  return { state: clean, repaired };
}

function loadState() {
  let raw = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch (e) {}

  if (!raw) {
    state = createDefaultState_();
    saveState(true);
    return;
  }

  let parsed = null;
  let parseFailed = false;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    parseFailed = true;
  }

  const res = sanitizeState_(parseFailed ? null : parsed);
  state = res.state;
  if (parseFailed || res.repaired) {
    saveState(true);
  }
}

function saveState(force) {
  try {
    if (!force) {
      const diskRaw = localStorage.getItem(STORAGE_KEY);
      if (diskRaw) {
        try {
          const disk = JSON.parse(diskRaw);
          if (isPlainObj_(disk) && toNum_(disk.resetAt, 0) > toNum_(state.resetAt, 0)) {
            syncFromStorageRaw_(diskRaw);
            return false;
          }
        } catch (e) {}
      }
    }
    state.stateUpdatedAt = Date.now();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch (e) {
    return false;
  }
}

function syncFromStorageRaw_(raw) {
  let parsed = null;
  if (raw) {
    try { parsed = JSON.parse(raw); } catch (e) { parsed = null; }
  }
  const res = sanitizeState_(parsed);
  state = res.state;

  applyTheme();
  const nameInp = document.getElementById("studentNameInput");
  if (nameInp && nameInp.value !== (state.studentName || "")) {
    nameInp.value = state.studentName || "";
  }
  refreshVisibleView_();
}

function refreshVisibleView_() {
  const homeActive = document.getElementById("view-home").classList.contains("active");
  const customActive = document.getElementById("view-custom") && document.getElementById("view-custom").classList.contains("active");
  const quizActive = document.getElementById("view-quiz").classList.contains("active");
  const essayActive = document.getElementById("view-essay").classList.contains("active");
  const resultActive = document.getElementById("view-result").classList.contains("active");

  if (homeActive) {
    buildHomeFilters();
    updateHomeUI();
  } else if (customActive) {
    renderCustomBuilder_();
  } else if (quizActive) {
    if (session.mode === "mock") {
      if (!state.mock || state.mock.submitted) {
        stopTimer();
        closeModal();
        goHome();
        return;
      }
      if (getMockRemainingSec_() <= 0) {
        submitMockExam(true);
        return;
      }
      session.idx = Math.min(Math.max(0, state.mock.idx || 0), Math.max(0, session.list.length - 1));
      renderQuiz();
      startMockTimer();
    } else if (session.mode === "train" || session.mode === "custom") {
      renderQuiz();
    } else if (session.mode === "mistakes") {
      session.list = QUESTIONS.filter(q => state.mistakes[q.id]);
      if (!session.list.length) {
        goHome();
        return;
      }
      session.idx = Math.min(session.idx, session.list.length - 1);
      renderQuiz();
    }
  } else if (essayActive) {
    renderEssayMcq();
    renderEssayCards();
  } else if (resultActive) {
    const name = (state.studentName || "").trim() || "طالب كلية التجارة — جامعة بنها";
    document.getElementById("certStudent").textContent = name;
  }

  ensureMockWatchdog_();
}

window.addEventListener("storage", e => {
  if (e.key !== null && e.key !== STORAGE_KEY) return;
  syncFromStorageRaw_(e.newValue);
});

function initLogos() {
  ["hdrLogo", "heroLogo", "ftrLogo", "certLogo", "qzWmImg", "emWmImg", "qzCornerLogo", "emCornerLogo", "lbCornerLogo", "admCornerLogo", "customCornerLogo"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.src = LOGO_SRC;
  });
}

function applyBrandingFromConfig_() {
  const course = APP_CONFIG.courseName || "السلوك الإداري";
  const subtitle = APP_CONFIG.courseSubtitle || "الفرقة الأولى • كلية التجارة جامعة بنها";
  const code = APP_CONFIG.courseCode || "";

  document.title = `${course} | made by polar`;
  const hdrTitle = document.getElementById("hdrCourseTitle");
  if (hdrTitle) hdrTitle.textContent = course;
  const heroTitle = document.getElementById("heroCourseTitle");
  if (heroTitle) heroTitle.textContent = `امتحان ${course} الشامل`;
  const heroSub = document.getElementById("heroCourseSubtitle");
  if (heroSub) heroSub.textContent = code ? `${subtitle} (${code})` : subtitle;
  const certKicker = document.getElementById("certKicker");
  if (certKicker) certKicker.textContent = `شهادة نتيجة امتحان ${course}`;

  const durBadge = document.getElementById("mockDurationBadge");
  if (durBadge) durBadge.textContent = formatDurationLabel_(MOCK_DURATION_SEC);
  const mockCntBadge = document.getElementById("mockCountBadge");
  if (mockCntBadge) mockCntBadge.textContent = formatQuestionsCount_(MOCK_TOTAL);
  const trainCntBadge = document.getElementById("trainCountBadge");
  if (trainCntBadge) trainCntBadge.textContent = formatQuestionsCount_(QUESTIONS.length);
  const essayCntBadge = document.getElementById("essayCountBadge");
  if (essayCntBadge) essayCntBadge.textContent = formatQuestionsCount_(ESSAYS.length);

  const mockDesc = document.getElementById("mockDesc");
  if (mockDesc) {
    mockDesc.textContent = `محاكاة شاملة عبر ${UNITS.length} وحدات دراسية (${formatQuestionsCount_(MOCK_TOTAL)}) بتايمر رسمي وشهادة نتيجة فورية وتفصيل درجات كل وحدة.`;
  }

  const tabEssMcq = document.getElementById("tabEssMcq");
  if (tabEssMcq) tabEssMcq.textContent = `تدريب اختياري لحفظ المقالي (${formatQuestionsCount_(ESSAYS.length)})`;
  const tabEssCards = document.getElementById("tabEssCards");
  if (tabEssCards) tabEssCards.textContent = `كتابة الحل والبطاقات النموذجية (${formatQuestionsCount_(ESSAYS.length)})`;

  const tabLbMock = document.getElementById("tabLbMock");
  if (tabLbMock) tabLbMock.textContent = `أفضل 10 — محاكاة الكلية (${formatQuestionsCount_(MOCK_TOTAL)})`;
  const tabLbTrain = document.getElementById("tabLbTrain");
  if (tabLbTrain) tabLbTrain.textContent = `أفضل 10 — التدريب الشامل (${formatQuestionsCount_(QUESTIONS.length)})`;

  const adminFilterMock = document.querySelector('#adminExamFilter option[value="محاكاة امتحان الكلية"]');
  if (adminFilterMock) adminFilterMock.textContent = `محاكاة امتحان الكلية (${formatQuestionsCount_(MOCK_TOTAL)})`;
}

function applyTheme() {
  document.documentElement.setAttribute("data-theme", state.theme);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute("content", state.theme === "light" ? "#F8F4EA" : "#09090B");
  const btn = document.getElementById("themeBtn");
  if (btn) btn.textContent = state.theme === "dark" ? "نهاري" : "ليلي";
}

function toggleTheme() {
  state.theme = state.theme === "dark" ? "light" : "dark";
  applyTheme();
  saveState();
}

function prefersReducedMotion_() {
  return typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/* ==================== VIEWS & HOME ==================== */
function showView(name, dir) {
  if (name !== "quiz") {
    stopCustomTimer_();
  }
  const direction = dir || (name === "home" ? "bwd" : "fwd");
  document.querySelectorAll(".view").forEach(v => {
    v.classList.remove("active", "view-enter-fwd", "view-enter-bwd");
  });
  const target = document.getElementById("view-" + name);
  if (target) {
    void target.offsetWidth;
    target.classList.add("active");
    if (!prefersReducedMotion_()) {
      target.classList.add(direction === "bwd" ? "view-enter-bwd" : "view-enter-fwd");
    }
  }
  document.getElementById("homeNavBtn").style.display = name === "home" ? "none" : "inline-flex";
  ensureMockWatchdog_();
  window.scrollTo({ top: 0, behavior: prefersReducedMotion_() ? "auto" : "smooth" });
}

function goHome() {
  updateHomeUI();
  showView("home");
}

function buildHomeFilters() {
  const host = document.getElementById("homeUnitChips");
  if (!host) return;
  const pri1Cnt = QUESTIONS.filter(q => q.pri === 1).length;
  const baseChips = [
    { val: "all", label: `الكل (${QUESTIONS.length})` }
  ];
  if (pri1Cnt > 0) {
    baseChips.push({ val: "pri1", label: `أسئلة مهمة (${pri1Cnt})` });
  }

  let html = "";
  baseChips.forEach(c => {
    html += `<button class="chip ${homeUnit === c.val ? 'active' : ''}" onclick="setHomeUnit('${c.val}')">${escapeHtml(c.label)}</button>`;
  });
  UNITS.forEach(u => {
    const cnt = QUESTIONS.filter(q => q.unit === u.id).length;
    html += `<button class="chip ${homeUnit === u.id ? 'active' : ''}" onclick="setHomeUnit(${u.id})">${escapeHtml(u.name)} (${cnt})</button>`;
  });
  host.innerHTML = html;
  updateHomeFilterCount();
}

function setHomeUnit(val) {
  homeUnit = val;
  buildHomeFilters();
}

function setHomeType(t) {
  homeType = t;
  document.querySelectorAll("#homeTypeChips .chip").forEach(b => {
    b.classList.toggle("active", b.dataset.type === t);
  });
  updateHomeFilterCount();
}

function getFilteredTrainingList() {
  return orderMcqThenTf(QUESTIONS, false);
}

function updateHomeFilterCount() {
  const n = getFilteredTrainingList().length;
  const el = document.getElementById("homeFilterCount");
  if (el) el.textContent = `الأسئلة المطابقة: ${formatQuestionsCount_(n)} (بترتيب ثابت)`;
}

function updateHomeUI() {
  const solvedIds = Object.keys(state.trainAns).filter(id => Q_BY_ID[id]);
  let ok = 0;
  solvedIds.forEach(id => { if (state.trainAns[id] === Q_BY_ID[id].ans) ok++; });
  const acc = solvedIds.length ? Math.round((ok / solvedIds.length) * 100) : 0;
  const wrongCnt = Object.keys(state.mistakes).filter(id => Q_BY_ID[id]).length;
  const essaySolved = Object.keys(state.essayAns).filter(id => ESSAY_BY_ID[id]).length;

  document.getElementById("stSolved").textContent = `${solvedIds.length} / ${QUESTIONS.length}`;
  document.getElementById("stAcc").textContent = `${acc}%`;
  document.getElementById("stWrong").textContent = wrongCnt;
  document.getElementById("stEssay").textContent = `${essaySolved} / ${ESSAYS.length}`;
  document.getElementById("mistakesBadge").textContent = `${wrongCnt} أخطاء`;

  const cloudReady = isCloudConfigured_();
  const nameLbl = document.getElementById("studentNameLabel");
  if (nameLbl) {
    nameLbl.textContent = cloudReady
      ? "اسم الطالب (اختياري — للدخول في لوحة الشرف وشهادة النتيجة):"
      : "اسم الطالب (اختياري — يظهر في شهادة النتيجة):";
  }
  const lbHomeSub = document.getElementById("lbHomeSub");
  if (lbHomeSub) {
    lbHomeSub.textContent = cloudReady
      ? `أفضل 10 في محاكاة الكلية (${formatQuestionsCount_(MOCK_TOTAL)}) + أفضل 10 في التدريب الشامل (${formatQuestionsCount_(QUESTIONS.length)}) — تنافس على المركز الأول.`
      : "وضع العمل المحلي مفعّل — يتم حفظ نتائجك على جهازك مباشرة.";
  }

  updateMockCtaText_();
  updateHomeFilterCount();
}

function updateMockCtaText_() {
  const mockCta = document.getElementById("mockCta");
  if (!mockCta) return;
  if (state.mock && !state.mock.submitted) {
    const rem = getMockRemainingSec_();
    if (rem > 0) {
      mockCta.textContent = `استكمال المحاكاة الجارية (${formatTime(rem)}) ←`;
    } else {
      mockCta.textContent = "انتهى وقت المحاكاة — عرض النتيجة ←";
    }
  } else {
    mockCta.textContent = "ابدأ المحاكاة الآن ←";
  }
}

/* ==================== QUIZ ENGINE ==================== */
function startTraining() {
  const list = getFilteredTrainingList();
  if (!list.length) {
    openInfoModal("لا توجد أسئلة مطابقة", "جرّب تغيير فلتر الوحدة أو نوع السؤال لعرض الأسئلة المتاحة.");
    return;
  }
  if (!(state.studentName || "").trim() && !state.skipNamePrompt) {
    const msg = isCloudConfigured_()
      ? "اكتب اسمك الثلاثي ليتم حفظ درجتك تلقائياً في لوحة الشرف، أو ادخل مباشرة بدون اسم:"
      : "اكتب اسمك ليظهر في شهادة النتيجة، أو ادخل مباشرة بدون اسم:";
    openPromptModal(
      "اسمك (اختياري)",
      msg,
      "اكتب اسمك هنا...",
      "text",
      val => {
        const clean = (val || "").trim().slice(0, 50);
        if (clean) {
          state.studentName = clean;
          state.skipNamePrompt = false;
          const inp = document.getElementById("studentNameInput");
          if (inp) inp.value = clean;
          saveState();
        }
        launchTrainingNow_(list);
      },
      "ابدأ التدريب",
      "الدخول بدون اسم",
      () => {
        state.skipNamePrompt = true;
        saveState();
        launchTrainingNow_(list);
      },
      50
    );
    return;
  }
  launchTrainingNow_(list);
}

function launchTrainingNow_(list) {
  stopCustomTimer_();
  session.mode = "train";
  session.list = list;
  let lbl = "التدريب الشامل";
  if (homeUnit === "pri1") lbl = "أسئلة مهمة";
  else if (typeof homeUnit === "number" && UNIT_BY_ID[homeUnit]) lbl = UNIT_BY_ID[homeUnit].name;
  session.title = lbl;

  const firstUn = list.findIndex(q => state.trainAns[q.id] === undefined);
  session.idx = firstUn >= 0 ? firstUn : 0;

  showView("quiz");
  renderQuiz();
  fetchRankBench_(false);
}

function startMistakesMode() {
  const list = orderMcqThenTf(QUESTIONS.filter(q => state.mistakes[q.id]), false);
  if (!list.length) {
    openInfoModal("لا توجد أخطاء مسجلة", "ممتاز! ليس لديك أي أخطاء محفوظة حالياً للمراجعة. أي سؤال تخطئ فيه في التدريب أو المحاكاة سيظهر هنا تلقائياً.");
    return;
  }
  stopCustomTimer_();
  session.mode = "mistakes";
  session.title = "مراجعة أخطائي";
  session.list = list;
  session.idx = 0;
  session.retryAns = {};
  showView("quiz");
  renderQuiz();
}

/* ==================== CUSTOM QUIZ BUILDER ==================== */
function openCustomBuilder() {
  if (!customConfig.unitIds.size && UNITS.length) {
    customConfig.unitIds = new Set(UNITS.map(u => u.id));
  }
  renderCustomBuilder_();
  showView("custom");
}

function renderCustomBuilder_() {
  buildCustomUnitChips_();
  document.querySelectorAll("#customCountChips .chip").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.count === customConfig.count);
  });
  document.querySelectorAll("#customTypeChips .chip").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.type === customConfig.type);
  });
  const shufEl = document.getElementById("customShuffleToggle");
  if (shufEl) shufEl.checked = !!customConfig.shuffle;

  const timerInp = document.getElementById("customTimerInput");
  if (timerInp) timerInp.value = String(customConfig.timerMins || 0);
  syncCustomTimerPresetChips_();
  updateCustomSummary_();
}

function buildCustomUnitChips_() {
  const host = document.getElementById("customUnitChips");
  if (!host) return;
  let html = "";
  UNITS.forEach(u => {
    const cnt = QUESTIONS.filter(q => q.unit === u.id).length;
    const isSel = customConfig.unitIds.has(u.id);
    html += `<button type="button" class="chip unit-chip ${isSel ? 'active' : ''}" data-unit-id="${u.id}" aria-pressed="${isSel}" onclick="toggleCustomUnit(${u.id})">
      <span class="chip-check" aria-hidden="true">${isSel ? '✓' : '○'}</span>
      <span>${escapeHtml(u.name)} (${cnt})</span>
    </button>`;
  });
  host.innerHTML = html || `<span style="font-size:0.84rem;color:var(--text-muted);">لا توجد وحدات متاحة.</span>`;
}

function toggleCustomUnit(unitId) {
  if (customConfig.unitIds.has(unitId)) customConfig.unitIds.delete(unitId);
  else customConfig.unitIds.add(unitId);
  buildCustomUnitChips_();
  updateCustomSummary_();
}

function customSelectAllUnits(selectAll) {
  customConfig.unitIds = selectAll ? new Set(UNITS.map(u => u.id)) : new Set();
  buildCustomUnitChips_();
  updateCustomSummary_();
}

function setCustomCount(val) {
  customConfig.count = val === "all" ? "all" : String(val);
  document.querySelectorAll("#customCountChips .chip").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.count === customConfig.count);
  });
  updateCustomSummary_();
}

function setCustomType(t) {
  customConfig.type = (t === "mcq" || t === "tf") ? t : "all";
  document.querySelectorAll("#customTypeChips .chip").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.type === customConfig.type);
  });
  updateCustomSummary_();
}

function setCustomShuffle(checked) {
  customConfig.shuffle = !!checked;
}

function syncCustomTimerPresetChips_() {
  const mins = Math.max(0, Math.round(toNum_(customConfig.timerMins, 0)));
  document.querySelectorAll("#customTimerChips .chip").forEach(btn => {
    btn.classList.toggle("active", Number(btn.dataset.mins) === mins);
  });
}

function setCustomTimerPreset(mins) {
  const clamped = Math.max(0, Math.min(180, Math.round(toNum_(mins, 0))));
  customConfig.timerMins = clamped;
  const inp = document.getElementById("customTimerInput");
  if (inp) inp.value = String(clamped);
  syncCustomTimerPresetChips_();
  updateCustomSummary_();
}

function onCustomTimerInput(val) {
  const parsed = parseInt(val, 10);
  const clamped = Number.isFinite(parsed) ? Math.max(0, Math.min(180, parsed)) : 0;
  customConfig.timerMins = clamped;
  syncCustomTimerPresetChips_();
  updateCustomSummary_();
}

function getCustomFilteredQuestions_() {
  return QUESTIONS.filter(q => {
    if (!customConfig.unitIds.has(q.unit)) return false;
    if (customConfig.type === "mcq" && q.tf) return false;
    if (customConfig.type === "tf" && !q.tf) return false;
    return true;
  });
}

function updateCustomSummary_() {
  const match = getCustomFilteredQuestions_().length;
  const targetCount = customConfig.count === "all" ? match : Math.min(match, Math.max(1, parseInt(customConfig.count, 10) || match));
  const matchEl = document.getElementById("customMatchCount");
  const sessEl = document.getElementById("customSessionCount");
  const timerEl = document.getElementById("customTimerSummary");
  const warnEl = document.getElementById("customWarnText");
  const startBtn = document.getElementById("startCustomQuizBtn");

  if (matchEl) matchEl.textContent = formatQuestionsCount_(match);
  if (sessEl) sessEl.textContent = targetCount > 0 ? formatQuestionsCount_(targetCount) : "0 سؤال";
  if (timerEl) {
    const m = Math.max(0, Math.round(toNum_(customConfig.timerMins, 0)));
    timerEl.textContent = m > 0 ? `${m} دقيقة` : "بدون مؤقت";
  }

  let warn = "";
  if (customConfig.unitIds.size === 0) {
    warn = "اختر وحدة دراسية واحدة على الأقل لبدء الامتحان.";
  } else if (match === 0) {
    warn = "لا توجد أسئلة مطابقة للوحدات أو نوع السؤال المحدد. جرّب تعديل الاختيارات.";
  }

  if (warnEl) {
    warnEl.style.display = warn ? "block" : "none";
    warnEl.textContent = warn;
  }
  if (startBtn) startBtn.disabled = !!(warn || targetCount === 0);
}

function shuffleArray_(arr) {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

function orderMcqThenTf(list, shuffleWithinGroups) {
  const src = Array.isArray(list) ? list : [];
  const mcqs = src.filter(q => q && !q.tf);
  const tfs = src.filter(q => q && q.tf === true);
  const orderedMcqs = shuffleWithinGroups ? shuffleArray_(mcqs) : mcqs;
  const orderedTfs = shuffleWithinGroups ? shuffleArray_(tfs) : tfs;
  return orderedMcqs.concat(orderedTfs);
}

function startCustomQuiz() {
  const matched = getCustomFilteredQuestions_();
  if (!matched.length) {
    openInfoModal("لا توجد أسئلة مطابقة", "اختر وحدة دراسية واحدة على الأقل وتأكد من وجود أسئلة مطابقة لنوع السؤال المختار.");
    return;
  }
  let pool;
  if (customConfig.count !== "all") {
    const limit = Math.max(1, parseInt(customConfig.count, 10) || matched.length);
    const mcqs = matched.filter(q => q && !q.tf);
    const tfs = matched.filter(q => q && q.tf === true);
    const orderedMcqs = customConfig.shuffle ? shuffleArray_(mcqs) : mcqs;
    const orderedTfs = customConfig.shuffle ? shuffleArray_(tfs) : tfs;
    if (customConfig.type === "all" && orderedMcqs.length > 0 && orderedTfs.length > 0 && limit >= 2 && limit < matched.length) {
      let tfCount = Math.round((limit * orderedTfs.length) / matched.length);
      tfCount = Math.max(1, Math.min(orderedTfs.length, Math.min(limit - 1, tfCount)));
      let mcqCount = limit - tfCount;
      if (mcqCount > orderedMcqs.length) {
        mcqCount = orderedMcqs.length;
        tfCount = Math.min(orderedTfs.length, limit - mcqCount);
      }
      pool = orderedMcqs.slice(0, mcqCount).concat(orderedTfs.slice(0, tfCount));
    } else {
      pool = orderedMcqs.concat(orderedTfs).slice(0, limit);
    }
  } else {
    pool = orderMcqThenTf(matched, !!customConfig.shuffle);
  }
  pool = orderMcqThenTf(pool, false);

  const mins = Math.max(0, Math.min(180, Math.round(toNum_(customConfig.timerMins, 0))));
  const durationSec = mins * 60;

  stopCustomTimer_();
  session.mode = "custom";
  session.customBaseTitle = "صمّم امتحانك";
  session.title = `صمّم امتحانك (${formatQuestionsCount_(pool.length)})`;
  session.list = pool;
  session.idx = 0;
  session.customAns = {};
  session.customDurationSec = durationSec;
  session.customEndsAt = durationSec > 0 ? Date.now() + durationSec * 1000 : null;

  showView("quiz");
  renderQuiz();
  if (durationSec > 0) {
    startCustomTimer_();
  }
}

function getCustomRemainingSec_() {
  if (session.mode !== "custom" || !session.customDurationSec || !session.customEndsAt) return 0;
  return Math.max(0, Math.ceil((session.customEndsAt - Date.now()) / 1000));
}

function stopCustomTimer_() {
  if (session.customTimerHandle) {
    clearInterval(session.customTimerHandle);
    session.customTimerHandle = null;
  }
  session.customEndsAt = null;
}

function tickCustomTimer_() {
  if (session.mode !== "custom" || !session.customDurationSec || !session.customEndsAt) {
    stopCustomTimer_();
    return;
  }
  const rem = getCustomRemainingSec_();
  const timerEl = document.getElementById("qzTimer");
  const quizActive = document.getElementById("view-quiz").classList.contains("active");
  if (quizActive && timerEl) {
    const urgentAt = Math.min(300, Math.max(60, Math.floor(session.customDurationSec / 5)));
    timerEl.textContent = formatTime(rem);
    timerEl.classList.toggle("urgent", rem <= urgentAt);
  }
  if (rem <= 0) {
    stopCustomTimer_();
    finishCustomSession_(true);
  }
}

function startCustomTimer_() {
  if (session.customTimerHandle) {
    clearInterval(session.customTimerHandle);
    session.customTimerHandle = null;
  }
  if (session.mode !== "custom" || !session.customDurationSec || !session.customEndsAt) return;
  tickCustomTimer_();
  if (session.customEndsAt) {
    session.customTimerHandle = setInterval(tickCustomTimer_, 1000);
  }
}

function finishCustomSession_(byTimeout) {
  stopCustomTimer_();
  const ansMap = session.customAns || {};
  let ok = 0, solved = 0;
  const rev = [];
  session.list.forEach((q, idx) => {
    const ch = ansMap[q.id];
    const isAnswered = ch !== undefined;
    if (isAnswered) solved++;
    const isOk = isAnswered && ch === q.ans;
    if (isOk) ok++;
    rev.push({ num: idx + 1, q, chosen: ch, isOk });
  });

  const denom = byTimeout ? session.list.length : (solved > 0 ? solved : session.list.length);
  const unitBreakdown = computeUnitBreakdown_(session.list, ansMap, !byTimeout && solved > 0)
    .filter(b => b.denom > 0);
  const isPartial = !byTimeout && solved < session.list.length;
  const baseTitle = session.customBaseTitle || "صمّم امتحانك";

  lastResultLbTab = "mock";
  showCertificate({
    examName: byTimeout
      ? `${baseTitle} (انتهى الوقت — ${formatQuestionsCount_(session.list.length)})`
      : `${baseTitle} (تم حل ${solved} من ${session.list.length})`,
    score: ok,
    total: denom,
    isPartial,
    solvedCount: solved,
    sessionTotal: session.list.length,
    unitBreakdown,
    reviewItems: rev,
    syncPayload: null
  });
}

function startMockExam() {
  if (!MOCK_TOTAL) {
    openInfoModal("المحاكاة غير متاحة حالياً", "لم يتم إضافة أسئلة لامتحان المحاكاة بعد.");
    return;
  }
  if (state.mock && !state.mock.submitted && getMockRemainingSec_() <= 0) {
    submitMockExam(true);
    return;
  }
  if (!(state.studentName || "").trim() && !state.skipNamePrompt) {
    const msg = isCloudConfigured_()
      ? "اكتب اسمك الثلاثي ليظهر في شهادة النتيجة وقائمة أفضل 10، أو ادخل مباشرة بدون اسم:"
      : "اكتب اسمك ليظهر في شهادة النتيجة، أو ادخل مباشرة بدون اسم:";
    openPromptModal(
      "اسمك (اختياري)",
      msg,
      "اكتب اسمك هنا...",
      "text",
      val => {
        const clean = (val || "").trim().slice(0, 50);
        if (clean) {
          state.studentName = clean;
          state.skipNamePrompt = false;
          const inp = document.getElementById("studentNameInput");
          if (inp) inp.value = clean;
          saveState();
        }
        launchMockExamNow_();
      },
      "ابدأ المحاكاة",
      "الدخول بدون اسم",
      () => {
        state.skipNamePrompt = true;
        saveState();
        launchMockExamNow_();
      },
      50
    );
    return;
  }
  launchMockExamNow_();
}

function launchMockExamNow_() {
  stopCustomTimer_();
  if (state.mock && !state.mock.submitted) {
    if (getMockRemainingSec_() <= 0) {
      submitMockExam(true);
      return;
    }
    if (typeof state.mock.endsAt !== "number" || !Number.isFinite(state.mock.endsAt)) {
      const rem = Math.max(1, Math.min(MOCK_DURATION_SEC, toNum_(state.mock.remainingSec, MOCK_DURATION_SEC)));
      state.mock.endsAt = Date.now() + rem * 1000;
      state.mock.remainingSec = rem;
      saveState();
    }
  } else {
    state.mock = {
      ans: {},
      flags: {},
      idx: 0,
      mockTotal: MOCK_TOTAL,
      remainingSec: MOCK_DURATION_SEC,
      endsAt: Date.now() + MOCK_DURATION_SEC * 1000,
      submitted: false
    };
    saveState();
  }

  session.mode = "mock";
  session.title = `محاكاة امتحان الكلية (${formatQuestionsCount_(MOCK_TOTAL)})`;
  session.list = orderMcqThenTf(MOCK_IDS.map(id => Q_BY_ID[id]).filter(Boolean), false);
  session.idx = Math.min(Math.max(0, state.mock.idx || 0), Math.max(0, session.list.length - 1));
  showView("quiz");
  renderQuiz();
  startMockTimer();
  fetchRankBench_(false);
}

function getMockRemainingSec_(m) {
  const mockObj = m === undefined ? state.mock : m;
  if (!mockObj || mockObj.submitted) return 0;
  if (typeof mockObj.endsAt === "number" && Number.isFinite(mockObj.endsAt)) {
    return Math.max(0, Math.ceil((mockObj.endsAt - Date.now()) / 1000));
  }
  return 0;
}

function formatTime(sec) {
  const s = Math.max(0, Math.floor(toNum_(sec, 0)));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return [h, m, r].map(v => String(v).padStart(2, "0")).join(":");
}

function stopTimer() {
  if (session.timerHandle) {
    clearInterval(session.timerHandle);
    session.timerHandle = null;
  }
}

function checkExpiredMock_() {
  if (state.mock && !state.mock.submitted && typeof state.mock.endsAt === "number" && Number.isFinite(state.mock.endsAt)) {
    if (getMockRemainingSec_() <= 0) {
      submitMockExam(true);
      return true;
    }
  }
  return false;
}

function ensureMockWatchdog_() {
  const hasActiveMock = !!(state.mock && !state.mock.submitted && typeof state.mock.endsAt === "number" && Number.isFinite(state.mock.endsAt));
  if (!hasActiveMock) {
    stopTimer();
    return;
  }
  if (!session.timerHandle) {
    startMockTimer();
  } else {
    tickMockTimer_();
  }
}

function tickMockTimer_() {
  if (!state.mock || state.mock.submitted) {
    stopTimer();
    return;
  }
  const rem = getMockRemainingSec_();
  state.mock.remainingSec = rem;

  const quizActive = document.getElementById("view-quiz").classList.contains("active");
  if (quizActive && session.mode === "mock") {
    const el = document.getElementById("qzTimer");
    if (el) {
      el.textContent = formatTime(rem);
      el.classList.toggle("urgent", rem <= 300);
    }
  }

  const homeActive = document.getElementById("view-home").classList.contains("active");
  if (homeActive) {
    updateMockCtaText_();
  }

  if (rem <= 0) {
    stopTimer();
    submitMockExam(true);
  }
}

function startMockTimer() {
  stopTimer();
  if (!state.mock || state.mock.submitted) return;
  tickMockTimer_();
  if (state.mock && !state.mock.submitted) {
    session.timerHandle = setInterval(tickMockTimer_, 1000);
  }
}

function getCurrentAnswerMap() {
  if (session.mode === "mock") return state.mock ? state.mock.ans : {};
  if (session.mode === "mistakes") return session.retryAns;
  if (session.mode === "custom") return session.customAns;
  return state.trainAns;
}

let lastQuizFX_ = null;
let lastQuizQid_ = null;
let lastEssayFX_ = null;
let lastEssayId_ = null;

function spawnGoldBurst_(anchorEl) {
  if (!anchorEl || prefersReducedMotion_()) return;
  const rect = anchorEl.getBoundingClientRect();
  if (!rect || rect.width === 0) return;
  const cx = rect.left + rect.width * 0.5;
  const cy = rect.top + rect.height * 0.5;
  const count = 12;
  const frag = document.createDocumentFragment();
  for (let i = 0; i < count; i++) {
    const p = document.createElement("span");
    p.className = "gold-particle";
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
    const dist = 36 + Math.random() * 44;
    p.style.left = `${cx}px`;
    p.style.top = `${cy}px`;
    p.style.setProperty("--dx", `${Math.cos(angle) * dist}px`);
    p.style.setProperty("--dy", `${Math.sin(angle) * dist - 14}px`);
    frag.appendChild(p);
    setTimeout(() => p.remove(), 680);
  }
  document.body.appendChild(frag);
}

function renderQuiz() {
  const q = session.list[session.idx];
  if (!q) return;
  const ansMap = getCurrentAnswerMap();
  const chosen = ansMap[q.id];
  const isMock = session.mode === "mock";
  const isTimedCustom = session.mode === "custom" && session.customDurationSec > 0;
  const isNewQ = lastQuizQid_ !== q.id;
  lastQuizQid_ = q.id;

  document.getElementById("qzModeLabel").textContent = session.title;
  document.getElementById("qzCounter").textContent = `سؤال ${session.idx + 1} / ${session.list.length}`;

  const answeredCount = session.list.filter(item => ansMap[item.id] !== undefined).length;
  document.getElementById("qzProgress").style.width = `${Math.round((answeredCount / session.list.length) * 100)}%`;

  const okEl = document.getElementById("qzScoreOk");
  const badEl = document.getElementById("qzScoreBad");
  const timerEl = document.getElementById("qzTimer");
  const flagBtn = document.getElementById("qzFlagBtn");
  const finishBtn = document.getElementById("qzFinishBtn");

  if (isMock) {
    okEl.style.display = "none";
    badEl.style.display = "none";
    timerEl.style.display = "inline-flex";
    const rem = getMockRemainingSec_();
    timerEl.textContent = formatTime(rem);
    timerEl.classList.toggle("urgent", rem <= 300);
    flagBtn.style.display = "inline-flex";
    const isFlagged = !!(state.mock && state.mock.flags[q.id]);
    flagBtn.classList.toggle("flagged", isFlagged);
    flagBtn.textContent = isFlagged ? "مُعلّم للمراجعة" : "علّم للمراجعة";
    finishBtn.textContent = "تسليم الامتحان";
  } else {
    let ok = 0, bad = 0;
    session.list.forEach(item => {
      if (ansMap[item.id] !== undefined) {
        if (ansMap[item.id] === item.ans) ok++; else bad++;
      }
    });
    okEl.style.display = "inline-flex";
    badEl.style.display = "inline-flex";
    okEl.textContent = `صح: ${ok}`;
    badEl.textContent = `خطأ: ${bad}`;
    if (isTimedCustom) {
      timerEl.style.display = "inline-flex";
      const rem = getCustomRemainingSec_();
      const urgentAt = Math.min(300, Math.max(60, Math.floor(session.customDurationSec / 5)));
      timerEl.textContent = formatTime(rem);
      timerEl.classList.toggle("urgent", rem <= urgentAt);
    } else {
      timerEl.style.display = "none";
      timerEl.classList.remove("urgent");
    }
    flagBtn.style.display = "none";
    finishBtn.textContent = "عرض النتيجة";
  }

  updateLiveHud_();

  const unitObj = UNIT_BY_ID[q.unit];
  document.getElementById("qzUnitTag").textContent = unitObj ? unitObj.name : "وحدة دراسية";
  document.getElementById("qzTypeTag").textContent = q.tf ? "صواب وخطأ" : "اختيار من متعدد";
  document.getElementById("qzPriTag").style.display = (!isMock && q.pri === 1) ? "inline-flex" : "none";

  document.getElementById("qzTableHost").innerHTML = q.table || "";
  document.getElementById("qzText").innerHTML = `${session.idx + 1}. ${escapeHtml(q.q)}`;

  const fx = (lastQuizFX_ && lastQuizFX_.qid === q.id) ? lastQuizFX_ : null;
  lastQuizFX_ = null;

  const optHost = document.getElementById("qzOptions");
  optHost.classList.toggle("stagger-in", isNewQ && !prefersReducedMotion_());
  let optHtml = "";
  q.opts.forEach((opt, i) => {
    let cls = "opt-btn";
    let disabled = "";
    if (isMock) {
      if (chosen === i) cls += " selected";
    } else if (chosen !== undefined) {
      disabled = "disabled";
      if (i === q.ans) {
        cls += " correct";
        if (fx && fx.isOk && fx.optIdx === i) cls += " fx-correct";
      } else if (i === chosen) {
        cls += " wrong";
        if (fx && !fx.isOk && fx.optIdx === i) cls += " fx-wrong";
      }
    }
    const badge = q.tf ? (i === 0 ? "ص" : "خ") : LETTERS[i];
    optHtml += `<button class="${cls}" style="--i:${i}" ${disabled} onclick="selectOption(${i})"><span class="opt-letter">${badge}</span><span>${escapeHtml(opt)}</span></button>`;
  });
  optHost.innerHTML = optHtml;

  if (fx && fx.isOk) {
    const targetBtn = optHost.querySelectorAll(".opt-btn")[fx.optIdx];
    if (targetBtn) requestAnimationFrame(() => spawnGoldBurst_(targetBtn));
  }

  const expHost = document.getElementById("qzExpHost");
  if (!isMock && chosen !== undefined) {
    const isOk = chosen === q.ans;
    expHost.innerHTML = `
      <div class="exp-box ${isOk ? 'is-ok' : 'is-bad'}">
        <div class="exp-head">${isOk ? 'إجابة صحيحة!' : 'إجابة خاطئة — الإجابة الصحيحة: ' + escapeHtml(q.opts[q.ans])}</div>
        <div><strong>التعليل والشرح:</strong> ${escapeHtml(q.exp)}</div>
      </div>`;
  } else {
    expHost.innerHTML = "";
  }

  document.getElementById("btnPrev").disabled = session.idx === 0;
  const nextBtn = document.getElementById("btnNext");
  if (session.idx === session.list.length - 1) {
    nextBtn.textContent = isMock ? "تسليم الامتحان" : "عرض النتيجة";
    nextBtn.onclick = finishCurrentSession;
  } else {
    nextBtn.textContent = "التالي ←";
    nextBtn.onclick = () => stepQ(1);
  }

  if (document.getElementById("qmapBox").classList.contains("open")) {
    renderQMap();
  }
}

function selectOption(optIdx) {
  const q = session.list[session.idx];
  if (session.mode === "mock") {
    if (!state.mock || state.mock.submitted) return;
    if (getMockRemainingSec_() <= 0) {
      submitMockExam(true);
      return;
    }
    state.mock.ans[q.id] = optIdx;
    state.mock.idx = session.idx;
    saveState();
    renderQuiz();
    return;
  }

  if (session.mode === "custom" && session.customDurationSec > 0 && getCustomRemainingSec_() <= 0) {
    finishCustomSession_(true);
    return;
  }

  const ansMap = getCurrentAnswerMap();
  if (ansMap[q.id] !== undefined) return;
  ansMap[q.id] = optIdx;

  const isOk = optIdx === q.ans;
  lastQuizFX_ = { qid: q.id, optIdx, isOk };

  if (isOk) {
    if (session.mode === "mistakes") delete state.mistakes[q.id];
  } else {
    state.mistakes[q.id] = true;
  }
  saveState();
  renderQuiz();
  if (session.mode === "train") {
    maybeAutoSyncTraining_(false);
  }
}

function stepQ(delta) {
  const next = session.idx + delta;
  if (next < 0 || next >= session.list.length) return;
  session.idx = next;
  if (session.mode === "mock" && state.mock && !state.mock.submitted) {
    state.mock.idx = next;
    saveState();
  }
  renderQuiz();
  if (!prefersReducedMotion_()) {
    animateSwipeCard_(document.getElementById("qzCard"), delta);
  }
}

function toggleFlag() {
  if (session.mode !== "mock" || !state.mock || state.mock.submitted) return;
  const q = session.list[session.idx];
  if (state.mock.flags[q.id]) delete state.mock.flags[q.id];
  else state.mock.flags[q.id] = true;
  saveState();
  renderQuiz();
}

function toggleQMap() {
  const box = document.getElementById("qmapBox");
  box.classList.toggle("open");
  if (box.classList.contains("open")) renderQMap();
}

function renderQMap() {
  const grid = document.getElementById("qmapGrid");
  const ansMap = getCurrentAnswerMap();
  const isMock = session.mode === "mock";
  let html = "";
  session.list.forEach((q, i) => {
    let cls = "qmap-cell";
    if (i === session.idx) cls += " cur";
    else if (ansMap[q.id] !== undefined) {
      if (isMock) cls += " ans";
      else cls += (ansMap[q.id] === q.ans ? " ok" : " bad");
    }
    if (isMock && state.mock && state.mock.flags[q.id]) cls += " flg";
    html += `<button class="${cls}" onclick="jumpQ(${i})">${i + 1}</button>`;
  });
  grid.innerHTML = html;
}

function jumpQ(i) {
  session.idx = i;
  if (session.mode === "mock" && state.mock && !state.mock.submitted) {
    state.mock.idx = i;
    saveState();
  }
  renderQuiz();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function finishCurrentSession() {
  if (session.mode === "custom") {
    finishCustomSession_(false);
    return;
  }
  if (session.mode === "mock") {
    if (!state.mock || state.mock.submitted) return;
    const answered = Object.keys(state.mock.ans).length;
    const left = session.list.length - answered;
    const msg = left > 0
      ? `يتبقى ${formatQuestionsCount_(left)} لم تُجب عنها بعد. هل تريد تسليم امتحان المحاكاة الآن وعرض النتيجة؟`
      : `أجبت عن جميع الأسئلة (${MOCK_TOTAL})! هل تريد تسليم الامتحان الآن وعرض شهادة النتيجة؟`;
    openConfirmModal("تأكيد تسليم الامتحان", msg, () => submitMockExam(false));
    return;
  }

  const ansMap = getCurrentAnswerMap();
  const answeredCnt = session.list.filter(q => ansMap[q.id] !== undefined).length;

  const finalizeTrainCert_ = () => {
    let ok = 0, solved = 0;
    const rev = [];
    session.list.forEach((q, idx) => {
      const ch = ansMap[q.id];
      if (ch !== undefined) {
        solved++;
        const isOk = ch === q.ans;
        if (isOk) ok++;
        rev.push({ num: idx + 1, q, chosen: ch, isOk });
      }
    });

    const unitBreakdown = computeUnitBreakdown_(session.list, ansMap, true)
      .filter(b => b.solved > 0);
    const unitScores = buildUnitScoresMap_(unitBreakdown);

    const isFullTrain = session.mode === "train" && session.list.length === QUESTIONS.length;
    const trainPayload = (session.mode === "train" && solved >= 1) ? {
      name: getSyncName_(),
      examType: "التدريب الشامل",
      score: ok,
      solved,
      total: session.list.length,
      unitScores,
      durationSec: 0,
      clientId: state.clientId || ""
    } : null;

    if (isFullTrain && solved >= 1) {
      state.lastAutoSyncedCount = Object.keys(state.trainAns).filter(id => Q_BY_ID[id]).length;
      saveState();
    }

    const isPartial = solved < session.list.length;
    lastResultLbTab = isFullTrain ? "train" : "mock";
    showCertificate({
      examName: `${session.title} (تم حل ${solved} من ${session.list.length})`,
      score: ok,
      total: solved > 0 ? solved : session.list.length,
      isPartial,
      solvedCount: solved,
      sessionTotal: session.list.length,
      unitBreakdown,
      reviewItems: rev,
      syncPayload: trainPayload
    });
  };

  if (session.mode === "train" && session.list.length === QUESTIONS.length && answeredCnt >= 1 && !(state.studentName || "").trim() && !state.skipNamePrompt) {
    const msg = isCloudConfigured_()
      ? "اكتب اسمك الثلاثي ليظهر في شهادة النتيجة ولوحة الشرف للتدريب الشامل، أو اعرض النتيجة بدون اسم:"
      : "اكتب اسمك ليظهر في شهادة النتيجة، أو اعرض النتيجة بدون اسم:";
    openPromptModal(
      "اسمك (اختياري)",
      msg,
      "اكتب اسمك هنا...",
      "text",
      val => {
        const clean = (val || "").trim().slice(0, 50);
        if (clean) {
          state.studentName = clean;
          state.skipNamePrompt = false;
          const inp = document.getElementById("studentNameInput");
          if (inp) inp.value = clean;
          saveState();
        }
        finalizeTrainCert_();
      },
      isCloudConfigured_() ? "عرض وتسجيل النتيجة" : "عرض النتيجة",
      "عرض بدون اسم",
      () => {
        state.skipNamePrompt = true;
        saveState();
        finalizeTrainCert_();
      },
      50
    );
    return;
  }
  finalizeTrainCert_();
}

function submitMockExam(byTimeout) {
  if (!state.mock || state.mock.submitted) return;
  stopTimer();
  closeModal();

  const remSec = byTimeout ? 0 : getMockRemainingSec_();
  const durationSec = Math.min(MOCK_DURATION_SEC, Math.max(1, Math.round(MOCK_DURATION_SEC - remSec)));

  state.mock.submitted = true;
  state.mock.remainingSec = 0;

  const mockList = orderMcqThenTf(MOCK_IDS.map(id => Q_BY_ID[id]).filter(Boolean), false);
  let ok = 0, mockSolved = 0;
  const rev = [];
  mockList.forEach((q, idx) => {
    const ch = state.mock.ans[q.id];
    const isAnswered = ch !== undefined;
    if (isAnswered) mockSolved++;
    const isOk = isAnswered && ch === q.ans;
    if (isOk) {
      ok++;
    } else if (isAnswered) {
      state.mistakes[q.id] = true;
    }
    rev.push({ num: idx + 1, q, chosen: ch, isOk });
  });
  saveState();

  const unitBreakdown = computeUnitBreakdown_(mockList, state.mock.ans, false)
    .filter(b => b.total > 0);
  const unitScores = buildUnitScoresMap_(unitBreakdown);

  lastResultLbTab = "mock";
  showCertificate({
    examName: byTimeout
      ? `محاكاة امتحان الكلية (انتهى الوقت — ${formatQuestionsCount_(MOCK_TOTAL)})`
      : `محاكاة امتحان الكلية الرسمي (${formatQuestionsCount_(MOCK_TOTAL)})`,
    score: ok,
    total: MOCK_TOTAL,
    isPartial: false,
    unitBreakdown,
    reviewItems: rev,
    syncPayload: {
      name: getSyncName_(),
      examType: "محاكاة امتحان الكلية",
      score: ok,
      solved: mockSolved,
      total: MOCK_TOTAL,
      unitScores,
      durationSec,
      clientId: state.clientId || ""
    }
  });
}

/* ==================== ESSAY SECTION (MCQ + MODEL CARDS) ==================== */
function getEssayDisplayOrder_(e) {
  if (!essayOptionOrder[e.id]) {
    const order = e.mcq_opts.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = order[i];
      order[i] = order[j];
      order[j] = tmp;
    }
    essayOptionOrder[e.id] = order;
  }
  return essayOptionOrder[e.id];
}

function buildEssayFilterChips_() {
  const host = document.getElementById("essayFilterChips");
  if (!host) return;
  let html = `<button class="chip ${essayCardFilter === "all" ? "active" : ""}" onclick="filterEssayCards('all', this)">الكل (${ESSAYS.length})</button>`;
  UNITS.forEach(u => {
    const cnt = ESSAYS.filter(e => e.unit === u.id).length;
    if (!cnt) return;
    html += `<button class="chip ${essayCardFilter === u.id ? "active" : ""}" onclick="filterEssayCards(${u.id}, this)">${escapeHtml(u.name)} (${cnt})</button>`;
  });
  host.innerHTML = html;
}

function openEssayView() {
  if (!ESSAYS.length) {
    openInfoModal("لا توجد أسئلة مقالية حالياً", "لم يتم إضافة أسئلة مقالية بعد.");
    return;
  }
  showView("essay");
  buildEssayFilterChips_();
  renderEssayMcq();
  renderEssayCards();
}

function switchEssayTab(tab) {
  document.getElementById("tabEssMcq").classList.toggle("active", tab === "mcq");
  document.getElementById("tabEssCards").classList.toggle("active", tab === "cards");
  document.getElementById("essay-mcq-pane").style.display = tab === "mcq" ? "block" : "none";
  document.getElementById("essay-cards-pane").style.display = tab === "cards" ? "block" : "none";
}

function renderEssayMcq() {
  const e = ESSAYS[essayIdx];
  if (!e) return;
  const ch = state.essayAns[e.id];
  const isNewE = lastEssayId_ !== e.id;
  lastEssayId_ = e.id;

  let ok = 0, bad = 0;
  ESSAYS.forEach(item => {
    if (state.essayAns[item.id] !== undefined) {
      if (state.essayAns[item.id] === item.mcq_ans) ok++; else bad++;
    }
  });

  document.getElementById("emCounter").textContent = `سؤال ${essayIdx + 1} / ${ESSAYS.length}`;
  document.getElementById("emOk").textContent = `صح: ${ok}`;
  document.getElementById("emBad").textContent = `خطأ: ${bad}`;
  document.getElementById("emProgress").style.width = `${Math.round(((ok + bad) / ESSAYS.length) * 100)}%`;

  const unitObj = UNIT_BY_ID[e.unit];
  document.getElementById("emUnitTag").textContent = unitObj ? `مقالي — ${unitObj.name}` : "سؤال مقالي";
  document.getElementById("emText").innerHTML = escapeHtml(e.mcq_q);

  const fx = (lastEssayFX_ && lastEssayFX_.eid === e.id) ? lastEssayFX_ : null;
  lastEssayFX_ = null;

  const order = getEssayDisplayOrder_(e);
  const emHost = document.getElementById("emOptions");
  emHost.classList.toggle("stagger-in", isNewE && !prefersReducedMotion_());
  let html = "";
  let burstDispIdx = -1;
  order.forEach((origIdx, dispIdx) => {
    const opt = e.mcq_opts[origIdx];
    let cls = "opt-btn";
    let dis = "";
    if (ch !== undefined) {
      dis = "disabled";
      if (origIdx === e.mcq_ans) {
        cls += " correct";
        if (fx && fx.isOk && fx.optIdx === origIdx) {
          cls += " fx-correct";
          burstDispIdx = dispIdx;
        }
      } else if (origIdx === ch) {
        cls += " wrong";
        if (fx && !fx.isOk && fx.optIdx === origIdx) cls += " fx-wrong";
      }
    }
    html += `<button class="${cls}" style="--i:${dispIdx}" ${dis} onclick="selectEssayMcq(${origIdx})"><span class="opt-letter">${LETTERS[dispIdx]}</span><span>${escapeHtml(opt)}</span></button>`;
  });
  emHost.innerHTML = html;

  if (burstDispIdx >= 0) {
    const targetBtn = emHost.querySelectorAll(".opt-btn")[burstDispIdx];
    if (targetBtn) requestAnimationFrame(() => spawnGoldBurst_(targetBtn));
  }

  const expHost = document.getElementById("emExpHost");
  if (ch !== undefined) {
    const isOk = ch === e.mcq_ans;
    expHost.innerHTML = `
      <div class="exp-box ${isOk ? 'is-ok' : 'is-bad'}">
        <div class="exp-head">${isOk ? 'أحسنت! إجابة صحيحة' : 'راجع الإجابة النموذجية:'}</div>
        <div><strong>الإجابة النموذجية (${escapeHtml(e.title)}):</strong><br>${e.answer}</div>
      </div>`;
  } else {
    expHost.innerHTML = "";
  }

  document.getElementById("emPrev").disabled = essayIdx === 0;
  const nxt = document.getElementById("emNext");
  if (essayIdx === ESSAYS.length - 1) {
    nxt.textContent = "شهادة المقالي";
    nxt.onclick = showEssayCert;
  } else {
    nxt.textContent = "التالي ←";
    nxt.onclick = () => stepEssayMcq(1);
  }
}

function selectEssayMcq(optIdx) {
  const e = ESSAYS[essayIdx];
  if (!e || state.essayAns[e.id] !== undefined) return;
  state.essayAns[e.id] = optIdx;
  lastEssayFX_ = { eid: e.id, optIdx, isOk: optIdx === e.mcq_ans };
  saveState();
  renderEssayMcq();
}

function stepEssayMcq(delta) {
  const n = essayIdx + delta;
  if (n < 0 || n >= ESSAYS.length) return;
  essayIdx = n;
  renderEssayMcq();
  if (!prefersReducedMotion_()) {
    animateSwipeCard_(document.getElementById("emCard"), delta);
  }
}

function showEssayCert() {
  let ok = 0;
  const rev = [];
  ESSAYS.forEach((e, idx) => {
    const ch = state.essayAns[e.id];
    const isOk = ch !== undefined && ch === e.mcq_ans;
    if (isOk) ok++;
    rev.push({
      num: idx + 1,
      q: { q: e.mcq_q, opts: e.mcq_opts, ans: e.mcq_ans, expHtml: e.answer },
      chosen: ch,
      isOk
    });
  });
  const essayAnswered = Object.keys(state.essayAns).filter(id => ESSAY_BY_ID[id]).length;
  const essayPayload = essayAnswered >= 1 ? {
    name: getSyncName_(),
    examType: "حفظ المقالي",
    score: ok,
    solved: essayAnswered,
    total: ESSAYS.length,
    unitScores: {},
    durationSec: 0,
    clientId: state.clientId || ""
  } : null;

  showCertificate({
    examName: `تدريب الأسئلة المقالية (تم حل ${essayAnswered} من ${ESSAYS.length})`,
    score: ok,
    total: essayAnswered > 0 ? essayAnswered : ESSAYS.length,
    isPartial: essayAnswered < ESSAYS.length,
    solvedCount: essayAnswered,
    sessionTotal: ESSAYS.length,
    unitBreakdown: [],
    reviewItems: rev,
    syncPayload: essayPayload
  });
}

function filterEssayCards(f, btn) {
  essayCardFilter = f;
  document.querySelectorAll("#essayFilterChips .chip").forEach(b => b.classList.remove("active"));
  if (btn) btn.classList.add("active");
  renderEssayCards();
}

function renderEssayCards() {
  const list = ESSAYS.filter(e => essayCardFilter === "all" || e.unit === essayCardFilter);
  let html = "";
  list.forEach(e => {
    const draft = (state.essayDrafts && state.essayDrafts[e.id]) ? state.essayDrafts[e.id] : "";
    const hasDraft = draft.trim().length > 0;
    const unitObj = UNIT_BY_ID[e.unit];
    html += `
      <div class="essay-card ${hasDraft ? 'has-draft' : ''}" id="ec_${escapeHtml(e.id)}">
        <div class="essay-head-row">
          <div class="essay-title">${escapeHtml(e.title)}</div>
          <span class="essay-written-badge">تمت الكتابة</span>
        </div>
        ${unitObj ? `<div style="margin-bottom:8px;"><span class="q-tag unit">${escapeHtml(unitObj.name)}</span></div>` : ""}
        <label class="essay-write-label" for="et_${escapeHtml(e.id)}">اكتب مسودة إجابتك:</label>
        <textarea class="essay-textarea" id="et_${escapeHtml(e.id)}" placeholder="اكتب عناصر الإجابة هنا للمقارنة مع الحل النموذجي..." oninput="saveEssayDraft('${escapeHtml(e.id)}', this.value)">${escapeHtml(draft)}</textarea>
        <div class="essay-actions">
          <button class="btn btn-sm btn-primary" id="eb_${escapeHtml(e.id)}" onclick="toggleSingleEssay('${escapeHtml(e.id)}')">إظهار الإجابة النموذجية</button>
          <button class="btn btn-sm" onclick="clearEssayDraft('${escapeHtml(e.id)}')">مسح كتابتي</button>
        </div>
        <div class="essay-body">
          <div class="essay-body-head">الإجابة النموذجية:</div>
          <div>${e.answer}</div>
        </div>
      </div>`;
  });
  const host = document.getElementById("essayCardsHost");
  if (host) host.innerHTML = html || `<div class="empty-state">لا توجد أسئلة مقالية في هذه الوحدة.</div>`;
}

function saveEssayDraft(id, val) {
  state.essayDrafts = state.essayDrafts || {};
  if (val.trim().length > 0) state.essayDrafts[id] = val;
  else delete state.essayDrafts[id];
  const card = document.getElementById("ec_" + id);
  if (card) card.classList.toggle("has-draft", val.trim().length > 0);
  saveState();
}

function clearEssayDraft(id) {
  if (state.essayDrafts) delete state.essayDrafts[id];
  const ta = document.getElementById("et_" + id);
  if (ta) ta.value = "";
  const card = document.getElementById("ec_" + id);
  if (card) card.classList.remove("has-draft");
  saveState();
}

function toggleSingleEssay(id) {
  const card = document.getElementById("ec_" + id);
  const btn = document.getElementById("eb_" + id);
  if (!card) return;
  const isOpen = card.classList.toggle("open");
  if (btn) btn.textContent = isOpen ? "إخفاء الإجابة النموذجية" : "إظهار الإجابة النموذجية";
}

function toggleAllEssays(open) {
  document.querySelectorAll(".essay-card").forEach(c => {
    c.classList.toggle("open", open);
    const id = c.id.replace("ec_", "");
    const btn = document.getElementById("eb_" + id);
    if (btn) btn.textContent = open ? "إخفاء الإجابة النموذجية" : "إظهار الإجابة النموذجية";
  });
}

/* ==================== RESULT CERTIFICATE & REVIEW ==================== */
let lastCertData = null;
let certCountRaf_ = null;
let confettiRaf_ = null;
let confettiStopTimer_ = null;

function stopGoldConfetti_() {
  if (confettiRaf_) {
    cancelAnimationFrame(confettiRaf_);
    confettiRaf_ = null;
  }
  if (confettiStopTimer_) {
    clearTimeout(confettiStopTimer_);
    confettiStopTimer_ = null;
  }
  const canvas = document.getElementById("confettiCanvas");
  if (canvas) {
    const ctx = canvas.getContext("2d");
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
}

function launchGoldConfetti_() {
  if (prefersReducedMotion_()) return;
  const canvas = document.getElementById("confettiCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  stopGoldConfetti_();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.width = Math.floor(w * dpr);
  canvas.height = Math.floor(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const colors = ["#F5DC86", "#D4AF37", "#A87E1E", "#F7F3E8", "#E5C65C", "#FFF6D6"];
  const pieces = [];
  const count = 88;
  for (let i = 0; i < count; i++) {
    pieces.push({
      x: Math.random() * w,
      y: -20 - Math.random() * (h * 0.45),
      size: 5 + Math.random() * 6,
      vx: (Math.random() - 0.5) * 3.2,
      vy: 2.2 + Math.random() * 3.6,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.16,
      color: colors[i % colors.length],
      shape: i % 3 === 0 ? "circle" : "rect",
      tilt: Math.random() * Math.PI * 2
    });
  }

  const startTime = performance.now();
  const durationMs = 3100;

  const tick = now => {
    const elapsed = now - startTime;
    ctx.clearRect(0, 0, w, h);

    const fadeStart = durationMs - 850;
    const globalAlpha = elapsed > fadeStart ? Math.max(0, 1 - (elapsed - fadeStart) / 850) : 1;

    let alive = 0;
    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i];
      p.x += p.vx + Math.sin(elapsed * 0.004 + p.tilt) * 0.6;
      p.y += p.vy;
      p.vy += 0.04;
      p.rot += p.vrot;
      if (p.y > h + 30) continue;
      alive++;

      ctx.save();
      ctx.globalAlpha = globalAlpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      if (p.shape === "circle") {
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.45, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(-p.size * 0.5, -p.size * 0.28, p.size, p.size * 0.56);
      }
      ctx.restore();
    }

    if (elapsed < durationMs && alive > 0) {
      confettiRaf_ = requestAnimationFrame(tick);
    } else {
      stopGoldConfetti_();
    }
  };

  confettiRaf_ = requestAnimationFrame(tick);
  confettiStopTimer_ = setTimeout(stopGoldConfetti_, durationMs + 150);
}

function animateCertRingAndScore_(score, total, pct) {
  const scoreEl = document.getElementById("certScore");
  const pctEl = document.getElementById("certPct");
  const ringEl = document.getElementById("certRingProgress");
  const circumference = 2 * Math.PI * 78; // matches r="78" in index.html
  const clampedPct = Math.max(0, Math.min(100, pct));
  const targetOffset = circumference * (1 - clampedPct / 100);

  if (certCountRaf_) {
    cancelAnimationFrame(certCountRaf_);
    certCountRaf_ = null;
  }

  if (prefersReducedMotion_()) {
    if (scoreEl) scoreEl.textContent = `${score} / ${total}`;
    if (pctEl) pctEl.textContent = `(${clampedPct}%)`;
    if (ringEl) ringEl.style.strokeDashoffset = `${targetOffset}`;
    return;
  }

  if (ringEl) {
    ringEl.style.strokeDasharray = `${circumference}`;
    ringEl.style.strokeDashoffset = `${circumference}`;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        ringEl.style.strokeDashoffset = `${targetOffset}`;
      });
    });
  }

  if (scoreEl) scoreEl.textContent = `0 / ${total}`;
  if (pctEl) pctEl.textContent = `(0%)`;

  const duration = 900;
  const start = performance.now();
  const step = now => {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    const curScore = Math.round(score * eased);
    const curPct = Math.round(clampedPct * eased);
    if (scoreEl) scoreEl.textContent = `${curScore} / ${total}`;
    if (pctEl) pctEl.textContent = `(${curPct}%)`;
    if (t < 1) {
      certCountRaf_ = requestAnimationFrame(step);
    } else {
      certCountRaf_ = null;
      if (scoreEl) scoreEl.textContent = `${score} / ${total}`;
      if (pctEl) pctEl.textContent = `(${clampedPct}%)`;
    }
  };
  certCountRaf_ = requestAnimationFrame(step);
}

function showCertificate(opts) {
  const pct = opts.total ? Math.round((opts.score / opts.total) * 100) : 0;
  let grade = "يحتاج إلى مراجعة";
  let gradeColor = "var(--bad)";
  let gradeHex = "#EF4444";
  if (opts.isPartial) {
    grade = `نتيجة جزئية — تم حل ${opts.solvedCount} من ${opts.sessionTotal}`;
    gradeColor = "var(--gold-light)";
    gradeHex = "#F5DC86";
  } else if (pct >= 90) {
    grade = "امتياز مع مرتبة الشرف";
    gradeColor = "var(--ok)";
    gradeHex = "#10B981";
  } else if (pct >= 80) {
    grade = "جيد جداً";
    gradeColor = "var(--ok)";
    gradeHex = "#10B981";
  } else if (pct >= 70) {
    grade = "جيد";
    gradeColor = "var(--gold-light)";
    gradeHex = "#F5DC86";
  } else if (pct >= 60) {
    grade = "مقبول";
    gradeColor = "var(--warn)";
    gradeHex = "#EAB308";
  }

  const name = (state.studentName || "").trim() || "طالب كلية التجارة — جامعة بنها";
  document.getElementById("certStudent").textContent = name;
  document.getElementById("certExamName").textContent = opts.examName;
  document.getElementById("certScore").textContent = `${opts.score} / ${opts.total}`;
  document.getElementById("certPct").textContent = `(${pct}%)`;
  const gradeEl = document.getElementById("certGrade");
  gradeEl.textContent = grade;
  gradeEl.style.color = gradeColor;

  const splitEl = document.getElementById("certSplit");
  const breakdown = Array.isArray(opts.unitBreakdown) ? opts.unitBreakdown : [];
  if (breakdown.length > 0) {
    splitEl.style.display = "grid";
    splitEl.innerHTML = breakdown.map(b => `
      <div class="cert-split-box">
        <div style="font-size:0.8rem;color:var(--text-muted);font-weight:700;">${escapeHtml(b.name)}</div>
        <div style="font-size:1.15rem;font-weight:900;color:var(--gold-light);">${b.ok} / ${b.denom}</div>
      </div>`).join("");
  } else {
    splitEl.style.display = "none";
    splitEl.innerHTML = "";
  }

  renderWeakPointAnalytics_(breakdown);

  const now = new Date();
  const dateStr = now.toLocaleDateString("ar-EG", { year: "numeric", month: "short", day: "numeric" });
  document.getElementById("certDate").textContent = dateStr;

  const courseName = APP_CONFIG.courseName || "السلوك الإداري";
  const courseSub = APP_CONFIG.courseCode
    ? `${APP_CONFIG.courseSubtitle || ""} (${APP_CONFIG.courseCode})`
    : (APP_CONFIG.courseSubtitle || "");

  lastCertData = {
    studentName: name,
    courseName,
    courseSubtitle: courseSub,
    examName: opts.examName || "",
    score: toNum_(opts.score, 0),
    total: toNum_(opts.total, 0),
    pct,
    grade,
    gradeHex,
    dateStr,
    unitBreakdown: breakdown.map(b => ({
      name: String(b.name || ""),
      shortName: String(b.shortName || b.name || ""),
      ok: toNum_(b.ok, 0),
      denom: toNum_(b.denom, 0)
    }))
  };

  session.reviewItems = opts.reviewItems || [];
  const revHost = document.getElementById("reviewListHost");
  revHost.style.display = "none";
  revHost.innerHTML = "";
  const revBtn = document.getElementById("toggleReviewBtn");
  revBtn.style.display = session.reviewItems.length ? "inline-flex" : "none";
  revBtn.textContent = `عرض مراجعة الإجابات بالتعليل (${session.reviewItems.length})`;

  const rankBox = document.getElementById("certRankBox");
  rankBox.style.display = "none";
  const syncEl = document.getElementById("certSyncStatus");
  syncEl.style.display = "none";
  syncEl.className = "sync-status";
  activeCertSyncId = null;
  if (opts.syncPayload) {
    const isRankable = opts.syncPayload.examType === "محاكاة امتحان الكلية" ||
      (opts.syncPayload.examType === "التدريب الشامل" && Number(opts.syncPayload.total) === QUESTIONS.length);
    if (isRankable && isCloudConfigured_()) {
      renderCertRankLoading_(opts.syncPayload);
    }
    submitScoreToCloud(opts.syncPayload);
  }
  showView("result");
  animateCertRingAndScore_(toNum_(opts.score, 0), toNum_(opts.total, 0), pct);
  if (pct >= 70) {
    launchGoldConfetti_();
  } else {
    stopGoldConfetti_();
  }
}

function getCertSnapshot_() {
  const currentName = (state.studentName || "").trim() || "طالب كلية التجارة — جامعة بنها";
  if (lastCertData) {
    lastCertData.studentName = currentName;
    return lastCertData;
  }
  const courseName = APP_CONFIG.courseName || "السلوك الإداري";
  const scoreTxt = (document.getElementById("certScore")?.textContent || "0 / 0").trim();
  const scoreParts = scoreTxt.split("/").map(s => parseInt(s.trim(), 10) || 0);
  const pctTxt = (document.getElementById("certPct")?.textContent || "(0%)").replace(/[^\d]/g, "");
  return {
    studentName: currentName,
    courseName,
    courseSubtitle: APP_CONFIG.courseSubtitle || "",
    examName: (document.getElementById("certExamName")?.textContent || "").trim(),
    score: scoreParts[0] || 0,
    total: scoreParts[1] || 0,
    pct: parseInt(pctTxt, 10) || 0,
    grade: (document.getElementById("certGrade")?.textContent || "").trim(),
    gradeHex: "#F5DC86",
    dateStr: (document.getElementById("certDate")?.textContent || "").trim() ||
      new Date().toLocaleDateString("ar-EG", { year: "numeric", month: "short", day: "numeric" }),
    unitBreakdown: []
  };
}

let lastToastAnnounced_ = "";

function showToast_(message, tone) {
  const region = document.getElementById("toastRegion");
  const live = document.getElementById("toastLive");
  const modalOpen = document.getElementById("confirmModal")?.classList.contains("open");
  if (!region || modalOpen) return;

  while (region.children.length >= 3) {
    region.firstElementChild.remove();
  }

  const toast = document.createElement("div");
  const toneCls = tone === "bad" ? "toast-bad" : (tone === "ok" ? "toast-ok" : "");
  toast.className = `toast-item ${toneCls}`.trim();

  const msgSpan = document.createElement("span");
  msgSpan.textContent = message;

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "toast-close";
  closeBtn.setAttribute("aria-label", "إغلاق الإشعار");
  closeBtn.textContent = "×";

  toast.append(msgSpan, closeBtn);
  region.append(toast);

  let announced = String(message || "");
  if (announced === lastToastAnnounced_) announced += "\u00A0";
  lastToastAnnounced_ = announced;
  if (typeof document.ariaNotify === "function") {
    try { document.ariaNotify(message); } catch (e) {}
  } else if (live) {
    live.textContent = "";
    requestAnimationFrame(() => { live.textContent = announced; });
  }

  let timerId = null;
  let dismissed = false;
  const dismissToast = (restoreTrigger) => {
    if (dismissed) return;
    dismissed = true;
    clearTimeout(timerId);
    const hadFocus = toast.contains(document.activeElement);
    toast.classList.add("is-leaving");
    setTimeout(() => {
      const nextToastBtn = toast.nextElementSibling?.querySelector(".toast-close") ||
        toast.previousElementSibling?.querySelector(".toast-close");
      toast.remove();
      if (restoreTrigger && hadFocus) {
        if (nextToastBtn) nextToastBtn.focus({ preventScroll: true });
        else document.getElementById("shareResultBtn")?.focus({ preventScroll: true });
      }
    }, 180);
  };

  const scheduleDismiss = () => {
    clearTimeout(timerId);
    timerId = setTimeout(() => {
      if (toast.contains(document.activeElement)) {
        scheduleDismiss();
        return;
      }
      dismissToast(false);
    }, 3200);
  };

  closeBtn.addEventListener("click", () => dismissToast(true));
  toast.addEventListener("mouseenter", () => clearTimeout(timerId));
  toast.addEventListener("mouseleave", scheduleDismiss);
  toast.addEventListener("focusin", () => clearTimeout(timerId));
  toast.addEventListener("focusout", scheduleDismiss);
  scheduleDismiss();
}

function roundRectPath_(ctx, x, y, w, h, r) {
  const rad = Math.max(0, Math.min(r, Math.min(w, h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function wrapCanvasLines_(ctx, text, maxWidth) {
  const raw = String(text || "").trim();
  if (!raw) return [];
  const paragraphs = raw.split(/\n+/);
  const lines = [];
  paragraphs.forEach(p => {
    const words = p.trim().split(/\s+/).filter(Boolean);
    if (!words.length) return;
    let cur = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = cur + " " + words[i];
      if (ctx.measureText(candidate).width <= maxWidth) {
        cur = candidate;
      } else {
        lines.push(cur);
        cur = words[i];
      }
    }
    lines.push(cur);
  });
  return lines;
}

function fitSingleLine_(ctx, text, maxWidth) {
  const s = String(text || "").trim();
  if (ctx.measureText(s).width <= maxWidth) return s;
  let cut = s;
  while (cut.length > 4 && ctx.measureText(cut + "…").width > maxWidth) {
    cut = cut.slice(0, -1).trim();
  }
  return cut + "…";
}

function loadCertLogoImage_() {
  return new Promise(resolve => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => {
      const domImg = document.getElementById("certLogo");
      if (domImg && domImg.complete && domImg.naturalWidth > 0) resolve(domImg);
      else resolve(null);
    };
    img.src = LOGO_SRC;
  });
}

function canvasToPngBlob_(canvas) {
  return new Promise((resolve, reject) => {
    if (typeof canvas.toBlob === "function") {
      canvas.toBlob(blob => {
        if (blob) {
          resolve(blob);
          return;
        }
        try {
          const dataUrl = canvas.toDataURL("image/png");
          const bin = atob(dataUrl.split(",")[1]);
          const arr = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
          resolve(new Blob([arr], { type: "image/png" }));
        } catch (err) {
          reject(err);
        }
      }, "image/png");
    } else {
      try {
        const dataUrl = canvas.toDataURL("image/png");
        const bin = atob(dataUrl.split(",")[1]);
        const arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        resolve(new Blob([arr], { type: "image/png" }));
      } catch (err) {
        reject(err);
      }
    }
  });
}

async function downloadCertificatePng() {
  const btn = document.getElementById("downloadCertBtn");
  const prevLabel = btn ? btn.textContent : "";
  if (btn) {
    btn.disabled = true;
    btn.textContent = "جارٍ تجهيز الشهادة...";
  }
  try {
    if (document.fonts) {
      try {
        await Promise.all([
          document.fonts.load("900 56px 'Cairo'"),
          document.fonts.load("800 36px 'Cairo'"),
          document.fonts.load("700 26px 'Cairo'")
        ]);
      } catch (e) {}
      try {
        await document.fonts.ready;
      } catch (e) {}
    }

    const info = getCertSnapshot_();
    const logoImg = await loadCertLogoImage_();
    const W = 1200;
    const fontStack = "'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif";

    const scratch = document.createElement("canvas");
    const mctx = scratch.getContext("2d");
    mctx.direction = "rtl";

    const kickerText = `شهادة نتيجة امتحان ${info.courseName}`;
    mctx.font = `800 30px ${fontStack}`;
    const kickerLines = wrapCanvasLines_(mctx, kickerText, 960);

    mctx.font = `700 23px ${fontStack}`;
    const subLines = info.courseSubtitle ? wrapCanvasLines_(mctx, info.courseSubtitle, 960) : [];

    mctx.font = `900 54px ${fontStack}`;
    const studentLines = wrapCanvasLines_(mctx, info.studentName, 960).map(l => fitSingleLine_(mctx, l, 960));

    mctx.font = `700 28px ${fontStack}`;
    const examLines = wrapCanvasLines_(mctx, info.examName, 940);

    mctx.font = `900 35px ${fontStack}`;
    const gradeLines = wrapCanvasLines_(mctx, `التقدير: ${info.grade}`, 940);

    const units = Array.isArray(info.unitBreakdown) ? info.unitBreakdown : [];
    const unitRows = Math.ceil(units.length / 2);
    const unitGridH = unitRows > 0 ? (unitRows * 86 + (unitRows - 1) * 14 + 34) : 0;

    const H = Math.max(
      1280,
      110 + // top margin
      146 + // logo
      kickerLines.length * 44 +
      (subLines.length ? subLines.length * 36 + 14 : 10) +
      22 +
      studentLines.length * 72 +
      16 +
      examLines.length * 42 +
      36 +
      132 + // score pill
      30 +
      gradeLines.length * 50 +
      28 +
      unitGridH +
      92 + // wish box
      118  // footer + bottom margin
    );

    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");

    // 1. Obsidian & Champagne Gold luxury gradient background
    const bgGrad = ctx.createLinearGradient(0, 0, W * 0.35, H);
    bgGrad.addColorStop(0, "#1D1B24");
    bgGrad.addColorStop(0.52, "#121116");
    bgGrad.addColorStop(1, "#09090B");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // Subtle radial gold glow at top center
    const topGlow = ctx.createRadialGradient(W / 2, 140, 10, W / 2, 140, 520);
    topGlow.addColorStop(0, "rgba(245, 220, 134, 0.20)");
    topGlow.addColorStop(0.5, "rgba(212, 175, 55, 0.08)");
    topGlow.addColorStop(1, "rgba(212, 175, 55, 0)");
    ctx.fillStyle = topGlow;
    ctx.fillRect(0, 0, W, 700);

    // Subtle center watermark logo
    if (logoImg) {
      try {
        ctx.save();
        ctx.globalAlpha = 0.055;
        const wmSize = 420;
        ctx.drawImage(logoImg, (W - wmSize) / 2, (H - wmSize) / 2, wmSize, wmSize);
        ctx.restore();
      } catch (e) {}
    }

    // 2. Double gold frame & corner brackets
    roundRectPath_(ctx, 28, 28, W - 56, H - 56, 36);
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = "#D4AF37";
    ctx.stroke();

    roundRectPath_(ctx, 44, 44, W - 88, H - 88, 26);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "rgba(212, 175, 55, 0.28)";
    ctx.stroke();

    const drawCorner = (cx, cy, sx, sy) => {
      ctx.beginPath();
      ctx.moveTo(cx, cy + sy * 44);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx + sx * 44, cy);
      ctx.lineWidth = 5;
      ctx.lineCap = "round";
      ctx.strokeStyle = "#F5DC86";
      ctx.stroke();
    };
    drawCorner(60, 60, 1, 1);
    drawCorner(W - 60, 60, -1, 1);
    drawCorner(60, H - 60, 1, -1);
    drawCorner(W - 60, H - 60, -1, -1);

    // 2b. Subtle brushed-gold header seal accent
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.direction = "ltr";
    ctx.font = "700 18px 'Segoe UI', Tahoma, Arial, sans-serif";
    ctx.fillStyle = "#D4AF37";
    ctx.fillText("MADE BY POLAR", W / 2, 68);
    ctx.restore();

    let y = 94;

    // 3. Top Logo
    if (logoImg) {
      try {
        ctx.save();
        ctx.shadowColor = "rgba(212, 175, 55, 0.38)";
        ctx.shadowBlur = 24;
        ctx.drawImage(logoImg, (W - 124) / 2, y, 124, 124);
        ctx.restore();
      } catch (e) {}
    }
    y += 146;

    // 4. Course Kicker & Subtitle
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.direction = "rtl";
    ctx.font = `800 30px ${fontStack}`;
    ctx.fillStyle = "#F5DC86";
    kickerLines.forEach(line => {
      ctx.fillText(line, W / 2, y + 18);
      y += 44;
    });

    if (subLines.length) {
      ctx.font = `700 23px ${fontStack}`;
      ctx.fillStyle = "#A69E90";
      subLines.forEach(line => {
        ctx.fillText(line, W / 2, y + 16);
        y += 36;
      });
      y += 14;
    } else {
      y += 10;
    }

    // Gold accent divider under header
    ctx.beginPath();
    ctx.moveTo(W / 2 - 110, y + 6);
    ctx.lineTo(W / 2 + 110, y + 6);
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(212, 175, 55, 0.45)";
    ctx.stroke();
    y += 26;

    // 5. Student Name
    ctx.direction = "rtl";
    ctx.font = `900 54px ${fontStack}`;
    ctx.fillStyle = "#F7F3E8";
    studentLines.forEach(line => {
      ctx.fillText(line, W / 2, y + 34);
      y += 72;
    });

    // 6. Exam Name
    y += 8;
    ctx.font = `700 28px ${fontStack}`;
    ctx.fillStyle = "#A69E90";
    examLines.forEach(line => {
      ctx.fillText(line, W / 2, y + 18);
      y += 42;
    });

    // 7. Score & Percentage Highlight Pill
    y += 28;
    ctx.direction = "ltr";
    const scoreStr = `${info.score} / ${info.total}`;
    const pctStr = `(${info.pct}%)`;
    ctx.font = `900 72px ${fontStack}`;
    const scoreW = ctx.measureText(scoreStr).width;
    ctx.font = `800 38px ${fontStack}`;
    const pctW = ctx.measureText(pctStr).width;
    const scoreGap = 24;
    const boxW = Math.min(W - 180, Math.max(410, Math.ceil(scoreW + pctW + scoreGap + 120)));
    const boxH = 128;
    const boxX = (W - boxW) / 2;

    roundRectPath_(ctx, boxX, y, boxW, boxH, 30);
    ctx.fillStyle = "rgba(212, 175, 55, 0.14)";
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "#D4AF37";
    ctx.stroke();

    const pairW = pctW + scoreGap + scoreW;
    const pairLeft = (W - pairW) / 2;
    const midY = y + boxH / 2;

    ctx.font = `800 38px ${fontStack}`;
    ctx.fillStyle = "#F7F3E8";
    ctx.fillText(pctStr, pairLeft + pctW / 2, midY + 4);

    ctx.font = `900 72px ${fontStack}`;
    ctx.fillStyle = "#F5DC86";
    ctx.fillText(scoreStr, pairLeft + pctW + scoreGap + scoreW / 2, midY);

    y += boxH + 30;

    // 8. Grade
    ctx.direction = "rtl";
    ctx.font = `900 35px ${fontStack}`;
    ctx.fillStyle = info.gradeHex || "#10B981";
    gradeLines.forEach(line => {
      ctx.fillText(line, W / 2, y + 22);
      y += 50;
    });

    // 9. Unit Breakdown Grid (2 columns RTL if present)
    if (units.length > 0) {
      y += 18;
      const gridW = 960;
      const colGap = 18;
      const rowGap = 14;
      const cellW = (gridW - colGap) / 2;
      const cellH = 86;
      const gridLeft = (W - gridW) / 2;

      units.forEach((u, idx) => {
        const row = Math.floor(idx / 2);
        const isRightCol = (idx % 2) === 0;
        const isSingleLastRow = (idx === units.length - 1) && (units.length % 2 === 1);
        const cx = isSingleLastRow
          ? (W - cellW) / 2
          : (isRightCol ? (gridLeft + cellW + colGap) : gridLeft);
        const cy = y + row * (cellH + rowGap);

        roundRectPath_(ctx, cx, cy, cellW, cellH, 18);
        ctx.fillStyle = "rgba(247, 243, 232, 0.04)";
        ctx.fill();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = "rgba(212, 175, 55, 0.24)";
        ctx.stroke();

        ctx.direction = "rtl";
        ctx.textAlign = "right";
        ctx.font = `700 22px ${fontStack}`;
        ctx.fillStyle = "#DDD6C7";
        const uLabel = fitSingleLine_(ctx, u.name, cellW - 150);
        ctx.fillText(uLabel, cx + cellW - 22, cy + cellH / 2);

        ctx.direction = "ltr";
        ctx.textAlign = "left";
        ctx.font = `900 28px ${fontStack}`;
        ctx.fillStyle = "#F5DC86";
        ctx.fillText(`${u.ok} / ${u.denom}`, cx + 22, cy + cellH / 2);
      });

      y += unitRows * cellH + (unitRows - 1) * rowGap + 28;
    } else {
      y += 22;
    }

    // 10. Wish Pill
    ctx.textAlign = "center";
    ctx.direction = "rtl";
    const wishText = "نتمنى لكم النجاح والتوفيق";
    ctx.font = `900 28px ${fontStack}`;
    const wishW = Math.ceil(ctx.measureText(wishText).width + 76);
    const wishH = 62;
    roundRectPath_(ctx, (W - wishW) / 2, y, wishW, wishH, 18);
    ctx.fillStyle = "rgba(212, 175, 55, 0.12)";
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "rgba(212, 175, 55, 0.36)";
    ctx.stroke();
    ctx.fillStyle = "#F5DC86";
    ctx.fillText(wishText, W / 2, y + wishH / 2);

    // 11. Footer divider + signature ("made by polar" • Course • Date)
    const footerY = H - 86;
    ctx.beginPath();
    ctx.moveTo(100, footerY - 26);
    ctx.lineTo(W - 100, footerY - 26);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = "rgba(247, 243, 232, 0.10)";
    ctx.stroke();

    const sigFontReg = "600 24px 'Segoe UI', Tahoma, Arial, sans-serif";
    const sigFontBold = "800 25px 'Segoe UI', Tahoma, Arial, sans-serif";
    const metaFont = `700 24px ${fontStack}`;

    ctx.font = sigFontReg;
    const madeByW = ctx.measureText("made by ").width;
    ctx.font = sigFontBold;
    const polarW = ctx.measureText("polar").width;
    const sigW = madeByW + polarW;

    ctx.font = metaFont;
    const sepStr = "   •   ";
    const sepW = ctx.measureText(sepStr).width;
    const dateTxt = info.dateStr;
    const dateW = ctx.measureText(dateTxt).width;
    const courseFootTxt = info.courseName;
    const courseFootW = ctx.measureText(courseFootTxt).width;

    const totalFootW = sigW + sepW + courseFootW + sepW + dateW;
    let fx = (W - totalFootW) / 2;

    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.direction = "ltr";
    ctx.fillStyle = "#D4AF37";
    ctx.font = sigFontReg;
    ctx.fillText("made by ", fx, footerY);
    fx += madeByW;
    ctx.font = sigFontBold;
    ctx.fillText("polar", fx, footerY);
    fx += polarW;

    ctx.font = metaFont;
    ctx.fillStyle = "#A69E90";
    ctx.fillText(sepStr, fx, footerY);
    fx += sepW;

    ctx.direction = "rtl";
    ctx.textAlign = "right";
    ctx.fillStyle = "#DDD6C7";
    ctx.fillText(courseFootTxt, fx + courseFootW, footerY);
    fx += courseFootW;

    ctx.direction = "ltr";
    ctx.textAlign = "left";
    ctx.fillStyle = "#A69E90";
    ctx.fillText(sepStr, fx, footerY);
    fx += sepW;

    ctx.direction = "rtl";
    ctx.textAlign = "right";
    ctx.fillStyle = "#A69E90";
    ctx.fillText(dateTxt, fx + dateW, footerY);

    const blob = await canvasToPngBlob_(canvas);
    const safeStudent = String(info.studentName || "طالب")
      .replace(/[\\/:*?"<>|]+/g, "")
      .trim()
      .replace(/\s+/g, "_")
      .slice(0, 32) || "طالب";
    const safeCourse = String(info.courseName || "السلوك_الإداري")
      .replace(/[\\/:*?"<>|]+/g, "")
      .trim()
      .replace(/\s+/g, "_");

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `شهادة_${safeCourse}_${safeStudent}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);

    showToast_("بدأ تنزيل الشهادة. لو ما ظهرتش، افتح الموقع في Chrome أو Safari.", "ok");
  } catch (err) {
    console.error("Certificate PNG export failed:", err);
    showToast_("تعذر إنشاء صورة الشهادة حالياً", "bad");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = prevLabel || "تحميل الشهادة كصورة PNG";
    }
  }
}

function legacyCopyText_(text) {
  const prevFocus = document.activeElement;
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.cssText = "position:fixed;inset-block-start:0;opacity:0;pointer-events:none;";
  document.body.appendChild(ta);
  ta.select();
  try {
    return document.execCommand("copy");
  } catch (e) {
    return false;
  } finally {
    ta.remove();
    if (prevFocus && typeof prevFocus.focus === "function") {
      try { prevFocus.focus({ preventScroll: true }); } catch (e) {}
    }
  }
}

async function copyTextWithFallback_(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {}
  }
  return legacyCopyText_(text);
}

async function shareCertificateResult() {
  const info = getCertSnapshot_();
  const summaryLines = [
    `شهادة نتيجة امتحان ${info.courseName}`,
    `الطالب: ${info.studentName}`,
    `الاختبار: ${info.examName}`,
    `الدرجة: ${info.score} / ${info.total} (${info.pct}%)`,
    `التقدير: ${info.grade}`,
    `التاريخ: ${info.dateStr}`,
    "made by polar"
  ];
  const isHttp = /^https?:$/i.test(window.location.protocol);
  const shareUrl = isHttp ? window.location.href.split("#")[0] : "";
  const shareText = summaryLines.join("\n");

  if (typeof navigator.share === "function") {
    const sharePayload = {
      title: `شهادة نتيجة امتحان ${info.courseName}`,
      text: shareText
    };
    if (shareUrl) sharePayload.url = shareUrl;
    try {
      await navigator.share(sharePayload);
      showToast_("تمت مشاركة النتيجة بنجاح", "ok");
      return;
    } catch (err) {
      if (err && err.name === "AbortError") return;
    }
  }

  const fullCopyText = shareUrl ? `${shareText}\n${shareUrl}` : shareText;
  const copied = await copyTextWithFallback_(fullCopyText);
  if (copied) {
    showToast_("تم نسخ النتيجة إلى الحافظة بنجاح", "ok");
  } else {
    showToast_("تعذر نسخ النتيجة تلقائياً", "bad");
  }
}

function getAccuracyLevel_(pct) {
  if (pct >= 80) return "level-ok";
  if (pct >= 60) return "level-gold";
  return "level-bad";
}

function renderWeakPointAnalytics_(breakdown) {
  const card = document.getElementById("weakPointCard");
  const listEl = document.getElementById("weakPointList");
  const badgeEl = document.getElementById("weakPointBadge");
  const subEl = document.getElementById("weakPointSub");
  const btnEl = document.getElementById("trainWeakestBtn");
  if (!card || !listEl) return;

  const valid = (Array.isArray(breakdown) ? breakdown : [])
    .filter(b => b && b.denom > 0)
    .map(b => {
      const pct = Math.min(100, Math.round((b.ok / b.denom) * 100));
      const wrong = Math.max(0, b.denom - b.ok);
      return Object.assign({}, b, { pct, wrong, level: getAccuracyLevel_(pct) });
    });

  if (!valid.length) {
    lastWeakestUnitId = null;
    card.style.display = "none";
    listEl.innerHTML = "";
    return;
  }

  // Sort copy to find lowest-scoring unit (lowest accuracy, then most wrong answers)
  const weakest = valid.slice().sort((a, b) => (a.pct - b.pct) || (b.wrong - a.wrong) || (a.id - b.id))[0];
  lastWeakestUnitId = weakest ? weakest.id : null;

  const allPerfect = valid.every(b => b.pct === 100);
  if (subEl) {
    subEl.textContent = allPerfect
      ? "أداء رائع! حققت دقة 100% في جميع الوحدات التي أجبت عنها."
      : "نسبة الدقة في كل وحدة دراسية بناءً على إجاباتك في هذه الجلسة";
  }

  if (badgeEl) {
    badgeEl.style.display = "inline-flex";
    badgeEl.className = `analytics-badge ${weakest.level}`;
    badgeEl.textContent = allPerfect
      ? `أعلى إتقان: ${weakest.pct}%`
      : `أضعف فصل: ${weakest.shortName} (${weakest.pct}%)`;
  }

  listEl.innerHTML = valid.map(b => {
    const isWeakest = !allPerfect && b.id === weakest.id;
    const itemCls = `analytics-item ${isWeakest ? `is-weakest ${b.level}` : ""}`;
    const pillHtml = isWeakest
      ? `<span class="analytics-weak-pill ${b.level}">الأكثر حاجة للمراجعة</span>`
      : "";
    return `
      <div class="${itemCls}">
        <div class="analytics-item-top">
          <div class="analytics-unit-wrap">
            <span class="analytics-unit-name">${escapeHtml(b.name)}</span>
            ${pillHtml}
          </div>
          <div class="analytics-unit-stats tabular">
            <span class="analytics-score">${b.ok} / ${b.denom}</span>
            <span class="analytics-pct ${b.level}">${b.pct}%</span>
          </div>
        </div>
        <div class="analytics-bar-track" role="progressbar" aria-valuenow="${b.pct}" aria-valuemin="0" aria-valuemax="100" aria-label="${escapeHtml(b.name)}: ${b.pct}%">
          <div class="analytics-bar-fill ${b.level}" style="width:${b.pct}%;"></div>
        </div>
      </div>`;
  }).join("");

  if (btnEl) {
    btnEl.disabled = lastWeakestUnitId === null;
    btnEl.textContent = "تدرّب على أضعف فصل الآن";
  }
  card.style.display = "block";
}

function trainWeakestUnit() {
  if (lastWeakestUnitId === null) {
    openInfoModal("لا توجد وحدة محددة", "حل بعض الأسئلة أولاً ليتم تحليل أدائك وتحديد أضعف فصل.");
    return;
  }
  const unitList = QUESTIONS.filter(q => q.unit === lastWeakestUnitId);
  if (!unitList.length) {
    openInfoModal("لا توجد أسئلة متاحة", "لا توجد أسئلة مسجلة لهذه الوحدة حالياً.");
    return;
  }
  const unitObj = UNIT_BY_ID[lastWeakestUnitId];
  const unitLabel = unitObj ? unitObj.name : "أضعف فصل";

  stopCustomTimer_();
  session.mode = "custom";
  session.customBaseTitle = `تدريب أضعف فصل — ${unitLabel}`;
  session.title = `تدريب: ${unitLabel}`;
  session.list = orderMcqThenTf(unitList, true);
  session.idx = 0;
  session.customAns = {};
  session.customDurationSec = 0;
  session.customEndsAt = null;

  showView("quiz");
  renderQuiz();
}

function toggleReviewList() {
  const host = document.getElementById("reviewListHost");
  if (host.style.display === "block") {
    host.style.display = "none";
    return;
  }
  let html = "";
  session.reviewItems.forEach(item => {
    const q = item.q;
    const chTxt = item.chosen !== undefined ? escapeHtml(q.opts[item.chosen]) : "لم تُجب عنه";
    const rightTxt = escapeHtml(q.opts[q.ans]);
    const expContent = q.expHtml ? q.expHtml : escapeHtml(q.exp);
    html += `
      <div class="review-item ${item.isOk ? 'r-ok' : 'r-bad'}">
        ${q.table || ""}
        <div style="font-weight:800;margin-bottom:8px;">${item.num}. ${escapeHtml(q.q)}</div>
        <div style="font-size:0.88rem;margin-bottom:4px;color:${item.isOk ? 'var(--ok)' : 'var(--bad)'};font-weight:700;">
          ${item.isOk ? 'إجابتك صحيحة:' : 'إجابتك:'} ${chTxt}
        </div>
        ${!item.isOk ? `<div style="font-size:0.88rem;margin-bottom:6px;color:var(--ok);font-weight:700;">الإجابة الصحيحة: ${rightTxt}</div>` : ''}
        <div style="font-size:0.85rem;color:var(--text-muted);background:var(--bg-soft);padding:8px 11px;border-radius:10px;">
          <strong>التعليل:</strong> ${expContent}
        </div>
      </div>`;
  });
  host.innerHTML = html;
  host.style.display = "block";
  host.scrollIntoView({ behavior: "smooth" });
}

/* ==================== MODALS & RESET ==================== */
let modalPromptMode = false;
let modalCancelCallback = null;

function openConfirmModal(title, text, onOk) {
  modalPromptMode = false;
  modalCancelCallback = null;
  document.getElementById("modalTitle").textContent = title;
  document.getElementById("modalText").textContent = text;
  const inp = document.getElementById("modalInput");
  inp.style.display = "none";
  inp.removeAttribute("maxlength");
  const okBtn = document.getElementById("modalOkBtn");
  okBtn.style.display = "inline-flex";
  okBtn.textContent = "تأكيد";
  document.getElementById("modalCancelBtn").textContent = "إلغاء";
  modalCallback = onOk;
  document.getElementById("confirmModal").classList.add("open");
}

function openPromptModal(title, text, placeholder, inputType, onOk, okLabel, cancelLabel, onCancel, maxLen) {
  modalPromptMode = true;
  modalCancelCallback = onCancel || null;
  document.getElementById("modalTitle").textContent = title;
  document.getElementById("modalText").textContent = text;
  const inp = document.getElementById("modalInput");
  inp.style.display = "block";
  inp.type = inputType || "text";
  inp.value = "";
  inp.placeholder = placeholder || "";
  if (typeof maxLen === "number" && maxLen > 0) {
    inp.setAttribute("maxlength", String(maxLen));
  } else {
    inp.removeAttribute("maxlength");
  }
  const okBtn = document.getElementById("modalOkBtn");
  okBtn.style.display = "inline-flex";
  okBtn.textContent = okLabel || "تأكيد";
  document.getElementById("modalCancelBtn").textContent = cancelLabel || "إلغاء";
  modalCallback = onOk;
  document.getElementById("confirmModal").classList.add("open");
  setTimeout(() => inp.focus(), 80);
}

function openInfoModal(title, text) {
  modalPromptMode = false;
  modalCancelCallback = null;
  document.getElementById("modalTitle").textContent = title;
  document.getElementById("modalText").textContent = text;
  const inp = document.getElementById("modalInput");
  inp.style.display = "none";
  inp.removeAttribute("maxlength");
  document.getElementById("modalOkBtn").style.display = "none";
  document.getElementById("modalCancelBtn").textContent = "إغلاق";
  modalCallback = null;
  document.getElementById("confirmModal").classList.add("open");
}

function closeModal() {
  document.getElementById("confirmModal").classList.remove("open");
  modalCallback = null;
  modalCancelCallback = null;
  modalPromptMode = false;
}

/* ==================== LOCAL & CLOUD SYNC: TOP 10 & LEADER PANEL ==================== */
let adminPassSession = "";
let adminRowsCache = [];
let footerTapCount = 0;
let footerTapTimer = null;

function getLocalResultsKey_() {
  return `${STORAGE_KEY}_results`;
}

function saveLocalResultRecord_(payload) {
  try {
    const key = getLocalResultsKey_();
    const existing = JSON.parse(localStorage.getItem(key) || "[]");
    const rows = Array.isArray(existing) ? existing : [];
    const total = toNum_(payload.total, 0);
    const solved = toNum_(payload.solved, 0);
    const score = toNum_(payload.score, 0);
    const denom = (payload.examType !== "محاكاة امتحان الكلية" && solved > 0) ? solved : total;
    const pct = denom > 0 ? Math.min(100, Math.round((score / denom) * 100)) : 0;
    const nowStr = new Date().toLocaleString("ar-EG", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

    rows.push({
      rowIdx: rows.length + 1,
      name: payload.name || getSyncName_(),
      examType: payload.examType || "التدريب الشامل",
      score,
      solved,
      total,
      pct,
      unitScores: isPlainObj_(payload.unitScores) ? payload.unitScores : {},
      durationSec: toNum_(payload.durationSec, 0),
      clientId: payload.clientId || state.clientId || "",
      time: nowStr
    });
    localStorage.setItem(key, JSON.stringify(rows));
  } catch (e) {}
}

function getLocalResultsRows_() {
  try {
    const parsed = JSON.parse(localStorage.getItem(getLocalResultsKey_()) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

function formatDurationAr(sec) {
  const s = Math.max(0, Math.floor(toNum_(sec, 0)));
  if (s <= 0) return "—";
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  if (mins === 0) return `${rem} ثانية`;
  return `${mins} د ${rem} ث`;
}

function getAnonLabel_() {
  const cid = String(state.clientId || "");
  const code = cid.replace(/^u_/, "").replace(/[^a-zA-Z0-9]/g, "").slice(0, 4).toUpperCase() || "0000";
  return `بدون اسم #${code}`;
}

function getSyncName_() {
  const clean = (state.studentName || "").trim();
  return clean ? clean : getAnonLabel_();
}

function isAnonName_(name) {
  const s = String(name || "").trim();
  return !s || s === "طالب بدون اسم" || s.startsWith("بدون اسم");
}

const PENDING_SYNC_KEY = "ob_pending_sync_v1";
const SYNC_TIMEOUT_MS = 20000;
let isSyncing = false;
let activeCertSyncId = null;
const inFlightSyncIds = new Set();

function createSyncId_() {
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function getPendingSyncQueue_() {
  try {
    const parsed = JSON.parse(localStorage.getItem(PENDING_SYNC_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

function setPendingSyncQueue_(queue) {
  try {
    if (!Array.isArray(queue) || queue.length === 0) {
      localStorage.removeItem(PENDING_SYNC_KEY);
    } else {
      localStorage.setItem(PENDING_SYNC_KEY, JSON.stringify(queue));
    }
  } catch (e) {}
}

function enqueuePendingSync_(payload, opts) {
  if (!payload || typeof payload !== "object") return;
  if (!payload.syncId) payload.syncId = createSyncId_();
  const forceAutoSync = opts && typeof opts.forceAutoSync === "boolean" ? opts.forceAutoSync : true;
  let queue = getPendingSyncQueue_();
  if (queue.some(item => item && item.syncId === payload.syncId)) return;
  const entry = Object.assign({}, payload, { syncId: payload.syncId });
  if (forceAutoSync) entry.autoSync = true;
  if (entry.autoSync && entry.examType === "التدريب الشامل") {
    queue = queue.filter(i => !(i && i.autoSync && i.examType === entry.examType && i.clientId === entry.clientId));
  }
  queue.push(entry);
  setPendingSyncQueue_(queue);
}

function removePendingSyncById_(syncId) {
  if (!syncId) return;
  const queue = getPendingSyncQueue_();
  const next = queue.filter(item => item && item.syncId !== syncId);
  if (next.length !== queue.length) setPendingSyncQueue_(next);
}

function isRetryableServerError_(errMsg) {
  return /مشغول|busy|lock|timeout|مهلة/i.test(String(errMsg || ""));
}

function showOfflineQueuedStatus_(el, payload, customMsg) {
  if (el) {
    el.style.display = "block";
    el.className = "sync-status";
    const isOffline = typeof navigator !== "undefined" && navigator.onLine === false;
    el.textContent = customMsg || (isOffline
      ? "تم حفظ النتيجة محلياً وسيتم رفعها تلقائياً عند عودة الاتصال بالإنترنت."
      : "تم حفظ النتيجة محلياً وتعذر رفعها حالياً، وسيُعاد المحاولة تلقائياً.");
  }
  const rankBox = document.getElementById("certRankBox");
  if (rankBox && rankBox.style.display !== "none") {
    const rankMain = document.getElementById("certRankMain");
    if (rankMain) rankMain.textContent = "الترتيب غير متاح حالياً";
    const rankSub = document.getElementById("certRankSub");
    if (rankSub) {
      rankSub.style.display = "none";
      rankSub.textContent = "";
    }
  }
  window._lastSyncPayload = payload;
}

async function sendScoreRequest_(payload, opts) {
  const fromQueue = Boolean(opts && opts.fromQueue);
  const el = fromQueue ? null : document.getElementById("certSyncStatus");
  if (!fromQueue) saveLocalResultRecord_(payload);

  if (!isCloudConfigured_()) {
    if (el) {
      el.style.display = "block";
      el.className = "sync-status ok";
      el.textContent = "تم حفظ درجتك محلياً على جهازك (وضع العمل المحلي).";
    }
    return { ok: false, permanent: false, reason: "unconfigured" };
  }

  if (!payload.syncId) payload.syncId = createSyncId_();
  const syncId = payload.syncId;

  if (!fromQueue) {
    activeCertSyncId = syncId;
    window._lastSyncPayload = payload;
    // Write-ahead: persist to queue BEFORE attempting network fetch
    enqueuePendingSync_(payload, { forceAutoSync: false });
  }

  const isCurrentCert = () => Boolean(el && activeCertSyncId === syncId);

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    if (isCurrentCert()) {
      showOfflineQueuedStatus_(el, payload);
    }
    return { ok: false, permanent: false, reason: "offline" };
  }

  // Prevent sending the same queued item twice concurrently in the same tab
  if (inFlightSyncIds.has(syncId)) {
    return { ok: false, permanent: false, reason: "in_flight" };
  }

  if (isCurrentCert()) {
    el.style.display = "block";
    el.className = "sync-status";
    el.textContent = isAnonName_(payload.name) ? "جارٍ حفظ النتيجة..." : "جارٍ تسجيل درجتك في السجل وقائمة أفضل 10...";
  }

  inFlightSyncIds.add(syncId);
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), SYNC_TIMEOUT_MS) : null;
  try {
    const fetchOpts = {
      method: "POST",
      redirect: "follow",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload)
    };
    if (controller) fetchOpts.signal = controller.signal;

    const res = await fetch(API_URL, fetchOpts);
    const resJson = await res.json().catch(() => null);
    if (res.ok && resJson && resJson.ok === true) {
      removePendingSyncById_(syncId);
      if (payload.autoSync && payload.examType === "التدريب الشامل") {
        const syncedCount = toNum_(payload.solved, 0);
        if (syncedCount > toNum_(state.lastAutoSyncedCount, 0)) {
          state.lastAutoSyncedCount = syncedCount;
          saveState();
        }
      }
      if (isCurrentCert()) {
        el.className = "sync-status ok";
        const isAnon = isAnonName_(payload.name);
        const isRankable = payload.examType === "محاكاة امتحان الكلية" || (payload.examType === "التدريب الشامل" && Number(payload.total) === QUESTIONS.length);
        const isTop10Eligible = !isAnon && isRankable;
        if (isAnon) {
          el.textContent = "تم حفظ نتيجتك في الإحصائيات العامة (اكتب اسمك في الرئيسية لو حابب تظهر في لوحة الشرف).";
        } else {
          el.textContent = isTop10Eligible
            ? "تم تسجيل درجتك بنجاح في السجل وقائمة أفضل 10."
            : "تم تسجيل درجتك بنجاح في سجل الطلاب.";
        }
        if (isRankable) {
          if (typeof resJson.rank === "number" && resJson.rank > 0) {
            applyServerRankToBench_(payload, resJson);
            renderCertRank_(resJson, payload);
          } else {
            fetchRankBench_(true).then(() => {
              if (!isCurrentCert()) return;
              const est = estimateRankFromBench_(payload);
              if (est) renderCertRank_(est, payload);
            });
          }
        }
      }
      return { ok: true, permanent: false, reason: "ok" };
    }

    // Explicit server rejection (ok: false) for an invalid payload must not block queued items behind it
    if (res.ok && resJson && resJson.ok === false) {
      const errMsg = String(resJson.error || "");
      const retryable = isRetryableServerError_(errMsg);
      if (!retryable) {
        removePendingSyncById_(syncId);
        if (isCurrentCert()) {
          showOfflineQueuedStatus_(el, payload, errMsg ? `تعذر تسجيل النتيجة: ${errMsg}` : "تعذر تسجيل النتيجة بسبب بيانات غير صالحة.");
        }
        return { ok: false, permanent: true, reason: errMsg || "rejected" };
      }
      if (isCurrentCert()) {
        showOfflineQueuedStatus_(el, payload);
      }
      return { ok: false, permanent: false, reason: errMsg || "busy" };
    }

    throw new Error("Invalid server response (HTTP " + res.status + ")");
  } catch (err) {
    if (isCurrentCert()) {
      showOfflineQueuedStatus_(el, payload);
    }
    return { ok: false, permanent: false, reason: String(err && err.message || err) };
  } finally {
    if (timer) clearTimeout(timer);
    inFlightSyncIds.delete(syncId);
  }
}

async function submitScoreToCloud(payload, opts) {
  const result = await sendScoreRequest_(payload, opts);
  return Boolean(result && result.ok === true);
}

async function flushPendingSync() {
  if (!isCloudConfigured_() || isSyncing) return;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  const queue = getPendingSyncQueue_();
  if (!queue.length) return;

  isSyncing = true;
  try {
    for (let i = 0; i < queue.length; i++) {
      if (typeof navigator !== "undefined" && navigator.onLine === false) break;
      const item = queue[i];
      if (!item || typeof item !== "object") continue;
      if (item.syncId && inFlightSyncIds.has(item.syncId)) continue;
      if (item.syncId && !getPendingSyncQueue_().some(q => q && q.syncId === item.syncId)) continue;
      const result = await sendScoreRequest_(item, { fromQueue: true });
      if (result.ok) {
        removePendingSyncById_(item.syncId);
      } else if (result.permanent) {
        // Invalid payload rejected by server — already removed; do not block items behind it
        continue;
      } else {
        // Transient error — keep queued and stop flushing for now
        break;
      }
    }
  } finally {
    isSyncing = false;
  }
}

let autoSyncToastTimer = null;

function buildFullTrainingPayload_() {
  const cleanName = (state.studentName || "").trim();
  const isAnon = !cleanName;
  let solved = 0, ok = 0;
  QUESTIONS.forEach(q => {
    const ch = state.trainAns[q.id];
    if (ch !== undefined) {
      solved++;
      if (ch === q.ans) ok++;
    }
  });
  if (solved < 5) return null;
  const breakdown = computeUnitBreakdown_(QUESTIONS, state.trainAns, true);
  return {
    solved,
    isAnon,
    payload: {
      name: isAnon ? getAnonLabel_() : cleanName,
      examType: "التدريب الشامل",
      score: ok,
      solved,
      total: QUESTIONS.length,
      unitScores: buildUnitScoresMap_(breakdown),
      durationSec: 0,
      clientId: state.clientId || "",
      autoSync: true,
      syncId: createSyncId_()
    }
  };
}

function flashAutoSyncPill_(msg) {
  const pill = document.getElementById("qzAutoSyncPill");
  if (!pill) return;
  pill.textContent = msg || "تم الحفظ في لوحة الشرف";
  pill.style.display = "inline-flex";
  clearTimeout(autoSyncToastTimer);
  autoSyncToastTimer = setTimeout(() => { pill.style.display = "none"; }, 2600);
}

function maybeAutoSyncTraining_(isPageLeave) {
  if (!isCloudConfigured_()) return;
  const info = buildFullTrainingPayload_();
  if (!info) return;
  if (info.payload.score < (Number(state.bestSyncedScore) || 0)) return;
  const solved = info.solved;
  const prev = toNum_(state.lastAutoSyncedCount, 0);

  if (isPageLeave) {
    if (solved <= prev) return;
    // Queue BEFORE beacon/keepalive so unconfirmed progress is re-sent on next load
    // with the same syncId (backend is idempotent on syncId).
    state.bestSyncedScore = info.payload.score;
    saveState();
    enqueuePendingSync_(info.payload, { forceAutoSync: true });
    const bodyStr = JSON.stringify(info.payload);
    let beaconQueued = false;
    try {
      if (typeof navigator !== "undefined" && navigator.sendBeacon) {
        beaconQueued = navigator.sendBeacon(API_URL, new Blob([bodyStr], { type: "text/plain;charset=utf-8" }));
      }
    } catch (e) {
      beaconQueued = false;
    }
    if (beaconQueued) return;

    fetch(API_URL, {
      method: "POST",
      redirect: "follow",
      keepalive: true,
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: bodyStr
    })
      .then(r => r.json().catch(() => null))
      .then(data => {
        if (data && data.ok === true) {
          removePendingSyncById_(info.payload.syncId);
          if (solved > toNum_(state.lastAutoSyncedCount, 0)) {
            state.lastAutoSyncedCount = solved;
            saveState();
          }
        }
      })
      .catch(() => {});
    return;
  }

  const hitMilestone = (solved === 5) || (solved % 10 === 0) || (solved === QUESTIONS.length);
  if (!hitMilestone || solved <= prev) return;

  state.bestSyncedScore = info.payload.score;
  saveState();
  enqueuePendingSync_(info.payload, { forceAutoSync: true });
  fetch(API_URL, {
    method: "POST",
    redirect: "follow",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(info.payload)
  })
    .then(r => r.json().catch(() => null).then(data => ({ resOk: r.ok, data })))
    .then(({ resOk, data }) => {
      if (resOk && data && data.ok === true) {
        removePendingSyncById_(info.payload.syncId);
        if (solved > toNum_(state.lastAutoSyncedCount, 0)) {
          state.lastAutoSyncedCount = solved;
          saveState();
        }
        if (typeof data.rank === "number" && data.rank > 0) {
          applyServerRankToBench_(info.payload, data);
          updateLiveHud_();
        }
        if (!info.isAnon) {
          const msg = (typeof data.rank === "number" && data.rank > 0)
            ? `تم التحديث — ترتيبك #${toNum_(data.rank, 0)} من ${toNum_(data.totalParticipants, 0)}`
            : "تم تحديث درجتك في لوحة الشرف";
          flashAutoSyncPill_(msg);
        }
      } else if (resOk && data && data.ok === false && !isRetryableServerError_(data.error)) {
        removePendingSyncById_(info.payload.syncId);
      }
    })
    .catch(() => {});
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    maybeAutoSyncTraining_(true);
  } else {
    if (navigator.onLine) flushPendingSync();
    if (!checkExpiredMock_()) {
      tickMockTimer_();
      if (document.getElementById("view-home").classList.contains("active")) {
        updateHomeUI();
      }
    }
  }
});

window.addEventListener("online", flushPendingSync);

window.addEventListener("pagehide", () => {
  maybeAutoSyncTraining_(true);
});

/* ==================== LIVE RANK ENGINE ==================== */
let rankBench = {
  loaded: false,
  loading: false,
  fetchedAt: 0,
  otherTrainScores: null,
  otherMockList: null,
  top10Train: [],
  top10Mock: [],
  trainParticipants: 0,
  mockParticipants: 0,
  serverTrainRank: null,
  serverMockRank: null
};

async function fetchRankBench_(force) {
  if (!isCloudConfigured_()) return;
  const now = Date.now();
  if (!force && rankBench.loaded && (now - rankBench.fetchedAt) < 45000) {
    updateLiveHud_();
    return;
  }
  if (rankBench.loading) return;
  rankBench.loading = true;
  try {
    const cid = encodeURIComponent(state.clientId || "");
    const nm = encodeURIComponent((state.studentName || "").trim());
    const res = await fetch(`${API_URL}?action=top10&cid=${cid}&name=${nm}&_t=${now}`);
    const data = await res.json();
    if (data && data.ok) {
      rankBench.loaded = true;
      rankBench.fetchedAt = Date.now();
      rankBench.top10Mock = Array.isArray(data.top10Mock) ? data.top10Mock : (Array.isArray(data.top10) ? data.top10 : []);
      rankBench.top10Train = Array.isArray(data.top10Train) ? data.top10Train : [];
      rankBench.mockParticipants = toNum_(data.totalParticipants, 0);
      rankBench.trainParticipants = toNum_(data.trainParticipants, 0);
      if (Array.isArray(data.otherTrainScores)) rankBench.otherTrainScores = data.otherTrainScores.map(v => toNum_(v, 0));
      if (Array.isArray(data.otherMockList)) rankBench.otherMockList = data.otherMockList;
      lbDataCache = data;
      updateLiveHud_();
    }
  } catch (e) {
  } finally {
    rankBench.loading = false;
  }
}

function applyServerRankToBench_(payload, resJson) {
  if (Array.isArray(resJson.otherTrainScores)) {
    rankBench.otherTrainScores = resJson.otherTrainScores.map(v => toNum_(v, 0));
    rankBench.loaded = true;
    rankBench.fetchedAt = Date.now();
  }
  if (Array.isArray(resJson.otherMockList)) {
    rankBench.otherMockList = resJson.otherMockList;
    rankBench.loaded = true;
    rankBench.fetchedAt = Date.now();
  }
  if (payload.examType === "التدريب الشامل" && Number(payload.total) === QUESTIONS.length) {
    rankBench.serverTrainRank = {
      rank: toNum_(resJson.rank, 0),
      total: toNum_(resJson.totalParticipants, 0),
      score: payload.score,
      tenthScore: resJson.tenthScore != null ? toNum_(resJson.tenthScore, null) : null,
      isAnon: !!resJson.isAnon
    };
  } else if (payload.examType === "محاكاة امتحان الكلية") {
    rankBench.serverMockRank = {
      rank: toNum_(resJson.rank, 0),
      total: toNum_(resJson.totalParticipants, 0),
      score: payload.score,
      bestScore: resJson.bestScore != null ? toNum_(resJson.bestScore, 0) : undefined,
      tenthScore: resJson.tenthScore != null ? toNum_(resJson.tenthScore, null) : null,
      isAnon: !!resJson.isAnon
    };
  }
}

function computeLocalTrainRank_(myScore) {
  const isAnon = !(state.studentName || "").trim();
  if (rankBench.serverTrainRank && rankBench.serverTrainRank.score === myScore && rankBench.serverTrainRank.isAnon === isAnon) {
    return {
      rank: rankBench.serverTrainRank.rank,
      total: rankBench.serverTrainRank.total,
      exact: true,
      tenthScore: rankBench.serverTrainRank.tenthScore,
      isAnon
    };
  }
  if (Array.isArray(rankBench.otherTrainScores)) {
    const others = rankBench.otherTrainScores;
    const higher = others.filter(s => s > myScore).length;
    const rank = higher + 1;
    const total = others.length + 1;
    const sortedWithMe = others.concat([myScore]).sort((a, b) => b - a);
    const tenthScore = sortedWithMe.length >= 10 ? sortedWithMe[9] : null;
    return { rank, total, exact: true, tenthScore, isAnon };
  }
  if (rankBench.loaded) {
    const myNorm = (state.studentName || "").trim().toLowerCase();
    const othersTop = (rankBench.top10Train || []).filter(r => !myNorm || String(r.name || "").trim().toLowerCase() !== myNorm);
    const higher = othersTop.filter(r => toNum_(r.score, 0) > myScore).length;
    const total = Math.max(rankBench.trainParticipants, othersTop.length) + (othersTop.length === (rankBench.top10Train || []).length ? 1 : 0);
    if (higher < 10 && (othersTop.length < 10 || myScore >= toNum_(othersTop[othersTop.length - 1]?.score, 0))) {
      return { rank: higher + 1, total: Math.max(1, total), exact: true, tenthScore: othersTop.length >= 10 ? toNum_(othersTop[9].score, 0) : null, isAnon };
    }
    return { rank: null, total: Math.max(1, total), exact: false, tenthScore: othersTop.length >= 10 ? toNum_(othersTop[9].score, 0) : null, isAnon };
  }
  return null;
}

function estimateRankFromBench_(payload) {
  const isAnon = isAnonName_(payload.name);
  if (payload.examType === "التدريب الشامل") {
    const r = computeLocalTrainRank_(payload.score);
    if (!r) return null;
    return {
      rank: r.rank,
      totalParticipants: r.total,
      inTop10: !isAnon && r.rank !== null && r.rank <= 10,
      tenthScore: r.tenthScore,
      isAnon
    };
  }
  if (payload.examType === "محاكاة امتحان الكلية") {
    const myScore = toNum_(payload.score, 0);
    const myDur = toNum_(payload.durationSec, 999999);
    if (Array.isArray(rankBench.otherMockList)) {
      const others = rankBench.otherMockList;
      const higher = others.filter(o => toNum_(o.s, 0) > myScore || (toNum_(o.s, 0) === myScore && (toNum_(o.d, 999999) || 999999) < myDur)).length;
      const rank = higher + 1;
      const total = others.length + 1;
      return { rank, totalParticipants: total, inTop10: !isAnon && rank <= 10, isAnon };
    }
    const myNorm = String(payload.name || "").trim().toLowerCase();
    const othersTop = (rankBench.top10Mock || []).filter(r => isAnon || String(r.name || "").trim().toLowerCase() !== myNorm);
    const higher = othersTop.filter(r => toNum_(r.score, 0) > myScore || (toNum_(r.score, 0) === myScore && (toNum_(r.durationSec, 999999) || 999999) < myDur)).length;
    const total = Math.max(rankBench.mockParticipants, othersTop.length + 1);
    if (higher < 10) return { rank: higher + 1, totalParticipants: total, inTop10: !isAnon && (higher + 1) <= 10, isAnon };
    return { rank: null, totalParticipants: total, inTop10: false, isAnon };
  }
  return null;
}

function updateLiveHud_() {
  const hud = document.getElementById("qzLiveHud");
  if (!hud) return;
  if (session.mode === "mistakes") {
    hud.style.display = "none";
    return;
  }
  hud.style.display = "grid";

  const ansMap = getCurrentAnswerMap();
  const solvedEl = document.getElementById("hudSolvedVal");
  const gradeLbl = document.getElementById("hudGradeLbl");
  const gradeEl = document.getElementById("hudGradeVal");
  const gradeSub = document.getElementById("hudGradeSub");
  const rankCard = document.getElementById("hudRankCard");
  const rankLbl = document.getElementById("hudRankLbl");
  const rankVal = document.getElementById("hudRankVal");
  const rankSub = document.getElementById("hudRankSub");

  if (session.mode === "mock") {
    const answered = session.list.filter(q => ansMap[q.id] !== undefined).length;
    solvedEl.textContent = `${answered} / ${session.list.length}`;
    gradeLbl.textContent = "الدرجة";
    gradeEl.textContent = "تظهر فور التسليم";
    if (gradeSub) gradeSub.style.display = "none";
    rankCard.classList.remove("is-top10");

    if (!isCloudConfigured_()) {
      const bd = computeUnitBreakdown_(session.list, ansMap, false).filter(b => b.total > 0);
      rankLbl.textContent = "تقدم الوحدات";
      rankVal.textContent = `${bd.length} وحدات`;
      rankSub.style.display = "block";
      rankSub.className = "hud-sub muted";
      rankSub.textContent = bd.map(b => `${b.shortName}: ${b.solved}/${b.total}`).join(" • ");
      return;
    }

    rankLbl.textContent = "ترتيبك في لوحة الشرف";
    rankVal.textContent = "يُحسب فور التسليم";
    if (rankBench.loaded && rankBench.mockParticipants > 0) {
      rankSub.style.display = "block";
      rankSub.className = "hud-sub muted";
      rankSub.textContent = `بين ${rankBench.mockParticipants} مشارك في المحاكاة`;
    } else {
      rankSub.style.display = "none";
    }
    return;
  }

  let sessSolved = 0, sessOk = 0;
  session.list.forEach(q => {
    if (ansMap[q.id] !== undefined) {
      sessSolved++;
      if (ansMap[q.id] === q.ans) sessOk++;
    }
  });
  let totalSolvedAll = 0, totalOkAll = 0;
  QUESTIONS.forEach(q => {
    const ch = state.trainAns[q.id];
    if (ch !== undefined) {
      totalSolvedAll++;
      if (ch === q.ans) totalOkAll++;
    }
  });

  solvedEl.textContent = `${sessSolved} / ${session.list.length}`;
  gradeLbl.textContent = "درجتك ودقتك";
  if (sessSolved > 0) {
    const accPct = Math.round((sessOk / sessSolved) * 100);
    gradeEl.textContent = `${sessOk} / ${sessSolved}`;
    if (gradeSub) {
      gradeSub.style.display = "block";
      gradeSub.className = accPct >= 60 ? "hud-sub" : "hud-sub muted";
      gradeSub.textContent = `دقة ${accPct}%`;
    }
  } else {
    gradeEl.textContent = "0 / 0";
    if (gradeSub) gradeSub.style.display = "none";
  }

  if (session.mode === "custom" || !isCloudConfigured_()) {
    const bd = computeUnitBreakdown_(session.list, ansMap, true).filter(b => b.total > 0);
    rankCard.classList.remove("is-top10");
    rankLbl.textContent = "أداء الوحدات";
    rankVal.textContent = `${bd.length} وحدات`;
    rankSub.style.display = "block";
    rankSub.className = "hud-sub muted";
    rankSub.textContent = bd.map(b => `${b.shortName}: ${b.ok}/${b.solved}`).join(" • ");
    return;
  }

  rankLbl.textContent = "ترتيبك في لوحة الشرف";
  if (totalSolvedAll === 0) {
    rankCard.classList.remove("is-top10");
    rankVal.textContent = "ابدأ الحل";
    rankSub.style.display = "none";
    return;
  }
  if (!rankBench.loaded) {
    rankCard.classList.remove("is-top10");
    rankVal.textContent = "جارٍ الحساب...";
    rankSub.style.display = "none";
    return;
  }

  const rInfo = computeLocalTrainRank_(totalOkAll);
  if (!rInfo) {
    rankVal.textContent = "—";
    rankSub.style.display = "none";
    return;
  }

  if (rInfo.rank !== null) {
    const isTop10 = !rInfo.isAnon && rInfo.rank <= 10;
    rankCard.classList.toggle("is-top10", isTop10);
    rankVal.textContent = rInfo.isAnon
      ? `تقديري #${rInfo.rank} من ${rInfo.total}`
      : `المركز #${rInfo.rank} من ${rInfo.total}`;
    rankSub.style.display = "block";
    if (rInfo.isAnon) {
      rankSub.className = "hud-sub muted";
      rankSub.textContent = "اكتب اسمك للظهور في اللوحة";
    } else if (isTop10) {
      rankSub.className = "hud-sub";
      rankSub.textContent = totalSolvedAll < 5 ? `حل ${5 - totalSolvedAll} أسئلة للتثبيت` : "ضمن قائمة أفضل 10";
    } else if (typeof rInfo.tenthScore === "number") {
      const diff = Math.max(1, rInfo.tenthScore - totalOkAll + 1);
      rankSub.className = "hud-sub muted";
      rankSub.textContent = `باقي ${diff} درجة لأفضل 10`;
    } else {
      rankSub.style.display = "none";
    }
  } else {
    rankCard.classList.remove("is-top10");
    rankVal.textContent = `بعد العاشر من ${rInfo.total}`;
    rankSub.style.display = typeof rInfo.tenthScore === "number" ? "block" : "none";
    if (typeof rInfo.tenthScore === "number") {
      const diff = Math.max(1, rInfo.tenthScore - totalOkAll + 1);
      rankSub.className = "hud-sub muted";
      rankSub.textContent = `باقي ${diff} درجة لأفضل 10`;
    }
  }
}

function renderCertRankLoading_(payload) {
  const box = document.getElementById("certRankBox");
  const kicker = document.getElementById("certRankKicker");
  const main = document.getElementById("certRankMain");
  const sub = document.getElementById("certRankSub");
  const isMock = payload.examType === "محاكاة امتحان الكلية";
  box.style.display = "block";
  kicker.textContent = isMock ? "ترتيبك في لوحة الشرف — محاكاة الكلية" : "ترتيبك في لوحة الشرف — التدريب الشامل";
  const est = estimateRankFromBench_(payload);
  if (est && est.rank) {
    main.textContent = est.isAnon
      ? `ترتيبك التقديري: المركز #${est.rank} من ${est.totalParticipants}`
      : `المركز #${est.rank} من ${est.totalParticipants} طالباً`;
    sub.style.display = "block";
    sub.className = "cert-rank-sub muted";
    sub.textContent = "جارٍ التثبيت المباشر من لوحة الشرف...";
  } else {
    main.textContent = "جارٍ حساب ترتيبك في لوحة الشرف...";
    sub.style.display = "none";
  }
}

function renderCertRank_(res, payload) {
  const box = document.getElementById("certRankBox");
  const kicker = document.getElementById("certRankKicker");
  const main = document.getElementById("certRankMain");
  const sub = document.getElementById("certRankSub");
  const isMock = payload.examType === "محاكاة امتحان الكلية";
  const isAnon = !!res.isAnon || isAnonName_(payload.name);
  const rankNum = toNum_(res.rank, 0);
  const totalP = toNum_(res.totalParticipants, 0);
  box.style.display = "block";
  kicker.textContent = isMock ? "ترتيبك في لوحة الشرف — محاكاة الكلية" : "ترتيبك في لوحة الشرف — التدريب الشامل";

  if (rankNum > 0) {
    main.textContent = isAnon
      ? `ترتيبك التقديري: المركز #${rankNum} من ${totalP}`
      : `المركز #${rankNum} من ${totalP} طالباً`;
    sub.style.display = "block";
    if (isAnon) {
      sub.className = "cert-rank-sub muted";
      sub.textContent = "اكتب اسمك في الصفحة الرئيسية لتثبيت ترتيبك في لوحة الشرف";
    } else if (rankNum <= 10 || (res.tenthScore != null && payload.score > Number(res.tenthScore))) {
      sub.className = "cert-rank-sub";
      const bestS = res.bestScore != null ? toNum_(res.bestScore, 0) : null;
      const extra = (bestS !== null && bestS > payload.score)
        ? ` (بأعلى درجة لك: ${bestS}/${payload.total})`
        : "";
      sub.textContent = `مبروك! أنت ضمن قائمة أفضل 10${extra}`;
    } else if (res.tenthScore != null && Number.isFinite(Number(res.tenthScore))) {
      const diff = Math.max(1, toNum_(res.tenthScore, 0) - payload.score + 1);
      sub.className = "cert-rank-sub muted";
      sub.textContent = `باقي ${diff} درجة فقط لدخول قائمة أفضل 10`;
    } else {
      sub.style.display = "none";
    }
  } else {
    main.textContent = `خارج أفضل 10 من إجمالي ${totalP} مشارك`;
    sub.style.display = "none";
  }
}

function retryLastSync() {
  if (!window._lastSyncPayload) return;
  const p = window._lastSyncPayload;
  const isRankable = p.examType === "محاكاة امتحان الكلية" ||
    (p.examType === "التدريب الشامل" && Number(p.total) === QUESTIONS.length);
  if (isRankable && isCloudConfigured_()) {
    renderCertRankLoading_(p);
  }
  submitScoreToCloud(p);
}

let activeLbTab = "mock";
let lastResultLbTab = "mock";
let lbDataCache = null;

function buildLocalLbData_() {
  const rows = getLocalResultsRows_();
  const mockRows = rows
    .filter(r => r.examType === "محاكاة امتحان الكلية")
    .slice()
    .sort((a, b) => (toNum_(b.score, 0) - toNum_(a.score, 0)) || ((toNum_(a.durationSec, 0) || 999999) - (toNum_(b.durationSec, 0) || 999999)));
  const trainRows = rows
    .filter(r => r.examType === "التدريب الشامل")
    .slice()
    .sort((a, b) => (toNum_(b.score, 0) - toNum_(a.score, 0)) || (toNum_(b.pct, 0) - toNum_(a.pct, 0)));

  return {
    ok: true,
    isLocal: true,
    totalParticipants: mockRows.length,
    totalAttempts: mockRows.length,
    trainParticipants: trainRows.length,
    top10Mock: mockRows.slice(0, 10),
    top10Train: trainRows.slice(0, 10)
  };
}

function openLeaderboard(tab) {
  activeLbTab = (tab === "train") ? "train" : "mock";
  document.getElementById("tabLbMock").classList.toggle("active", activeLbTab === "mock");
  document.getElementById("tabLbTrain").classList.toggle("active", activeLbTab === "train");
  showView("leaderboard");
  fetchTop10();
}

function switchLbTab(tab) {
  activeLbTab = tab;
  document.getElementById("tabLbMock").classList.toggle("active", tab === "mock");
  document.getElementById("tabLbTrain").classList.toggle("active", tab === "train");
  if (!isCloudConfigured_()) {
    lbDataCache = buildLocalLbData_();
    renderLeaderboardTab();
    return;
  }
  if (lbDataCache) renderLeaderboardTab();
  else fetchTop10();
}

async function fetchTop10() {
  const host = document.getElementById("lbListHost");
  if (!isCloudConfigured_()) {
    lbDataCache = buildLocalLbData_();
    renderLeaderboardTab();
    return;
  }
  host.innerHTML = `<div class="empty-state">جارٍ تحميل لوحة الشرف...</div>`;
  try {
    const res = await fetch(API_URL + "?action=top10&_t=" + Date.now());
    const data = await res.json();
    if (!data || !data.ok) throw new Error(data && data.error ? data.error : "خطأ غير متوقع");
    lbDataCache = data;
    renderLeaderboardTab();
  } catch (err) {
    host.innerHTML = `<div class="empty-state">تعذر تحميل لوحة الشرف حالياً. يرجى المحاولة لاحقاً.</div>`;
  }
}

function renderLeaderboardTab() {
  const host = document.getElementById("lbListHost");
  const titleEl = document.getElementById("lbHeaderTitle");
  const sub = document.getElementById("lbStatsSub");
  const data = lbDataCache || {};
  const modeSuffix = data.isLocal ? " (سجل محلي على هذا الجهاز)" : "";

  if (activeLbTab === "mock") {
    titleEl.textContent = `لوحة الشرف — أفضل 10 في محاكاة الكلية (${formatQuestionsCount_(MOCK_TOTAL)})`;
    const totalParticipants = toNum_(data.totalParticipants, 0);
    const totalAttempts = toNum_(data.totalAttempts, 0);
    sub.textContent = `إجمالي المحاولات المسجلة: ${totalParticipants} (${totalAttempts} محاولة)${modeSuffix}`;
    const list = Array.isArray(data.top10Mock) ? data.top10Mock : (Array.isArray(data.top10) ? data.top10 : []);
    if (!list.length) {
      host.innerHTML = `<div class="empty-state">لا توجد نتائج مسجلة بعد في محاكاة امتحان الكلية (${formatQuestionsCount_(MOCK_TOTAL)}).<br>ابدأ المحاكاة الآن لتظهر نتيجتك هنا!</div>`;
      return;
    }
    let html = '<div class="lb-list">';
    list.forEach((row, i) => {
      const r = i + 1;
      const rCls = r <= 3 ? `rank-${r}` : "";
      const score = toNum_(row.score, 0);
      const total = toNum_(row.total, MOCK_TOTAL);
      const pct = toNum_(row.pct, total ? Math.round((score / total) * 100) : 0);
      const durSec = toNum_(row.durationSec, 0);
      const metaLine = durSec > 0 ? `الزمن: ${formatDurationAr(durSec)}` : "محاكاة الكلية";
      html += `
        <div class="lb-row ${rCls}">
          <div class="lb-row-right">
            <span class="rank-badge tabular">${r}</span>
            <div>
              <div class="lb-name">${escapeHtml(row.name || "")}</div>
              <div class="lb-meta tabular">${escapeHtml(metaLine)}</div>
            </div>
          </div>
          <div class="lb-score-col tabular">
            <span class="lb-score-val">${score} / ${total}</span>
            <span class="lb-score-pct">${pct}%</span>
          </div>
        </div>`;
    });
    html += '</div>';
    host.innerHTML = html;
  } else {
    titleEl.textContent = `لوحة الشرف — أفضل 10 في التدريب الشامل (${formatQuestionsCount_(QUESTIONS.length)})`;
    const list = Array.isArray(data.top10Train) ? data.top10Train : [];
    const trainParticipants = toNum_(data.trainParticipants, 0);
    sub.textContent = `إجمالي المشاركين في التدريب الشامل: ${trainParticipants}${modeSuffix}`;
    if (!list.length) {
      host.innerHTML = `<div class="empty-state">لا توجد نتائج مسجلة بعد في التدريب الشامل.<br>ابدأ التدريب وأنهِ الجلسة لتُحفظ نتيجتك هنا!</div>`;
      return;
    }
    let html = '<div class="lb-list">';
    list.forEach((row, i) => {
      const r = i + 1;
      const rCls = r <= 3 ? `rank-${r}` : "";
      const score = toNum_(row.score, 0);
      const total = toNum_(row.total, QUESTIONS.length);
      const solved = toNum_(row.solved, 0);
      const hasSolved = solved > 0;
      const scoreDenom = hasSolved ? solved : total;
      const realPct = scoreDenom ? Math.min(100, Math.round((score / scoreDenom) * 100)) : 0;
      const durSec = toNum_(row.durationSec, 0);
      const metaParts = [];
      if (hasSolved) metaParts.push(`تم حل ${solved} من ${formatQuestionsCount_(total)}`);
      if (durSec > 0) metaParts.push(`الزمن: ${formatDurationAr(durSec)}`);
      const metaLine = metaParts.join(" • ") || "التدريب الشامل";
      html += `
        <div class="lb-row ${rCls}">
          <div class="lb-row-right">
            <span class="rank-badge tabular">${r}</span>
            <div>
              <div class="lb-name">${escapeHtml(row.name || "")}</div>
              <div class="lb-meta tabular">${escapeHtml(metaLine)}</div>
            </div>
          </div>
          <div class="lb-score-col tabular">
            <span class="lb-score-val">${score} / ${scoreDenom}</span>
            <span class="lb-score-pct">${hasSolved ? 'دقة ' + realPct + '%' : realPct + '%'}</span>
          </div>
        </div>`;
    });
    html += '</div>';
    host.innerHTML = html;
  }
}

function handleFooterLogoTap() {
  footerTapCount++;
  clearTimeout(footerTapTimer);
  footerTapTimer = setTimeout(() => { footerTapCount = 0; }, 1600);
  if (footerTapCount >= 5) {
    footerTapCount = 0;
    openAdminGate();
  }
}

function openAdminGate() {
  if (!isCloudConfigured_()) {
    adminRowsCache = getLocalResultsRows_();
    showView("admin");
    const sub = document.getElementById("adminSub");
    if (sub) sub.textContent = "عرض السجل المحلي المحفوظ على هذا الجهاز مع تفصيل درجات كل وحدة";
    updateAdminStats();
    renderAdminTable();
    return;
  }
  if (adminPassSession) {
    showView("admin");
    fetchAdminAll();
    return;
  }
  openPromptModal(
    "دخول لوحة الليدر",
    "أدخل كلمة مرور الليدر لعرض سجل جميع الطلاب ودرجاتهم:",
    "كلمة المرور...",
    "password",
    pass => {
      const p = (pass || "").trim();
      if (!p) return;
      adminPassSession = p;
      showView("admin");
      fetchAdminAll();
    },
    "دخول"
  );
}

function logoutAdmin() {
  adminPassSession = "";
  adminRowsCache = [];
  goHome();
}

async function fetchAdminAll() {
  if (!isCloudConfigured_()) {
    adminRowsCache = getLocalResultsRows_();
    updateAdminStats();
    renderAdminTable();
    return;
  }
  const host = document.getElementById("adminTableHost");
  host.innerHTML = `<div class="empty-state">جارٍ تحميل سجل جميع الطلاب...</div>`;
  try {
    const res = await fetch(API_URL, {
      method: "POST",
      redirect: "follow",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "all", pass: adminPassSession })
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || data.ok !== true) {
      adminPassSession = "";
      goHome();
      const errMsg = (data && data.error) ? String(data.error) : "";
      const title = errMsg.includes("كلمة المرور غير صحيحة") ? "كلمة المرور غير صحيحة" : "تعذر فتح لوحة الليدر";
      openInfoModal(title, errMsg || "يرجى التحقق من كلمة مرور الليدر والمحاولة مرة أخرى.");
      return;
    }
    adminRowsCache = Array.isArray(data.rows) ? data.rows : [];
    updateAdminStats();
    renderAdminTable();
  } catch (err) {
    host.innerHTML = `<div class="empty-state">تعذر جلب السجل حالياً. تأكد من الاتصال بالإنترنت.</div>`;
  }
}

function parseEgyptTime_(raw) {
  const s = String(raw || "").trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) {
    const d = new Date(s.replace(/\s*\(.*\)\s*$/, ""));
    if (!s || isNaN(d.getTime())) return null;
    const p = {};
    new Intl.DateTimeFormat("en-US", { timeZone: "Africa/Cairo", hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit"
    }).formatToParts(d).forEach(x => { p[x.type] = x.value; });
    m = [null, p.year, p.month, p.day, p.hour, p.minute, p.second];
  }
  const [y, mo, da, h, mi, se] = m.slice(1).map(v => Number(v || 0));
  return { y, mo, da, h, mi, key: Date.UTC(y, mo - 1, da, h, mi, se) };
}

function formatEgyptTime_(raw, withYear) {
  const t = parseEgyptTime_(raw);
  if (!t) return String(raw || "").trim() || "—";
  const p = n => String(n).padStart(2, "0");
  return `${p(t.da)}/${p(t.mo)}${withYear ? "/" + p(t.y % 100) : ""} ${p(t.h % 12 || 12)}:${p(t.mi)} ${t.h < 12 ? "AM" : "PM"}`;
}

function updateAdminStats() {
  const rows = adminRowsCache;
  const uniqueStudents = new Set(rows.map(r => {
    const cid = String(r.clientId || "").trim();
    if (cid) return "id:" + cid;
    return "nm:" + String(r.name || "").trim().toLowerCase();
  }));
  const mocks = rows.filter(r => r.examType === "محاكاة امتحان الكلية");
  const avgPct = mocks.length ? Math.round(mocks.reduce((s, r) => s + toNum_(r.pct, 0), 0) / mocks.length) : 0;
  const maxScore = mocks.length ? Math.max(...mocks.map(r => toNum_(r.score, 0))) : 0;

  document.getElementById("admTotal").textContent = rows.length;
  document.getElementById("admUnique").textContent = uniqueStudents.size;
  document.getElementById("admAvg").textContent = `${avgPct}%`;
  document.getElementById("admMax").textContent = `${maxScore} / ${MOCK_TOTAL}`;
}

function getFilteredAdminRows() {
  const q = (document.getElementById("adminSearchInput").value || "").trim().toLowerCase();
  const f = document.getElementById("adminExamFilter").value;
  const s = document.getElementById("adminSortSelect").value;

  let list = adminRowsCache.filter(r => {
    if (f !== "all" && r.examType !== f) return false;
    if (q && !String(r.name || "").toLowerCase().includes(q)) return false;
    return true;
  });

  list = list.slice();
  if (s === "score") {
    if (f === "التدريب الشامل") {
      list.sort((a, b) => (toNum_(b.score, 0) - toNum_(a.score, 0)) || (toNum_(b.pct, 0) - toNum_(a.pct, 0)));
    } else {
      list.sort((a, b) => (toNum_(b.pct, 0) - toNum_(a.pct, 0)) || (toNum_(b.score, 0) - toNum_(a.score, 0)) || ((toNum_(a.durationSec, 0) || 999999) - (toNum_(b.durationSec, 0) || 999999)));
    }
  } else {
    list.sort((a, b) => ((parseEgyptTime_(b.time)?.key || 0) - (parseEgyptTime_(a.time)?.key || 0)) || ((Number(b.rowIdx) || 0) - (Number(a.rowIdx) || 0)));
  }
  return list;
}

function renderAdminTable() {
  const host = document.getElementById("adminTableHost");
  const list = getFilteredAdminRows();
  if (!list.length) {
    host.innerHTML = `<div class="empty-state">لا توجد نتائج مسجلة مطابقة للبحث أو الفلتر الحالي.</div>`;
    return;
  }
  const unitHeaders = UNITS.map(u => `<th>${escapeHtml(getUnitShortName_(u))}</th>`).join("");
  let html = `<div class="admin-table-wrap"><table class="admin-table tabular">
    <thead>
      <tr>
        <th>#</th>
        <th>اسم الطالب</th>
        <th>الامتحان</th>
        <th>تم حله</th>
        <th>الدرجة</th>
        <th>الدقة %</th>
        ${unitHeaders}
        <th>الزمن</th>
        <th>التاريخ</th>
      </tr>
    </thead><tbody>`;
  list.forEach((r, idx) => {
    const examTypeStr = String(r.examType || "");
    const score = toNum_(r.score, 0);
    const total = toNum_(r.total, 0);
    const solved = toNum_(r.solved, 0);
    const pct = toNum_(r.pct, 0);
    const isMock = examTypeStr === "محاكاة امتحان الكلية";
    const hasSolved = solved > 0;
    const solvedTxt = hasSolved ? `${solved} / ${total}` : "—";
    const scoreDenom = (!isMock && hasSolved) ? solved : total;
    const realPct = (!isMock && hasSolved) ? Math.min(100, Math.round((score / solved) * 100)) : pct;
    const unitCells = UNITS.map(u => `<td>${escapeHtml(getRowUnitScoreCell_(r, u))}</td>`).join("");
    const durTxt = escapeHtml(formatDurationAr(toNum_(r.durationSec, 0)));
    html += `
      <tr>
        <td>${idx + 1}</td>
        <td style="font-weight:800;color:${isAnonName_(r.name) ? 'var(--text-muted)' : 'var(--text)'};">${escapeHtml(r.name || "")}</td>
        <td>${escapeHtml(examTypeStr)}</td>
        <td style="direction:ltr;text-align:right;color:var(--text-muted);font-weight:700;">${solvedTxt}</td>
        <td style="font-weight:900;color:var(--gold-light);direction:ltr;text-align:right;">${score} / ${scoreDenom}</td>
        <td style="font-weight:800;color:${realPct >= 60 ? 'var(--ok)' : 'var(--bad)'};">${realPct}%</td>
        ${unitCells}
        <td>${durTxt}</td>
        <td style="color:var(--text-muted);font-size:0.78rem;direction:ltr;text-align:right;">${escapeHtml(formatEgyptTime_(r.time))}</td>
      </tr>`;
  });
  html += `</tbody></table></div>`;
  host.innerHTML = html;
}

function exportAdminCsv() {
  const list = getFilteredAdminRows();
  if (!list.length) {
    openInfoModal("لا توجد بيانات للتصدير", "قم بحل امتحان أو تدريب أولاً لتظهر النتائج في السجل.");
    return;
  }
  const unitHeaders = UNITS.map(u => `درجة ${getUnitShortName_(u)}`);
  const headers = ["الترتيب", "اسم الطالب", "نوع الامتحان", "تم حله", "الدرجة", "الإجمالي", "الدقة %", ...unitHeaders, "الزمن (ثانية)", "التاريخ والوقت"];
  const esc = v => {
    let s = String(v === undefined || v === null ? "" : v);
    if (typeof v === "string" && /^[=+\-@]/.test(s)) {
      s = "'" + s;
    }
    return '"' + s.replace(/"/g, '""') + '"';
  };
  const lines = [headers.map(esc).join(",")];
  list.forEach((r, i) => {
    const examTypeStr = String(r.examType || "");
    const score = toNum_(r.score, 0);
    const total = toNum_(r.total, 0);
    const solved = toNum_(r.solved, 0);
    const pct = toNum_(r.pct, 0);
    const isMock = examTypeStr === "محاكاة امتحان الكلية";
    const hasSolved = solved > 0;
    const realPct = (!isMock && hasSolved) ? Math.min(100, Math.round((score / solved) * 100)) : pct;
    const unitVals = UNITS.map(u => getRowUnitScoreCell_(r, u));
    const dur = toNum_(r.durationSec, 0);
    lines.push([i + 1, String(r.name || ""), examTypeStr, hasSolved ? solved : "", score, total, realPct, ...unitVals, dur, formatEgyptTime_(r.time, true)].map(esc).join(","));
  });
  const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = APP_CONFIG.csvFilename || "نتائج_الامتحان.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function openResetModal() {
  openConfirmModal(
    "تصفير التقدم بالكامل",
    "سيتم مسح جميع إجاباتك المحفوظة وقائمة الأخطاء وامتحان المحاكاة للبدء من الصفر (مع الاحتفاظ باسمك والثيم). هل أنت متأكد؟",
    () => {
      stopTimer();
      const okNow = QUESTIONS.filter(q => state.trainAns[q.id] === q.ans).length;
      if ((Number(state.lastAutoSyncedCount) || 0) > 0) state.bestSyncedScore = Math.max(Number(state.bestSyncedScore) || 0, okNow);
      state.trainAns = {};
      state.essayAns = {};
      state.essayDrafts = {};
      state.mistakes = {};
      state.mock = null;
      state.lastAutoSyncedCount = 0;
      state.resetAt = Math.max(Date.now(), toNum_(state.resetAt, 0) + 1);
      essayIdx = 0;
      saveState(true);
      updateHomeUI();
    }
  );
}

/* ==================== HELPERS & KEYBOARD ==================== */
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function hasNonEmptySelection_() {
  if (typeof window.getSelection !== "function") return false;
  const sel = window.getSelection();
  return !!(sel && !sel.isCollapsed && String(sel).trim().length > 0);
}

function isInsideHorizontallyScrollable_(target, stopEl) {
  let el = target && target.nodeType === 1 ? target : (target ? target.parentElement : null);
  while (el && el !== stopEl && el !== document.body) {
    const tag = el.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "TABLE") return true;
    if (el.classList && el.classList.contains("q-table-wrap")) return true;
    if (el.scrollWidth > el.clientWidth + 2) {
      const ox = window.getComputedStyle(el).overflowX;
      if (ox === "auto" || ox === "scroll") return true;
    }
    el = el.parentElement;
  }
  return false;
}

function animateSwipeCard_(cardEl, delta) {
  if (!cardEl) return;
  cardEl.classList.remove("swipe-next", "swipe-prev");
  void cardEl.offsetWidth;
  cardEl.classList.add(delta > 0 ? "swipe-next" : "swipe-prev");
}

function attachCardSwipe_(cardEl, canSwipeFn, stepFn) {
  if (!cardEl) return;
  let tracking = false;
  let aborted = false;
  let axis = null;
  let startX = 0;
  let startY = 0;
  let lastX = 0;
  let lastY = 0;
  let startTime = 0;
  let hadSelectionAtStart = false;

  cardEl.addEventListener("touchstart", e => {
    if (e.touches.length !== 1 || !canSwipeFn()) {
      tracking = false;
      return;
    }
    if (document.getElementById("confirmModal")?.classList.contains("open")) {
      tracking = false;
      return;
    }
    if (isInsideHorizontallyScrollable_(e.target, cardEl)) {
      tracking = false;
      return;
    }
    const t = e.touches[0];
    tracking = true;
    aborted = false;
    axis = null;
    startX = lastX = t.clientX;
    startY = lastY = t.clientY;
    startTime = Date.now();
    hadSelectionAtStart = hasNonEmptySelection_();
  }, { passive: true });

  cardEl.addEventListener("touchmove", e => {
    if (!tracking || aborted) return;
    if (e.touches.length !== 1) {
      aborted = true;
      return;
    }
    const t = e.touches[0];
    lastX = t.clientX;
    lastY = t.clientY;
    const dx = lastX - startX;
    const dy = lastY - startY;
    const adx = Math.abs(dx);
    const ady = Math.abs(dy);

    if (!axis && (adx > 10 || ady > 10)) {
      if (ady >= adx * 0.85) {
        axis = "y";
        aborted = true;
        return;
      }
      if (adx > ady * 1.35) {
        axis = "x";
      }
    }
    if (ady > 48) {
      aborted = true;
    }
  }, { passive: true });

  cardEl.addEventListener("touchend", () => {
    if (!tracking || aborted || axis !== "x") {
      tracking = false;
      return;
    }
    tracking = false;
    const elapsed = Date.now() - startTime;
    if (elapsed > 650) return;
    if (!hadSelectionAtStart && hasNonEmptySelection_()) return;
    if (document.getElementById("confirmModal")?.classList.contains("open")) return;

    const dx = lastX - startX;
    const dy = lastY - startY;
    if (Math.abs(dx) < 54 || Math.abs(dx) < Math.abs(dy) * 1.6) return;

    // In RTL, next item sits to the left so dragging right (dx > 0) pulls next question in
    const isRtl = document.documentElement.dir !== "ltr";
    const delta = isRtl ? (dx > 0 ? 1 : -1) : (dx < 0 ? 1 : -1);
    stepFn(delta, cardEl);
  }, { passive: true });

  cardEl.addEventListener("touchcancel", () => {
    tracking = false;
    aborted = true;
  }, { passive: true });
}

function bindTouchSwipeNavigation_() {
  attachCardSwipe_(
    document.getElementById("qzCard"),
    () => document.getElementById("view-quiz")?.classList.contains("active"),
    (delta, cardEl) => {
      const prevIdx = session.idx;
      stepQ(delta);
      if (session.idx !== prevIdx) animateSwipeCard_(cardEl, delta);
    }
  );

  attachCardSwipe_(
    document.getElementById("emCard"),
    () => document.getElementById("view-essay")?.classList.contains("active") &&
          document.getElementById("essay-mcq-pane")?.style.display !== "none",
    delta => {
      stepEssayMcq(delta);
    }
  );
}

function bindSpotlightAndRipple_() {
  const canHover = typeof window.matchMedia === "function" &&
    window.matchMedia("(hover: hover) and (pointer: fine)").matches;

  if (canHover) {
    let spotRaf = null;
    let lastEvent = null;
    const spotSelector = ".mode-card, .lb-home-card, .panel, .opt-btn, .stat-pill, .essay-card";
    document.addEventListener("pointermove", e => {
      if (e.pointerType !== "mouse" || prefersReducedMotion_()) return;
      lastEvent = e;
      if (spotRaf) return;
      spotRaf = requestAnimationFrame(() => {
        spotRaf = null;
        if (!lastEvent) return;
        const card = lastEvent.target && lastEvent.target.closest
          ? lastEvent.target.closest(spotSelector)
          : null;
        if (!card) return;
        const rect = card.getBoundingClientRect();
        card.style.setProperty("--mouse-x", `${lastEvent.clientX - rect.left}px`);
        card.style.setProperty("--mouse-y", `${lastEvent.clientY - rect.top}px`);
      });
    }, { passive: true });
  }

  const rippleSelector = ".btn, .icon-btn, .subtab-btn, .chip";
  document.addEventListener("pointerdown", e => {
    if (prefersReducedMotion_()) return;
    const target = e.target && e.target.closest ? e.target.closest(rippleSelector) : null;
    if (!target || target.disabled) return;
    const rect = target.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height) * 1.45;
    const ripple = document.createElement("span");
    ripple.className = "gold-ripple";
    ripple.style.width = `${size}px`;
    ripple.style.height = `${size}px`;
    ripple.style.left = `${e.clientX - rect.left}px`;
    ripple.style.top = `${e.clientY - rect.top}px`;
    target.appendChild(ripple);
    setTimeout(() => ripple.remove(), 580);
  }, { passive: true });
}

function bindStaticListeners_() {
  document.getElementById("modalOkBtn").addEventListener("click", () => {
    const cb = modalCallback;
    const val = modalPromptMode ? document.getElementById("modalInput").value : null;
    closeModal();
    if (cb) cb(val);
  });

  document.getElementById("modalCancelBtn").addEventListener("click", () => {
    const cb = modalCancelCallback;
    closeModal();
    if (cb) cb();
  });

  document.getElementById("modalInput").addEventListener("keydown", e => {
    if (e.key === "Enter") document.getElementById("modalOkBtn").click();
  });

  document.addEventListener("keydown", e => {
    const modalOpen = document.getElementById("confirmModal").classList.contains("open");
    if (modalOpen) {
      if (e.key === "Escape") {
        e.preventDefault();
        closeModal();
      }
      return;
    }
    if (document.activeElement && (document.activeElement.tagName === "INPUT" || document.activeElement.tagName === "TEXTAREA")) return;
    if (document.getElementById("view-quiz").classList.contains("active")) {
      if (e.key === "ArrowLeft") stepQ(1);
      else if (e.key === "ArrowRight") stepQ(-1);
    } else if (document.getElementById("view-essay").classList.contains("active") &&
               document.getElementById("essay-mcq-pane").style.display !== "none") {
      if (e.key === "ArrowLeft") stepEssayMcq(1);
      else if (e.key === "ArrowRight") stepEssayMcq(-1);
    }
  });

  bindTouchSwipeNavigation_();
  bindSpotlightAndRipple_();
}

function registerServiceWorker_() {
  if (typeof window !== "undefined" && isPlainObj_(window.__INLINE_EXAM_DATA__)) return;
  if (!("serviceWorker" in navigator)) return;
  if (window.location.protocol !== "https:" && window.location.protocol !== "http:") return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

async function fetchExamDataWithFallback_(url, timeoutMs) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer = null;
    const finishResolve = val => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(val);
    };
    const finishReject = err => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      reject(err);
    };
    const readCached = () => {
      if (typeof caches === "undefined" || !caches.match) return Promise.resolve(null);
      return caches.match(url, { ignoreSearch: true }).then(res => (res && res.ok ? res : null)).catch(() => null);
    };

    timer = setTimeout(() => {
      readCached().then(cached => {
        if (cached) finishResolve(cached);
      }).catch(() => {});
    }, timeoutMs);

    fetch(url, { cache: "no-store" })
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        finishResolve(res);
      })
      .catch(err => {
        readCached().then(cached => {
          if (cached) finishResolve(cached);
          else finishReject(err);
        }).catch(() => finishReject(err));
      });
  });
}

/* ==================== BOOTSTRAP ==================== */
async function initApp_() {
  bindStaticListeners_();
  initLogos();
  registerServiceWorker_();

  try {
    let data;
    if (typeof window !== "undefined" && isPlainObj_(window.__INLINE_EXAM_DATA__)) {
      data = window.__INLINE_EXAM_DATA__;
    } else {
      const res = await fetchExamDataWithFallback_(DATA_URL, 4000);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      data = await res.json();
    }

    APP_CONFIG = Object.assign({}, APP_CONFIG, isPlainObj_(data.config) ? data.config : {});
    UNITS = Array.isArray(data.units) ? data.units : [];
    UNIT_BY_ID = {};
    UNITS.forEach(u => { UNIT_BY_ID[u.id] = u; });
    customConfig.unitIds = new Set(UNITS.map(u => u.id));

    QUESTIONS = Array.isArray(data.questions) ? data.questions : [];
    Q_BY_ID = {};
    QUESTIONS.forEach(q => { Q_BY_ID[q.id] = q; });

    ESSAYS = Array.isArray(data.essays) ? data.essays : [];
    ESSAY_BY_ID = {};
    ESSAYS.forEach(e => { ESSAY_BY_ID[e.id] = e; });

    const rawMockIds = Array.isArray(data.mockIds) ? data.mockIds.filter(id => Q_BY_ID[id]) : [];
    MOCK_IDS = rawMockIds;
    MOCK_ID_SET = new Set(MOCK_IDS);

    API_URL = typeof APP_CONFIG.apiUrl === "string" ? APP_CONFIG.apiUrl.trim() : "";
    STORAGE_KEY = APP_CONFIG.storageKey || "ob_polar_state_v1";
    MOCK_DURATION_SEC = Math.max(60, toNum_(APP_CONFIG.mockDurationSec, 7200));
    MOCK_TOTAL = MOCK_IDS.length;

    loadState();
    if (state.mock && !state.mock.submitted) {
      const savedAnsIds = Object.keys(state.mock.ans || {});
      const hasInvalidId = savedAnsIds.some(id => !MOCK_ID_SET.has(id));
      const wrongTotal = state.mock.mockTotal !== MOCK_TOTAL;
      if (hasInvalidId || wrongTotal) {
        state.mock = null;
        saveState();
      }
    }
    applyTheme();
    applyBrandingFromConfig_();

    const nameInput = document.getElementById("studentNameInput");
    if (nameInput) {
      nameInput.value = state.studentName || "";
      nameInput.addEventListener("input", e => {
        state.studentName = e.target.value.slice(0, 50);
        if (state.studentName.trim()) state.skipNamePrompt = false;
        saveState();
      });
    }

    buildHomeFilters();
    updateHomeUI();
    if (!checkExpiredMock_()) {
      ensureMockWatchdog_();
    }
    if (new URLSearchParams(window.location.search).get("admin") === "1") {
      openAdminGate();
    }
    if (navigator.onLine) flushPendingSync();
    fetchRankBench_(false);
  } catch (err) {
    console.error("Failed to load exam data:", err);
    openInfoModal("تعذر تحميل بيانات الامتحان", "يرجى تشغيل الموقع عبر خادم محلي (مثل Live Server أو python -m http.server) للتأكد من تحميل ملف data/exam-data.json.");
  }
}

document.addEventListener("DOMContentLoaded", initApp_);
