# Healthcare demo: Hospital ER

Reviewed December 9, 2026. Source: [Hospital ER Dashboard | #RWFD by Shreya Arya](https://public.tableau.com/app/profile/shreya.arya/viz/HospitalERDashboardRWFD_17193077080150/Overview).
The author identifies the data as **Real World Fake Data (RWFD)** on the public
workbook page. Published June 25, 2024; last publication shown July 30, 2024.
This is a public synthetic example, not Aetna member, claims or clinical data.
Embed the existing published workbook; do not redistribute its patient records.

## What was checked

The published Overview loaded directly and inside Tabby's existing Tableau
bridge. Embedding API summary readers returned complete aggregate rows for the
four KPI cards and the seven referral categories. Reads were not capped.
These are observed demo integration notes, not a governed semantic model or
author-confirmed definitions of calculated fields. Re-read current data and
scope for every question. Do not treat the review's observed values as answers.

## Read the live scope first

Use the session supplied by the app. `Date Text` returns `c_Date Text` (the
review state was October 2020, Week 44). Read current parameters and filters
alongside it: `p_Month - Year` and `p_Dateframe` control time context. Their
allowable values are available live; the review observed `p_Dateframe = 1`
with Week selected. Do not infer all parameter mappings or change them without
checking the visible dashboard and reading results back.

| Display metric | Exact worksheet name | Relevant summary fields |
| --- | --- | --- |
| Visits | `Patient Visits` | `AGG(c_Patient Visits (Current))`, `AGG(c_Patient Visits (Prior))`, `AGG(c_Patient Visits (% change))`, `c_Prior Text` |
| Admission rate | `Admission Rate` | `AGG(c_Admission Rate (Current))`, `AGG(c_Admission Rate (Prior))`, `AGG(c_Admission Rate (% change))`, `c_Prior Text` |
| Average wait | `Avg, Paitent Wait time` | Read columns live; worksheet spelling is intentional |
| Average satisfaction | `Avg, Paitent Satisfaction` | Read columns live; worksheet spelling is intentional |
| Referrals | `Department Referrals` | `Department Referral`, `AGG(c_Patient Visits (Current))` |

Use `helpers.readVizData(name, { maxRows: 100 })`. Verify `isEmpty`,
`isTotalRowCountLimited` and row count before making complete rankings. Use raw
numeric fields, not parenthesized presentation strings. Referral summary columns
include a duplicate aggregate name; the observed keyed rows expose visit count,
so calculate share from complete counts if needed and do not assume an unnamed
percentage survived serialization.

Admission rate is a fraction: format it as a percent. Its `% change` is a
relative change, distinct from a percentage-point difference. Preserve the
displayed comparison period from `c_Prior Text` and date context. Wait time is
shown in minutes and satisfaction is shown out of 10. Empty hidden time-series
worksheets do not imply zero patient visits.

The visual invites selecting referral, weekday and demographic marks. Metadata
contains target filters named `Action (...)`; do not apply them as ordinary
categorical filters. If interaction is needed, select the source marks, confirm
the target filter/data change, then clear the selection and verify restoration.
This review verified aggregate reads; it did not establish every selection-action
mapping or author calculations. The initial suggested questions require no
filter mutation or patient-level download.

## Presenter walkthrough

1. Choose **Settings → Demo theme → Aetna**.
2. Choose **Hospital operations → Explore dashboard** on the homepage, or
   **Hospital ER** in the Tableau Public menu.
3. Open **Ask Tabby**. Use the visit/KPI summary, referral ranking or operations
   report prompt. Every result/report should identify synthetic RWFD data and
   link the source above, with the selected period and filters.
4. Switch Action → Apple → Aetna to show the same engine and data through
   different design packages. The third-party dashboard keeps its own styling.
5. For population health, select **Our World in Data → Life expectancy**, apply
   countries and years, and use its briefing prompt. OWID values describe
   populations, not Aetna members; they do not establish causes of disparities.

The six-view executive summary remains a Superstore-only workflow. Healthcare
prompts follow the selected dashboard/data context in every brand. Mixed
dashboard contexts use separate-source prompts rather than sales or ER-specific
questions. New healthcare cost, claims or coverage questions require another
appropriate dataset; this dashboard cannot answer them.

## Integration verification — December 9, 2026

A question submitted through Ask Tabby read all four live KPI cards and the
selected period, returned the prior-week comparisons, cited Shreya Arya and
identified synthetic data. It generated a shareable report through the normal
report path. Aetna HTML preview and native PDF download both succeeded; the
one-page PDF was rendered and visually inspected. The answer distinguished
admission-rate percentage points from relative change.

Action → Apple → Aetna switching preserved the live ER iframe URL, conversation
and unsent draft. The 390px chat layout remained within the viewport. Package,
catalog, contextual suggestions, report and existing demo/semantic regression
checks passed: `bun test demo/app demo/tools tests` (85 tests). The required
`uv run --with pytest pytest` check collected no Python tests in this checkout.
