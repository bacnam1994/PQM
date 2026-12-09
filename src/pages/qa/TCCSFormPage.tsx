import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeftIcon,
  ArrowPathIcon,
  InformationCircleIcon,
  SparklesIcon,
} from '@heroicons/react/24/outline';
import { useAppStore } from '../../store/useAppStore';
import { useShallow } from 'zustand/react/shallow';
import { useForm, useFormDraft } from '../../hooks';
import { CriterionType, TCCS, Criterion, Product, AlternateRule } from '../../types';
import {
  generateId,
  ensureArray,
  removeUndefined,
  autoFormatInput,
  parseNumberFromText,
} from '../../utils';
import { SpecialCharToolbar } from '../../components';
import {
  PHARMACOPOEIA_TEMPLATES,
  generateCriteriaFromFormula,
  DosageFormType,
} from '../../services/ai/tccsAssistantService';
import {
  extractTccsFromFiles,
  NormalizedTccsExtractionResult,
  linkCriteriaWithFormulaAndCatalog,
} from '../../services/ai/tccsOcrService';
import { useCreateTCCSMutation, useUpdateTCCSMutation } from '../../hooks/queries/useTCCSQueries';
import {
  useCreateFormulaMutation,
  useUpdateFormulaMutation,
} from '../../hooks/queries/useProductQueries';
import { TccsGeneralSection } from './tccs-form/TccsGeneralSection';
import { TccsMainCriteriaTable } from './tccs-form/TccsMainCriteriaTable';
import { TccsSafetyCriteriaTable } from './tccs-form/TccsSafetyCriteriaTable';
import { TccsAlternateRulesSection } from './tccs-form/TccsAlternateRulesSection';
import { OperationalDraftBanner } from '../../components/operational';
import { useWorkflowActions } from '../../hooks/useWorkflowActions';
import toast from 'react-hot-toast';

import {
  COMMON_CRITERIA_UNITS,
  TccsFormState,
  initialTccsFormState,
  calculateRangePreview,
  validateTCCS,
  sanitizeTccsCriterion,
} from './tccs-form/tccsFormUtils';
import { TccsScanStatusBanner } from './tccs-form/TccsScanStatusBanner';

export { COMMON_CRITERIA_UNITS };

