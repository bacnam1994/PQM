/**
 * PQM ZERO-DEFECT CODEBASE INVARIANT GATE
 * =======================================
 * Bộ kiểm thử tự động quét tĩnh 100% file mã nguồn trong `src/` để ngăn chặn vĩnh viễn
 * 6 nhóm lỗi hệ thống:
 * 1. Vi phạm React Rules of Hooks (gọi Hook sau lệnh return sớm trong Component) — quét bằng TypeScript Compiler AST.
 * 2. Đường dẫn điều hướng nội bộ 404 (`navigate(...)` hoặc `<Link to="...">` không khớp `src/App.tsx`).
 * 3. Hộp thoại chặn trình duyệt (`window.alert`, `alert`, `window.confirm`, `confirm`, `window.prompt`, `prompt`).
 * 4. Nút thao tác chết (`onView={() => {}}`, `onEdit={() => {}}`, `onDelete={() => {}}`).
 * 5. Phép sắp xếp ngày tháng không an toàn (`.testDate.localeCompare`, `.mfgDate.localeCompare`, `.issueDate.localeCompare` trực tiếp không bọc `String(...)`).
 * 6. Tầng Chuẩn Hóa Biên Dữ Liệu (`normalizeEntityByCollection`) đảm bảo 100% mảng Firebase RTDB bị xóa hoặc biến thành Object được phục hồi thành Array chuẩn.
 */

import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';
import { normalizeEntityByCollection, normalizeCollectionList } from '../utils/entityNormalizer';
import { calculateBatchProgress } from '../pages/batches/BatchList/utils/batchProgress';
import { resolveDeclaredBasis } from '../utils/basisCalculation';
import { CoARules } from '../domains/coa/domain/rules';
import { EntityIdentityManager } from '../domain/identity/entityIdentity';
import {
  filterCriteriaSuggestions,
  CriterionSuggestionItem,
} from '../pages/qa/tccs-form/useExistingCriteriaSuggestions';
import { CriterionType } from '../types';
import { tccsFormSchema } from '../schemas/tccsSchema';
import {
  normalizeExtractedTccsData,
  linkCriteriaWithFormulaAndCatalog,
} from '../services/ai/tccsOcrService';
import { checkTCCSFormulaConflicts } from '../services/ai/tccsAssistantService';

