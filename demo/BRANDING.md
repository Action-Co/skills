# Tabby brand packages

## Aetna addition — December 9, 2026

The [Aetna package](app/themes/aetna/README.md) adapts public Anatomy light-mode
tokens using the existing contract, loader, switcher and report adapter. The
demo allowlist is now `action,apple,aetna`; the launch default is Action.
No changes were made to the approved Apple package or its baseline. Aetna's
package awaits user visual review before an approved baseline is captured.

The user's follow-up review requested purple actions, a cool canvas, softer
sidebar and card edges, floating card shadows, purple top rules and actual Aetna
typography. The package now includes CVS Health Sans from public Anatomy assets
and selects an optional shared floating-surface recipe. Separate decorative and
control borders preserve legibility. Local package fonts are embedded in report
downloads. The [Aetna notes](app/themes/aetna/README.md) preserve the initial
source mapping and document the revision.

Healthcare examples are independent of brand selection. The
[Hospital ER guide](docs/healthcare-er.md) records the public synthetic source,
observed fields, limitations and presenter sequence. Adding that dashboard did
not extend the fixed six-view Superstore summary workflow.


Working implementation plan — December 8, 2026.

## Objective

Keep Tabby's application structure and behavior shared while allowing company
packages to supply typography, colors, spacing, geometry, assets, and supported
component treatments. Apple is the first requested company package. The target
is an experience consistent with the company's product design system.

## Inspected starting point

- `app/index.html` is a plain HTML/CSS/JavaScript frontend. Its inline stylesheet
  contains Action color variables, a Kanit font dependency, and component rules
  with literal padding, radii, dimensions, and shadows.
- `app/server.ts` serves the frontend and a logo route explicitly; new package
  resources will need deliberate loading and serving integration.
- Exported reports and embedded dashboards have separate rendering paths.
  Styling the application shell does not automatically style those surfaces.
- This audit inspected source only; no live UI or dashboard session was started.

## Implementation sequence

1. Extract the current Action presentation into a baseline package and define a
   versioned contract from Tabby's actual UI. Preserve existing behavior while
   moving visual decisions out of shared styles.
2. Add one brand resolver and explicit package loading. Keep company selection
   outside individual screen logic; validate packages and define a fallback.
3. Map user-provided Apple references into the contract. Add component recipes
   where genuine structural styling differences cannot be expressed by tokens.
4. Apply the package across the shell, navigation, welcome view, chat, composer,
   menus, and setup dialogs, including interaction and error states.
5. Review representative screens against the sources, verify keyboard behavior,
   contrast, zoom and narrow layouts, and run relevant frontend checks. Capture
   an approved visual baseline after user review.

## Apple evidence intake

The user supplied Apple's Human Interface Guidelines on December 8, 2026.
The [HIG mapping](APPLE-HIG-MAPPING.md) records selected official guidance,
proposed contract roles, web adaptations, and an assessment of the linked
third-party apple-design skill. Exact Apple-package values and assets remain
unselected pending implementation and visual review.

For each reference record its URL or local path, title, date/version when known,
and intended platform or product context. Map meaningful package decisions to
their sources and label them direct, adapted, or proposed. Document conflicts,
missing guidance, and the reason for any adaptation.

The first Apple implementation targets the app shell. Identify exported reports
and embedded Tableau/other third-party content separately during review so the
visible scope of the rebrand is explicit. Fonts, symbols, and logos should be
selected from the supplied guidance with their usage constraints recorded.

## Current status

Source audit, implementation plan, and initial HIG mapping completed. The Action
baseline package, shared stylesheet, versioned contract, validator, and server-side
loader are implemented. See [theme packages](app/themes/README.md) for the v1
scope and validation. The [Apple package](app/themes/apple/README.md) is implemented
and selected in the demo settings for visual review, with light/dark palettes
and appearance-specific increased contrast. Initial browser checks covered the
welcome view, chat, composer, setup dialog, and narrow navigation. Next: user
review of the proposed visual decisions; these are not brand-owner approved.

The December 8 visual review requested a more expressive dark direction. Apple's
package now defaults to dark, with ambient gradients, stronger glass chrome and
welcome controls, and dimensional primary actions. These are optional shared
presentation recipes selected by the package. Chat/data surfaces remain opaque;
the [Apple notes](app/themes/apple/README.md) record the superseded first pass.

Reports opened/downloaded through Tabby now use the selected package as well:
dark screen HTML and a light print/PDF palette. Original report artifacts are
preserved. Native PDF delivery was verified with an illustrative sample and
rendered page inspection. The app canvas and ambient gradients were darkened
after the user's follow-up review.

The user approved the current Apple presentation as the baseline on December 8,
2026: gradient primary buttons and electric-blue status indicators. The complete
package snapshot and comparison reference are saved in
[the approved baseline](app/themes/apple/baselines/2026-12-08/BASELINE.md).

## Demo theme switcher

`demo/tabby-demo.conf` enables the presentation-only picker with:

```ini
THEME=action
DEMO_THEME_SWITCHER=1
DEMO_THEMES=action,apple,aetna
```

The gear beside **Tabby** in the sidebar opens Settings. Its **Demo theme** selector switches the package in place. Chat drafts,
conversation state, and Tableau iframe sessions remain intact. Report previews,
HTML downloads, and PDF downloads use the selected theme; existing report
previews inside Tabby refresh their presentation. Third-party dashboards keep
their own styling. Separate open report tabs retain their original theme.

Selection is local to the current tab, encoded in `?theme=`, and remembered in
browser storage for the next visit. An explicit URL selection takes precedence.
Packages are validated at startup and restricted to the configured allowlist;
report requests also enforce that list. Cached report conversions are isolated
by theme. New fonts replace the previous package's fonts, and complete CSS token
bundles replace the previous package's tokens. No restart is needed to switch;
changes to the installed packages or configuration still require a restart.

The switcher defaults **off** when the flag is absent or `0`; its script and
bundle endpoint are unavailable, and only `THEME` is served. For a future client
rollout, install that client's package and select it with `THEME=client-id`.
Keep this demo control disabled. If a client/Apple choice is later approved,
`DEMO_THEMES=client-id,apple` supports that allowlist without app changes; a
production-facing selector and access policy should be decided for that rollout.
The current approved Apple package and frozen baseline remain unchanged.

Settings also contains **Switch AI assistant** (or **Set up Ask Tabby** when no assistant is connected). It opens the existing assistant setup flow; closing that flow returns to Settings. The sidebar footer shows status only. Settings remains available when the demo theme switcher is disabled.
