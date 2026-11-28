/*
  StudyBreak — app.js (version 2)
  CS1102 group project (CityUHK)

  This file controls the SCREENS, the TIMERS and the BUTTONS.
  The rules (which break to suggest, which tips to show) are in logic.js,
  which must be loaded BEFORE this file.

  What is new in version 2 (after the pilot):
    - Session planner: total study time (1-5 h or no limit) + custom focus length
    - Block counter and session progress bar ("Focus block 2 of 5")
    - Pause / Resume
    - Progress ring around the timer, time left shown in the tab title
    - Guided, adaptive moving breaks (step-by-step cards with countdowns)
    - "Just 1 minute" micro-break option on the break prompt
    - "Your break experiment" results screen
    - CityU Support panel that can be opened at any time
    - Optional "Keep screen on"
    - Test mode: add ?test to the link and 1 minute lasts 5 seconds
    - Camera check (beta, optional): checks moves like arms up, standing
      and walking away during the whole break, and draws the body
      "skeleton" the AI sees on top of the camera picture
    - Voice guide (optional): reads each break step aloud

  How this file is organised:
    0. Connecting to logic.js and test mode
    1. The session object
    2. Finding the HTML elements
    3. Showing one screen at a time (+ progress stepper)
    4. The countdown timer (clock time, with pause)
    5. Getting the student's attention (tab title, beeps, vibration)
    6. Keep screen on (Wake Lock)
    7. Form checking (validation)
    8. Planning the session (start screen)
    9. The session flow: focus -> prompt -> guided break -> after-break -> ...
   9b. Camera check (beta)
   10. Ending the session and showing "Your break experiment"
   11. CityU Support panel
   12. Copy summary and feedback form buttons
   13. Connecting buttons and forms to the functions above
*/


/* ============================================================
   0. CONNECTING TO logic.js, AND TEST MODE
   ============================================================ */
const logic = window.StudyBreakLogic;
if (!logic) {
  console.error("StudyBreak: logic.js did not load. Check it for errors and that it is loaded before app.js.");
}

// Test mode: open the page as .../studybreak/?test
// Every "minute" then lasts 5 seconds, so the whole flow can be tested
// (or screen-recorded) quickly. Normal links are not affected.
const TEST_MODE = new URLSearchParams(window.location.search).has("test");
const SPEED = TEST_MODE ? 12 : 1;
const MS_PER_MINUTE = 60000 / SPEED;


/* ============================================================
   1. THE SESSION OBJECT
   Same format as version 1, plus the new v2 fields at the end.
   ============================================================ */
const session = {
  focusMin: null,        // 10-90 (25 | 45 | 60 or a custom value)
  place: null,           // "library" | "dorm" | "other"
  deadline: null,        // "today" | "3days" | "week" | "none"
  moodStart: null,       // 1-5
  overwhelmStart: null,  // 1-5
  breaks: [],            // one object per break prompt (see below)
  moodEnd: null,         // 1-5
  overwhelmEnd: null,    // 1-5
  shortSleep: null,      // true | false
  // v2
  goalMinutes: 0,        // total focus time planned (0 = no limit)
  moves: "walk",         // "walk" | "desk" | "seated"
  blocksDone: 0,         // finished focus blocks
  focusMinutesDone: 0,   // total minutes of focus (incl. "Not now" time)
  pauses: 0,             // how many times Pause was pressed
  camera: false          // true if the student turned on the camera check
};

/*
  Each item in session.breaks:
    "Not now":       { prompted: true, taken: false, moved: null, focus: null, kind: "normal" }
    Completed break: { prompted: true, taken: true, moved: "walk", focus: 4, kind: "normal", minutes: 3 }
  kind is "normal", "long" or "micro". moved is "walk" | "stand" | "seatedStretch" | "seated".
  With the camera check on, a break can also have cameraChecked: true.
*/

// Values app.js needs while running (not part of the session object)
let plannedBlocks = null;        // number of blocks in the plan, or null for no limit
let minutesSinceLongBreak = 0;   // focus minutes since the last long break
let breakNumber = 0;             // counts break prompts (used to vary activities)
let currentPlan = null;          // the break plan from logic.js on screen now
let currentBreak = null;         // the break record being filled in right now
let lastMoved = null;            // answer after the previous break
let promptIsShowing = false;     // true while the break prompt is on screen
let sessionActive = false;       // true from "Start" until the results screen

const SNOOZE_MINUTES = 5;        // "Not now" shows the prompt again after 5 minutes
const ORIGINAL_TITLE = document.title;


/* ============================================================
   2. FINDING THE HTML ELEMENTS
   ============================================================ */
const $ = (id) => document.getElementById(id);

const screens = document.querySelectorAll(".screen");
const supportBox = $("support-box");

const startForm = $("start-form");
const afterForm = $("after-form");
const endForm = $("end-form");
const startError = $("start-error");
const afterError = $("after-error");
const endError = $("end-error");

const customFocus = $("custom-focus");
const customInput = $("custom-focus-input");
const customHint = $("custom-hint");
const planPreview = $("plan-preview");

const focusLabel = $("focus-label");
const focusTime = $("focus-time");
const focusRing = $("focus-ring");
const focusRingWrap = $("focus-ring-wrap");
const focusCaption = $("focus-caption");
const nextBreak = $("next-break");
const sessionBarFill = $("session-bar-fill");
const sessionProgressText = $("session-progress-text");
const btnPauseFocus = $("btn-pause-focus");

const promptIntro = $("prompt-intro");
const promptKind = $("prompt-kind");
const promptMinutes = $("prompt-minutes");
const promptActivity = $("prompt-activity");
const promptNotes = $("prompt-notes");

const stepCard = $("step-card");
const stepCount = $("step-count");
const stepIcon = $("step-icon");
const stepTitle = $("step-title");
const stepText = $("step-text");
const stepTime = $("step-time");
const stepDots = $("step-dots");
const breakTime = $("break-time");
const breakRing = $("break-ring");
const btnSkipStep = $("btn-skip-step");
const btnPauseBreak = $("btn-pause-break");

const supportPanel = $("support-panel");
const copyStatus = $("copy-status");
const summaryText = $("summary-text");


/* ============================================================
   3. SHOWING ONE SCREEN AT A TIME (+ PROGRESS STEPPER)
   ============================================================ */
const IN_SESSION_SCREENS = ["screen-focus", "screen-prompt", "screen-break", "screen-after", "screen-goal"];
let showSupportOnResults = false;

// Which step of the stepper each screen belongs to
const STEP_OF_SCREEN = {
  "screen-start": "setup",
  "screen-focus": "focus",
  "screen-goal": "focus",
  "screen-prompt": "break",
  "screen-break": "break",
  "screen-after": "break",
  "screen-end": "results",
  "screen-results": "results"
};
const STEP_ORDER = ["setup", "focus", "break", "results"];

