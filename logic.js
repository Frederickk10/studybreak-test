/*
 * StudyBreak - Coder B logic (Frederick)
 *
 * Functions for Coder A:
 * getBreakSuggestion(place, deadline)
 * getEndResults(session)
 * buildSummary(session)
 *
 * This file contains logic/data only. It does not create HTML.
 *
 * Changes made when combining with app.js (22 Nov):
 * - Removed a stray "x`" line in buildSummary() that stopped the file loading.
 * - Added PLACE_LABELS and DEADLINE_LABELS so the summary uses readable text.
 *
 * Version 2 (post-pilot, 29 Nov). The v1 rules above are kept unchanged.
 * Added, based on pilot data and tester comments:
 * - getPlan(), validateFocusMinutes(): session planner and custom focus length
 * - getAdaptiveBreak(), getMicroBreak(): guided, adaptive break routines
 * - getInsight(): one-sentence result for the "Your break experiment" screen
 * - "seatedStretch" answer for seated-only users (counted as an active break)
 * - A separate tip when every break was skipped (v1 mixed it with "stayed seated")
 * - buildSummary() adds the v2 session numbers when they exist
 * - Camera check (beta): getCameraCheck(), isArmsUp(), isStanding()
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.StudyBreakLogic = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const FORM_URL =
    "https://docs.google.com/forms/d/e/1FAIpQLSdm0D8-wD6F-SZpFpR8X9VCwD183cH7dLySZ5ZvOIS1okDEnQ/viewform";

  // Readable text for each code, used in the session summary.
  const PLACE_LABELS = Object.freeze({
    library: "Library",
    dorm: "Dorm or home",
    other: "Other"
  });

  const DEADLINE_LABELS = Object.freeze({
    today: "Today or tomorrow",
    "3days": "Within 3 days",
    week: "Within a week",
    none: "Nothing soon"
  });

  const SAFETY_BOX_TEXT =
    "If you would like support, contact CityUHK Counselling Service at 3442 8478. " +
    "Outside office hours, call the Caring Hotline at 5117 7807. " +
    "For an immediate emergency, call 999 (off campus) or CityUHK Security at 3442 8888 (on campus).";

  const DISCLAIMER =
    "This is a self-reflection tool, not medical advice.";

  const CITYU_SERVICES = Object.freeze([
    {
      id: "counselling",
      name: "CityUHK Counselling Service",
      description:
        "Confidential, free student counselling for academic, emotional or personal concerns. Appointments: 3442 8478. After-hours Caring Hotline: 5117 7807.",
      phone: "3442 8478",
      afterHoursPhone: "5117 7807",
      url: "https://www.cityu.edu.hk/en/sds/counselling-service/psychological-counselling/meeting-counsellor"
    },
    {
      id: "tourheart",
      name: "TourHeart+ online self-help resources",
      description:
        "CityUHK-linked mental wellbeing resources, self-help modules, exercises and the Boon AI companion. This is not a substitute for professional counselling.",
      url: "https://www.cityu.edu.hk/sds/cs/tourheart/"
    },
    {
      id: "caringLeague",
      name: "Caring League",
      description:
        "A Counselling Service programme promoting caring and peer support.",
      url: "https://www.cityu.edu.hk/en/sds/counselling-service/growth-corner/growth-caring/caring-league"
    },
    {
      id: "fitnessRoom",
      name: "Physical Fitness Room",
      description:
        "7/F Hu Fa Kuang Sports Centre, Jockey Club One Health Tower. Open 08:00–22:00 daily except public holidays. Eligible users must book through SFBI; charges may apply.",
      openingHours: "08:00–22:00 daily except public holidays",
      url: "https://www.cityu.edu.hk/sds/physical-education-wellness-and-sports/sports-and-recreation-facilities/general-information"
    }
  ]);

  const SERVICE_BY_ID = Object.freeze(
    Object.fromEntries(CITYU_SERVICES.map(service => [service.id, service]))
  );

  function normalisePlace(place) {
    const value = String(place || "").trim().toLowerCase();

    if (value === "library") return "library";

    if (
      ["dorm", "home", "dorm or home", "dorm/home"].includes(value)
    ) return "dorm";

    if (value === "other") return "other";

    throw new TypeError(
      'place must be "library", "dorm", or "other".'
    );
  }

  function normaliseDeadline(deadline) {
    const value = String(deadline || "").trim().toLowerCase();

    if (
      ["today", "today/tomorrow", "today or tomorrow", "tomorrow"].includes(value)
    ) return "today";

    if (
      ["3days", "3 days", "within 3 days", "within_3_days"].includes(value)
    ) return "3days";

    if (
      ["week", "within a week", "within_a_week"].includes(value)
    ) return "week";

    if (
      ["none", "nothing soon", "nothing_soon"].includes(value)
    ) return "none";

    throw new TypeError(
      'deadline must be "today", "3days", "week", or "none".'
    );
  }

  function isDeadlineClose(deadline) {
    const value = normaliseDeadline(deadline);
    return value === "today" || value === "3days";
  }

  // Fixed break durations agreed with Coder A.
  function getBreakSuggestion(place, deadline) {
    const location = normalisePlace(place);
    const close = isDeadlineClose(deadline);

    if (location === "library" && close) {
      return {
        minutes: 3,
        text: "Stand up and stretch quietly at your desk."
      };
    }

    if (location === "library" && !close) {
      return {
        minutes: 5,
        text: "Take a short walk to refill your water, or use the stairs for one floor."
      };
    }

    if (location === "dorm" && close) {
      return {
        minutes: 3,
        text: "Stand up, stretch gently, and walk around the room."
      };
    }

    if (location === "dorm" && !close) {
      return {
        minutes: 10,
        text: "Walk outside your room, refill your water, or do some light stretches."
      };
    }

    return {
      minutes: 5,
      text: "Stand up and stretch, or take a short walk if space allows."
    };
  }

  function validateRating(value, fieldName) {
    const number = Number(value);

    if (
      !Number.isInteger(number) ||
      number < 1 ||
      number > 5
    ) {
      throw new TypeError(
        fieldName + " must be a whole number from 1 to 5."
      );
    }

    return number;
  }

  function getBreakStats(session) {
    const breaks = Array.isArray(session.breaks)
      ? session.breaks
      : [];

    const prompted = breaks.filter(
      item => item && item.prompted === true
    );

    const taken = prompted.filter(
      item => item.taken === true
    );

    // v2: "seatedStretch" (for users who can only do seated moves) counts
    // as an active break. The pilot (v1) had no such answer.
    const moving = taken.filter(
      item =>
        item.moved === "walk" ||
        item.moved === "stand" ||
        item.moved === "seatedStretch"
    );

    const seated = taken.filter(
      item => item.moved === "seated"
    );

    const average = list => {
      const ratings = list
        .map(item => Number(item.focus))
        .filter(
          value =>
            Number.isInteger(value) &&
            value >= 1 &&
            value <= 5
        );

      if (ratings.length === 0) return null;

      return Math.round(
        (ratings.reduce((sum, value) => sum + value, 0) /
          ratings.length) * 10
      ) / 10;
    };

    // v2: breaks where the optional camera check saw the move
    const cameraChecked = taken.filter(item => item.cameraChecked === true);

    return {
      cameraChecked: cameraChecked.length,
      breaksPrompted: prompted.length,
      breaksTaken: taken.length,
      movingBreaks: moving.length,
      seatedBreaks: seated.length,
      averageFocusMoving: average(moving),
      averageFocusSeated: average(seated)
    };
  }

  function getEndResults(session) {
    if (!session || typeof session !== "object") {
      throw new TypeError("A session object is required.");
    }

    const moodStart = validateRating(session.moodStart, "moodStart");
    const overwhelmStart = validateRating(
      session.overwhelmStart,
      "overwhelmStart"
    );
    const moodEnd = validateRating(session.moodEnd, "moodEnd");
    const overwhelmEnd = validateRating(
      session.overwhelmEnd,
      "overwhelmEnd"
    );

    const place = normalisePlace(session.place);
    const closeDeadline = isDeadlineClose(session.deadline);
    const stats = getBreakStats(session);

    const allBreaksSkipped =
      stats.breaksPrompted > 0 &&
      stats.breaksTaken === 0;

    const mostBreaksSeated =
      stats.seatedBreaks > stats.movingBreaks;

    // v2: skipping every break and sitting through breaks are now
    // treated as two different situations with different tips.
    const stayedSeated =
      !allBreaksSkipped && mostBreaksSeated;

    const shortSleep = session.shortSleep === true;

    const overwhelmed =
      overwhelmEnd === 4 || overwhelmEnd === 5;

    const showSupportBox =
      overwhelmStart === 5 || overwhelmEnd === 5;

    const tips = [];
    const serviceIds = [];

    if (overwhelmed) {
      tips.push({
        id: "overwhelmed",
        text: "It may help to share how you are feeling. CityUHK Counselling Service and Caring League are two places to explore support."
      });

      serviceIds.push("counselling", "caringLeague");
    }

    if (allBreaksSkipped) {
      tips.push({
        id: "allBreaksSkipped",
        text: "Breaks were hard to take this time. Next session, try the 1-minute micro-break: even standing up for one minute breaks up sitting time."
      });
    }

    if (stayedSeated) {
      tips.push({
        id: "stayedSeated",
        text: "If it feels comfortable, try standing or walking briefly during your next break. For a longer activity, explore the Physical Fitness Room and check eligibility before booking."
      });

      serviceIds.push("fitnessRoom");
    }

    if (shortSleep && closeDeadline) {
      tips.push({
        id: "shortSleepAndDeadline",
        text: "Consider choosing tomorrow’s top priorities and planning a realistic stopping time, rather than cutting more sleep to finish everything."
      });
    }

    if (closeDeadline && !overwhelmed) {
      tips.push({
        id: "deadlineNotOverwhelmed",
        text: "With a deadline approaching, short check-ins may help. Explore CityUHK’s TourHeart+ online self-help resources."
      });

      serviceIds.push("tourheart");
    }

    if (tips.length === 0) {
      tips.push({
        id: "goodSession",
        text: "Good session. Keep choosing breaks that fit your schedule, and notice what helps you feel ready to study again."
      });
    }

    const uniqueServices = [
      ...new Set(serviceIds)
    ].map(id => SERVICE_BY_ID[id]);

    return {
      tips,
      services: uniqueServices,
      showSupportBox
    };
  }

  function displayAverage(value) {
    return value === null ? "N/A" : String(value);
  }

  function buildSummary(session) {
    if (!session || typeof session !== "object") {
      throw new TypeError("A session object is required.");
    }

    const stats = getBreakStats(session);

    const moodStart = validateRating(session.moodStart, "moodStart");
    const moodEnd = validateRating(session.moodEnd, "moodEnd");
    const overwhelmStart = validateRating(
      session.overwhelmStart,
      "overwhelmStart"
    );
    const overwhelmEnd = validateRating(
      session.overwhelmEnd,
      "overwhelmEnd"
    );

    return [
      "StudyBreak session summary",
      `${stats.breaksPrompted} breaks prompted, ${stats.breaksTaken} taken, ${stats.movingBreaks} involving movement.`,
      `Average focus after moving breaks: ${displayAverage(stats.averageFocusMoving)}; after seated breaks: ${displayAverage(stats.averageFocusSeated)}.`,
      `Mood: ${moodStart} → ${moodEnd}.`,
      `Overwhelm: ${overwhelmStart} → ${overwhelmEnd}.`,
      `Focus length: ${Number(session.focusMin)} minutes.`,
      `Study place: ${PLACE_LABELS[normalisePlace(session.place)]}.`,
      `Next deadline: ${DEADLINE_LABELS[normaliseDeadline(session.deadline)]}.`,
      ...v2SummaryLines(session),
      DISCLAIMER
    ].join("\n");
  }

  /* ==========================================================
     VERSION 2 ADDITIONS (post-pilot)
     ========================================================== */

  // Results from our pilot of version 1 (13 valid CityU testers).
  // Shown on the results screen as a small reference point.
  const PILOT_RESULTS = Object.freeze({
    testers: 13,
    promptsAccepted: 18,
    promptsTotal: 27,
    focusAfterMoving: 3.34,
    focusAfterSeated: 3.13
  });

  const MOVES_LABELS = Object.freeze({
    walk: "I can walk around",
    desk: "I can stand at my desk",
    seated: "Seated moves only"
  });

  const FOCUS_MIN_LIMITS = Object.freeze({ min: 10, max: 90 });

  // Custom focus length: whole minutes from 10 to 90.
  // The upper limit keeps the main idea of StudyBreak:
  // longer sessions are fine, but not longer sitting without a break.
  function validateFocusMinutes(value) {
    const number = Number(value);
    if (
      !Number.isInteger(number) ||
      number < FOCUS_MIN_LIMITS.min ||
      number > FOCUS_MIN_LIMITS.max
    ) {
      throw new TypeError(
        "focus length must be a whole number from " +
          FOCUS_MIN_LIMITS.min + " to " + FOCUS_MIN_LIMITS.max + " minutes."
      );
    }
    return number;
  }

  // Session planner. goalMinutes = total focus time the student wants
  // (0 = no limit). Returns how many focus blocks that is.
  function getPlan(goalMinutes, focusMinutes) {
    const focus = validateFocusMinutes(focusMinutes);
    const goal = Number(goalMinutes) || 0;
    if (goal <= 0) {
      return { goalMinutes: 0, plannedBlocks: null, text: "No time limit: blocks repeat until you end the session." };
    }
    const plannedBlocks = Math.max(1, Math.round(goal / focus));
    const hours = goal / 60;
    return {
      goalMinutes: goal,
      plannedBlocks,
      text:
        "About " + hours + (hours === 1 ? " hour" : " hours") + " of focus = " +
        plannedBlocks + (plannedBlocks === 1 ? " focus block" : " focus blocks") +
        " of " + focus + " min, each followed by a moving break."
    };
  }

  // ---------- Break steps ----------
  // Each step: icon, short title, one instruction.
  const STEP = Object.freeze({
    stand:     { icon: "🧍", title: "Stand up", text: "Stand up slowly and let your shoulders drop." },
    shoulders: { icon: "🙆", title: "Shoulder rolls", text: "Roll your shoulders backwards 10 times." },
    reach:     { icon: "🙌", title: "Reach up", text: "Reach both arms up high, then lean gently left and right." },
    neck:      { icon: "😌", title: "Neck stretch", text: "Tilt one ear towards your shoulder for 10 seconds, then switch." },
    eyes:      { icon: "👀", title: "Eye rest (20-20-20)", text: "Look at something at least 6 metres away for 20 seconds." },
    water:     { icon: "💧", title: "Refill your water", text: "Walk to the water fountain or kitchen and refill your bottle." },
    walk:      { icon: "🚶", title: "Walk", text: "Walk down the corridor and back at an easy pace." },
    stairs:    { icon: "🪜", title: "Take the stairs", text: "Walk up or down one floor, then come back." },
    room:      { icon: "🚶", title: "Walk around the room", text: "Walk a few slow laps around your room." },
    calves:    { icon: "🦶", title: "Calf raises", text: "Rise onto your toes and down again, 15 times." },
    breathe:   { icon: "🌬️", title: "Slow breathing", text: "Breathe in for 4 counts and out for 6. Repeat 5 times." },
    wrists:    { icon: "✋", title: "Wrists and hands", text: "Stretch your wrists, then open and close your hands 10 times." },
    ankles:    { icon: "🦵", title: "Ankle circles", text: "Lift one foot and circle the ankle 10 times, then switch." },
    twist:     { icon: "🔄", title: "Seated twist", text: "Sit tall and gently twist to each side for 10 seconds." },
    recharge:  { icon: "🍎", title: "Recharge", text: "Have a healthy snack or get some fresh air." }
  });

  // Two variants per routine, so breaks do not repeat every time.
  const ROUTINES = Object.freeze({
    desk:   [["stand", "shoulders", "reach", "eyes"], ["stand", "neck", "calves", "eyes"]],
    room:   [["stand", "reach", "room", "eyes"], ["stand", "room", "calves", "shoulders"]],
    walk:   [["stand", "walk", "water", "eyes"], ["stand", "stairs", "water", "shoulders"]],
    seated: [["shoulders", "neck", "wrists", "ankles", "eyes"], ["twist", "shoulders", "ankles", "eyes"]],
    long:   [["stand", "walk", "water", "recharge", "reach", "eyes"]]
  });

  const ROUTINE_TEXT = Object.freeze({
    desk: "Stand up and stretch quietly at your desk.",
    room: "Stand up, stretch gently, and walk around the room.",
    walk: "Take a short walk and refill your water.",
    seated: "Seated-friendly moves you can do at your desk.",
    long: "You have studied for about 2 hours. Time for a longer moving break."
  });

  const LONG_BREAK_AFTER_MIN = 100; // about every 2 hours of focus

  function normaliseMoves(moves) {
    const value = String(moves || "walk").trim().toLowerCase();
    if (value === "walk" || value === "desk" || value === "seated") return value;
    throw new TypeError('moves must be "walk", "desk", or "seated".');
  }

  // Splits the break into equal steps (in seconds).
  function buildSteps(stepIds, minutes) {
    const totalSeconds = Math.round(minutes * 60);
    const each = Math.floor(totalSeconds / stepIds.length);
    return stepIds.map((id, index) => ({
      ...STEP[id],
      id,
      seconds: index === stepIds.length - 1 ? totalSeconds - each * (stepIds.length - 1) : each
    }));
  }

  /*
    Adaptive break (v2). Context:
      place, deadline              - same as v1
      moves                        - "walk" | "desk" | "seated"
      minutesSinceLongBreak        - focus minutes since the last long break
      hour                         - current hour, 0-23
      overwhelmStart               - 1-5
      lastMoved                    - answer after the previous break (or null)
      breakNumber                  - 1, 2, 3 ... (used to rotate activities)
    The v1 rule (place + deadline) still decides the normal break length.
  */
  function getAdaptiveBreak(context) {
    const ctx = context || {};
    const place = normalisePlace(ctx.place);
    const close = isDeadlineClose(ctx.deadline);
    const moves = normaliseMoves(ctx.moves);
    const hour = Number.isInteger(ctx.hour) ? ctx.hour : 12;
    const breakNumber = Math.max(1, Number(ctx.breakNumber) || 1);
    const base = getBreakSuggestion(place, ctx.deadline);

    const longBreak = Number(ctx.minutesSinceLongBreak) >= LONG_BREAK_AFTER_MIN;
    const lateNight = hour >= 23 || hour < 5;
    const stressed = Number(ctx.overwhelmStart) >= 4;
    const canWalk = moves === "walk";

    // Which kind of routine? (Boolean rules)
    let routine;
    if (moves === "seated") routine = "seated";
    else if (longBreak && canWalk) routine = "long";
    else if (moves === "desk") routine = "desk";
    else if (place === "library" && close) routine = "desk";
    else if (place === "dorm" && close) routine = "room";
    else routine = "walk";

    let minutes = base.minutes;
    if (longBreak) minutes = close ? Math.max(minutes, 8) : Math.max(minutes, 12);

    const variants = ROUTINES[routine];
    let stepIds = variants[(breakNumber - 1) % variants.length].slice();

    // Late at night: no stairs, keep it quiet.
    if (lateNight) stepIds = stepIds.map(id => (id === "stairs" ? "walk" : id));
    // High overwhelm at the start: add a calming step before the last one.
    if (stressed && !stepIds.includes("breathe")) stepIds.splice(stepIds.length - 1, 0, "breathe");

    const notes = [];
    if (longBreak) notes.push("Longer break: you have focused for about 2 hours.");
    if (lateNight) notes.push("It's late. Consider planning a stopping time so you can sleep.");
    if (ctx.lastMoved === "seated" && moves !== "seated") {
      notes.push("Last break you stayed seated. Even one minute of standing helps.");
    }

    // Keep the exact v1 sentence when v1 would have given the same routine.
    const usesV1Text = !longBreak && moves === "walk";

    return {
      kind: longBreak ? "long" : "normal",
      routine,
      minutes,
      text: usesV1Text ? base.text : ROUTINE_TEXT[routine],
      notes,
      steps: buildSteps(stepIds, minutes),
      resetsLongBreak: longBreak
    };
  }

  // Offered after "Not now": a 1-minute break that is easy to say yes to.
  function getMicroBreak(moves) {
    const seatedOnly = normaliseMoves(moves) === "seated";
    const stepIds = seatedOnly ? ["shoulders", "neck"] : ["stand", "reach"];
    return {
      kind: "micro",
      routine: seatedOnly ? "seated" : "desk",
      minutes: 1,
      text: "A 1-minute micro-break.",
      notes: [],
      steps: buildSteps(stepIds, 1),
      resetsLongBreak: false
    };
  }

  // One sentence for the "Your break experiment" screen (Boolean rules).
  function getInsight(session) {
    const s = getBreakStats(session || {});
    const m = s.averageFocusMoving;
    const st = s.averageFocusSeated;

    if (s.breaksPrompted === 0) {
      return "You ended before your first break. Try a longer session to see how breaks affect your focus.";
    }
    if (s.breaksTaken === 0) {
      return "You skipped every break this time. The 1-minute micro-break is an easy way to start.";
    }
    if (m !== null && st !== null) {
      if (m > st) return "Your focus was higher after moving breaks (" + m + " vs " + st + ").";
      if (m < st) return "This time your focus was higher after seated breaks (" + st + " vs " + m + "). One session is a small sample, so try again.";
      return "Your focus was the same after moving and seated breaks (" + m + ").";
    }
    if (m !== null && s.seatedBreaks === 0) {
      return "Every break you rated was an active break. Your average focus afterwards: " + m + " out of 5.";
    }
    if (st !== null && s.movingBreaks === 0) {
      return "You stayed seated in your breaks. Next time, try standing for just one minute and compare your focus.";
    }
    return "Keep using moving breaks to see what helps your focus.";
  }

  /*
    Camera check (beta). The pose model returns 33 body landmarks with
    x and y between 0 and 1 (y = 0 is the TOP of the picture).
    Landmark numbers: 0 nose, 11/12 shoulders, 15/16 wrists.
    "Arms up" = both wrists are visible AND both are higher than the nose
    (or, if the nose is not visible, higher than both shoulders).
  */
  const LANDMARK = Object.freeze({
    nose: 0, leftEar: 7, rightEar: 8, leftShoulder: 11, rightShoulder: 12, leftWrist: 15, rightWrist: 16,
    leftHip: 23, rightHip: 24, leftKnee: 25, rightKnee: 26, leftAnkle: 27, rightAnkle: 28
  });

  function isVisible(point) {
    return Boolean(point) &&
      Number.isFinite(point.y) &&
      (point.visibility === undefined || point.visibility >= 0.5);
  }

  function isArmsUp(landmarks) {
    if (!Array.isArray(landmarks)) return false;
    const leftWrist = landmarks[LANDMARK.leftWrist];
    const rightWrist = landmarks[LANDMARK.rightWrist];
    if (!isVisible(leftWrist) || !isVisible(rightWrist)) return false;

    const nose = landmarks[LANDMARK.nose];
    let line;
    if (isVisible(nose)) {
      line = nose.y;
    } else {
      const ls = landmarks[LANDMARK.leftShoulder];
      const rs = landmarks[LANDMARK.rightShoulder];
      if (!isVisible(ls) || !isVisible(rs)) return false;
      line = Math.min(ls.y, rs.y);
    }
    return leftWrist.y < line && rightWrist.y < line;
  }

  /*
    "Standing" = hips and knees are visible AND the knees are clearly
    BELOW the hips. When you sit, your thighs are flat, so knees and hips
    are at almost the same height in the picture.
  */
  function isStanding(landmarks) {
    if (!Array.isArray(landmarks)) return false;
    const points = ["leftShoulder", "rightShoulder", "leftHip", "rightHip", "leftKnee", "rightKnee"]
      .map(name => landmarks[LANDMARK[name]]);
    if (!points.every(isVisible)) return false;
    const [ls, rs, lh, rh, lk, rk] = points;
    const shoulderY = (ls.y + rs.y) / 2;
    const hipY = (lh.y + rh.y) / 2;
    const kneeY = (lk.y + rk.y) / 2;
    const torso = hipY - shoulderY;
    if (torso <= 0) return false;
    return kneeY - hipY > 0.5 * torso;
  }

  /*
    Measurements used by the camera checks. Each one turns the body
    points into ONE number, so app.js can compare it over time.
    They return null when the needed points are not visible.
  */
  function point(landmarks, name) {
    const p = Array.isArray(landmarks) ? landmarks[LANDMARK[name]] : null;
    return isVisible(p) ? p : null;
  }

  // Average height of the two shoulders (smaller = higher in the picture)
  function shoulderHeight(landmarks) {
    const ls = point(landmarks, "leftShoulder");
    const rs = point(landmarks, "rightShoulder");
    return ls && rs ? (ls.y + rs.y) / 2 : null;
  }

  // Distance between the shoulders (smaller when the body is turned)
  function shoulderWidth(landmarks) {
    const ls = point(landmarks, "leftShoulder");
    const rs = point(landmarks, "rightShoulder");
    return ls && rs ? Math.hypot(ls.x - rs.x, ls.y - rs.y) : null;
  }

  // Head tilt: how much higher one ear is than the other.
  // Positive = tilted one way, negative = the other way, about 0 = straight.
  function headTilt(landmarks) {
    const le = point(landmarks, "leftEar");
    const re = point(landmarks, "rightEar");
    if (!le || !re) return null;
    const dx = Math.abs(le.x - re.x);
    return dx < 0.01 ? null : (le.y - re.y) / dx;
  }

  // Head turn: how far the nose is from the middle of the two ears.
  // About 0 = facing the camera; bigger = looking to the side.
  function headTurn(landmarks) {
    const nose = point(landmarks, "nose");
    const le = point(landmarks, "leftEar");
    const re = point(landmarks, "rightEar");
    if (!nose) return null;
    if (!le || !re) return 1;                // one ear hidden = head turned a lot
    const width = Math.abs(le.x - re.x);
    return width < 0.01 ? 1 : Math.abs(nose.x - (le.x + re.x) / 2) / width;
  }

  // Shrug: gap between the nose and the shoulders, divided by shoulder width.
  // It gets SMALLER when the shoulders are raised.
  function shrugGap(landmarks) {
    const nose = point(landmarks, "nose");
    const height = shoulderHeight(landmarks);
    const width = shoulderWidth(landmarks);
    return nose && height !== null && width ? (height - nose.y) / width : null;
  }

  // How far a set of body points moved between two frames (average)
  function movement(previous, current, names) {
    if (!previous || !current) return null;
    let total = 0;
    let count = 0;
    names.forEach(name => {
      const a = point(previous, name);
      const b = point(current, name);
      if (a && b) {
        total += Math.hypot(a.x - b.x, a.y - b.y);
        count += 1;
      }
    });
    return count === 0 ? null : total / count;
  }

  /*
    Which camera check fits each break step?
      armsUp    - both hands above the head (Reach up)
      standing  - standing up (Stand up, Calf raises)
      away      - left the desk (Walk, Stairs, Water, Room, Recharge)
      tilt      - head tilted to one side, then the other (Neck stretch)
      shrug     - shoulders lifted and lowered 3 times (Shoulder rolls)
      twist     - body turned and back 2 times (Seated twist)
      lookAway  - head turned away from the screen (Eye rest)
      still     - sitting still and calm for a few seconds (Slow breathing)
      hands     - wrists and hands moving (Wrists and hands)
      feet      - ankles in view and moving (Ankle circles)
  */
  const CAMERA_CHECKS = Object.freeze({
    reach: "armsUp",
    stand: "standing",
    calves: "standing",
    walk: "away",
    room: "away",
    stairs: "away",
    water: "away",
    recharge: "away",
    neck: "tilt",
    shoulders: "shrug",
    twist: "twist",
    eyes: "lookAway",
    breathe: "still",
    wrists: "hands",
    ankles: "feet"
  });

  const CAMERA_GOALS = Object.freeze({
    armsUp: "🙌 Raise both arms above your head",
    standing: "🧍 Stand up (step back so your body is in view)",
    away: "🚶 Walk away from your desk for a moment",
    tilt: "😌 Tilt your head to one side, then the other",
    shrug: "🙆 Lift your shoulders up to your ears and down, 3 times",
    twist: "🔄 Turn your upper body to the side and back, 2 times",
    lookAway: "👀 Turn your head and look far away from the screen",
    still: "🌬️ Sit still and breathe slowly",
    hands: "✋ Move and stretch your hands in front of the camera",
    feet: "🦵 Point the camera at your feet and circle your ankles"
  });

  function getCameraCheck(stepId) {
    const type = CAMERA_CHECKS[stepId] || null;
    return {
      type,
      goal: type ? CAMERA_GOALS[type] : "No camera check for this step. Just follow the card."
    };
  }

  function v2SummaryLines(session) {
    const lines = [];
    if (Number.isInteger(session.blocksDone)) {
      lines.push(`Focus blocks completed: ${session.blocksDone}.`);
    }
    if (Number.isFinite(session.focusMinutesDone)) {
      lines.push(`Total focus time: ${Math.round(session.focusMinutesDone)} minutes.`);
    }
    if (Number(session.goalMinutes) > 0) {
      lines.push(`Session plan: ${Number(session.goalMinutes) / 60} hours.`);
    }
    if (session.moves) {
      try { lines.push(`Moves: ${MOVES_LABELS[normaliseMoves(session.moves)]}.`); } catch (e) { /* ignore */ }
    }
    if (Number.isInteger(session.pauses)) {
      lines.push(`Pauses: ${session.pauses}.`);
    }
    if (session.camera === true) {
      lines.push(`Camera-checked breaks: ${getBreakStats(session).cameraChecked}.`);
    }
    return lines;
  }

  return Object.freeze({
    getBreakSuggestion,
    getEndResults,
    buildSummary,
    getBreakStats,
    isDeadlineClose,
    CITYU_SERVICES,
    SAFETY_BOX_TEXT,
    DISCLAIMER,
    FORM_URL,
    // v2
    getPlan,
    validateFocusMinutes,
    getAdaptiveBreak,
    getMicroBreak,
    getInsight,
    PILOT_RESULTS,
    MOVES_LABELS,
    PLACE_LABELS,
    DEADLINE_LABELS,
    FOCUS_MIN_LIMITS,
    isArmsUp,
    isStanding,
    getCameraCheck,
    shoulderHeight,
    shoulderWidth,
    headTilt,
    headTurn,
    shrugGap,
    movement
  });
});