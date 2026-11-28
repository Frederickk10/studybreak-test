/*
  StudyBreak — automated checks for logic.js
  Run in a browser: open tests.html
  Run in Node.js:  node tests.js
*/
(function () {
  const L = typeof module === "object" && module.exports
    ? require("./logic.js")
    : window.StudyBreakLogic;

  const results = [];
  function check(name, fn) {
    try {
      fn();
      results.push({ name, ok: true });
    } catch (error) {
      results.push({ name, ok: false, error: error.message });
    }
  }
  function equal(actual, expected) {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw new Error("expected " + JSON.stringify(expected) + " but got " + JSON.stringify(actual));
    }
  }
  function throws(fn) {
    let threw = false;
    try { fn(); } catch (e) { threw = true; }
    if (!threw) throw new Error("expected an error");
  }
  function baseSession(extra) {
    return Object.assign({
      focusMin: 45, place: "library", deadline: "today",
      moodStart: 3, overwhelmStart: 3, moodEnd: 4, overwhelmEnd: 2,
      shortSleep: false, breaks: []
    }, extra || {});
  }
  const ids = (r) => r.tips.map((t) => t.id);

  // ---- v1 break rules (place AND deadline) ----
  check("v1: library + close deadline -> 3 min", () => equal(L.getBreakSuggestion("library", "today").minutes, 3));
  check("v1: library + no close deadline -> 5 min", () => equal(L.getBreakSuggestion("library", "week").minutes, 5));
  check("v1: dorm + close deadline -> 3 min", () => equal(L.getBreakSuggestion("dorm", "3days").minutes, 3));
  check("v1: dorm + no close deadline -> 10 min", () => equal(L.getBreakSuggestion("dorm", "none").minutes, 10));
  check("v1: other place -> 5 min", () => equal(L.getBreakSuggestion("other", "today").minutes, 5));
  check("v1: unknown place is rejected", () => throws(() => L.getBreakSuggestion("beach", "today")));

  // ---- v1 tip rules (AND / OR / NOT) ----
  check("Overwhelmed (4 or 5 at end) -> counselling tip", () =>
    equal(ids(L.getEndResults(baseSession({ overwhelmEnd: 4 }))).includes("overwhelmed"), true));
  check("Short sleep AND close deadline -> sleep tip", () =>
    equal(ids(L.getEndResults(baseSession({ shortSleep: true }))).includes("shortSleepAndDeadline"), true));
  check("Short sleep but NOT close deadline -> no sleep tip", () =>
    equal(ids(L.getEndResults(baseSession({ shortSleep: true, deadline: "none" }))).includes("shortSleepAndDeadline"), false));
  check("Close deadline AND NOT overwhelmed -> TourHeart+ tip", () =>
    equal(ids(L.getEndResults(baseSession())).includes("deadlineNotOverwhelmed"), true));
  check("None of the checks -> good session", () =>
    equal(ids(L.getEndResults(baseSession({ deadline: "none" }))), ["goodSession"]));
  check("Overwhelm 5 -> support box", () =>
    equal(L.getEndResults(baseSession({ overwhelmStart: 5 })).showSupportBox, true));

  // ---- v2: skipped vs seated are different ----
  const skipped = [{ prompted: true, taken: false }, { prompted: true, taken: false }];
  const seated = [{ prompted: true, taken: true, moved: "seated", focus: 3 }];
  check("v2: all breaks skipped -> skipped tip, not seated tip", () => {
    const r = ids(L.getEndResults(baseSession({ breaks: skipped, deadline: "none" })));
    equal([r.includes("allBreaksSkipped"), r.includes("stayedSeated")], [true, false]);
  });
  check("v2: mostly seated breaks -> seated tip + fitness room", () => {
    const r = L.getEndResults(baseSession({ breaks: seated, deadline: "none" }));
    equal([ids(r).includes("stayedSeated"), r.services.some((s) => s.id === "fitnessRoom")], [true, true]);
  });

  // ---- v2: stats ----
  check("v2: seatedStretch counts as an active break", () =>
    equal(L.getBreakStats({ breaks: [{ prompted: true, taken: true, moved: "seatedStretch", focus: 4 }] }).movingBreaks, 1));
  check("v2: averages for moving vs seated", () => {
    const s = L.getBreakStats({ breaks: [
      { prompted: true, taken: true, moved: "walk", focus: 4 },
      { prompted: true, taken: true, moved: "stand", focus: 5 },
      { prompted: true, taken: true, moved: "seated", focus: 3 }
    ] });
    equal([s.averageFocusMoving, s.averageFocusSeated], [4.5, 3]);
  });

  // ---- v2: planner ----
  check("v2: 4 h with 45-min blocks -> 5 blocks", () => equal(L.getPlan(240, 45).plannedBlocks, 5));
  check("v2: no limit -> no planned blocks", () => equal(L.getPlan(0, 45).plannedBlocks, null));
  check("v2: custom 90 min is allowed", () => equal(L.validateFocusMinutes(90), 90));
  check("v2: custom 120 min is rejected", () => throws(() => L.validateFocusMinutes(120)));
  check("v2: custom 5 min is rejected", () => throws(() => L.validateFocusMinutes(5)));

  // ---- v2: adaptive breaks ----
  const ctx = (extra) => Object.assign({
    place: "dorm", deadline: "none", moves: "walk", minutesSinceLongBreak: 45,
    hour: 15, overwhelmStart: 2, lastMoved: null, breakNumber: 1
  }, extra || {});
  check("v2: walking allowed -> same length and text as v1", () => {
    const b = L.getAdaptiveBreak(ctx());
    equal([b.minutes, b.text], [10, L.getBreakSuggestion("dorm", "none").text]);
  });
  check("v2: seated only -> seated routine", () => equal(L.getAdaptiveBreak(ctx({ moves: "seated" })).routine, "seated"));
  check("v2: stand at desk -> desk routine", () => equal(L.getAdaptiveBreak(ctx({ moves: "desk" })).routine, "desk"));
  check("v2: about 2 hours of focus -> long break of 12 min", () => {
    const b = L.getAdaptiveBreak(ctx({ minutesSinceLongBreak: 120 }));
    equal([b.kind, b.minutes], ["long", 12]);
  });
  check("v2: long break near a deadline -> 8 min", () =>
    equal(L.getAdaptiveBreak(ctx({ minutesSinceLongBreak: 120, deadline: "today" })).minutes, 8));
  check("v2: late at night -> no stairs + stopping-time note", () => {
    const b = L.getAdaptiveBreak(ctx({ hour: 23, breakNumber: 2, place: "library" }));
    equal([b.steps.some((s) => s.id === "stairs"), b.notes.some((n) => n.includes("late"))], [false, true]);
  });
  check("v2: high overwhelm -> breathing step", () =>
    equal(L.getAdaptiveBreak(ctx({ overwhelmStart: 4 })).steps.some((s) => s.id === "breathe"), true));
  check("v2: activities change between breaks", () =>
    equal(L.getAdaptiveBreak(ctx({ breakNumber: 1 })).steps[1].id !== L.getAdaptiveBreak(ctx({ breakNumber: 2 })).steps[1].id, true));
  check("v2: step lengths add up to the break length", () => {
    const b = L.getAdaptiveBreak(ctx());
    equal(b.steps.reduce((sum, s) => sum + s.seconds, 0), b.minutes * 60);
  });
  check("v2: micro-break is 1 minute", () => equal(L.getMicroBreak("walk").minutes, 1));

  // ---- v2: insight sentence ----
  check("v2: insight when moving focus is higher", () =>
    equal(L.getInsight({ breaks: [
      { prompted: true, taken: true, moved: "walk", focus: 4 },
      { prompted: true, taken: true, moved: "seated", focus: 3 }
    ] }).startsWith("Your focus was higher after moving breaks"), true));
  check("v2: insight when every break was skipped", () =>
    equal(L.getInsight({ breaks: skipped }).includes("skipped every break"), true));

  // ---- v2: camera check (beta) ----
  function pose(noseY, leftWristY, rightWristY, wristVisibility) {
    const points = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.9 }));
    points[0] = { x: 0.5, y: noseY, visibility: 0.9 };
    points[11] = { x: 0.4, y: 0.6, visibility: 0.9 };
    points[12] = { x: 0.6, y: 0.6, visibility: 0.9 };
    points[15] = { x: 0.3, y: leftWristY, visibility: wristVisibility };
    points[16] = { x: 0.7, y: rightWristY, visibility: wristVisibility };
    return points;
  }
  check("camera: both wrists above the nose -> arms up", () => equal(L.isArmsUp(pose(0.3, 0.1, 0.12, 0.9)), true));
  check("camera: one wrist down -> not arms up", () => equal(L.isArmsUp(pose(0.3, 0.1, 0.8, 0.9)), false));
  check("camera: wrists not visible -> not arms up", () => equal(L.isArmsUp(pose(0.3, 0.1, 0.1, 0.2)), false));
  check("camera: no person found -> not arms up", () => equal(L.isArmsUp(undefined), false));
  function body(kneeY) {
    const points = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.9 }));
    points[11] = { x: 0.4, y: 0.30, visibility: 0.9 };
    points[12] = { x: 0.6, y: 0.30, visibility: 0.9 };
    points[23] = { x: 0.45, y: 0.55, visibility: 0.9 };
    points[24] = { x: 0.55, y: 0.55, visibility: 0.9 };
    points[25] = { x: 0.45, y: kneeY, visibility: 0.9 };
    points[26] = { x: 0.55, y: kneeY, visibility: 0.9 };
    return points;
  }
  check("camera: knees well below hips -> standing", () => equal(L.isStanding(body(0.80)), true));
  check("camera: knees level with hips -> sitting", () => equal(L.isStanding(body(0.58)), false));
  check("camera: legs not in view -> not standing", () => {
    const b = body(0.80); b[25].visibility = 0.1;
    equal(L.isStanding(b), false);
  });
  check("camera: every break step has a camera check", () => {
    const ids = ["stand", "shoulders", "reach", "neck", "eyes", "water", "walk", "stairs", "room", "calves", "breathe", "wrists", "ankles", "twist", "recharge"];
    equal(ids.filter((id) => L.getCameraCheck(id).type === null), []);
  });
  function face(leftEarY, rightEarY, noseX) {
    const points = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.9 }));
    points[0] = { x: noseX, y: 0.30, visibility: 0.9 };
    points[7] = { x: 0.40, y: leftEarY, visibility: 0.9 };
    points[8] = { x: 0.60, y: rightEarY, visibility: 0.9 };
    points[11] = { x: 0.35, y: 0.55, visibility: 0.9 };
    points[12] = { x: 0.65, y: 0.55, visibility: 0.9 };
    return points;
  }
  check("camera: straight head -> tilt about 0", () => equal(Math.abs(L.headTilt(face(0.3, 0.3, 0.5))) < 0.05, true));
  check("camera: tilted head -> clear tilt", () => equal(Math.abs(L.headTilt(face(0.25, 0.36, 0.5))) > 0.3, true));
  check("camera: nose to the side -> head turned", () => equal(L.headTurn(face(0.3, 0.3, 0.62)) > 0.35, true));
  check("camera: shoulders lifted -> smaller shrug gap", () => {
    const relaxed = face(0.3, 0.3, 0.5);
    const lifted = face(0.3, 0.3, 0.5); lifted[11].y = 0.45; lifted[12].y = 0.45;
    equal(L.shrugGap(lifted) < L.shrugGap(relaxed), true);
  });
  check("camera: movement between frames is measured", () => {
    const a = face(0.3, 0.3, 0.5); const b = face(0.3, 0.3, 0.5); b[0] = { x: 0.6, y: 0.3, visibility: 0.9 };
    equal(L.movement(a, b, ["nose"]) > 0.09, true);
  });
  check("camera: camera-checked breaks are counted", () =>
    equal(L.getBreakStats({ breaks: [{ prompted: true, taken: true, moved: "stand", focus: 4, cameraChecked: true }] }).cameraChecked, 1));

  // ---- Output ----
  const passed = results.filter((r) => r.ok).length;
  if (typeof document !== "undefined") {
    const list = document.getElementById("results");
    results.forEach((r) => {
      const li = document.createElement("li");
      li.textContent = (r.ok ? "✅ " : "❌ ") + r.name + (r.ok ? "" : " — " + r.error);
      list.appendChild(li);
    });
    document.getElementById("total").textContent = passed + " of " + results.length + " checks passed";
  } else {
    results.forEach((r) => console.log((r.ok ? "PASS " : "FAIL ") + r.name + (r.ok ? "" : " — " + r.error)));
    console.log(passed + " of " + results.length + " checks passed");
    if (passed !== results.length) process.exitCode = 1;
  }
})();
