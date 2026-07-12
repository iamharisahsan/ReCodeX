/**
 * ai-engine.ts
 * Legacy Code Modernization Engine - Core AI Layer
 *
 * Talks to the Fireworks AI API to translate legacy code into modern,
 * clean equivalents, and to generate a Risk & Security report.
 *
 * This is a direct TypeScript port of ai_engine.py / modernize_cli.py.
 * It runs in-process (Node.js) instead of being spawned as a Python
 * subprocess, because serverless platforms like Vercel do not provide
 * a Python runtime or allow spawning external interpreters from a
 * Node serverless function.
 *
 * The prompts, fallback model list, and response parsing logic are
 * kept identical to the original Python implementation.
 */

const FIREWORKS_API_KEY = process.env.FIREWORKS_API_KEY ?? "";
const FIREWORKS_BASE_URL = process.env.FIREWORKS_BASE_URL ?? "https://api.fireworks.ai/inference/v1";

const DEFAULT_MODEL = process.env.FIREWORKS_MODEL ?? "accounts/fireworks/models/gpt-oss-120b";

const FALLBACK_MODELS = [
  DEFAULT_MODEL,
  "accounts/fireworks/models/gpt-oss-120b",
  "accounts/fireworks/models/glm-5p1",
  "accounts/fireworks/models/kimi-k2p6",
].filter((m, i, arr) => arr.indexOf(m) === i); // dedupe, preserve order

export class FireworksError extends Error {}

type ChatMessage = { role: "system" | "user"; content: string };

export interface ModernizationResult {
  success: true;
  modern_code: string;
  risk_report: string;
}

export interface ModernizationFailure {
  success: false;
  error: string;
}

async function callFireworks(
  messages: ChatMessage[],
  model: string,
  maxTokens = 2048,
  temperature = 0.2,
): Promise<string> {
  if (!FIREWORKS_API_KEY) {
    throw new FireworksError(
      "FIREWORKS_API_KEY is not set. Add it to your environment variables (see example.env) before running the app.",
    );
  }

  const url = `${FIREWORKS_BASE_URL}/chat/completions`;

  const resp = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${FIREWORKS_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages,
      max_tokens: maxTokens,
      temperature,
    }),
  });

  if (!resp.ok) {
    const text = await resp.text();
    if (resp.status === 404) {
      throw new FireworksError(
        `Fireworks API error 404: model '${model}' not found or not deployed. Update FIREWORKS_MODEL to a valid deployment path.`,
      );
    }
    throw new FireworksError(`Fireworks API error ${resp.status}: ${text}`);
  }

  const data = await resp.json();
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string") {
    throw new FireworksError(`Unexpected Fireworks response shape: ${JSON.stringify(data)}`);
  }
  return content;
}

async function callFireworksWithFallback(
  messages: ChatMessage[],
  maxTokens = 2048,
  temperature = 0.2,
): Promise<string> {
  let lastError: Error | null = null;
  for (const model of FALLBACK_MODELS) {
    try {
      return await callFireworks(messages, model, maxTokens, temperature);
    } catch (e: any) {
      lastError = e;
      const msg = String(e?.message ?? "").toLowerCase();
      if (msg.includes("model not found") || msg.includes("not deployed") || msg.includes("error 404")) {
        continue;
      }
      throw e;
    }
  }
  throw new FireworksError(`All fallback Fireworks models failed. Last error: ${lastError?.message}`);
}

