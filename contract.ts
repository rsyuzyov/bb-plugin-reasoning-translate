import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";

export const MAX_TRANSLATION_TEXT_LENGTH = 32_000;

export const translationModelSelectionSchema = z
  .object({
    providerId: z.string().trim().min(1),
    model: z.string().trim().min(1),
    reasoningLevel: z.string().trim().min(1),
    serviceTier: z.string().trim().min(1).optional(),
  })
  .strict();
export type TranslationModelSelection = z.infer<
  typeof translationModelSelectionSchema
>;

export const translationModelConfigurationSchema = z.discriminatedUnion(
  "mode",
  [
    z.object({ mode: z.literal("thread") }).strict(),
    z
      .object({
        mode: z.literal("selected"),
        selection: translationModelSelectionSchema,
      })
      .strict(),
  ],
);
export type TranslationModelConfiguration = z.infer<
  typeof translationModelConfigurationSchema
>;

export const translationResultSchema = z
  .object({
    translation: z.string(),
    model: z.string(),
    cached: z.boolean(),
  })
  .strict();
export type TranslationResult = z.infer<typeof translationResultSchema>;

export const reasoningTranslateRpcContract = defineRpcContract({
  translate: {
    input: z
      .object({
        text: z.string().trim().min(1).max(MAX_TRANSLATION_TEXT_LENGTH),
        threadId: z.string().trim().min(1),
      })
      .strict(),
    output: translationResultSchema,
  },
  getModelConfiguration: {
    input: z.null(),
    output: translationModelConfigurationSchema,
  },
  setModelConfiguration: {
    input: translationModelConfigurationSchema,
    output: translationModelConfigurationSchema,
  },
});
