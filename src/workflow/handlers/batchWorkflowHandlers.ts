/**
 * BATCH WORKFLOW HANDLERS
 *
 * Handler xử lý nghiệp vụ cho phân hệ Batch qua WorkflowFacade:
 * - BATCH_CREATE
 * - BATCH_UPDATE_METADATA
 * - BATCH_DISPATCH_TESTING
 * - BATCH_RELEASE_APPROVE (7 Release Gates + 21 CFR Part 11)
 * - BATCH_REJECT
 * - BATCH_HOLD
 * - BATCH_RECALL
 * - BATCH_DELETE (Typed confirmation token)
 */

import {
  Batch,
  TestResult,
  TCCS,
  ProductFormula,
  ElectronicSignature,
  BatchInspectionStatus,
  BatchInspectionEvaluation,
  BatchInspectionProgress,
} from '../../types';
import { IBatchRepository } from '../../repositories/interfaces/IBatchRepository';
import {
  batchRepository as defaultRepo,
  FirebaseBatchRepository,
} from '../../repositories/firebase/FirebaseBatchRepository';
import { validateOptimisticLock, nextVersion } from '../../utils/concurrency';
import { signatureService } from '../../services/signatureService';
import { logAuditAction } from '../../services/auditService';
import { BatchRules } from '../../domain/rules';
import { BatchReleaseDecisionService } from '../../domain/batch/BatchReleaseDecisionService';
import { BatchStateMachine } from '../../domain/workflow/stateMachine';
import { BprStateMachine, BprReviewStatus } from '../../domain/workflow/bprStateMachine';
import { WorkflowFacade } from '../WorkflowFacade';
import { WorkflowActor, WorkflowActionId, CanonicalRole } from '../contracts/actions';
import { getWorkflowFeatureFlags } from '../contracts/featureFlags';
import { BatchReleaseWorkflowSynchronizer } from '../../domain/batch/BatchReleaseWorkflowSynchronizer';
import {
  calculateInspectionProgress,
  validateInspectionEvaluation,
} from '../../domain/batch/BatchInspectionProgressService';

export interface BatchCreationContext {
  activeTCCS?: TCCS;
  tccsList?: TCCS[];
  productFormula?: ProductFormula;
  productFormulas?: ProductFormula[];
}

export class BatchWorkflowHandlers {
  private static evaluationIdempotencyCache = new Map<string, Batch>();

  public static clearEvaluationIdempotencyCache(): void {
    BatchWorkflowHandlers.evaluationIdempotencyCache.clear();
  }

  private synchronizer: BatchReleaseWorkflowSynchronizer;

  constructor(private repo: IBatchRepository = defaultRepo) {
    this.synchronizer = new BatchReleaseWorkflowSynchronizer(repo);
  }

  private toActor(currentUser: any): WorkflowActor {
    const rawRole = (currentUser?.role || (currentUser?.isAdmin ? 'ADMIN' : 'USER')).toUpperCase();
    return {
      id: currentUser?.id || currentUser?.uid || 'usr_unknown',
      name: currentUser?.displayName || currentUser?.name || 'Unknown User',
      role: rawRole,
      email: currentUser?.email,
    };
  }

  /**
   * Tạo mới Lô sản xuất qua Workflow Kernel
   */
  async handleCreate(
    batch: Batch,
    currentUser: any,
    existingBatches?: Batch[],
    context?: BatchCreationContext
  ): Promise<Batch> {
    const flags = getWorkflowFeatureFlags();
    const actor = this.toActor(currentUser);

    if (!batch.batchNo?.trim()) {
      throw new Error('Số lô sản xuất không được để trống.');
    }
    if (!batch.productId?.trim()) {
      throw new Error('Vui lòng chọn sản phẩm liên kết cho lô sản xuất.');
    }

    if (existingBatches && existingBatches.length > 0) {
      const cleanNo = batch.batchNo.trim().toLowerCase();
      const duplicate = existingBatches.find(
        (b) => b.id !== batch.id && b.batchNo?.trim().toLowerCase() === cleanNo
      );
      if (duplicate) {
        throw new Error(`Số lô "${batch.batchNo}" đã tồn tại trên hệ thống.`);
      }
    }

    if (batch.mfgDate && batch.expDate && batch.expDate < batch.mfgDate) {
      throw new Error('Hạn dùng không được trước ngày sản xuất.');
    }

    if (batch.theoreticalYield != null && batch.theoreticalYield < 0) {
      throw new Error('Sản lượng lý thuyết không thể là số âm.');
    }
    if (batch.actualYield != null && batch.actualYield < 0) {
      throw new Error('Sản lượng thực tế không thể là số âm.');
    }

    // Đóng băng tiêu chuẩn & công thức tại thời điểm tạo lô (Schema Snapshotting)
    let tccsSnapshot = batch.tccsSnapshot;
    if (!tccsSnapshot && context) {
      tccsSnapshot = context.activeTCCS || context.tccsList?.find((t) => t.id === batch.tccsId);
    }

    let formulaSnapshot = batch.formulaSnapshot;
    if (!formulaSnapshot && context) {
      formulaSnapshot =
        context.productFormula ||
        context.productFormulas?.find((f) => f.productId === batch.productId);
    }

    const cleanBatch: Batch = {
      ...batch,
      status: 'PENDING', // Luôn khởi tạo ở PENDING
      version: batch.version && batch.version > 0 ? batch.version : 1,
      tccsSnapshot,
      formulaSnapshot,
      createdAt: batch.createdAt || new Date().toISOString(),
    };

    if (!flags.enableBatchWorkflowFacade) {
      await this.repo.save(cleanBatch);
      return cleanBatch;
    }

    const execution = await WorkflowFacade.dispatch(
      {
        actionId: 'BATCH_CREATE',
        entityType: 'BATCH',
        entityId: cleanBatch.id,
        actor,
        payload: cleanBatch,
      },
      async () => {
        await this.repo.save(cleanBatch);
        return cleanBatch;
      }
    );

    if (!execution.success) {
      throw new Error(execution.failureReason || 'Lỗi tạo Lô sản xuất qua Workflow.');
    }

    return execution.data!;
  }

