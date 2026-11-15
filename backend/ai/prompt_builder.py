import os
from pathlib import Path
import re
from typing import Any, Dict, Optional, Union

DEFAULT_PROMPTS_DIR = Path(__file__).resolve().parent.parent / "prompts"
REPO_PROMPTS_DIR = Path(__file__).resolve().parent.parent.parent / "prompts"
OPTIONAL_VARS = {"context"}


def truncate_context(context_text: str, max_chars: int = 12000) -> str:
    """Truncates context text if it exceeds max_chars, appending truncation notice."""
    if not context_text or len(context_text) <= max_chars:
        return context_text or ""
    suffix = "\n[...context truncated for length...]"
    return context_text[:max_chars] + suffix


class PromptBuilder:
    """Loads and compiles prompt templates from markdown files with variable interpolation."""

    def __init__(self, prompts_dir: Optional[Union[Path, str]] = None):
        if prompts_dir is not None:
            self.prompts_dir = Path(prompts_dir)
        elif DEFAULT_PROMPTS_DIR.exists():
            self.prompts_dir = DEFAULT_PROMPTS_DIR
        elif REPO_PROMPTS_DIR.exists():
            self.prompts_dir = REPO_PROMPTS_DIR
        else:
            self.prompts_dir = DEFAULT_PROMPTS_DIR

    @staticmethod
    def truncate_context(context_text: str, max_chars: int = 12000) -> str:
        """Truncates context text if it exceeds max_chars, appending truncation notice."""
        return truncate_context(context_text, max_chars=max_chars)

    def load_template(self, template_name: str) -> str:
        """Loads a prompt template from a markdown file."""
        safe_name = os.path.basename(template_name)
        if not safe_name.endswith(".md"):
            safe_name += ".md"

        filepath = self.prompts_dir / safe_name
        if not filepath.exists():
            if self.prompts_dir == DEFAULT_PROMPTS_DIR and REPO_PROMPTS_DIR.exists():
                fallback = REPO_PROMPTS_DIR / safe_name
                if fallback.exists():
                    filepath = fallback

        if not filepath.exists():
            raise FileNotFoundError(
                f"Prompt template {safe_name} not found in {self.prompts_dir}"
            )

        with open(filepath, "r", encoding="utf-8") as f:
            return f.read()

    def build_prompt(self, template_name: str, max_context_chars: int = 12000, **kwargs: Any) -> str:
        """Loads a template, validates required variables, and injects values into placeholders."""
        content = self.load_template(template_name)

        # Extract all placeholder variable names: {{var_name}} or {{ var_name }}
        pattern = re.compile(r"\{\{\s*([a-zA-Z0-9_]+)\s*\}\}")
        required_vars = set(pattern.findall(content))

        # Convenience alias for text / selection interchangeability
        if (
            "selection" in required_vars
            and "selection" not in kwargs
            and "text" in kwargs
        ):
            kwargs["selection"] = kwargs["text"]
        elif (
            "text" in required_vars
            and "text" not in kwargs
            and "selection" in kwargs
        ):
            kwargs["text"] = kwargs["selection"]

        # Validate required variables (excluding optional ones like 'context')
        missing_vars = (required_vars - OPTIONAL_VARS) - set(kwargs.keys())
        if missing_vars:
            sorted_missing = sorted(list(missing_vars))
            raise ValueError(f"Missing required prompt variable(s): {sorted_missing}")

        # Handle optional variables and budgeting
        if "context" in required_vars:
            raw_context = kwargs.get("context")
            if raw_context is None:
                kwargs["context"] = ""
            else:
                kwargs["context"] = self.truncate_context(
                    str(raw_context), max_chars=max_context_chars
                )

        def replace_var(match: re.Match) -> str:
            var_name = match.group(1).strip()
            val = kwargs.get(var_name)
            return str(val) if val is not None else ""

        built_prompt = pattern.sub(replace_var, content)
        return built_prompt.strip()

    def build(self, template_name: str, variables: Dict[str, Any]) -> str:
        """Compatibility wrapper for build_prompt taking a dictionary."""
        return self.build_prompt(template_name, **variables)
