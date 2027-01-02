/**
 * Shared dynamic match-form engine: conditional logic + dependent options.
 *
 * Reused by BOTH the Creator Match form and the Admin Match field definitions.
 * Pure functions (no IO) so they can be unit-tested and shared conceptually with
 * the app-side renderer (same rule definitions → same visibility/validation).
 */

export type ConditionOperator =
  | 'equals' | 'not_equals' | 'contains' | 'not_contains'
  | 'is_empty' | 'is_not_empty' | 'includes_any' | 'includes_all';

export interface LeafCondition {
  field: string;
  operator: ConditionOperator;
  value?: string | number | boolean | string[];
}

export interface ConditionExprNode {
  op: 'AND' | 'OR';
  conditions: (ConditionExprNode | LeafCondition)[];
}

export type RuleActionType = 'show' | 'hide' | 'require' | 'optional' | 'enable' | 'disable';

export interface RuleAction {
  type: RuleActionType;
  targets: string[];
}

export interface ConditionalRule {
  id?: string;
  name?: string;
  enabled?: boolean;
  when: ConditionExprNode;
  actions: RuleAction[];
}

export interface FieldDependency {
  sourceField: string;
  whenValue: string | string[];
  targetField: string;
  allowed: string[];
}

export interface FieldDefLike {
  key: string;
  required?: boolean;
  enabled?: boolean;
}

function isLeaf(node: ConditionExprNode | LeafCondition): node is LeafCondition {
  return typeof (node as LeafCondition).operator === 'string';
}

function isEmptyValue(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Array.isArray(value)) return value.length === 0;
  return false;
}

/** Evaluates a single leaf condition against the current form values. */
export function evaluateLeaf(cond: LeafCondition, values: Record<string, unknown>): boolean {
  const actual = values[cond.field];
  const expected = cond.value;
  switch (cond.operator) {
    case 'is_empty':
      return isEmptyValue(actual);
    case 'is_not_empty':
      return !isEmptyValue(actual);
    case 'equals':
      return String(actual ?? '') === String(expected ?? '');
    case 'not_equals':
      return String(actual ?? '') !== String(expected ?? '');
    case 'contains': {
      if (Array.isArray(actual)) return actual.map(String).includes(String(expected ?? ''));
      return String(actual ?? '').toLowerCase().includes(String(expected ?? '').toLowerCase());
    }
    case 'not_contains': {
      if (Array.isArray(actual)) return !actual.map(String).includes(String(expected ?? ''));
      return !String(actual ?? '').toLowerCase().includes(String(expected ?? '').toLowerCase());
    }
    case 'includes_any': {
      const actualArr = Array.isArray(actual) ? actual.map(String) : [String(actual ?? '')];
      const expArr = Array.isArray(expected) ? expected.map(String) : [String(expected ?? '')];
      return expArr.some((v) => actualArr.includes(v));
    }
    case 'includes_all': {
      const actualArr = Array.isArray(actual) ? actual.map(String) : [String(actual ?? '')];
      const expArr = Array.isArray(expected) ? expected.map(String) : [String(expected ?? '')];
      return expArr.length > 0 && expArr.every((v) => actualArr.includes(v));
    }
    default:
      return false;
  }
}

/** Recursively evaluates a nested AND/OR condition tree. */
export function evaluateExpression(expr: ConditionExprNode | LeafCondition, values: Record<string, unknown>): boolean {
  if (isLeaf(expr)) return evaluateLeaf(expr, values);
  const results = expr.conditions.map((c) => evaluateExpression(c, values));
  return expr.op === 'AND' ? results.every(Boolean) : results.some(Boolean);
}

export interface ResolvedFieldState {
  visible: boolean;
  required: boolean;
  enabled: boolean;
}

/**
 * Computes the effective state (visible / required / enabled) of every form field
 * by applying all enabled conditional rules in order. Hidden takes precedence over
 * shown when conflicting rules exist (hide wins) and a hidden field is not required.
 */
