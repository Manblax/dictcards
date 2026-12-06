# Responsive layouts

Existing pages and exercise behavior share the same themes and data. Layout changes use available viewport space, not device detection.

- Below 1280px, navigation opens over the page in a drawer. Exercise routes use their own back/progress controls and hide the global header and drawer.
- At 1280px and above, the app sidebar is persistent. Write, Spell, and Test results can display their progress beside the exercise.
- At 768px, recent modules use two columns and search fits into the header row. Study-mode links use two columns on phones and tablets; answer choices use two columns from 640px.
- The editor stacks term and definition fields below 1280px. Below 640px, its own toolbar replaces global navigation. Term, title, and definition fields wrap and grow up to 192px; longer content scrolls inside the field. Below 368px, the image action moves below the definition. Values retain the existing single-line data format. Tablet/desktop fields remain inputs.
- On the module view, the pencil opens one inline card editor and saves it on the next click. Switching cards saves first; Escape or Cancel discards the draft. Fields stack below 1280px and wrap in growing text areas (up to 384px) at every size. The single image appears under the term and can be added, replaced, or removed. Refreshing saved data preserves another card's active draft.
- Dictionary transcriptions wrap beside the UK/US audio buttons on narrow screens. Below 640px, the module actions menu opens at the bottom of the screen and the export dialog fills the viewport. The export preview scrolls independently for long modules.
- Individual stars save immediately. All/Starred tabs retain their selection in `?starred=1` and scope all five study links. Empty starred selections cannot start practice. An active text draft stays visible until saved or cancelled even if its card is unstarred; failed star requests remain retryable when filtered out. Full-module editing preserves existing IDs and stars.
- Dictcards size against the dynamic viewport height. Long card content scrolls inside the card, keeping rating controls outside it.
- Below 640px, the existing account menu opens as a bottom sheet with backdrop/close dismissal. Exercise headers use compact spacing, card ratings stay centered, and the Write answer field keeps a 48px minimum height.
- Import content scrolls independently of its action footer. Touch devices have larger icon targets and inputs of at least 16px.

Run `npm run test:e2e:responsive` from `frontend/`. This starts an isolated fixture API on port 3101 and a Next development server on port 3100; it does not use real account data. Inline-edit tests use separate modules with in-memory saves and image uploads. Browser tests use `.next-responsive` output, separate from the regular development server.

The suite covers 320px and 390px phones, 768px portrait and 1024px landscape tablets, 1440px desktop, 820px iPad WebKit, 430px iPhone WebKit, and 844 × 390 phone landscape. It checks all existing page types, long content, navigation, editor scrolling/import, card interactions, mixed test questions/results, resizing without losing study state, wrapped editor values/dictionary selection, account-sheet dismissal, and password toggle touch targets. Screenshots are written to ignored `test-results/` directories.

The module tests cover inline saves and image changes, star persistence and recovery from failed saves, and all five exercises with a starred selection. They also check export by keyboard, manual copying when clipboard access fails, transcription wrapping, and audio reuse across navigation.

Browser emulation does not reproduce an actual iPad software keyboard or browser toolbar; physical-device testing is still useful for those behaviors.
