# Apple HIG adaptation for Tabby

Initial implementation: December 8, 2026. Status: approved by the user as Tabby's
Apple theme baseline on December 8, 2026. This package adapts public macOS HIG principles to
Tabby's browser UI; it does not reproduce a verified internal Apple system.

The approved package snapshot and visual reference are saved in
[the December 8 baseline](baselines/2026-12-08/BASELINE.md).

The local demo settings select `THEME=action`. Select Apple in Settings or use
`TABBY_THEME=apple` to override the launch setting. Restart after package or HTML edits.

## Current visual direction

Revised December 8, 2026, after the user found the initial treatment too plain
and supplied [Apple's Design page](https://developer.apple.com/design/). This
revision uses a near-black canvas, static blue/violet/rose ambient gradients,
stronger glass edge highlights, a frosted demo picker, larger tightly tracked
headings, and blue-to-violet primary buttons with soft shadows. This is an
interpretation of the reference's luminous color and dimensional controls.

Dark is now the deliberate default, independent of OS appearance, through
`followSystemAppearance: false`. Explicit light/dark review links still work.
The page's information structure and shared bullet-free navigation are retained.
Chat, data, and report-reading surfaces stay opaque. Ambient gradients and glass
are limited to the shell and welcome controls, and are removed for reduced
transparency or increased contrast. None of these effects animate continuously.

## Design decisions and evidence

| Decision | Implementation | Evidence |
| --- | --- | --- |
| System typography | Platform UI font stack, regular body, medium controls, semibold headings; no downloaded SF font | Adapted from [Typography](https://developer.apple.com/design/human-interface-guidelines/typography). Exact rem sizes are proposed web values, not native pt conversions. |
| Quiet surfaces and meaningful colors | Neutral page/chrome; blue actions, selection and focus; separate active-status foreground | Adapted from [Color](https://developer.apple.com/design/human-interface-guidelines/color). Local visual-best-practices guidance informed neutral colors; secondary text and dark button fills were adjusted for contrast. Exact values are proposals. |
| Grouped navigation | Filled sidebar selection, compact rows, sentence-case labels | Adapted from [Sidebars](https://developer.apple.com/design/human-interface-guidelines/sidebars). Selection geometry and insets are proposed. |
| Legible analytical content | Opaque chat/data surfaces, frosted sidebar/toolbar/demo picker, ambient canvas color and dimensional actions | Adapted from [Materials](https://developer.apple.com/design/human-interface-guidelines/materials) and the supplied Design page. CSS effects are web approximations, not native Liquid Glass. |
| Appearance and accessibility | Light base, dark overrides, separate increased-contrast maps, reduced-motion support | Adapted from [Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility). Native Dynamic Type behavior is not claimed for browser CSS. |
| Identity and icons | Tabby with “Analytics workspace” attribution and existing labeled outline SVG icons | Proposed product treatment. No Apple logo or embedded SF Symbols/ODS assets. |
| Responsive navigation and feedback | Sidebar initially collapses below 700px, overlays content when opened, and is inert when closed; larger coarse-pointer targets; subtle inset press ring | Shared components supporting all packages. Breakpoint, dimensions, and control feedback are proposed web choices. |

See [the HIG mapping](../../../APPLE-HIG-MAPPING.md) for the broader roadmap.
There are no company-name branches in screen logic.

Earlier refinement on December 8, 2026, at the user's request: sidebar and toolbar
used 92% opaque fills and an 18px backdrop blur in both appearances. Only these
two chrome surfaces opted in. This is superseded by the darker direction above:
dark sidebar/toolbar now use 78% / 68% opaque fills and 28px blur, and the welcome
demo picker uses a 72% opaque fill. Unsupported backdrop blur, reduced-transparency,
and increased-contrast modes use solid surfaces without blur. The effect is
deliberately subtle on a plain background and more apparent when the narrow
sidebar overlays content. No overall panel opacity is applied to text or controls.

Sidebar dot markers are removed from shared navigation across all packages.
Menu text and past chats align to the row inset; the New chat plus remains an
action icon. Loading/ready/error information is retained in screen-reader text
and hover titles, with existing welcome and current-view status displays.

## Review links

- `/?appearance=light` forces the light package values.
- `/?appearance=dark` forces the dark package values.
- `/` uses the dark default for this package.

URL overrides do not change OS preferences or persist to another URL. Only
supported appearances can be forced. Increased-contrast preferences still apply.

## Validation and limits

- Tests cover loading, identity/font replacement, configuration precedence,
  explicit appearances, and light/dark contrast-map serialization.
- Core text on the three main surfaces, links, primary/hover button labels,
  selection, and recording status meet 4.5:1 in light/dark and their increased
  contrast variants; focus color against those surfaces meets 3:1. This is not
  an exhaustive accessibility audit.
- Browser review covered desktop light/dark welcome screens, light side chat,
  full-page composer, setup dialog, and 390px navigation. The sidebar no longer
  consumes content width in narrow windows. High contrast and reduced motion
  were not visually emulated.
- The translucency refinement was checked in light/dark chrome and the narrow
  sidebar overlay. Computed styles confirmed 18px blur and alpha fills only on
  sidebar/toolbar, opaque chat/data backgrounds, and zero sidebar dot elements.
  Accessibility material fallbacks are configured but were not visually emulated.
- The darker revision was reviewed at desktop width, with side chat open, and
  at 390px. Computed styles confirmed the canvas gradients, frosted demo picker,
  opaque chat/data fills, and no sidebar dot elements. All four palette variants
  pass core contrast checks, including both primary-action gradient endpoints.
  Light and accessibility variants have token checks; this revision's browser
  review focused on the requested dark direction.
- No assistant message was sent or account switched. Existing chat history was
  displayed by the app without editing it.
- Generated HTML reports opened/downloaded through Tabby now use this package's
  dark palette and system typography. PDF uses its light palette. Embedded
  dashboards and workbooks remain independently styled.
- A clearly labeled illustrative report was opened in the browser and downloaded
  through the live PDF endpoint. Its one-page Letter PDF was rendered and
  visually checked for legibility, table alignment, and page fit. This validates
  report delivery, not an end-to-end assistant-generated analysis.

The latest December 8 refinement darkens the canvas from `#080B13` to `#060810`
and reduces blue/violet/rose gradient alpha from 28/25/12% to 19/17/7%. This keeps
the ambient color visible with a quieter background. Reports use an opaque
reading area with a restrained gradient header; gradients are removed in print.

Readiness/loading indicators, completion checkmarks, selected-tab underlines,
and report-ready labels now use electric blue instead of green. The dark value
is `#0091FF`, matching the HIG's current default-dark Blue sample; increased
contrast uses `#5CB8FF`. Light mode uses a darker blue for legibility.

## Reversible button trial

The user rejected the electric-blue button trial. `activeTokenPreset` is now
`"gradient"`, restoring the blue-to-violet fill, white labels, and original
shadows. Electric-blue readiness indicators and underlines remain as requested.

`activeTokenPreset: "electric-blue"` tries the same `#0091FF` on primary buttons,
with a darker hover, a matching blue shadow, and dark labels for contrast.
The canvas, glass, navigation, and reporting layout are unaffected.

To restore the preceding blue-to-violet buttons, change only
`activeTokenPreset` to `"gradient"` in `brand.json`, then restart Tabby. Both named
presets are stored in the package; no palette reconstruction or Git reset is
needed. The original underlying token values are retained.

Future visual changes should be compared with the saved baseline. The rejected
electric-blue primary-button preset remains available as an inactive experiment.