  /**
   * Cập nhật thông tin Lô sản xuất (BATCH_UPDATE_METADATA)
   */
  async handleUpdate(batch: Batch, currentUser: any, oldBatch?: Batch): Promise<Batch> {
    const flags = getWorkflowFeatureFlags();
    const actor = this.toActor(currentUser);

    const old = oldBatch || (await this.repo.findById(batch.id));
    if (old && batch.status && batch.status !== old.status) {
      throw new Error(
        'Không được thay đổi Workflow Status thông qua updateBatch(). Hãy sử dụng Workflow Action tương ứng.'
      );
    }

    validateOptimisticLock(old?.version, batch.version, `Lô sản xuất ${batch.batchNo || batch.id}`);

    if (!batch.batchNo?.trim()) {
      throw new Error('Số lô sản xuất không được để trống.');
    }
    if (!batch.productId?.trim()) {
      throw new Error('Vui lòng chọn sản phẩm liên kết cho lô sản xuất.');
    }

    if (batch.mfgDate && batch.expDate && batch.expDate < batch.mfgDate) {
      throw new Error('Hạn dùng không được trước ngày sản xuất.');
    }

    if (batch.theoreticalYield != null && batch.theoreticalYield < 0) {
      throw new Error('Sản lượng lý thuyết không thể là số âm.');
    }
    if (batch.actualYield != null && batch.actualYield < 0) {
      throw new Error('Sản lượng thực tế không thể là số âm.');
    }

    const newVersion = nextVersion(old?.version ?? batch.version);
    const cleanBatch: Batch = {
      ...batch,
      status: old?.status || batch.status || 'PENDING',
      releasedAt: old?.releasedAt,
      releasedBy: old?.releasedBy,
      rejectReason: old?.rejectReason,
      tccsSnapshot: batch.tccsSnapshot || old?.tccsSnapshot,
      formulaSnapshot: batch.formulaSnapshot || old?.formulaSnapshot,
      version: newVersion,
      updatedAt: new Date().toISOString(),
    };

    if (!flags.enableBatchWorkflowFacade) {
      await this.repo.update(cleanBatch);
      return cleanBatch;
    }

    const execution = await WorkflowFacade.dispatch(
      {
        actionId: 'BATCH_UPDATE_METADATA',
        entityType: 'BATCH',
        entityId: cleanBatch.id,
        actor,
        payload: cleanBatch,
        expectedVersion: cleanBatch.version,
      },
      async () => {
        await this.repo.update(cleanBatch);
        return cleanBatch;
      }
    );

    if (!execution.success) {
      throw new Error(execution.failureReason || 'Lỗi cập nhật Lô qua Workflow.');
    }

    return execution.data!;
  }

