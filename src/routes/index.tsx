import { createFileRoute } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { useMemo, useState, type ChangeEvent, type DragEvent } from "react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  Download,
  FileCode2,
  FileText,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  X,
  AlertTriangle,
  ShieldCheck,
} from "lucide-react";

export const Route = createFileRoute("/")({
  component: ReCodeX,
});

/* -------------------- Data -------------------- */

const LANGS = ["Java", "Python", "JavaScript", "TypeScript", "C#", "Go", "Rust", "Kotlin", "COBOL", "C++"];

const SAMPLE_JAVA = `import java.util.*;
import java.io.*;

public class ReportGenerator {
    public static void main(String[] args) throws Exception {
        Vector records = new Vector();
        FileInputStream fis = new FileInputStream("data.txt");
        BufferedReader br = new BufferedReader(new InputStreamReader(fis));
        String line;
        while ((line = br.readLine()) != null) {
            records.add(line);
        }
        br.close();

        Hashtable counts = new Hashtable();
        for (int i = 0; i < records.size(); i++) {
            String r = (String) records.get(i);
            try {
                Integer c = (Integer) counts.get(r);
                counts.put(r, c == null ? 1 : c + 1);
            } catch (Exception e) {
                System.out.println("error: " + e);
            }
        }
        System.out.println(counts);
    }
}`;

const SAMPLE_PY = `from collections import Counter
from pathlib import Path


def generate_report(path: str = "data.txt") -> Counter[str]:
    """Read a newline-delimited file and return a frequency count."""
    file = Path(path)
    with file.open("r", encoding="utf-8") as fh:
        records: list[str] = [line.rstrip("\\n") for line in fh]

    counts: Counter[str] = Counter(records)
    return counts


if __name__ == "__main__":
    report = generate_report()
    for value, occurrences in report.most_common():
        print(f"{value}: {occurrences}")
`;

const CHANGE_MAP = [
  { area: "Collections", before: "Vector, Hashtable", after: "list, Counter" },
  { area: "File I/O", before: "FileInputStream + BufferedReader", after: "pathlib + context manager" },
  { area: "Exception Handling", before: "catch (Exception e)", after: "specific exceptions, no bare catch" },
  { area: "Typing", before: "Raw types, casts", after: "PEP 484 type hints" },
  { area: "Entrypoint", before: "public static void main", after: "if __name__ == '__main__'" },
];

const SECURITY = [
  {
    title: "Information leakage",
    desc: "The legacy implementation printed raw exception objects directly to stdout using System.out.println. In production this leaks stack traces, internal package paths, and — occasionally — the values being processed at the moment of failure. Attackers routinely harvest such output from log aggregators to fingerprint the runtime, discover ORM structures, and craft targeted follow-up payloads.",
    risks: [
      "Stack traces exposed internal class hierarchy and third-party library versions.",
      "Failed records were echoed verbatim, potentially leaking PII into log streams.",
      "No log level distinction — errors were mixed with informational output.",
    ],
    fixes: [
      "Route every error through a structured logger with severity levels.",
      "Redact sensitive fields via an allow-list before serialization.",
      "Never emit raw exception objects in production — log message + correlation ID only.",
    ],
  },
  {
    title: "Exception masking",
    desc: "The original code wrapped its core loop in a broad catch (Exception e) block, swallowing every failure mode from NumberFormatException to OutOfMemoryError under a single generic message. This pattern silently converts systemic faults into recoverable-looking warnings, hides root causes from operators, and makes regressions nearly impossible to trace without a full heap dump.",
    risks: [
      "Runtime failures were suppressed and the loop continued with corrupt state.",
      "Root cause chaining was lost — the original exception was never re-raised.",
      "No test coverage existed for the failure branches this catch was hiding.",
    ],
    fixes: [
      "Catch only the specific exceptions you can meaningfully recover from.",
      "Re-raise unexpected errors with context using `raise ... from err`.",
      "Add regression tests that assert each failure path surfaces to the caller.",
    ],
  },
  {
    title: "Resource handling",
    desc: "File streams in the legacy version were opened at the top of the method and closed manually near the end. Any exception raised between those two points — a malformed line, an I/O interrupt, an OOM — bypasses the close() call entirely, leaving the descriptor open until garbage collection. On long-running processes this leads to descriptor exhaustion and non-deterministic test failures.",
    risks: [
      "FileInputStream was closed manually — exceptions could leak the descriptor.",
      "No try-with-resources meant cleanup depended on normal control flow.",
      "Path strings were concatenated without validation, enabling directory traversal.",
    ],
    fixes: [
      "Use Python context managers (`with open(...) as fh:`) for deterministic cleanup.",
      "Adopt `pathlib.Path` to normalize and validate paths before opening.",
      "Add assertions in tests that no descriptors remain open after failure paths.",
    ],
  },
];

/* -------------------- Small primitives -------------------- */

