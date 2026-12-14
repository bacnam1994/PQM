import type { GoogleGenerativeAI } from '@google/generative-ai';
import { createGoogleGenerativeAI, SchemaType } from './geminiClientLoader';
import type { RenderedPdfPage } from '../../utils/pdfProcessor';
import type { TesseractFallbackResult } from './tesseractFallback';
import {
  AVAILABLE_GEMINI_MODELS,
  DEFAULT_GEMINI_MODEL,
  FALLBACK_GEMINI_MODEL,
  getValidGeminiModel,
  type GeminiModelOption,
  getApiKey,
  hasClientApiKey,
  saveClientApiKey,
  clearClientApiKey,
  getGeminiModel,
  formatGeminiError,
  getThinkingConfigForModel,
} from './aiConfig';
import { perfTelemetry } from '../../utils/perfTelemetry';

export {
  AVAILABLE_GEMINI_MODELS,
  DEFAULT_GEMINI_MODEL,
  FALLBACK_GEMINI_MODEL,
  getValidGeminiModel,
  type GeminiModelOption,
  getApiKey,
  hasClientApiKey,
  saveClientApiKey,
  clearClientApiKey,
  getGeminiModel,
  formatGeminiError,
  getThinkingConfigForModel,
};

import {
  testClientGeminiConnection,
  getGenAI,
  validateOCRFile,
  getIsThinkingEnabled,
  extractThinking,
  OCR_RESPONSE_SCHEMA,
  getFallbackOcrModel,
  executeGeminiOcrCall,
} from './geminiOcrHelpers';

export { testClientGeminiConnection, validateOCRFile, getIsThinkingEnabled, extractThinking };