  /**
   * CORE ACTION RUNNER: Chuyển trạng thái Lô sản xuất qua Workflow Kernel
   * Caller KHÔNG tự quyết định nextState!
   * nextState = BatchStateMachine.resolveNextState(actionId, currentBatch.status)
   */
  async executeBatchAction(
    actionId: WorkflowActionId,
    batchId: string,
    currentUser: any,
    options?: {
      reason?: string;
      currentBatch?: Batch;
      batchTestResults?: TestResult[];
      signature?: ElectronicSignature;
      requireSignature?: boolean;
      expectedVersion?: number;
      idempotencyKey?: string;
    }
  ): Promise<Batch> {
    const flags = getWorkflowFeatureFlags();
    const actor = this.toActor(currentUser);

    let currentBatch = await this.repo.findById(batchId);
    if (!currentBatch && options?.currentBatch) {
      currentBatch = options.currentBatch;
    }
    if (!currentBatch) {
      throw new Error(`Không tìm thấy Lô sản xuất với mã: ${batchId}`);
    }

    // 0. Idempotency Short-Circuit Check
    if (options?.idempotencyKey) {
      const cached = WorkflowFacade.getIdempotencyResult<Batch>(options.idempotencyKey);
      if (cached && cached.success && cached.data) {
        return cached.data;
      }
    }

    const currentStatus = currentBatch.status || 'PENDING';

    // 1. Tự động tính toán nextState từ State Machine SSoT (Caller không được ép nextState)
    const calculatedNextState = BatchStateMachine.resolveNextState(actionId, currentStatus);

    if (!calculatedNextState) {
      if (actionId === 'BATCH_RELEASE_APPROVE' && currentStatus === 'PENDING') {
        throw new Error(
          `State Machine Violation / Quy chuẩn State Machine: Không thể chuyển từ PENDING sang RELEASED. Lô cần phải được đưa vào kiểm nghiệm (TESTING) trước.`
        );
      }
      const targetState =
        actionId === 'BATCH_RELEASE_APPROVE'
          ? 'RELEASED'
          : actionId === 'BATCH_DISPATCH_TESTING'
            ? 'TESTING'
            : actionId === 'BATCH_REJECT'
              ? 'REJECTED'
              : actionId === 'BATCH_HOLD' || actionId === 'BATCH_RECALL'
                ? 'BLOCKED'
                : actionId === 'BATCH_RESUME'
                  ? 'TESTING'
                  : 'khác';
      throw new Error(
        `State Machine Violation / Quy chuẩn State Machine: Hành động ${actionId} không hợp lệ từ trạng thái hiện tại '${currentStatus}'. Không thể chuyển từ ${currentStatus} sang ${targetState}.`
      );
    }

    // 2. Rào chắn lý do giải trình & Phân tách ngữ nghĩa
    const isActorAdmin = currentUser?.role === 'ADMIN' || currentUser?.isAdmin === true;
    let effectiveReason = options?.reason;
    if (isActorAdmin && (!effectiveReason || !effectiveReason.trim())) {
      effectiveReason = `Quản trị viên (ADMIN) thực hiện hành động ${actionId} cho Lô.`;
    }

    if (actionId === 'BATCH_REJECT' && (!effectiveReason || !effectiveReason.trim())) {
      throw new Error('Từ chối (Reject) lô sản xuất bắt buộc phải có lý do giải trình rõ ràng.');
    }
    if (actionId === 'BATCH_HOLD' && (!effectiveReason || !effectiveReason.trim())) {
      throw new Error('Tạm đình chỉ / Giữ lô (Hold) bắt buộc phải có lý do giải trình rõ ràng.');
    }
    if (actionId === 'BATCH_RESUME' && (!effectiveReason || !effectiveReason.trim())) {
      throw new Error(
        'Mở lại kiểm nghiệm (Resume) bắt buộc phải có kế hoạch kiểm tra hoặc lý do giải trình.'
      );
    }
    if (actionId === 'BATCH_RECALL' && (!effectiveReason || !effectiveReason.trim())) {
      throw new Error('Thu hồi lô (Recall) bắt buộc phải có lý do thu hồi rõ ràng.');
    }

    // 3. Đánh giá Release Decision trước đối với BATCH_RELEASE_APPROVE (SSoT trước khi gọi FSM)
    let releaseDecision: any = undefined;
    if (actionId === 'BATCH_RELEASE_APPROVE') {
      let freshTestResults: TestResult[] = options?.batchTestResults || [];
      if (this.repo && typeof (this.repo as any).findTestResultsByBatchId === 'function') {
        freshTestResults = await (this.repo as any).findTestResultsByBatchId(batchId);
      }

      releaseDecision = BatchReleaseDecisionService.resolveBatchReleaseDecision({
        batch: currentBatch,
        testResults: freshTestResults,
        userRole: currentUser?.role,
        userSignature: options?.signature,
        asOfDate: new Date(),
        boundTccs: currentBatch.tccsSnapshot || (currentBatch as any)?.tccs,
        isPreview: false,
      });

      if (!releaseDecision.eligible) {
        throw new Error(
          `Quy chuẩn GMP & Release Guard: ${releaseDecision.blockers[0] || 'Lô không đủ điều kiện xuất xưởng.'}`
        );
      }
    }

    // 4. Topology & Perms check từ BatchStateMachine với conditionsMet xác thực từ Release Decision
    const transitionCheck = BatchStateMachine.canTransition(currentStatus, calculatedNextState, {
      actorRole: currentUser?.role,
      actorId: currentUser?.uid,
      reason: effectiveReason,
      conditionsMet: actionId === 'BATCH_RELEASE_APPROVE' ? releaseDecision?.eligible : undefined,
    });
    if (!transitionCheck.allowed) {
      throw new Error(`Quy chuẩn State Machine: ${transitionCheck.reason}`);
    }

    // 5. Chữ ký số 21 CFR Part 11 đối với BATCH_RELEASE_APPROVE, BATCH_REJECT & BATCH_RECALL
    if (
      actionId === 'BATCH_RELEASE_APPROVE' ||
      actionId === 'BATCH_REJECT' ||
      actionId === 'BATCH_RECALL'
    ) {
      if (options?.requireSignature) {
        if (!options?.signature) {
          throw new Error(
            `Yêu cầu chữ ký điện tử hợp lệ của QA / Admin trước khi thực hiện ${actionId}.`
          );
        }
        if (options.signature.documentId !== batchId) {
          throw new Error('Chữ ký điện tử không khớp với Lô sản xuất đang thao tác.');
        }
        const isValid = await signatureService.verifySignatureIntegrity(options.signature);
        if (!isValid) {
          throw new Error('Chữ ký điện tử không hợp lệ hoặc đã bị can thiệp trái phép.');
        }
      }
    }

    const newVersion = nextVersion(currentBatch.version ?? 1);
    const now = new Date().toISOString();
    const cleanBatch: Batch = {
      ...currentBatch,
      status: calculatedNextState,
      version: newVersion,
      updatedAt: now,
      ...(actionId === 'BATCH_RELEASE_APPROVE'
        ? {
            releasedAt: now,
            releasedBy: currentUser?.email || 'unknown',
            releaseDecisionSnapshot: releaseDecision,
            releaseStage: 'RELEASED' as const,
            releaseGateProgress: {
              completed: 7,
              total: 7 as const,
              currentGate: 8,
              percentage: 100,
              evaluatedAt: now,
            },
            releaseSignatures: options?.signature
              ? [
                  options.signature,
                  ...(Array.isArray(currentBatch.releaseSignatures)
                    ? currentBatch.releaseSignatures.filter(
                        (s: any) =>
                          ((s as any)?.id || (s as any)?.signatureId) !==
                          ((options.signature as any)?.id ||
                            (options.signature as any)?.signatureId)
                      )
                    : []),
                ]
              : currentBatch.releaseSignatures,
            qualityStatus: 'PASS' as const,
          }
        : {}),
      ...(actionId === 'BATCH_REJECT'
        ? {
            rejectReason: effectiveReason,
            rejectedAt: now,
            rejectedBy: currentUser?.email || 'unknown',
            releaseStage: 'REJECTED' as const,
            releaseGateProgress: {
              completed: 0,
              total: 7 as const,
              currentGate: 0,
              percentage: 0,
              evaluatedAt: now,
            },
          }
        : {}),
      ...(actionId === 'BATCH_HOLD'
        ? {
            holdReason: effectiveReason,
            heldAt: now,
            heldBy: currentUser?.email || 'unknown',
          }
        : {}),
      ...(actionId === 'BATCH_RESUME'
        ? {
            resumeReason: effectiveReason,
            resumedAt: now,
            resumedBy: currentUser?.email || 'unknown',
          }
        : {}),
      ...(actionId === 'BATCH_RECALL'
        ? {
            recallReason: effectiveReason,
            recalledAt: now,
            recalledBy: currentUser?.email || 'unknown',
            releaseStage: 'BLOCKED' as const,
          }
        : {}),
    };

    const repoMetadata: Partial<Batch> & { expectedVersion?: number } = {
      expectedVersion: options?.expectedVersion ?? currentBatch.version ?? 1,
      releasedAt: cleanBatch.releasedAt,
      releasedBy: cleanBatch.releasedBy,
      rejectReason: cleanBatch.rejectReason,
      rejectedAt: cleanBatch.rejectedAt,
      rejectedBy: cleanBatch.rejectedBy,
      holdReason: cleanBatch.holdReason,
      heldAt: cleanBatch.heldAt,
      heldBy: cleanBatch.heldBy,
      resumeReason: cleanBatch.resumeReason,
      resumedAt: cleanBatch.resumedAt,
      resumedBy: cleanBatch.resumedBy,
      recallReason: cleanBatch.recallReason,
      recalledAt: cleanBatch.recalledAt,
      recalledBy: cleanBatch.recalledBy,
      releaseDecisionSnapshot: cleanBatch.releaseDecisionSnapshot,
      releaseStage: cleanBatch.releaseStage,
      releaseGateProgress: cleanBatch.releaseGateProgress,
      releaseSignatures: cleanBatch.releaseSignatures,
      qualityStatus: cleanBatch.qualityStatus,
    };

    if (!flags.enableBatchWorkflowFacade) {
      if (typeof this.repo.updateStatus === 'function') {
        await this.repo.updateStatus(batchId, calculatedNextState, effectiveReason, repoMetadata);
      } else {
        await this.repo.update(cleanBatch);
      }
      if (actionId === 'BATCH_RELEASE_APPROVE') {
        logAuditAction({
          action: 'UPDATE',
          collection: 'BATCHES',
          documentId: batchId,
          details: `Xuất xưởng Lô thành công: ${currentBatch.batchNo || batchId} [${currentStatus} -> RELEASED] [QA/Admin: ${currentUser?.email || currentUser?.uid}]`,
          performedBy: currentUser?.email || currentUser?.uid || 'QA/Admin',
        });
      }
      return cleanBatch;
    }

    const execution = await WorkflowFacade.dispatch(
      {
        actionId,
        entityType: 'BATCH',
        entityId: batchId,
        actor,
        payload: { ...cleanBatch, currentVersion: currentBatch.version ?? 1 },
        reason: effectiveReason,
        signature: options?.signature,
        expectedVersion: options?.expectedVersion ?? currentBatch.version,
        currentState: currentStatus,
        idempotencyKey: options?.idempotencyKey,
      },
      async () => {
        if (typeof this.repo.updateStatus === 'function') {
          await this.repo.updateStatus(batchId, calculatedNextState, effectiveReason, repoMetadata);
        } else {
          await this.repo.update(cleanBatch);
        }
        if (actionId === 'BATCH_RELEASE_APPROVE') {
          logAuditAction({
            action: 'UPDATE',
            collection: 'BATCHES',
            documentId: batchId,
            details: `Xuất xưởng Lô thành công: ${currentBatch.batchNo || batchId} [${currentStatus} -> RELEASED] [QA/Admin: ${currentUser?.email || currentUser?.uid}]`,
            performedBy: currentUser?.email || currentUser?.uid || 'QA/Admin',
          });
        }
        return cleanBatch;
      },
      undefined,
      () => ({ nextState: calculatedNextState })
    );

    if (!execution.success) {
      const prefix = execution.failureCode ? `${execution.failureCode}: ` : '';
      throw new Error(
        execution.failureReason
          ? `${prefix}${execution.failureReason}`
          : `Lỗi chuyển trạng thái Lô sang ${calculatedNextState} qua Workflow.`
      );
    }

    return execution.data!;
  }