function Select({
  value,
  onChange,
  options,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  options: string[];
  label: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative w-full sm:w-56">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        className="group flex w-full items-center justify-between rounded-xl glass-input px-4 py-3 text-left transition-colors hover:border-electric/40"
      >
        <span className="flex flex-col">
          <span className="text-[10px] uppercase tracking-[0.14em] text-muted-foreground">{label}</span>
          <span className="text-sm font-medium text-foreground">{value}</span>
        </span>
        <ChevronDown
          size={16}
          className={`text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div className="absolute z-30 mt-2 max-h-64 w-full overflow-auto rounded-xl glass-panel p-1 shadow-2xl fade-up">
          {options.map((o) => (
            <button
              key={o}
              onMouseDown={() => {
                onChange(o);
                setOpen(false);
              }}
              className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm transition-colors hover:bg-accent ${
                o === value ? "text-foreground" : "text-muted-foreground"
              }`}
            >
              {o}
              {o === value && <Check size={14} className="text-electric" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* -------------------- Syntax highlighter (very light) -------------------- */

function highlight(code: string, lang: string) {
  const kwByLang: Record<string, string[]> = {
    Java: ["public", "static", "void", "class", "new", "return", "import", "try", "catch", "while", "for", "if", "else", "throws", "null", "true", "false"],
    Python: ["def", "return", "import", "from", "class", "with", "as", "for", "in", "if", "else", "elif", "None", "True", "False", "try", "except", "raise", "pass", "lambda", "yield"],
  };
  const kws = kwByLang[lang] ?? kwByLang.Python;
  // Escape
  let html = code.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  // Strings
  html = html.replace(/(&quot;|&#39;|"|')((?:\\.|(?!\1).)*)\1/g, (m) => `<span class="text-emerald-300/90">${m}</span>`);
  // Comments
  html = html.replace(/(#[^\n]*|\/\/[^\n]*)/g, `<span class="text-muted-foreground italic">$1</span>`);
  // Numbers
  html = html.replace(/\b(\d+)\b/g, `<span class="text-amber-300/90">$1</span>`);
  // Keywords
  const kwRe = new RegExp(`\\b(${kws.join("|")})\\b`, "g");
  html = html.replace(kwRe, `<span class="text-[color:var(--electric)] font-medium">$1</span>`);
  return html;
}

function CodePane({
  title,
  language,
  code,
  tone,
}: {
  title: string;
  language: string;
  code: string;
  tone: "legacy" | "modern";
}) {
  const [copied, setCopied] = useState(false);
  const lines = code.split("\n");
  return (
    <div className="group relative flex min-h-[420px] flex-1 flex-col overflow-hidden rounded-2xl glass-panel-dark">
      <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
        <div className="flex items-center gap-2">
          <span
            className={`inline-block h-2 w-2 rounded-full ${
              tone === "legacy" ? "bg-amber-400/80" : "bg-emerald-400/90"
            }`}
          />
          <h3 className="font-display text-sm font-semibold tracking-wide">{title}</h3>
          <span className="rounded-md border border-white/[0.10] bg-black/20 px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-muted-foreground">
            {language}
          </span>
        </div>
        <button
          onClick={() => {
            navigator.clipboard.writeText(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1400);
          }}
          className="flex items-center gap-1.5 rounded-md border border-white/[0.10] bg-black/25 px-2 py-1 text-xs text-muted-foreground opacity-0 transition-all hover:border-electric/50 hover:text-foreground group-hover:opacity-100"
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <div className="flex-1 overflow-auto font-mono text-[13px] leading-6">
        <div className="flex min-w-max">
          <div className="select-none border-r border-border/50 bg-black/20 px-3 py-4 text-right text-muted-foreground/60">
            {lines.map((_, i) => (
              <div key={i}>{i + 1}</div>
            ))}
          </div>
          <pre className="px-4 py-4">
            <code dangerouslySetInnerHTML={{ __html: highlight(code, language) }} />
          </pre>
        </div>
      </div>
    </div>
  );
}

/* -------------------- Server Function & Parser -------------------- */

const modernizeCodeServerFn = createServerFn({ method: "POST" })
  .validator((d: { legacyCode: string; sourceLang: string; targetLang: string }) => d)
  .handler(async ({ data }) => {
    const { spawn } = await import("child_process");

    return new Promise<{ success: boolean; modern_code?: string; risk_report?: string; error?: string }>(
      (resolve) => {
        // Spawn Python subprocess to run modernize_cli.py
        const pyProcess = spawn("python", ["modernize_cli.py"], {
          cwd: process.cwd(),
        });

        let stdout = "";
        let stderr = "";

        pyProcess.stdout.on("data", (chunk) => {
          stdout += chunk.toString("utf-8");
        });

        pyProcess.stderr.on("data", (chunk) => {
          stderr += chunk.toString("utf-8");
        });

        pyProcess.on("close", (code) => {
          if (code !== 0) {
            console.error("Python CLI process exited with code", code, "stderr:", stderr);
            try {
              const parsed = JSON.parse(stdout);
              resolve({
                success: false,
                error: parsed.error || `Python process exited with code ${code}`,
              });
            } catch {
              resolve({
                success: false,
                error: stderr || `Python process exited with code ${code}`,
              });
            }
            return;
          }

          try {
            const result = JSON.parse(stdout);
            resolve(result);
          } catch (e: any) {
            console.error("Failed to parse Python stdout:", stdout, e);
            resolve({
              success: false,
              error: `Invalid output from python modernization engine: ${e.message}`,
            });
          }
        });

        // Write input data as JSON to stdin
        pyProcess.stdin.write(JSON.stringify({
          legacy_code: data.legacyCode,
          source_lang: data.sourceLang,
          target_lang: data.targetLang,
        }), "utf-8");
        pyProcess.stdin.end();
      }
    );
  });

function parseRiskReport(markdown: string) {
  const sections = {
    summary: "",
    behavioral: "",
    security: "",
    manual: ""
  };

  const parts = markdown.split(/\n##\s+/);
  for (const part of parts) {
    const lines = part.split("\n");
    if (lines.length === 0) continue;
    const title = lines[0].trim().toLowerCase();
    const content = lines.slice(1).join("\n").trim();

    if (title.includes("summary")) {
      sections.summary = content;
    } else if (title.includes("behavioral")) {
      sections.behavioral = content;
    } else if (title.includes("security")) {
      sections.security = content;
    } else if (title.includes("manual") || title.includes("recommended")) {
      sections.manual = content;
    }
  }

  // Parse Summary of Changes
  const changeMap: { area: string; before: string; after: string }[] = [];
  if (sections.summary) {
    const listItems = sections.summary.match(/^\s*[\-\*\+]\s+(.*)$/gm) || [];
    for (const item of listItems) {
      const cleanItem = stripMarkdownFormatting(item.replace(/^\s*[\-\*\+]\s+/, "").trim());
      const match = cleanItem.match(/^([^\:]+)\s*\:\s*([^\-]+)\s*->\s*(.+)$/);
      if (match) {
        changeMap.push({
          area: stripMarkdownFormatting(match[1]).trim(),
          before: stripMarkdownFormatting(match[2]).trim(),
          after: stripMarkdownFormatting(match[3]).trim()
        });
      } else {
        const colonIndex = cleanItem.indexOf(":");
        if (colonIndex !== -1) {
          const area = stripMarkdownFormatting(cleanItem.substring(0, colonIndex)).trim();
          const rest = stripMarkdownFormatting(cleanItem.substring(colonIndex + 1)).trim();
          const arrowIndex = rest.indexOf("->");
          if (arrowIndex !== -1) {
            changeMap.push({
              area,
              before: stripMarkdownFormatting(rest.substring(0, arrowIndex)).trim(),
              after: stripMarkdownFormatting(rest.substring(arrowIndex + 2)).trim()
            });
          } else {
            changeMap.push({
              area,
              before: rest,
              after: ""
            });
          }
        } else {
          changeMap.push({
            area: cleanItem,
            before: "",
            after: ""
          });
        }
      }
    }
  }

  // Parse Behavioral Risk
  let riskLevel = "Medium";
  let riskScore = 6.4;
  if (sections.behavioral) {
    const text = sections.behavioral.toLowerCase();
    if (text.includes("high")) {
      riskLevel = "High";
      riskScore = 8.5;
    } else if (text.includes("low")) {
      riskLevel = "Low";
      riskScore = 2.5;
    } else if (text.includes("medium")) {
      riskLevel = "Medium";
      riskScore = 6.4;
    }
  }

  // Extract checklist items
  const checklist: { kind: "warn" | "ok"; text: string }[] = [];
  const extractChecklist = (sectionText: string) => {
    const listItems = sectionText.match(/^\s*[\-\*\+]\s+(.*)$/gm) || [];
    for (const item of listItems) {
      const text = stripMarkdownFormatting(item.replace(/^\s*[\-\*\+]\s+/, "").trim());
      const lower = text.toLowerCase();
      const isWarn = lower.includes("warn") || lower.includes("risk") || lower.includes("loss") || lower.includes("security") || lower.includes("implicit") || lower.includes("broad") || lower.includes("exception") || lower.includes("traverse");
      checklist.push({
        kind: isWarn ? "warn" : "ok",
        text
      });
    }
  };
  if (sections.behavioral) {
    extractChecklist(sections.behavioral);
  }
  if (sections.manual) {
    extractChecklist(sections.manual);
  }

  let behavioralDescription = "";
  if (sections.behavioral) {
    behavioralDescription = sections.behavioral
      .split("\n")
      .filter(line => !/^\s*[\-\*\+]\s+/.test(line) && line.trim().length > 0)
      .map((line) => stripMarkdownFormatting(line))
      .join(" ");
  }
  if (!behavioralDescription) {
    behavioralDescription = "The translated module preserves the intent of the original logic. A checklist of items is provided for targeted code review.";
  }

  // Parse Security Considerations
  const securityConsiderations: { title: string; desc: string; risks: string[]; fixes: string[] }[] = [];
  if (sections.security) {
    const secParts = sections.security.split(/\n###\s+/);
    for (const secPart of secParts) {
      const lines = secPart.split("\n");
      if (lines.length === 0) continue;
      const title = stripMarkdownFormatting(lines[0].trim().replace(/^###\s+/, ""));
      if (!title) continue;

      const restContent = lines.slice(1).join("\n").trim();
      const risks: string[] = [];
      const mitigations: string[] = [];
      const descriptionLines: string[] = [];

      let currentMode: "desc" | "risks" | "mitigations" = "desc";
      const restLines = restContent.split("\n");
      for (const line of restLines) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        if (trimmed.toLowerCase().includes("risk") && (trimmed.endsWith(":") || trimmed.includes("identified"))) {
          currentMode = "risks";
        } else if ((trimmed.toLowerCase().includes("mitigation") || trimmed.toLowerCase().includes("recommend") || trimmed.toLowerCase().includes("fix")) && (trimmed.endsWith(":") || trimmed.includes("mitigation"))) {
          currentMode = "mitigations";
        } else if (/^\s*[\-\*\+]\s+/.test(line)) {
          const itemText = stripMarkdownFormatting(line.replace(/^\s*[\-\*\+]\s+/, "").trim());
          if (currentMode === "risks") {
            risks.push(itemText);
          } else if (currentMode === "mitigations") {
            mitigations.push(itemText);
          } else {
            descriptionLines.push(itemText);
          }
        } else {
          descriptionLines.push(stripMarkdownFormatting(trimmed));
        }
      }

      securityConsiderations.push({
        title,
        desc: stripMarkdownFormatting(descriptionLines.join(" ")),
        risks: risks.length > 0 ? risks : ["General security audit recommended."],
        fixes: mitigations.length > 0 ? mitigations : ["Verify standard library features."]
      });
    }
  }

  return {
    changeMap: changeMap.length > 0 ? changeMap : CHANGE_MAP,
    behavioralRisk: {
      level: riskLevel,
      score: riskScore,
      description: behavioralDescription,
      checklist: checklist.length > 0 ? checklist : [
        { kind: "warn", text: "Please review exception handling structures." },
        { kind: "ok", text: "Logic verification complete." }
      ]
    },
    securityConsiderations: securityConsiderations.length > 0 ? securityConsiderations : SECURITY
  };
}

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*|<br\s*\/?>)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("`") && part.endsWith("`")) {
      const codeVal = part.slice(1, -1);
      return (
        <code key={idx} className="font-mono text-[11px] bg-emerald-400/10 text-emerald-400 border border-emerald-400/15 px-1.5 py-0.5 rounded-md">
          {codeVal}
        </code>
      );
    }
    if (part.startsWith("**") && part.endsWith("**")) {
      const boldVal = part.slice(2, -2);
      return <strong key={idx} className="text-foreground font-semibold">{boldVal}</strong>;
    }
    if (part.toLowerCase().startsWith("<br")) {
      return <br key={idx} />;
    }
    return part;
  });
}

function stripMarkdownFormatting(text: string) {
  return text
    .replace(/```[\s\S]*?```/g, (match) => match.replace(/```[a-zA-Z0-9_-]*\n?/g, "").replace(/```/g, ""))
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^>\s?/gm, "")
    .replace(/^(?:\s*[-*_]\s*){3,}$/gm, "")
    .replace(/^\s*[\-*+]\s+/gm, "• ")
    .replace(/^\s*\d+\.\s+/gm, "")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/__(.*?)__/g, "$1")
    .replace(/\*(.*?)\*/g, "$1")
    .replace(/_(.*?)_/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1")
    .replace(/^\s*\|\s*/gm, "")
    .replace(/\s*\|\s*$/gm, "")
    .replace(/\|/g, "  ")
    .replace(/\s+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function SimpleMarkdownRenderer({ content }: { content: string }) {
  const lines = content.split("\n");
  const blocks: React.ReactNode[] = [];
  
  let currentTableRows: string[][] = [];
  let inTable = false;
  let currentListItems: string[] = [];
  let inList = false;
  let currentParagraphLines: string[] = [];
  let inParagraph = false;

  const flushParagraph = (key: string) => {
    if (currentParagraphLines.length > 0) {
      const text = currentParagraphLines.join(" ").trim();
      if (text) {
        blocks.push(
          <p key={key} className="text-sm leading-relaxed text-muted-foreground">
            {renderInlineMarkdown(text)}
          </p>
        );
      }
      currentParagraphLines = [];
    }
    inParagraph = false;
  };

  const flushList = (key: string) => {
    if (currentListItems.length > 0) {
      blocks.push(
        <ul key={key} className="list-disc pl-5 space-y-1.5 text-sm text-muted-foreground my-2">
          {currentListItems.map((item, idx) => (
            <li key={idx}>{renderInlineMarkdown(item)}</li>
          ))}
        </ul>
      );
      currentListItems = [];
    }
    inList = false;
  };

  const flushTable = (key: string) => {
    if (currentTableRows.length > 0) {
      const headers = currentTableRows[0];
      const bodyRows = currentTableRows.slice(1);
      
      blocks.push(
        <div key={key} className="overflow-x-auto rounded-xl border border-white/[0.08] bg-black/20 my-4">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-white/[0.08] bg-surface-2/45">
                {headers.map((h, idx) => (
                  <th key={idx} className="px-4 py-3 font-semibold text-muted-foreground uppercase tracking-wider">
                    {renderInlineMarkdown(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {bodyRows.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-white/[0.02] transition-colors">
                  {headers.map((_, cIdx) => {
                    const cellVal = row[cIdx] || "";
                    return (
                      <td key={cIdx} className="px-4 py-3 leading-relaxed text-muted-foreground">
                        {renderInlineMarkdown(cellVal)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      currentTableRows = [];
    }
    inTable = false;
  };

  const flushAll = (keyPrefix: string) => {
    flushParagraph(`${keyPrefix}-p`);
    flushList(`${keyPrefix}-l`);
    flushTable(`${keyPrefix}-t`);
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed.startsWith("|")) {
      flushParagraph(`line-${i}-p`);
      flushList(`line-${i}-l`);
      inTable = true;
      
      if (trimmed.includes("---")) {
        continue;
      }
      
      const cells = line.split("|").map(c => c.trim());
      if (cells[0] === "") cells.shift();
      if (cells[cells.length - 1] === "") cells.pop();
      
      currentTableRows.push(cells);
      continue;
    } else if (inTable) {
      flushTable(`line-${i}-t`);
    }

    if (trimmed.startsWith("- ") || trimmed.startsWith("* ") || trimmed.startsWith("• ")) {
      flushParagraph(`line-${i}-p`);
      flushTable(`line-${i}-t`);
      inList = true;
      currentListItems.push(trimmed.substring(2));
      continue;
    } else if (inList) {
      flushList(`line-${i}-l`);
    }

    if (trimmed.startsWith("# ")) {
      flushAll(`line-${i}`);
      blocks.push(
        <h1 key={`line-${i}-h1`} className="font-display text-2xl font-bold text-foreground mt-8 mb-4 border-b border-white/[0.08] pb-2">
          {renderInlineMarkdown(trimmed.substring(2))}
        </h1>
      );
      continue;
    } else if (trimmed.startsWith("## ")) {
      flushAll(`line-${i}`);
      blocks.push(
        <h2 key={`line-${i}-h2`} className="font-display text-xl font-semibold text-foreground mt-8 mb-3">
          {renderInlineMarkdown(trimmed.substring(3))}
        </h2>
      );
      continue;
    } else if (trimmed.startsWith("### ")) {
      flushAll(`line-${i}`);
      blocks.push(
        <h3 key={`line-${i}-h3`} className="font-display text-lg font-semibold text-foreground mt-6 mb-2">
          {renderInlineMarkdown(trimmed.substring(4))}
        </h3>
      );
      continue;
    }

    if (trimmed === "") {
      flushAll(`line-${i}`);
    } else {
      inParagraph = true;
      currentParagraphLines.push(line);
    }
  }

  flushAll("final");

  return <div className="space-y-4">{blocks}</div>;
}

/* -------------------- Page -------------------- */

function ReCodeX() {
  const [source, setSource] = useState("Java");
  const [target, setTarget] = useState("Python");
  const [tab, setTab] = useState<"upload" | "paste">("upload");
  const [file, setFile] = useState<{ name: string; size: number } | null>(null);
  const [pasted, setPasted] = useState(SAMPLE_JAVA);
  const [uploadedContent, setUploadedContent] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [status, setStatus] = useState<"idle" | "running" | "done">("idle");
  const [error, setError] = useState<string | null>(null);

  const [modernCode, setModernCode] = useState("");
  const [riskReportRaw, setRiskReportRaw] = useState("");
  const [reportTab, setReportTab] = useState<"dashboard" | "document">("dashboard");

  const legacyCode = useMemo(() => {
    if (tab === "paste") return pasted;
    return uploadedContent || SAMPLE_JAVA;
  }, [tab, pasted, uploadedContent]);

  const parsedReport = useMemo(() => {
    if (!riskReportRaw) return null;
    return parseRiskReport(riskReportRaw);
  }, [riskReportRaw]);

  // Fallbacks to display if we haven't run modernization yet
  const displayedChangeMap = useMemo(() => {
    return parsedReport ? parsedReport.changeMap : CHANGE_MAP;
  }, [parsedReport]);

  const displayedBehavioral = useMemo(() => {
    return parsedReport ? parsedReport.behavioralRisk : {
      level: "Medium",
      score: 6.4,
      description: "The translated module preserves the intent of the original ReportGenerator but shifts several runtime guarantees. Legacy Java collections carried implicit synchronization and permissive type coercion; the Python equivalents are lighter, faster, and stricter. Most callers will not notice the change — but concurrent consumers and datasets with legacy encodings need a targeted review before this ships to production.",
      checklist: [
        { kind: "warn" as const, text: "Loss of implicit Vector synchronization — audit concurrent callers before rollout." },
        { kind: "warn" as const, text: "Broad exception catching was removed; verify each error path still surfaces correctly." },
        { kind: "warn" as const, text: "File encoding is now explicit (utf-8) — validate legacy datasets that may use cp1252." },
        { kind: "ok" as const, text: "Iteration order between Vector and list remains stable for this workload." },
        { kind: "ok" as const, text: "Counter output is deterministic and unit-testable." }
      ]
    };
  }, [parsedReport]);

  const displayedSecurity = useMemo(() => {
    return parsedReport ? parsedReport.securityConsiderations : SECURITY;
  }, [parsedReport]);

  const handleFiles = (files: FileList | null) => {
    if (!files || !files[0]) return;
    const selectedFile = files[0];
    setFile({ name: selectedFile.name, size: selectedFile.size });
    setError(null);

    const reader = new FileReader();
    reader.onload = (e) => {
      if (e.target && typeof e.target.result === "string") {
        setUploadedContent(e.target.result);
      }
    };
    reader.readAsText(selectedFile);
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    handleFiles(e.dataTransfer.files);
  };

  const modernize = async () => {
    if (!legacyCode) {
      setError("Please write or upload some code first.");
      return;
    }
    setStatus("running");
    setError(null);
    try {
      const res = await modernizeCodeServerFn({
        data: {
          legacyCode,
          sourceLang: source,
          targetLang: target,
        }
      });

      if (res.success && res.modern_code && res.risk_report) {
        setModernCode(res.modern_code);
        setRiskReportRaw(res.risk_report);
        setStatus("done");
        setTimeout(() => {
          document.getElementById("results")?.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 60);
      } else {
        setStatus("idle");
        setError(res.error || "An error occurred during code modernization.");
      }
    } catch (err: any) {
      setStatus("idle");
      setError(err.message || "A network or server error occurred.");
    }
  };

  const clearAll = () => {
    setStatus("idle");
    setFile(null);
    setPasted("");
    setUploadedContent("");
    setModernCode("");
    setRiskReportRaw("");
    setError(null);
    setTab("upload");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const download = (name: string, content: string) => {
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  };

  const riskReport = useMemo(() => {
    if (riskReportRaw) return riskReportRaw;
    return `# Risk & Security Report – ${source} → ${target} Migration
**Component**: ReportGenerator
**Date**: 2026-07-11

## 1. Summary of Changes

| Aspect | ${source} (original) | ${target} (translation) | Notable Differences |
| --- | --- | --- | --- |
| User collection | \`Vector\` (synchronized, raw type) | \`list\` (unsynchronized) | Loss of built-in thread-safety; explicit generic typing added. |
| File I/O | \`FileInputStream\` + \`BufferedReader\` | \`pathlib\` + context manager | Automatic resource cleanup; encoding forced to UTF-8 vs Java's platform default. |
| Exception handling | \`catch (Exception e)\` | specific exceptions | Broader catch may hide non-IO errors; identical stack-trace behavior removed. |
| Iteration | Classic indexed \`for\` loop with explicit cast | \`enumerate\` loop (Pythonic) | No functional change, but removes unchecked cast. |
| Logging / output | \`System.out.println\` for each user and errors | \`print()\` for each user and errors | Same visibility, but no structured logging framework. |
| Concurrency model | \`Vector\` provides intrinsic synchronization | Plain list is not thread-safe | Potential race conditions if accessed from multiple threads. |
| Dependency footprint | Core JDK only | Standard library only | No external dependencies added. |

## 2. Behavioral Risk Assessment

| Risk Level | Rationale |
| --- | --- |
| Medium | • **Thread-safety regression** - \`Vector\` gave implicit synchronization; the Python list does not. If the manager is used concurrently (e.g., in a web service), race conditions, lost updates, or corrupted state may appear. <br>• **Exception scope widening** - catching all \`Exception\` can mask programming errors (e.g., \`KeyboardInterrupt\`, \`MemoryError\`) that the original Java version would let propagate. <br>• **Encoding mismatch** - forcing UTF-8 may change how non-ASCII usernames are read compared to the platform-default charset used by Java, potentially leading to data corruption or unexpected characters. |
| Low | • Functional parity for single-threaded, line-by-line loading is preserved. <br>• Resource handling is safer (context manager). <br>• No new external libraries introduced. |

Overall, the migration does not alter core business logic but introduces a medium-severity behavioral risk primarily around concurrency and error handling.

## 3. Security Considerations

| Area | Observation | Impact |
| --- | --- | --- |
| Stack trace exposure | Both implementations print full stack traces to \`stdout\`. In production this can disclose file paths, internal class/module names, or configuration details to an attacker. | Information leakage → **Medium** |
| Input validation | User identifiers are read verbatim and stored. No sanitisation is performed before later use (e.g., logging, DB insertion). | Potential injection / malformed data → **Low-Medium** (depends on usage) |
| Path handling | \`filename\` is taken directly from the caller with no validation (same as Java). Could be exploited for path traversal if the caller is untrusted. | File-system exposure → **Low** (assuming internal usage) |
| Encoding assumptions | Forcing UTF-8 may cause UnicodeDecodeError on files encoded differently, leading to exception handling that prints stack trace (information leak) and aborts loading. | Availability impact, possible info leak → **Low** |
| Thread-safety | Lack of synchronization may allow a malicious thread to trigger race conditions. | Concurrency vulnerability → **Low-Medium** |
`;
  }, [source, target, riskReportRaw]);

  return (
    <>
      {/* Premium ambient mesh background (Google / Microsoft AI aesthetic) */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden bg-[#0B0F17]">
        {/* Deep mesh base wash — soft, saturated glow fields */}
        <div
          className="absolute inset-0"
          style={{
            background:
              "radial-gradient(1400px 900px at 15% -15%, color-mix(in oklab, var(--deep-indigo) 50%, transparent), transparent 55%), radial-gradient(1300px 850px at 100% 0%, color-mix(in oklab, var(--electric-purple) 44%, transparent), transparent 55%), radial-gradient(1100px 750px at 50% 120%, color-mix(in oklab, var(--muted-teal) 40%, transparent), transparent 55%), radial-gradient(900px 650px at 85% 55%, color-mix(in oklab, var(--electric) 28%, transparent), transparent 50%)",
          }}
        />

        {/* Concentrated ultra-soft glowing orbs */}
        <div
          className="absolute -top-32 -left-[5%] h-[420px] w-[420px] rounded-full opacity-[0.75] blur-[120px] drift-slow"
          style={{ background: "radial-gradient(closest-side, color-mix(in oklab, var(--deep-indigo) 90%, transparent), transparent 70%)" }}
        />
        <div
          className="absolute top-[8%] -right-[8%] h-[500px] w-[500px] rounded-full opacity-[0.70] blur-[140px] drift-slow-alt"
          style={{ background: "radial-gradient(closest-side, color-mix(in oklab, var(--electric-purple) 85%, transparent), transparent 70%)" }}
        />
        <div
          className="absolute -bottom-[10%] left-[30%] h-[440px] w-[440px] rounded-full opacity-[0.65] blur-[130px] drift-slow-reverse"
          style={{ background: "radial-gradient(closest-side, color-mix(in oklab, var(--muted-teal) 82%, transparent), transparent 70%)" }}
        />
        <div
          className="absolute bottom-[28%] -left-[6%] h-[340px] w-[340px] rounded-full opacity-[0.55] blur-[110px] drift-slow"
          style={{ background: "radial-gradient(closest-side, color-mix(in oklab, var(--electric) 72%, transparent), transparent 70%)" }}
        />
        <div
          className="absolute top-[58%] right-[18%] h-[380px] w-[380px] rounded-full opacity-[0.50] blur-[120px] drift-slow-alt"
          style={{ background: "radial-gradient(closest-side, color-mix(in oklab, var(--electric-purple) 76%, transparent), transparent 70%)" }}
        />

        {/* Cinematic fine grain / noise overlay */}
        <div
          className="absolute inset-0 opacity-[0.07] mix-blend-overlay"
          style={{
            backgroundImage:
              "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='200' height='200'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>\")",
            backgroundSize: "200px 200px",
          }}
        />

        {/* Subtle dot grid */}
        <div
          className="absolute inset-0 opacity-[0.04]"
          style={{
            backgroundImage:
              "radial-gradient(circle, #fff 1px, transparent 1px)",
            backgroundSize: "44px 44px",
          }}
        />

        {/* Very soft vignette so content remains readable */}
        <div
          className="absolute inset-0"
          style={{
            background:
              "radial-gradient(ellipse at 50% 40%, transparent 55%, color-mix(in oklab, var(--background) 40%, transparent) 100%)",
          }}
        />
      </div>

      <div className="relative min-h-screen text-foreground">
      <main className="mx-auto flex max-w-6xl flex-col px-6 pb-32 pt-16 sm:pt-24">
        {/* Header */}
        <header className="flex flex-col items-center text-center fade-up">
          <div className="mb-5 inline-flex items-center gap-2 rounded-full glass-panel px-3 py-1 text-xs text-muted-foreground">
            <Sparkles size={12} className="text-[color:var(--electric)]" />
            AI-powered legacy modernization
          </div>
          <h1 className="font-display text-5xl font-semibold tracking-tight sm:text-6xl">
            <span className="text-grad">ReCodeX</span>
          </h1>
          <p className="mt-3 text-sm text-muted-foreground sm:text-base">
            Legacy Code Modernization Engine
          </p>
        </header>

        {/* Language selection */}
        <div className="mx-auto mt-12 flex w-full max-w-2xl flex-col items-center gap-3 sm:flex-row sm:justify-center fade-up">
          <Select label="Source Language" value={source} onChange={setSource} options={LANGS} />
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full glass-input text-muted-foreground">
            <ArrowRight size={16} />
          </div>
          <Select label="Target Language" value={target} onChange={setTarget} options={LANGS} />
        </div>

        {/* Workspace card */}
        <section className="mx-auto mt-10 w-full fade-up">
          <div className="overflow-hidden rounded-2xl glass-panel shadow-2xl">
            {/* Tabs */}
            <div className="flex items-center gap-1 border-b border-border/70 p-1.5">
              {[
                { id: "upload", label: "File Upload", icon: Upload },
                { id: "paste", label: "Paste Code", icon: FileCode2 },
              ].map((t) => {
                const Icon = t.icon;
                const active = tab === t.id;
                return (
                  <button
                    key={t.id}
                    onClick={() => setTab(t.id as "upload" | "paste")}
                    className={`relative flex items-center gap-2 rounded-lg px-4 py-2 text-sm transition-colors ${
                      active
                        ? "bg-surface-2 text-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <Icon size={14} />
                    {t.label}
                    {active && (
                      <span className="absolute inset-x-3 -bottom-[7px] h-px grad-primary" />
                    )}
                  </button>
                );
              })}
              <div className="ml-auto flex items-center gap-2 pr-3 text-[11px] text-muted-foreground">
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-400/80" />
                Engine ready
              </div>
            </div>

            {/* Panel */}
            <div className="p-6">
              {tab === "upload" ? (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={onDrop}
                  className={`relative flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-14 text-center transition-all ${
                    dragOver
                      ? "border-electric bg-electric/5"
                      : "border-white/10 bg-black/20"
                  }`}
                >
                  <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl glass-input">
                    <Upload size={22} className="text-[color:var(--electric)]" />
                  </div>
                  <p className="text-sm font-medium">
                    Drop your {source} file here or{" "}
                    <label className="cursor-pointer text-[color:var(--electric)] underline-offset-4 hover:underline">
                      browse
                      <input
                        type="file"
                        className="sr-only"
                        onChange={(e: ChangeEvent<HTMLInputElement>) => handleFiles(e.target.files)}
                      />
                    </label>
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Supports .java, .py, .js, .ts, .cs, .go, .rs — up to 10 MB
                  </p>

                  {file && (
                    <div className="mt-6 flex w-full max-w-sm items-center justify-between rounded-xl glass-input px-3 py-2.5 text-left">
                      <div className="flex items-center gap-3">
                        <div className="flex h-8 w-8 items-center justify-center rounded-md bg-accent/80">
                          <FileCode2 size={14} />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{file.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {(file.size / 1024).toFixed(1)} KB
                          </p>
                        </div>
                      </div>
                      <button
                        onClick={() => setFile(null)}
                        className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                        aria-label="Remove file"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="relative overflow-hidden rounded-xl glass-panel-dark">
                  <textarea
                    value={pasted}
                    onChange={(e) => setPasted(e.target.value)}
                    spellCheck={false}
                    placeholder={`// Paste your ${source} code here...`}
                    className="h-72 w-full resize-none bg-transparent p-5 font-mono text-[13px] leading-6 text-foreground placeholder:text-muted-foreground/60 focus:outline-none"
                  />
                </div>
              )}
            </div>
          </div>

          {/* CTA */}
          <div className="mt-8 flex flex-col items-center">
            <button
              onClick={modernize}
              disabled={status === "running"}
              className={`group relative inline-flex items-center gap-2 overflow-hidden rounded-full px-8 py-3.5 text-sm font-semibold text-white transition-transform grad-primary hover:-translate-y-0.5 disabled:opacity-90 ${
                status === "running" ? "pulse-glow" : "glow-ruby"
              }`}
            >
              {status === "running" ? (
                <>
                  <span className="h-2 w-2 animate-ping rounded-full bg-white/90" />
                  Modernizing…
                </>
              ) : (
                <>
                  <Sparkles size={16} />
                  Modernize Code
                </>
              )}
              <span className="absolute inset-0 -z-10 opacity-0 shimmer transition-opacity group-hover:opacity-40" />
            </button>
            <p className="mt-3 text-xs text-muted-foreground">
              Translation, diff review, and risk analysis in one pass.
            </p>
            {error && (
              <div className="mt-4 max-w-xl rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200 flex items-start gap-2">
                <AlertTriangle size={16} className="mt-0.5 shrink-0 text-red-400 animate-pulse" />
                <div>
                  <p className="font-semibold text-left">Modernization failed</p>
                  <p className="text-xs text-red-300 mt-1 text-left">{error}</p>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Results */}
        {status === "done" && (
          <section id="results" className="mt-24 space-y-16 fade-up">
            {/* Section header */}
            <div className="flex flex-col items-center text-center">
              <div className="inline-flex items-center gap-2 rounded-full glass-panel px-3 py-1 text-xs text-muted-foreground">
                <Check size={12} className="text-emerald-400" />
                Translation complete
              </div>
              <h2 className="mt-4 font-display text-3xl font-semibold sm:text-4xl">
                Side-by-side comparison
              </h2>
              <p className="mt-2 max-w-xl text-sm text-muted-foreground">
                Review the modernization delta, then dive into the behavioral risk and security report below.
              </p>
            </div>

            {/* Code diff */}
            <div className="flex flex-col gap-4 lg:flex-row">
              <CodePane title={`Legacy ${source} Code`} language={source} code={legacyCode} tone="legacy" />
              <CodePane title={`Modernized ${target} Code`} language={target} code={modernCode || "// Modernized code will appear here..."} tone="modern" />
            </div>

            {/* Report dashboard */}
            <div className="space-y-8">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/[0.08] pb-4">
                <div>
                  <p className="text-xs uppercase tracking-[0.16em] text-muted-foreground">
                    Report
                  </p>
                  <h3 className="mt-1 font-display text-2xl font-semibold">
                    Risk &amp; security assessment
                  </h3>
                </div>
                
                {/* Tab Switcher */}
                <div className="flex items-center gap-1.5 rounded-xl bg-black/35 p-1 border border-white/[0.08]">
                  {[
                    { id: "dashboard", label: "Formatted Report" },
                    { id: "document", label: "Raw Markdown" }
                  ].map((t) => (
                    <button
                      key={t.id}
                      onClick={() => setReportTab(t.id as "dashboard" | "document")}
                      className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${
                        reportTab === t.id
                          ? "bg-surface-2 text-foreground shadow"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

            {reportTab === "dashboard" ? (
              <div className="rounded-2xl glass-panel p-7">
                <SimpleMarkdownRenderer content={riskReport} />
              </div>
            ) : (
              <div className="rounded-2xl glass-panel p-7">
                <textarea
                  readOnly
                  value={riskReport}
                  className="w-full h-[520px] bg-black/35 border border-white/[0.08] rounded-xl p-4 font-mono text-[11px] text-muted-foreground focus:outline-none focus:border-electric/30 resize-y"
                  onClick={(e) => (e.target as HTMLTextAreaElement).select()}
                />
                <p className="text-[10px] text-muted-foreground mt-2 text-right">
                  Click inside the box to select all text for copying.
                </p>
              </div>
            )}
            </div>

            {/* Action controls */}
            <div className="flex flex-col items-center gap-4 border-t border-border pt-10">
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  onClick={() => download("modernized.py", modernCode)}
                  className="group relative inline-flex items-center gap-2 overflow-hidden rounded-full px-6 py-3 text-sm font-semibold text-white shadow-lg transition-all hover:-translate-y-0.5 grad-primary glow-ruby"
                >
                  <Download size={16} />
                  Download Modernized Code
                  <span className="absolute inset-0 -z-10 opacity-0 shimmer transition-opacity group-hover:opacity-50" />
                </button>
                <button
                  onClick={() => download("risk-report.md", riskReport)}
                  className="group inline-flex items-center gap-2 rounded-full border border-electric/50 bg-electric/15 px-6 py-3 text-sm font-semibold text-foreground shadow-[0_0_30px_-8px_color-mix(in_oklab,var(--electric)_60%,transparent)] transition-all hover:-translate-y-0.5 hover:bg-electric/25 hover:border-electric"
                >
                  <FileText size={16} className="text-[color:var(--electric)]" />
                  Download Risk Report
                </button>
                <button
                  onClick={clearAll}
                  className="inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm text-muted-foreground transition-colors hover:text-[color:var(--ruby)]"
                >
                  <Trash2 size={14} />
                  Clear Workspace
                </button>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Downloads are generated locally in your browser.
              </p>
            </div>
          </section>
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-white/[0.08] bg-black/20 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-6 py-5 text-xs text-muted-foreground sm:flex-row">
          <nav className="flex items-center gap-5">
            <a href="#" className="hover:text-foreground">Documentation</a>
            <a href="#" className="hover:text-foreground">Privacy</a>
            <a href="#" className="hover:text-foreground">Support</a>
            <a href="#" className="hover:text-foreground">Changelog</a>
          </nav>
          <p>© 2026 ReCodeX. All Rights Reserved.</p>
        </div>
      </footer>
    </div>
    </>
  );
}
