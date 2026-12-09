# PQM Baseline Metrics (Giai đoạn 0)

> **Ngày đo:** 2026-12-09  
> **Commit cơ sở:** `d29f272` (`11.116.3-DEAD-CODE-PRUNING-AND-DEDUPLICATION`)

---

## 1. Tổng quan Mã nguồn & Kiểm thử

| Chỉ số                                         | Giá trị cơ sở                                           |
| ---------------------------------------------- | ------------------------------------------------------- |
| Số file source (`src/`, không tính `.test.`)   | **610**                                                 |
| Số file test                                   | **222**                                                 |
| Tổng số test cases                             | **2,041** (100% pass)                                   |
| TypeScript (`npm run typecheck`)               | **0 errors**                                            |
| Architectural Guard (`npm run workflow:guard`) | **0 violations** (756 files)                            |
| Tổng số `any` (`: any`, `as any`, `<any>`)     | **1,566** (`1,414` `: any` / `as any`)                  |
| Tổng số `console.*` trong `src/`               | **226** (`log`: 2, `info`: 6, `warn`: 119, `error`: 99) |
| Tổng số `TODO` / `FIXME`                       | **1**                                                   |

---

## 2. Kích thước Bundle Production (`dist/assets/`)

- **Tổng số JS chunks:** 137 files
- **Tổng dung lượng JS:** `4,422.8 KB` raw / `1,306.9 KB` gzip

| Chunk                     | Raw (KB) | Gzip (KB) | Trạng thái nạp                    |
| ------------------------- | -------: | --------: | --------------------------------- |
| `index-*.js`              |    672.3 |     189.3 | Initial entry                     |
| `pdf-*.js`                |    468.1 |     139.3 | Lazy-loaded (0 static imports)    |
| `xlsx-*.js`               |    418.3 |     139.4 | Lazy-loaded (0 static imports)    |
| `vendor-firebase-*.js`    |    401.5 |      87.2 | Initial vendor                    |
| `vendor-charts-*.js`      |    383.6 |     105.2 | Static import ở 2 component chart |
| `geminiService-*.js`      |    150.0 |      48.6 | AI service chunk                  |
| `vendor-motion-*.js`      |    121.3 |      41.0 | Animation vendor                  |
| `vendor-ui-*.js`          |    105.5 |      36.5 | HeadlessUI + Heroicons            |
| `TCCSFormPage-*.js`       |     98.1 |      27.6 | Route chunk                       |
| `TestResultFormPage-*.js` |     91.1 |      27.1 | Route chunk                       |
| `vendor-validation-*.js`  |     87.5 |      24.8 | Zod vendor                        |
| `SettingsPage-*.js`       |     83.7 |      20.0 | Route chunk                       |

### Ghi nhận về Static Heavy Imports (phục vụ GĐ 2)

- `xlsx`, `pdfjs-dist`, `tesseract.js`: **0 static imports** (đã lazy-load tốt).
- `recharts`: static import tại `DashboardCharts.tsx` và `CriteriaSpcSummaryTable.tsx`.
- `@google/generative-ai`: còn 7 file AI service static import trực tiếp thay vì dùng `geminiClientLoader`.

---

## 3. Phân bổ `any` và `console.*` theo Thư mục `src/`

| Thư mục          | Files |  Lines | `any` | `console.*` |
| ---------------- | ----: | -----: | ----: | ----------: |
| `services`       |    98 | 23,455 |   375 |          71 |
| `pages`          |   119 | 36,772 |   355 |          58 |
| `domain`         |    43 | 15,584 |   251 |           5 |
| `domains`        |   118 |  7,710 |   155 |          16 |
| `components`     |    49 | 14,340 |    98 |          13 |
| `store`          |    11 |  2,361 |    87 |          10 |
| `workflow`       |    30 |  5,878 |    80 |          12 |
| `hooks`          |    34 |  5,834 |    75 |          24 |
| `utils`          |    25 |  4,277 |    37 |          11 |
| `repositories`   |    51 |  2,225 |    26 |           4 |
| `constants`      |     2 |    168 |     8 |           0 |
| `types`          |    15 |  1,499 |     3 |           0 |
| `(root)`         |     5 |    654 |     1 |           0 |
| `lib`            |     4 |    246 |     1 |           1 |
| `providers`      |     1 |    264 |     0 |           1 |
| `schemas`        |     4 |    145 |     0 |           0 |
| `infrastructure` |     1 |     23 |     0 |           0 |

---

## 4. Top 12 File Lớn Nhất (phục vụ GĐ 4)

| File                                                                | Số dòng |
| ------------------------------------------------------------------- | ------: |
| `src/components/features/CoAReport.tsx`                             |   1,508 |
| `src/pages/qa/test-result-form/hooks/useTestResultAIIntegration.ts` |   1,399 |
| `src/services/ai/geminiService.ts`                                  |   1,318 |
| `src/services/dataConsistencyService.ts`                            |   1,303 |
| `src/components/features/AIAssistantChat.tsx`                       |   1,271 |
| `src/services/ai/tccsOcrService.ts`                                 |   1,265 |
| `src/domain/test-result/testResultStatusResolver.ts`                |   1,257 |
| `src/pages/system/SettingsPage.tsx`                                 |   1,231 |
| `src/workflow/handlers/batchWorkflowHandlers.ts`                    |   1,225 |
| `src/pages/qa/LaboratoryManagementPage.tsx`                         |   1,188 |
| `src/utils/aiMapping.ts`                                            |   1,167 |
| `src/pages/qa/TCCSFormPage.tsx`                                     |   1,158 |