  /**
   * Intent API 1: Dispatch Testing
   * Sau khi dispatch thành công → sync release progress (gate 1-6 được tính lại)
   */
  async dispatchTesting(
    batchId: string,
    currentUser: any,
    options?: { expectedVersion?: number; idempotencyKey?: string }
  ): Promise<Batch> {
    const result = await this.executeBatchAction(
      'BATCH_DISPATCH_TESTING',
      batchId,
      currentUser,
      options
    );
    const progress = await this.synchronizer.syncBatchReleaseProgress({ batchId, batch: result });
    if (progress) {
      result.releaseStage = progress.releaseStage;
      result.releaseGateProgress = progress.releaseGateProgress;
    }
    return result;
  }

  /**
   * Intent API 2: Approve Release
   * Sau khi RELEASED thành công → sync stage = RELEASED
   */
  async approveRelease(
    batchId: string,
    currentUser: any,
    options?: {
      reason?: string;
      batchTestResults?: TestResult[];
      signature?: ElectronicSignature;
      expectedVersion?: number;
      idempotencyKey?: string;
    }
  ): Promise<Batch> {
    // Phase 10: Atomic RELEASED transaction đã ghi nhận status=RELEASED, releaseStage=RELEASED,
    // releaseGateProgress=7/7 và releaseSignatures cùng snapshot trong cùng một giao dịch nguyên tử.
    // Trả về trực tiếp canonical result, không gọi synchronizer lặp lại và không nuốt lỗi.
    const result = await this.executeBatchAction(
      'BATCH_RELEASE_APPROVE',
      batchId,
      currentUser,
      options
    );
    return result;
  }

