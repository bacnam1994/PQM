import {
  Product,
  Batch,
  TCCS,
  TestResult,
  ProductFormula,
  RawMaterial,
  CriteriaAlias,
  TestingLaboratory,
} from '../../types';
import { DataFreshnessState } from '../../domain/batch/batchIntegrityValidator';

export type ConsistencyIssueType =
  | 'ORPHAN_BATCH'
  | 'ORPHAN_TEST_RESULT'
  | 'ORPHAN_TCCS'
  | 'ORPHAN_FORMULA'
  | 'ORPHAN_ALIAS'
  | 'CROSS_PRODUCT_TCCS_MISMATCH'
  | 'MULTIPLE_ACTIVE_TCCS'
  | 'NO_ACTIVE_TCCS'
  | 'TEST_RESULT_STATUS_MISMATCH'
  | 'STATUS_MISMATCH'
  | 'RELEASED_BATCH_NO_PASSING_TEST'
  | 'MISSING_TEST_RESULT'
  | 'CRITERIA_FAIL'
  | 'TEST_RESULT_RELATIONSHIP_INVALID'
  | 'INVALID_LINK'
  | 'REJECTED_BATCH_MISSING_REASON'
  | 'INVALID_DATE_SEQUENCE'
  | 'UNLINKED_FORMULA_MATERIAL'
  | 'FORMULA_ACTIVE_INGREDIENT_MISSING_IN_TCCS'
  | 'FORMULA_TCCS_CONTENT_MISMATCH'
  | 'DUPLICATE_PRODUCT_CODE'
  | 'DUPLICATE_BATCH_NO'
  | 'DUPLICATE_TCCS_CODE'
  | 'UNNORMALIZED_TEST_LAB';

export type ConsistencyCategory =
  | 'ORPHAN_RECORDS'
  | 'CROSS_ENTITY_MISMATCH'
  | 'LOGICAL_STATUS_INCONSISTENCY'
  | 'RAW_MATERIAL_LINKAGE'
  | 'FORMULA_TCCS_ALIGNMENT'
  | 'DUPLICATE_IDENTIFIERS';

export type IssueSeverity = 'CRITICAL' | 'WARNING' | 'INFO';

export interface AutoHealPayload {
  action?: string;
  formulaId?: string;
  materialId?: string;
  ingredientName?: string;
  excipientName?: string;
  testResultId?: string;
  correctStatus?: string;
  batchId?: string;
  testResultIds?: string[];
  productId?: string;
  targetTccsId?: string;
  aliasId?: string;
  targetLabId?: string;
  canonicalLabName?: string;
  [key: string]: unknown;
}

export interface ConsistencyIssue {
  id: string;
  type: ConsistencyIssueType;
  code?:
    | 'MISSING_TEST_RESULT'
    | 'STATUS_MISMATCH'
    | 'CRITERIA_FAIL'
    | 'INVALID_LINK'
    | ConsistencyIssueType;
  category: ConsistencyCategory;
  severity: IssueSeverity;
  title: string;
  description: string;
  entityType: 'PRODUCT' | 'BATCH' | 'TCCS' | 'FORMULA' | 'RAW_MATERIAL' | 'TEST_RESULT' | 'ALIAS';
  entityId: string;
  entityName?: string;
  relatedEntityId?: string;
  relatedEntityName?: string;
  suggestedAction: string;
  autoHealable: boolean;
  autoHealAction?:
    | 'LINK_MATERIAL'
    | 'FIX_TEST_STATUS'
    | 'FIX_TEST_RELATIONSHIP'
    | 'FIX_ACTIVE_TCCS'
    | 'CLEAN_ORPHAN_ALIAS'
    | 'NORMALIZE_TEST_LAB';
  healPayload?: AutoHealPayload;
  expected?: string;
  actual?: string;
  reason?: string;
  source?: string;
  diagnostics?: {
    batchId?: string;
    testResultId?: string;
    storedStatus?: string;
    calculatedStatus?: string;
    criteriaSummary?: string;
    failedCriteriaCount?: number;
    totalCriteriaCount?: number;
    [key: string]: unknown;
  };
}

export interface ConsistencyReport {
  overallScore: number; // 0 - 100
  grade: 'EXCELLENT' | 'GOOD' | 'WARNING' | 'CRITICAL';
  totalEntitiesScanned: number;
  totalIssuesCount: number;
  criticalCount: number;
  warningCount: number;
  infoCount: number;
  autoHealableCount: number;
  categoryBreakdown: {
    orphanRecords: number;
    crossEntityMismatch: number;
    logicalStatusInconsistency: number;
    rawMaterialLinkage: number;
    formulaTccsAlignment: number;
    duplicateIdentifiers: number;
  };
  issues: ConsistencyIssue[];
  scannedAt: string;
}

export interface SystemDataSnapshot {
  products: Product[];
  batches: Batch[];
  tccsList: TCCS[];
  productFormulas: ProductFormula[];
  rawMaterials: RawMaterial[];
  testResults: TestResult[];
  criteriaAliases?: CriteriaAlias[];
  testingLaboratories?: TestingLaboratory[];
  dataFreshness?: DataFreshnessState;
}

/**
 * Kiểm tra chuỗi ngày tháng ISO có hợp lệ và so sánh trước sau
 */
export const compareDates = (dateA?: string, dateB?: string): number | null => {
  if (!dateA || !dateB) return null;
  const da = new Date(dateA).getTime();
  const db = new Date(dateB).getTime();
  if (isNaN(da) || isNaN(db)) return null;
  return da - db;
};
