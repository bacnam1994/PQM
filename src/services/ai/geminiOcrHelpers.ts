import type { GoogleGenerativeAI } from '@google/generative-ai';
import { createGoogleGenerativeAI, SchemaType } from './geminiClientLoader';
import type { RenderedPdfPage } from '../../utils/pdfProcessor';
import { safeLocalStorage } from '../../utils/safeStorage';
import {
  DEFAULT_GEMINI_MODEL,
  FALLBACK_GEMINI_MODEL,
  getValidGeminiModel,
  getApiKey,
  getGeminiModel,
  formatGeminiError,
  getThinkingConfigForModel,
} from './aiConfig';

export const testClientGeminiConnection = async (
  candidateKey?: string,
  modelName?: string
): Promise<{ latencyMs: number; model: string }> => {
  const key = candidateKey ? candidateKey.trim() : getApiKey();
  if (!key) {
    throw new Error('Vui lòng nhập API Key để kiểm tra kết nối.');
  }

  const activeModel = modelName ? getValidGeminiModel(modelName) : getGeminiModel();
  const genAI = await createGoogleGenerativeAI(key);
  const thinkingCfg = getThinkingConfigForModel(activeModel, false);
  const model = genAI.getGenerativeModel({
    model: activeModel,
    generationConfig: {
      maxOutputTokens: 10,
      ...(thinkingCfg || {}),
    },
  });

  const start = Date.now();
  try {
    const result = await model.generateContent('Ping. Trả lời "OK".');
    const response = await result.response;
    response.text();
    const latencyMs = Date.now() - start;
    return { latencyMs, model: activeModel };
  } catch (err: any) {
    throw new Error(formatGeminiError(err));
  }
};

export const getGenAI = async (): Promise<GoogleGenerativeAI> => {
  const key = getApiKey();
  if (!key) {
    throw new Error(
      'Chưa cấu hình Gemini API Key. Vui lòng nhập API Key trong phần Cài đặt hệ thống hoặc file .env của dự án.'
    );
  }
  return await createGoogleGenerativeAI(key);
};

// [BẢO MẬT] Danh sách MIME types hợp lệ cho OCR upload
const ALLOWED_OCR_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
];
const MAX_OCR_FILE_SIZE_BYTES = 20 * 1024 * 1024; // 20MB

export const validateOCRFile = (file: File): { valid: boolean; error?: string } => {
  if (file.size > MAX_OCR_FILE_SIZE_BYTES) {
    return {
      valid: false,
      error: `File quá lớn (${(file.size / 1024 / 1024).toFixed(1)}MB). Giới hạn tối đa là 20MB.`,
    };
  }
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  const isImage =
    file.type.startsWith('image/') ||
    /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name) ||
    ALLOWED_OCR_MIME_TYPES.includes(file.type);

  if (!isPdf && !isImage) {
    return {
      valid: false,
      error: `Định dạng file không hỗ trợ (${file.type || 'không rõ'}). Vui lòng upload PDF hoặc ảnh (JPG, PNG, WEBP, HEIC).`,
    };
  }
  return { valid: true };
};

export const getIsThinkingEnabled = (): boolean => {
  const saved = safeLocalStorage.getItem('GEMINI_THINKING_ENABLED');
  return saved === 'true'; // Mặc định là false theo Phase 14 để tối ưu độ trễ
};

export const extractThinking = (text: string): { thinking?: string; cleanText: string } => {
  if (!text) return { cleanText: text };

  // Case 1: Thẻ <thinking>...</thinking> đầy đủ
  const thinkingRegex = /<thinking>([\s\S]*?)<\/thinking>/i;
  const match = text.match(thinkingRegex);
  if (match) {
    const thinking = match[1].trim();
    // Xóa tất cả các block thinking (có thể có nhiều block) và clean whitespace thừa
    const cleanText = text.replace(/<thinking>[\s\S]*?<\/thinking>/gi, '').trim();
    return { thinking, cleanText };
  }

  // Case 2: Có thẻ mở <thinking> nhưng KHÔNG có thẻ đóng (bị cắt, stream)
  const openTagIdx = text.toLowerCase().indexOf('<thinking>');
  if (openTagIdx !== -1) {
    const cleanText = text.substring(0, openTagIdx).trim();
    const thinking = text.substring(openTagIdx + '<thinking>'.length).trim();
    // Bỏ thẻ đóng lẻ nếu có
    return { thinking: thinking.replace(/<\/thinking>/gi, '').trim(), cleanText };
  }

  // Case 3: Không có thinking
  // Vẫn clean bất kỳ thẻ </thinking> lẻ nào còn sót
  const cleanText = text.replace(/<\/thinking>/gi, '').trim();
  return { cleanText };
};