function buildTranslationPrompt(legacyCode: string, sourceLang: string, targetLang: string): ChatMessage[] {
  const system =
    `You are a senior software engineer specializing in legacy enterprise ` +
    `code modernization and regulatory-grade code migration. You translate ` +
    `${sourceLang} code into clean, idiomatic, well-documented ${targetLang} ` +
    `code while preserving business logic exactly. You never omit edge cases. ` +
    `You always add docstrings/comments explaining non-obvious translated logic.`;

  const user =
    `Translate the following ${sourceLang} code into modern ${targetLang}.\n\n` +
    `Rules:\n` +
    `1. Preserve all business logic and behavior exactly.\n` +
    `2. Use modern ${targetLang} idioms and standard libraries.\n` +
    `3. Add type hints / docstrings where ${targetLang} supports them.\n` +
    `4. Return ONLY the translated code inside a single code block, ` +
    `no extra commentary before or after the code block.\n\n` +
    `--- ${sourceLang} CODE START ---\n` +
    `${legacyCode}\n` +
    `--- ${sourceLang} CODE END ---`;

  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

function buildRiskReportPrompt(
  legacyCode: string,
  modernCode: string,
  sourceLang: string,
  targetLang: string,
): ChatMessage[] {
  const system =
    "You are an expert code auditor producing a structured Risk & Security Report for an " +
    "enterprise codebase migration. Your reports support regulatory auditability and technical debt reduction reviews.";

  const user =
    `Given this original ${sourceLang} code and its ${targetLang} translation, ` +
    "produce a detailed Markdown risk report with the following structure:\n\n" +
    `# Risk & Security Report \u2013 ${sourceLang} \u2192 ${targetLang} Migration\n` +
    "**Component**: [Identify main component or class name from the original code, e.g. LegacyUserManager]\n" +
    "**Date**: [Current date, e.g. 2026-07-11]\n\n" +
    "## 1. Summary of Changes\n" +
    "Create a markdown table comparing the changes aspect-by-aspect with these exact columns:\n" +
    `| Aspect | ${sourceLang} (original) | ${targetLang} (translation) | Notable Differences |\n` +
    "| --- | --- | --- | --- |\n" +
    "[Include rows comparing aspects like Collections, File I/O, Exception handling, Line processing, Iteration, Logging, Concurrency model, Dependency footprint, etc. Use inline backticks for code elements.]\n\n" +
    "## 2. Behavioral Risk Assessment\n" +
    "Create a markdown table evaluating risks with these exact columns:\n" +
    "| Risk Level | Rationale |\n" +
    "| --- | --- |\n" +
    "[Include rows for risk levels like Medium, Low, High. In the Rationale column, list bullet points separated by `<br>` to describe the risks. E.g. \u2022 **Thread-safety regression** - ... <br>\u2022 **Exception scope widening** - ...]\n\n" +
    "Below the table, add a single paragraph beginning with 'Overall, the migration...' to summarize the severity.\n\n" +
    "## 3. Security Considerations\n" +
    "Create a markdown table detailing security observations with these exact columns:\n" +
    "| Area | Observation | Impact |\n" +
    "| --- | --- | --- |\n" +
    "[Include rows comparing areas like Stack trace exposure, Input validation, Path handling, Encoding assumptions, Thread-safety, etc. In the Impact column, specify the level, e.g. 'Information leakage \u2192 **Medium**'.]\n\n" +
    "Use only the specified Markdown tables and formatting. Do not wrap the report in code blocks. Use `<br>` only inside table cells to separate bullet points." +
    `\n\n--- ORIGINAL ${sourceLang} ---\n${legacyCode}\n\n` +
    `--- TRANSLATED ${targetLang} ---\n${modernCode}\n`;

  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

function extractCodeBlock(text: string): string {
  if (text.includes("```")) {
    const parts = text.split("```");
    if (parts.length >= 2) {
      const block = parts[1];
      const newlineIdx = block.indexOf("\n");
      if (newlineIdx !== -1) {
        const firstLine = block.slice(0, newlineIdx);
        const rest = block.slice(newlineIdx + 1);
        if (/^[a-zA-Z]+$/.test(firstLine.trim()) && firstLine.trim().length < 20) {
          return rest.trim();
        }
      }
      return block.trim();
    }
  }
  return text.trim();
}

function normalizeMarkdownOutput(text: string): string {
  let normalized = text.trim();
  normalized = normalized.replace(/<br\s*\/?>/gi, "\n");
  normalized = normalized.replace(/\n{3,}/g, "\n\n");
  return normalized;
}

/**
 * Full pipeline: translate legacy code, then generate a risk report.
 */
export async function modernizeCode(
  legacyCode: string,
  sourceLang = "Java",
  targetLang = "Python",
): Promise<ModernizationResult> {
  const translationMessages = buildTranslationPrompt(legacyCode, sourceLang, targetLang);
  const rawCodeResponse = await callFireworksWithFallback(translationMessages);
  const modernCode = extractCodeBlock(rawCodeResponse);

  const riskMessages = buildRiskReportPrompt(legacyCode, modernCode, sourceLang, targetLang);
  const rawRiskReport = await callFireworksWithFallback(riskMessages, 1200);
  const riskReport = normalizeMarkdownOutput(rawRiskReport);

  return {
    success: true,
    modern_code: modernCode,
    risk_report: riskReport,
  };
}