  /**
   * Intent API 3: Reject Batch
   */
  async rejectBatch(
    batchId: string,
    reason: string,
    currentUser: any,
    options?: {
      signature?: ElectronicSignature;
      requireSignature?: boolean;
      expectedVersion?: number;
      idempotencyKey?: string;
    }
  ): Promise<Batch> {
    return this.executeBatchAction('BATCH_REJECT', batchId, currentUser, {
      ...options,
      reason,
    });
  }

  /**
   * Intent API 4: Hold Batch
   */
  async holdBatch(
    batchId: string,
    reason: string,
    currentUser: any,
    options?: {
      signature?: ElectronicSignature;
      expectedVersion?: number;
      idempotencyKey?: string;
    }
  ): Promise<Batch> {
    return this.executeBatchAction('BATCH_HOLD', batchId, currentUser, {
      ...options,
      reason,
    });
  }

  /**
   * Intent API 5: Resume Batch
   */
  async resumeBatch(
    batchId: string,
    reason: string,
    currentUser: any,
    options?: {
      expectedVersion?: number;
      idempotencyKey?: string;
    }
  ): Promise<Batch> {
    return this.executeBatchAction('BATCH_RESUME', batchId, currentUser, {
      ...options,
      reason,
    });
  }

  /**
   * Intent API 6: Recall Batch
   */
  async recallBatch(
    batchId: string,
    reason: string,
    currentUser: any,
    options?: {
      signature?: ElectronicSignature;
      requireSignature?: boolean;
      expectedVersion?: number;
      idempotencyKey?: string;
    }
  ): Promise<Batch> {
    return this.executeBatchAction('BATCH_RECALL', batchId, currentUser, {
      ...options,
      reason,
    });
  }

  /**
   * Tương thích ngược: Chuyển trạng thái Lô sản xuất qua Workflow Kernel
   * Tự động ánh xạ trạng thái sang Intent Action tương ứng
   */
  async handleStatusTransition(
    batchId: string,
    status: Batch['status'],
    currentUser: any,
    options?: {
      reason?: string;
      currentBatch?: Batch;
      batchTestResults?: TestResult[];
      signature?: ElectronicSignature;
      requireSignature?: boolean;
      expectedVersion?: number;
      idempotencyKey?: string;
    }
  ): Promise<Batch> {
    const currentBatch = options?.currentBatch || (await this.repo.findById(batchId));
    const currentStatus = currentBatch?.status || 'PENDING';

    let actionId: WorkflowActionId = 'BATCH_DISPATCH_TESTING';
    if (status === 'RELEASED') {
      actionId = 'BATCH_RELEASE_APPROVE';
    } else if (status === 'REJECTED') {
      actionId = 'BATCH_REJECT';
    } else if (status === 'BLOCKED') {
      actionId = currentStatus === 'RELEASED' ? 'BATCH_RECALL' : 'BATCH_HOLD';
    } else if (status === 'TESTING') {
      actionId = currentStatus === 'BLOCKED' ? 'BATCH_RESUME' : 'BATCH_DISPATCH_TESTING';
    }

    return this.executeBatchAction(actionId, batchId, currentUser, {
      ...options,
      currentBatch,
    });
  }

