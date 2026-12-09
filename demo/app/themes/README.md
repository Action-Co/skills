# Tabby theme packages

Available packages: Action, Apple and [Aetna](aetna/README.md). Aetna uses a
deliberate light appearance, purple actions, locally served CVS Health Sans,
and the optional floating-surface recipe. It adds no runtime dependency.

The application shell loads a local, versioned brand package before returning
HTML. Action is the fallback; demo launch settings currently select Apple for
review. No frontend framework, build step, or additional dependency is required.

```text
app/
  theme-token-spec.ts       Required tokens and their value kinds
  theme.ts                  Type contract, validation, resolver, CSS/HTML compiler
  app.css                   Shared structure, components, states, responsive rules
  themes/
    action/brand.json       Extracted existing Action presentation
    <company>/brand.json    Another complete contract-v1 package
    <company>/assets/       Optional local fonts, stylesheets, and images
```

## Select a package

Set `THEME=<package-id>` in `demo/tabby-demo.conf`, or set `TABBY_THEME` in the
server environment (environment takes precedence):

```sh
TABBY_THEME=action bun demo/app/server.ts
```

The launcher inherits an exported `TABBY_THEME` as well. With neither selection,
the resolver uses Action. Selection is currently
per server process, not per user or chat; restart after editing a package or the
HTML template. An unknown, malformed, or incompatible selection logs a warning
and falls back to Action. A missing or invalid Action baseline fails startup.
`/api/config` reports the resolved theme id. For review, `/?appearance=light` or
`/?appearance=dark` forces a supported appearance without changing system
settings. Unsupported appearances leave the package's normal behavior.

## Add a company

1. Copy `action/brand.json` to a directory matching the new package id.
2. Set `id`, `displayName`, identity, fonts, reference metadata, and token values.
3. Choose sidebar selection (`rail` or `fill`) and optional chrome treatment
   (`solid`, the default, or `translucent`). Optional `atmosphere: "aurora"` adds
   ambient canvas gradients, glass welcome controls, and gradient primary actions;
   the default `none` preserves the existing presentation.
4. Add optional local assets and appearance/contrast overrides.
5. Validate with `loadTheme` and run `bun test demo/app/theme.test.ts`.
6. Start Tabby with the new id and visually review representative screens.

Adding a package requires no edits to application screens or a central registry.
Packages are repository-owned configuration, not untrusted uploaded CSS. The
validator rejects unknown properties, missing tokens, unsupported versions and
recipes, CSS injection syntax, and token references. It checks the constrained
value formats; it does not prove visual quality or accessible contrast.

## Contract v1

`BrandPackage` in `theme.ts` is the TypeScript interface. `TOKEN_SPEC` is the
independent required-token definition. Token names use dot paths in JSON and
compile to `--theme-` custom properties, with dots replaced by hyphens.

Optional `tokenPresets` stores named partial token maps, selected by
`activeTokenPreset`. A preset overrides the base and appearance values; contrast
overrides still take precedence. This supports reversible visual trials without
duplicating a whole company package. Apple currently selects `gradient` after
the user reverted the electric-blue primary-button trial.

- `color.*`: surfaces, text hierarchy, links, primary actions, focus, selection,
  active status, illustration colors, shadows, and scrim.
- `typography.*`: UI/monospace families, text sizes, weights, leading, tracking,
  and label case.
- `space.*`: baseline spacing primitives. Names reflect original pixel steps,
  but values can change in another brand package.
- `radius.*`: shared shape roles, including compound user-message corners.
- `layout.*`: sidebar/chat/toolbar dimensions and chat reading width.
- `component.*`: independent insets for sidebar, toolbar, chat, composer, dialog,
  and the floating Ask button's shadow.
- `effect.glow` and `motion.panel`: existing effects and panel transition.
- Optional `color.border.control` separates input boundaries from decorative
  edges; it falls back to `color.border`. Optional `effect.cardShadow` defaults
  to no shadow. Existing packages need neither token.
- Optional `components.surfaceTreatment: "floating"` adds soft surface depth,
  uses the sidebar material fill, and adds accent top rules to the welcome card,
  dialogs and summary cards. Omitted or `"flat"` retains existing styling.
- `material.sidebar.fill`, `material.toolbar.fill`, `material.chrome.blur`:
  opt-in translucent chrome fills and blur radius. Use opaque values and zero
  blur for solid packages. Chat and data surfaces are separate.
- `color.atmosphere.*`, `color.glass.highlight`, `color.action.gradientEnd`,
  `material.picker.fill`, `effect.glassShadow`, `effect.primaryShadow`, and
  `typography.tracking.display`: values for the opt-in aurora treatment.

