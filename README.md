# StudyBreak

**Longer sessions, not longer sitting.**

StudyBreak is a small website that helps CityUHK students take real, *moving* breaks during long study sessions, and points them to campus support they may not know about. It is our group project for **CS1102** at City University of Hong Kong and addresses **SDG 3: Good Health and Well-being**.

Live site: `https://reynarenatan.github.io/studybreak/`

## How it works

1. **Plan** your session: total study time (1–5 hours or no limit), focus block length (25 / 45 / 60 min or custom 10–90 min), where you are, your next deadline, and what moves you can do.
2. **Focus** with a progress-ring timer. You can pause and resume.
3. When the block ends, StudyBreak suggests a **moving break** that fits your situation and guides you through it step by step.
4. After each break it asks: **"Did you move?"** and **"How focused do you feel now?"**
5. At the end, **"Your break experiment"** shows your breaks, your focus after active vs seated breaks, your mood and overwhelm before → after, tips, and matching CityUHK services.

## Version 1 → version 2

Version 1 was tested in a pilot with 13 CityU students. Version 2 was built from the pilot data and tester comments. **Version 2 has not been tested in a pilot yet.**

| Evidence from the pilot | v2 change |
|---|---|
| Comments: "maximum study time 4–5 hours", "longer study time"; the app already repeated blocks, but testers did not notice | Session planner (1–5 h or no limit), "Focus block 2 of 5" and a session progress bar |
| Comments: "input our own focus length", "more variation of time"; 10/13 said the length was about right | Presets kept, plus a custom length from 10 to 90 min |
| Comment: "be able to pause the time" | Pause / Resume |
| Comment: "adapt to different situations"; break suggestions rated 3.69/5; 7 of 18 breaks taken were seated | Adaptive guided breaks: step-by-step cards that adapt to place, deadline, moves you can do, time of day and session length; a longer break about every 2 hours |
| 9 of 27 break prompts were declined | "Just 1 minute" micro-break option |
| Session summary often showed "N/A" | "Your break experiment" results screen |
| 12/13 testers did not know at least one CityU service | CityU Support panel, available at any time, with tap-to-call |
| Team walkthrough: the beep was easy to miss | Three louder beeps + vibration, optional "Keep screen on" |
| "Did you move?" was self-reported only (a limitation of the pilot and of Luo et al.) | Optional camera check (beta): a pre-trained pose model stays on during the break, draws the body points it finds as a stick figure, and checks every break step (arms up, standing, walking away, head tilt, shoulder shrugs, twist, looking away, sitting still, hand and ankle movement), on the device |
| Breaks need the student to keep looking at the screen | Optional voice guide that reads each step aloud (Web Speech API, built into the browser) |

## Files

| File | What it does |
|---|---|
| `index.html` | The screens and forms |
| `style.css` | Design (sage-green theme, dark mode, reduced-motion support) |
| `logic.js` | Rules and data only: break suggestions, adaptive breaks, tips, CityU services, summary |
| `app.js` | Screens, timers and buttons; calls the functions in `logic.js` |
| `tests.html`, `tests.js` | Automated checks for every rule in `logic.js` |

`logic.js` must be loaded before `app.js`.

## Testing

- **Test mode:** open the site with `?test` at the end of the link (for example `…/studybreak/?test`). One minute then lasts 5 seconds, so the whole flow can be tested or screen-recorded quickly.
- **Rule checks:** open `tests.html`, or run `node tests.js`. Each check runs a rule with sample answers and compares the result with what we expect.

## Privacy

No names, student IDs, emails or free-text answers are collected. Nothing is sent to a server, and answers disappear when the page is closed. The optional Google feedback form is separate. The camera check is off by default; when it is used, the picture is analysed on the device and the camera turns off when the check is done or the break ends.

## Credits

- Luo, Y., Lee, B., Wohn, D. Y., Rebar, A. L., Conroy, D. E., & Choe, E. K. (2018). *Time for Break: Understanding Information Workers' Sedentary Behavior Through a Break Prompting System.* CHI 2018. StudyBreak borrows three design choices from this paper: students set their own focus length, prompts suggest a moving break that can be accepted or declined, and the wording stays neutral.
- CityUHK service details come from official CityUHK pages.
- Camera check (beta) uses Google's MediaPipe Pose Landmarker (`@mediapipe/tasks-vision`, pose_landmarker_lite model). It runs in the browser; camera frames are not recorded or uploaded. The library is only downloaded when a student turns on the camera check.

## Team

Reyna Renatan (Group Leader & Coder A), Frederick Suhardi (Coder B), Alvin James Muthu Mudalige (Report Lead), Rhea Patricia Kowara (Content & Testing), Yuling Gao (Video Lead).

## Use of generative AI

[Fill in to match the report's GenAI declaration. Example: Version 2 code (`app.js`, `index.html`, `style.css`, the v2 functions in `logic.js` and the tests) was written with help from Claude (Anthropic) and reviewed and tested by our group.]