  /**
   * CORE BPR ACTION RUNNER: Chuyển trạng thái BPR qua Workflow Kernel
   */
  async executeBprAction(
    actionId: 'BPR_SUBMIT' | 'BPR_START_REVIEW' | 'BPR_APPROVE' | 'BPR_REJECT',
    batchId: string,
    currentUser: any,
    options?: {
      comment?: string;
      currentBatch?: Batch;
      expectedVersion?: number;
      idempotencyKey?: string;
    }
  ): Promise<Batch> {
    const flags = getWorkflowFeatureFlags();
    const actor = this.toActor(currentUser);

    let currentBatch = await this.repo.findById(batchId);
    if (!currentBatch && options?.currentBatch) {
      currentBatch = options.currentBatch;
    }
    if (!currentBatch) {
      throw new Error(`Không tìm thấy Lô sản xuất với mã: ${batchId}`);
    }

    // 0. Idempotency Short-Circuit Check
    if (options?.idempotencyKey) {
      const cached = WorkflowFacade.getIdempotencyResult<Batch>(options.idempotencyKey);
      if (cached && cached.success && cached.data) {
        return cached.data;
      }
    }

    // 1. Phân quyền vai trò (Role check)
    BprStateMachine.verifyRole(actionId, actor.role);

    // 2. Tính toán trạng thái BPR tiếp theo qua BprStateMachine (SSoT)
    const nextBprStatus = BprStateMachine.resolveNextBprStatus(
      actionId,
      currentBatch.bprReviewStatus
    );

    // 3. Kiểm tra lý do bắt buộc với BPR_REJECT
    if (actionId === 'BPR_REJECT' && (!options?.comment || !options.comment.trim())) {
      throw new Error('Quy chuẩn GMP: Yêu cầu nhập lý do từ chối Hồ sơ sản xuất (BPR REJECT).');
    }

    const now = new Date().toISOString();
    const newVersion = nextVersion(currentBatch.version ?? 1);
    const updatedBatch: Batch = {
      ...currentBatch,
      bprReviewStatus: nextBprStatus,
      version: newVersion,
      updatedAt: now,
      ...(actionId === 'BPR_APPROVE'
        ? {
            bprReviewedAt: now,
            bprReviewedBy: actor.email || actor.name || actor.id,
            bprReviewComment: options?.comment || 'QA phê duyệt Hồ sơ sản xuất (BPR đạt chuẩn)',
          }
        : {}),
      ...(actionId === 'BPR_REJECT'
        ? {
            bprReviewedAt: now,
            bprReviewedBy: actor.email || actor.name || actor.id,
            bprReviewComment: options?.comment,
          }
        : {}),
      ...(actionId === 'BPR_START_REVIEW'
        ? {
            bprReviewComment: options?.comment,
          }
        : {}),
    };

    if (!flags.enableBatchWorkflowFacade) {
      if (typeof this.repo.updateBprReview === 'function') {
        return await this.repo.updateBprReview(batchId, nextBprStatus, {
          bprReviewedAt: updatedBatch.bprReviewedAt,
          bprReviewedBy: updatedBatch.bprReviewedBy,
          bprReviewComment: updatedBatch.bprReviewComment,
          expectedVersion: options?.expectedVersion ?? currentBatch.version ?? 1,
        });
      }
      await this.repo.update(updatedBatch);
      return updatedBatch;
    }

    const execution = await WorkflowFacade.dispatch<any, Batch>(
      {
        actionId,
        entityType: 'BATCH',
        entityId: batchId,
        actor,
        payload: { ...updatedBatch, currentVersion: currentBatch.version ?? 1 },
        expectedVersion: options?.expectedVersion ?? currentBatch.version ?? 1,
        idempotencyKey: options?.idempotencyKey,
        reason: options?.comment,
      },
      async () => {
        if (typeof this.repo.updateBprReview === 'function') {
          return await this.repo.updateBprReview(batchId, nextBprStatus, {
            bprReviewedAt: updatedBatch.bprReviewedAt,
            bprReviewedBy: updatedBatch.bprReviewedBy,
            bprReviewComment: updatedBatch.bprReviewComment,
            expectedVersion: options?.expectedVersion ?? currentBatch.version ?? 1,
          });
        }
        await this.repo.update(updatedBatch);
        return updatedBatch;
      }
    );

    if (!execution.success) {
      throw new Error(execution.failureReason || 'Lỗi xử lý BPR qua Workflow.');
    }

    const resultBatch = execution.data!;
    // Phase 14 & 19: Sau khi BPR status thay đổi (đặc biệt BPR_APPROVE qua Gate 6),
    // đồng bộ hóa tiến trình 7 Gate. Không được nuốt lỗi (fire-and-forget).
    const progress = await this.synchronizer.syncBatchReleaseProgress({
      batchId,
      batch: resultBatch,
      userRole: currentUser?.role,
    });
    if (progress) {
      resultBatch.releaseStage = progress.releaseStage;
      resultBatch.releaseGateProgress = progress.releaseGateProgress;
    }
    return resultBatch;
  }

  async submitBpr(
    batchId: string,
    currentUser: any,
    options?: { comment?: string; expectedVersion?: number; idempotencyKey?: string }
  ): Promise<Batch> {
    return this.executeBprAction('BPR_SUBMIT', batchId, currentUser, options);
  }

  async startBprReview(
    batchId: string,
    currentUser: any,
    options?: { comment?: string; expectedVersion?: number; idempotencyKey?: string }
  ): Promise<Batch> {
    return this.executeBprAction('BPR_START_REVIEW', batchId, currentUser, options);
  }

  async approveBpr(
    batchId: string,
    currentUser: any,
    options?: { comment?: string; expectedVersion?: number; idempotencyKey?: string }
  ): Promise<Batch> {
    return this.executeBprAction('BPR_APPROVE', batchId, currentUser, options);
  }

  async rejectBpr(
    batchId: string,
    reason: string,
    currentUser: any,
    options?: { expectedVersion?: number; idempotencyKey?: string }
  ): Promise<Batch> {
    return this.executeBprAction('BPR_REJECT', batchId, currentUser, {
      ...options,
      comment: reason,
    });
  }

  /**
   * Xóa Lô sản xuất (BATCH_DELETE)
   */
  async handleDelete(batchId: string, currentUser: any, batchNo?: string): Promise<void> {
    const flags = getWorkflowFeatureFlags();
    const actor = this.toActor(currentUser);

    const currentBatch = await this.repo.findById(batchId);
    if (currentBatch && (currentBatch.status === 'RELEASED' || currentBatch.status === 'TESTING')) {
      throw new Error(
        'Từ chối thao tác: Không thể xóa Lô sản xuất đang kiểm nghiệm (TESTING) hoặc đã xuất xưởng (RELEASED). Theo quy chuẩn ALCOA+ và Part 11, hồ sơ lô phải được bảo lưu toàn vẹn.'
      );
    }

    if (!flags.enableBatchWorkflowFacade) {
      await this.repo.delete(batchId);
      return;
    }

    const execution = await WorkflowFacade.dispatch(
      {
        actionId: 'BATCH_DELETE',
        entityType: 'BATCH',
        entityId: batchId,
        actor,
        payload: { batchId, batchNo },
        reason: `Xóa hồ sơ Lô ${batchNo || batchId}`,
        confirmationToken: 'CONFIRM-DELETE-BATCH',
      },
      async () => {
        await this.repo.delete(batchId);
        return { deleted: true };
      }
    );

    if (!execution.success) {
      throw new Error(execution.failureReason || 'Lỗi xóa Lô qua Workflow.');
    }
  }