Legacy variables such as `--surface`, `--link`, and `--primary` alias the contract
roles so existing markup and SVGs continue to work. Shared CSS owns responsive
structure, keyframes, state behavior, and reduced-motion support. Some structural
dimensions, icon paths/metrics, border widths, and animation details remain in
shared CSS; they are not yet a complete company-specific component system.
Extend the contract when a real design-system requirement calls for another
supported treatment rather than adding company-name branches.

`tokens` is a complete base. `defaultAppearance` describes that base and defaults
the native control color scheme. Optional `nativeColorScheme` can override it;
Action uses `normal` to preserve its original browser controls and scrollbars.
`followSystemAppearance` defaults to true. Setting it to false holds the base
appearance until an explicit review URL selects another supported variant; Apple
uses this option for the requested dark direction.
Optional `appearances.light` / `appearances.dark` maps override named
tokens when the browser preference matches. Optional `increasedContrast` applies
after appearance overrides. Optional `increasedContrastByAppearance.light` and
`.dark` override that map for each appearance, including explicit review URLs.
Supply coordinated colors, shadows, and glow values
for each variant. No light or increased-contrast variant is invented for the
extracted Action baseline. The translucent chrome recipe affects only sidebar
and toolbar, falls back to solid fills without backdrop support, and disables
blur for reduced transparency or increased contrast. The HIG mapping remains
a roadmap, not a claim
that all those capabilities exist in v1.

## Assets and identity

`fontStylesheets` may be empty for system fonts. It accepts Google Fonts CSS2 URLs
or `/theme-assets/<name>.css`. Flat files in the selected package's `assets/`
directory are served at `/theme-assets/<name>.<extension>`; supported extensions
are CSS, SVG, PNG, WebP, and WOFF2. Relative font URLs can refer to adjacent WOFF2
files. Nested paths and external logo URLs are unsupported.

`identity.logoUrl` is null, `/theme-assets/<name>.<svg|png|webp>`, or the existing
optional `/logo.svg`. Missing logos disappear using the existing error handling.
Use official, permitted assets; never redraw the Action logo. Attribution and
logo alt text are HTML-escaped. Product name, workflow copy, and assistant behavior
remain shared.

## Baseline provenance and review

Action values were extracted from Tabby's existing inline stylesheet on
December 8, 2026, then checked against the installed marketplace-managed
`make:action-brand` skill. Existing geometry and legacy treatments are retained;
this is not a new brand-compliance approval. In particular, the original app
ships dark only, uses rounded panels, and italicizes some error copy despite
broader skill guidance. These are preserved for a separate reviewed change.

Tests cover validation, fallback, discovery, alternate identity/fonts, serialization,
variant precedence, and token references. A one-time extraction check resolved
the new tokens and compared all original stylesheet declarations, excluding
comments/whitespace and the added opt-in selection recipe. Later shared changes
add responsive sidebar behavior and separate status/action roles. See the
[Apple review notes](apple/README.md) for current visual coverage; full assistant
and export workflows were not exercised during the theme review.

The shared sidebar omits status-dot bullets for every package. Status remains
available in accessible labels and hover titles; navigation and chat rows use
the same leading inset. The New chat plus icon is retained.

## Reports

The active package also styles generated reports opened and downloaded through
Tabby. `report-theme.ts` adapts the known shared report shell using `report.css`
and the package tokens. `color.status.danger` supplies report error markers.
Screen reports use the package's default palette; print/PDF uses its light
palette, or a neutral light fallback for packages without one.

Chat report links and executive-summary frames go through `/api/report/view`.
Report content, tables, sources, timestamps, and custom footers are preserved.
The default Action attribution and logo are replaced in themed delivery.
Custom HTML artifacts outside the known report shell are left intact.

HTML downloads contain their styles. Local font stylesheets are inlined and
their flat WOFF2 references are embedded as data URLs, so local package fonts
travel with HTML downloads and staged PDF input. External Google font links
keep their existing behavior. Native PDF printing uses the same themed
HTML, temporarily staged in an isolated directory; the original artifacts and
older PDFs are not overwritten. The in-process PDF cache is keyed by source path
and exact themed content, so new source content or theme values invalidate it.
Concurrent requests share printing; cached bytes are bounded. Preview responses
disable scripts and are sandboxed independently of the Tabby application.

The underlying standalone skill/bridge artifacts retain their original styling
when opened directly outside Tabby's delivery path. Embedded third-party
dashboards and XLSX workbooks remain separate renderers.
