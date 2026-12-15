# 📘 TỔNG QUAN TOÀN DIỆN HỆ THỐNG PQM (PRODUCT QUALITY MANAGEMENT)

> **Phiên bản tài liệu:** 11.123.0-OPTIMIZE-CACHE-GATES-AND-HISTORICAL-SEARCH  
> **Cập nhật lần cuối:** 2026-12-15  
> **Dự án:** Hệ thống Quản lý Chất lượng Sản phẩm & Theo dõi Kiểm nghiệm (Lean PQM)

---

## 🚨 0. QUY TẮC CỐT LÕI DÀNH CHO AI ASSISTANT (BẮT BUỘC TUÂN THỦ)

1. **Quét file này đầu tiên**: Mỗi khi bắt đầu một phiên làm việc, AI phải nắm toàn bộ kiến trúc, mô hình dữ liệu, phân hệ chức năng và luồng triển khai trong file này.
2. **Tự động cập nhật**: Mỗi khi có bất kỳ thay đổi nào trong dự án (thêm component, sửa logic, thêm route, đổi schema dữ liệu, thêm AI tool, tối ưu performance, v.v.), AI **BẮT BUỘC** phải cập nhật lại file này ngay sau khi hoàn thành nhiệm vụ để phản ánh trạng thái mới nhất của ứng dụng.
3. **Nhật ký thay đổi (Changelog)**: Ghi lại tóm tắt nội dung vừa cập nhật ở phần cuối tài liệu kèm ngày tháng.
4. **Xuất FULL_SOURCE_CODE sau Deploy & Push**: Chạy `npm run export:source` sau mỗi lần deploy Firebase và push Git.
5. **Tuân thủ tuyệt đối Master Workflow & Nguyên tắc kiến trúc**: **Không được thay đổi hoặc diễn giải khác với các nguyên tắc và workflow đã định nghĩa trong thư mục [`docs/workflow/`](file:///e:/7%20PQM/docs/workflow/README.md) (đặc biệt là [`docs/workflow/PQM_SYSTEM_WORKFLOW_MASTER.md`](file:///e:/7%20PQM/docs/workflow/PQM_SYSTEM_WORKFLOW_MASTER.md)); nếu source code hiện tại mâu thuẫn với Master Workflow, phải báo cáo mâu thuẫn trước khi sửa.**

---

## 1. GIỚI THIỆU VÀ MỤC TIÊU DỰ ÁN

**PQM (Product Quality Management)** là hệ thống quản lý chất lượng chuyên sâu dành cho ngành sản xuất y tế / dược phẩm / công nghệ sinh học (V-Biotech).

### Mục tiêu chính:

- Quản lý toàn diện vòng đời sản phẩm: từ Hồ sơ sản phẩm, Tiêu chuẩn cơ sở (TCCS), Công thức định lượng, Nguyên liệu, Lô sản xuất đến Phiếu kiểm nghiệm (Test Results).
- Tự động hóa đánh giá Đạt/Không đạt theo tiêu chuẩn kỹ thuật (định lượng hoạt chất, chỉ tiêu an toàn, vi sinh, cảm quan).
- Xuất phiếu phân tích thành phẩm (Certificate of Analysis - CoA) chuẩn hóa có mã QR xác thực.
- Phân tích xu hướng chất lượng (Trend Analysis), SPC ($C_p, C_{pk}, P_p, P_{pk}$ & 8 quy tắc Nelson), cảnh báo sớm các bất thường (Quality Alerts).
- **Hệ thống Đánh giá Chất lượng Tất định (Deterministic Quality Evaluation Engine)**: Chuẩn hóa 4 trạng thái Canonical (`PASS` | `FAIL` | `PENDING` | `UNKNOWN`), tách bạch ranh giới giữa Đánh giá chỉ tiêu (`CriterionEvaluator`), Quy tắc thay thế (`AlternateRuleEvaluator`), và Trạng thái tổng thể (`OverallResultEvaluator`). UI chỉ tiêu thụ kết quả, không tự diễn giải lại trạng thái Đạt/Không đạt.
- **Kiến trúc Quy tắc Thay thế Thống nhất 5 Tầng (Unified 5-Tier Alternate Testing Rules Engine)**: Chuẩn hóa `AlternateRuleResolver` làm Single Source of Truth (SSoT) cho các quy tắc thay thế (`FAIL_RETRY` và `CONDITIONAL_CHECK`). Khắc phục triệt để lỗi đánh rớt sai khi thiếu kết quả phụ (bảo toàn `PENDING`), loại bỏ việc ẩn chỉ tiêu phụ trên UI (`visibleCriteria.filter` -> hiển thị 100% chỉ tiêu với badge `MIỄN KIỂM`, `CHỜ KẾT QUẢ`, `ĐẠT (THAY THẾ)`), tự động sinh ghi chú quy tắc trên TCCS Form & Detail, đồng bộ hóa niêm phong qua `EvaluationSnapshot` loại bỏ logic nội suy duplicate trên CoA/Phiếu in.
- **Niêm phong Toàn vẹn Dữ liệu ALCOA+ (Cryptographic Evaluation Snapshot)**: Sử dụng mã băm chuẩn hóa **SHA-256** (FIPS 180-4 compliant 64-character hex) với serialization có sắp xếp key đệ quy (canonical JSON) bao phủ toàn diện 12 trường dữ liệu cốt lõi, bảo đảm tính bất biến (immutability) và khả năng đối chiếu toàn vẹn ALCOA+.
- **Cơ Chế Phát Hiện Stale Snapshot & Tự Động Tái Tạo Niêm Phong (Evaluation Snapshot Stale Detection & Auto-Rebuild Engine)**: Khắc phục triệt để lỗi người dùng thêm/sửa/xóa chỉ tiêu trên PKN nhưng CoA vẫn giữ snapshot cũ; thiết lập `isEvaluationSnapshotStale` và `buildEvaluationFingerprint` kiểm soát 10 trường hợp dữ liệu nguồn biến thiên (số lượng chỉ tiêu, tên, giá trị, PASS/FAIL, thứ tự, TCCS ID, TCCS version, engine version, foreign keys); tự động tính toán lại canonical overallStatus và rebuild snapshot mới trên phiếu DRAFT; bảo vệ tuyệt đối không overwrite hồi cứu lịch sử của phiếu `APPROVED` / `RELEASED` theo ALCOA+ và 21 CFR Part 11; chặn (BLOCK) CoA chính thức nếu snapshot bị stale hoặc can thiệp, cấm tuyệt đối việc tự ý ghép dữ liệu `snapshot + res.results`.
- **Hệ thống Kiểm soát & Hàn gắn Toàn vẹn Dữ liệu (Data Consistency & Auto-Healing Engine)**: Tự động rà soát 6 nhóm toàn vẹn liên kết thực thể; rào chắn không cho Auto-Heal tự ý sửa đổi phiếu đã phê duyệt (`APPROVED`/`FINAL`/`RELEASED`), bổ sung Post-Heal Invariant Verification và quản lý trạng thái nạp dữ liệu rõ ràng (`CollectionLoadState`).
- **Unified Entity Relationship Graph (`useDataGraph.ts`)**: Mạng lưới liên kết 2 chiều hoàn chỉnh cho toàn bộ các thực thể dữ liệu trong hệ thống.
- **Hệ thống Phân tích Đa Dược điển Động (`pharmacopoeiaService.ts`)**: Quản lý 31+ tiêu chuẩn DĐVN V, USP, BP trực tiếp trên Firebase RTDB (`pharmacopoeia_standards/`), cho phép QA CRUD động và tích hợp ngữ cảnh vào AI.
- **AI Intelligence Suite 2.0 & Intelligent PDF OCR Pipeline (VIBECODE-AI-PDF-01)**: Tự động phân tích PDF với kiến trúc định tuyến thông minh (Smart Pipeline Routing): trích xuất trực tiếp Text Layer cho tài liệu số (`NATIVE_TEXT`) không cần render Canvas (tiết kiệm 60-80% thời gian & RAM), render chọn lọc (`MIXED_PDF`), hoặc Canvas High-DPI 250 DPI chuẩn hóa cho bản scan (`SCANNED_IMAGE`). Xử lý tài liệu nhiều trang bằng Bounded Concurrency (Worker Pool = 2) sau khi Trang 1 thiết lập ngữ cảnh tài liệu, bảo đảm 100% thứ tự trang, số 0, dấu so sánh (`≤`, `<`) và đơn vị đo phức tạp. Tự học khớp nối chỉ tiêu, truy vấn ngôn ngữ tự nhiên, dự báo động học suy giảm hạn dùng ICH Q1A và bộ nhớ đệm ngữ nghĩa tiết kiệm token API.
- **Hệ thống phím tắt & Command Palette (`Ctrl+K`)**: Tìm kiếm tức thì và điều hướng siêu tốc trên toàn bộ hệ thống.
- **Củng Cố Toàn Diện Vòng Đời Lô & Toàn Vẹn Dữ Liệu GMP / 21 CFR Part 11 (`BatchReleaseDecisionService`)**: Chuẩn hóa Single Source of Truth cho 7 Release Gates (Fail-Closed, loại bỏ triệt để bypass cờ `conditionsMet`), cơ chế phân giải quan hệ Canonical Batch-TestResult (`resolveBatchTestRelationship`), khóa auto-heal ngầm, thẩm tra chữ ký điện tử SHA-256 thực thụ, giao dịch nguyên tử Firebase OCC (`releaseBatchWithTransaction`), và chống trùng lặp Outbox Audit Queue ALCOA+.

---

## 2. KIẾN TRÚC CÔNG NGHỆ & MÔI TRƯỜNG TRIỂN KHAI

### 2.1. Tech Stack

- **Frontend Core**: React 19, TypeScript (~5.8), Vite (v6), TailwindCSS v3, Motion (`motion/react` v14 - Animated Primitives & Micro-interactions).
- **Form Management & Validation (v5.3.0)**: `react-hook-form` + `zod` + `@hookform/resolvers` (Uncontrolled state, loại bỏ giật lag khi gõ phím, Schema validation type-safe chặn lỗi trước khi chạm Firebase; hỗ trợ hybrid trong `useForm.ts` và `useZodForm.ts`).
- **Server State Management (v5.3.0)**: `@tanstack/react-query` v5 (`src/lib/queryClient.ts` cấu hình `staleTime: 5m`, `gcTime: 30m`, background deduplication, custom query hooks trong `src/hooks/queries/`).
- **Client & UI State**: Zustand (tách biệt `useAppStore` với 6 modular domain slices cho client cache & `useUIStore` cho giao diện/preferences/theme).
- **Bundle Optimization & Dynamic Imports (v5.3.0)**: Tách chunk Rollup chuyên biệt (`vendor-react`, `vendor-ui`, `vendor-charts`, `vendor-firebase`) và nạp động on-demand cho các thư viện nặng (`xlsx` qua `excelExporter.ts`, `pdfjs-dist` qua `pdfProcessor.ts`, `@google/generative-ai` qua `geminiClientLoader.ts`, `tesseract.js`).
- **AI Semantic Caching (v5.3.0)**: `semanticCacheService.ts` (Multi-tier L1 in-memory + L2 LocalStorage, chuẩn hóa câu hỏi, loại bỏ stop-words, bóc dấu tiếng Việt, so khớp độ tương đồng ngữ nghĩa Dice token $\ge 0.88$, TTL 1 giờ, phản hồi tức thì 50ms và tiết kiệm token Gemini).
- **Git Hooks & Quality Gate (v5.3.0)**: `husky` + `lint-staged` tự động chạy Prettier format, `npm run workflow:guard` (kiểm tra ranh giới kiến trúc 746 files) và `tsc --noEmit` chặn mã lỗi trước khi commit.
- **Backend / BaaS & Server Authority**: Firebase Spark (Free Plan: RTDB, Authentication, Hosting, Storage). External Node.js Backend Authority (`backend/`: Express, TypeScript, Firebase Admin SDK) chịu trách nhiệm độc quyền tạo Chữ ký điện tử 21 CFR Part 11, xác thực Firebase ID Token, kiểm tra `auth_time <= 300s`, RBAC, canonical SHA-256 checksum, OCC, Idempotency (`/release_commands`), thẩm định 7 Release Gates và xuất xưởng Lô nguyên tử; KHÔNG sử dụng Firebase Cloud Functions / Blaze.
- **Trí tuệ nhân tạo (AI)**: Google Generative AI SDK (`@google/generative-ai` - Gemini 3.8 Flash/Pro làm chuẩn mặc định, kèm rào chắn chuyển tiếp an toàn cho mô hình tiền nhiệm) tích hợp qua `AIGateway.ts` với 17 tool modules độc lập.
- **Xử lý PDF client-side**: `pdfjs-dist` (Render PDF nhiều trang sang ảnh JPEG Canvas tối ưu dung lượng, chunking thông minh, và trích xuất trực tiếp Native Text Layer).
- **Trực quan hóa & Báo cáo**: Recharts (Biểu đồ xu hướng, phân bố), QRCode React, SheetJS/XLSX (Xuất Excel đa phân hệ).
- **Kiểm thử**: Vitest (Unit & Integration Test - 213 test files, 1.971 tests passed 100% bao gồm 12 OCR test suites với 114 tests), Playwright (E2E Test - 11 tests passed 100%).
- **CI/CD Tự động hóa**: GitHub Actions Pipeline (`.github/workflows/ci-cd.yml`): Quality Gate (Workflow Boundary Guard, Typecheck, Backend Build/Test, Rules Audit, Vitest) -> Playwright E2E -> Build & Deploy Firebase Hosting & RTDB Rules (Không deploy Cloud Functions).

### 2.2. Kiến trúc Triển khai (Deployment Rules)

- **Môi trường Sản xuất**: Firebase Hosting (`https://v-biotech.web.app`) | Project ID: `v-biotech`.
- **Cấu hình Base URL**:
  - Khi build Firebase: `base = '/'` (phục vụ từ root).
  - Khi chạy local: `base = './'`.
- **GitHub**: Chỉ dùng để **sao lưu mã nguồn**. Không dùng GitHub Pages.
- **Quy trình Deploy chuẩn**:
  ```bash
  npm run build
  npx firebase deploy --only hosting
  # Hoặc dùng script: npm run deploy
  ```

---

## 3. MÔ HÌNH DỮ LIỆU & SCHEMA (DATA ARCHITECTURE)

Dữ liệu được lưu trữ trên Firebase Realtime Database với cấu trúc JSON tối ưu và đồ thị liên kết chặt chẽ:

```mermaid
erDiagram
    Product ||--o{ TCCS : "has versions (productId, isActive)"
    Product ||--o{ ProductFormula : "1-to-1 formula (productId)"
    Product ||--o{ Batch : "manufactures (productId)"
    Batch ||--o{ TestResult : "tested by (batchId)"
    Batch ||--o{ TCCS : "bound standard (tccsId)"
    RawMaterial ||--o{ ProductFormula : "materialId linkage"
    RawMaterial ||--o{ MasterCriterion : "linkedMaterialId"
    MasterCriterion ||--o{ TCCS : "standardizes criteria (masterCriterionId)"
    TCCS ||--o{ CriteriaAlias : "aliases history (tccsId)"
    TCCS ||--o{ ProductFormula : "criteria alignment"
```

### 3.1. Chi tiết các Thực thể (Entities):

1. **Product (`products/`)**:
   - `id`, `code`, `name`, `group`, `registrationNo`, `registrationDate`, `registrant`, `status` (`ACTIVE` | `DISCONTINUED` | `RECALLED`), `description`, `imageUrl`.
2. **TCCS - Tiêu chuẩn cơ sở (`tccsList/`)**:
   - `id`, `productId`, `code`, `issueDate`, `isActive`, `packaging`, `storage`, `shelfLife`, `standardRefs`.
   - `mainQualityCriteria`: Danh sách chỉ tiêu chất lượng chính (Tên, Đơn vị, Min, Max, Kiểu `NUMBER`/`TEXT`, `declaredContent`, `calculationBasis`, `masterCriterionId`).
   - `safetyCriteria`: Danh sách chỉ tiêu an toàn (vi sinh, kim loại nặng...).
   - `alternateRules`: Quy tắc kiểm tra bổ sung / kiểm tra lại khi không đạt (`FAIL_RETRY`, `CONDITIONAL_CHECK`).
3. **ProductFormula - Công thức sản phẩm (`productFormulas/`)**:
   - `id`, `productId`, `ingredients` (Hàm lượng công bố, hàm lượng nguyên tố, liên kết `materialId`), `excipients` (Tá dược), `sensory`, `packaging`, `storage`, `shelfLife`.
4. **RawMaterial - Danh mục nguyên liệu (`rawMaterials/`)**:
   - `id`, `code` (mã quản lý nguyên liệu nội bộ: `NL-GINKGO-01`...), `name` (tên gốc/chuẩn quốc tế), `aliases` (các tên gọi khác, tên thương mại, tên viết tắt), `category` (`ACTIVE` | `EXCIPIENT` | `OTHER`), `standard` (tiêu chuẩn áp dụng: DĐVN V, USP, Ph.Eur, BP, TCCS-NSX...), `casNumber` (mã định danh hóa chất quốc tế CAS), `description`.
5. **Batch - Lô sản xuất (`batches/`)**:
   - `id`, `productId`, `tccsId`, `batchNo`, `mfgDate`, `expDate`, `theoreticalYield`, `actualYield`, `yieldUnit`, `packaging`, `status` (`PENDING` | `TESTING` | `RELEASED` | `REJECTED`), `rejectReason`, `progressPercent`.
6. **TestResult - Phiếu kiểm nghiệm (`testResults/`)**:
   - `id`, `batchId`, `labId` (khóa ngoại liên kết `TestingLaboratory`), `labName` (tên đơn vị chuẩn hóa), `testDate`, `overallStatus` (`PASS` | `FAIL` | `PENDING` | `UNKNOWN`), `notes`, `attachments` (file đính kèm Drive/Firebase).
   - `results`: Mảng các `TestResultEntry` { `criteriaName`, `value`, `isPass: boolean | null`, `isExtra`, `unit`, `limit` }.
   - `evaluationSnapshot`: Niêm phong toàn vẹn ALCOA+ với `evaluationHash` (SHA-256 FIPS 180-4 64-hex), gắn kết chặt chẽ `tccsId` và `tccsVersion`, ngăn chặn tái diễn giải sai lệch đối với dữ liệu lịch sử.
   - _Lưu ý_: Trường `batch` và `laboratory` là Virtual Join trên UI, không lưu thừa vào RTDB.
7. **CriteriaAlias - Ánh xạ tên chỉ tiêu (`criteriaAliases/`)**:
   - Đảm bảo tương thích ngược khi TCCS đổi tên chỉ tiêu mà các phiếu kiểm nghiệm cũ vẫn đối chiếu chính xác.
8. **AILearnedMapping (`aiLearnedMappings/`)**:
   - Học máy từ người dùng: Ghi nhớ các cặp tên chỉ tiêu viết tắt/OCR -> Tên chuẩn hệ thống (`originalName` ➔ `systemName`, `frequency`).
9. **PharmacopoeiaStandard (`pharmacopoeia_standards/`)**:
   - Lưu trữ 31+ quy cách chỉ tiêu DĐVN V, USP, BP động phục vụ kiểm định và gợi ý AI.
10. **SemanticCache (L1 Memory + L2 `localStorage`)**:
    - Bộ nhớ đệm ngữ nghĩa NLP, lưu trữ các truy vấn kèm phản hồi, hash ngữ nghĩa và thời gian hết hạn TTL.
11. **TestingLaboratory - Danh mục đơn vị kiểm nghiệm (`testing_laboratories/`)**:
    - `id`, `code` (`QUATEST3`, `CASE`, `NIFC`, `EUROFINS`, `PASTEUR`, `INTERNAL`...), `canonicalName`, `aliases` (mảng tên gọi tắt/viết khác), `type` (`EXTERNAL` | `INTERNAL`), `description`, `isActive`.
    - Quản lý Master Data phục vụ chuẩn hóa đầu vào Combobox, gợi ý AI Prompt động, và gom nhóm chuẩn xác cho biểu đồ xu hướng SPC.
12. **MasterCriterion - Danh mục Chỉ tiêu Kiểm nghiệm Master Data (`master_criteria/`)**:
    - `id`, `canonicalName` (tên chỉ tiêu chuẩn hóa toàn hệ thống), `category` (`QUALITY` | `SAFETY` | `MICROBIO` | `SENSORY`), `defaultUnit`, `type` (`NUMBER` | `TEXT`), `linkedMaterialId` (khóa ngoại liên kết `RawMaterial`), `defaultCalculationBasis` (`DECLARED` | `ELEMENTAL`), `description`, `isActive`.
    - Giải quyết triệt để vấn đề phân mảnh chuỗi tên do lỗi gõ máy, chuẩn hóa gợi ý Autocomplete trong TCCS Form, cung cấp khóa Group By bất biến cho biểu đồ SPC/Analytics và nạp danh mục canonical động cho AI Gemini OCR Extraction Prompt.

---

## 4. PHÂN QUYỀN & XÁC THỰC (AUTH & ROLES)

Hệ thống quản lý người dùng với cơ chế phân quyền RBAC đa cấp độ chuẩn GMP & ALCOA+ qua Firebase Auth & RTDB (`users/` và `users/admins/`):

- **`ADMIN` (Quản trị viên tối cao)**:
  - **Được thực hiện 100% tất cả các chức năng trong toàn bộ hệ thống**.
  - Cơ chế nhận diện Admin kép (`role === 'ADMIN'` hoặc cờ `isAdmin === true` trong `users/admins/`).
  - Toàn quyền quản trị tài khoản người dùng (phân bổ bất kỳ vai trò nào trong 8 vai trò, xóa tài khoản).
  - Toàn quyền quản lý Master Data: Thêm/sửa/xóa sản phẩm, TCCS, công thức, nguyên liệu, chỉ tiêu & alias, tiêu chuẩn dược điển.
  - Toàn quyền ký duyệt xuất xưởng Lô (Release Batch), từ chối Lô (Reject), sửa Lô trực tiếp từ trang chi tiết hoặc danh sách.
  - Toàn quyền phê duyệt phiếu kiểm nghiệm, ban hành CoA, thẩm định/đóng hồ sơ Sai lệch CAPA và Kiểm soát thay đổi CR.
  - Toàn quyền cấu hình hệ thống, AI model, xem và xuất toàn bộ Audit Trail.
- **`QA` (Quality Assurance)**: Ký duyệt xuất xưởng Lô, ban hành CoA, phê duyệt TCCS/công thức, đóng Sai lệch CAPA & Thay đổi CR.
- **`QC` (Quality Control)**: Soát xét kết quả kiểm nghiệm, cảnh báo OOS, theo dõi xu hướng SPC, in chứng nhận CoA.
- **`LAB` (Kiểm nghiệm viên - Analyst)**: Tạo và nhập kết quả kiểm nghiệm (OCR Canvas AI), đính kèm dữ liệu phân tích.
- **`PRODUCTION` (Sản xuất)**: Đăng ký tạo Lô sản xuất, cập nhật sản lượng thực tế, hạn dùng và quy cách đóng gói.
- **`USER` (Nhân viên nghiệp vụ)**: Tương thích ngược: Được tạo Lô sản xuất và nhập kết quả kiểm nghiệm.
- **`VIEWER` (Quan sát viên / Thanh tra)**: Chỉ xem báo cáo, tra cứu hồ sơ 360° và chứng chỉ CoA (quyền Read-Only).
- **`GUEST` (Khách chờ duyệt)**: Tài khoản mới đăng ký chưa được cấp quyền, chỉ truy cập trang `/welcome`.

---

## 5. CẤU TRÚC PHÂN HỆ VÀ ROUTING

Hệ thống được tổ chức thành 7 phân hệ lớn:

| Phân hệ               | Route chính                                                                                           | Mô tả chức năng                                                                                               |
| :-------------------- | :---------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------ |
| **Auth**              | `/login`, `/signup`, `/forgot-password`, `/welcome`, `/unauthorized`                                  | Đăng nhập, phân quyền, cấp quyền truy cập.                                                                    |
| **Batches**           | `/batches`, `/batches/new`, `/batches/:id`, `/batches/:id/edit`, `/batches/360/:id`                   | Quản lý Lô sản xuất, tiến độ, duyệt xuất xưởng, chế độ 360° Hub.                                              |
| **Products**          | `/products`, `/products/new`, `/products/:id`, `/products/360/:id`, `/materials`, `/product-formulas` | Quản lý Hồ sơ sản phẩm, Trung tâm Nguyên liệu & Thành phần (Material Hub 3-Tab), Công thức định lượng.        |
| **QA / Testing**      | `/test-results`, `/test-results/new`, `/test-results/:id/edit`, `/tccs`, `/criteria`, `/laboratories` | Nhập kết quả kiểm nghiệm (OCR AI), TCCS, Quản lý Chỉ tiêu & Alias, Quản lý Đơn vị Kiểm nghiệm (Laboratories). |
| **Compliance**        | `/deviations`, `/change-control`                                                                      | Quản lý sai lệch CAPA, kiểm soát thay đổi chuẩn GMP-WHO.                                                      |
| **Quality Analytics** | `/dashboard`, `/trend-analysis`, `/alerts`, `/quality-summary-report`                                 | Dashboard phân tích xu hướng, SPC ($C_{pk}$), cảnh báo rủi ro, Báo cáo tổng hợp PQR.                          |
| **Public / Reports**  | `/test-results/print/:id`, `/verify/:id`                                                              | Xem & in ấn CoA chuẩn hóa, Trang quét mã QR xác thực chứng chỉ.                                               |
| **System**            | `/settings`, `/users`, `/audit-logs`                                                                  | Cấu hình Google Drive, Dược điển động, cài đặt Model AI, Nhật ký kiểm toán (Audit Log ALCOA+).                |

---

## 6. HỆ THỐNG TRÍ TUỆ NHÂN TẠO (AI INTELLIGENCE SUITE 2.0)

Hệ thống AI dựa trên Google Gemini với 17 tool modules độc lập, kiến trúc đa cấp độ và bộ nhớ đệm ngữ nghĩa Semantic Cache:

1. **OCR & Extraction (Cấp độ 1)**:
   - **Xử lý PDF nhiều trang (Canvas Rasterizer + Smart Chunking)**: Chuyển đổi từng trang PDF sang ảnh JPEG tối ưu (1600px, 0.85 quality) bằng Canvas + `pdfjs-dist` (nạp động on-demand). Phân đoạn thông minh 3 trang/lượt.
   - **Batch Scan & Streaming Progress**: Quét hàng loạt, streaming tiến độ real-time trên UI, tự động chuyển đổi mô hình dự phòng `gemini-2.5-flash` ➔ `gemini-2.0-flash` khi gặp lỗi 429/503.
2. **Semantic Mapping & Auto-evaluation (Cấp độ 2)**:
   - Đối chiếu chỉ tiêu tiếng Anh/Việt qua từ điển `PHARMA_TERM_DICTIONARY` và thuật toán Dice Coefficient/fuzzy semantic matching.
3. **Self-Learning & Action Agents (Cấp độ 3)**:
   - Ghi nhận phản hồi người dùng vào `aiLearnedMappings`.
   - Action Tools chuẩn hóa (`src/services/ai/tools/`): 17 modules chuyên biệt được điều phối qua Gateway.
4. **Active & Autonomous Self-Learning (Cấp độ 4)**:
   - Tự động học từ các ánh xạ nhận diện tin cậy cao; tổng hợp insight chất lượng chủ động (**AI Morning Briefing**).
5. **PQM AI Specialized GMP Modules (Cấp độ 5)**:
   - **Directional Lab Bias Engine**: So sánh song song 2 phiếu kiểm nghiệm, thuật toán Censored Data %RPD ($L/2$), tính chỉ số Bias và khuyến nghị QA.
   - **Voice-to-Data Input**: Nhận diện giọng nói chuẩn hóa vào bảng kiểm nghiệm.
   - **Stability Prediction Engine**: Dự báo suy giảm ICH Q1A, tính $k$, $R^2$ và ước tính hạn dùng sớm ($t_{90}$).
   - **ALCOA+ Data Integrity Watchdog**: Giám sát nhật ký kiểm toán và chấm điểm Data Integrity Score (0-100).
6. **Semantic Caching Engine (`semanticCacheService.ts`)**:
   - **Multi-tier Caching**: L1 RAM + L2 `localStorage` với cơ chế kiểm tra TTL 1 giờ.
   - **Semantic Similarity Matching**: Chuẩn hóa câu hỏi NLP, bóc dấu tiếng Việt, loại bỏ stop words, đo lường độ tương đồng Dice $\ge 0.88$.
   - **Token & Latency Optimization**: Giảm thời gian phản hồi từ 5s xuống 50ms cho các câu hỏi phổ biến, tiết kiệm 100% token Gemini.

---

## 7. QUẢN LÝ STATE, TANSTACK QUERY & DATA HYGIENE

- **TanStack Query (`@tanstack/react-query` v5) — Single Source of Truth**:
  - Quản lý 100% Server State: caching, deduplication, background revalidation, optimistic mutations.
  - Tách bạch hoàn toàn khỏi Zustand: các thực thể nghiệp vụ (products, batches, tccsList, testResults, formulas, materials, aliases, mappings) được cung cấp duy nhất qua các hook chuyên dụng trong `src/hooks/queries/` (`useProductQueries`, `useBatchQueries`, `useTCCSQueries`, `useTestResultQueries`).
  - `useDataGraph` được tái cấu trúc nạp dữ liệu hoàn toàn từ TanStack Query hooks, triệt tiêu nguy cơ out-of-sync và tiết kiệm 50% RAM trình duyệt.
  - Cấu hình chuẩn mực: `staleTime: 5 phút`, `gcTime: 30 phút`, `refetchOnWindowFocus: false`, `networkMode: 'offlineFirst'`.
- **Zustand (`useAppStore` & `useUIStore`) — Strictly Client State**:
  - `useAppStore`: Tước bỏ quyền quản lý Server State thực thể; chỉ tập trung vào Client State thuần túy: `authSlice` (phiên đăng nhập, phân quyền, mật khẩu) và `systemSlice` (sync status, toasts, alert UI, backup/restore flags).
  - `useUIStore`: Quản lý giao diện, Theme (Dark/Light), Sidebar, Filters, và User Preferences.
- **Server-side Pagination & Query Engine (`BaseFirebaseRepository.ts`)**:
  - Loại bỏ hoàn toàn cơ chế In-Memory "Phân trang giả" (`findAll().slice()`).
  - Triển khai truy vấn phân trang và lọc thực tế từ phía Server Firebase RTDB bằng `query`, `orderByChild`, `equalTo`, `limitToFirst`, `limitToLast`, `startAt`, `endAt`, hỗ trợ cursor-based pagination cho các tập dữ liệu lớn (> 10.000 bản ghi).
- **Phân rã Biểu mẫu Phức tạp (Modular Form Architecture)**:
  - Phân rã `TCCSFormPage.tsx` (từ 1.257 dòng xuống < 300 dòng coordinator) thành 4 sub-components độc lập trong `src/pages/qa/tccs-form/` (`TccsGeneralSection`, `TccsMainCriteriaTable`, `TccsSafetyCriteriaTable`, `TccsAlternateRulesSection`).
  - Phân rã `ProductFormulaFormPage.tsx` (từ 800 dòng xuống < 250 dòng coordinator) thành 4 sub-components trong `src/pages/qa/formula-form/` (`FormulaProductSelect`, `FormulaIngredientsTable`, `FormulaExcipientsTable`, `FormulaSensorySection`).
  - Sử dụng Uncontrolled inputs kết hợp Zod schema validation (`formulaSchema`, `tccsSchema`, `testResultSchema`) ngăn chặn 100% hiện tượng lag gõ phím và chặn đứng dữ liệu sai trước khi gửi lên Firebase.
- **Chuẩn hóa Luồng Offline First (`@tanstack/react-query-persist-client`)**:
  - Thay thế hoàn toàn cơ chế `offlineMutationQueue.ts` tự chế bằng module chính thức `@tanstack/react-query-persist-client` kết hợp `@tanstack/query-sync-storage-persister`.
  - Hỗ trợ offline mutations với `networkMode: 'offlineFirst'`, tự động khôi phục và gửi lại các thay đổi bị tạm dừng (`resumePausedMutations`) ngay khi thiết bị kết nối mạng trở lại (`window.addEventListener('online')`).
  - `SyncIndicator` trong `AppProvider.tsx` cập nhật trạng thái thời gian thực thông qua `useIsMutating()` và `useIsFetching()`.
- **`storageService.ts`**:
  - Tự động dọn dẹp ảnh và file đính kèm trên Firebase Storage khi cascade delete, triệt tiêu tập tin mồ côi.

### 7.1. Chuẩn hóa Vòng đời Vận hành & Trải nghiệm Người dùng (Operational UX & Reliability Hardening - v5.4.0)

Hệ thống thiết lập chuẩn mực kiến trúc khép kín cho toàn bộ các quy trình nhập liệu, kiểm nghiệm và phê duyệt chất lượng (đặc biệt tại `TestResultFormPage` và `TCCSFormPage`) tuân thủ chuỗi 9 giai đoạn liên tục:

$$\text{Loading} \longrightarrow \text{Draft} \longrightarrow \text{AI} \longrightarrow \text{Form} \longrightarrow \text{Save} \longrightarrow \text{Offline} \longrightarrow \text{Sync} \longrightarrow \text{Error} \longrightarrow \text{Retry}$$

1. **Loading (`OperationalLoadingState.tsx`)**:
   - Skeleton loader mượt mà, đồng bộ ngôn ngữ thiết kế Linear/Tailwind UI với thông điệp ngữ cảnh ("Đang tải dữ liệu phiếu kiểm nghiệm...").
   - Cơ chế bảo vệ Timeout Guard (>10s) hiển thị nút **Thử lại tải dữ liệu**, triệt tiêu tình trạng treo spinner vô hạn khi mạng chập chờn.
2. **Draft (`useFormDraft.ts`, `OperationalDraftBanner.tsx`, `AutoSaveStatusBadge`)**:
   - **Loại bỏ 100% `window.confirm()`**: Xóa bỏ hoàn toàn popup chặn trình duyệt; thay bằng `OperationalDraftBanner` trực quan trên đầu form cho phép người dùng bấm `[Khôi phục bản nháp]` hoặc `[Bỏ qua & Xóa]` chủ động.
   - Lưu trữ bản nháp kèm metadata thời gian (`savedAt: ISO`) trong `localStorage` qua `${key}_meta`.
   - Huy hiệu `AutoSaveStatusBadge` hiển thị thời gian lưu nháp thời gian thực ("Đã lưu nháp lúc 14:20" / "Đang lưu nháp...").
3. **AI Ingestion (`OperationalAIBadge.tsx`, `useTestResultAIIntegration.ts`)**:
   - Tự động đánh dấu các trường do AI trích xuất bằng huy hiệu tím `OperationalAIBadge` (hoặc nhãn `isAiFilled` trong bảng chỉ tiêu).
   - Cơ chế nạp nháp AI ưu tiên (`consumeAIDraft`), tự động đối chiếu từ điển dược lý và chuẩn hóa tên chỉ tiêu.
4. **Form & Validation (`useZodForm.ts`, `criteriaEvaluation.ts`)**:
   - Uncontrolled form + Zod schema validation; tính toán tức thời kết quả Đạt / Không đạt / OOS.
   - Tự động xử lý quy tắc thay thế (Alternate Rules: Miễn kiểm chỉ tiêu phụ khi chỉ tiêu chính đạt).
   - Giám sát trạng thái chưa lưu (`beforeunload`) ngăn chặn người dùng vô tình đóng tab mất dữ liệu.
5. **Save (`useTestResultSave.ts`)**:
   - Khóa nút bấm và hiển thị spinner chống double-submit; cập nhật giao diện lạc quan (optimistic).
   - Tự động ghi vết Audit Trail ALCOA+ (`logAuditAction`) kèm email người dùng, định danh tài liệu và hành động.
6. **Offline (`OperationalOfflineBanner.tsx`)**:
   - Nhận diện trạng thái mất mạng qua `navigator.onLine` và sự kiện `offline`.
   - Hiển thị thanh thông báo `OperationalOfflineBanner` cam kết dữ liệu được lưu cục bộ an toàn kèm số lượng mutations đang chờ gửi.
   - Lưu trữ an toàn vào bộ nhớ ngoại tuyến mà không báo lỗi giả tạo.
7. **Sync (`SyncIndicator` in `AppProvider.tsx`)**:
   - Widget góc màn hình tích hợp popover drawer tương tác: hiển thị tình trạng mạng (Trực tuyến/Ngoại tuyến), số lượng mutations chờ gửi, số lượng query đang tải ngầm.
   - Nút **Đồng bộ ngay** (1-click trigger): kích hoạt tức thì `queryClient.resumePausedMutations()`, `queryClient.invalidateQueries()` và `goOnline(db)`.
8. **Error (`OperationalErrorBanner.tsx`, `normalizeOperationalError`)**:
   - Chuẩn hóa mọi dạng ngoại lệ (Firebase, Network, Zod, JS Error) thành thông điệp tiếng Việt dễ hiểu (`PERMISSION_DENIED` ➔ cảnh báo phân quyền ALCOA+, `NETWORK_ERROR` ➔ hướng dẫn kiểm tra mạng, `AI_ERROR` ➔ thông báo quá tải quota).
   - Triệt tiêu hoàn toàn thói quen nuốt lỗi âm thầm trong khối `catch`.
9. **Retry (`useOperationalWorkflow.ts`)**:
   - Nút **Thử lại** (Retry) ngữ cảnh gắn liền với `OperationalErrorBanner` và `OperationalLoadingState`, bảo toàn 100% dữ liệu đang nhập dở, không yêu cầu người dùng gõ lại.

### 7.2. Tái cấu trúc Kiến trúc Doanh nghiệp 9 Giai đoạn (P1 – P9 Enterprise Architecture Refactoring - v6.0.0)

Hệ thống đã hoàn tất đợt tái cấu trúc kiến trúc quy mô lớn nhất từ trước đến nay, tuân thủ nghiêm ngặt 20 nguyên tắc bất biến (Zero business rule changes, Zero Firebase schema breakage, Deterministic evaluation, TanStack Single Source of Truth, Granular delta sync, ALCOA+ historical snapshot, Precomputed $O(1)$ Data Graph, Offloaded search/analytics, Layering boundary enforcement):

```mermaid
flowchart TD
    UI[UI Presentation Layer\nPages & Components] --> Hooks[Application Hooks\nuseDataGraph, useTCCSQueries]
    Hooks --> Services[Application Services\nTestResultAppService, UserService]
    Services --> Domain[Domain Evaluation Engine\nQualityEvaluationEngine, CriterionEvaluator]
    Services --> Repos[Repository Layer\nFirebaseProductRepository, BaseRepository]
    Repos --> RQ[TanStack Query v5 Cache\nSingle Source of Truth]
    RQ <--> Sync[Granular Sync Engine\nonChildChanged / onChildAdded / onChildRemoved]
    Sync <--> FB[(Firebase Realtime Database)]
    Sync -.-> IDB[(IndexedDB Offline Cache\nGranular item update - No clear)]
```

#### Chi tiết 9 Giai đoạn (Phases P1 – P9):

1. **P1 — Data Architecture (Kiến trúc Dữ liệu & Chuẩn hóa Single Source of Truth)**:
   - Chuyển giao toàn bộ Server State cho **TanStack Query v5** làm Single Source of Truth.
   - Chuẩn hóa hệ thống query keys tập trung tại `src/constants/queryKeys.ts` (`products`, `batches`, `tccs`, `testResults`, `aliases`, `aiMappings`).
   - Xây dựng Repository chuẩn mực: `CriteriaAliasRepository`, `FirebaseCriteriaAliasRepository`, `AILearnedMappingRepository`, `FirebaseAILearnedMappingRepository`.
   - Giới hạn **Zustand** chỉ quản lý Client & UI State (Modal, Filter, Preferences, Theme, Navigation). Các slice thực thể cũ đóng vai trò Read-Through Cache Facade tương thích ngược, tự động đồng bộ từ TanStack Query.
2. **P2 — Granular Sync Engine (Cơ chế Đồng bộ Delta Thời gian thực)**:
   - Loại bỏ hoàn toàn cơ chế nạp toàn bộ danh mục (`onValue` tải lại 10.000 bản ghi).
   - Thiết lập Delta Listeners (`onChildChanged`, `onChildAdded`, `onChildRemoved`) trong `useFirebaseSync.ts`, chỉ cập nhật đúng thực thể bị thay đổi vào query cache.
   - Nâng cấp `offlineCache.ts`: Bổ sung `saveItemToCache` và `deleteItemFromCache`, tuyệt đối không xóa trắng và dựng lại toàn bộ IndexedDB (`store.clear()`) khi chỉ có một bản ghi biến động.
3. **P3 — Domain Quality Evaluation Engine (Bộ máy Đánh giá Chất lượng Miền nghiệp vụ)**:
   - Gom toàn bộ logic đánh giá phân mảnh về miền nghiệp vụ độc lập tại `src/domain/evaluation/`:
     - `QualityEvaluationEngine.ts`: Điều phối quy trình đánh giá toàn diện.
     - `CriterionEvaluator.ts`: Đánh giá từng chỉ tiêu định tính, định lượng, khoảng số, giới hạn phát hiện LOD (kèm hệ số pha loãng dilution factor), bảo vệ sai số dấu phẩy động epsilon ($10^{-9}$).
     - `AlternateRuleEvaluator.ts`: Xử lý quy tắc thay thế và miễn trừ chỉ tiêu phụ (`FAIL_RETRY`, `CONDITIONAL_CHECK`).
     - `OverallResultEvaluator.ts`: Tổng hợp trạng thái toàn diện (PASSED, FAILED, OOS, INCOMPLETE).
     - `ValueNormalizer.ts` & `SpecificationParser.ts`: Chuẩn hóa dữ liệu đầu vào và phân tích chuỗi quy cách chuẩn xác.
   - **Cam kết tuyệt đối**: Đánh giá 100% tất định (Deterministic), **trí tuệ nhân tạo (AI) KHÔNG BAO GIỜ được quyền quyết định Đạt / Không đạt**.
   - Các file cũ (`criteriaEvaluation.ts`, `evaluation.ts`, `testResultEvaluation.ts`) trở thành facade mỏng ủy quyền sang Domain Engine, bảo toàn 100% tính tương thích ngược với 72 parity test cases passed.
4. **P4 — ALCOA+ Evaluation Snapshot (Bảo toàn Toàn vẹn Lịch sử Đánh giá)**:
   - Bổ sung cấu trúc `EvaluationSnapshot` vào `TestResult`: Lưu trữ phiên bản engine (`engineVersion: '4.0.0-deterministic'`), `tccsId`, `tccsVersion`, `evaluatedAt`, `evaluatedBy`, `overallStatus`, `criterionResults[]`, `alternateUsed`, `reasons[]`, `warnings[]` và mã băm SHA-256 xác thực `evaluationHash`.
   - Đảm bảo tính bất biến ALCOA+: Khi TCCS thay đổi trong tương lai, kết quả kiểm nghiệm lịch sử đã phê duyệt không bao giờ bị tính toán lại sai lệch theo quy tắc mới.
5. **P5 — Optimized Data Graph (Tối ưu hóa Đồ thị Dữ liệu & Chỉ mục $O(1)$)**:
   - Tái cấu trúc `useDataGraph.ts`: Thay thế toàn bộ các vòng lặp quét tuyến tính $O(N)$ bằng hệ thống bảng chỉ mục băm $O(1)$:
     - Bảng tra cứu trực tiếp: `productsById`, `batchesById`, `batchesByBatchNo`, `tccsById`, `testResultsById`, `formulasByProductId`, `materialsById`.
     - Bảng liên kết nhóm: `batchesByProductId`, `batchesByTccsId`, `tccsByProductId`, `aliasesByTccsId`, `testResultsByBatchId`, `formulasByMaterialId`.
     - Hàm trích xuất tức thì: `getBatchesByProductId`, `getTestResultsByBatchId`, `getActiveTccsByProductId`, `getFormulaByProductId`.
   - Giảm thời gian khởi tạo liên kết đồ thị từ >120ms xuống **1.37ms** cho 3.600 thực thể.
6. **P6 — Search & Analytics Offloading (Chỉ mục Tìm kiếm Đảo & Xử lý SPC Tối ưu)**:
   - Xây dựng **Universal Inverted Index** (`src/services/core/universalSearchIndex.ts`): Băm từ khóa, hỗ trợ tìm kiếm toàn văn tiếng Việt không dấu, phân trang tức thì kết quả tìm kiếm với độ trễ < 8ms.
   - Xây dựng bộ gom nhóm thống kê SPC một lượt quét $O(N)$ (`aggregateBatchSPC` trong `spcEngine.ts`): Tính toán tức thời Mean, StdDev, Min, Max, $C_p, C_{pk}, P_p, P_{pk}$ cho hàng nghìn bản ghi chỉ trong 4ms.
7. **P7 — Quantitative Performance Benchmarks (Bộ Chỉ số Hiệu năng Đo lường Thực tế)**:
   - Thiết lập bộ benchmark tự động định lượng tại `src/benchmarks/performanceBenchmark.test.ts`:

| Chỉ số Hiệu năng Nghiệp vụ                     | Ngưỡng Mục tiêu | Kết quả Đo lường Thực tế | Đánh giá & Tăng tốc       |
| :--------------------------------------------- | :-------------- | :----------------------- | :------------------------ |
| **Đánh giá 1 chỉ tiêu (Criterion evaluation)** | < 1.0 ms        | **0.0110 ms**            | 🟢 **Vượt ~90x mục tiêu** |
| **Đánh giá chuỗi 100 chỉ tiêu liên tục**       | < 20.0 ms       | **1.462 ms**             | 🟢 **Vượt ~13x mục tiêu** |
| **Tìm kiếm Toàn văn Đảo (2.000 thực thể)**     | < 150.0 ms      | **7.575 ms**             | 🟢 **Vượt ~19x mục tiêu** |
| **Tổng hợp Thống kê SPC (1.000 phiếu)**        | < 100.0 ms      | **4.202 ms**             | 🟢 **Vượt ~23x mục tiêu** |
| **Khởi tạo Đồ thị Dữ liệu (3.600 thực thể)**   | < 100.0 ms      | **1.372 ms**             | 🟢 **Vượt ~72x mục tiêu** |

8. **P8 — Layering Boundary & Reliability Hardening (Chuẩn hóa Biên giới Kiến trúc Phân tầng)**:
   - Triệt tiêu 100% việc UI components truy cập trực tiếp Firebase SDK (`firebase/database`, `firebase/auth`, `firebase/storage`).
   - Xây dựng `src/services/userService.ts` quản lý người dùng, phân quyền và audit logs thay thế truy cập Firebase trực tiếp tại `UserManagement.tsx`, `SettingsPage.tsx`, `AccountPage.tsx`.
   - Refactor các trang và components: `CoAReportPage.tsx`, `CoAVerifyPage.tsx`, `AttachmentSection.tsx`, `ProductFormPage.tsx`, `BatchCriteriaHistory.tsx`, `OperationalOfflineBanner.tsx` chuyển sang gọi qua App Services & Repositories.
   - Thiết lập test tự động kiểm soát kiến trúc phân tầng tại `src/architecture/layeringBoundary.test.ts` đảm bảo không có vi phạm rò rỉ Firebase trong `src/pages/` và `src/components/`.
9. **P9 — Final Comprehensive Regression & Release Gate (Tổng kiểm định Hồi quy)**:
   - Toàn bộ **75 test suites (532 bài tests)** vượt qua 100% không một lỗi phát sinh.
   - TypeScript kiểm tra tĩnh (`npx tsc --noEmit`) đạt **0 lỗi**.
   - Production bundle build (`npm run build`) hoàn thành thành công trong **10.70s**.

### 7.3. Chuẩn hóa & Thử tải Toàn diện Kiến trúc Doanh nghiệp 15 Giai đoạn (P0 – P14 Enterprise Architecture Hardening - v6.1.0)

Hệ thống đã triển khai đầy đủ và kiểm chứng tự động toàn bộ 15 giai đoạn kiến trúc sản xuất (Enterprise Architecture Phases P0 – P14) tuân thủ triệt để phương châm _"Audit → Identify gap → Fix → Test → Benchmark → Regression"_ và 20 nguyên tắc bất biến:

1. **P0 — Baseline Check**: Kiểm chứng trạng thái xuất phát điểm với 100% test suites, không lỗi kiểu tĩnh và production build thành công.
2. **P1 — State Architecture Audit & Single Source of Truth**:
   - Triệt tiêu hiện tượng đồng bộ song song hai nguồn server state (`Firebase → Zustand` và `Firebase → TanStack Query`) trong `useFirebaseSync.ts`.
   - Chuyển đổi Zustand Slices (`productSlice`, `batchSlice`, `tccsSlice`, `testResultSlice`) thành _Read-Through Cache Facade_, tự động cập nhật từ các sự kiện `updated` của QueryCache.
   - Giới hạn hàm nạp `fetchAllTestResultsForDashboard` sử dụng `findRecent(200)` thay vì quét toàn bộ database `findAll()`.
3. **P2 — Firebase / Initial Load Strategy**:
   - Khắc phục điểm nghẽn tải 10k-100k bản ghi vào browser: Thêm `getInitialQuery` vào cấu hình `useFirebaseSync.ts`.
   - Với `testResults`, áp dụng `limitToLast(100)` cho initial snapshot, đảm bảo tải trang ban đầu ngay cả với cơ sở dữ liệu hàng trăm nghìn phiếu.
4. **P3 — Repository Compound Filter Optimization**:
   - Sửa đổi `BaseFirebaseRepository.ts`: Khi gặp bộ lọc kép (`filters.length > 1`), hệ thống truy vấn tập ứng viên chọn lọc (candidate subset) qua chỉ mục quan hệ thay vì tải toàn bộ collection `findAll()`.
5. **P4 — Evaluation Engine 18 Edge Cases Test Suite**:
   - Thiết lập bộ kiểm thử toàn diện `src/domain/evaluation/evaluationEdgeCases.test.ts` kiểm chứng 18 trường hợp biên: ND, Negative, Positive, < LOD, < LOQ, 10 ± 2, 100 ± 10%, 5 - 10, 5 ~ 10, -20 - -10, 1.25, 1,25, 1e-3, 0.001, empty, null, invalid, và Alternate Rules (`FAIL_RETRY`, `CONDITIONAL_CHECK`).
6. **P5 — Historical Evaluation Snapshot Integrity**:
   - Kiểm thử `src/domain/evaluation/historicalIntegrity.test.ts`: Chứng minh tính bất biến ALCOA+ khi TCCS nâng cấp từ v1 sang v2 (siết chặt tiêu chuẩn), kết quả kiểm nghiệm lịch sử đã phê duyệt vẫn giữ nguyên kết quả PASS và mã băm SHA-256 `evaluationHash`.
7. **P6 — Data Graph Optimization & Scale Benchmark**:
   - Bổ sung các phương thức tra cứu trực tiếp theo ID (`getProductById`, `getBatchById`, `getTccsById`, `getTestResultById`) và hydrate theo nhu cầu (`getHydratedBatch`).
   - Kiểm thử tải quy mô lớn trên 1.000, 10.000, 50.000 và 100.000 thực thể (`src/hooks/dataGraphScale.test.ts`), dựng đồ thị 100.000 bản ghi trong 253ms.
8. **P7 — IndexedDB Resilience & Stress Hardening**:
   - Bộ test `src/utils/offlineCache.resilience.test.ts` kiểm thử 100 concurrent writes, ghi đè liên tiếp, xóa khi đang đồng bộ, vượt quota, phục hồi cache lỗi và migration phiên bản.
9. **P8 — Offline & Real-world Conflict Resolution Workflow**:
   - Kiểm thử luồng thực tế `src/services/conflictResolutionWorkflow.test.ts`: Online -> Edit Batch -> Offline -> Edit Batch -> Online -> Server change.
   - Khi trùng trường: Thực thi `SERVER_WINS` (ngăn chặn `CLIENT_WINS` làm mặc định) và ghi nhật ký `SYNC_CONFLICT`. Khi khác trường: Thực thi `SAFE_MERGE` và ghi `SYNC_MERGE`.
10. **P9 — Universal Search Scale Benchmark**:
    - Kiểm thử `src/services/core/universalSearchScale.test.ts` đo lường chỉ mục đảo trên 2k, 10k, 50k, 100k records với tiếng Việt có dấu, không dấu, mã số, số lô, alias và không phân biệt hoa thường.
11. **P10 — SPC & Analytics Aggregation Layer**:
    - Xây dựng `src/services/analytics/AnalyticsAggregationService.ts` thực thi theo kiến trúc: `UI -> Analytics Hook -> Aggregation Service -> SPC Engine`.
    - Tính toán trong 1 lần quét duy nhất: Cp, Cpk, Pp, Ppk, Cpm, 8 quy tắc Nelson, OOS, OOT dựa trên hồi quy tuyến tính, phân phối tần suất Histogram và thuật toán nén mẫu LTTB (Largest Triangle Three Buckets) xử lý 50.000 điểm trong 77ms.
12. **P11 — AI Governance & Deterministic Authority**:
    - Kiểm soát nghiêm ngặt AI theo kiểm thử kiến trúc `src/architecture/aiGovernance.test.ts`: AI chỉ đóng vai trò OCR, Mapping, Suggestion, Explanation, Summary, Prediction.
    - Quyền quyết định PASS/FAIL tuyệt đối thuộc về Deterministic Evaluation Engine. Nghiệp vụ rủi ro cao bắt buộc chữ ký số phê duyệt của QA. Không có AI service nào được phép gọi trực tiếp Firebase mutation API.
13. **P12 — Production-Scale Performance Benchmark**:
    - Bộ test `src/benchmarks/productionScaleBenchmark.test.ts` đo lường toàn diện các phân khúc 1k (Normal), 10k (Medium), 50k (Large), 100k (Stress) và mô phỏng 500k (Extreme simulation).
14. **P13 — Security & Architecture Layering Boundary**:
    - Mở rộng `src/architecture/layeringBoundary.test.ts`: Kiểm tra tĩnh 100% UI Pages và Components không chứa lời gọi mutation Firebase trực tiếp (`set`, `remove`, `update` kèm `ref`). Xác thực RBAC và E-Signature.
15. **P14 — Comprehensive Business Workflow Regression**:
    - Xây dựng `src/domain/workflow/businessWorkflow.test.ts` kiểm thử tích hợp 2 chu trình nghiệp vụ QC/QA thực tế:
      - Chu trình 1 (Happy path): Create Product -> TCCS -> Formula -> Batch -> Enter Results -> Evaluate -> E-Sign Approval -> QA Release -> Generate CoA -> Verify CoA Hash.
      - Chu trình 2 (Exception path): Initial FAIL -> Trigger Alternate Rule / Retest S2 -> Re-evaluation -> QA Decision & Investigation Audit.

### 7.4. Củng Cố Toàn Diện Vòng Đời Lô Sản Xuất & Toàn Vẹn Dữ Liệu GMP / 21 CFR Part 11 (v11.36.0 - Global Batch Workflow & Data Integrity Hardening)

Triển khai trọn vẹn 19 Phase củng cố tính toàn vẹn dữ liệu và an toàn quy trình vòng đời Lô sản xuất theo kế hoạch `todo.md`:

1. **Khóa Auto-Heal Ngầm & Chuẩn Hóa Trạng Thái Kiểm Nghiệm (`P-01`, `P-12`)**:
   - Loại bỏ hoàn toàn cơ chế tự động sửa dữ liệu ngầm không qua kiểm soát; tất cả các hàm audit (`auditStatusConsistency`, `auditBatchIntegrity`, `auditTestResultIntegrity`) cam kết thuần túy Read-Only.
   - Chuẩn hóa 7 phân loại trạng thái kiểm nghiệm rõ ràng: `CONSISTENT`, `INCOMPLETE`, `FORMAT_MISMATCH`, `CONTRADICTORY`, `CORRUPTED`, `LEGACY_ORPHAN`, `UNKNOWN`.
2. **Cơ Chế Phân Giải Quan Hệ Canonical Batch-TestResult (`P-02`, `P-03`, `P-11`)**:
   - `resolveBatchTestRelationship` làm chuẩn tắc phân định 7 nhóm: `PRIMARY` (`tr.batchId === batch.id`), `LEGACY_BATCH_NO` (`tr.batchId === batch.batchNo`), `SUFFIX_MATCH` (chỉ là diagnostic warning mức INFO, cấm tự động coi là authoritative), `AMBIGUOUS_SUFFIX_MATCH`, `UNRESOLVED_BATCH`, `INVALID_EMPTY_BATCH_ID`, `INVALID_ORPHAN`.
   - Nhận diện `loadState === 'PARTIAL' | 'LOADING'` phân loại thành `FALSE_ORPHAN_PARTIAL_SNAPSHOT`, triệt tiêu hoàn toàn lỗi báo mồ côi giả do bất đồng bộ nạp dữ liệu.
3. **Single Source of Truth Cho 7 Release Gates (`P-04`, `P-05`, `P-06`)**:
   - Xây dựng `BatchReleaseDecisionService` gom toàn bộ 7 cổng kiểm soát xuất xưởng (Hoàn tất kiểm nghiệm, Chất lượng Canonical PASS, Không OOS mở, Không Deviation chặn, Không CAPA chặn, Duyệt BPR, Chữ ký điện tử 21 CFR Part 11) theo nguyên tắc Fail-Closed.
   - `ReleaseRules` và `BatchRules` trở thành facade mỏng ủy quyền 100% cho `BatchReleaseDecisionService`.
   - Triệt tiêu hoàn toàn cờ bypass `conditionsMet: true`. State Machine (`batchWorkflowHandlers.ts`) cưỡng chế thứ tự bất biến: Topology FSM -> Chữ ký điện tử 21 CFR Part 11 -> 7 Release Gates. Nghiêm cấm bypass kể cả quyền Admin.
4. **Thẩm Tra Chữ Ký Điện Tử Thực Thụ 21 CFR Part 11 (`P-07`)**:
   - Xóa bỏ toàn bộ chữ ký giả định (`sig_auto_*`) và mock checksum; bắt buộc chữ ký có `documentId === batch.id` và `checksum` SHA-256 hợp lệ với dữ liệu xuất xưởng.
5. **Giao Dịch Nguyên Tử Firebase & Kiểm Soát Đồng Thời Lạc Quan (`P-08`, `P-09`)**:
   - `FirebaseBatchRepository.releaseBatchWithTransaction` thực thi qua `runTransaction` của Firebase RTDB: commit nguyên tử snapshot xuất xưởng (`releasedAt`, `releasedBy`, `releaseSignatures`, `releaseDecisionSnapshot`), tăng version, và ném lỗi `CONCURRENCY_CONFLICT` khi stale version.
6. **Chống Trùng Lặp Outbox Audit Log (`P-10`)**:
   - `outboxAuditQueue` duy trì danh sách `committedEventIds` chống double-recording audit trail ALCOA+.
7. **Báo Cáo Kiểm Toán & Công Cụ Sửa Chữa Minh Bạch (`P-13`, `P-16`)**:
   - Module `batchDataAuditReporter.ts` xuất báo cáo kiểm toán toàn vẹn dữ liệu có cấu trúc.
   - Giao diện `BatchDetailPage` và `useBatchList` tích hợp Widget 7 Release Gates trực quan hiển thị checklist xanh/đỏ chi tiết cùng cảnh báo quan hệ dữ liệu `SUFFIX_MATCH`.
8. **Bộ Kiểm Thử Toàn Diện & E2E Lifecycle (`P-14`, `P-15`)**:
   - `batchWorkflowHardeningMatrix.test.ts` (45 tests) và `batchWorkflowLifecycleE2E.test.ts` (2 tests) kiểm chứng trọn vẹn 11 bước vòng đời Lô sản xuất.

---

## 8. LỆNH VẬN HÀNH & KIỂM THỬ THƯỜNG DÙNG

```bash
# 1. Khởi chạy môi trường phát triển (Local Dev)
npm run dev

# 2. Kiểm tra Type-check toàn dự án (0 lỗi)
npx tsc --noEmit

# 3. Chạy Unit Tests & Benchmarks (Vitest - 200 test files, 1.805+ tests passed 100%)
npm run test -- --run

# 4. Chạy End-to-End Tests (Playwright)
npm run test:e2e

# 5. Build ứng dụng sản xuất (Vite Code Splitting & Manual Chunks)
npm run build

# 6. Deploy lên Firebase Hosting
npx firebase deploy --only hosting

# 7. Xuất toàn bộ mã nguồn ra snapshot markdown
npm run export:source
```

---

## 9. NHẬT KÝ CẬP NHẬT DỰ ÁN (PROJECT CHANGELOG)

> Lịch sử đầy đủ (tất cả phiên bản từ v1.3.0 trở về trước): xem tại [docs/CHANGELOG.md](./docs/CHANGELOG.md)

| :------------- | :---------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **2026-11-20** | `11.114.0-ZERO-RTT-AUTH-BOOT-AND-PAGE-LOAD-ACCELERATION` | **Tăng Tốc Toàn Diện Khả Năng Tải Trang & Chuyển Trang Ứng Dụng (Zero-RTT Auth Boot, Zero-Waterfall Route Preload, O(N+M) Dashboard Indexing & Non-Blocking FCP) (`useAuthSync.ts`, `routePreloader.ts`, `App.tsx`, `Dashboard.tsx`, `useQAQCActionQueue.ts`, `useBatchList.ts`, `Layout.tsx`, `index.html`)**: [1. Khởi Động Xác Thực Tức Thì 0-RTT (`useAuthSync.ts`)] Triển khai cơ chế `Stale-While-Revalidate` với bộ nhớ đệm vai trò người dùng (`pqm_auth_role_cache_v1`): Ngay khi Firebase Auth khôi phục phiên từ IndexedDB cục bộ (~15ms), hệ thống mở khóa ngay `setAuthLoading(false)` và hiển thị App Shell + dữ liệu cache mà không bắt người dùng chờ 1–3.5 giây kết nối WebSocket RTDB `users/admins` & `users/$uid` (vẫn xác thực ngầm ở hậu cảnh để đảm bảo an toàn RBAC). [2. Phá Vỡ Thác Nước Mạng Cho Lazy Route (`routePreloader.ts`, `App.tsx`)] Mở rộng `ROUTE_LOADERS` bao phủ toàn bộ 23 tuyến đường chính và gọi `preloadRoute(window.location.pathname)` đồng bộ ngay khi nạp module `App.tsx` (tải song song chunk trang đích cùng lúc với `index.js` và Auth, tiết kiệm 300ms–900ms); nâng cấp `initIdleRoutePrefetch` nạp ngầm phân tầng 2 đợt trong thời gian rảnh rỗi. [3. Triệt Tiêu Nghẽn CPU Bậc Hai O(N×M) Trên Trang Chủ & Danh Sách Lô (`Dashboard.tsx`, `useQAQCActionQueue.ts`, `useBatchList.ts`)] (a) Trong `Dashboard.tsx`, lập chỉ mục trước `testResults` theo `batchId`/`batchNo` vào `Map` O(1) và `tccsByIdMap` trước khi duyệt danh sách lô, giảm số phép lặp từ 1.000.000 xuống ~1.500 (tăng tốc CPU 600x) và chuyển `fetchAllTestResultsForDashboard` sang `requestIdleCallback`; (b) Gỡ bỏ lời gọi nặng `useDataGraph()` (8 queries + 13 Maps) khỏi `useQAQCActionQueue.ts`; (c) Tận dụng trực tiếp `batch.testResults` đã hydrate trong `useBatchList.ts`. [4. Giảm Re-render Layout & Bỏ Chặn Render Google Fonts (`Layout.tsx`, `index.html`)] Chuyển `GlobalCommandPalette` sang `React.lazy()`, gỡ bỏ subscription thường trực vào 4 mảng dữ liệu lớn trên `Layout.tsx`, và tải Google Fonts bất đồng bộ (`media="print" onload="this.media='all'"`) mở khóa First Contentful Paint (FCP). | AI Pair Programmer |
| **2026-11-25** | `11.114.1-F5-RELOAD-CRASH-FIX-AND-COLD-START-GUARD` | **Khắc Phục Dứt Điểm Lỗi Crash `ErrorBoundary` Khi F5 Reload Trực Tiếp Tại Trang Chi Tiết Lô (`/batches/:id`) & Gia Cố Cold-Start Hydration (`batchProgress.ts`, `BatchDetailPage.tsx`, `lazyWithRetry.ts`, `ErrorBoundary.tsx`, `codebaseZeroDefectGate.test.ts`)**: [1. Khắc Phục Crash `TypeError: Cannot read properties of undefined (reading 'tccs')` Khi F5 Reload `/batches/:id` (`batchProgress.ts`, `BatchDetailPage.tsx`)] Khi F5 reload trang `/batches/:id`, ở Render đầu tiên trước khi IndexedDB/Firebase hydrate `storeBatches`, biến `batch` có giá trị `undefined`, nhưng `useMemo(() => calculateBatchProgress(batch, viewBatchResults))` chạy trước câu lệnh `if (!batch) return` và truy cập `batch.tccs` trực tiếp gây sập `<ErrorBoundary>`. Đã bổ sung guard `if (!batch) return { progressPercent: 0, missingCriteria: [], requiredCriteria: [] }` tại cả `calculateBatchProgress` và `BatchDetailPage.tsx`, đồng thời bọc `ensureArray(tccs.alternateRules)` và `ensureArray(batchResults)`. [2. Sửa Tham Số `resolveDeclaredBasis` & Trạng Thái Tải Hồ Sơ Lô (`BatchDetailPage.tsx`)] Truyền đúng object `matchedFormula` vào `resolveDeclaredBasis(cDef, matchedFormula)` thay vì mảng `formula?.ingredients || []` tại `getContentPercent`; bổ sung trạng thái `isFetchingBatch` hiển thị spinner _"Đang tải hồ sơ Lô sản xuất..."_ mượt mà khi đang nạp dữ liệu Lô từ cache/server thay vì nháy thông báo không tìm thấy. [3. Tự Động Phục Hồi Trên `ErrorBoundary` & Nhận Diện Lỗi Chunk CSS/JS (`ErrorBoundary.tsx`, `lazyWithRetry.ts`)] Mở rộng `isChunkLoadError` bắt thêm `Unable to preload CSS`, `Loading CSS chunk failed`, `ChunkLoadError`; bổ sung cơ chế tự động thử khôi phục 1 lần sau `120ms` (`autoRecoveryTimer`) khi gặp lỗi race condition lúc cold-start và tự động reset `ErrorBoundary` khi người dùng bấm Back/Forward (`popstate`). [4. Bổ Sung Gate 8 Vào `codebaseZeroDefectGate.test.ts`] Kiểm thử tự động đảm bảo các hàm tính toán tiến độ và định lượng không bao giờ throw exception khi `batch` hoặc `formula` là `undefined`/`null` ở Render đầu tiên khi F5. | AI Pair Programmer |
| **2026-11-25** | `11.114.2-COMPREHENSIVE-COLD-START-AND-DETAIL-FORM-AUDIT` | **Kiểm Tra & Gia Cố Toàn Diện Toàn Bộ Trang Chi Tiết, Form Chỉnh Sửa & Domain Rules Khi F5 Cold-Start (`BatchDetailPage.tsx`, `ProductDetail/index.tsx`, `useProductDetail.ts`, `Product360Page.tsx`, `TccsDetailPage.tsx`, `BatchFormPage.tsx`, `TCCSFormPage.tsx`, `ProductFormulaFormPage.tsx`, `domains/coa/domain/rules.ts`, `entityIdentity.ts`, `useTestResultForm.ts`, `useTestResultSave.ts`, `codebaseZeroDefectGate.test.ts`)**: [1. Đồng Bộ `viewBatchResults` Sau F5 & Khi Chuyển Đổi Giữa Các Lô (`BatchDetailPage.tsx`)] Bổ sung `useEffect` lắng nghe `storeTestResults` và `storeAllTestResults` để ngay khi IndexedDB/RTDB hydrate sau F5, danh sách kết quả kiểm nghiệm của Lô (kể cả các phiếu legacy khớp qua `batchNo`) được hợp nhất tức thì vào `viewBatchResults`, đồng thời lọc sạch phiếu của lô cũ khi chuyển trực tiếp giữa 2 URL `/batches/:id` qua `Ctrl+K`. [2. Chặn Nháy Lỗi "Không Tìm Thấy" Khi F5 Trên Mọi Trang Chi Tiết (`ProductDetail`, `Product360Page`, `TccsDetailPage`, `BatchDetailPage`)] Kiểm tra đồng thời `dataLoading` / `isLoading` trước khi hiển thị màn hình Not Found trên toàn bộ các trang chi tiết (`/products/:id`, `/products/:id/360`, `/tccs/:id`, `/batches/:id`), hiển thị spinner tải hồ sơ mượt mà trong thời gian IndexedDB hydrate sau Zero-RTT Auth Boot. [3. Khắc Phục Race Condition Giữa Các Bảng Khi F5 Tại Trang Sửa (`BatchFormPage.tsx`, `TCCSFormPage.tsx`, `ProductFormulaFormPage.tsx`)] Xử lý trường hợp bảng `batches` / `tccsList` / `productFormulas` nạp xong từ IndexedDB sớm hơn bảng `products` vài mili-giây khiến ô hiển thị tên sản phẩm (`productSearch`) bị rỗng sau khi `isInitializedRef` khóa. [4. Gia Cố Domain CoA, Identity & Form Lưu PKN (`domains/coa/domain/rules.ts`, `entityIdentity.ts`, `useTestResultForm.ts`, `useTestResultSave.ts`)] Chuẩn hóa mảng `snapshot.criterionResults`, `boundTccs.alternateRules`, `formValues.extraCriteria`, `formula.ingredients`, `formValues.testResultsMap || {}`, và bảo vệ null-safe cho `canonicalName`/`code`/`aliases` trong `EntityIdentityService`; toàn bộ 222 bộ test (2.041 tests) và 8 Gates kiến trúc đều đạt 100%. | AI Pair Programmer |
| **2026-11-27** | `11.115.0-TCCS-EXISTING-CRITERIA-AUTOCOMPLETE-ENGINE` | **Hệ Thống Gợi Ý Thông Minh Toàn Bộ Chỉ Tiêu Đã Có Khi Xây Dựng & Chỉnh Sửa TCCS (`useExistingCriteriaSuggestions.ts`, `TccsMainCriteriaTable.tsx`, `TccsSafetyCriteriaTable.tsx`, `TCCSFormPage.tsx`, `codebaseZeroDefectGate.test.ts`)**: [1. Khắc Phục Triệt Để Lỗi Không Có Gợi Ý Chỉ Tiêu Đã Có Khi Nhập TCCS (`useExistingCriteriaSuggestions.ts`)] Trước đây Autocomplete trong form TCCS chỉ truy vấn bảng `master_criteria/` (bỏ qua hoàn toàn các chỉ tiêu đã khai báo trong các hồ sơ TCCS khác, Công thức sản phẩm, Bảng Alias và Phiếu kiểm nghiệm, đồng thời không hỗ trợ tìm không dấu và không hiện gợi ý khi click vào bảng Chỉ tiêu An toàn). Đã xây dựng `useExistingCriteriaSuggestions` hợp nhất và khử trùng lặp chỉ tiêu từ 6 nguồn: (a) Thành phần Công thức của sản phẩm đang chọn (`productIngredients`), (b) Toàn bộ chỉ tiêu Chất lượng chính & An toàn đã có trong `tccsList` (tính tần suất sử dụng `X TCCS`, đơn vị tính, kiểu Số/Chữ và mức giới hạn mẫu), (c) `master_criteria/`, (d) Bảng từ đồng nghĩa `criteriaAliases`, (e) Lịch sử `testResults`, và (f) Danh mục chuẩn DĐVN V / QCVN. [2. Nâng Cấp Autocomplete Chỉ Tiêu Chính & Chỉ Tiêu An Toàn (`TccsMainCriteriaTable.tsx`, `TccsSafetyCriteriaTable.tsx`)] (a) Ngay khi click focus vào ô tên chỉ tiêu (chưa cần gõ chữ), hiển thị ngay danh sách chỉ tiêu phổ biến nhất thuộc đúng phân nhóm (Chất lượng chính / Vi sinh vật / Kim loại nặng / Độc tố vi nấm); (b) Hỗ trợ gõ tìm kiếm tiếng Việt không dấu (`normalizeSearch`, VD: `"dinh luong"`, `"do am"`, `"tong so"`, `"chi"`) hoặc tìm theo tên viết tắt/alias; (c) Khi chọn 1 chỉ tiêu gợi ý: tự động điền Tên chỉ tiêu, Đơn vị tính (`ĐVT`), Kiểu (`Số`/`Chữ`), liên kết thành phần Công thức & hàm lượng công bố (nếu từ Công thức), hoặc mức giới hạn mẫu cho chỉ tiêu an toàn; (d) Kết nối `list="criteria-unit-suggestions"` cho toàn bộ các ô nhập `ĐVT`. [3. Ưu Tiên Chỉ Tiêu Đang Nhập Trong Mục 6 Điều Kiện Thay Thế (`TCCSFormPage.tsx`)] Đưa các chỉ tiêu vừa nhập trên form TCCS hiện tại lên đầu dropdown chọn `TC1 -> TC2` trong Mục 6. | AI Pair Programmer |
| **2026-11-27** | `11.115.1-TCCS-VALIDATION-FIX-AND-EXPONENT-TOOLBAR` | **Khắc Phục Dứt Điểm Lỗi Chặn Lưu Hồ Sơ TCCS (`tccsFormSchema`) & Bổ Sung Thanh Công Cụ Nhập Lũy Thừa (`SpecialCharToolbar`) Trên TCCS Form (`tccsSchema.ts`, `TCCSFormPage.tsx`, `SpecialCharToolbar.tsx`, `TccsMainCriteriaTable.tsx`, `TccsSafetyCriteriaTable.tsx`, `ValueNormalizer.ts`, `parsing.ts`, `codebaseZeroDefectGate.test.ts`)**: [1. Khắc Phục Lỗi Luôn Báo _"Vui lòng kiểm tra lại các trường thông tin bắt buộc hoặc giới hạn Min/Max!"_ Khi Bấm Lưu TCCS (`tccsSchema.ts`, `TCCSFormPage.tsx`)] (a) Trong `criterionSchema` (`tccsSchema.ts`), trường `id: z.string()` trước đây bị khai báo bắt buộc trong khi các dòng chỉ tiêu trên `TCCSFormPage.tsx` không có `id`, đồng thời `min`, `max`, `declaredContent` chỉ chấp nhận `z.number()` (từ chối chuỗi số/lũy thừa từ ô input như `"500"`, `"0.5"`, `"2×10³"`), cộng thêm `validateTCCS` truyền cả các dòng chỉ tiêu trống chưa xoá vào Zod khiến `safeParse` luôn thất bại 100%; đã chuyển `id: z.string().optional()`, cho phép `z.union([z.number(), z.string(), z.null(), z.undefined()])` với `.refine()` dùng `parseNumberFromText`, lọc bỏ dòng trống trước khi validate và hiển thị chính xác thông báo lỗi cụ thể nếu có trường chưa hợp lệ; (b) Chuẩn hóa `sanitizeCriterion` và `removeUndefined` trước khi lưu xuống Firebase RTDB. [2. Tích Hợp Thanh Công Cụ Nhập Lũy Thừa & Ký Tự Đặc Biệt (`SpecialCharToolbar.tsx`, `TCCSFormPage.tsx`, `TccsMainCriteriaTable.tsx`, `TccsSafetyCriteriaTable.tsx`, `ValueNormalizer.ts`)] (a) Tích hợp `<SpecialCharToolbar />` trực tiếp vào `TCCSFormPage.tsx`; (b) Mở rộng các nút số mũ nhanh bao phủ đầy đủ từ `×10²` đến `×10⁹` và `×10⁻¹`..`×10⁻³` bằng ký tự Unicode superscript chuẩn (`×10²`, `×10³`, `×10⁴`...); (c) Cải tiến `insertSpecialChar`: nếu bấm nút `×10³` khi ô đang trống (chưa có hệ số đứng trước), tự động chèn `10³` thay vì `×10³`, nếu đã gõ `2` thì chèn `×10³` thành `2×10³`; (d) Giữ nguyên hiển thị dạng lũy thừa (`2×10³`, `10⁴`, `10⁸`) trên ô `Min`/`Max` khi rời chuột (`onBlur`) thay vì ép đổi thành dãy số `2000`/`100000000`. | AI Pair Programmer |
| **2026-11-27** | `11.116.0-TCCS-HARDCOPY-OCR-SCAN-AND-AUTO-INGESTION` | **Hệ Thống Quét Bản Cứng Tiêu Chuẩn Cơ Sở (TCCS Hardcopy OCR & AI Vision Auto-Ingestion) (`tccsOcrService.ts`, `TCCSFormPage.tsx`, `TCCSList.tsx`, `codebaseZeroDefectGate.test.ts`)**: [1. Dịch Vụ Bóc Tách Toàn Diện Bản Cứng TCCS Đa Trang (`tccsOcrService.ts`)] Hỗ trợ quét file PDF nhiều trang (kết xuất ảnh High-DPI 200 DPI JPEG kết hợp Text Layer) hoặc chọn cùng lúc nhiều ảnh chụp bản cứng TCCS (JPG/PNG/WEBP/HEIC) qua Gemini Structured Output (`TCCS_OCR_RESPONSE_SCHEMA` + cơ chế tự động fallback model); tự động trích xuất đầy đủ: (a) Thông tin hành chính (`code`, `productName`, `productCode`, `issueDate` chuẩn hóa `YYYY-MM-DD` từ mọi định dạng tiếng Việt, `packaging`, `storage`, `shelfLife`, `standardRefs`), (b) Bảng Chỉ tiêu Chất lượng chính (`mainCriteria` gồm Cảm quan, Lý hóa, Định tính, Định lượng hoạt chất và lợi khuẩn probiotic với `min`, `max`, `declaredContent`, `unit`, `notes`), (c) Bảng Giới hạn Vi sinh vật (`microbiologicalCriteria`), Kim loại nặng (`heavyMetalCriteria`), Độc tố vi nấm (`mycotoxinCriteria`) với bộ chuẩn hóa lũy thừa `normalizeOcrLimitNumber` (`2×10³`, `10⁴`, `10⁹`), và (d) Tự động nhận diện quy tắc thay thế (`alternateRules`, bao gồm cả tự động phát hiện cặp `Arsen tổng số -> Arsen vô cơ`). [2. Giao Diện Scan Bản Cứng Trực Tiếp Trên TCCS Form & Danh Sách TCCS (`TCCSFormPage.tsx`, `TCCSList.tsx`)] Bổ sung nút **"Scan bản cứng TCCS (PDF / Ảnh)"** trên cả `TCCSFormPage.tsx` và `TCCSList.tsx` (`/tccs/new?autoScan=1`), thanh tiến trình đọc tài liệu theo thời gian thực, thẻ tóm tắt kết quả bóc tách và tự động khớp sản phẩm trong danh mục `products` + điền 100% trường dữ liệu vào biểu mẫu TCCS. | AI Pair Programmer |
| **2026-11-27** | `11.116.1-TCCS-OCR-PRODUCT-FORMULA-AUTO-LINKING` | **Khớp Nối Thông Minh Sản Phẩm & Công Thức Khi Scan Bản Cứng TCCS (`tccsOcrService.ts`, `TCCSFormPage.tsx`, `TccsGeneralSection.tsx`, `codebaseZeroDefectGate.test.ts`)**: [1. Đối Chiếu Sản Phẩm Đa Tầng Khi Scan Bản Cứng TCCS (`tccsOcrService.ts`, `TccsGeneralSection.tsx`)] (a) Đính kèm danh mục Sản phẩm hệ thống vào ngữ cảnh AI Vision để Gemini chọn trực tiếp `matchedProductId`; (b) Xây dựng `cleanProductNameForMatch` và `findMatchingProductFromTccsOcr` tự động khử các tiền tố pháp lý trên bìa TCCS (_"Thực phẩm bảo vệ sức khỏe:"_, _"TPBVSK"_, _"Thực phẩm bổ sung"_, _"Tiêu chuẩn cơ sở"_), bỏ dấu gạch ngang/dấu câu và chấm điểm độ phủ từ khóa (Token Overlap Score) để khớp chính xác với tên sản phẩm trong hệ thống; (c) Nâng cấp dropdown tìm kiếm sản phẩm trong `TccsGeneralSection.tsx` không bị rỗng khi ô tìm kiếm đang chứa tên dài từ bản cứng TCCS hoặc chuỗi `${code} - ${name}`. [2. Bóc Tách Công Thức Từ Bản Cứng TCCS & Tự Động Khớp Nối Chỉ Tiêu Định Lượng (`tccsOcrService.ts`, `TCCSFormPage.tsx`)] (a) Mở rộng `TCCS_OCR_RESPONSE_SCHEMA` trích xuất luôn mục **"Thành phần cấu tạo / Công thức"** (`formulaIngredients` & `formulaExcipients`, bao gồm cả `declaredContent` và `elementalContent`) trên bản cứng TCCS; (b) Xây dựng `linkCriteriaWithFormulaAndCatalog` và `cleanIngredientKeyForMatch` (hỗ trợ từ đồng nghĩa dược học: _Acid ascorbic/Vitamin C_, _Kẽm/Zinc_, _Calci/Canxi_, _Thiamin/Vitamin B1_, _Riboflavin/Vitamin B2_, _Pyridoxin/Vitamin B6_...) để tự động điền `formulaIngredientId`, `declaredContent` và `calculationBasis` (`ELEMENTAL` vs `DECLARED`) cho từng chỉ tiêu định lượng ngay khi scan xong hoặc mỗi khi chọn/đổi Sản phẩm trên Form; (c) Bổ sung nút 1-click **"⚡ Tạo nhanh Sản phẩm & Công thức từ TCCS vừa scan"** ngay trên banner kết quả scan và tự động tạo Công thức cho Sản phẩm nếu sản phẩm chưa có Công thức. | AI Pair Programmer |
| **2026-11-27** | `11.116.2-SCENARIO-TESTING-AND-DEAD-CODE-ELIMINATION` | **Kiểm Thử Toàn Bộ Kịch Bản & Xóa Bỏ 4 Nhánh Dead Code Khiến TCCS Scan Chưa Khớp Nối Hoàn Toàn Với Sản Phẩm & Công Thức (`useProductQueries.ts`, `tccsOcrService.ts`, `TCCSFormPage.tsx`, `tccsAssistantService.ts`, `codebaseZeroDefectGate.test.ts`)**: [1. Khắc Phục Nhánh Dead State Giữa TanStack Query Mutation & Zustand Store (`useProductQueries.ts`)] Trước đây `useCreateFormulaMutation`, `useUpdateFormulaMutation` và `useCreateProductMutation` chỉ ghi vào `queryClient.setQueryData` mà không đồng bộ vào `useAppStore.getState().setAppState({ productFormulas, products })`, khiến `selectedFormula` trên `TCCSFormPage.tsx` vẫn bằng `undefined` ngay sau khi tạo Công thức; đã đồng bộ tức thì 0ms cả 2 tầng state. [2. Khắc Phục Nhánh Dead Code Khi Bản Cứng TCCS Không Có Bảng Thành Phần Cấu Tạo Riêng (`tccsOcrService.ts`)] Khi người dùng scan trang TCCS chỉ có Bảng Chỉ tiêu chất lượng (`raw.formulaIngredients = []`), trước đây `extractedFormulaIngredients` bị rỗng làm toàn bộ lệnh `linkCriteriaWithFormulaAndCatalog` và lệnh tạo Công thức trở thành Dead Code (`0` chỉ tiêu được link); đã bổ sung cơ chế tự động suy diễn `FormulaIngredient` từ các chỉ tiêu định lượng hoạt chất trong `mainCriteria` (loại trừ các chỉ tiêu lý học chung như Độ ẩm, Độ rã, pH, Khối lượng... và tự tính hàm lượng công bố từ trung điểm `(min + max) / 2` hoặc `min`). [3. Khắc Phục Nhánh Dead Code Khi Sản Phẩm Trên Bản Cứng Chưa Có Trong Danh Mục (`TCCSFormPage.tsx`)] Khi `extracted.matchedProduct` là `undefined` nhưng bản cứng có `extracted.productName`, trước đây khối `if (targetProduct)` bị bỏ qua hoàn toàn để lại `productId = ""` và không tạo Công thức; nay tự động khởi tạo và liên kết ngay `Product` + `ProductFormula` trong `handleScanTccsFiles`. [4. Khắc Phục Nhánh Dead Code Trong `checkTCCSFormulaConflicts` (`tccsAssistantService.ts`)] Trước đây hàm kiểm tra xung đột bỏ qua hoàn toàn trường `c.formulaIngredientId` và tên muối hoạt chất (`"Kẽm gluconat"` vs `"Định lượng Kẽm"`), gây cảnh báo giả dù đã liên kết. | AI Pair Programmer |
| **2026-11-27** | `11.116.3-DEAD-CODE-PRUNING-AND-DEDUPLICATION` | **Dọn Dead Code Thực Sự (net -422 dòng)**: xóa 3 file mồ côi (`BatchDiagnosticModal.tsx`, `batchDataAuditReporter.ts`, `authService.ts`); gộp 2 khối tạo Sản phẩm + Công thức trùng lặp trong `TCCSFormPage.tsx` thành `ensureProductAndFormula`; xóa `<datalist criteria-name-suggestions>`, biến `currentUser` và import `DocumentDuplicateIcon` không dùng; `tccsAssistantService.ts` tái sử dụng `cleanIngredientKeyForMatch`. | AI Pair Programmer |
| **2026-12-09** | `11.117.0-BASELINE-AND-RUNTIME-ERROR-MONITORING` | **GĐ 0 & GĐ 1 Kế hoạch khắc phục**: lập báo cáo đường cơ sở tại `docs/baseline.md`; tạo logger tập trung `src/utils/logger.ts` và xóa sạch `console.log` khỏi `src/` (kèm Gate 7 chặn `console.log` mới); triển khai giám sát lỗi runtime `src/services/monitoring/clientErrorService.ts` ghi vào RTDB `client_errors/` (rate-limit 5 lỗi/60s, dedup 30s, append-only trong `database.rules.json`), tích hợp vào `ErrorBoundary.tsx` và `src/index.tsx`. | AI Pair Programmer |
| **2026-12-09** | `11.117.1-REMEDIATION-PLAN-COMPLETE` | **Hoàn tất GĐ 2–5 Kế hoạch khắc phục**: (GĐ 2) tách 7 AI services sang `geminiClientLoader`, dynamic import `reportService`, lazy-load `DashboardCharts` & `CriteriaSpcSummaryTable`, tối ưu `manualChunks` (`pqm-core`, 0 circular chunk, giảm mạnh `index-*.js`); (GĐ 3) gỡ 147 `any` trong `src/domain/` & thêm Gate 8 khóa trần `any`; (GĐ 4) tách 5 file lớn (`CoAReport`, `useTestResultAIIntegration`, `geminiService`, `dataConsistencyService`, `TCCSFormPage`) thành các module con gọn gàng; (GĐ 5) lập `docs/ORPHAN_AUDIT.md`, lưu trữ lịch sử sang `docs/CHANGELOG.md` và rút gọn `PROJECT_OVERVIEW.md`. | AI Pair Programmer |
| **2026-12-09** | `11.117.2-SECURITY-HARDENING-HERMETIC-TESTS-AND-ERROR-UI` | **Vá bảo mật, cô lập test & UI giám sát lỗi**: nâng cấp `react-router-dom@^7.18.7` + `npm audit fix` (vá sạch 2 critical & 2 moderate, giảm 11 → 5 high ở `@firebase/firestore` không dùng và `xlsx`); bọc hardening guard cho `excelIngestionService.ts` (giới hạn 10MB, 20 sheets, 5000 dòng, chặn `__proto__`/formula/HTML); sửa `vitest.config.ts` & `src/firebase.ts` (`goOffline` khi test không có Emulator) để test 100% hermetic không gọi RTDB thật; tối ưu lại `manualChunks` trong `vite.config.ts` (khôi phục `vendor-react`/`vendor-ui` gọn nhẹ); thêm `fetchRecentClientErrors` và `ClientErrorMonitorPanel` trong `AuditLogPage.tsx` cho ADMIN. | AI Pair Programmer |
| **2026-12-09** | `11.117.3-RTDB-RULES-ESLINT-AND-EXCEL-TESTS` | **Khắc phục triệt để phát hiện đánh giá sâu lần 3**: bổ sung rule `audit_outbox` và siết chặt `.write`/`.validate` cho `client_errors` (chặn `GUEST`, giới hạn kiểu & độ dài chuỗi) trong `database.rules.json`; giới hạn `goOffline(db)` chỉ chạy trong Vitest (`process.env.VITEST`) không ảnh hưởng Playwright/trình duyệt; thêm 4 unit test hardening cho `excelIngestionService.test.ts`; cài đặt ESLint + plugins, thêm script `npm run lint` và sửa sạch toàn bộ 54 lỗi ESLint về 0 errors. | AI Pair Programmer |
| **2026-12-09** | `11.118.0-QC-TESTING-CORE-UPGRADE` | **Nâng cấp 4 nhóm chức năng & logic cốt lõi Quản lý Kết quả Kiểm nghiệm**: (1) Xây dựng `src/utils/unitConverter.ts` (quy đổi đơn vị Khối lượng/Thể tích/Nồng độ/Theo liều & cảnh báo sát biên 10% `detectBorderlineWarning`) và tích hợp quy đổi tự động vào `CriterionEvaluator.evaluateCriterion`; (2) Xây dựng `BatchCriteriaMatrixCard.tsx` trên `BatchDetailPage.tsx` hiển thị ma trận 100% chỉ tiêu TCCS theo đa phiếu (Nội bộ + Ngoại kiểm), theo dõi lịch sử kiểm lại (`Retest ×N`), chỉ tiêu còn thiếu và cảnh báo sát biên; (3) Tích hợp `EvaluationSnapshotModal` (nút "Bằng chứng ALCOA+") ngay trên `CoAReportPage.tsx`; (4) Tạo `src/utils/testResultExcelExport.ts` và nút "Xuất Excel" 2 sheet (`Tong_hop_PKN` + `Chi_tiet_Chi_tieu`) trên `TestResultList.tsx`. | AI Pair Programmer |
| **2026-12-10** | `11.118.1-LIGHTWEIGHT-DEAD-CODE-PRUNING` | **Gỡ mức nhẹ mã nguồn thừa ngoài phạm vi**: xóa 5 module không có caller trên UI/runtime (`workflowExplainabilityService.ts`, `batchDiagnosticService.ts`, `AIAnalysisCard.tsx`, `ConflictResolutionModal.tsx`, `auditHardeningService.ts`) cùng 5 file unit test tương ứng (giảm 2.000+ dòng); cập nhật `docs/ORPHAN_AUDIT.md`. Giữ nguyên 16 domain slices vì bị khóa bởi Master Workflow (`workflowTraceability.test.ts`) và `ACTIVITY_INVENTORY.json`. | AI Pair Programmer |
| **2026-12-14** | `11.119.0-DEEP-AUDIT-REMEDIATION-T1-TO-T5` | **Hoàn tất Kế hoạch Kiểm tra Chuyên sâu (T1–T5)**: (T1) Nối điện quy đổi đơn vị (`entry.unit` + `extractTrailingUnit`) vào toàn bộ chuỗi `CriterionEvaluator`/`QualityEvaluationEngine`/`BatchInspectionProgressService`/`canonicalResolver` và hiển thị badge quy đổi đơn vị + cảnh báo sát biên 10% ngay trên `CriteriaInputGroup.tsx`; (T2) Cài đặt Playwright Chromium, cập nhật `oos-deviation-workflow.spec.ts` và thêm `e2e/qc-core-regression.spec.ts` (15/15 E2E tests pass 100%, gồm F5 cold-reload); (T3) Tách `src/constants/defaultLaboratories.ts` cắt chuỗi `laboratoryService -> materialHarmonizer -> criteriaAlias -> aiMapping` ra khỏi initial entry bundle `index-*.js`; (T4) Tạo `src/utils/safeStorage.ts` bọc an toàn `localStorage` ở toàn bộ tầng khởi động và bỏ 3 lệnh `window.location.reload()` trong `CoAReportPage.tsx`; (T5) Đưa mock Firebase RTDB về `tests/setup/vitest.setup.ts`, xóa sạch nhánh `isVitestUnmockedRtdb` khỏi 5 file production. | AI Pair Programmer |
| **2026-12-14** | `11.120.0-DEEP-CODEBASE-SLIMMING` | **Cắt sâu mã nguồn (Gói 3: Khối A + B + C — Giảm ròng 19,693 dòng, 0 file mới)**: (Khối A) Gỡ bỏ `backend/` không dùng và 3 domain QMS ngoài phạm vi kiểm nghiệm (`src/domains/oos/`, `capa/`, `change-request/`, cùng `OOSService`, `CAPAService`, `ChangeControlAppService`, repository & handlers tương ứng); (Khối B) Gỡ bỏ AI Chat (`AIAssistantChat.tsx`, `useAIChatHostStore`, `chatWithAppContext`), 17 AI Tools (`src/services/ai/tools/`, `aiTools.ts`, `nlQueryService`, `predictiveInspectionService`, `deviationReportService`, `contextResolver`) và Voice Input (`VoiceInputButton`, `voiceParserService`), giữ nguyên 100% OCR PKN & TCCS; (Khối C) Gỡ bỏ 14 file wrapper trung gian mỏng trong `src/services/app/` và chuyển toàn bộ 37 file gọi sang import trực tiếp từ `src/domains/`. Giảm `dist/assets/index.js` từ 699.13 kB xuống 673.63 kB; pass 100% `typecheck`, `lint`, `workflow:guard` (0 vi phạm), Vitest (211/211 suites), và Playwright Chromium E2E (15/15). | AI Pair Programmer |
| **2026-12-14** | `11.121.0-SLIM-BLOCK-D-GOVERNANCE-AND-DUPLICATES` | **Cắt gọn Khối D — Governance AI cũ & Trùng lặp lớp trung gian (Giảm ròng thêm 2,787 dòng, 0 file mới)**: (D1) Gỡ bỏ `aiBackendClient.ts`, `semanticCacheService.ts`, `aiGovernanceService.ts`, `aiActionGuard.ts` (wrapper), `promptRegistry.ts`, `AIGateway.ts` và `src/domains/ai/infrastructure/gateway.ts`; làm sạch `SettingsPage.tsx` (bỏ lệnh ping `/api/health` chết và giảm chunk từ 126.97 kB xuống 120.41 kB); (D2) Gỡ 9 file re-export interface thừa ở thư mục gốc `src/repositories/` và trỏ thẳng 26 file gọi sang `src/repositories/interfaces/`; (D3) Gỡ `src/domain/workflow/UnifiedWorkflowExecutor.ts` trùng lặp với `src/workflow/UnifiedWorkflowExecutor.ts` (giữ nguyên toàn bộ `src/domain/evaluation/` và FSM lõi). Pass 100% `typecheck`, `lint`, `workflow:guard` (668 files, 0 vi phạm), Vitest và Playwright Chromium E2E (15/15). | AI Pair Programmer |
| **2026-12-14** | `11.121.1-FINAL-ORPHAN-SERVICES-CLEANUP` | **Dọn nốt 3 service 0-caller cuối cùng**: Xóa `batchGenealogyService.ts`, `conflictResolutionService.ts` (+ 2 test), `cloudFunctionsService.ts` (+ test) không còn dùng trên production (giữ lại `releaseCommandPort.ts` và `AnalyticsAggregationService.ts` do vẫn phục vụ architecture gate & scale benchmark). Pass 100% `typecheck`, `lint`, `workflow:guard` (662 files, 0 vi phạm), `pqmWorkflow.test.ts` (13/13) và `vite build`. | AI Pair Programmer |
| **2026-12-14** | `11.122.0-AUDIT-REMEDIATION-8-CORE-FIXES` | **Khắc phục 8 điểm thực chất từ Báo cáo Kiểm toán độc lập (0 file mới)**: (AI-02) Bỏ fallback hash metadata (`name+size+type`) trong `ocrDocumentCache.ts`, bỏ qua cache nếu không tính được SHA-256 binary; (AI-01) Giới hạn `MAX_CONCURRENCY = 2` trong `extractDataFromDocumentBatch()` của `geminiService.ts`; (AI-03) Siết `recordHighConfidenceOCRMappings()` trong `autoLearningService.ts` bắt buộc `confidenceScore >= 90`; (SEC-05) Thêm `clearQueryCacheForLogout()` trong `queryClient.ts` và gọi khi đăng xuất/đổi UID tại `useAuthSync.ts`; (SEC-03/04) Siết `audit_outbox` không cho ghi đè bản ghi đã `COMMITTED` trong `database.rules.json`, chặn `GUEST` đọc Storage và giới hạn `/coas` PDF <= 10MB trong `storage.rules`; (PERF-02/03) Rút idle prefetch trong `routePreloader.ts` còn 2 route chính (`/batches`, `/test-results`), chuyển sang `invalidateQueries({ refetchType: 'active' })` tại `queryClient.ts` và `AppProvider.tsx`; (SYNC-01) Đăng ký `onChildChanged`/`onChildRemoved` kèm delta buffer trước khi gọi `get()` trong `useFirebaseSync.ts`; (DATA-01) Gắn cảnh báo `LEGACY_RELEASED_UNVERIFIED` cho lô xuất xưởng cũ thiếu `releaseDecisionSnapshot` tại `BatchReleaseDecisionService.ts`. Pass 100% `typecheck`, `lint`, `workflow:guard`, Vitest (201/201) và Playwright Chromium E2E (15/15). | AI Pair Programmer |
| **2026-12-15** | `11.123.0-OPTIMIZE-CACHE-GATES-AND-HISTORICAL-SEARCH` | **Cải thiện 3 dư địa tối ưu cuối (0 file mới)**: (1) Thêm `dehydrateOptions.shouldDehydrateQuery` trong `src/lib/queryClient.ts` loại trừ 10 collection lớn đã có IndexedDB khỏi `localStorage` persister, chấm dứt nhân đôi cache và giải phóng Main Thread khỏi `JSON.stringify` đồng bộ; (2) Làm gọn nhãn hiển thị điều kiện xuất xưởng trên `BatchGridItem.tsx` (từ `x/7 Gates` sang `Đủ điều kiện` / `Còn x bước`, giữ tooltip chi tiết GMP); (3) Thêm `findBatchByNo()` trên `BatchAppService` và nút **Tra cứu số lô trên máy chủ (lịch sử >1.000 lô)** ngay tại Empty State của `BatchList/index.tsx` để phân biệt rạch ròi lô chưa đồng bộ với lô không tồn tại. Pass 100% `typecheck`, `lint`, `workflow:guard`, Vitest (201/201), `vite build` và Playwright Chromium E2E (15/15). | AI Pair Programmer |
