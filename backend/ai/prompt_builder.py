import os
import re
from typing import Dict, Any

class PromptBuilder:
    def __init__(self, prompts_dir: str = "../prompts"):
        self.prompts_dir = prompts_dir

    def load_template(self, template_name: str) -> str:
        """Loads a prompt template from a markdown file."""
        # Ensure the template name doesn't have path traversal
        safe_name = os.path.basename(template_name)
        if not safe_name.endswith('.md'):
            safe_name += '.md'
            
        filepath = os.path.join(self.prompts_dir, safe_name)
        if not os.path.exists(filepath):
            raise FileNotFoundError(f"Prompt template {safe_name} not found in {self.prompts_dir}")
            
        with open(filepath, 'r', encoding='utf-8') as f:
            return f.read()

    def build(self, template_name: str, variables: Dict[str, Any]) -> str:
        """Loads a template and injects variables into {{var}} placeholders."""
        content = self.load_template(template_name)
        
        # Replace {{variable}} with actual values
        def replace_var(match):
            var_name = match.group(1).strip()
            # If variable not provided, leave it empty or raise error? Let's leave empty for optional context
            return str(variables.get(var_name, ""))
            
        # Pattern matches {{ var_name }}
        pattern = re.compile(r'\{\{(.*?)\}\}')
        built_prompt = pattern.sub(replace_var, content)
        
        return built_prompt.strip()
