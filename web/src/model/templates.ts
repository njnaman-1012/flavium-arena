// The sports the app knows, from the same file as the Android app.
import catalogue from '../../../app/src/main/assets/sport_templates.json';
import type { RuleSet } from './rules';

interface Field {
  key: string;
  label: string;
  type: string;
  showIfKey?: string;
  showIfValues?: string[];
}

const FIELDS = new Map<string, Field[]>(catalogue.templates.map((t) => [t.key, t.fields]));

/** A question with a condition is shown only while the question it depends on is shown too. */
function isShown(field: Field, rules: RuleSet, fields: Field[]): boolean {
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

/** The rules of a category in words, or null when its sport has no such list. */
export function rulesInWords(templateKey: string, rules: RuleSet): string[] | null {
  const fields = FIELDS.get(templateKey);
  if (!fields || rules.isEmpty()) {
    return null;
  }
  return fields.filter((f) => f.key !== 'engine' && isShown(f, rules, fields) && rules.get(f.key))
    .map((f) => `${f.label}: ${rules.get(f.key)}`);
}
