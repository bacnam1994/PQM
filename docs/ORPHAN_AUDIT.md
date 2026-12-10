# Kiểm toán Các Module chỉ được Test Import (Cập nhật Mức nhẹ)

> **Cập nhật lần cuối:** 2026-12-10  
> **Đã xóa vật lý (tổng 13 module + test liên quan):**
>
> - Ở `v11.116.3`: `BatchDiagnosticModal.tsx`, `batchDataAuditReporter.ts`, `authService.ts` (0 tham chiếu cả `src/` lẫn `tests/`).
> - Ở `v11.118.1` (Gỡ mức nhẹ): `workflowExplainabilityService.ts`, `batchDiagnosticService.ts`, `AIAnalysisCard.tsx`, `ConflictResolutionModal.tsx`, `auditHardeningService.ts` cùng 5 file test đi kèm (0 caller từ UI/runtime và không thuộc hợp đồng khóa của Master Workflow).
>
> **Đã gắn lên UI:** `EvaluationSnapshotModal.tsx` (đã tích hợp vào `CoAReportPage.tsx` từ `v11.118.0`).
>
> **8 module còn lại (giữ để đáp ứng Architecture Gates & Master Workflow):**

| #   | File                                                    | Phân loại            | Lý do giữ lại                                                                                  |
| --- | ------------------------------------------------------- | -------------------- | ---------------------------------------------------------------------------------------------- |
| 1   | `src/repositories/mockRepositoryHelper.ts`              | Test Harness         | Dùng chung trong 13 unit/integration test files tầng Repository & AppService                   |
| 2   | `src/workflow/registry.ts`                              | Workflow Registry    | Kiểm tra bởi `workflowTraceability.test.ts` & `noUnregisteredAction.test.ts`                   |
| 3   | `src/services/securityRulesValidator.ts`                | Security Gate        | Kiểm tra `database.rules.json` trong `layeringBoundary`, `workflowBypass`, `model13Regression` |
| 4   | `src/services/releaseCommandPort.ts`                    | Release Architecture | Kiểm tra trong `workflowMutationGuard.test.ts` & `testReleaseAdapter.ts`                       |
| 5   | `src/services/ai/aiGovernanceService.ts`                | AI Governance Gate   | Kiểm tra trong `aiGovernance.test.ts`                                                          |
| 6   | `src/services/ocr/ocrBenchmarkService.ts`               | OCR Quality Gate     | Kiểm tra trong `tests/ocr/benchmark.test.ts`                                                   |
| 7   | `src/services/analytics/AnalyticsAggregationService.ts` | Benchmark Suite      | Kiểm tra hiệu năng quy mô lớn trong `productionScaleBenchmark.test.ts`                         |
| 8   | `src/services/ai/batchGenealogyService.ts`              | E2E Lineage Suite    | Kiểm tra trong `tests/e2e/pqmWorkflow.test.ts`                                                 |
| 9   | `src/services/cloudFunctionsService.ts`                 | Workflow Inventory   | Tham chiếu bởi `scripts/workflow/inventory.cjs`                                                |
