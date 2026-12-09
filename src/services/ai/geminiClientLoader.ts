/**
 * geminiClientLoader.ts
 * Lazy loader cho SDK @google/generative-ai.
 * Tránh việc nạp SDK AI nặng vào Main Bundle khi người dùng chỉ duyệt qua các màn hình quản lý thường.
 */

import type { SchemaType as GeminiSchemaType } from '@google/generative-ai';

let generativeAIModule: typeof import('@google/generative-ai') | null = null;

export async function getGenerativeAISDK() {
  if (!generativeAIModule) {
    generativeAIModule = await import('@google/generative-ai');
  }
  return generativeAIModule;
}

export async function createGoogleGenerativeAI(apiKey: string) {
  const { GoogleGenerativeAI } = await getGenerativeAISDK();
  return new GoogleGenerativeAI(apiKey);
}

export const SchemaType = {
  STRING: 'string' as GeminiSchemaType.STRING,
  NUMBER: 'number' as GeminiSchemaType.NUMBER,
  INTEGER: 'integer' as GeminiSchemaType.INTEGER,
  BOOLEAN: 'boolean' as GeminiSchemaType.BOOLEAN,
  ARRAY: 'array' as GeminiSchemaType.ARRAY,
  OBJECT: 'object' as GeminiSchemaType.OBJECT,
} as const;