function showScreen(screenId) {
  screens.forEach(function (screen) {
    screen.hidden = (screen.id !== screenId);
  });

  // Support box: on session screens if overwhelm at start was 5,
  // on the results screen if logic.js says so.
  const onSessionScreen = IN_SESSION_SCREENS.includes(screenId);
  if (onSessionScreen && session.overwhelmStart === 5) {
    supportBox.hidden = false;
  } else if (screenId === "screen-results" && showSupportOnResults) {
    supportBox.hidden = false;
  } else {
    supportBox.hidden = true;
  }

  // Progress stepper
  const current = STEP_ORDER.indexOf(STEP_OF_SCREEN[screenId]);
  document.querySelectorAll(".stepper li").forEach(function (item, index) {
    item.classList.toggle("current", index === current);
    item.classList.toggle("done", index < current);
    if (index === current) item.setAttribute("aria-current", "step");
    else item.removeAttribute("aria-current");
  });

  document.title = ORIGINAL_TITLE;
  window.scrollTo(0, 0);
  const heading = document.querySelector("#" + screenId + " h2");
  if (heading) heading.focus();
}


/* ============================================================
   4. THE COUNTDOWN TIMER (CLOCK TIME, WITH PAUSE)

   We save the exact END time and every tick calculate
   remaining = endTime - now, so the timer stays correct even when
   the browser slows down background tabs.
   Pause saves the remaining time; Resume sets a new end time.
   ============================================================ */
const RING_LENGTH = 2 * Math.PI * 54;   // circumference of the ring (r = 54)

const timer = {
  id: null,
  endTime: 0,
  totalMs: 0,
  remainingMs: 0,
  paused: false,
  mode: null,          // "focus" | "snooze" | "break"
  display: null,       // element that shows m:ss
  ring: null,          // SVG circle to update
  titleLabel: "",      // text for the tab title
  onFinish: null,
  onTick: null         // optional: called with the elapsed time
};

function startCountdown(options) {
  stopCountdown();
  timer.totalMs = options.ms;
  timer.endTime = Date.now() + options.ms;
  timer.remainingMs = options.ms;
  timer.paused = false;
  timer.mode = options.mode;
  timer.display = options.display;
  timer.ring = options.ring || null;
  timer.titleLabel = options.titleLabel || "";
  timer.onFinish = options.onFinish;
  timer.onTick = options.onTick || null;

  if (timer.ring) timer.ring.style.strokeDasharray = RING_LENGTH;
  tick();
  timer.id = setInterval(tick, 250);
}

function stopCountdown() {
  if (timer.id !== null) {
    clearInterval(timer.id);
    timer.id = null;
  }
}

function pauseCountdown() {
  if (timer.paused || timer.id === null) return;
  timer.remainingMs = Math.max(0, timer.endTime - Date.now());
  timer.paused = true;
  stopCountdown();
  session.pauses += 1;
  document.title = "⏸ Paused – StudyBreak";
}

function resumeCountdown() {
  if (!timer.paused) return;
  timer.paused = false;
  timer.endTime = Date.now() + timer.remainingMs;
  tick();
  timer.id = setInterval(tick, 250);
}

// How much of the current countdown has passed (pauses not counted)
function elapsedMs() {
  const remaining = timer.paused ? timer.remainingMs : Math.max(0, timer.endTime - Date.now());
  return timer.totalMs - remaining;
}

function tick() {
  const msLeft = Math.max(0, timer.endTime - Date.now());
  timer.remainingMs = msLeft;
  const shown = formatTime(Math.ceil(msLeft / 1000));

  timer.display.textContent = shown;
  if (timer.ring) {
    timer.ring.style.strokeDashoffset = RING_LENGTH * (1 - msLeft / timer.totalMs);
  }
  if (timer.onTick) timer.onTick(timer.totalMs - msLeft);

  if (msLeft <= 0) {
    stopCountdown();
    timer.mode = null;
    timer.onFinish();
    return;
  }
  // Time left in the tab title, so it is visible from other tabs
  document.title = shown + " · " + timer.titleLabel + " – StudyBreak";
}

// Seconds -> "m:ss", e.g. 299 -> "4:59"
function formatTime(totalSeconds) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes + ":" + String(seconds).padStart(2, "0");
}

// Update straight away when the student comes back to the tab
document.addEventListener("visibilitychange", function () {
  if (!document.hidden && timer.id !== null) tick();
  if (!document.hidden && $("keep-awake").checked) requestWakeLock();
});

// One Pause/Resume button per timer screen
function togglePause(button, wrap) {
  if (timer.paused) {
    resumeCountdown();
    button.textContent = "Pause";
    if (wrap) wrap.classList.remove("paused");
  } else {
    pauseCountdown();
    button.textContent = "▶ Resume";
    if (wrap) wrap.classList.add("paused");
  }
}

function resetPauseButtons() {
  btnPauseFocus.textContent = "Pause";
  btnPauseBreak.textContent = "Pause";
  focusRingWrap.classList.remove("paused");
}


/* ============================================================
   5. GETTING THE STUDENT'S ATTENTION
   Tab title + three clear beeps (Web Audio API) + vibration.
   ============================================================ */
let audioContext = null;

// Browsers only allow sound after a tap, so we prepare it on "Start".
function prepareSound() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx && !audioContext) audioContext = new AudioCtx();
  } catch (error) {
    audioContext = null;  // the app still works without sound
  }
}

const BEEP_COUNT = 3;
const BEEP_GAP = 0.5;      // seconds between the starts of two beeps
const BEEP_LENGTH = 0.4;   // seconds each beep lasts
const BEEP_VOLUME = 0.5;   // 0 to 1

function playBeep() {
  if (navigator.vibrate) navigator.vibrate([300, 150, 300, 150, 300]);
  if (!audioContext) return;
  try {
    audioContext.resume();
    const now = audioContext.currentTime;
    for (let i = 0; i < BEEP_COUNT; i++) {
      const startAt = now + i * BEEP_GAP;
      const oscillator = audioContext.createOscillator();
      const volume = audioContext.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = 880;
      volume.gain.setValueAtTime(BEEP_VOLUME, startAt);
      volume.gain.exponentialRampToValueAtTime(0.001, startAt + BEEP_LENGTH);
      oscillator.connect(volume);
      volume.connect(audioContext.destination);
      oscillator.start(startAt);
      oscillator.stop(startAt + BEEP_LENGTH);
    }
  } catch (error) {
    // Ignore sound errors: the title change still works
  }
}

function getAttention(titleText) {
  document.title = titleText + " – StudyBreak";
  playBeep();
}


/* ============================================================
   6. KEEP SCREEN ON (Screen Wake Lock API)
   When a phone screen turns off, the browser pauses the page and the
   beep cannot play. This optional switch keeps the screen on.
   ============================================================ */
let wakeLock = null;