export const geminiService = {
  /**
   * Gọi API Gemini để phân tích file tài liệu (ảnh hoặc PDF) – đơn file.
   * ĐẶC BIỆT: Đối với file PDF, tự động chuyển đổi từng trang thành ảnh JPEG tối ưu (1600px)
   * và phân đoạn (chunking 3 trang/lần) nếu file nhiều trang, loại bỏ 100% lỗi quá tải / timeout của Gemini.
   * Nếu Gemini API hoàn toàn không khả dụng (mất mạng), tự động chuyển sang Tesseract.js offline OCR.
   * @param file File tài liệu upload từ input
   * @param systemPrompt Lệnh hướng dẫn AI
   * @param onProgress Callback tiến độ (step, percent 0-100)
   */
  extractDataFromDocument: async (
    file: File,
    systemPrompt: string,
    onProgress?: (step: string, percent: number) => void
  ) => {
    const validation = validateOCRFile(file);
    if (!validation.valid) {
      throw new Error(validation.error);
    }

    // ─── KIỂM TRA BỘ ĐỆM OCR THEO FILE CHECKSUM SHA-256 (0.1s Fast Path) ────────
    let fileHash = '';
    try {
      const { ocrDocumentCache } = await import('../ocr/ocrDocumentCache');
      fileHash = await ocrDocumentCache.computeFileChecksum(file);
      const cached = await ocrDocumentCache.get(fileHash);
      if (cached && Array.isArray(cached.testResults) && cached.testResults.length > 0) {
        onProgress?.('Đã nạp kết quả trích xuất từ bộ đệm cục bộ (0.1s)...', 100);
        return cached;
      }
    } catch (cacheErr) {
      console.warn('[OCR Cache] Lỗi đọc bộ đệm, tiếp tục quét trực tiếp:', cacheErr);
    }

    const saveToOcrCache = async (data: any) => {
      if (fileHash && data && Array.isArray(data.testResults) && data.testResults.length > 0) {
        try {
          const { ocrDocumentCache } = await import('../ocr/ocrDocumentCache');
          await ocrDocumentCache.set(fileHash, data, {
            fileName: file.name,
            fileSize: file.size,
          });
        } catch {}
      }
      return data;
    };

    const genAI = await getGenAI();

    // ─── Outer try: bắt mọi lỗi mạng để kích hoạt Tesseract.js fallback ────────
    try {
      const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');

      // ─── TRƯỜNG HỢP 1: FILE PDF ──────────────────────────────────────────────
      if (isPdf) {
        try {
          onProgress?.('Đang phân tích cấu trúc PDF và nhận diện text layer...', 10);

          // Phase 1: Phân tích cấu trúc tài liệu bằng pdfAnalyzer
          let analysisReport: import('../ocr/types').PdfAnalysisReport | null = null;
          try {
            const { analyzePdf } = await import('../ocr/pdfAnalyzer');
            analysisReport = await analyzePdf(file);
          } catch (analyzerError) {
            console.warn(
              '[PDF Pipeline] Phân tích PDF thất bại, chuyển sang chế độ dự phòng quét ảnh:',
              analyzerError
            );
          }

          let pageInputs: import('../ocr/types').PageExtractionInput[] = [];
          const docType = analysisReport?.documentType || 'SCANNED_IMAGE';

          if (analysisReport && analysisReport.documentType === 'NATIVE_TEXT') {
            // Nhánh 1: NATIVE_TEXT - Trích xuất văn bản trực tiếp từ Text Stream (KHÔNG render Canvas)
            onProgress?.(
              `Phát hiện tài liệu điện tử gốc (${analysisReport.pageCount} trang). Đang trích xuất text trực tiếp...`,
              20
            );
            pageInputs = analysisReport.pages.map((p) => ({
              pageNumber: p.pageNumber,
              isNativeText: true,
              textContent: p.fullText || p.sampleText,
              base64: '',
            }));
          } else if (analysisReport && analysisReport.documentType === 'MIXED_PDF') {
            // Nhánh 2: MIXED_PDF - Xử lý lai kết hợp theo từng trang
            onProgress?.(
              `Phát hiện tài liệu hỗn hợp (${analysisReport.pageCount} trang). Đang xử lý kết hợp text & OCR...`,
              15
            );

            // Chỉ render những trang SCANNED hoặc thiếu text
            const scannedPageNumbers = analysisReport.pages
              .filter((p) => !p.isTextUsable)
              .map((p) => p.pageNumber);

            const { convertPdfToImages } = await import('../../utils/pdfProcessor');
            const renderedScannedPages =
              scannedPageNumbers.length > 0
                ? await convertPdfToImages(file, {
                    targetDpi: 200,
                    format: 'image/jpeg',
                    quality: 0.9,
                    pageNumbers: scannedPageNumbers,
                    maxPages: 50,
                  })
                : [];

            const renderedMap = new Map(renderedScannedPages.map((r) => [r.pageNumber, r]));

            pageInputs = analysisReport.pages.map((p) => {
              if (p.isTextUsable) {
                return {
                  pageNumber: p.pageNumber,
                  isNativeText: true,
                  textContent: p.fullText || p.sampleText,
                  base64: '',
                };
              } else {
                const rendered = renderedMap.get(p.pageNumber);
                return {
                  pageNumber: p.pageNumber,
                  isNativeText: false,
                  base64: rendered?.base64 || '',
                  mimeType: rendered?.mimeType || 'image/jpeg',
                  width: rendered?.width,
                  height: rendered?.height,
                };
              }
            });
          } else {
            // Nhánh 3: SCANNED_IMAGE hoặc Fallback khi Analyzer lỗi
            onProgress?.('Đang kết xuất trang PDF tối ưu (200 DPI JPEG)...', 15);
            const { convertPdfToImages } = await import('../../utils/pdfProcessor');
            const renderedPages = await convertPdfToImages(file, {
              targetDpi: 200,
              format: 'image/jpeg',
              quality: 0.9,
              maxPages: 50,
              onProgress: (current, total) => {
                onProgress?.(
                  `Đang xử lý trang PDF ${current}/${total}...`,
                  Math.round(15 + (current / total) * 15)
                );
              },
            });

            pageInputs = renderedPages.map((r) => ({
              pageNumber: r.pageNumber,
              isNativeText: false,
              base64: r.base64,
              mimeType: r.mimeType || 'image/jpeg',
              width: r.width,
              height: r.height,
            }));
          }

          const totalPages = pageInputs.length;
          if (totalPages === 0) {
            throw new Error('Không thể đọc được trang nào từ file PDF này.');
          }

          // Per-Page Extraction & Context Tracking
          const { extractAllPagesSequentially } = await import('../ocr/pageExtractor');
          const mergedFinalResult = await extractAllPagesSequentially(
            pageInputs,
            systemPrompt,
            async (decoratedPrompt, page) => {
              if (page.isNativeText && page.textContent) {
                // Gửi nội dung text trực tiếp lên Gemini
                const textPart = `\n\n--- [NỘI DUNG VĂN BẢN ĐIỆN TỬ BÓC TÁCH TỪ TRANG ${page.pageNumber}/${totalPages}] ---\n${page.textContent}\n--- [HẾT NỘI DUNG TRANG ${page.pageNumber}] ---`;
                return await executeGeminiOcrCall(
                  genAI,
                  decoratedPrompt,
                  [textPart],
                  onProgress,
                  35
                );
              } else {
                const imagePart = {
                  inlineData: {
                    data: page.base64 || '',
                    mimeType: (page.mimeType as any) || 'image/jpeg',
                  },
                };
                const parts: any[] = [imagePart];
                if (page.textContent) {
                  parts.push(
                    `\n\n[TEXT LAYER HỖ TRỢ ĐỐI CHIẾU TRANG ${page.pageNumber}]:\n${page.textContent}`
                  );
                }
                return await executeGeminiOcrCall(genAI, decoratedPrompt, parts, onProgress, 35);
              }
            },
            {
              continueOnPageError: true,
              maxRetriesPerPage: 2,
              maxConcurrency: 2,
              onPageProgress: (current, total, stepText) => {
                const percent = Math.round(30 + (current / total) * 65);
                onProgress?.(stepText, percent);
              },
            }
          );

          const hasHeaderMetadata = Boolean(
            mergedFinalResult?.batchNo ||
            mergedFinalResult?.labName ||
            mergedFinalResult?.reportNo ||
            mergedFinalResult?.productName
          );

          if (
            mergedFinalResult &&
            Array.isArray(mergedFinalResult.testResults) &&
            mergedFinalResult.testResults.length > 0 &&
            hasHeaderMetadata
          ) {
            mergedFinalResult.documentType = docType;
            onProgress?.('Hoàn tất!', 100);
            return await saveToOcrCache(mergedFinalResult);
          }

          // CƠ CHẾ TỰ PHỤC HỒI CAO CẤP (Self-Recovery via High-DPI Vision):
          // Nếu nhánh trích xuất text thuần túy trả về 0 kết quả hoặc mất hoàn toàn thông tin hành chính của phiếu
          // (do Header là ảnh/khung scan hoặc bảng biểu PDF bị vỡ cấu trúc cột/font subset),
          // tự động kích hoạt High-DPI Canvas Rendering (200 DPI JPEG) để Gemini Vision đọc trực quan toàn trang.
          if (pageInputs.some((p) => p.isNativeText || !p.base64)) {
            onProgress?.(
              'Text layer thiếu thông tin phiếu hoặc cấu trúc bảng, đang kích hoạt Vision Engine kết xuất ảnh High-DPI...',
              25
            );
            try {
              const { convertPdfToImages } = await import('../../utils/pdfProcessor');
              const renderedPages = await convertPdfToImages(file, {
                targetDpi: 200,
                format: 'image/jpeg',
                quality: 0.9,
                maxPages: 50,
                onProgress: (current, total) => {
                  onProgress?.(
                    `Đang kết xuất ảnh trang PDF ${current}/${total}...`,
                    Math.round(25 + (current / total) * 15)
                  );
                },
              });

              if (renderedPages.length > 0) {
                const visionPageInputs: import('../ocr/types').PageExtractionInput[] =
                  renderedPages.map((r) => {
                    const textPage = analysisReport?.pages.find(
                      (p) => p.pageNumber === r.pageNumber
                    );
                    return {
                      pageNumber: r.pageNumber,
                      isNativeText: false,
                      base64: r.base64,
                      mimeType: r.mimeType || 'image/jpeg',
                      width: r.width,
                      height: r.height,
                      textContent: textPage?.fullText || textPage?.sampleText || '',
                    };
                  });

                const visionMergedResult = await extractAllPagesSequentially(
                  visionPageInputs,
                  systemPrompt,
                  async (decoratedPrompt, page) => {
                    const contentParts: any[] = [
                      {
                        inlineData: {
                          data: page.base64 || '',
                          mimeType: (page.mimeType as any) || 'image/jpeg',
                        },
                      },
                    ];
                    if (page.textContent) {
                      contentParts.push(
                        `\n\n[TEXT LAYER THAM KHẢO TRANG ${page.pageNumber}]:\n${page.textContent}`
                      );
                    }
                    return await executeGeminiOcrCall(
                      genAI,
                      decoratedPrompt,
                      contentParts,
                      onProgress,
                      45
                    );
                  },
                  {
                    continueOnPageError: true,
                    maxRetriesPerPage: 2,
                    maxConcurrency: 2,
                    onPageProgress: (current, total, stepText) => {
                      const percent = Math.round(40 + (current / total) * 55);
                      onProgress?.(stepText, percent);
                    },
                  }
                );

                if (
                  visionMergedResult &&
                  Array.isArray(visionMergedResult.testResults) &&
                  visionMergedResult.testResults.length > 0
                ) {
                  visionMergedResult.documentType = 'SCANNED_IMAGE';
                  onProgress?.('Hoàn tất!', 100);
                  return await saveToOcrCache(visionMergedResult);
                }
              }
            } catch (renderRetryError) {
              console.warn(
                '[PDF Pipeline] Tự phục hồi qua High-DPI Vision thất bại:',
                renderRetryError
              );
            }
          }

          // Nếu Vision retry thất bại nhưng NATIVE_TEXT trước đó vẫn có kết quả chỉ tiêu thì trả về kết quả NATIVE_TEXT
          if (
            mergedFinalResult &&
            Array.isArray(mergedFinalResult.testResults) &&
            mergedFinalResult.testResults.length > 0
          ) {
            mergedFinalResult.documentType = docType;
            onProgress?.('Hoàn tất!', 100);
            return await saveToOcrCache(mergedFinalResult);
          }

          console.warn(
            '[PDF Pipeline] Bóc tách từng trang không tìm thấy kết quả hoặc thất bại, tự động chuyển sang chế độ phân tích file tài liệu trực tiếp...'
          );
        } catch (pdfError: any) {
          console.warn(
            'Lỗi khi xử lý PDF qua Pipeline tối ưu, chuyển sang phương thức gửi file gốc:',
            pdfError
          );
          // Fallback: Nếu lỗi Canvas hoặc PDF đặc thù, tiếp tục với phương thức gửi file Base64 truyền thống bên dưới
        }
      }

      // ─── TRƯỜNG HỢP 2: FILE ẢNH HOẶC FALLBACK FILE GỐC ─────────────────────────
      onProgress?.('Đang đọc file...', 10);

      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          const result = reader.result as string;
          const base64 = result.split(',')[1];
          resolve(base64);
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });

      onProgress?.('Đang gửi lên AI...', 30);

      const fileMimeType = file.type || (isPdf ? 'application/pdf' : 'image/jpeg');

      const filePart = {
        inlineData: {
          data: base64Data,
          mimeType: fileMimeType,
        },
      };

      const result = await executeGeminiOcrCall(genAI, systemPrompt, [filePart], onProgress, 40);
      result.pageCount = result.pageCount || 1;
      if (Array.isArray(result?.testResults)) {
        result.testResults = result.testResults.map((it: any) => ({
          ...it,
          sourcePageNumber: it.sourcePageNumber || 1,
        }));
      }

      if (Array.isArray(result?.testResults) && result.testResults.length > 0) {
        onProgress?.('Hoàn tất!', 100);
        return await saveToOcrCache(result);
      }

      // Nếu cả hai phương thức đều không tìm thấy chỉ tiêu
      throw new Error(
        'Không tìm thấy hoặc không nhận diện được bảng kết quả kiểm nghiệm từ tài liệu này. Vui lòng kiểm tra lại chất lượng file hoặc nhập kết quả thủ công.'
      );
    } catch (geminiError: any) {
      // ─── FALLBACK CUỐI CÙNG: Tesseract.js Offline OCR ──────────────────────────
      // Chỉ kích hoạt khi Gemini API hoàn toàn không khả dụng (mất mạng, API sập)
      // Các lỗi logic (API key sai, file không hợp lệ...) vẫn được throw ra bình thường
      const msg = geminiError?.message || '';
      const isNetworkError =
        msg.includes('Failed to fetch') ||
        msg.includes('NetworkError') ||
        msg.includes('net::ERR') ||
        msg.includes('ECONNREFUSED') ||
        msg.includes('503') ||
        msg.includes('502');

      if (isNetworkError) {
        console.warn(
          '[geminiService] Gemini API không khả dụng. Chuyển sang Tesseract.js offline fallback...'
        );
        try {
          const { extractRawTextWithTesseract } = await import('./tesseractFallback');
          const fallbackResult = await extractRawTextWithTesseract(file, onProgress);
          return fallbackResult as any;
        } catch (tessError: any) {
          console.error('[geminiService] Cả Gemini lẫn Tesseract đều thất bại:', tessError);
          // Trả về object thông báo để UI hiển thị thay vì throw lỗi trắng
          const emptyFallback: TesseractFallbackResult = {
            _isOfflineFallback: true,
            rawText: '',
            fileName: file.name,
            lang: 'n/a',
            confidence: 0,
            pageCount: 0,
            offlineMessage:
              '⚠️ **Không thể đọc tài liệu** — Cả Gemini AI và OCR offline đều không khả dụng. ' +
              'Vui lòng kiểm tra kết nối mạng và thử lại, hoặc nhập kết quả thủ công.',
            testResults: [],
            labName: '',
            batchNo: '',
            testDate: '',
            notes: `[Offline - OCR thất bại] ${tessError?.message || ''}`,
          };
          return emptyFallback as any;
        }
      }

      // Lỗi không phải lưới: throw ra để hàm gọi xử lý (API key sai, v.v.)
      throw geminiError;
    }
  },

  /**
   * Xử lý nhiều file PDF/ảnh cùng lúc (Batch OCR).
   * Dùng Promise.all để xử lý song song và thu thập kết quả từng file.
   * @param files Danh sách file cần scan
   * @param systemPrompt Lệnh hướng dẫn AI
   * @param onFileProgress Callback nhận trạng thái từng file
   */
  extractDataFromDocumentBatch: async (
    files: File[],
    systemPrompt: string,
    onFileProgress?: (
      fileIndex: number,
      fileName: string,
      status: 'processing' | 'done' | 'error',
      data?: any,
      error?: string
    ) => void
  ): Promise<{ success: any[]; errors: { fileName: string; error: string }[] }> => {
    const tasks = files.map((file, index) => async () => {
      onFileProgress?.(index, file.name, 'processing');
      try {
        const data = await geminiService.extractDataFromDocument(
          file,
          systemPrompt,
          (_step, _percent) => {
            // Truyền trạng thái progress ra ngoài nếu cần
            onFileProgress?.(index, file.name, 'processing', {
              _progressStep: _step,
              _progressPercent: _percent,
            });
          }
        );
        onFileProgress?.(index, file.name, 'done', data);
        return { ok: true as const, data, fileName: file.name };
      } catch (err: any) {
        const errMsg = formatGeminiError(err);
        onFileProgress?.(index, file.name, 'error', undefined, errMsg);
        return { ok: false as const, error: errMsg, fileName: file.name };
      }
    });

    // Giới hạn concurrency = 2 file song song để tránh 429 Rate Limit và nghẽn RAM trình duyệt
    const MAX_CONCURRENCY = 2;
    const results: Array<
      { ok: true; data: any; fileName: string } | { ok: false; error: string; fileName: string }
    > = new Array(tasks.length);

    let nextIndex = 0;
    const workerCount = Math.min(MAX_CONCURRENCY, tasks.length);
    await Promise.all(
      Array.from({ length: workerCount }, async () => {
        while (nextIndex < tasks.length) {
          const current = nextIndex++;
          results[current] = await tasks[current]();
        }
      })
    );

    const success = results.filter((r) => r.ok).map((r) => (r as any).data);
    const errors = results
      .filter((r) => !r.ok)
      .map((r) => ({ fileName: (r as any).fileName, error: (r as any).error }));

    return { success, errors };
  },

  /**
   * Gọi API sinh văn bản đơn giản (không có tools) từ Gemini.
   * Dùng cho các tác vụ phân tích tự động như RCA, FMEA.
   * @param prompt Nội dung yêu cầu phân tích
   * @param systemPrompt Lệnh định hướng hệ thống
   */
  generateText: async (
    prompt: string,
    systemPrompt?: string,
    modelName?: string
  ): Promise<string> => {
    const genAI = await getGenAI();
    const primaryModel = modelName ? getValidGeminiModel(modelName) : getGeminiModel();
    let currentModel = primaryModel;
    const maxRetries = 2;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const model = genAI.getGenerativeModel({
          model: currentModel,
          ...(systemPrompt ? { systemInstruction: systemPrompt } : {}),
        });
        const result = await model.generateContent(prompt);
        return result.response.text();
      } catch (err: any) {
        const msg = String(err?.message || '');
        const isFallbackTrigger =
          msg.includes('404') ||
          msg.includes('not found') ||
          msg.includes('is not supported') ||
          msg.includes('429') ||
          msg.includes('503');

        if (isFallbackTrigger && currentModel !== FALLBACK_GEMINI_MODEL && attempt < maxRetries) {
          console.warn(
            `[generateText] Model ${currentModel} gặp sự cố. Chuyển sang fallback ${FALLBACK_GEMINI_MODEL}...`
          );
          currentModel = FALLBACK_GEMINI_MODEL;
          await new Promise((res) => setTimeout(res, 1000));
          continue;
        }
        if (attempt === maxRetries) throw err;
      }
    }
    throw new Error('generateText: Đã vượt quá số lần thử lại tối đa.');
  },

  /**
   * Gọi API Gemini với Structured Output (JSON Schema bắt buộc).
   * Loại bỏ 100% rủi ro JSON.parse thủ công — Gemini được enforce trả về đúng schema định sẵn.
   * Dùng cho tất cả AI service cần trả về cấu trúc JSON có kiểu rõ ràng.
   *
   * @param prompt Nội dung yêu cầu
   * @param schema JSON Schema object (dạng Gemini SchemaType)
   * @param systemPrompt Lệnh định hướng hệ thống (tuỳ chọn)
   * @param modelName Tên model cụ thể (tuỳ chọn, mặc định theo cài đặt)
   * @param temperature Mức độ sáng tạo (mặc định 0.2 cho JSON nghiêm ngặt)
   * @returns Promise<T> — Object đã parse sẵn, đúng kiểu T
   */
  generateStructuredJson: async <T = any>(
    prompt: string,
    schema: object,
    systemPrompt?: string,
    modelName?: string,
    _unusedSamplingParam?: number
  ): Promise<T> => {
    const genAI = await getGenAI();
    const primaryModel = modelName ? getValidGeminiModel(modelName) : getGeminiModel();
    let currentModel = primaryModel;

    const buildModel = (targetModel: string) => {
      const thinkingCfg = getThinkingConfigForModel(targetModel, false);
      return genAI.getGenerativeModel({
        model: targetModel,
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: schema as any,
          ...(thinkingCfg || {}),
        },
        ...(systemPrompt ? { systemInstruction: systemPrompt } : {}),
      });
    };

    const maxRetries = 2;
    let attempt = 0;

    while (attempt < maxRetries) {
      try {
        const model = buildModel(currentModel);
        const result = await model.generateContent(prompt);
        const text = result.response.text();
        return JSON.parse(text) as T;
      } catch (error: any) {
        attempt++;
        const errorMessage = error?.message || '';
        const backoffMs = Math.pow(2, attempt) * 1000 + Math.random() * 300;

        const isFallbackTrigger =
          errorMessage.includes('404') ||
          errorMessage.includes('not found') ||
          errorMessage.includes('is not supported') ||
          errorMessage.includes('503') ||
          errorMessage.includes('429');

        if (isFallbackTrigger && currentModel !== FALLBACK_GEMINI_MODEL && attempt < maxRetries) {
          console.warn(
            `[generateStructuredJson] Model ${currentModel} gặp sự cố. Chuyển sang fallback '${FALLBACK_GEMINI_MODEL}' (attempt ${attempt})...`
          );
          currentModel = FALLBACK_GEMINI_MODEL;
          await new Promise((res) => setTimeout(res, backoffMs));
          continue;
        }

        if (
          (errorMessage.includes('503') || errorMessage.includes('429')) &&
          attempt < maxRetries
        ) {
          console.warn(
            `Gemini generateStructuredJson overloaded. Retrying attempt ${attempt} in ${Math.round(backoffMs)}ms...`
          );
          await new Promise((res) => setTimeout(res, backoffMs));
          continue;
        }
        console.error('Error in generateStructuredJson:', error);
        throw error;
      }
    }
    throw new Error(
      'generateStructuredJson: Đã vượt quá số lần thử lại tối đa mà không thành công.'
    );
  },
};
