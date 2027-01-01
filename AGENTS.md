# Brick Studio development

Generally choose efficient, pragmatic approaches over bombproof, overengineered ones.

Prioritise a clear classroom workflow, reliable core models and offline operation. Check the editor, language switching and guide layout on desktop, tablet and phone. Keep English, Norwegian Bokmål, Russian and German in sync.

- Build with the pinned library and model sources. Never edit staged copies. Rebuild guide data from the [LDraw and JSON sources](https://github.com/aacchhee/ev3-models/blob/main/STEP-PLANS.md). Keep step IDs stable when the displayed numbers change. Follow the model repository's AGENTS.md for admission and release decisions.
- Keep the main catalogue for complete guides with working APIs and the existing API entries that people build from the original guide. Exclude proprietary robots and drafts from cards, filters and search. One footer link leads to source links and a distinct work-in-progress list. Reports must reference main/robots/<id>, never a temporary branch.
- Follow the [guide rules](https://github.com/aacchhee/ev3-models/blob/main/BUILDING-GUIDE-RULES.md) for each version. Show and open the best version matching all filters, green before yellow before red before white. Show each option’s own symbol, colour and translated label in Versions. Ask for a report in every guide, at the last building step. Keep explicit choices and deep links, wiring and reports tied to that version. Test a mixed family in all four languages.
- Keep set filters and the **Base set** or **Base sets** section consistent with [the set and reader rules](https://github.com/aacchhee/ev3-models/blob/main/BUILDING-GUIDE-RULES.md#3-sets-and-parts). Count a second EV3 brick as another set, including a controller. A few loose parts mean one set plus named extras. Group required parts, options and sources separately with neutral wording. Check every affected version in all four languages. Make preparation part numbers open an offline picture card. Use clickable numbers only in the text, including extra motors and sensors. Keep pictures on the card. Give every identifiable optional part a card, including each optional device in the suggested ports for that version. Under **Found in** list all matching standard sets (Core 45544, Home 31313, Expansion 45560). Check alternate design numbers and preserve the builder’s place.
- Ask about actual wiring at the start of model setup. Use named physical assignments passed as parameters. Detect duplicates. Keep optional accessories unassigned until the builder selects them, including after applying a preset or reading the brick. Keep physical connections separate from simulated values. Show last-read types in the virtual brick panel. Never deduce left and right from identical motors or silently edit student code.
- Read ports without driving motors. Check actual hardware afresh before Run, including cached programs. On a mismatch stop before transfer, name the port and offer reconnecting or editing the code. Retain on-brick checks and keep simulation available offline.
- Push to main only after reviewing the website changes. Each push to main publishes the site after the short check below. Keep the old repositories separate. Keep private reports, development conversations and restricted material out of public files and history. Use Andrey Chesnokov <aacchhee@gmail.com> without co-author trailers.

## Checks and publishing

A finished small feature should be online within 30 minutes. Only the short check stands between a branch and the website.

- **Short**, on every push, 5 minutes. The site builds, the Python tests pass, the editor starts and simulates, and a third of the guides open and page through. Each publication opens every guide.
- **Medium**, in the night before Tuesday and Friday in Norway, and by hand after a larger change to the editor, the library or the compiler. It tests the editor, the website and a third of the guides.
- **Large**, in the night before the 3rd and the 17th, and by hand when it helps: **website** with every guide and the report form, **languages** with every screen of the apps in all four, and **apps** with failing starts, updates and every guide picture offline.
- Medium and large tests hold back nothing. They skip a night when nothing changed, and a failure opens one issue. By hand, open [Brick Studio website and Python tests](https://github.com/aacchhee/brickstudio/actions/workflows/classroom.yml) and choose **Run workflow**, or use `gh workflow run classroom.yml --ref BRANCH -f tests=languages`.
- If a publication went wrong, run [Put the previous website version back](https://github.com/aacchhee/brickstudio/actions/workflows/previous.yml). It takes about 3 minutes. Then repair or undo the fault on main.
- The app workflow tests what belongs to the apps: that both packages start, update, keep a lesson and talk to the brick. Do not add website or guide tests there. Fewer runs matter more than short runs. Keep time limits generous, compare with values read from the build and not with fixed sizes or counts, and let one run show every failure. `studio/run-tests.cjs` tries a failed test once more.
- After a failed test repair the fault and run that one test again, on your own computer or in the cloud workspace. Do not start the whole set again.
- Tests must not depend on the state of one robot, such as its mark or its number of steps. Read such values from the staged guides, so that a robot update does not break them.
- Minor errors do not hold back or restart an update. Put them on the list of small points and repair them together in one sweep.
- Only a serious fault holds a robot back, one that makes a child build something wrong, get stuck or be unsafe. It holds back that one robot, not the others in the same update.
- One publication at a time. Fetch main right before pushing and look at the live page on a computer and a phone afterwards.

## Editor and releases

Keep the primary controls in one row, with zoom, connection and battery status and mint-green Run on robot first. Explain block errors in terms of blocks. Hide generated wrapper lines. Use ordinary Python conditions, loops and sensor values in student examples. Keep simulation available and report unsupported commands clearly. Preserve the current conversion warning until the approved editor transition.

Check the built reader against the intended model revision, on phone and desktop, including chapter overflow and direct version links. Preview visible redesigns before deployment. Keep zoom on the navigation row on phones and tablets. Allow long titles to wrap beside the status symbol. Keep the static **Ports** row on Build only. It starts collapsed on every earlier step, including cabling, and opens automatically on the final step or final manual page. Allow manual toggling and preserve it across language changes on the same step. Map ports and read the EV3 only in the coding workspace, independently of guide navigation. Keep the diagram, linked credits, external video links, model files and feedback below the guide. Never embed a player or preload videos. Run native builds on request and leave release tags to the owner. Do not ship the EV3 firmware source.

## Licences

Use AGPL-3.0-or-later for original app code. Keep the deployed source link pinned to the served revision. Retain GPL-3.0-or-later notices for the library and driver. Our original robot drawings use CC BY-SA 4.0. Keep source-specific licences on adaptations.

## Briefs for long assignments

Save the full text of a long assignment as `checkpoints/<task>/BRIEF.md` in the project's private GitHub repository. Start the work with a short prompt that names the repository and the brief. Read the brief in full first, keep `PROGRESS.md` beside it and resume from both. To change a running assignment, change the brief. Independent reviewers get a neutral brief of their own.

## Regular GitHub checkpoints

Every worker must push a recoverable checkpoint for each substantial task. Start with the base revision and scope. Push the first useful changes immediately, then at each milestone and **at least every 10 minutes while unsaved work accumulates**, whichever comes first. Push before long builds, renders, reviews, waits or handoffs and as soon as costly results arrive. Skip empty commits. Never wait for a shutdown request.

Save unfinished work in the project’s private GitHub repository. Include the base SHA, local commits or a complete patch, new files, essential inputs and findings, test status and the exact next action. Exclude secrets, caches and restricted sources. Use a separate path per task and worker. Verify that GitHub has the commit and that the files can be restored. The coordinator checks every active workspace. If a push fails, keep the local copy, report the gap and retry promptly without force-pushing. A checkpoint never authorises publication or deployment.

## Shutdown and resumption

On **shutdown soon** or **shutdown now**, immediately save and push work from every assigned cloud workspace and worktree to the project’s private GitHub repository. Include unfinished changes, new source files and a short recovery brief. Start the backup before waiting for any process. Never put private checkpoints in public history. Verify the remote commit. Do not start new work under either command.

- **Shutdown soon** allows running tasks, including long ones, about 20 minutes in total to finish. Save results as they arrive. Stop anything still running in time to save the final state.
- **Shutdown now** interrupts running work immediately. Do not wait for reviews, renders or tests. Preserve partial results and mark interrupted checks as unfinished.

For both commands, update the brief and push again for any changes since the first snapshot. Include the base revision, last completed step, open issues, evidence, interrupted work and exact next action. Report any unsynced files. On resumption read the latest private brief first and restore in an isolated checkout before continuing.