async function requestWakeLock() {
  try {
    if ("wakeLock" in navigator && sessionActive) {
      wakeLock = await navigator.wakeLock.request("screen");
    }
  } catch (error) {
    // For example: battery saver is on. The app works without it.
  }
}

function releaseWakeLock() {
  if (wakeLock) {
    wakeLock.release().catch(function () {});
    wakeLock = null;
  }
}


/* ============================================================
   7. FORM CHECKING (VALIDATION)
   ============================================================ */
function getChecked(form, name) {
  const checked = form.querySelector('input[name="' + name + '"]:checked');
  return checked ? checked.value : null;
}

function allAnswered(form, names, errorElement) {
  const unanswered = names.filter(function (name) {
    return getChecked(form, name) === null;
  });
  if (unanswered.length === 0) {
    errorElement.textContent = "";
    return true;
  }
  const questionWord = unanswered.length === 1 ? "question" : "questions";
  errorElement.textContent =
    "Please answer every question before continuing (" +
    unanswered.length + " " + questionWord + " left).";
  form.querySelector('input[name="' + unanswered[0] + '"]').focus();
  return false;
}

function clearErrorOnChange(form, errorElement) {
  form.addEventListener("change", function () {
    errorElement.textContent = "";
  });
}


/* ============================================================
   8. PLANNING THE SESSION (START SCREEN)
   ============================================================ */

// The focus length the student chose (preset or custom), or null
function chosenFocusMinutes() {
  const value = getChecked(startForm, "focusMin");
  if (value === null) return null;
  if (value === "custom") return Number(customInput.value);
  return Number(value);
}

function clampCustom(value) {
  const limits = logic.FOCUS_MIN_LIMITS;
  const rounded = Math.round(Number(value) || 50);
  return Math.min(limits.max, Math.max(limits.min, rounded));
}

function changeCustom(step) {
  customInput.value = clampCustom(Number(customInput.value) + step);
  updatePlanPreview();
}

// Live preview of the plan, e.g. "4 hours = 5 focus blocks of 45 min..."
function updatePlanPreview() {
  const isCustom = getChecked(startForm, "focusMin") === "custom";
  customFocus.hidden = !isCustom;
  customHint.hidden = !isCustom;

  const focus = chosenFocusMinutes();
  planPreview.textContent = "";
  if (focus === null) return;

  let plan;
  try {
    plan = logic.getPlan(Number(getChecked(startForm, "goal")), focus);
  } catch (error) {
    planPreview.textContent = "Choose a focus length from 10 to 90 minutes.";
    return;
  }

  const line1 = document.createElement("p");
  line1.innerHTML = "<strong>Your plan:</strong> ";
  line1.appendChild(document.createTextNode(plan.text));
  planPreview.appendChild(line1);

  const place = getChecked(startForm, "place");
  const deadline = getChecked(startForm, "deadline");
  if (place && deadline) {
    const first = logic.getBreakSuggestion(place, deadline);
    const line2 = document.createElement("p");
    line2.textContent = "Breaks: about " + first.minutes + " min, with a longer break about every 2 hours.";
    planPreview.appendChild(line2);
  }
}

// Step 1: student taps "Start studying"
function handleStart(event) {
  event.preventDefault();

  const questions = ["focusMin", "place", "deadline", "moodStart", "overwhelmStart"];
  if (!allAnswered(startForm, questions, startError)) return;

  let focus;
  try {
    focus = logic.validateFocusMinutes(chosenFocusMinutes());
  } catch (error) {
    startError.textContent = "Please choose a custom focus length from 10 to 90 minutes.";
    customInput.focus();
    return;
  }

  session.focusMin = focus;
  session.place = getChecked(startForm, "place");
  session.deadline = getChecked(startForm, "deadline");
  session.moodStart = Number(getChecked(startForm, "moodStart"));
  session.overwhelmStart = Number(getChecked(startForm, "overwhelmStart"));
  session.goalMinutes = Number(getChecked(startForm, "goal")) || 0;
  session.moves = getChecked(startForm, "moves") || "walk";
  session.camera = getChecked(startForm, "camera") === "yes";
  plannedBlocks = logic.getPlan(session.goalMinutes, focus).plannedBlocks;

  sessionActive = true;
  prepareSound();
  if ($("keep-awake").checked) requestWakeLock();
  startFocusBlock();
}


/* ============================================================
   9. THE SESSION FLOW
   ============================================================ */

// Context for logic.getAdaptiveBreak()
function breakContext(extraFocusMinutes) {
  return {
    place: session.place,
    deadline: session.deadline,
    moves: session.moves,
    minutesSinceLongBreak: minutesSinceLongBreak + (extraFocusMinutes || 0),
    hour: new Date().getHours(),
    overwhelmStart: session.overwhelmStart,
    lastMoved: lastMoved,
    breakNumber: breakNumber + 1
  };
}

function addFocusMinutes(minutes) {
  session.focusMinutesDone += minutes;
  minutesSinceLongBreak += minutes;
}

function updateSessionProgress() {
  const blockNumber = session.blocksDone + 1;
  if (plannedBlocks) {
    focusLabel.textContent = "Focus block " + blockNumber + " of " + plannedBlocks;
    sessionBarFill.style.width = Math.min(100, (session.blocksDone / plannedBlocks) * 100) + "%";
    sessionProgressText.textContent =
      Math.round(session.focusMinutesDone) + " of " + session.goalMinutes + " min of focus done";
  } else {
    focusLabel.textContent = "Focus block " + blockNumber;
    sessionBarFill.style.width = "0%";
    sessionProgressText.textContent =
      Math.round(session.focusMinutesDone) + " min of focus so far · no time limit";
  }
}

// Step 2: a focus block
function startFocusBlock() {
  updateSessionProgress();
  focusCaption.textContent = "focus time left";
  resetPauseButtons();

  const preview = logic.getAdaptiveBreak(breakContext(session.focusMin));
  const isLastBlock = plannedBlocks && session.blocksDone + 1 >= plannedBlocks;
  nextBreak.textContent = isLastBlock
    ? "Last block of your plan. You've got this."
    : "Next: " + (preview.kind === "long" ? "a longer " : "a ") + preview.minutes + "-min moving break";

  showScreen("screen-focus");
  startCountdown({
    ms: session.focusMin * MS_PER_MINUTE,
    mode: "focus",
    display: focusTime,
    ring: focusRing,
    titleLabel: "Focus",
    onFinish: finishFocusBlock
  });
}

function finishFocusBlock() {
  session.blocksDone += 1;
  addFocusMinutes(session.focusMin);
  if (plannedBlocks && session.blocksDone >= plannedBlocks) {
    showGoalReached();
  } else {
    showBreakPrompt();
  }
}

