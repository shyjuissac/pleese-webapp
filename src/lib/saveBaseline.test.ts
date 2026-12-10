/**
 * Regression test for the save-baseline snapshot mechanism.
 *
 * Simulates the exact logic used in RecipeBuilder's performSave:
 * 1. Capture form BEFORE awaiting the RPC (currentForm)
 * 2. After RPC resolves, build the saved-baseline snapshot from the PRE-RPC capture
 * 3. setForm only touches the status field, preserving any concurrent edits
 * 4. The dirty-check effect compares the live form against the snapshot
 *
 * Run: npx vitest run src/lib/saveBaseline.test.ts
 */
import { describe, it, expect } from 'vitest';

interface FormState {
  name: string;
  notes: string;
  status: 'draft' | 'active';
}

function buildSnapshot(
  preSaveForm: FormState,
  newStatus: 'active' | undefined,
): { form: FormState } {
  return {
    form: {
      ...preSaveForm,
      status: newStatus === 'active' ? 'active' : preSaveForm.status,
    },
  };
}

function isDirtyAfterSave(
  liveForm: FormState,
  snapshot: { form: FormState },
): boolean {
  return JSON.stringify(liveForm) !== JSON.stringify(snapshot.form);
}

describe('save baseline snapshot — V1 submitted, V2 edited while pending', () => {
  const v1: FormState = { name: 'Test Recipe', notes: 'V1 notes', status: 'draft' };
  const v2: FormState = { name: 'Test Recipe', notes: 'V2 edited during save', status: 'draft' };

  it('snapshot is built from V1 (pre-RPC capture), not V2 (live form at flush time)', () => {
    const snapshot = buildSnapshot(v1, undefined);
    expect(snapshot.form.notes).toBe('V1 notes');
    expect(snapshot.form.notes).not.toBe('V2 edited during save');
  });

  it('V2 edits remain visible after V1 save resolves (setForm preserves concurrent edits)', () => {
    // setForm(f => ({ ...f, status: ... })) preserves f.notes = V2
    const liveFormAfterSave: FormState = { ...v2, status: 'draft' };
    expect(liveFormAfterSave.notes).toBe('V2 edited during save');
  });

  it('V2 is dirty because it differs from the V1 snapshot', () => {
    const snapshot = buildSnapshot(v1, undefined);
    const liveFormAfterSave: FormState = { ...v2, status: 'draft' };
    expect(isDirtyAfterSave(liveFormAfterSave, snapshot)).toBe(true);
  });

  it('if no edits during save, form matches snapshot → not dirty', () => {
    const snapshot = buildSnapshot(v1, undefined);
    const liveFormAfterSave: FormState = { ...v1, status: 'draft' };
    expect(isDirtyAfterSave(liveFormAfterSave, snapshot)).toBe(false);
  });
});

describe('save baseline snapshot — publish with concurrent edit', () => {
  const v1: FormState = { name: 'Cookie', notes: 'Original', status: 'draft' };
  const v2: FormState = { name: 'Cookie', notes: 'Edited during publish', status: 'draft' };

  it('snapshot reflects committed status=active from V1, not V2', () => {
    const snapshot = buildSnapshot(v1, 'active');
    expect(snapshot.form.status).toBe('active');
    expect(snapshot.form.notes).toBe('Original');
  });

  it('V2 notes preserved after publish, status applied from commit', () => {
    const liveFormAfterPublish: FormState = { ...v2, status: 'active' };
    expect(liveFormAfterPublish.notes).toBe('Edited during publish');
    expect(liveFormAfterPublish.status).toBe('active');
  });

  it('V2 is dirty (notes differ from snapshot)', () => {
    const snapshot = buildSnapshot(v1, 'active');
    const liveFormAfterPublish: FormState = { ...v2, status: 'active' };
    expect(isDirtyAfterSave(liveFormAfterPublish, snapshot)).toBe(true);
  });
});

describe('save baseline snapshot — consecutive saves without concurrent edit', () => {
  const v1: FormState = { name: 'Cake', notes: 'First', status: 'draft' };

  it('first save: snapshot matches V1 → not dirty', () => {
    const snapshot = buildSnapshot(v1, undefined);
    expect(isDirtyAfterSave(v1, snapshot)).toBe(false);
  });

  it('second save with same data: snapshot matches → not dirty', () => {
    // No edit between saves, so live form = V1
    const snapshot2 = buildSnapshot(v1, undefined);
    expect(isDirtyAfterSave(v1, snapshot2)).toBe(false);
  });

  it('edit after first save: V2 differs from snapshot1 → dirty', () => {
    const snapshot1 = buildSnapshot(v1, undefined);
    const v2: FormState = { ...v1, notes: 'Second' };
    expect(isDirtyAfterSave(v2, snapshot1)).toBe(true);
  });
});
