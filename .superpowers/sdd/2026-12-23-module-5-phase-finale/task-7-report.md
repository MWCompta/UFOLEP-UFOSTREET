# Task 7 report

Implemented: mode 'finals' (setScreen action + ScreenControls button "Phase finale"), ScreenFinals (live period cards with team names, incl. winner_point -> team name; bracket by round), finalsScreenView, finalPeriodJustEnded + PeriodEndAlert ("Fin de la période", 10 s, no auto-advance; clockView shows "Fin de la période" when a final slot is over), podiumRows(standings, finals?, tieBreakers?) returning PodiumRow (final place/label via placeLabel when the category finals are done, else preliminary), ScreenPodium adapted (no points on final podium). PresenterScreen reads useFinals with Realtime signalOf; finals mode with nothing qualified falls back to rotation (rotation timer keeps running then).

Tests: tests/unit/screen-views.test.ts (+6: live slot matches, bracket first unfinished, last category when all done, null, alert window, podium with two 3rd ex aequo + preliminary fallback). TDD red/green not run separately (tests written with the code; one test fixture fixed on first run).
Results: lint, typecheck clean; test:unit 85 files / 970 tests pass; pnpm build OK (.env.local restored).

Concerns: no e2e/visual check at 16:9 done; "Fin de la période" alert shows 10 s after the end then the clock shows "Fin de la période" text in the header.

## Fix round 1
- ScreenFinals: density from card count (large <=2, compact 3-4, tiny >=5: smaller text/padding), live grid columns 1/2/4/5 by count, overflow-hidden on both grids, truncation of notes/labels. ScreenPodium: label column now min-w-24 (auto width) at text-4xl so « 3e ex æquo » fits.
- Tests added (finalsScreenView): paused final slot keeps its matches; running slot with unknown finalSlots falls back to bracket.
- Commands: pnpm exec vitest run tests/unit/screen-views.test.ts (16 passed); pnpm lint, pnpm typecheck clean; pnpm test:unit passed.
- Visual (temporary fixture route, removed; next dev with .env.local aside, restored), Playwright 1920x1080: live 8 cards and bracket with 4 QF: 0 elements beyond content-area bounds (scrollH 900 = clientH 900). Podium with 3e ex æquo also 0 overflow.
  Screenshots: /tmp/claude-0/-home-user-UFOLEP-UFOSTREET/f92d6d62-b3cf-58a1-8fec-f7e1efd795a7/scratchpad/screen-live.png, /tmp/claude-0/-home-user-UFOLEP-UFOSTREET/f92d6d62-b3cf-58a1-8fec-f7e1efd795a7/scratchpad/screen-bracket.png, /tmp/claude-0/-home-user-UFOLEP-UFOSTREET/f92d6d62-b3cf-58a1-8fec-f7e1efd795a7/scratchpad/screen-podium.png