// Step 3: time is up, so suggest a break that fits the situation
function showBreakPrompt() {
  currentPlan = logic.getAdaptiveBreak(breakContext(0));
  breakNumber += 1;

  promptIntro.textContent =
    "You have focused for " + Math.round(session.focusMinutesDone) + " min so far. Take the break when you are ready.";
  promptKind.textContent = currentPlan.kind === "long" ? "Longer break" : "Suggested break";
  promptMinutes.textContent = currentPlan.minutes;
  promptActivity.textContent = currentPlan.text;

  promptNotes.innerHTML = "";
  currentPlan.notes.forEach(function (note) {
    const item = document.createElement("li");
    item.textContent = note;
    promptNotes.appendChild(item);
  });

  promptIsShowing = true;
  showScreen("screen-prompt");
  getAttention("⏰ Break time");
}

// Step 3a: "Not now" = prompted but not taken. Remind again in 5 minutes.
function handleNotNow() {
  session.breaks.push({ prompted: true, taken: false, moved: null, focus: null, kind: currentPlan.kind });
  promptIsShowing = false;

  focusLabel.textContent = "Next break reminder in";
  focusCaption.textContent = "until the next reminder";
  nextBreak.textContent = "Tip: “Just 1 minute” is an easy way to take a break when you are busy.";
  resetPauseButtons();
  showScreen("screen-focus");
  startCountdown({
    ms: SNOOZE_MINUTES * MS_PER_MINUTE,
    mode: "snooze",
    display: focusTime,
    ring: focusRing,
    titleLabel: "Reminder",
    onFinish: function () {
      addFocusMinutes(SNOOZE_MINUTES);
      showBreakPrompt();
    }
  });
}

// Step 4: start a guided break (normal, long or 1-minute micro-break)
function startBreak(plan) {
  currentBreak = { prompted: true, taken: true, moved: null, focus: null, kind: plan.kind, minutes: plan.minutes };
  session.breaks.push(currentBreak);
  promptIsShowing = false;
  if (plan.resetsLongBreak) minutesSinceLongBreak = 0;
  runGuidedBreak(plan);
}

/* ---------- Guided break: step-by-step cards ----------
   Each step has a length in seconds. We work out which step to show
   from the time that has passed, so pauses and slow phones never put
   the steps out of sync with the break timer. */
let guide = null;

function runGuidedBreak(plan) {
  // End time of each step, in ms from the start of the break
  let total = 0;
  const ends = plan.steps.map(function (step) {
    total += (step.seconds * 1000) / SPEED;
    return total;
  });
  guide = { steps: plan.steps, ends: ends, shift: 0, index: -1 };

  stepDots.innerHTML = "";
  plan.steps.forEach(function () {
    stepDots.appendChild(document.createElement("li"));
  });

  resetMoveCheck();
  $("break-heading").textContent =
    plan.kind === "micro" ? "1-minute micro-break" : plan.kind === "long" ? "Longer moving break" : "Moving break";
  resetPauseButtons();
  showScreen("screen-break");
  startCountdown({
    ms: plan.minutes * MS_PER_MINUTE,
    mode: "break",
    display: breakTime,
    ring: breakRing,
    titleLabel: "Break",
    onTick: updateGuide,
    onFinish: showAfterBreak
  });
}

function updateGuide(elapsed) {
  if (!guide) return;
  const position = elapsed + guide.shift;
  let index = guide.ends.findIndex(function (end) { return position < end; });
  if (index === -1) index = guide.steps.length - 1;   // stay on the last step

  if (index !== guide.index) {
    guide.index = index;
    const step = guide.steps[index];
    stepCount.textContent = "Step " + (index + 1) + " of " + guide.steps.length;
    stepIcon.textContent = step.icon;
    stepTitle.textContent = step.title;
    stepText.textContent = step.text;
    stepCard.classList.remove("changed");
    void stepCard.offsetWidth;            // restart the small animation
    stepCard.classList.add("changed");
    Array.from(stepDots.children).forEach(function (dot, i) {
      dot.className = i < index ? "done" : i === index ? "current" : "";
    });
    btnSkipStep.disabled = index === guide.steps.length - 1;
    if (session.camera) cameraStepChanged(index, step);
    speakStep(step, index, guide.steps.length);
  }

  const stepLeft = Math.max(0, guide.ends[index] - position);
  stepTime.textContent = formatTime(Math.ceil((stepLeft * SPEED) / 1000));
}

// "Next step": jump to the start of the next step
function handleSkipStep() {
  if (!guide || guide.index >= guide.steps.length - 1) return;
  guide.shift = guide.ends[guide.index] - elapsedMs();
  updateGuide(elapsedMs());
}

// Step 5: break is over, so ask the two after-break questions
function showAfterBreak() {
  guide = null;
  stopSpeaking();
  stopCamera();
  $("cam-note").hidden = !(currentBreak && currentBreak.cameraChecked);
  if (currentBreak && currentBreak.cameraChecked) {
    $("cam-note").textContent = "📷 The camera checked " + currentBreak.cameraSteps +
      (currentBreak.cameraSteps === 1 ? " move" : " moves") + " in this break. Nice work!";
  }
  afterForm.reset();
  afterError.textContent = "";
  $("option-seated-stretch").hidden = session.moves !== "seated";
  showScreen("screen-after");
  getAttention("Break over");
}

// Step 5a: "Continue studying"
function handleAfterBreak(event) {
  event.preventDefault();
  if (!allAnswered(afterForm, ["moved", "focus"], afterError)) return;

  currentBreak.moved = getChecked(afterForm, "moved");
  currentBreak.focus = Number(getChecked(afterForm, "focus"));
  lastMoved = currentBreak.moved;
  currentBreak = null;

  startFocusBlock();
}

// The planned number of blocks is done
function showGoalReached() {
  $("goal-text").textContent =
    "You completed " + session.blocksDone + " focus blocks (" +
    Math.round(session.focusMinutesDone) + " min of focus). Finish now, or keep going if you still have energy.";
  showScreen("screen-goal");
  getAttention("🎉 Plan complete");
}

function handleGoalContinue() {
  plannedBlocks = null;   // no limit from now on
  showBreakPrompt();
}


/* ============================================================
   9b. CAMERA CHECK (BETA, OPTIONAL)

   Uses Google's MediaPipe Pose Landmarker, a pre-trained machine
   learning model that finds 33 body points (nose, shoulders, wrists,
   hips, knees...) in each camera frame. It runs in the browser, on the
   device. The library is only downloaded if the student uses the check.

   Once started, the camera stays on for the WHOLE break. Every step of
   the guided break has its own check (logic.getCameraCheck), for example
   arms up, standing, walking away, head tilt, shoulder shrugs, a twist,
   looking away from the screen, sitting still, or hands/feet moving.
   makeChecker() below turns each kind of check into a small function.
   A ✅ appears for that step, the camera keeps running, and the next
   step gets checked when the card changes.
   The camera turns off when the break ends or when the student taps
   "Turn camera off".
   ============================================================ */
