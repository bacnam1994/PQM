import { TCCS, TestResult, ProductFormula, RawMaterial } from '../../types';
import { normalizeName } from '../criteriaAliasService';
import { QualityEvaluationEngine } from '../../domain/evaluation/QualityEvaluationEngine';
import { ConsistencyReport, SystemDataSnapshot } from './consistencyTypes';

/**
 * Tạo payload sửa chữa tự động cho các vấn đề có thể Auto-Heal
 */
export const generateAutoHealPlan = (report: ConsistencyReport, data: SystemDataSnapshot) => {
  const formulaUpdates: Record<string, ProductFormula> = {};
  const testResultStatusUpdates: Record<string, 'PASS' | 'FAIL' | 'PENDING' | 'UNKNOWN'> = {};
  const testResultBatchIdUpdates: Record<string, string> = {};
  const testResultLabUpdates: Record<string, { labId: string; labName: string }> = {};
  const tccsActiveUpdates: Record<string, { tccsId: string; isActive: boolean }[]> = {};
  const orphanAliasIdsToDelete: string[] = [];

  const rawMaterials = data.rawMaterials || [];
  const materialNameMap = new Map<string, RawMaterial>();
  rawMaterials.forEach((m) => {
    if (m.name) materialNameMap.set(normalizeName(m.name), m);
    if (Array.isArray(m.aliases)) {
      m.aliases.forEach((a) => {
        if (a) materialNameMap.set(normalizeName(a), m);
      });
    }
  });

  const healableIssues = report.issues.filter((i) => i.autoHealable);

  healableIssues.forEach((issue) => {
    if (issue.autoHealAction === 'LINK_MATERIAL' && issue.healPayload) {
      const { formulaId } = issue.healPayload;
      if (!formulaId) return;
      const formula = data.productFormulas.find((f) => f.id === formulaId);
      if (formula) {
        const updated: ProductFormula =
          formulaUpdates[formulaId] || JSON.parse(JSON.stringify(formula));

        if (Array.isArray(updated.ingredients)) {
          updated.ingredients.forEach((ing) => {
            if (!ing.materialId && ing.name) {
              const matched = materialNameMap.get(normalizeName(ing.name));
              if (matched) ing.materialId = matched.id;
            }
          });
        }
        if (Array.isArray(updated.excipients)) {
          updated.excipients.forEach((exc) => {
            if (!exc.materialId && exc.name) {
              const matched = materialNameMap.get(normalizeName(exc.name));
              if (matched) exc.materialId = matched.id;
            }
          });
        }
        updated.updatedAt = new Date().toISOString();
        formulaUpdates[formulaId] = updated;
      }
    } else if (issue.autoHealAction === 'FIX_TEST_STATUS' && issue.healPayload) {
      const { testResultId, correctStatus } = issue.healPayload;
      if (testResultId && correctStatus) {
        testResultStatusUpdates[testResultId] = correctStatus as
          | 'PASS'
          | 'FAIL'
          | 'PENDING'
          | 'UNKNOWN';
      }
    } else if (issue.autoHealAction === 'FIX_TEST_RELATIONSHIP' && issue.healPayload) {
      const { batchId, testResultIds } = issue.healPayload;
      if (batchId && Array.isArray(testResultIds)) {
        testResultIds.forEach((trId: string) => {
          testResultBatchIdUpdates[trId] = batchId;
        });
      }
    } else if (issue.autoHealAction === 'FIX_ACTIVE_TCCS' && issue.healPayload) {
      const { productId, targetTccsId } = issue.healPayload;
      if (!productId) return;
      const pTccs = data.tccsList.filter((t) => t.productId === productId);
      const updates = pTccs.map((t) => ({
        tccsId: t.id,
        isActive: t.id === targetTccsId,
      }));
      tccsActiveUpdates[productId] = updates;
    } else if (issue.autoHealAction === 'CLEAN_ORPHAN_ALIAS' && issue.healPayload?.aliasId) {
      orphanAliasIdsToDelete.push(issue.healPayload.aliasId);
    } else if (issue.autoHealAction === 'NORMALIZE_TEST_LAB' && issue.healPayload) {
      const { testResultId, targetLabId, canonicalLabName } = issue.healPayload;
      if (testResultId && targetLabId && canonicalLabName) {
        testResultLabUpdates[testResultId] = {
          labId: targetLabId,
          labName: canonicalLabName,
        };
      }
    }
  });

  return {
    formulaUpdates,
    testResultStatusUpdates,
    testResultBatchIdUpdates,
    testResultLabUpdates,
    tccsActiveUpdates,
    orphanAliasIdsToDelete,
    totalActionsCount:
      Object.keys(formulaUpdates).length +
      Object.keys(testResultStatusUpdates).length +
      Object.keys(testResultBatchIdUpdates).length +
      Object.keys(testResultLabUpdates).length +
      Object.keys(tccsActiveUpdates).length +
      orphanAliasIdsToDelete.length,
  };
};

/**
 * Thực thi kế hoạch Auto-Heal lên hệ thống
 */