// ─── OCR SCHEMA dùng chung ─────────────────────────────────────────────────
export const OCR_RESPONSE_SCHEMA = {
  type: SchemaType.OBJECT,
  properties: {
    labName: {
      type: SchemaType.STRING,
      description: 'Tên đơn vị kiểm nghiệm / Phòng thí nghiệm. Để rỗng nếu không tìm thấy.',
    },
    reportNo: {
      type: SchemaType.STRING,
      description:
        'Số hiệu phiếu kiểm nghiệm / Số kết quả phân tích / Report No / Số PKN đọc được từ phiếu scan (nếu có, không có thì để rỗng)',
    },
    documentType: {
      type: SchemaType.STRING,
      description: 'Loại phiếu: External_Lab | Internal | CoA | Supplier_CoA',
    },
    pageCount: {
      type: SchemaType.NUMBER,
      description: 'Số trang thực tế đã đọc được trong tài liệu (số nguyên dương)',
    },
    productCode: {
      type: SchemaType.STRING,
      description: 'Mã số / Mã hàng hóa / Mã sản phẩm / SKU đọc được từ phiếu (nếu có)',
    },
    productName: {
      type: SchemaType.STRING,
      description: 'Tên sản phẩm đầy đủ đọc được từ phiếu (nếu có)',
    },
    batchNo: {
      type: SchemaType.STRING,
      description: 'Số lô sản xuất (nếu có, không có thì để rỗng)',
    },
    mfgDate: {
      type: SchemaType.STRING,
      description: 'Ngày sản xuất (định dạng DD/MM/YYYY, nếu không có để rỗng)',
    },
    expDate: {
      type: SchemaType.STRING,
      description: 'Hạn sử dụng (định dạng DD/MM/YYYY, nếu không có để rỗng)',
    },
    testDate: {
      type: SchemaType.STRING,
      description:
        'Ngày kiểm nghiệm / Ngày xuất phiếu kết quả (định dạng DD/MM/YYYY, nếu không có để rỗng)',
    },
    sampleDate: {
      type: SchemaType.STRING,
      description:
        'Ngày lấy mẫu / Ngày nhận mẫu ghi trên phiếu (định dạng DD/MM/YYYY, nếu không có để rỗng)',
    },
    sampleType: {
      type: SchemaType.STRING,
      description:
        'Phân loại mẫu kiểm nghiệm: FINISHED (Thành phẩm) | RAW_MATERIAL (Nguyên liệu) | PACKAGING (Bao bì) | IN_PROCESS (Bán thành phẩm); để rỗng nếu không rõ',
    },
    overallStatus: {
      type: SchemaType.STRING,
      description:
        'Kết luận / Đánh giá chung toàn bộ phiếu: PASS (Đạt) | FAIL (Không đạt/OOS) | CONFORM | NOT_CONFORM; để rỗng nếu không có',
    },
    notes: {
      type: SchemaType.STRING,
      description:
        'Ghi chú đặc biệt từ phiếu (ghi chú cuối bảng, phát hiện giá trị sửa tay, ảnh chất lượng thấp...); để rỗng nếu không có',
    },
    testResults: {
      type: SchemaType.ARRAY,
      items: {
        type: SchemaType.OBJECT,
        properties: {
          criteriaName: {
            type: SchemaType.STRING,
            description: 'Tên chỉ tiêu NGUYÊN BẢN từ phiếu (giữ nguyên, không dịch)',
          },
          mappedName: {
            type: SchemaType.STRING,
            description: 'Tên chỉ tiêu chuẩn trong TCCS nếu map được, để rỗng nếu không chắc',
          },
          category: {
            type: SchemaType.STRING,
            description:
              'Phân nhóm chỉ tiêu cho Form PKN: PHYSICAL | CHEMICAL | MICROBIAL | HEAVY_METAL | SAFETY (để rỗng nếu không rõ)',
          },
          status: {
            type: SchemaType.STRING,
            description:
              'Kết luận riêng của chỉ tiêu này nếu có ghi trên phiếu: PASS | FAIL | INDETERMINATE (để rỗng nếu không rõ)',
          },
          confidence: {
            type: SchemaType.STRING,
            description:
              "'high' nếu map được tên TCCS chắc chắn, 'medium' nếu suy luận nhẹ, 'low' nếu không chắc",
          },
          confidenceScore: {
            type: SchemaType.NUMBER,
            description: 'Điểm tin cậy từ 0 đến 100 phản ánh độ nét và độ rõ của số liệu',
          },
          value: {
            type: SchemaType.STRING,
            description:
              'Kết quả kiểm nghiệm (ví dụ: 1.5, Đạt, Trắng trong, 0, < 10). Trả về dưới dạng chuỗi.',
          },
          unit: {
            type: SchemaType.STRING,
            description: 'Đơn vị tính (ví dụ: %, mg, CFU/g. Nếu không có để rỗng)',
          },
          limit: {
            type: SchemaType.STRING,
            description: 'Yêu cầu / Mức tiêu chuẩn / Giới hạn cho phép (nếu có)',
          },
          analysisMethod: {
            type: SchemaType.STRING,
            description:
              'Phương pháp thử nghiệm nếu ghi trên phiếu (ví dụ: HPLC, UV-Vis, TCVN...); để rỗng nếu không có',
          },
          sourcePageNumber: {
            type: SchemaType.INTEGER,
            description: 'Số thứ tự trang chứa chỉ tiêu này trên tài liệu (bắt đầu từ 1)',
          },
          rawText: {
            type: SchemaType.STRING,
            description: 'Dòng văn bản thô nguyên bản trên phiếu của chỉ tiêu này',
          },
        },
        required: ['criteriaName', 'value', 'unit', 'limit', 'mappedName', 'confidence'],
      },
    },
  },
  required: [
    'labName',
    'reportNo',
    'batchNo',
    'productName',
    'productCode',
    'mfgDate',
    'expDate',
    'testDate',
    'sampleDate',
    'overallStatus',
    'notes',
    'testResults',
  ],
} as const;