const MEDIAPIPE_VERSION = "0.10.35";
const MEDIAPIPE_LIB = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@" + MEDIAPIPE_VERSION + "/vision_bundle.mjs";
const MEDIAPIPE_WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@" + MEDIAPIPE_VERSION + "/wasm";
const POSE_MODEL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
const HOLD_FRAMES = 10;    // about one third of a second at 30 frames per second
const AWAY_FRAMES = 45;    // about 1.5 seconds with nobody in the picture

const camVideo = $("cam-video");
const camStatus = $("cam-status");
const camGoal = $("cam-goal");
const camMeter = $("cam-meter-fill");
const camBadge = $("cam-badge");
const camCount = $("cam-count");
const btnCamStart = $("btn-cam-start");
const btnCamStop = $("btn-cam-stop");

let poseLandmarker = null;     // loaded once, then reused
let camStream = null;
let camLoop = null;
let camEverStarted = false;    // after the first time, the camera starts by itself
let lastVideoTime = -1;
let progressFrames = 0;
let camStepIndex = -1;         // which break step is being checked
let camCheck = { type: null, goal: "" };
let camChecker = null;          // function from makeChecker() for this step
let stepsChecked = new Set();  // step numbers the camera has confirmed

function setCamStatus(text, success) {
  camStatus.textContent = text;
  camStatus.classList.toggle("success", Boolean(success));
}

function updateCamCount() {
  camCount.textContent = stepsChecked.size === 0
    ? ""
    : "Moves checked this break: " + stepsChecked.size;
}

// Called at the start of every guided break
function resetMoveCheck() {
  stopCamera();
  stepsChecked = new Set();
  camStepIndex = -1;
  $("move-check").hidden = !session.camera;
  btnCamStart.hidden = false;
  btnCamStart.disabled = false;
  camMeter.style.width = "0%";
  camBadge.hidden = true;
  camGoal.textContent = "";
  setCamStatus("Tap the button to check your moves with the camera.", false);
  updateCamCount();
  // If the camera was already used in an earlier break, start it again
  if (session.camera && camEverStarted) startCamera();
}

// Called by the guided break whenever the step card changes
function cameraStepChanged(index, step) {
  camStepIndex = index;
  camCheck = logic.getCameraCheck(step.id);
  camChecker = camCheck.type ? makeChecker(camCheck.type) : null;
  progressFrames = 0;
  camMeter.style.width = "0%";
  camGoal.textContent = camCheck.goal;
  camBadge.hidden = !stepsChecked.has(index);
  if (!camStream) return;
  if (stepsChecked.has(index)) setCamStatus("✅ Done! Tap “Next step” when you are ready.", true);
  else if (!camCheck.type) setCamStatus("The camera is on. It will check the next move it can see.", false);
  else setCamStatus("Watching…", false);
}

async function loadPoseModel() {
  if (poseLandmarker) return poseLandmarker;
  const vision = await import(MEDIAPIPE_LIB);
  const fileset = await vision.FilesetResolver.forVisionTasks(MEDIAPIPE_WASM);
  const options = function (delegate) {
    return {
      baseOptions: { modelAssetPath: POSE_MODEL, delegate: delegate },
      runningMode: "VIDEO",
      numPoses: 1
    };
  };
  try {
    poseLandmarker = await vision.PoseLandmarker.createFromOptions(fileset, options("GPU"));
  } catch (error) {
    // Some phones have no usable GPU in the browser: use the CPU instead
    poseLandmarker = await vision.PoseLandmarker.createFromOptions(fileset, options("CPU"));
  }
  return poseLandmarker;
}

async function startCamera() {
  if (camStream) return;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    setCamStatus("This browser cannot use the camera. Please answer the question after the break as usual.", false);
    return;
  }
  btnCamStart.disabled = true;
  try {
    setCamStatus("Asking for camera permission…", false);
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false
    });
    if (!guide) {                       // the break ended while we were asking
      stream.getTracks().forEach(function (track) { track.stop(); });
      return;
    }
    camStream = stream;
    camVideo.srcObject = camStream;
    $("cam-wrap").hidden = false;
    await camVideo.play();

    setCamStatus("Loading the move detector (first time only)…", false);
    await loadPoseModel();
    if (!camStream) return;             // the break ended while loading

    camEverStarted = true;
    btnCamStart.hidden = true;
    btnCamStop.hidden = false;
    if (guide && guide.index >= 0) cameraStepChanged(guide.index, guide.steps[guide.index]);
    camLoop = requestAnimationFrame(detectFrame);
  } catch (error) {
    stopCamera();
    btnCamStart.hidden = false;
    btnCamStart.disabled = false;
    const denied = error && (error.name === "NotAllowedError" || error.name === "SecurityError");
    setCamStatus(
      denied
        ? "Camera permission was not given. That's fine: answer the question after the break as usual."
        : "The camera check is not available right now. Please answer the question after the break as usual.",
      false
    );
  }
}

function markStepChecked() {
  stepsChecked.add(camStepIndex);
  if (currentBreak) {
    currentBreak.cameraChecked = true;
    currentBreak.cameraSteps = stepsChecked.size;
  }
  camMeter.style.width = "100%";
  camBadge.hidden = false;
  setCamStatus("✅ Move detected! Tap “Next step” when you are ready.", true);
  updateCamCount();
  if (navigator.vibrate) navigator.vibrate(150);
  speak("Move detected. Nice!");
}

function detectFrame() {
  if (!camStream || !poseLandmarker) return;
  if (camVideo.readyState >= 2 && camVideo.currentTime !== lastVideoTime) {
    lastVideoTime = camVideo.currentTime;
    const result = poseLandmarker.detectForVideo(camVideo, performance.now());
    const person = result && result.landmarks && result.landmarks[0];

    const done = stepsChecked.has(camStepIndex);
    let good = done;
    if (!done && camChecker) {
      const answer = camChecker(person);
      good = answer.good;
      camMeter.style.width = Math.round(answer.progress * 100) + "%";
      if (answer.done) markStepChecked();
      else setCamStatus(answer.hint, false);
    }
    drawSkeleton(person, good);
  }
  camLoop = requestAnimationFrame(detectFrame);
}


/* ---------- One "checker" per kind of move ----------
   makeChecker(type) returns a function that gets the body points of
   each new camera frame and answers:
     { done: true/false, progress: 0 to 1, good: true/false, hint: "..." }
   Many checks first measure a "baseline" (how you look at the start of
   the step) and then look for a clear change from it. */
const BASELINE_FRAMES = 8;