export const executeAutoHealPlan = async (
  plan: ReturnType<typeof generateAutoHealPlan>,
  actions: {
    updateProductFormula: (f: ProductFormula) => Promise<unknown> | unknown;
    updateTestResult: (tr: TestResult) => Promise<unknown> | unknown;
    updateTCCS: (tccs: TCCS) => Promise<unknown> | unknown;
    deleteCriteriaAlias: (id: string) => Promise<unknown> | unknown;
    testResults: TestResult[];
    tccsList: TCCS[];
  }
): Promise<number> => {
  let successCount = 0;

  // 1. Cập nhật Formulas
  for (const formulaId of Object.keys(plan.formulaUpdates)) {
    await actions.updateProductFormula(plan.formulaUpdates[formulaId]);
    successCount++;
  }

  // 2. Cập nhật Test Result Statuses
  for (const trId of Object.keys(plan.testResultStatusUpdates)) {
    const tr = actions.testResults.find((t) => t.id === trId);
    if (tr) {
      const targetStatus = plan.testResultStatusUpdates[trId];
      const boundTccs = actions.tccsList.find(
        (t) =>
          t.id === tr.tccsId ||
          t.id === tr.evaluationSnapshot?.tccsId ||
          (tr.batch && t.productId === tr.batch.productId)
      );
      const updatedTr: TestResult = { ...tr, overallStatus: targetStatus };
      const newSnapshot = QualityEvaluationEngine.evaluate(updatedTr, boundTccs);
      await actions.updateTestResult({
        ...updatedTr,
        overallStatus: newSnapshot.overallStatus,
        evaluationSnapshot: newSnapshot,
      });
      successCount++;
    }
  }

  // 2b. Cập nhật Test Result Batch ID (hàn gắn quan hệ liên kết kỹ thuật chính xác)
  for (const trId of Object.keys(plan.testResultBatchIdUpdates || {})) {
    const tr = actions.testResults.find((t) => t.id === trId);
    if (tr) {
      await actions.updateTestResult({
        ...tr,
        batchId: plan.testResultBatchIdUpdates[trId],
      });
      successCount++;
    }
  }

  // 3. Cập nhật TCCS Active Flags
  for (const pId of Object.keys(plan.tccsActiveUpdates)) {
    const updates = plan.tccsActiveUpdates[pId];
    for (const u of updates) {
      const tccsItem = actions.tccsList.find((t) => t.id === u.tccsId);
      if (tccsItem && tccsItem.isActive !== u.isActive) {
        await actions.updateTCCS({ ...tccsItem, isActive: u.isActive });
      }
    }
    successCount++;
  }

  // 4. Dọn dẹp Orphan Aliases
  for (const aId of plan.orphanAliasIdsToDelete) {
    await actions.deleteCriteriaAlias(aId);
    successCount++;
  }

  // 5. Chuẩn hóa Đơn vị kiểm nghiệm cho Test Results
  for (const trId of Object.keys(plan.testResultLabUpdates)) {
    const tr = actions.testResults.find((t) => t.id === trId);
    if (tr) {
      const update = plan.testResultLabUpdates[trId];
      await actions.updateTestResult({
        ...tr,
        labId: update.labId,
        labName: update.labName,
      });
      successCount++;
    }
  }

  return successCount;
};

/**
 * Hàm gọi Auto-Heal toàn diện dành cho AI Chatbot và automation
 */
export const createAutoHealProposal = (
  auditFn: (data: SystemDataSnapshot) => ConsistencyReport,
  storeGetState: () => Partial<SystemDataSnapshot>
) => {
  const state = storeGetState();
  const snapshot: SystemDataSnapshot = {
    products: state.products || [],
    batches: state.batches || [],
    tccsList: state.tccsList || [],
    productFormulas: state.productFormulas || [],
    rawMaterials: state.rawMaterials || [],
    testResults: state.testResults || [],
    criteriaAliases: state.criteriaAliases || [],
    testingLaboratories: state.testingLaboratories || [],
  };

  const report = auditFn(snapshot);
  const plan = generateAutoHealPlan(report, snapshot);

  if (plan.totalActionsCount === 0) {
    return {
      success: true,
      requiresApproval: false,
      message: `✅ Hệ thống đã được kiểm tra: Đạt ${report.overallScore}/100 điểm (${report.grade}). Không phát hiện liên kết nào cần tự động sửa chữa.`,
      healedCount: 0,
      score: report.overallScore,
    };
  }

  // BẤT BIẾN GMP/ALCOA+: AI TUYỆT ĐỐI KHÔNG TỰ Ý THỰC THI SỬA ĐỔI HÀNG LOẠT VÀO DATABASE
  return {
    success: true,
    requiresApproval: true,
    proposal: {
      planId: `healing-plan-${Date.now()}`,
      issuesCount: report.issues.length,
      autoHealableCount: report.autoHealableCount,
      totalActionsCount: plan.totalActionsCount,
      score: report.overallScore,
      grade: report.grade,
      planSummary: plan,
    },
    message: `📋 **Đề xuất kế hoạch hàn gắn dữ liệu (Healing Proposal):**\n- Phát hiện: **${report.issues.length} vấn đề** (${plan.totalActionsCount} thao tác tự động đề xuất).\n- Điểm chất lượng dữ liệu: **${report.overallScore}/100** (${report.grade}).\n- *Bảo mật GMP:* AI đã lập kế hoạch hàn gắn an toàn. Vui lòng vào trang **[Kiểm toán Tính nhất quán](/settings)** để xem xét (QA Review) và bấm Phê duyệt thực thi.`,
    healedCount: 0,
    score: report.overallScore,
  };
};
