"""
ai_engine.py
Legacy Code Modernization Engine - Core AI Layer

Talks to the Fireworks AI API (models run on AMD hardware / AMD Developer Cloud)
to translate legacy code (default: Java) into modern, clean equivalents
(default: Python), and to generate a Risk & Security report describing
what changed and why it matters for regulatory auditability.

No API key is hardcoded here - it is read from the environment (.env file)
so it never ends up committed to source control or a public repo.
"""

import os
import json
import re
import requests
from dataclasses import dataclass
from dotenv import load_dotenv

load_dotenv()

FIREWORKS_API_KEY = os.getenv("FIREWORKS_API_KEY", "")
FIREWORKS_BASE_URL = os.getenv("FIREWORKS_BASE_URL", "https://api.fireworks.ai/inference/v1")

# Fireworks-hosted model. Swap for any model available on your account,
# e.g. "accounts/fireworks/models/gemma2-9b-it" or a fine-tuned Gemma deployment.
DEFAULT_MODEL = os.getenv("FIREWORKS_MODEL", "accounts/fireworks/models/gpt-oss-120b")
# Fallback model for Fireworks keys that can access other chat-capable models.
FALLBACK_MODELS = [
    "accounts/fireworks/models/gpt-oss-120b",
    "accounts/fireworks/models/glm-5p1",
    "accounts/fireworks/models/kimi-k2p6",
]


class FireworksError(RuntimeError):
    pass


@dataclass
class ModernizationResult:
    modern_code: str
    risk_report: str
    raw_response: dict


def _call_fireworks(messages, model=DEFAULT_MODEL, max_tokens=2048, temperature=0.2):
    """Low level call to the Fireworks AI chat completions endpoint."""
    if not FIREWORKS_API_KEY:
        raise FireworksError(
            "FIREWORKS_API_KEY is not set. Add it to a .env file "
            "(see .env.example) before running the app."
        )

    url = f"{FIREWORKS_BASE_URL}/chat/completions"
    headers = {
        "Authorization": f"Bearer {FIREWORKS_API_KEY}",
        "Content-Type": "application/json",
    }
    payload = {
        "model": model,
        "messages": messages,
        "max_tokens": max_tokens,
        "temperature": temperature,
    }

    resp = requests.post(url, headers=headers, data=json.dumps(payload), timeout=120)
    if resp.status_code != 200:
        if resp.status_code == 404:
            raise FireworksError(
                f"Fireworks API error 404: model '{model}' not found or not deployed. "
                "Update FIREWORKS_MODEL in .env to a valid deployment path."
            )
        raise FireworksError(f"Fireworks API error {resp.status_code}: {resp.text}")

    data = resp.json()
    try:
        return data["choices"][0]["message"]["content"], data
    except (KeyError, IndexError) as e:
        raise FireworksError(f"Unexpected Fireworks response shape: {data}") from e


def _call_fireworks_with_fallback(messages, max_tokens=2048, temperature=0.2):
    """Try the configured model, then fall back to validated alternate models."""
    last_error = None
    for model in FALLBACK_MODELS:
        try:
            return _call_fireworks(messages, model=model, max_tokens=max_tokens, temperature=temperature)
        except FireworksError as e:
            last_error = e
            # If the model is not found, try the next fallback.
            if "model not found" in str(e).lower() or "not deployed" in str(e).lower():
                continue
            raise
    raise FireworksError(
        f"All fallback Fireworks models failed. Last error: {last_error}"
    )


def _build_translation_prompt(legacy_code: str, source_lang: str, target_lang: str) -> list:
    system = (
        "You are a senior software engineer specializing in legacy enterprise "
        "code modernization and regulatory-grade code migration. You translate "
        f"{source_lang} code into clean, idiomatic, well-documented {target_lang} "
        "code while preserving business logic exactly. You never omit edge cases. "
        "You always add docstrings/comments explaining non-obvious translated logic."
    )
    user = (
        f"Translate the following {source_lang} code into modern {target_lang}.\n\n"
        f"Rules:\n"
        f"1. Preserve all business logic and behavior exactly.\n"
        f"2. Use modern {target_lang} idioms and standard libraries.\n"
        f"3. Add type hints / docstrings where {target_lang} supports them.\n"
        f"4. Return ONLY the translated code inside a single code block, "
        f"no extra commentary before or after the code block.\n\n"
        f"--- {source_lang} CODE START ---\n"
        f"{legacy_code}\n"
        f"--- {source_lang} CODE END ---"
    )
    return [
        {"role": "system", "content": system},
        {"role": "user", "content": user},
    ]


