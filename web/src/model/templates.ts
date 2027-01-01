// The sports the app knows, from the same file as the Android app.
import catalogue from '../../../app/src/main/assets/sport_templates.json';
import { RuleSet } from './rules';
import type { Engine } from './types';

/** One question on the category form: model/RuleField.java. */
export interface Field {
  key: string;
  label: string;
  /** number, choice, toggle, text; "fixed" is saved with the rules but never shown. */
  type: string;
  default: string;
  hint?: string;
  min?: number;
  max?: number;
  options?: string[];
  showIfKey?: string;
  showIfValues?: string[];
}

export interface Preset {
  name: string;
  values: Record<string, string>;
}

export interface Template {
  key: string;
  name: string;
  description: string;
  engine: string;
  source: string;
  fields: Field[];
  presets: Preset[];
  defaults: () => RuleSet;
}

/** Every sport has these two questions as well: data/TemplateStore.java. */
const LIMITS: Field[] = [
  { key: 'teams_per_branch', label: 'Teams one branch may enter per year', type: 'number',
    default: '1', min: 1, max: 10,
    hint: 'Team events only. With more than 1, extra teams need a label such as Team B.' },
  { key: 'max_entries', label: 'Most entries accepted (0 = no limit)', type: 'number', default: '0',
    min: 0, max: 500, hint: 'Rejected registrations do not count.' },
];

export const TEMPLATES: Template[] = (catalogue.templates as Omit<Template, 'defaults'>[]).map((t) => {
  const fields = [...t.fields.map((f) => ({ ...f, default: f.default ?? '' })),
    ...LIMITS.filter((limit) => !t.fields.some((f) => f.key === limit.key))];
  return {
    ...t, fields, presets: t.presets ?? [],
    defaults: () => new RuleSet().with(fields.map((f) => [f.key, f.default])),
  };
});

const BY_KEY = new Map(TEMPLATES.map((t) => [t.key, t]));

/** A sport whose template is not known is treated as a custom one. */
export const templateOf = (key: string): Template => BY_KEY.get(key) ?? BY_KEY.get('custom')!;

/** A question with a condition is shown only while the question it depends on is shown too. */
export function isShown(field: Field, rules: RuleSet, fields: Field[]): boolean {
  if (field.type === 'fixed') {
    return false;
  }
  if (!field.showIfKey) {
    return true;
  }
  if (!field.showIfValues?.includes(rules.get(field.showIfKey))) {
    return false;
  }
  const other = fields.find((f) => f.key === field.showIfKey);
  return !other || other.type === 'fixed' || isShown(other, rules, fields);
}

function problemWith(field: Field, value: string): string | null {
  switch (field.type) {
    case 'number':
      if (!/^[+-]?\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
        return `"${field.label}" must be a whole number.`;
      }
      return Number(value) < (field.min ?? 0) || Number(value) > (field.max ?? Infinity)
        ? `"${field.label}" must be between ${field.min ?? 0} and ${field.max ?? 2147483647}.` : null;
    case 'choice':
      return field.options?.includes(value) ? null : `Choose one of the options for "${field.label}".`;
    case 'toggle':
      return value === 'yes' || value === 'no' ? null : `"${field.label}" must be switched on or off.`;
    default:
      return null;
  }
}

/** The first answer that is not possible, in words. Questions that are not shown do not count. */
export function problemWithRules(template: Template, rules: RuleSet): string | null {
  for (const field of template.fields) {
    const problem = isShown(field, rules, template.fields) ? problemWith(field, rules.get(field.key)) : null;
    if (problem) {
      return problem;
    }
  }
  return null;
}

const ENGINES = ['SCORE', 'SETS', 'CRICKET', 'RESULT', 'TIMED', 'MEASURED'];

/** How a category with these rules is scored. */
export function engineFor(template: Template, rules: RuleSet): Engine {
  const kind = rules.get('event_kind');
  if (template.engine === 'TIMED' && kind) {
    return kind === 'Throw' ? 'MEASURED' : 'TIMED';
  }
  const chosen = rules.get('engine', template.engine);
  return ENGINES.includes(chosen) ? chosen as Engine : 'SCORE';
}

/** The rules of a category in words, or null when its sport has no such list. */
export function rulesInWords(templateKey: string, rules: RuleSet): string[] | null {
  const fields = BY_KEY.get(templateKey)?.fields;
  if (!fields || rules.isEmpty()) {
    return null;
  }
  return fields.filter((f) => f.key !== 'engine' && isShown(f, rules, fields) && rules.get(f.key))
    .map((f) => `${f.label}: ${rules.get(f.key)}`);
}
