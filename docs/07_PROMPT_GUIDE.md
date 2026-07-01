# Prompt Guide

> This document defines how prompts are designed, organized, versioned, and maintained throughout the Local AI Writing Studio.

Unlike the Architecture document, which explains how the system works, this document focuses specifically on the prompts that drive AI behavior.

Prompt templates are considered part of the application's business logic and should be treated with the same care as source code.

---

# Purpose

The quality of AI responses depends heavily on prompt quality.

Instead of embedding prompts directly inside Python files, this project stores them as independent, version-controlled templates.

This provides:

- Better organization
- Easier experimentation
- Simpler maintenance
- Prompt versioning
- Reusable prompt components
- Cleaner application architecture

---

# Prompt Philosophy

Every prompt should satisfy the following principles.

## Single Responsibility

One prompt should solve one problem.

Good examples:

- Grammar Correction
- Dialogue Improvement
- Description Enhancement
- Paragraph Rewrite

Avoid prompts that attempt to perform multiple unrelated tasks.

---

## Deterministic Instructions

Prompts should clearly define:

- the objective
- expected behavior
- output format
- constraints

Avoid vague instructions.

Bad:

> Improve this.

Good:

> Rewrite the paragraph to improve readability while preserving the original meaning, tone, formatting, and writing style.

---

## Preserve User Intent

Unless explicitly requested,

the AI should never:

- change story events
- change character personalities
- invent new lore
- alter chronology
- change point of view

The prompt should explicitly instruct the model to preserve intent.

---

## Reusable

Prompt templates should be reusable across multiple requests.

Only the variable data should change.

---

# Prompt Categories

The application organizes prompts by responsibility.

```
prompts/

grammar/

rewrite/

dialogue/

description/

analysis/

continue/

summary/

system/
```

Each folder owns one category of prompts.

---

# Prompt Structure

Every prompt should follow the same structure.

```
Purpose

Role

Instructions

Rules

Context

Variables

Output Format

Notes
```

Maintaining a consistent layout makes prompts easier to read and review.

---

# Standard Prompt Template

Example:

```
Purpose

Improve paragraph readability.

Role

You are an experienced fiction editor.

Instructions

Improve clarity while preserving meaning.

Rules

Do not change:

- characters
- timeline
- point of view
- tense

Context

{{context}}

Input

{{text}}

Output

Return only the rewritten paragraph.
```

Every prompt should follow a similar format.

---

# Prompt Variables

Variable content should never be hardcoded.

Examples:

```
{{text}}

{{context}}

{{character}}

{{writing_style}}

{{tone}}

{{chapter_summary}}

{{language}}
```

Variables are injected by the Prompt Builder.

The prompt itself remains static.

---

# Prompt Versioning

Prompts evolve over time.

Every prompt should have a version.

Example:

```
rewrite_v1.md

rewrite_v2.md

rewrite_v3.md
```

Rewrite history should record which prompt version generated a response.

This improves reproducibility and debugging.

---

# Prompt Metadata

Each prompt should include metadata.

Example:

```
Name

Rewrite

Version

2

Author

Project

Description

General paragraph rewriting

Compatible Models

Qwen

Last Updated

2026-06-30
```

Metadata helps manage prompts as the project grows.

---

# Output Rules

Every prompt should define the expected output.

Examples:

Plain text

Markdown

JSON

Bullet list

Comparison

The model should never be forced to guess the desired format.

---

# Prompt Naming

Prompt names should be descriptive.

Good:

```
rewrite.md

grammar.md

dialogue.md

description.md
```

Avoid names such as:

```
prompt1.md

new_prompt.md

test.md

rewrite_final2.md
```

---

# Prompt Composition

Complex prompts should be built from reusable sections.

Example:

```
System Prompt

+

Writing Rules

+

Retrieved Context

+

Task Prompt

+

Formatting Instructions
```

This allows different features to share common instructions.

---

# Prompt Builder

The Prompt Builder assembles the final prompt.

Responsibilities:

- Load prompt template
- Inject variables
- Attach retrieved context
- Validate missing variables
- Produce the final prompt

The Prompt Builder should never generate AI responses.

Its only responsibility is constructing prompts.

---

# Prompt Testing

Every important prompt should be tested.

Evaluation criteria include:

- Instruction following
- Grammar quality
- Meaning preservation
- Formatting consistency
- Character consistency
- Story consistency

Prompt improvements should be measured rather than guessed.

---

# Prompt Evolution

Prompts should improve gradually.

Avoid replacing prompts entirely unless necessary.

Document important changes.

Example:

Version 2

- Improved dialogue instructions
- Better formatting rules
- Reduced verbosity

This creates a clear history of prompt evolution.

---

# Prompt Rules

1. One prompt, one responsibility.

2. Never hardcode user data.

3. Always use variables.

4. Preserve user intent unless instructed otherwise.

5. Define output format explicitly.

6. Store prompts outside Python code.

7. Version important prompts.

8. Keep prompts readable.

9. Remove unnecessary instructions.

10. Document major prompt changes.

---

# Common Mistakes

Avoid:

- Extremely long prompts
- Repeating the same instruction multiple times
- Mixing unrelated tasks
- Hardcoding story information
- Embedding prompts inside source code
- Creating duplicate prompts for similar tasks

---

# Future Improvements

Future versions of the project may include:

- Prompt inheritance
- Shared prompt components
- Automatic prompt evaluation
- Prompt benchmarking
- A/B prompt testing
- Prompt performance metrics
- Prompt optimization workflows

These enhancements should build upon the principles established in this document rather than replacing them.

---

# Summary

Prompts are one of the most valuable assets in this project.

They define how the AI behaves and directly influence the quality of generated results.

Treat prompts as maintainable, version-controlled resources rather than temporary strings inside application code.

A well-designed prompt system makes experimentation easier, improves reproducibility, and keeps AI behavior consistent as the application evolves.