// Model dự phòng khi model chính bị 503/429 (khác với model mặc định lite để tăng khả năng phục hồi Vision)
export const getFallbackOcrModel = (primaryModel: string): string =>
  primaryModel === 'gemini-3.5-flash-lite' ? 'gemini-3.5-flash' : FALLBACK_GEMINI_MODEL;

// ─── Helper gọi Gemini OCR với danh sách inlineData parts ─────────────────────
export async function executeGeminiOcrCall(
  genAI: GoogleGenerativeAI,
  systemPrompt: string,
  contentParts: Array<{ inlineData: { data: string; mimeType: string } } | string>,
  onProgress?: (step: string, percent: number) => void,
  progressBase: number = 30
): Promise<any> {
  const primaryModelName = getGeminiModel();
  const buildModel = (modelName: string) => {
    const thinkingCfg = getThinkingConfigForModel(modelName, false);
    return genAI.getGenerativeModel({
      model: modelName,
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: OCR_RESPONSE_SCHEMA as any,
        ...(thinkingCfg || {}),
      },
    });
  };

  const maxRetries = 3;
  let attempt = 0;
  let useFallback = false;
  const fallbackModelName = getFallbackOcrModel(primaryModelName);

  while (attempt < maxRetries) {
    try {
      const modelName = useFallback ? fallbackModelName : primaryModelName;
      if (useFallback && attempt === 1) {
        onProgress?.(`Chuyển sang model dự phòng (${fallbackModelName})...`, progressBase + 5);
      }
      const model = buildModel(modelName);
      onProgress?.('AI đang phân tích tài liệu...', progressBase + 15 + attempt * 10);

      // Thêm timeout guard 25s để tránh treo vĩnh viễn nếu Google gặp tải cao
      const timeoutMs = 25000;
      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(
          () => reject(new Error('TIMEOUT_EXCEEDED: Quá 25s chờ phản hồi từ máy chủ Google')),
          timeoutMs
        )
      );

      const result: any = await Promise.race([
        model.generateContent([systemPrompt, ...contentParts]),
        timeoutPromise,
      ]);
      const response = result.response;
      const text = response.text();

      return JSON.parse(text);
    } catch (error: any) {
      attempt++;
      const errorMessage = error?.message || '';
      const backoffMs = Math.pow(2, attempt) * 1000;

      const isFallbackTrigger =
        errorMessage.includes('TIMEOUT_EXCEEDED') ||
        errorMessage.includes('503') ||
        errorMessage.includes('429') ||
        errorMessage.includes('404') ||
        errorMessage.includes('not found') ||
        errorMessage.includes('is not supported');

      if (isFallbackTrigger && !useFallback && attempt < maxRetries) {
        console.warn(
          `Gemini OCR error (${errorMessage}). Switching to fallback '${fallbackModelName}' (attempt ${attempt})...`
        );
        useFallback = true;
        onProgress?.(
          `Model gặp sự cố/quá tải, đang chuyển sang model dự phòng (${fallbackModelName})...`,
          progressBase + 5
        );
        await new Promise((res) => setTimeout(res, backoffMs));
        continue;
      }
      if ((errorMessage.includes('503') || errorMessage.includes('429')) && attempt < maxRetries) {
        console.warn(
          `Gemini OCR fallback overloaded. Retrying attempt ${attempt} in ${backoffMs}ms...`
        );
        onProgress?.(`Đang thử lại (lần ${attempt})...`, progressBase + 10);
        await new Promise((res) => setTimeout(res, backoffMs));
        continue;
      }

      console.error('Error calling Gemini API:', error);
      throw error;
    }
  }
  throw new Error('Gemini OCR: Đã vượt quá số lần thử lại tối đa mà không thành công.');
}
