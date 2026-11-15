export type OperationId =
  | 'rewrite'
  | 'grammar'
  | 'improve_description'
  | 'expand'
  | 'condense';

export interface EditingOperation {
  id: OperationId;
  label: string;
  icon: string;
  description: string;
  defaultTemperature: number;
}

export const EDITING_OPERATIONS: EditingOperation[] = [
  {
    id: 'rewrite',
    label: 'Rewrite',
    icon: 'Sparkles',
    description: 'General prose polish, rhythm improvement, and stylistic refinement',
    defaultTemperature: 0.7,
  },
  {
    id: 'grammar',
    label: 'Fix Grammar',
    icon: 'CheckCheck',
    description: 'Fix spelling, punctuation, and grammatical errors without altering authorial voice',
    defaultTemperature: 0.2,
  },
  {
    id: 'improve_description',
    label: 'Improve Description',
    icon: 'Eye',
    description: 'Enrich sensory imagery and evocative details with strong verbs',
    defaultTemperature: 0.7,
  },
  {
    id: 'expand',
    label: 'Expand',
    icon: 'Maximize2',
    description: 'Flesh out scenes, character interiority, and pacing naturally',
    defaultTemperature: 0.8,
  },
  {
    id: 'condense',
    label: 'Condense',
    icon: 'Minimize2',
    description: 'Tighten prose, eliminate redundancies and cut unnecessary fluff',
    defaultTemperature: 0.5,
  },
];

export function getOperationById(id: string): EditingOperation | undefined {
  return EDITING_OPERATIONS.find((op) => op.id === id);
}