function walkSourceFiles(dir: string): string[] {
  let results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results = results.concat(walkSourceFiles(fullPath));
    } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.(ts|tsx)$/.test(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

const SRC_DIR = path.resolve(__dirname, '..');
const ALL_SOURCE_FILES = walkSourceFiles(SRC_DIR);

describe('PQM Zero-Defect Codebase Invariant Gates (100% Source Coverage)', () => {
  it('Gate 1: 0 React Rules of Hooks violations (AST scan across all TSX components)', () => {
    const HOOK_RE = /^use[A-Z]/;
    const violations: Array<{
      file: string;
      component: string;
      earlyReturnLine: number;
      hook: string;
      hookLine: number;
    }> = [];

    for (const file of ALL_SOURCE_FILES.filter((f) => f.endsWith('.tsx'))) {
      const code = fs.readFileSync(file, 'utf8');
      const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

      const checkComponentBody = (block: ts.Block, compName: string) => {
        if (!block || !block.statements) return;
        let firstEarlyReturnLine: number | null = null;

        for (const stmt of block.statements) {
          const hasReturn = (node: ts.Node): boolean => {
            if (ts.isReturnStatement(node)) return true;
            if (ts.isFunctionLike(node)) return false;
            let found = false;
            ts.forEachChild(node, (c) => {
              if (hasReturn(c)) found = true;
            });
            return found;
          };

          const findHookCall = (node: ts.Node): { name: string; line: number } | null => {
            if (ts.isFunctionLike(node)) return null;
            if (ts.isCallExpression(node)) {
              const expr = node.expression;
              let name = '';
              if (ts.isIdentifier(expr)) name = expr.text;
              else if (ts.isPropertyAccessExpression(expr)) name = expr.name.text;
              if (HOOK_RE.test(name)) {
                return {
                  name,
                  line: sf.getLineAndCharacterOfPosition(node.getStart()).line + 1,
                };
              }
            }
            let res: { name: string; line: number } | null = null;
            ts.forEachChild(node, (c) => {
              if (!res) res = findHookCall(c);
            });
            return res;
          };

          if (firstEarlyReturnLine !== null) {
            const hook = findHookCall(stmt);
            if (hook) {
              violations.push({
                file: path.relative(SRC_DIR, file),
                component: compName,
                earlyReturnLine: firstEarlyReturnLine,
                hook: hook.name,
                hookLine: hook.line,
              });
            }
          }
          if (firstEarlyReturnLine === null && ts.isIfStatement(stmt) && hasReturn(stmt)) {
            firstEarlyReturnLine = sf.getLineAndCharacterOfPosition(stmt.getStart()).line + 1;
          }
        }
      };

      const visit = (node: ts.Node) => {
        if (
          ts.isFunctionDeclaration(node) &&
          node.name &&
          /^[A-Z]/.test(node.name.text) &&
          node.body
        ) {
          checkComponentBody(node.body, node.name.text);
        } else if (
          ts.isVariableDeclaration(node) &&
          ts.isIdentifier(node.name) &&
          /^[A-Z]/.test(node.name.text) &&
          node.initializer
        ) {
          let fn: ts.Expression = node.initializer;
          if (ts.isCallExpression(fn) && fn.arguments.length > 0) {
            fn = fn.arguments[0];
          }
          if ((ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) && ts.isBlock(fn.body)) {
            checkComponentBody(fn.body, node.name.text);
          }
        }
        ts.forEachChild(node, visit);
      };

      visit(sf);
    }

    expect(violations).toEqual([]);
  });

  it('Gate 2: 100% internal routes in navigate() and <Link to> match App.tsx routes (0 broken 404 links)', () => {
    const appFile = path.join(SRC_DIR, 'App.tsx');
    const appCode = fs.readFileSync(appFile, 'utf8');
    const definedRoutes = [...appCode.matchAll(/path="([^"]+)"/g)].map((m) => m[1]);

    const matchesDefinedRoute = (target: string): boolean => {
      const clean = target.split('?')[0].split('#')[0];
      if (clean === '/' || clean === '*') return true;
      const segs = clean.split('/').filter(Boolean);
      return definedRoutes.some((r) => {
        if (r === '*') return false;
        const rSegs = r.split('/').filter(Boolean);
        if (rSegs.length !== segs.length) return false;
        return rSegs.every((rs, idx) => rs.startsWith(':') || rs === segs[idx]);
      });
    };

    const brokenRoutes: Array<{ file: string; line: number; route: string }> = [];

    for (const file of ALL_SOURCE_FILES) {
      const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, idx) => {
        const trimmed = line.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
        const routeRegex = /(?:navigate\(\s*|to=\s*\{?\s*)(['"`])(\/[a-zA-Z0-9_\-\/:?=&${}.]+)\1/g;
        let match: RegExpExecArray | null;
        while ((match = routeRegex.exec(trimmed)) !== null) {
          const raw = match[2];
          const normalized = raw
            .replace(/\$\{[^}]+\}/g, ':param')
            .split('?')[0]
            .split('#')[0];
          if (
            normalized.startsWith('/') &&
            !normalized.startsWith('/api') &&
            !normalized.startsWith('/version.json') &&
            !normalized.startsWith('/assets') &&
            !matchesDefinedRoute(normalized)
          ) {
            brokenRoutes.push({
              file: path.relative(SRC_DIR, file),
              line: idx + 1,
              route: raw,
            });
          }
        }
      });
    }

    expect(brokenRoutes).toEqual([]);
  });

  it('Gate 3: 0 native blocking browser dialogs (alert / confirm / prompt) across entire codebase', () => {
    const dialogUsages: Array<{ file: string; line: number; text: string }> = [];

    for (const file of ALL_SOURCE_FILES) {
      const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, idx) => {
        const trimmed = line.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
        if (/\b(window\.)?(alert|confirm|prompt)\s*\(/.test(trimmed)) {
          dialogUsages.push({
            file: path.relative(SRC_DIR, file),
            line: idx + 1,
            text: trimmed,
          });
        }
      });
    }

    expect(dialogUsages).toEqual([]);
  });

  it('Gate 4: 0 dead no-op action handlers (onView / onEdit / onDelete / onClick = () => {})', () => {
    const deadHandlers: Array<{ file: string; line: number; text: string }> = [];

    for (const file of ALL_SOURCE_FILES) {
      const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, idx) => {
        const trimmed = line.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
        if (
          /on(Click|View|Edit|Delete|Change)\s*=\s*\{\s*\(\)\s*=>\s*\{\s*(\/\*.*?\*\/\s*)?\}\s*\}/.test(
            trimmed
          )
        ) {
          deadHandlers.push({
            file: path.relative(SRC_DIR, file),
            line: idx + 1,
            text: trimmed,
          });
        }
      });
    }

    expect(deadHandlers).toEqual([]);
  });

  it('Gate 5: 0 unguarded direct .localeCompare() calls on date/timestamp fields across entire codebase', () => {
    const unsafeDateSorts: Array<{ file: string; line: number; text: string }> = [];

    for (const file of ALL_SOURCE_FILES) {
      const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, idx) => {
        const trimmed = line.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
        if (
          /\.(testDate|mfgDate|expDate|issueDate|createdAt|updatedAt|timestamp)\.localeCompare\(/.test(
            trimmed
          )
        ) {
          unsafeDateSorts.push({
            file: path.relative(SRC_DIR, file),
            line: idx + 1,
            text: trimmed,
          });
        }
      });
    }

    expect(unsafeDateSorts).toEqual([]);
  });

  it('Gate 6: Boundary Entity Normalizer restores stripped RTDB arrays & object-maps into true Arrays', () => {
    const rawTccsFromRtdb: any = {
      id: 'tccs_1',
      productId: 'prod_1',
      // Firebase RTDB strips empty arrays to undefined and turns sparse arrays into objects
      mainQualityCriteria: { 0: { name: 'Độ ẩm', max: 5 } },
      safetyCriteria: undefined,
      alternateRules: null,
    };
    const normTccs = normalizeEntityByCollection('tccsList', rawTccsFromRtdb);
    expect(Array.isArray(normTccs.mainQualityCriteria)).toBe(true);
    expect(normTccs.mainQualityCriteria).toHaveLength(1);
    expect(Array.isArray(normTccs.safetyCriteria)).toBe(true);
    expect(Array.isArray(normTccs.alternateRules)).toBe(true);

    const rawFormulaFromRtdb: any = {
      id: 'form_1',
      productId: 'prod_1',
      ingredients: undefined,
      excipients: { 0: { name: 'Tinh bột', declaredContent: 100 } },
    };
    const normFormula = normalizeEntityByCollection('productFormulas', rawFormulaFromRtdb);
    expect(Array.isArray(normFormula.ingredients)).toBe(true);
    expect(Array.isArray(normFormula.excipients)).toBe(true);
    expect(normFormula.excipients).toHaveLength(1);

    const rawTestResultFromRtdb: any = {
      id: 'tr_1',
      batchId: 'batch_1',
      results: { 0: { criteriaName: 'Độ ẩm', value: '4.2', isPass: true } },
      extraCriteria: undefined,
      attachments: undefined,
      evaluationSnapshot: {
        overallStatus: 'PASS',
        criterionResults: { 0: { criteriaName: 'Độ ẩm', isPass: true } },
      },
    };
    const normTr = normalizeEntityByCollection('testResults', rawTestResultFromRtdb);
    expect(Array.isArray(normTr.results)).toBe(true);
    expect(Array.isArray(normTr.extraCriteria)).toBe(true);
    expect(Array.isArray(normTr.attachments)).toBe(true);
    expect(Array.isArray(normTr.evaluationSnapshot.criterionResults)).toBe(true);
    expect(normTr.evaluationSnapshot.criterionResults).toHaveLength(1);

    const normMaterials = normalizeCollectionList('rawMaterials', [
      { id: 'rm_1', name: 'Vitamin C', aliases: undefined } as any,
    ]);
    expect(Array.isArray(normMaterials[0].aliases)).toBe(true);

    // Also verify Firebase RTDB path names (snake_case) used by BaseFirebaseRepository
    const normFormulaFromRepo = normalizeEntityByCollection('product_formulas', rawFormulaFromRtdb);
    expect(Array.isArray(normFormulaFromRepo.ingredients)).toBe(true);
    expect(Array.isArray(normFormulaFromRepo.excipients)).toBe(true);

    const normMasterCriterion = normalizeEntityByCollection('master_criteria', {
      id: 'mc_1',
      canonicalName: 'Định tính',
      defaultUnit: undefined,
      aliases: undefined,
    } as any);
    expect(normMasterCriterion.defaultUnit).toBe('');
    expect(Array.isArray(normMasterCriterion.aliases)).toBe(true);
  });

  it('Gate 7: All primary Firebase RTDB ingestion boundaries enforce entityNormalizer', () => {
    const ingestionFiles = [
      path.join(SRC_DIR, 'hooks', 'useFirebaseSync.ts'),
      path.join(SRC_DIR, 'repositories', 'firebase', 'BaseFirebaseRepository.ts'),
      path.join(SRC_DIR, 'repositories', 'firebase', 'FirebaseMasterCriterionRepository.ts'),
      path.join(SRC_DIR, 'services', 'testResultService.ts'),
    ];

    for (const file of ingestionFiles) {
      const content = fs.readFileSync(file, 'utf8');
      const hasNormalizer =
        content.includes('normalizeEntityByCollection') ||
        content.includes('normalizeCollectionList') ||
        content.includes('this.normalizeRecordsMap') ||
        content.includes('this.normalizeRecord');
      expect(
        hasNormalizer,
        `Ingestion boundary ${path.relative(SRC_DIR, file)} must normalize RTDB payloads`
      ).toBe(true);
    }
  });

  it('Gate 8: Cold-start F5 reload tolerance — detail helpers & progress calculators never crash on undefined entity', () => {
    // 1. calculateBatchProgress must safely handle undefined/null/partial batch on Render 1 during F5 cold start
    expect(() => calculateBatchProgress(undefined, [])).not.toThrow();
    expect(calculateBatchProgress(undefined, [])).toEqual({
      progressPercent: 0,
      missingCriteria: [],
      requiredCriteria: [],
    });

    expect(() => calculateBatchProgress(null, undefined as any)).not.toThrow();
    expect(() =>
      calculateBatchProgress(
        {
          id: 'batch_cold_start',
          tccs: {
            mainQualityCriteria: { 0: { name: 'Định lượng', type: 'NUMBER' } },
            alternateRules: { 0: { main: 'Định lượng', alt: 'Độ ẩm' } },
          },
        },
        undefined as any
      )
    ).not.toThrow();

    // 2. resolveDeclaredBasis must safely handle undefined formula or non-object formula on cold start
    expect(() =>
      resolveDeclaredBasis({ name: 'Vitamin C', min: 90, max: 110, unit: 'mg' }, undefined)
    ).not.toThrow();

    // 3. CoARules.buildCriteriaAndFootnotes must safely handle sparse/object-map criterionResults & alternateRules
    expect(() =>
      CoARules.buildCriteriaAndFootnotes(
        {
          overallStatus: 'PASS',
          criterionResults: {
            0: { criteriaName: 'Định lượng', value: '100', isPass: true, alternateState: 'NONE' },
          } as any,
        } as any,
        {
          id: 'tccs_1',
          alternateRules: { 0: { main: 'Định lượng', alt: 'Độ ẩm' } } as any,
        } as any
      )
    ).not.toThrow();

    // 4. EntityIdentityManager.validateTestResultLab must safely handle partial/legacy laboratory records
    expect(() =>
      EntityIdentityManager.validateTestResultLab(
        { id: 'tr_1', batchId: 'b_1', labName: 'Viện Kiểm Nghiệm' } as any,
        [
          {
            id: 'lab_1',
            canonicalName: undefined as any,
            code: undefined as any,
            aliases: [null as any, 'VKN'],
          } as any,
        ]
      )
    ).not.toThrow();

    // 5. filterCriteriaSuggestions supports Vietnamese accent-insensitive search, alias lookup, and category focus suggestions
    const mockCatalog: CriterionSuggestionItem[] = [
      {
        id: 'c_1',
        canonicalName: 'Định lượng Vitamin C',
        defaultUnit: 'mg/viên',
        type: CriterionType.NUMBER,
        category: 'QUALITY',
        usageCount: 8,
        source: 'TCCS',
        aliases: ['Ascorbic acid'],
      },
      {
        id: 'c_2',
        canonicalName: 'Tổng số vi sinh vật hiếu khí',
        defaultUnit: 'CFU/g',
        type: CriterionType.NUMBER,
        category: 'MICROBIO',
        usageCount: 15,
        source: 'TCCS',
        aliases: ['TSVSVHK', 'TAMC'],
      },
    ];
    // Empty query on focus in Microbiological table returns MICROBIO items immediately
    const focusMicro = filterCriteriaSuggestions(mockCatalog, '', {
      preferredCategories: ['MICROBIO'],
    });
    expect(focusMicro).toHaveLength(1);
    expect(focusMicro[0].canonicalName).toBe('Tổng số vi sinh vật hiếu khí');

    // Accent-insensitive search ("dinh luong") finds "Định lượng Vitamin C"
    const accentFreeMatch = filterCriteriaSuggestions(mockCatalog, 'dinh luong');
    expect(accentFreeMatch[0]?.canonicalName).toBe('Định lượng Vitamin C');

    // Alias search ("TAMC") finds "Tổng số vi sinh vật hiếu khí"
    const aliasMatch = filterCriteriaSuggestions(mockCatalog, 'TAMC');
    expect(aliasMatch[0]?.canonicalName).toBe('Tổng số vi sinh vật hiếu khí');

    // 6. tccsFormSchema validates criteria without id and with exponent / string limits ("2×10³", "10⁴")
    const validTccs = tccsFormSchema.safeParse({
      productId: 'prod_1',
      code: 'TCCS-01:2026',
      issueDate: '2026-11-27',
      mainQualityCriteria: [
        {
          name: 'Bacillus clausii',
          type: 'NUMBER',
          unit: 'CFU/g',
          min: '10⁸',
          max: '10⁹',
          declaredContent: '2×10⁸',
        },
      ],
      safetyCriteria: [
        { name: 'Tổng số vi sinh vật hiếu khí', type: 'NUMBER', unit: 'CFU/g', max: '2×10³' },
        { name: 'Escherichia coli', type: 'TEXT', unit: '/ 1g', expectedText: 'Không được có' },
      ],
    });
    expect(validTccs.success).toBe(true);

    // 7. normalizeExtractedTccsData normalizes scanned hardcopy TCCS metadata, exponents, categories, product matching & formula linking
    const normTccsScan = normalizeExtractedTccsData(
      {
        code: 'TCCS 08:2025/V-BIOTECH',
        productName: 'Thực phẩm bảo vệ sức khỏe: MEN VI SINH BIO-PLUS',
        issueDate: 'Ngày 15 tháng 08 năm 2025',
        packaging: 'Hộp 20 ống x 10ml',
        storage: 'Nơi khô mát, dưới 30°C',
        shelfLife: '36 tháng',
        standardRefs: ['DĐVN V', 'QCVN 8-2:2011/BYT'],
        formulaIngredients: [
          { name: 'Bacillus clausii', declaredContent: '2 x 10^9', unit: 'CFU/10ml' },
          { name: 'Kẽm gluconat', declaredContent: '70', elementalContent: '10', unit: 'mg' },
        ],
        mainCriteria: [
          { name: 'Cảm quan', type: 'TEXT', expectedText: 'Hỗn dịch đồng nhất' },
          {
            name: 'Bacillus clausii',
            type: 'NUMBER',
            unit: 'CFU/10ml',
            min: '≥ 2 x 10^9',
            declaredContent: '2 x 10^9',
          },
          { name: 'Định lượng Kẽm', type: 'NUMBER', unit: 'mg', expectedText: '9,0 - 11,0' },
        ],
        microbiologicalCriteria: [
          {
            name: 'Tổng số vi sinh vật hiếu khí',
            type: 'NUMBER',
            unit: 'CFU/ml',
            max: '≤ 2 x 10^3',
          },
          { name: 'Escherichia coli', type: 'TEXT', unit: '/ 1ml', expectedText: 'Không được có' },
        ],
        heavyMetalCriteria: [
          { name: 'Arsen (As) tổng số', type: 'NUMBER', unit: 'mg/kg', max: '5,0' },
          { name: 'Arsen vô cơ', type: 'NUMBER', unit: 'mg/kg', max: '1,5' },
        ],
      },
      [{ id: 'p_bio', code: 'BIO01', name: 'Men vi sinh Bio Plus', status: 'ACTIVE' } as any]
    );
    expect(normTccsScan.issueDate).toBe('2025-08-15');
    expect(normTccsScan.matchedProduct?.id).toBe('p_bio');
    expect(normTccsScan.mainCriteria).toHaveLength(3);
    expect(normTccsScan.mainCriteria[1].min).toBe('2×10⁹');
    expect(normTccsScan.mainCriteria[1].formulaIngredientId).toBe('Bacillus clausii');
    expect(normTccsScan.mainCriteria[2].min).toBe(9);
    expect(normTccsScan.mainCriteria[2].max).toBe(11);
    expect(normTccsScan.mainCriteria[2].formulaIngredientId).toBe('Kẽm gluconat');
    expect(normTccsScan.mainCriteria[2].declaredContent).toBe(10);
    expect(normTccsScan.mainCriteria[2].calculationBasis).toBe('ELEMENTAL');
    expect(normTccsScan.linkedFormulaCount).toBe(2);
    expect(normTccsScan.microbiologicalCriteria[0].max).toBe('2×10³');
    expect(normTccsScan.heavyMetalCriteria[0].max).toBe(5);
    expect(normTccsScan.alternateRules).toHaveLength(1);

    const synLink = linkCriteriaWithFormulaAndCatalog(
      [
        {
          name: 'Hàm lượng Acid ascorbic',
          type: CriterionType.NUMBER,
          unit: 'mg',
          min: 450,
          max: 550,
        },
      ],
      [{ id: 'ing_vc', name: 'Vitamin C', declaredContent: 500, unit: 'mg' }]
    );
    expect(synLink.linkedCount).toBe(1);
    expect(synLink.linkedCriteria[0].formulaIngredientId).toBe('Vitamin C');
    expect(synLink.linkedCriteria[0].declaredContent).toBe(500);
    expect(normTccsScan.alternateRules[0]).toEqual({
      main: 'Arsen (As) tổng số',
      alt: 'Arsen vô cơ',
      type: 'FAIL_RETRY',
    });
  });

  it('Gate 7: 0 console.log() calls across src/ production files (use src/utils/logger.ts instead)', () => {
    const consoleLogUsages: Array<{ file: string; line: number; text: string }> = [];

    for (const file of ALL_SOURCE_FILES) {
      const rel = path.relative(SRC_DIR, file).replace(/\\/g, '/');
      if (rel === 'utils/logger.ts') continue;
      const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, idx) => {
        const trimmed = line.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
        if (/\bconsole\.log\s*\(/.test(trimmed)) {
          consoleLogUsages.push({
            file: rel,
            line: idx + 1,
            text: trimmed,
          });
        }
      });
    }

    expect(consoleLogUsages).toEqual([]);
  });

  it('Gate 8: No-Any Ratchet Gate (any count must never exceed locked ceiling)', () => {
    const ANY_RE = /:\s*any\b|\bas\s+any\b|<any>/g;
    let totalAny = 0;
    let domainAny = 0;

    for (const file of ALL_SOURCE_FILES) {
      const rel = path.relative(SRC_DIR, file).replace(/\\/g, '/');
      const code = fs.readFileSync(file, 'utf8');
      const count = (code.match(ANY_RE) || []).length;
      totalAny += count;
      if (rel.startsWith('domain/')) {
        domainAny += count;
      }
    }

    // Khóa trần sau GĐ 3 (Baseline: 1566 toàn src/, 251 trong src/domain/)
    expect(domainAny).toBeLessThanOrEqual(110);
    expect(totalAny).toBeLessThanOrEqual(1420);
  });
});
