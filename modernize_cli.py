import sys
import json
import traceback

try:
    # Force stdin and stdout to use UTF-8 encoding on Windows to prevent encoding crashes
    if sys.platform.startswith("win"):
        import io
        sys.stdin = io.TextIOWrapper(sys.stdin.buffer, encoding="utf-8")
        sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8")

    from ai_engine import modernize_code, FireworksError

    # Read json input from stdin
    input_data = json.load(sys.stdin)
    legacy_code = input_data.get("legacy_code", "")
    source_lang = input_data.get("source_lang", "Java")
    target_lang = input_data.get("target_lang", "Python")

    # Run modernization logic
    result = modernize_code(legacy_code, source_lang, target_lang)

    # Output result as JSON
    output = {
        "success": True,
        "modern_code": result.modern_code,
        "risk_report": result.risk_report,
    }
    print(json.dumps(output))

except Exception as e:
    output = {
        "success": False,
        "error": str(e),
        "traceback": traceback.format_exc()
    }
    print(json.dumps(output))
    sys.exit(1)