function makeChecker(type) {
  const state = { hold: 0, samples: [], prev: null, up: false, reps: 0, sideA: 0, sideB: 0, sides: new Set(), travel: 0, rising: false };

  // Average of the first few values = the starting position
  function baseline(value) {
    if (value === null) return null;
    if (state.samples.length < BASELINE_FRAMES) {
      state.samples.push(value);
      return null;
    }
    return state.samples.reduce(function (a, b) { return a + b; }, 0) / state.samples.length;
  }

  // "Hold it" checks: the move must be seen for `needed` frames in a row
  function hold(ok, needed, hint) {
    state.hold = ok ? state.hold + 1 : 0;
    return { done: state.hold >= needed, progress: Math.min(1, state.hold / needed), good: ok, hint: hint };
  }

  // "Repeat it" checks: count how many times the value goes past `enter`
  // and comes back past `leave` (for example shoulders up, then down)
  function repeat(value, base, enter, leave, needed, hint) {
    if (value === null || base === null) {
      return { done: false, progress: state.reps / needed, good: false, hint: hint };
    }
    if (!state.up && value < base * enter) state.up = true;
    if (state.up && value > base * leave) {
      state.up = false;
      state.reps += 1;
    }
    return {
      done: state.reps >= needed,
      progress: Math.min(1, (state.reps + (state.up ? 0.5 : 0)) / needed),
      good: state.up,
      hint: hint + " (" + state.reps + " of " + needed + ")"
    };
  }

  // "Keep moving" checks: add up how far some body points travel
  function travel(person, names, needed, hidden, hint) {
    const moved = logic.movement(state.prev, person, names);
    if (person) state.prev = person;
    if (moved === null) return { done: false, progress: Math.min(1, state.travel / needed), good: false, hint: hidden };
    const isMoving = moved > 0.006;
    if (isMoving) state.travel += moved;
    return { done: state.travel >= needed, progress: Math.min(1, state.travel / needed), good: isMoving, hint: hint };
  }

  const notSeen = "I can't see you yet. Move so your head and shoulders are in the picture.";

  return function check(person) {
    switch (type) {
      case "armsUp":
        return hold(logic.isArmsUp(person), HOLD_FRAMES, person ? "I can see you. Now raise both arms above your head." : notSeen);

      case "standing": {
        // Standing = legs in view and straight, OR the shoulders moved
        // clearly higher than when the step started (you stood up),
        // OR you rose up and out of the top of the picture.
        const height = logic.shoulderHeight(person);
        const base = baseline(height);
        const risen = base !== null && height !== null && height < base - 0.15;
        if (base !== null && height !== null) state.rising = height < base - 0.06;
        const leftTop = !person && state.rising;
        return hold(logic.isStanding(person) || risen || leftTop, HOLD_FRAMES,
          person ? "Stand up now." : notSeen);
      }

      case "away":
        return hold(!person, AWAY_FRAMES,
          person ? "I can still see you. Walk away from your desk." : "Keep going…");

      case "tilt": {
        const tilt = logic.headTilt(person);
        state.sideA = tilt !== null && tilt > 0.3 ? state.sideA + 1 : 0;
        state.sideB = tilt !== null && tilt < -0.3 ? state.sideB + 1 : 0;
        if (state.sideA >= 6) state.sides.add("A");
        if (state.sideB >= 6) state.sides.add("B");
        const hint = tilt === null ? notSeen
          : state.sides.size === 0 ? "Tilt your head towards one shoulder."
          : "Good! Now tilt to the other side.";
        return { done: state.sides.size === 2, progress: state.sides.size / 2, good: state.sideA > 0 || state.sideB > 0, hint: hint };
      }

      case "shrug": {
        const gap = logic.shrugGap(person);
        const base = baseline(gap);
        if (base === null) return { done: false, progress: 0, good: false, hint: person ? "Hold still for a second…" : notSeen };
        return repeat(gap, base, 0.8, 0.92, 3, "Shoulders up to your ears… and down");
      }

      case "twist": {
        const width = logic.shoulderWidth(person);
        const base = baseline(width);
        if (base === null) return { done: false, progress: 0, good: false, hint: person ? "Sit tall facing the camera…" : notSeen };
        return repeat(width, base, 0.75, 0.9, 2, "Turn to the side… and back");
      }

      case "lookAway": {
        const turn = logic.headTurn(person);
        return hold(turn !== null && turn > 0.35, 45,
          person ? "Turn your head and look at something far away." : notSeen);
      }

      case "still": {
        const moved = logic.movement(state.prev, person, ["nose", "leftShoulder", "rightShoulder"]);
        if (person) state.prev = person;
        return hold(person !== undefined && person !== null && moved !== null && moved < 0.01, 60,
          person ? "Sit still and breathe in… and out…" : notSeen);
      }

      case "hands":
        return travel(person, ["leftWrist", "rightWrist"], 0.8,
          "Hold your hands up where the camera can see them.", "Keep moving your wrists and hands.");

      case "feet":
        return travel(person, ["leftAnkle", "rightAnkle"], 0.5,
          "I can't see your feet. Point the camera at your feet.", "Keep circling your ankles.");

      default:
        return { done: false, progress: 0, good: false, hint: "" };
    }
  };
}

/* ---------- Body "skeleton" drawn over the camera picture ----------
   Shows the student which body points the AI model found.
   Lines join the points like a stick figure. Green = the move is right. */
const camCanvas = $("cam-canvas");
const camCtx = camCanvas.getContext ? camCanvas.getContext("2d") : null;

// Pairs of landmark numbers to join with a line
const BONES = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],   // shoulders and arms
  [11, 23], [12, 24], [23, 24],                       // body
  [23, 25], [25, 27], [24, 26], [26, 28]              // legs
];

function drawSkeleton(person, good) {
  if (!camCtx) return;
  const width = camVideo.videoWidth || 640;
  const height = camVideo.videoHeight || 480;
  if (camCanvas.width !== width) camCanvas.width = width;
  if (camCanvas.height !== height) camCanvas.height = height;
  camCtx.clearRect(0, 0, width, height);
  if (!person) return;

  const seen = (point) => point && (point.visibility === undefined || point.visibility >= 0.5);
  const colour = good ? "#7CFC00" : "#ffffff";
  camCtx.lineWidth = Math.max(4, width / 120);
  camCtx.lineCap = "round";
  camCtx.strokeStyle = colour;
  camCtx.shadowColor = "rgba(0, 0, 0, 0.6)";
  camCtx.shadowBlur = 6;

  BONES.forEach(function (bone) {
    const a = person[bone[0]];
    const b = person[bone[1]];
    if (!seen(a) || !seen(b)) return;
    camCtx.beginPath();
    camCtx.moveTo(a.x * width, a.y * height);
    camCtx.lineTo(b.x * width, b.y * height);
    camCtx.stroke();
  });

  camCtx.fillStyle = good ? "#7CFC00" : "#c9e3a3";
  [0, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28].forEach(function (index) {
    const point = person[index];
    if (!seen(point)) return;
    camCtx.beginPath();
    camCtx.arc(point.x * width, point.y * height, Math.max(5, width / 90), 0, 2 * Math.PI);
    camCtx.fill();
  });
}

function clearSkeleton() {
  if (camCtx) camCtx.clearRect(0, 0, camCanvas.width, camCanvas.height);
}

