# Approved Apple theme baseline

Baseline id: `apple-2026-12-08`. Approved by the user on December 8, 2026.

The user confirmed: “let’s keep the gradient buttons and the electric blue
status indicators, and save this version as our Apple theme baseline.”

Approved presentation:

- Blue-to-violet primary buttons, white labels, and the original soft shadows
  (`activeTokenPreset: "gradient"`).
- Electric-blue status indicators, checkmarks, loading circles, report-ready
  labels, and selected-tab underlines (`#0091FF` in standard dark mode).
- Dark canvas (`#060810`) with restrained blue/violet/rose ambient gradients.
- Frosted sidebar, toolbar, and welcome controls; opaque chat and data surfaces.
- Shared navigation without bullet dots.
- Apple-styled report delivery: dark screen HTML and a light print/PDF palette.

Files:

- `brand.json`: the complete approved package snapshot, including light and
  increased-contrast variants and the inactive button experiment.
- `preview.jpg`: current desktop visual reference.
- `manifest.json`: package and shared-renderer fingerprints for comparison.

To restore the approved package, copy this directory's `brand.json` over
`../../brand.json` and restart Tabby. Shared renderer hashes help identify changes
that may affect appearance even when package values match. This is a package
snapshot with renderer fingerprints, not a standalone application release.

Approval is for Tabby's design baseline; it does not imply approval by Apple or
verification against an internal Apple design system. Preserve this dated snapshot
when making future theme revisions.