export function resolveFieldStates(
  fields: FieldDefLike[],
  rules: ConditionalRule[] | undefined,
  values: Record<string, unknown>,
): Record<string, ResolvedFieldState> {
  const state: Record<string, ResolvedFieldState> = {};
  for (const f of fields) {
    state[f.key] = { visible: f.enabled !== false, required: f.required === true, enabled: f.enabled !== false };
  }
  for (const rule of rules ?? []) {
    if (rule.enabled === false) continue;
    if (!evaluateExpression(rule.when, values)) continue;
    for (const action of rule.actions) {
      for (const target of action.targets) {
        const s = state[target];
        if (!s) continue;
        switch (action.type) {
          case 'show': s.visible = true; break;
          case 'hide': s.visible = false; break;
          case 'require': s.required = true; break;
          case 'optional': s.required = false; break;
          case 'enable': s.enabled = true; break;
          case 'disable': s.enabled = false; break;
        }
      }
    }
  }
  // A hidden field can never remain required.
  for (const key of Object.keys(state)) {
    if (!state[key]!.visible) state[key]!.required = false;
  }
  return state;
}

/**
 * Validates a submitted (field key → value) map against the resolved states.
 * Hidden / disabled fields are skipped entirely — so a hidden required field does
 * not block submission, and hidden values are not validated.
 */
export function validateResolvedValues(
  fields: FieldDefLike[],
  rules: ConditionalRule[] | undefined,
  values: Record<string, unknown>,
): { errors: { field: string; message: string }[]; cleaned: Record<string, unknown> } {
  const states = resolveFieldStates(fields, rules, values);
  const errors: { field: string; message: string }[] = [];
  const cleaned: Record<string, unknown> = {};
  for (const f of fields) {
    const s = states[f.key];
    if (!s || !s.visible || !s.enabled) continue; // skip hidden/disabled
    const v = values[f.key];
    if (s.required && isEmptyValue(v)) {
      errors.push({ field: f.key, message: `"${f.key}" is required.` });
      continue;
    }
    if (v !== undefined) cleaned[f.key] = v;
  }
  return { errors, cleaned };
}

/** Filters a target field's options based on dependent selections in the source field. */
export function filterDependentOptions(
  targetField: string,
  allOptions: string[],
  dependencies: FieldDependency[] | undefined,
  values: Record<string, unknown>,
): string[] {
  const applicable = (dependencies ?? []).filter((d) => d.targetField === targetField);
  if (applicable.length === 0) return allOptions;
  const allowed = new Set<string>();
  for (const dep of applicable) {
    const src = values[dep.sourceField];
    const srcArr = Array.isArray(src) ? src.map(String) : [String(src ?? '')];
    const whenArr = Array.isArray(dep.whenValue) ? dep.whenValue.map(String) : [String(dep.whenValue)];
    if (whenArr.some((w) => srcArr.includes(w))) {
      for (const a of dep.allowed) allowed.add(a);
    }
  }
  return allowed.size > 0 ? allOptions.filter((o) => allowed.has(o)) : allOptions;
}

/** Detects simple circular/self-referential rules (field depends on itself) or unknown targets. */
export function findRuleProblems(
  fields: FieldDefLike[],
  rules: ConditionalRule[] | undefined,
  dependencies: FieldDependency[] | undefined,
): string[] {
  const keys = new Set(fields.map((f) => f.key));
  const problems: string[] = [];
  for (const [i, rule] of (rules ?? []).entries()) {
    const deps = new Set<string>();
    const collect = (node: ConditionExprNode | LeafCondition) => {
      if (isLeaf(node)) deps.add(node.field);
      else node.conditions.forEach(collect);
    };
    collect(rule.when);
    for (const d of deps) {
      if (!keys.has(d)) problems.push(`Rule ${i + 1}: condition references unknown field "${d}".`);
    }
    for (const a of rule.actions) {
      for (const t of a.targets) {
        if (!keys.has(t)) problems.push(`Rule ${i + 1}: action targets unknown field "${t}".`);
        if (deps.has(t) && a.type !== 'show') problems.push(`Rule ${i + 1}: self-dependent rule on "${t}".`);
      }
    }
  }
  for (const dep of dependencies ?? []) {
    if (!keys.has(dep.sourceField)) problems.push(`Dependency references unknown source "${dep.sourceField}".`);
    if (!keys.has(dep.targetField)) problems.push(`Dependency references unknown target "${dep.targetField}".`);
    if (dep.sourceField === dep.targetField) problems.push(`Dependency field "${dep.targetField}" cannot depend on itself.`);
  }
  return problems;
}