# Aetna design package

Public-reference adaptation reviewed December 9, 2026. Awaiting user visual
review; this is not approval by Aetna. Uses the existing contract-v1 loader,
shared components, demo switcher and report adapter. No framework, runtime
dependency, build step or company-specific screen was added.

## Revised direction after user review — December 9, 2026

The user rejected the initial blue actions, warm beige canvas and strong shared
borders. This revision uses Aetna purple `#7D3F98` for actions, links and focus,
with a deeper hover color. A cool `#F7F8FC` canvas and softly tinted `#F1F0F7`
sidebar replace the warm palette and stark white chrome. Main typography is
near-black; supporting/sidebar copy is the lighter `#716B7A`, including in
selected navigation rows.

Cards use `#E4E1EC` decorative borders, a subtle purple-tinted shadow and a purple
top rule on the home picker, setup/settings dialogs and summary cards. These are
user-requested adaptations. The new optional shared `floating` surface recipe
and `effect.cardShadow` token express them without company-name conditionals.
`color.border.control` keeps fields legible independently of decorative edges.
Both new tokens are optional; Action and Apple packages require no changes.

The package now serves the actual **CVS Health Sans** variable webfont identified
by Anatomy. Its [font stylesheet](https://storybook.aetnadigital.com/fonts.css)
references [the public WOFF2 file](https://storybook.aetnadigital.com/CVSHealthSansVF_W_Wght.woff2),
retrieved December 9, 2026 and stored under `assets/` (30,132 bytes). Aetna's
README describes copying the font stylesheet/assets into an application. The
family's normal variable range is 1–1000; Tabby uses 400/500/600/700. Helvetica
and Arial remain fallbacks. No Aetna logo was added.

Local fonts are embedded in downloaded HTML and PDF input so reports retain the
typeface without depending on a running Tabby server. Browser review confirmed
the local face loaded, the purple top rule and card shadow applied, and switching
to Apple restored its own font and flat surface recipe. The revised one-page PDF
was rendered and visually inspected.

## Sources and mapping

The primary application reference is [Anatomy](https://storybook.aetnadigital.com/?path=/docs/readme--documentation),
Aetna Digital's React component library. Its public documentation describes
light/dark themes, semantic CSS variables, CVS Health Sans with Helvetica/Arial
fallbacks, and a 4/8px spacing scale. Tabby adapts these conventions without
installing Anatomy or changing its plain HTML/JavaScript architecture.

The **initial** mapping below was read from the rendered Aetna light theme on the
[Colors documentation](https://storybook.aetnadigital.com/?path=/docs/design-systems-colors--documentation)
on December 9, 2026. The user-requested revision above supersedes the initial
assignments; these values remain as source evidence:

| Anatomy role | Observed value | Tabby use |
| --- | --- | --- |
| Brand primary | `#7D3F98` | Headings and brand illustration |
| Action default / hover | `#004D99` / `#013F7C` | Primary controls and links |
| Page / section / container | `#F9F7F5` / `#F2EFEB` / `#FFFFFF` | Canvas, secondary surfaces, panels |
| Content / variant | `#1A1A19` / `#5E5D5A` | Body and supporting text |
| Selection background | `#E6F3FF` | Selected navigation rows |
| Positive / negative | `#118738` / `#B82616` | Active status and errors |
| Border interactive / disabled | `#8F8C89` / `#767471` | Adapted: use the darker value for Tabby's shared border role to maintain 3:1 on all three surfaces |

The [website](https://www.aetna.com/) and [About page](https://www.aetna.com/about-us.html)
provide brand context: purple identity, light surfaces, rounded containers and
clear, personal language. The initial blue Anatomy action mapping was replaced
with purple actions at the user's request.

The radius scale (4/8/16/24px) is directly documented; assignments to Tabby's
sidebar, composer, dialog and cards are adaptations. Font sizes, widths, line
heights and exact spacing assignments are proposed web values for Tabby.
The first implementation used the documented Helvetica/Arial fallback. It is
superseded by the CVS Health Sans asset described above. The visible attribution
identifies this as an Aetna design demo.

## Appearance and scope

The next user review on December 9 requested square top corners on the home
picker: its purple top rule is now straight, while the lower corners stay
rounded. Selected sidebar sources and navigation rows use a quiet fill and
purple text, with no enclosing outline or colored left marker. The proposed
2px marker was removed in the user's subsequent review. Existing pressed/current
semantics and keyboard focus remain intact. Ask Tabby's chat treatment is
unchanged by this refinement.

The following approved homepage refinement shortens the introduction to one
heading and sentence, moves instructions into an initially expanded **How it works**
disclosure, and exposes **Hospital operations → Explore dashboard** as the first
row in the existing demo card. That intermediate layout had a separate business
dropdown. The subsequent user choice reduces the homepage to Hospital operations
only, with other demos retained in the sidebar. The featured card is shorter,
and the expanded How it works section sits below the introductory/featured area.
No placeholder bottom cards were added. Views now load on demand; the homepage
does not start an unrelated Superstore dashboard in the background.
The Ask Tabby chat layout and behavior are unchanged.

The next requested refinement moves the Hospital operations card 44px lower
on desktop and adds **Questions to explore** directly beneath the featured area.
Three examples cover prior-period KPIs, referral mix and an operations
briefing. They were initially plain text; the next requested revision uses
rounded, softly shadowed cards with purple icons and underlined actions, guided
by the user's Aetna card screenshot (December 9, 2026). Each native button opens
Hospital ER and prefills a fresh Ask Tabby draft without sending or saving a
message. The existing chat presentation and Send behavior remain intact. At narrower
widths the extra card offset is removed and questions stack for readability.
How it works remains expanded below the questions.

The next sidebar refinement replaces the three source buttons with one compact,
labeled native dropdown. Provider names are no longer repeated as visible menu
headings. The active source's dashboards remain visible even when the browser
has an older collapsed-group preference. Ask Tabby's chat and history controls
keep their existing behavior.

Dropdown text uses a 16px leading inset and space for the trailing caret. Native
source/theme selects retain their keyboard behavior; a decorative, non-interactive
SVG places the caret 16px inside the edge. Country controls share the wider
horizontal inset.

Light is deliberate and does not follow the OS preference. No speculative dark
palette was added. Increased contrast strengthens text, borders and focus.
Solid chrome and no ambient effects keep the direction distinct from Apple.
The package styles the shell and known generated HTML/PDF report template.
Embedded Tableau dashboards, OWID charts, standalone external reports and XLSX
retain their own presentation. Dashboard branding and underlying data identity
are independent of the selected package.

## Review

Choose **Settings → Demo theme → Aetna**, or launch with `TABBY_THEME=aetna`.
The demo allowlist includes Action, Apple and Aetna; the existing launch default
remains Apple. Switching does not reset chart sessions or drafts.

Validation covers package loading, text/action/selection/status contrast, focus
and control boundaries, source-preserving report styling and existing switcher
regressions. Browser review covered welcome, healthcare dashboard/chat, Settings,
all three theme switches, and a narrow window. Native PDF review and a generated
healthcare answer are recorded in the demo's healthcare notes when verified.
An approved visual baseline should be captured after user review.

## Session handoff — December 9, 2026

The implemented review state includes the purple/light theme, CVS Health Sans,
compact source dropdown, single featured healthcare demo, lowered desktop card,
expanded How it works guidance, and three rounded question cards. Each card
opens Hospital ER and a fresh, editable Ask Tabby draft; it never sends a message
automatically. Desktop/mobile, mouse/Enter activation and unsent-draft behavior
were verified; all 91 TypeScript tests passed. The Python check collected no tests.

Next session: continue visual review before freezing a baseline. Recent reports,
toolbar simplification and shorter visible chat history remain ideas for review,
not implemented features. The existing launch default is Apple; select Aetna in
Settings or use `TABBY_THEME=aetna` for the Aetna presentation.
