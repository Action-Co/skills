# Apple HIG → Tabby theme contract

Reviewed December 8, 2026. Status: proposed Apple implementation mapping. The
Action baseline, shared contract/loader, and first Apple package are implemented;
see [the v1 contract scope](app/themes/README.md) and
[Apple implementation notes](app/themes/apple/README.md). The Apple package is
ready for user visual review. This reviews selected HIG sections, not the entire
HIG; proposed capabilities below may extend beyond v1.

## Scope and interpretation

Use macOS as the primary design reference for Tabby's current desktop browser
experience. This is a proposed web adaptation of public guidance, not evidence
of Apple's internal application design system or an official Apple product.
Apple describes Mac usage as sustained productivity with keyboard and pointer
input; native integrations described in the HIG do not automatically exist in
a browser. [Designing for macOS](https://developer.apple.com/design/human-interface-guidelines/designing-for-macos)

Evidence labels:

- **Direct:** an explicitly documented principle.
- **Adapted:** a proposed browser implementation of that principle.
- **Proposed:** a Tabby-specific value or treatment needing visual review.

All contract names below are proposed Tabby names, not Apple's token names.

## Mapping

| Area and source | Contract additions | Application in Tabby | Evidence |
| --- | --- | --- | --- |
| [Typography](https://developer.apple.com/design/human-interface-guidelines/typography): legibility and hierarchy through size, weight, and color; generally avoid light weights | `typography.family.ui`, `.mono`; text styles `body`, `caption`, `sectionHeading`, `pageHeading`, each with size, weight, line height, tracking | Replace the hardcoded Kanit dependency for this package with a platform system-font stack. Start body text at regular weight instead of the current 300. Keep readable prose in chat and tabular numerals for data. | Principles direct; stack and style values adapted/proposed. Native point sizes are not a CSS-pixel specification. |
| [Color](https://developer.apple.com/design/human-interface-guidelines/color): consistent meaning and appearance/contrast variants | `color.surface.{page,content,chrome,overlay}`; `color.text.{primary,secondary,disabled}`; `color.action.*`, `color.selection.*`, `color.status.*`, `color.separator`, `color.focus`; resolved per appearance | Split the current shared cyan roles (`--live`, `--subhead`, `--link`, `--ring`) into independent purposes. Supply light/dark and increased-contrast palettes. | Direct principle; CSS colors are adapted values, not native dynamic system colors. |
| [Layout](https://developer.apple.com/design/human-interface-guidelines/layout): alignment, grouping, hierarchy, progressive disclosure | `spacing.{page,section,group,inline}`; component-specific insets; `layout.{sidebarWidth,chatWidth,readingWidth}` | Preserve the sidebar/content/chat structure. Make navigation, composer, dialog, and reading-area spacing independently adjustable. | Principles direct; dimensions proposed. No universal Apple 8px spacing grid is inferred. |
| [Sidebars](https://developer.apple.com/design/human-interface-guidelines/sidebars): concise grouped hierarchy, familiar symbols, hide/show support | `components.sidebar.{row,group,selection,icon}`; semantic icon slots; row sizing tokens | Keep existing disclosure groups and hide/show action. Replace the package's active-edge treatment with a reviewed selection recipe. Review narrow-window behavior and access to setup actions currently at the sidebar bottom. | Guidance direct; selection geometry proposed. Access and collapse behavior belong to shared components. |
| [Toolbars](https://developer.apple.com/design/human-interface-guidelines/toolbars): deliberate command grouping and limited visual competition | `components.toolbar.{material,controlGap,groupGap}`; `components.button.{prominent,standard,quiet,destructive}` | Review the top bar, replay control, dashboard indicator, and chat actions as related groups. Avoid giving every action primary emphasis. | Principle direct; recipes adapted. Browser overflow handling needs shared implementation. |
| [Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons): clear roles, press feedback, limited prominent actions | Each recipe includes `default`, `hover`, `pressed`, `focus`, `disabled`; visual height and hit area are separate | Theme send, stop, attach, replay, and setup controls consistently. Immediate press feedback must retain standard click/keyboard activation. | Principle direct; exact radii and CSS dimensions proposed. Do not blindly convert native pt to CSS px. |
| [Text fields](https://developer.apple.com/design/human-interface-guidelines/text-fields): labels, appropriate sizing, logical focus order | `components.input.*`, `components.composer.*` with state tokens | Treat Ask Tabby's multiline composer as long-form text input, not a single-line field. Provide persistent accessible naming and visible focus. | Principle direct; composer styling adapted. Input semantics stay in shared code. |
| [Materials](https://developer.apple.com/design/human-interface-guidelines/materials): separate functional chrome from content and use glass sparingly | `materials.{content,chrome,popover,modal}` with fill, border, shadow, optional backdrop effect, opaque fallback | Evaluate restrained translucency for navigation and popovers. Keep chat text, tables, and chart content on readable content surfaces. Remove Action-specific blue glow through package effects. | Layering principle direct; CSS blur is an approximation, not native Liquid Glass. |
| [SF Symbols](https://developer.apple.com/design/human-interface-guidelines/sf-symbols): consistent symbols that align with typography | Semantic slots `sidebarToggle`, `newChat`, `attach`, `send`, `stop`, `copy`, `delete`, `download`, `disclosure`; size and weight rules | Replace scattered icon styling with one asset map. Confirm permitted assets and web distribution before selecting SF Symbols files; use a consistent web-safe fallback meanwhile. | Principle direct; asset choice pending. No Apple logo is implied by HIG alignment. |
| [Motion](https://developer.apple.com/design/human-interface-guidelines/motion): purposeful, brief, cancelable feedback with consistent paths | `motion.{feedback,panel,disclosure}` and reduced-motion alternatives | Theme existing sidebar/chat transitions without delaying input. Preserve existing reduced-motion support. Avoid adding gesture physics to ordinary analytics controls. | Principles direct; timings proposed. Interruption and activation remain shared behavior. |
| [Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility): adaptable text, contrast, redundant status cues | Packages provide contrast and opaque material variants; shared components enforce semantics, focus, and preference handling | Review 200% text/zoom, keyboard navigation, visible focus, status labels, and dialogs. Add appearance/contrast/transparency handling beyond the current reduced-motion rule. | Direct goals; browser mechanisms adapted. A brand package cannot disable accessibility behavior. |
| [Charts](https://developer.apple.com/design/human-interface-guidelines/charts): readable axes, labels, and accessible descriptions | Separate `dataVisualization` contract when chart/report theming is implemented | Scope this first package to the shell. Embedded third-party dashboards and exported reports need separate integration; shell styles do not propagate into their documents. | Guidance direct; integration scope proposed from inspected architecture. |

## Proposed contract shape

```text
BrandPackage
  contractVersion, id, displayName
  tokens
    typography: family + named text styles
    spacing: global roles + component insets
    geometry: radii, borders, visual sizes, hit areas
    color: light/dark × standard/increased contrast
    materials: roles + opaque fallbacks
    motion: roles + reduced-motion alternatives
  components: named recipes + state mappings
  assets: semantic icon slots + approved identity assets
  reference: sources + decision mappings + review status
```

The shared resolver handles user preferences and browser capability fallbacks.
Packages supply values and supported recipes. No company-specific behavior
branches should be added to screen logic. Schema validation must reject missing
required roles and unsupported recipes; baseline fallback is explicit.

## Initial visual decisions still requiring review

- Exact type sizes, spacing, component radii, selected-row appearance, and palette.
- Amount of chrome translucency over Tabby's actual dashboard content.
- Icon asset family and distribution constraints.
- Additional company-specific internal-tool references, if supplied. Public HIG
  establishes platform conventions but does not verify internal Apple branding.

## Linked skill assessment

Inspected the [UI Skills listing](https://www.ui-skills.com/skills/emilkowalski/apple-design)
and [upstream skill](https://github.com/emilkowalski/skills/blob/main/skills/apple-design/SKILL.md).
It describes a web interpretation of WWDC design talks, especially fluid
interaction, rather than a complete HIG-based brand package. It includes useful
material on interruptibility, press feedback, typography, and reduced motion.

Recommendation: defer installation for the initial theme extraction. Consider
it later as an optional interaction-review aid, subordinate to official sources
and this project's requirements. Its broad prescriptions for springs, glass,
and gesture physics need contextual judgment for desktop analytics. It supplies
neither Tabby's schema mapping nor a complete approved asset set. Some guidance
references sibling skills, so installing only this skill may omit context.

This was a text review, not an installation or execution audit. No skill was
installed; no dependency was executed. If installation is requested later, verify
the then-current source and use a bounded installation scope.

## Next implementation checkpoint

The first Apple-adapted preview now covers the welcome screen, navigation,
full-page and side chat, composer, and setup dialog. Light/dark, contrast values,
and narrow navigation have initial checks. Review the proposed values with the
user, then examine remaining interaction states and appearance preferences.
Screenshots captured during development are review evidence, not approved
brand baselines.
