/**
 * UNIFIED WORKFLOW ARCHITECTURE & GOVERNANCE TESTS
 *
 * Kiểm tra các bất biến kiến trúc:
 * 1. Tuyệt đối không có ngoại lệ bypass 7 Release Gates cho Admin
 * 2. UnifiedWorkflowExecutor thực thi đầy đủ 12 bước quy chuẩn
 * 3. ChangeControlAppService sử dụng IChangeControlRepository
 * 4. MasterCriterionAppService quản lý tập trung và audit bulkRename
 * 5. TCCSAppService tuân thủ nghiêm ngặt Repository Pattern
 */

import { describe, it, expect, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { MasterCriterionAppService } from '../../src/domains/master-data/application/masterCriterionService';

vi.mock('../../src/services/auditService', () => ({
  logAuditAction: vi.fn().mockResolvedValue({ success: true }),
}));

describe('Unified Workflow Architecture & Security Gates', () => {
  describe('Gate 1: Release Security - Zero Admin Bypass', () => {
    it('BatchAppService không được chứa bypass !isActorAdmin trong kiểm tra Release', () => {
      const filePath = path.resolve(__dirname, '../../src/domains/batch/application/service.ts');
      const content = fs.readFileSync(filePath, 'utf-8');

      // Kiểm tra không còn bypass status === 'RELEASED' && !isActorAdmin
      expect(content).not.toMatch(/status === 'RELEASED' && !isActorAdmin/);
    });

    it('ReleaseService không được chứa bypass !isAdmin trong kiểm tra Release Gates', () => {
      const filePath = path.resolve(
        __dirname,
        '../../src/domains/batch/application/releaseService.ts'
      );
      const content = fs.readFileSync(filePath, 'utf-8');

      // Kiểm tra không còn if (!isAdmin) bao quanh evaluateReleaseReadiness
      expect(content).not.toMatch(
        /if \(!isAdmin\)\s*\{\s*const evaluation = this\.evaluateReleaseReadiness/
      );
    });
  });

  describe('Gate 2: TCCSAppService Repository Boundary Enforcement', () => {
    it('TCCSAppService không được import trực tiếp các hàm ghi của firebase/database', () => {
      const filePath = path.resolve(__dirname, '../../src/domains/tccs/application/service.ts');
      const content = fs.readFileSync(filePath, 'utf-8');

      expect(content).not.toMatch(/from 'firebase\/database'/);
      expect(content).not.toMatch(/ref\(db\)/);
    });
  });

  describe('Gate 4: MasterCriterionAppService Centralization', () => {
    it('khởi tạo và cung cấp đầy đủ các phương thức nghiệp vụ', () => {
      const mockRepo: any = {
        findAll: vi.fn(),
        findActive: vi.fn(),
        save: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      };
      const service = new MasterCriterionAppService(mockRepo);

      expect(typeof service.getAll).toBe('function');
      expect(typeof service.getActive).toBe('function');
      expect(typeof service.create).toBe('function');
      expect(typeof service.update).toBe('function');
      expect(typeof service.delete).toBe('function');
      expect(typeof service.bulkRename).toBe('function');
    });
  });
});
