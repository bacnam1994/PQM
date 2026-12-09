# Kiểm toán 14 Module chỉ được Test Import (GĐ 5)

> **Ngày kiểm toán:** 2026-12-09  
> **Kết quả:** 3 file hoàn toàn mồ côi (0 tham chiếu cả `src/` lẫn `tests/`) đã bị xóa vật lý ở `v11.116.3` (`BatchDiagnosticModal.tsx`, `batchDataAuditReporter.ts`, `authService.ts`).  
> 14 file dưới đây không được import trực tiếp từ UI `src/` nhưng **đang được bao phủ bởi bộ kiểm thử kiến trúc & GxP**, được phân loại thành 3 nhóm để quản trị chủ động:

| #   | File                                                    | Phân loại               | Quyết định         | Lý do                                                                                 |
| --- | ------------------------------------------------------- | ----------------------- | ------------------ | ------------------------------------------------------------------------------------- |
| 1   | `src/repositories/mockRepositoryHelper.ts`              | Test Harness            | **Giữ lại**        | Helper chuẩn cho unit/integration tests tầng Repository                               |
| 2   | `src/services/aiGovernanceService.ts`                   | GxP / AI Governance     | **Giữ lại**        | Quy chuẩn quản trị AI Advisory (được kiểm thử độc lập)                                |
| 3   | `src/services/auditHardeningService.ts`                 | ALCOA+ Audit            | **Giữ lại**        | Kiểm chứng toàn vẹn hash & audit chain                                                |
| 4   | `src/services/securityRulesValidator.ts`                | Security Gate           | **Giữ lại**        | Bộ kiểm thử tĩnh cho `database.rules.json`                                            |
| 5   | `src/services/workflowExplainabilityService.ts`         | Workflow Engine         | **Giữ lại**        | Truy vết giải trình quyết định Workflow                                               |
| 6   | `src/workflow/registry.ts`                              | Workflow Registry       | **Giữ lại**        | Bảng đăng ký transition cho Workflow Kernel                                           |
| 7   | `src/services/releaseCommandPort.ts`                    | Release Architecture    | **Giữ lại**        | Port/Contract cho kiến trúc Release Command (Backend Authority)                       |
| 8   | `src/services/cloudFunctionsService.ts`                 | Backend Integration     | **Giữ lại**        | Client gọi Firebase Cloud Functions (khi bật server authority)                        |
| 9   | `src/services/ocrBenchmarkService.ts`                   | OCR Quality             | **Giữ lại**        | Bộ đo độ chính xác OCR cho `pqm-ocr-pipeline`                                         |
| 10  | `src/domain/batch/batchGenealogyService.ts`             | Domain Capability       | **Giữ lại**        | Truy xuất phả hệ lô sản xuất (dự phòng tích hợp UI Batch 360)                         |
| 11  | `src/services/analytics/AnalyticsAggregationService.ts` | Domain Capability       | **Giữ lại**        | Bộ tổng hợp KPI/SPC cho báo cáo nâng cao                                              |
| 12  | `src/components/features/AIAnalysisCard.tsx`            | UI Component (chưa nối) | **Giữ & theo dõi** | Component hiển thị phân tích AI, chờ nối vào Dashboard/Detail hoặc gỡ bỏ ở đợt dọn UI |
| 13  | `src/components/features/ConflictResolutionModal.tsx`   | UI Component (chưa nối) | **Giữ & theo dõi** | Modal xử lý xung đột đồng bộ offline/online                                           |
| 14  | `src/components/features/EvaluationSnapshotModal.tsx`   | UI Component (chưa nối) | **Giữ & theo dõi** | Modal xem chi tiết EvaluationSnapshot ALCOA+                                          |
