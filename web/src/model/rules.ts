/** The rules of one category, kept as text: one "name=value" on each line. */
export class RuleSet {
  private readonly values = new Map<string, string>();

  constructor(text = '') {
    for (const line of text.split('\n')) {
      const equals = line.indexOf('=');
      if (equals > 0) {
        this.values.set(line.slice(0, equals).trim(), line.slice(equals + 1).trim());
      }
    }
  }

  isEmpty(): boolean {
    return this.values.size === 0;
  }

  has(name: string): boolean {
    return this.values.has(name);
  }

  get(name: string, otherwise = ''): string {
    return this.values.get(name) || otherwise;
  }

  int(name: string, otherwise: number): number {
    const value = this.values.get(name) ?? '';
    return /^[+-]?\d+$/.test(value) ? Number(value) : otherwise;
  }

  isYes(name: string): boolean {
    return this.values.get(name) === 'yes';
  }

  put(name: string, value: string): void {
    // A value must stay on one line, or it would break the text form.
    this.values.set(name, value.replaceAll('\n', ' ').trim());
  }

  /** A copy with these values changed or added. */
  with(values: Iterable<readonly [string, string]>): RuleSet {
    const copy = new RuleSet(this.toText());
    for (const [name, value] of values) {
      copy.put(name, value);
    }
    return copy;
  }

  entries(): [string, string][] {
    return [...this.values];
  }

  toText(): string {
    return this.entries().map(([name, value]) => `${name}=${value}`).join('\n');
  }

  /** One person; everything else is a team of some size. */
  isIndividual(): boolean {
    return ['individual', 'singles'].includes(this.get('participation', 'Team').toLowerCase());
  }

  isKnockout(): boolean {
    return this.get('format', 'League').toLowerCase().includes('knockout');
  }
}
