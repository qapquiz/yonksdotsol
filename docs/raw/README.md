# Raw Inbox

Staging area for unprocessed info. Drop notes, reference material, or raw docs here. After processing into `docs/wiki/`, the source file stays but its content is replaced with a brief summary + link to the wiki page.

## Status

| File                     | Processed To                                           | Status |
| ------------------------ | ------------------------------------------------------ | ------ |
| `architecture.md`        | [[Connection Lifecycle]], [[Caching Strategy]] (wiki)  | ✅     |
| `data-model.md`          | [[PositionInfo]], [[Position Architecture]] (wiki)     | ✅     |
| `theme-guide.md`         | [[Theming]], [[Skeleton Loading]] (wiki)               | ✅     |
| `loading-states.md`      | [[Loading States]] (wiki)                              | ✅     |
| `number-formatting.md`   | [[Number Formatting]] (wiki)                           | ✅     |
| `perf-optimizations.md`  | [[Performance Optimizations]] (wiki)                   | ✅     |
| `CACHING_STRATEGY.md`    | [[Caching Strategy]] (wiki)                            | ✅     |
| `CACHING_SUMMARY.md`     | [[Caching Strategy]] (wiki)                            | ✅     |
| `CACHING_QUICK_START.md` | [[Caching Strategy]] (wiki)                            | ✅     |
| `testing-plan.md`        | [[Testing]] (wiki)                                     | ✅     |
| `plan-dlmm-pro.md`       | plan, runs after `plan-review-fixes.md` D and E        | 📋     |
| `pro-pos.json`           | evidence for `plan-dlmm-pro.md`, one live Pro position | 📥     |
| `pro-pools.json`         | evidence for `plan-dlmm-pro.md`, wallet Pro pool list  | 📥     |

## Workflow

1. Drop file here (e.g. `raw/new-feature-notes.md`)
2. Agent processes into `docs/wiki/` (entity/concept/guide)
3. Update this README with status
4. Keep raw file for reference — do not delete