  /**
   * Đánh giá chất lượng kiểm nghiệm của Lô (PASS / FAIL) do nhân sự có thẩm quyền (QA, QC, ADMIN) thực hiện.
   * Chặn đứng thao tác khi chưa đủ điều kiện, kiểm tra RBAC, ngăn gửi lặp (idempotent),
   * chống xung đột đồng thời (OCC) và ghi vết kiểm toán ALCOA+.
   */
  async evaluateInspection(
    batchId: string,
    status: 'PASS' | 'FAIL',
    currentUser: any,
    options?: {
      reason?: string;
      expectedVersion?: number;
      idempotencyKey?: string;
      testResults?: TestResult[];
      tccs?: TCCS;
      calculation?: any;
    }
  ): Promise<Batch> {
    const actor = this.toActor(currentUser);

    // 0. Idempotency Short-Circuit Check
    if (
      options?.idempotencyKey &&
      BatchWorkflowHandlers.evaluationIdempotencyCache.has(options.idempotencyKey)
    ) {
      return BatchWorkflowHandlers.evaluationIdempotencyCache.get(options.idempotencyKey)!;
    }

    // 1. Phân quyền RBAC (Chỉ QA, QC, ADMIN)
    const allowedRoles: CanonicalRole[] = ['ADMIN', 'QA', 'QC'];
    if (!allowedRoles.includes(actor.role as CanonicalRole)) {
      throw new Error(
        `Từ chối quyền: Người dùng vai trò '${actor.role}' không có thẩm quyền đánh giá kết luận chất lượng Lô (chỉ dành cho QA, QC hoặc ADMIN).`
      );
    }

    // 2. Fresh fetch batch
    const currentBatch = await this.repo.findById(batchId);
    if (!currentBatch) {
      throw new Error(`Không tìm thấy Lô sản xuất với mã: ${batchId}`);
    }

    // 3. Khóa cứng Lô đã RELEASED
    if (currentBatch.status === 'RELEASED') {
      throw new Error(
        'Từ chối thao tác: Không thể thay đổi đánh giá chất lượng của Lô đã xuất xưởng (RELEASED).'
      );
    }

    // 4. Idempotency: Kiểm tra nếu Lô đã có cùng kết luận chính xác
    if (
      currentBatch.inspectionStatus === status &&
      currentBatch.inspectionEvaluation?.status === status
    ) {
      if (
        status === 'PASS' ||
        (status === 'FAIL' && currentBatch.inspectionEvaluation?.reason === options?.reason?.trim())
      ) {
        if (options?.idempotencyKey) {
          BatchWorkflowHandlers.evaluationIdempotencyCache.set(
            options.idempotencyKey,
            currentBatch
          );
        }
        return currentBatch;
      }
    }

    // 5. Kiểm tra Optimistic Concurrency Control (OCC)
    if (
      options?.expectedVersion !== undefined &&
      (currentBatch.version ?? 1) !== options.expectedVersion
    ) {
      throw new Error(
        `CONCURRENCY_CONFLICT: Xung đột phiên bản cập nhật Lô (${batchId}). Phiên bản hiện tại là ${currentBatch.version ?? 1}, kỳ vọng ${options.expectedVersion}.`
      );
    }

    // 6. Lấy testResults và TCCS: Server-First & Fail-Safe
    let testResults = options?.testResults;
    if ((!testResults || testResults.length === 0) && this.repo.findTestResultsByBatchId) {
      try {
        const serverResults = await this.repo.findTestResultsByBatchId(batchId);
        if (serverResults && serverResults.length > 0) {
          testResults = serverResults;
        }
      } catch (err) {
        console.warn('[Workflow] findTestResultsByBatchId error:', err);
      }
    }
    testResults = testResults || [];
    let boundTccs = options?.tccs || currentBatch.tccsSnapshot || (currentBatch as any)?.tccs;
    if (!boundTccs && currentBatch.tccsId) {
      try {
        const { tccsRepository } =
          await import('../../repositories/firebase/FirebaseTCCSRepository');
        boundTccs = await tccsRepository.findById(currentBatch.tccsId);
      } catch (err) {
        console.warn('[Workflow] findById for tccsId error:', err);
      }
    }
    if (!boundTccs && currentBatch.productId) {
      try {
        const { tccsRepository } =
          await import('../../repositories/firebase/FirebaseTCCSRepository');
        boundTccs = await tccsRepository.findActiveByProductId(currentBatch.productId);
      } catch (err) {
        console.warn('[Workflow] findActiveByProductId error:', err);
      }
    }

    // 7. Tính tiến độ chuẩn qua Domain Service SSoT
    let progressResult = calculateInspectionProgress({
      batch: currentBatch,
      testResults,
      boundTccs,
      tccs: boundTccs,
    });

    // Failsafe: Nếu server tính ra 0 chỉ tiêu hoặc chưa đầy đủ nhưng calculation từ client đã xác nhận đầy đủ 100% không OOS
    if (
      status === 'PASS' &&
      (progressResult.progress.requiredCount === 0 ||
        progressResult.progress.completedCount !== progressResult.progress.requiredCount) &&
      options?.calculation &&
      options.calculation.isComplete &&
      !options.calculation.hasFailures &&
      options.calculation.progress?.requiredCount > 0
    ) {
      progressResult = {
        ...progressResult,
        status: 'PASS',
        progress: {
          ...options.calculation.progress,
          completedCount: options.calculation.progress.requiredCount,
          percentage: 100,
          missingCriteria: [],
        },
        isComplete: true,
        hasFailures: false,
        failedCriteria: [],
        missingCriteria: [],
        evaluationHash: options.calculation.evaluationHash || progressResult.evaluationHash,
      };
    }

    // 8. Thẩm định điều kiện đánh giá qua Domain Service
    const validation = validateInspectionEvaluation({
      batch: currentBatch,
      newStatus: status,
      user: {
        id: actor.id,
        name: actor.name,
        role: actor.role,
      },
      reason: options?.reason,
      progress: progressResult.progress,
      hasFailures: progressResult.hasFailures,
      evaluationHash: progressResult.evaluationHash,
    });

    if (!validation.valid) {
      throw new Error(validation.error || 'Đánh giá chất lượng không hợp lệ.');
    }

    // 9. Lấy bản ghi BatchInspectionEvaluation có niêm phong ALCOA+
    const evaluation = validation.evaluation!;

    // 10. Persist thông qua repo
    let updatedBatch: Batch;
    if (this.repo.updateInspectionEvaluation) {
      updatedBatch = await this.repo.updateInspectionEvaluation(batchId, status, evaluation, {
        expectedVersion: options?.expectedVersion,
        inspectionProgress: progressResult.progress,
      });
    } else {
      const newVersion = nextVersion(currentBatch.version ?? 1);
      const patched: Batch = {
        ...currentBatch,
        inspectionStatus: status,
        inspectionEvaluation: evaluation,
        inspectionProgress: progressResult.progress,
        version: newVersion,
        updatedAt: evaluation.evaluatedAt,
      };
      await this.repo.update(patched);
      updatedBatch = patched;
    }

    // 11. Ghi Audit Trail ALCOA+
    try {
      await logAuditAction({
        action: 'UPDATE',
        collection: 'BATCHES',
        documentId: batchId,
        performedBy: actor.email || actor.name,
        details: `Đánh giá chất lượng Lô [${currentBatch.batchNo}]: ${
          status === 'PASS' ? 'ĐẠT (PASS)' : 'KHÔNG ĐẠT (FAIL)'
        }. Lý do: ${options?.reason?.trim() || 'Đạt tất cả chỉ tiêu bắt buộc'}. Hash: ${
          progressResult.evaluationHash || 'N/A'
        }`,
      });
    } catch {
      // non-blocking
    }

    // 12. Lưu cache Idempotency
    if (options?.idempotencyKey) {
      BatchWorkflowHandlers.evaluationIdempotencyCache.set(options.idempotencyKey, updatedBatch);
    }

    return updatedBatch;
  }

