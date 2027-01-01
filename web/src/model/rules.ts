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
}