const TCCSFormPage = () => {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const cloneId = searchParams.get('cloneId');
  const navigate = useNavigate();

  const { products, tccsList, productFormulas, addProduct, notify } = useAppStore(
    useShallow((s) => ({
      products: s.products,
      tccsList: s.tccsList,
      productFormulas: s.productFormulas,
      addProduct: s.addProduct,
      notify: s.notify,
    }))
  );

  const createTCCSMutation = useCreateTCCSMutation();
  const updateTCCSMutation = useUpdateTCCSMutation();
  const createFormulaMutation = useCreateFormulaMutation();
  const updateFormulaMutation = useUpdateFormulaMutation();
  const { canExecute } = useWorkflowActions('TCCS', id);

  const [productSearch, setProductSearch] = useState('');
  const [showProductDropdown, setShowProductDropdown] = useState(false);
  const isInitializedRef = useRef<string | null>(null);
  const tccsFileInputRef = useRef<HTMLInputElement | null>(null);
  const [isScanningTccs, setIsScanningTccs] = useState(false);
  const [scanProgress, setScanProgress] = useState<{ step: string; percent: number } | null>(null);
  const [scanSummary, setScanSummary] = useState<NormalizedTccsExtractionResult | null>(null);

  const {
    values: formValues,
    setValues,
    validate,
    handleChange,
    setFieldValue,
    addToArray,
    removeFromArray,
    updateInArray,
    errors,
  } = useForm(initialTccsFormState, validateTCCS);

  const skipSave = useCallback((vals: TccsFormState) => {
    const hasCode = Boolean(vals?.code && vals.code.trim() !== '');
    const hasProduct = Boolean(vals?.productId && vals.productId.trim() !== '');
    const hasCriterionName = [
      ...(vals?.mainCriteria || []),
      ...(vals?.microbiologicalCriteria || []),
      ...(vals?.heavyMetalCriteria || []),
      ...(vals?.mycotoxinCriteria || []),
    ].some((c) => Boolean(c?.name && c.name.trim() !== ''));
    return !hasCode && !hasProduct && !hasCriterionName;
  }, []);

  const { clearDraft, hasDraft, draftTimestamp, restoreDraft, discardDraft } = useFormDraft({
    key: 'tccs_form_draft',
    formValues,
    setFormValues: setValues,
    isEnabled: !id && !cloneId,
    skipSave,
    onDraftLoaded: (draft) => {
      if (!id && !cloneId) {
        setValues(draft);
        if (draft.productId) {
          const p = products.find((prod) => prod.id === draft.productId);
          if (p) setProductSearch(`${p.code} - ${p.name}`);
        }
      }
    },
  });

  useEffect(() => {
    const targetId = id || cloneId;
    if (!targetId) {
      isInitializedRef.current = null;
      return;
    }
    if (tccsList.length > 0 && isInitializedRef.current !== targetId) {
      const existing = tccsList.find((t) => t.id === targetId);
      if (existing) {
        isInitializedRef.current = targetId;
        const HEAVY_METAL_KEYWORDS = ['asen', 'chì', 'thủy ngân', 'cadmi', 'pb', 'cd', 'hg', 'as'];
        const MYCOTOXIN_KEYWORDS = [
          'aflatoxin',
          'ochratoxin',
          'patulin',
          'zearalenone',
          'độc tố vi nấm',
          'mycotoxin',
          'dư lượng',
        ];
        const safetyList = existing.safetyCriteria || [];
        const microList = safetyList.filter((c: any) => {
          if (!c) return false;
          if (c.category === 'micro') return true;
          if (c.category) return false;
          const nl = (c.name || '').toLowerCase();
          return (
            !HEAVY_METAL_KEYWORDS.some((kw) => nl.includes(kw)) &&
            !MYCOTOXIN_KEYWORDS.some((kw) => nl.includes(kw))
          );
        });
        const metalList = safetyList.filter((c: any) => {
          if (!c) return false;
          if (c.category === 'metal') return true;
          if (c.category) return false;
          const nl = (c.name || '').toLowerCase();
          return HEAVY_METAL_KEYWORDS.some((kw) => nl.includes(kw));
        });
        const mycotoxinList = safetyList.filter((c: any) => {
          if (!c) return false;
          if (c.category === 'mycotoxin' || c.category === 'other') return true;
          if (c.category) return false;
          const nl = (c.name || '').toLowerCase();
          return MYCOTOXIN_KEYWORDS.some((kw) => nl.includes(kw));
        });

        setValues({
          productId: existing.productId,
          code: cloneId ? `${existing.code}-COPY` : existing.code,
          issueDate: existing.issueDate || new Date().toISOString().split('T')[0],
          packaging: existing.packaging || '',
          storage: existing.storage || '',
          shelfLife: existing.shelfLife || '',
          standardRefs:
            typeof existing.standardRefs === 'string'
              ? existing.standardRefs
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean)
              : existing.standardRefs || [],
          mainCriteria: existing.mainQualityCriteria || [],
          microbiologicalCriteria: microList,
          heavyMetalCriteria: metalList,
          mycotoxinCriteria: mycotoxinList,
          alternateRules: existing.alternateRules || [],
        });
        const p = products.find((prod) => prod.id === existing.productId);
        if (p) setProductSearch(`${p.code} - ${p.name}`);
      } else {
        notify({ type: 'ERROR', message: 'Không tìm thấy hồ sơ TCCS!' });
        navigate('/tccs');
      }
    } else if (
      targetId &&
      isInitializedRef.current === targetId &&
      !productSearch &&
      formValues.productId &&
      products.length > 0
    ) {
      const p = products.find((prod) => prod.id === formValues.productId);
      if (p) setProductSearch(`${p.code} - ${p.name}`);
    }
  }, [
    id,
    cloneId,
    tccsList,
    products,
    productSearch,
    formValues.productId,
    setValues,
    notify,
    navigate,
  ]);

  const selectedFormula = useMemo(() => {
    return productFormulas.find((f) => f.productId === formValues.productId);
  }, [productFormulas, formValues.productId]);

  const productIngredients = useMemo(() => {
    if (selectedFormula) {
      return [...(selectedFormula.ingredients || []), ...(selectedFormula.excipients || [])];
    }
    if (scanSummary && scanSummary.extractedFormulaIngredients.length > 0) {
      return [
        ...scanSummary.extractedFormulaIngredients,
        ...scanSummary.extractedFormulaExcipients,
      ];
    }
    return [];
  }, [selectedFormula, scanSummary]);

  // Tự động khớp nối (link) các chỉ tiêu chất lượng chính với Thành phần Công thức mỗi khi chọn Sản phẩm hoặc Công thức thay đổi
  useEffect(() => {
    if (!productIngredients || productIngredients.length === 0) return;
    const currentMain = ensureArray(formValues.mainCriteria);
    if (currentMain.length === 0) return;

    const { linkedCriteria, linkedCount } = linkCriteriaWithFormulaAndCatalog(
      currentMain,
      productIngredients
    );
    if (linkedCount === 0) return;

    const hasNewLinks = linkedCriteria.some((c, idx) => {
      const prev = currentMain[idx];
      return (
        c.formulaIngredientId !== prev?.formulaIngredientId ||
        String(c.declaredContent ?? '') !== String(prev?.declaredContent ?? '')
      );
    });

    if (hasNewLinks) {
      setFieldValue('mainCriteria', linkedCriteria);
    }
  }, [formValues.productId, productIngredients, formValues.mainCriteria, setFieldValue]);

  const allCriteriaNames = useMemo(() => {
    const currentFormNames: string[] = [];
    const seen = new Set<string>();
    const addName = (name?: string, toCurrent = false) => {
      const clean = (name || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        if (toCurrent) currentFormNames.push(clean);
      }
    };

    // Ưu tiên đưa các chỉ tiêu đang nhập trên chính TCCS này lên đầu danh sách (phục vụ chọn Điều kiện thay thế TC1 -> TC2)
    [
      ...ensureArray(formValues.mainCriteria),
      ...ensureArray(formValues.microbiologicalCriteria),
      ...ensureArray(formValues.heavyMetalCriteria),
      ...ensureArray(formValues.mycotoxinCriteria),
    ].forEach((c) => addName(c?.name, true));

    const historicalNames: string[] = [];
    tccsList.forEach((t) => {
      ensureArray(t.mainQualityCriteria).forEach((c) => {
        const clean = (c?.name || '').trim();
        if (clean && !seen.has(clean.toLowerCase())) {
          seen.add(clean.toLowerCase());
          historicalNames.push(clean);
        }
      });
      ensureArray(t.safetyCriteria).forEach((c) => {
        const clean = (c?.name || '').trim();
        if (clean && !seen.has(clean.toLowerCase())) {
          seen.add(clean.toLowerCase());
          historicalNames.push(clean);
        }
      });
    });

    return [...currentFormNames, ...historicalNames.sort((a, b) => a.localeCompare(b, 'vi'))];
  }, [
    tccsList,
    formValues.mainCriteria,
    formValues.microbiologicalCriteria,
    formValues.heavyMetalCriteria,
    formValues.mycotoxinCriteria,
  ]);

  const handleApplyPharmacopoeiaTemplate = (dosageForm: DosageFormType) => {
    const template = PHARMACOPOEIA_TEMPLATES[dosageForm];
    if (!template) return;
    let added = 0;
    template.criteria.forEach((crit) => {
      if (
        !ensureArray(formValues.mainCriteria).some(
          (c) => (c?.name || '').toLowerCase() === (crit.name || '').toLowerCase()
        )
      ) {
        addToArray('mainCriteria', crit);
        added++;
      }
    });
    toast.success(`Đã thêm ${added} chỉ tiêu từ Dược điển cho dạng ${template.label}!`);
  };

  const handleFetchCriteriaFromFormula = (tolerancePercent: number) => {
    if (!selectedFormula) {
      toast.error('Sản phẩm chưa có công thức!');
      return;
    }
    const criteria = generateCriteriaFromFormula(selectedFormula, tolerancePercent);
    let added = 0;
    criteria.forEach((crit) => {
      if (!formValues.mainCriteria.some((c) => c.name.toLowerCase() === crit.name.toLowerCase())) {
        addToArray('mainCriteria', crit);
        added++;
      }
    });
    toast.success(`Đã đồng bộ ${added} chỉ tiêu từ công thức!`);
  };

  const handleProductSelect = (product: Product) => {
    setFieldValue('productId', product.id);
    setProductSearch(`${product.code} - ${product.name}`);
    setShowProductDropdown(false);

    // Khi người dùng chọn sản phẩm cho TCCS vừa scan, cập nhật trạng thái đã khớp trên banner và tự động link Công thức của sản phẩm đó
    const prodFormula = productFormulas.find((f) => f.productId === product.id);
    const formulaIngs = prodFormula
      ? [...ensureArray(prodFormula.ingredients), ...ensureArray(prodFormula.excipients)]
      : scanSummary
        ? [...scanSummary.extractedFormulaIngredients, ...scanSummary.extractedFormulaExcipients]
        : [];

    if (formulaIngs.length > 0) {
      const { linkedCriteria, linkedCount } = linkCriteriaWithFormulaAndCatalog(
        ensureArray(formValues.mainCriteria),
        formulaIngs
      );
      if (linkedCount > 0) {
        setFieldValue('mainCriteria', linkedCriteria);
      }
      if (scanSummary) {
        setScanSummary({
          ...scanSummary,
          matchedProduct: product,
          linkedFormulaCount: linkedCount,
        });
      }
    } else if (scanSummary) {
      setScanSummary({
        ...scanSummary,
        matchedProduct: product,
      });
    }
  };

  // Tạo Sản phẩm (nếu chưa có) và tạo/bổ sung Công thức từ dữ liệu bản cứng TCCS - dùng chung cho auto-scan và nút tạo nhanh
  const ensureProductAndFormula = async (
    data: NormalizedTccsExtractionResult,
    product?: Product
  ): Promise<Product | undefined> => {
    let target = product;
    if (!target && data.productName) {
      const cleanName = data.productName.trim();
      const code =
        data.productCode?.trim().toUpperCase() ||
        `SP-${cleanName
          .normalize('NFD')
          .replace(/[\\u0300-\\u036f]/g, '')
          .replace(/[^a-zA-Z0-9]/g, '')
          .slice(0, 6)
          .toUpperCase()}-${Date.now().toString().slice(-3)}`;
      const nowIso = new Date().toISOString();
      const created: Product = {
        id: generateId('prod'),
        code,
        name: cleanName,
        group: 'Thực phẩm bảo vệ sức khỏe',
        status: 'ACTIVE' as any,
        registrationNo: data.code || '',
        registrationDate: data.issueDate || nowIso.split('T')[0],
        registrant: 'V-BIOTECH',
        description: data.packaging || '',
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await addProduct(created);
      target = created;
    }

    if (
      target &&
      (data.extractedFormulaIngredients.length > 0 || data.extractedFormulaExcipients.length > 0)
    ) {
      const existing = productFormulas.find((f) => f.productId === target!.id);
      const nowIso = new Date().toISOString();
      if (!existing) {
        await createFormulaMutation.mutateAsync({
          id: generateId('form'),
          productId: target.id,
          ingredients: data.extractedFormulaIngredients,
          excipients: data.extractedFormulaExcipients,
          packaging: data.packaging || '',
          storage: data.storage || '',
          shelfLife: data.shelfLife || '',
          createdAt: nowIso,
          updatedAt: nowIso,
        } as any);
      } else if (ensureArray(existing.ingredients).length === 0) {
        await updateFormulaMutation.mutateAsync({
          formula: {
            ...existing,
            ingredients: data.extractedFormulaIngredients,
            excipients:
              ensureArray(existing.excipients).length > 0
                ? existing.excipients
                : data.extractedFormulaExcipients,
            updatedAt: nowIso,
          },
        });
      }
    }
    return target;
  };

  const [isCreatingQuickProduct, setIsCreatingQuickProduct] = useState(false);

  const handleQuickCreateProductAndFormulaFromScan = async () => {
    if (!scanSummary) return;
    setIsCreatingQuickProduct(true);
    try {
      const current =
        scanSummary.matchedProduct ||
        (formValues.productId ? products.find((p) => p.id === formValues.productId) : undefined);
      const target = await ensureProductAndFormula(
        {
          ...scanSummary,
          productName: scanSummary.productName || productSearch.trim() || 'Sản phẩm mới',
        },
        current
      );
      if (!target) return;

      const existing = productFormulas.find((f) => f.productId === target.id);
      const formulaIngs =
        existing && ensureArray(existing.ingredients).length > 0
          ? [...ensureArray(existing.ingredients), ...ensureArray(existing.excipients)]
          : [...scanSummary.extractedFormulaIngredients, ...scanSummary.extractedFormulaExcipients];

      setFieldValue('productId', target.id);
      setProductSearch(`${target.code} - ${target.name}`);
      setShowProductDropdown(false);
      const { linkedCriteria, linkedCount } = linkCriteriaWithFormulaAndCatalog(
        ensureArray(formValues.mainCriteria),
        formulaIngs
      );
      setFieldValue('mainCriteria', linkedCriteria);
      setScanSummary({ ...scanSummary, matchedProduct: target, linkedFormulaCount: linkedCount });
      toast.success(
        `Đã liên kết Sản phẩm "${target.name}" và khớp nối ${linkedCount} chỉ tiêu với Công thức!`
      );
    } catch (err: any) {
      console.error('Lỗi tạo nhanh Sản phẩm / Công thức từ TCCS:', err);
      toast.error(err?.message || 'Không thể tạo nhanh Sản phẩm / Công thức');
    } finally {
      setIsCreatingQuickProduct(false);
    }
  };

  // Tự động mở hộp thoại chọn file nếu điều hướng từ nút "Scan bản cứng TCCS" (?autoScan=1)
  useEffect(() => {
    if (searchParams.get('autoScan') === '1' && tccsFileInputRef.current) {
      const timer = setTimeout(() => {
        tccsFileInputRef.current?.click();
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [searchParams]);

  const handleScanTccsFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const files: File[] = Array.from(fileList);
    e.target.value = '';

    setIsScanningTccs(true);
    setScanProgress({ step: 'Đang chuẩn bị đọc bản cứng TCCS...', percent: 5 });

    try {
      const extracted = await extractTccsFromFiles(
        files,
        products,
        (step, percent) => {
          setScanProgress({ step, percent });
        },
        {
          productFormulas,
          currentProductId: formValues.productId || undefined,
        }
      );

      let targetProduct = extracted.matchedProduct;
      try {
        targetProduct = await ensureProductAndFormula(extracted, targetProduct);
      } catch (syncErr) {
        console.warn('[TCCS OCR] Không thể tự động đồng bộ Sản phẩm/Công thức:', syncErr);
      }

      setScanSummary({
        ...extracted,
        matchedProduct: targetProduct,
      });

      setValues((prev) => ({
        ...prev,
        productId: targetProduct?.id || prev.productId,
        code: extracted.code || prev.code,
        issueDate: extracted.issueDate || prev.issueDate,
        packaging: extracted.packaging || prev.packaging,
        storage: extracted.storage || prev.storage,
        shelfLife: extracted.shelfLife || prev.shelfLife,
        standardRefs:
          extracted.standardRefs.length > 0 ? extracted.standardRefs : prev.standardRefs,
        mainCriteria:
          extracted.mainCriteria.length > 0 ? extracted.mainCriteria : prev.mainCriteria,
        microbiologicalCriteria:
          extracted.microbiologicalCriteria.length > 0
            ? extracted.microbiologicalCriteria
            : prev.microbiologicalCriteria,
        heavyMetalCriteria:
          extracted.heavyMetalCriteria.length > 0
            ? extracted.heavyMetalCriteria
            : prev.heavyMetalCriteria,
        mycotoxinCriteria:
          extracted.mycotoxinCriteria.length > 0
            ? extracted.mycotoxinCriteria
            : prev.mycotoxinCriteria,
        alternateRules:
          extracted.alternateRules.length > 0 ? extracted.alternateRules : prev.alternateRules,
      }));

      if (targetProduct) {
        setProductSearch(`${targetProduct.code} - ${targetProduct.name}`);
      } else if (extracted.productName) {
        setProductSearch(extracted.productName);
        setShowProductDropdown(true);
      }

      const totalCriteriaCount =
        extracted.mainCriteria.length +
        extracted.microbiologicalCriteria.length +
        extracted.heavyMetalCriteria.length +
        extracted.mycotoxinCriteria.length;

      toast.success(
        `Đã trích xuất ${totalCriteriaCount} chỉ tiêu (${extracted.linkedFormulaCount} chỉ tiêu đã khớp nối Công thức)!`
      );
    } catch (err: any) {
      console.error('[TCCS OCR Error]:', err);
      toast.error(err?.message || 'Lỗi khi quét bản cứng TCCS. Vui lòng thử lại.');
    } finally {
      setIsScanningTccs(false);
      setScanProgress(null);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) {
      const currentErrors = validateTCCS(formValues);
      const firstErrorMsg = Object.values(currentErrors)[0];
      toast.error(
        firstErrorMsg ||
          'Vui lòng kiểm tra lại các trường thông tin bắt buộc hoặc giới hạn Min/Max!'
      );
      return;
    }

    const existingTccs = id && !cloneId ? tccsList.find((t) => t.id === id) : undefined;

    const tccsData: TCCS = removeUndefined({
      id: id && !cloneId ? id : generateId('tccs'),
      productId: formValues.productId,
      code: formValues.code.toUpperCase(),
      issueDate: formValues.issueDate,
      packaging: formValues.packaging,
      storage: formValues.storage,
      shelfLife: formValues.shelfLife,
      standardRefs: formValues.standardRefs?.join(', ') || '',
      isActive: existingTccs ? existingTccs.isActive : true,
      composition: existingTccs?.composition || '',
      mainQualityCriteria: ensureArray(formValues.mainCriteria)
        .filter((c) => c && c.name && String(c.name).trim() !== '')
        .map((c) => sanitizeTccsCriterion(c)),
      safetyCriteria: [
        ...ensureArray(formValues.microbiologicalCriteria)
          .filter((c) => c && c.name && String(c.name).trim() !== '')
          .map((c) => sanitizeTccsCriterion(c, 'micro')),
        ...ensureArray(formValues.heavyMetalCriteria)
          .filter((c) => c && c.name && String(c.name).trim() !== '')
          .map((c) => sanitizeTccsCriterion(c, 'metal')),
        ...ensureArray(formValues.mycotoxinCriteria)
          .filter((c) => c && c.name && String(c.name).trim() !== '')
          .map((c) => sanitizeTccsCriterion(c, 'mycotoxin')),
      ],
      alternateRules: ensureArray(formValues.alternateRules).filter((r) => r && r.main && r.alt),
      createdAt: existingTccs?.createdAt || new Date().toISOString(),
    });

    try {
      if (id && !cloneId) {
        await updateTCCSMutation.mutateAsync({ tccs: tccsData, oldTCCS: existingTccs });
        notify({ type: 'SUCCESS', title: 'Thành công', message: 'Đã cập nhật hồ sơ TCCS.' });
      } else {
        await createTCCSMutation.mutateAsync({ tccs: tccsData });
        clearDraft();
        notify({ type: 'SUCCESS', title: 'Thành công', message: 'Đã tạo hồ sơ TCCS mới.' });
      }
      navigate('/tccs');
    } catch (err: any) {
      console.error(err);
      toast.error(err.message || 'Lỗi khi lưu TCCS');
    }
  };

  const isSubmitting = createTCCSMutation.isPending || updateTCCSMutation.isPending;

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => navigate('/tccs')}
            className="p-2 bg-surface text-ink-muted hover:text-emerald-700 dark:hover:text-emerald-400 rounded-lg border border-border shadow-xs transition-colors cursor-pointer"
          >
            <ArrowLeftIcon className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-ink tracking-tight">
              {id && !cloneId ? 'Chỉnh sửa TCCS' : cloneId ? 'Sao chép TCCS' : 'Tạo TCCS mới'}
            </h1>
            <p className="text-xs text-ink-muted mt-0.5">
              Xây dựng tiêu chuẩn cơ sở thủ công hoặc quét tự động từ bản cứng TCCS (PDF / Ảnh chụp)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <input
            ref={tccsFileInputRef}
            type="file"
            accept="application/pdf,image/*"
            multiple
            className="hidden"
            onChange={handleScanTccsFiles}
          />
          <button
            type="button"
            disabled={isScanningTccs}
            onClick={() => tccsFileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-semibold text-xs shadow-xs transition-all active:scale-[0.98] disabled:opacity-50 cursor-pointer"
          >
            {isScanningTccs ? (
              <ArrowPathIcon className="w-4 h-4 animate-spin" />
            ) : (
              <SparklesIcon className="w-4 h-4" />
            )}
            <span>
              {isScanningTccs ? 'Đang đọc bản cứng TCCS...' : 'Scan bản cứng TCCS (PDF / Ảnh)'}
            </span>
          </button>
        </div>
      </div>

      <TccsScanStatusBanner
        isScanningTccs={isScanningTccs}
        scanProgress={scanProgress}
        scanSummary={scanSummary}
        selectedFormula={selectedFormula}
        isCreatingQuickProduct={isCreatingQuickProduct}
        onQuickCreateProductAndFormula={handleQuickCreateProductAndFormulaFromScan}
        onDismissSummary={() => setScanSummary(null)}
      />
      <OperationalDraftBanner
        hasDraft={hasDraft && !id && !cloneId}
        draftTimestamp={draftTimestamp}
        onRestore={restoreDraft}
        onDiscard={discardDraft}
      />

      <div className="bg-surface rounded-xl shadow-xs border border-border p-6">
        <form onSubmit={handleSave} className="space-y-6">
          <SpecialCharToolbar />
          <datalist id="criteria-unit-suggestions">
            {COMMON_CRITERIA_UNITS.map((unit) => (
              <option key={unit} value={unit} />
            ))}
          </datalist>

          {(!id || cloneId) && (
            <div className="bg-blue-500/10 p-4 rounded-xl border border-blue-500/20 flex gap-3">
              <InformationCircleIcon className="text-blue-600 dark:text-blue-400 shrink-0 w-5 h-5 mt-0.5" />
              <div className="text-xs text-blue-800 dark:text-blue-300 leading-relaxed">
                Để đổi tên một chỉ tiêu đã có trên toàn hệ thống, vui lòng sử dụng trang{' '}
                <a href="/criteria" target="_blank" className="font-bold underline">
                  Danh mục Chỉ tiêu
                </a>
                . Việc sửa tên trực tiếp ở đây sẽ tạo một chỉ tiêu mới.
              </div>
            </div>
          )}

          {/* Sub-component 1: Thông tin chung */}
          <TccsGeneralSection
            productId={formValues.productId}
            code={formValues.code}
            issueDate={formValues.issueDate}
            packaging={formValues.packaging}
            storage={formValues.storage}
            shelfLife={formValues.shelfLife}
            standardRefs={formValues.standardRefs}
            products={products}
            errors={errors}
            productSearch={productSearch}
            setProductSearch={setProductSearch}
            showProductDropdown={showProductDropdown}
            setShowProductDropdown={setShowProductDropdown}
            onProductSelect={handleProductSelect}
            onChange={handleChange}
            onDateChange={setFieldValue}
          />

          {/* Sub-component 2: Chỉ tiêu chất lượng chính */}
          <TccsMainCriteriaTable
            mainCriteria={formValues.mainCriteria}
            productId={formValues.productId}
            selectedFormula={selectedFormula}
            productIngredients={productIngredients}
            onApplyPharmacopoeiaTemplate={handleApplyPharmacopoeiaTemplate}
            onFetchCriteriaFromFormula={handleFetchCriteriaFromFormula}
            onAddCriterion={() =>
              addToArray('mainCriteria', {
                name: '',
                unit: '',
                min: undefined,
                max: undefined,
                type: CriterionType.NUMBER,
                notes: '',
              })
            }
            onUpdateCriterion={(idx, fld, val) => updateInArray('mainCriteria', idx, fld, val)}
            onRemoveCriterion={(idx) => removeFromArray('mainCriteria', idx)}
            calculateRangePreview={calculateRangePreview}
            autoFormatInput={autoFormatInput}
            parseNumberFromText={parseNumberFromText}
            alternateRules={formValues.alternateRules}
          />

          {/* Sub-component 3: Chỉ tiêu an toàn */}
          <TccsSafetyCriteriaTable
            microbiologicalCriteria={formValues.microbiologicalCriteria}
            heavyMetalCriteria={formValues.heavyMetalCriteria}
            mycotoxinCriteria={formValues.mycotoxinCriteria}
            alternateRules={formValues.alternateRules}
            onAdd={(cat) =>
              addToArray(cat, {
                name: '',
                unit: '',
                max: undefined,
                type: CriterionType.NUMBER,
                notes: '',
              })
            }
            onUpdate={(cat, idx, fld, val) => updateInArray(cat, idx, fld, val)}
            onRemove={(cat, idx) => removeFromArray(cat, idx)}
            autoFormatInput={autoFormatInput}
            parseNumberFromText={parseNumberFromText}
          />

          {/* Sub-component 4: Quy tắc thay thế */}
          <TccsAlternateRulesSection
            alternateRules={formValues.alternateRules}
            allCriteriaNames={allCriteriaNames}
            onAddRule={() => addToArray('alternateRules', { main: '', alt: '' })}
            onUpdateRule={(idx, fld, val) => updateInArray('alternateRules', idx, fld, val)}
            onRemoveRule={(idx) => removeFromArray('alternateRules', idx)}
          />

          <div className="pt-6 border-t border-border flex justify-end gap-3">
            <button
              type="button"
              onClick={() => navigate('/tccs')}
              className="px-5 py-2 text-ink-muted hover:text-ink font-medium text-xs hover:bg-surface-2 rounded-lg border border-border transition-colors"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={
                isSubmitting || !canExecute(id && !cloneId ? 'TCCS_UPDATE_DRAFT' : 'TCCS_CREATE')
              }
              className="px-6 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-medium text-xs shadow-xs flex items-center gap-2 transition-all active:scale-[0.98] disabled:opacity-50"
            >
              {isSubmitting && <ArrowPathIcon className="w-4 h-4 animate-spin" />}
              {id && !cloneId ? 'Cập nhật TCCS' : 'Lưu hồ sơ TCCS'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default TCCSFormPage;