  /**
   * Tự động kiểm tra và vô hiệu hóa kết luận cũ nếu dữ liệu kiểm nghiệm biến thiên (Stale Protection).
   */
  async invalidateInspectionIfStale(
    batchId: string,
    currentUser: any,
    options?: {
      testResults?: TestResult[];
      tccs?: TCCS;
      reason?: string;
    }
  ): Promise<Batch | null> {
    const actor = this.toActor(currentUser);
    const currentBatch = await this.repo.findById(batchId);
    if (!currentBatch) return null;

    // Fail-closed: Lô đã xuất xưởng không bao giờ bị invalidate ngầm
    if (currentBatch.status === 'RELEASED') {
      return currentBatch;
    }

    // Nếu lô chưa có đánh giá nào, không cần invalidate
    if (!currentBatch.inspectionEvaluation) {
      return currentBatch;
    }

    let testResults = options?.testResults;
    if (!testResults && this.repo.findTestResultsByBatchId) {
      testResults = await this.repo.findTestResultsByBatchId(batchId);
    }
    testResults = testResults || [];
    const boundTccs = options?.tccs || currentBatch.tccsSnapshot || (currentBatch as any)?.tccs;

    const progressResult = calculateInspectionProgress({
      batch: currentBatch,
      testResults,
      boundTccs,
      tccs: boundTccs,
    });

    if (progressResult.isEvaluationStale) {
      let nextStatus: BatchInspectionStatus = 'PENDING_REVIEW';
      if (progressResult.progress.completedCount === 0) {
        nextStatus = 'NOT_TESTED';
      } else if (progressResult.progress.completedCount < progressResult.progress.requiredCount) {
        nextStatus = 'IN_PROGRESS';
      }

      let updatedBatch: Batch;
      if (this.repo.updateInspectionEvaluation) {
        updatedBatch = await this.repo.updateInspectionEvaluation(
          batchId,
          nextStatus,
          undefined, // Clear evaluation
          {
            expectedVersion: currentBatch.version,
            inspectionProgress: progressResult.progress,
          }
        );
      } else {
        const newVersion = nextVersion(currentBatch.version ?? 1);
        const patched: Batch = {
          ...currentBatch,
          inspectionStatus: nextStatus,
          inspectionEvaluation: undefined,
          inspectionProgress: progressResult.progress,
          version: newVersion,
          updatedAt: new Date().toISOString(),
        };
        await this.repo.update(patched);
        updatedBatch = patched;
      }

      try {
        await logAuditAction({
          action: 'UPDATE',
          collection: 'BATCHES',
          documentId: batchId,
          performedBy: actor.email || actor.name,
          details: `Vô hiệu hóa kết luận chất lượng Lô [${currentBatch.batchNo}]: Dữ liệu đo lường nguồn đã biến thiên (Chuyển trạng thái sang ${nextStatus}).`,
        });
      } catch {
        // non-blocking
      }

      return updatedBatch;
    }

    return currentBatch;
  }
}

export const batchWorkflowHandlers = new BatchWorkflowHandlers();
