export interface FileTemplate {
  id: string;
  label: string;
  defaultFileName: string;
  content: string;
}

export const FILE_TEMPLATES: FileTemplate[] = [
  {
    id: 'blank',
    label: 'Blank Document',
    defaultFileName: 'Untitled.md',
    content: '',
  },
  {
    id: 'chapter',
    label: 'Novel Chapter',
    defaultFileName: 'Chapter.md',
    content: '# Chapter Title\n\n*Scene setting / POV:*\n\n---\n\nStart writing your chapter here...\n',
  },
  {
    id: 'character',
    label: 'Character Profile',
    defaultFileName: 'Character Profile.md',
    content:
      '# Character Name\n\n- **Role:** \n- **Age / Appearance:** \n- **Motivation:** \n- **Flaw / Conflict:** \n\n## Backstory\n\n\n## Key Relationships\n\n',
  },
  {
    id: 'outline',
    label: 'Story Outline',
    defaultFileName: 'Story Outline.md',
    content:
      '# Story Outline\n\n## Act I — Setup\n- Hook:\n- Inciting Incident:\n\n## Act II — Confrontation\n- Midpoint:\n- Dark Night of the Soul:\n\n## Act III — Resolution\n- Climax:\n- Denouement:\n',
  },
  {
    id: 'research',
    label: 'Research Note',
    defaultFileName: 'Research Note.md',
    content:
      '# Research Topic\n\n## Summary\n\n\n## Key Facts & Sources\n- \n\n## Story Connections\n- \n',
  },
];