// Turns the camera fully off (privacy and battery)
function stopCamera() {
  clearSkeleton();
  if (camLoop !== null) {
    cancelAnimationFrame(camLoop);
    camLoop = null;
  }
  if (camStream) {
    camStream.getTracks().forEach(function (track) { track.stop(); });
    camStream = null;
  }
  camVideo.srcObject = null;
  $("cam-wrap").hidden = true;
  btnCamStop.hidden = true;
  lastVideoTime = -1;
}

/* ============================================================
   9c. VOICE GUIDE (OPTIONAL)
   Reads each break step aloud with the browser's built-in
   speech (Web Speech API), so students can move without
   looking at the screen. Nothing is downloaded or sent anywhere.
   ============================================================ */
const voiceToggle = $("voice-guide");
const voiceSupported = "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";

function speak(text) {
  if (!voiceSupported || !voiceToggle.checked) return;
  try {
    window.speechSynthesis.cancel();          // stop the previous sentence
    const sentence = new SpeechSynthesisUtterance(text);
    sentence.lang = "en-US";
    sentence.rate = 0.95;
    window.speechSynthesis.speak(sentence);
  } catch (error) {
    // Speech is optional: ignore errors
  }
}

function speakStep(step, index, total) {
  speak("Step " + (index + 1) + " of " + total + ". " + step.title + ". " + step.text);
}

function stopSpeaking() {
  if (voiceSupported) window.speechSynthesis.cancel();
}

/* ============================================================
   10. ENDING THE SESSION AND "YOUR BREAK EXPERIMENT"
   ============================================================ */

function goToEndCheckIn() {
  stopCountdown();
  stopSpeaking();
  stopCamera();
  guide = null;
  releaseWakeLock();
  endForm.reset();
  endError.textContent = "";
  showScreen("screen-end");
}

// "End session" on any timer screen
function handleEndSession() {
  const sure = window.confirm("End your study session now?");
  if (!sure) return;

  // Count focus time from a block that was cut short
  if (timer.mode === "focus" || timer.mode === "snooze") {
    addFocusMinutes(Math.round((elapsedMs() / MS_PER_MINUTE) * 10) / 10);
  }
  // If the prompt was on screen, the break was offered but not taken
  if (promptIsShowing) {
    session.breaks.push({ prompted: true, taken: false, moved: null, focus: null, kind: currentPlan ? currentPlan.kind : "normal" });
    promptIsShowing = false;
  }
  timer.mode = null;
  goToEndCheckIn();
}

// "See my results"
function handleEndCheckIn(event) {
  event.preventDefault();
  if (!allAnswered(endForm, ["moodEnd", "overwhelmEnd", "shortSleep"], endError)) return;

  session.moodEnd = Number(getChecked(endForm, "moodEnd"));
  session.overwhelmEnd = Number(getChecked(endForm, "overwhelmEnd"));
  session.shortSleep = (getChecked(endForm, "shortSleep") === "yes");

  sessionActive = false;
  showResults();
}

const MOVED_INFO = {
  walk: { icon: "🚶", text: "Walked around", type: "active" },
  stand: { icon: "🧍", text: "Stood or stretched", type: "active" },
  seatedStretch: { icon: "🙆", text: "Stretched while seated", type: "active" },
  seated: { icon: "🪑", text: "Stayed seated", type: "seated" }
};

function renderTimeline() {
  const list = $("timeline");
  list.innerHTML = "";
  $("timeline-empty").hidden = session.breaks.length > 0;

  session.breaks.forEach(function (item, index) {
    const row = document.createElement("li");
    const icon = document.createElement("span");
    icon.className = "t-icon";
    const main = document.createElement("span");
    main.className = "t-main";
    const focus = document.createElement("span");
    focus.className = "t-focus";

    const label = item.kind === "micro" ? "1-min break" : item.kind === "long" ? "Long break" : "Break " + (index + 1);
    let detail;
    if (!item.taken) {
      icon.textContent = "⏭️";
      detail = "Not now";
    } else if (item.moved && MOVED_INFO[item.moved]) {
      const info = MOVED_INFO[item.moved];
      icon.textContent = info.icon;
      detail = info.text;
      row.className = info.type;
      focus.textContent = "Focus " + item.focus + "/5";
      if (item.cameraChecked) detail += " · 📷 checked";
    } else {
      icon.textContent = "⏹️";
      detail = "Session ended during the break";
    }
    main.textContent = label;
    const small = document.createElement("small");
    small.textContent = detail;
    main.appendChild(small);

    row.append(icon, main, focus);
    list.appendChild(row);
  });
}

function setBar(barId, valueId, value) {
  $(barId).style.width = value === null ? "0%" : (value / 5) * 100 + "%";
  $(valueId).textContent = value === null ? "–" : String(value);
}

function describeChange(start, end, lowerIsBetter) {
  const diff = end - start;
  let className = "same";
  let arrow = "→";
  if (diff !== 0) {
    const improved = lowerIsBetter ? diff < 0 : diff > 0;
    className = improved ? "better" : "worse";
    arrow = diff > 0 ? "▲" : "▼";
  }
  return { text: start + " → " + end + " " + arrow, className: className };
}

function serviceCard(service, when) {
  const item = document.createElement("li");
  item.className = "service";

  const title = document.createElement("h4");
  title.textContent = service.name;
  item.appendChild(title);

  if (when) {
    const whenText = document.createElement("p");
    whenText.className = "when";
    whenText.textContent = when;
    item.appendChild(whenText);
  }

  const description = document.createElement("p");
  description.textContent = service.description;
  item.appendChild(description);

  const actions = document.createElement("div");
  actions.className = "actions";
  if (service.phone) {
    const call = document.createElement("a");
    call.className = "call";
    call.href = "tel:" + service.phone.replace(/\s/g, "");
    call.textContent = "📞 Call " + service.phone;
    actions.appendChild(call);
  }
  const link = document.createElement("a");
  link.href = service.url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = "Official page ↗";
  actions.appendChild(link);
  item.appendChild(actions);
  return item;
}