def _build_risk_report_prompt(legacy_code: str, modern_code: str, source_lang: str, target_lang: str) -> list:
    system = (
        "You are an expert code auditor producing a structured Risk & Security Report for an "
        "enterprise codebase migration. Your reports support regulatory auditability and technical debt reduction reviews."
    )
    user = (
        f"Given this original {source_lang} code and its {target_lang} translation, "
        "produce a detailed Markdown risk report with the following structure:\n\n"
        f"# Risk & Security Report \u2013 {source_lang} \u2192 {target_lang} Migration\n"
        "**Component**: [Identify main component or class name from the original code, e.g. LegacyUserManager]\n"
        "**Date**: [Current date, e.g. 2026-07-11]\n\n"
        "## 1. Summary of Changes\n"
        "Create a markdown table comparing the changes aspect-by-aspect with these exact columns:\n"
        f"| Aspect | {source_lang} (original) | {target_lang} (translation) | Notable Differences |\n"
        "| --- | --- | --- | --- |\n"
        "[Include rows comparing aspects like Collections, File I/O, Exception handling, Line processing, Iteration, Logging, Concurrency model, Dependency footprint, etc. Use inline backticks for code elements.]\n\n"
        "## 2. Behavioral Risk Assessment\n"
        "Create a markdown table evaluating risks with these exact columns:\n"
        "| Risk Level | Rationale |\n"
        "| --- | --- |\n"
        "[Include rows for risk levels like Medium, Low, High. In the Rationale column, list bullet points separated by `<br>` to describe the risks. E.g. • **Thread-safety regression** - ... <br>• **Exception scope widening** - ...]\n\n"
        "Below the table, add a single paragraph beginning with 'Overall, the migration...' to summarize the severity.\n\n"
        "## 3. Security Considerations\n"
        "Create a markdown table detailing security observations with these exact columns:\n"
        "| Area | Observation | Impact |\n"
        "| --- | --- | --- |\n"
        "[Include rows comparing areas like Stack trace exposure, Input validation, Path handling, Encoding assumptions, Thread-safety, etc. In the Impact column, specify the level, e.g. 'Information leakage \u2192 **Medium**'.]\n\n"
        "Use only the specified Markdown tables and formatting. Do not wrap the report in code blocks. Use `<br>` only inside table cells to separate bullet points."
        f"\n\n--- ORIGINAL {source_lang} ---\n{legacy_code}\n\n"
        f"--- TRANSLATED {target_lang} ---\n{modern_code}\n"
    )
    return [
        {"role": "system", "content": system},
        {"role": "user", "content": user},
    ]


def _extract_code_block(text: str) -> str:
    """Strip markdown code fences if the model wrapped the code in them."""
    if "```" in text:
        parts = text.split("```")
        # parts[1] is usually "python\n<code>" or just "<code>"
        if len(parts) >= 2:
            block = parts[1]
            # drop a leading language tag like "python\n"
            first_line, _, rest = block.partition("\n")
            if first_line.strip().isalpha() and len(first_line.strip()) < 20:
                return rest.strip()
            return block.strip()
    return text.strip()


def _normalize_markdown_output(text: str) -> str:
    """Remove common HTML line-break tags that can leak into Markdown output."""
    normalized = text.strip()
    normalized = re.sub(r"(?i)<br\s*/?>", "\n", normalized)
    normalized = re.sub(r"\n{3,}", "\n\n", normalized)
    return normalized


def modernize_code(legacy_code: str, source_lang: str = "Java", target_lang: str = "Python") -> ModernizationResult:
    """
    Full pipeline: translate legacy code, then generate a risk report.
    This is the function the Streamlit dashboard calls.
    """
    translation_messages = _build_translation_prompt(legacy_code, source_lang, target_lang)
    raw_code_response, raw1 = _call_fireworks_with_fallback(translation_messages)
    modern_code = _extract_code_block(raw_code_response)

    risk_messages = _build_risk_report_prompt(legacy_code, modern_code, source_lang, target_lang)
    risk_report, raw2 = _call_fireworks_with_fallback(risk_messages, max_tokens=1200)
    risk_report = _normalize_markdown_output(risk_report)

    return ModernizationResult(
        modern_code=modern_code,
        risk_report=risk_report,
        raw_response={"translation": raw1, "risk_report": raw2},
    )
