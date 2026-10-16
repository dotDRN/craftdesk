import { describe, it, expect } from 'vitest';
import {
  EDITING_OPERATIONS,
  getOperationById,
  type OperationId,
} from '../OperationRegistry';

describe('OperationRegistry', () => {
  const expectedOperations: OperationId[] = [
    'rewrite',
    'grammar',
    'improve_description',
    'expand',
    'condense',
  ];

  it('registers all 5 core editing operations', () => {
    const ids = EDITING_OPERATIONS.map((op) => op.id);
    expect(ids).toEqual(expectedOperations);
  });

  it('configures each operation with label, icon, description, and valid temperature', () => {
    for (const op of EDITING_OPERATIONS) {
      expect(op.id).toBeTruthy();
      expect(op.label).toBeTruthy();
      expect(op.icon).toBeTruthy();
      expect(op.description).toBeTruthy();
      expect(typeof op.defaultTemperature).toBe('number');
      expect(op.defaultTemperature).toBeGreaterThanOrEqual(0.0);
      expect(op.defaultTemperature).toBeLessThanOrEqual(1.0);
    }
  });

  it('sets low temperature (0.2) for grammar to avoid creative drift', () => {
    const grammarOp = getOperationById('grammar');
    expect(grammarOp).toBeDefined();
    expect(grammarOp?.defaultTemperature).toBe(0.2);
    expect(grammarOp?.label).toBe('Fix Grammar');
  });

  it('retrieves operation definitions by ID', () => {
    const rewriteOp = getOperationById('rewrite');
    expect(rewriteOp).toBeDefined();
    expect(rewriteOp?.id).toBe('rewrite');
    expect(rewriteOp?.defaultTemperature).toBe(0.7);

    const expandOp = getOperationById('expand');
    expect(expandOp).toBeDefined();
    expect(expandOp?.id).toBe('expand');
    expect(expandOp?.defaultTemperature).toBe(0.8);

    const condenseOp = getOperationById('condense');
    expect(condenseOp).toBeDefined();
    expect(condenseOp?.id).toBe('condense');
    expect(condenseOp?.defaultTemperature).toBe(0.5);

    const improveOp = getOperationById('improve_description');
    expect(improveOp).toBeDefined();
    expect(improveOp?.id).toBe('improve_description');
    expect(improveOp?.defaultTemperature).toBe(0.7);
  });

  it('returns undefined for non-existent operation ID', () => {
    expect(getOperationById('non_existent')).toBeUndefined();
    expect(getOperationById('')).toBeUndefined();
  });
});