function showResults() {
  const results = logic.getEndResults(session);
  const stats = logic.getBreakStats(session);
  showSupportOnResults = results.showSupportBox;

  $("insight").textContent = logic.getInsight(session);
  $("stat-focus").textContent = Math.round(session.focusMinutesDone);
  $("stat-blocks").textContent = session.blocksDone;
  $("stat-breaks").textContent = stats.breaksTaken + "/" + stats.breaksPrompted;
  $("stat-active").textContent = stats.movingBreaks;

  renderTimeline();
  $("camera-ref").hidden = !session.camera;
  $("camera-ref").textContent =
    "📷 Camera check: " + stats.cameraChecked + " of " + stats.breaksTaken + " breaks taken were checked by the camera.";

  setBar("bar-moving", "val-moving", stats.averageFocusMoving);
  setBar("bar-seated", "val-seated", stats.averageFocusSeated);

  const pilot = logic.PILOT_RESULTS;
  $("pilot-ref").textContent =
    "For comparison, in our pilot with " + pilot.testers + " CityU students, average focus was " +
    pilot.focusAfterMoving + " after moving breaks and " + pilot.focusAfterSeated +
    " after seated breaks (small sample, not proof).";

  const mood = describeChange(session.moodStart, session.moodEnd, false);
  const overwhelm = describeChange(session.overwhelmStart, session.overwhelmEnd, true);
  $("change-mood").textContent = mood.text;
  $("change-mood").className = mood.className;
  $("change-overwhelm").textContent = overwhelm.text;
  $("change-overwhelm").className = overwhelm.className;

  // Tips: textContent (not innerHTML) so text is always plain text
  const tipsList = $("results-tips");
  tipsList.innerHTML = "";
  results.tips.forEach(function (tip) {
    const item = document.createElement("li");
    item.textContent = (typeof tip === "string") ? tip : tip.text;
    tipsList.appendChild(item);
  });

  const servicesList = $("results-services");
  servicesList.innerHTML = "";
  results.services.forEach(function (service) {
    servicesList.appendChild(serviceCard(service));
  });
  $("results-services-card").hidden = results.services.length === 0;

  summaryText.textContent = logic.buildSummary(session);
  copyStatus.textContent = "";

  showScreen("screen-results");
}


/* ============================================================
   11. CITYU SUPPORT PANEL (can be opened at any time)
   ============================================================ */
const WHEN_TO_USE = {
  counselling: "When stress, worries or low mood feel heavy",
  tourheart: "For self-help any time, day or night",
  caringLeague: "When you would like peer support from other students",
  fitnessRoom: "For a longer active break (check eligibility and booking)"
};

let focusBeforePanel = null;

function openSupport() {
  const list = $("support-list");
  if (!list.children.length) {
    logic.CITYU_SERVICES.forEach(function (service) {
      list.appendChild(serviceCard(service, WHEN_TO_USE[service.id]));
    });
  }
  focusBeforePanel = document.activeElement;
  supportPanel.hidden = false;
  document.body.style.overflow = "hidden";
  $("support-heading").focus();
}

function closeSupport() {
  supportPanel.hidden = true;
  document.body.style.overflow = "";
  if (focusBeforePanel) focusBeforePanel.focus();
}


/* ============================================================
   12. COPY SUMMARY AND FEEDBACK FORM BUTTONS
   ============================================================ */
function handleCopySummary() {
  const text = logic.buildSummary(session);
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text).then(showCopied).catch(function () {
      copyWithOldMethod(text);
    });
  } else {
    copyWithOldMethod(text);
  }
}

function copyWithOldMethod(text) {
  const box = document.createElement("textarea");
  box.value = text;
  box.setAttribute("readonly", "");
  box.style.position = "fixed";
  box.style.left = "-9999px";
  document.body.appendChild(box);
  box.select();
  let worked = false;
  try {
    worked = document.execCommand("copy");
  } catch (error) {
    worked = false;
  }
  document.body.removeChild(box);
  if (worked) showCopied();
  else copyStatus.textContent = "Could not copy. Please open the summary and copy it yourself.";
}

function showCopied() {
  copyStatus.textContent = "Copied!";
  setTimeout(function () { copyStatus.textContent = ""; }, 3000);
}

function handleOpenForm() {
  window.open(logic.FORM_URL, "_blank", "noopener");
}


/* ============================================================
   13. CONNECTING BUTTONS AND FORMS
   ============================================================ */
startForm.addEventListener("submit", handleStart);
startForm.addEventListener("change", updatePlanPreview);
customInput.addEventListener("input", updatePlanPreview);
customInput.addEventListener("blur", function () {
  customInput.value = clampCustom(customInput.value);
  updatePlanPreview();
});
$("custom-minus").addEventListener("click", function () { changeCustom(-5); });
$("custom-plus").addEventListener("click", function () { changeCustom(5); });

afterForm.addEventListener("submit", handleAfterBreak);
endForm.addEventListener("submit", handleEndCheckIn);
clearErrorOnChange(startForm, startError);
clearErrorOnChange(afterForm, afterError);
clearErrorOnChange(endForm, endError);

btnPauseFocus.addEventListener("click", function () { togglePause(btnPauseFocus, focusRingWrap); });
btnPauseBreak.addEventListener("click", function () { togglePause(btnPauseBreak, null); });
btnSkipStep.addEventListener("click", handleSkipStep);
btnCamStart.addEventListener("click", startCamera);
btnCamStop.addEventListener("click", function () {
  stopCamera();
  camEverStarted = false;   // the student turned it off, so don't restart it by itself
  btnCamStart.hidden = false;
  btnCamStart.disabled = false;
  setCamStatus("Camera is off.", false);
});

$("btn-start-break").addEventListener("click", function () { startBreak(currentPlan); });
$("btn-micro").addEventListener("click", function () { startBreak(logic.getMicroBreak(session.moves)); });
$("btn-not-now").addEventListener("click", handleNotNow);
$("btn-goal-finish").addEventListener("click", goToEndCheckIn);
$("btn-goal-continue").addEventListener("click", handleGoalContinue);
$("btn-copy").addEventListener("click", handleCopySummary);
$("btn-form").addEventListener("click", handleOpenForm);
$("btn-restart").addEventListener("click", function () { window.location.reload(); });

document.querySelectorAll(".end-session-btn").forEach(function (button) {
  button.addEventListener("click", handleEndSession);
});

// CityU Support panel
$("btn-support-open").addEventListener("click", openSupport);
$("btn-support-close").addEventListener("click", closeSupport);
supportPanel.addEventListener("click", function (event) {
  if (event.target === supportPanel) closeSupport();   // tap outside the panel
});
document.addEventListener("keydown", function (event) {
  if (event.key === "Escape" && !supportPanel.hidden) closeSupport();
});

// Keep screen on (only shown if the browser supports it)
if ("wakeLock" in navigator) {
  $("keep-awake-wrap").hidden = false;
  $("keep-awake").addEventListener("change", function (event) {
    if (event.target.checked) requestWakeLock();
    else releaseWakeLock();
  });
}

// Voice guide switch (only shown if the browser can speak)
if (voiceSupported) {
  $("voice-guide-wrap").hidden = false;
  voiceToggle.addEventListener("change", function () {
    if (voiceToggle.checked && guide && guide.index >= 0) {
      speakStep(guide.steps[guide.index], guide.index, guide.steps.length);
    } else {
      stopSpeaking();
    }
  });
}

// Test mode banner
$("test-banner").hidden = !TEST_MODE;

// Warn before closing in the middle of a session (answers are not saved)
window.addEventListener("beforeunload", function (event) {
  if (sessionActive) {
    event.preventDefault();
    event.returnValue = "";
  }
});

// First screen
showScreen("screen-start");
