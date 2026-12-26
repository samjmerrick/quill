// Formulas (a database's formula columns): a small expression language, parsed and evaluated here without eval or
// Function, so a formula can only read the row it's on. A formula is text, kept on its column (databases.ts).
//
//   Pages - Read                       fields by name; prop("Pages left") for names with spaces
//   if(Status == "Done", 0, Pages)     numbers, "text", true, false, + - * / %, == != < > <= >=, and or not
//   round(x, 1)  floor  ceil  abs  min(a, b, …)  max(…)
//   concat(a, b, …)  length(x)  lower(x)  upper(x)  contains(text, part)  format(x)  toNumber(x)
//   now()  today()  dateBetween(a, b, "days")  empty(x)
//
// Errors (an unknown field, text where a number is needed) are thrown as FormulaError, with a message to show.

export type FValue = number | string | boolean | Date | null | FValue[];

export class FormulaError extends Error {}

type Node =
  | { t: 'num'; v: number }
  | { t: 'str'; v: string }
  | { t: 'bool'; v: boolean }
  | { t: 'field'; name: string }
  | { t: 'call'; name: string; args: Node[] }
  | { t: 'un'; op: '-' | 'not'; a: Node }
  | { t: 'bin'; op: string; a: Node; b: Node };

// ---------- tokens ----------

export type TokenKind = 'num' | 'str' | 'name' | 'fn' | 'op' | 'punc' | 'word' | 'space' | 'bad';
export interface Token { kind: TokenKind; text: string; at: number; value?: string | number }

const WORDS = new Set(['and', 'or', 'not', 'true', 'false']);
const OPS = ['==', '!=', '<=', '>=', '&&', '||', '<', '>', '=', '+', '-', '*', '/', '%', '!', '−', '×', '÷', '≠', '≤', '≥'];
const SAME: Record<string, string> = { '=': '==', '&&': 'and', '||': 'or', '!': 'not', '−': '-', '×': '*', '÷': '/', '≠': '!=', '≤': '<=', '≥': '>=' };
const isStart = (c: string) => /[\p{L}_]/u.test(c);
const isPart = (c: string) => /[\p{L}\p{N}_]/u.test(c);

/** The formula split into tokens, spaces included, so it can be drawn with its parts coloured. Never throws. */
export function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const at = i;
    if (/\s/.test(c)) { while (i < src.length && /\s/.test(src[i])) i++; out.push({ kind: 'space', text: src.slice(at, i), at }); continue; }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      while (i < src.length && /[0-9]/.test(src[i])) i++;
      if (src[i] === '.') { i++; while (i < src.length && /[0-9]/.test(src[i])) i++; }
      if (/[eE]/.test(src[i] ?? '') && /[0-9+-]/.test(src[i + 1] ?? '')) { i += 2; while (i < src.length && /[0-9]/.test(src[i])) i++; }
      const text = src.slice(at, i);
      out.push({ kind: 'num', text, at, value: Number(text) });
      continue;
    }
    if (c === '"' || c === "'" || c === '“' || c === '‘') {
      const close = c === '“' ? '”' : c === '‘' ? '’' : c;
      let v = '';
      i++;
      let done = false;
      while (i < src.length) {
        const d = src[i];
        if (d === '\\' && i + 1 < src.length) { const e = src[i + 1]; v += e === 'n' ? '\n' : e === 't' ? '\t' : e; i += 2; continue; }
        if (d === close) { i++; done = true; break; }
        v += d; i++;
      }
      out.push({ kind: done ? 'str' : 'bad', text: src.slice(at, i), at, value: v });
      continue;
    }
    if (isStart(c)) {
      while (i < src.length && isPart(src[i])) i++;
      const text = src.slice(at, i);
      let j = i;
      while (j < src.length && /\s/.test(src[j])) j++;
      const kind: TokenKind = WORDS.has(text.toLowerCase()) ? 'word' : src[j] === '(' ? 'fn' : 'name';
      out.push({ kind, text, at, value: kind === 'word' ? text.toLowerCase() : text });
      continue;
    }
    if (c === '(' || c === ')' || c === ',') { i++; out.push({ kind: 'punc', text: c, at }); continue; }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (op) { i += op.length; out.push({ kind: 'op', text: op, at, value: SAME[op] ?? op }); continue; }
    i++;
    out.push({ kind: 'bad', text: c, at });
  }
  return out;
}

// ---------- parsing ----------

const cache = new Map<string, Node | FormulaError>();

/** The formula's tree, kept for next time; throws a FormulaError if it can't be read. */
export function parse(src: string): Node {
  let got = cache.get(src);
  if (!got) {
    try { got = new Parser(src).all(); } catch (e) { got = e instanceof FormulaError ? e : new FormulaError(String(e)); }
    if (cache.size > 500) cache.clear();
    cache.set(src, got);
  }
  if (got instanceof FormulaError) throw got;
  return got;
}

class Parser {
  private toks: Token[];
  private i = 0;
  constructor(src: string) {
    this.toks = tokenize(src).filter((t) => t.kind !== 'space');
    const bad = this.toks.find((t) => t.kind === 'bad');
    if (bad) throw new FormulaError(bad.text.length > 1 ? 'A text in quotes is missing its closing quote' : `Unexpected “${bad.text}”`);
  }
  private peek() { return this.toks[this.i]; }
  private is(v: string) { const t = this.peek(); return !!t && (t.kind === 'op' || t.kind === 'word' || t.kind === 'punc') && (t.value ?? t.text) === v; }
  private take(v: string) { if (this.is(v)) { this.i++; return true; } return false; }
  private need(v: string, what: string) { if (!this.take(v)) throw new FormulaError(this.peek() ? `Expected ${what} before “${this.peek().text}”` : `Expected ${what}`); }

  all(): Node {
    if (!this.toks.length) throw new FormulaError('Empty formula');
    const n = this.or();
    if (this.peek()) throw new FormulaError(`Unexpected “${this.peek().text}”`);
    return n;
  }
  private or(): Node { let a = this.and(); while (this.take('or')) a = { t: 'bin', op: 'or', a, b: this.and() }; return a; }
  private and(): Node { let a = this.not(); while (this.take('and')) a = { t: 'bin', op: 'and', a, b: this.not() }; return a; }
  private not(): Node { return this.take('not') ? { t: 'un', op: 'not', a: this.not() } : this.cmp(); }
  private cmp(): Node {
    const a = this.add();
    for (const op of ['==', '!=', '<=', '>=', '<', '>']) if (this.take(op)) return { t: 'bin', op, a, b: this.add() };
    return a;
  }
  private add(): Node {
    let a = this.mul();
    for (;;) {
      if (this.take('+')) a = { t: 'bin', op: '+', a, b: this.mul() };
      else if (this.take('-')) a = { t: 'bin', op: '-', a, b: this.mul() };
      else return a;
    }
  }
  private mul(): Node {
    let a = this.unary();
    for (;;) {
      const op = ['*', '/', '%'].find((o) => this.take(o));
      if (!op) return a;
      a = { t: 'bin', op, a, b: this.unary() };
    }
  }
  private unary(): Node {
    if (this.take('-')) return { t: 'un', op: '-', a: this.unary() };
    if (this.take('+')) return this.unary();
    return this.primary();
  }
  private primary(): Node {
    const t = this.peek();
    if (!t) throw new FormulaError('The formula ends too soon');
    if (this.take('(')) { const n = this.or(); this.need(')', '“)”'); return n; }
    this.i++;
    if (t.kind === 'num') return { t: 'num', v: t.value as number };
    if (t.kind === 'str') return { t: 'str', v: t.value as string };
    if (t.kind === 'word' && (t.value === 'true' || t.value === 'false')) return { t: 'bool', v: t.value === 'true' };
    if (t.kind === 'name') return { t: 'field', name: t.text };
    if (t.kind === 'fn') {
      this.need('(', '“(”');
      const args: Node[] = [];
      if (!this.take(')')) {
        do args.push(this.or()); while (this.take(','));
        this.need(')', '“)”');
      }
      const name = t.text.toLowerCase();
      if (name === 'prop') {
        if (args.length !== 1 || args[0].t !== 'str') throw new FormulaError('prop() takes a field name in quotes, like prop("Pages left")');
        return { t: 'field', name: args[0].v };
      }
      return { t: 'call', name, args };
    }
    throw new FormulaError(`Unexpected “${t.text}”`);
  }
}

/** The field names a formula reads (for colouring them and following one formula into another). */
export function fieldsOf(src: string): string[] {
  const out: string[] = [];
  const walk = (n: Node) => {
    if (n.t === 'field') out.push(n.name);
    else if (n.t === 'call') n.args.forEach(walk);
    else if (n.t === 'un') walk(n.a);
    else if (n.t === 'bin') { walk(n.a); walk(n.b); }
  };
  try { walk(parse(src)); } catch { /* none */ }
  return out;
}

// ---------- values ----------

const pad = (n: number) => String(n).padStart(2, '0');
/** A date as text: the day, and the time when it isn't midnight. */
export function dateText(d: Date): string {
  const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return d.getHours() || d.getMinutes() ? `${day} ${pad(d.getHours())}:${pad(d.getMinutes())}` : day;
}
/** A number without the float noise (0.1 + 0.2 shows as 0.3). */
export const tidy = (n: number) => (Number.isInteger(n) ? n : Number(n.toPrecision(12)));

export function asText(v: FValue): string {
  if (v === null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return String(tidy(v));
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (v instanceof Date) return dateText(v);
  return v.map(asText).filter(Boolean).join(', ');
}

const isEmpty = (v: FValue) => v === null || v === '' || (Array.isArray(v) && !v.length);

function asNumber(v: FValue, what = 'a number'): number {
  if (v === null || v === '') return 0;
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'string' && v.trim() && !Number.isNaN(Number(v))) return Number(v);
  throw new FormulaError(`Expected ${what}, got ${describe(v)}`);
}
function asDate(v: FValue): Date {
  if (v instanceof Date) return v;
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) {
    const [y, m, d] = v.slice(0, 10).split('-').map(Number);
    const [hh, mm] = (v.slice(11, 16) || '0:0').split(':').map(Number);
    return new Date(y, m - 1, d, hh || 0, mm || 0);
  }
  throw new FormulaError(`Expected a date, got ${describe(v)}`);
}
function describe(v: FValue): string {
  if (v === null) return 'nothing';
  if (typeof v === 'string') return `the text “${v.length > 20 ? `${v.slice(0, 20)}…` : v}”`;
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (v instanceof Date) return 'a date';
  if (Array.isArray(v)) return 'a list';
  return 'a number';
}

function equal(a: FValue, b: FValue): boolean {
  if (isEmpty(a) || isEmpty(b)) return isEmpty(a) && isEmpty(b);
  if (a instanceof Date || b instanceof Date) { try { return asDate(a).getTime() === asDate(b).getTime(); } catch { return false; } }
  if (typeof a === 'number' && typeof b === 'number') return a === b;
  if (typeof a === 'boolean' || typeof b === 'boolean') return a === b;
  return asText(a) === asText(b);
}

function order(a: FValue, b: FValue): number {
  if (a instanceof Date || b instanceof Date) return asDate(a).getTime() - asDate(b).getTime();
  if (typeof a === 'number' || typeof b === 'number' || typeof a === 'boolean' || typeof b === 'boolean') return asNumber(a) - asNumber(b);
  if (a === null || b === null) return a === b ? 0 : a === null ? -1 : 1;
  return asText(a).localeCompare(asText(b), undefined, { numeric: true });
}

const UNITS: Record<string, number> = { minutes: 60_000, hours: 3_600_000, days: 86_400_000, weeks: 7 * 86_400_000 };

function between(a: Date, b: Date, unit: string): number {
  const u = unit.toLowerCase().replace(/s?$/, 's');
  if (u === 'months' || u === 'years' || u === 'quarters') {
    let m = (a.getFullYear() - b.getFullYear()) * 12 + a.getMonth() - b.getMonth();
    // Not a whole month yet: one less (one more going back).
    const rest = a.getDate() !== b.getDate() ? a.getDate() - b.getDate() : a.getHours() * 60 + a.getMinutes() - (b.getHours() * 60 + b.getMinutes());
    if (m > 0 && rest < 0) m--; else if (m < 0 && rest > 0) m++;
    return Math.trunc(u === 'months' ? m : u === 'quarters' ? m / 3 : m / 12);
  }
  const ms = UNITS[u];
  if (!ms) throw new FormulaError(`dateBetween() can count "years", "quarters", "months", "weeks", "days", "hours" or "minutes", not "${unit}"`);
  return Math.trunc((a.getTime() - b.getTime()) / ms);
}

export interface Env {
  /** A field's value by name; throws a FormulaError when there's no field called that. */
  field: (name: string) => FValue;
  now?: () => Date;
}

const arity = (name: string, args: Node[], min: number, max = min) => {
  if (args.length < min || args.length > max) {
    const want = min === max ? `${min}` : max === Infinity ? `at least ${min}` : `${min} or ${max}`;
    throw new FormulaError(`${name}() takes ${want} value${want === '1' ? '' : 's'}`);
  }
};

const FNS = ['if', 'round', 'floor', 'ceil', 'abs', 'min', 'max', 'concat', 'length', 'lower', 'upper', 'contains', 'format', 'tonumber', 'now', 'today', 'datebetween', 'empty'];
/** The functions a formula can use, for the list under the formula. */
export const FUNCTIONS = ['if()', 'round()', 'floor()', 'ceil()', 'abs()', 'min()', 'max()', 'concat()', 'length()', 'lower()', 'upper()', 'contains()', 'empty()', 'now()', 'dateBetween()', 'prop()'];

function call(name: string, args: Node[], env: Env): FValue {
  const ev = (n: Node) => run(n, env);
  const nums = () => args.map(ev).flat(Infinity as 1).filter((v) => !isEmpty(v as FValue)).map((v) => asNumber(v as FValue));
  switch (name) {
    case 'if': arity('if', args, 3); return truthy(ev(args[0])) ? ev(args[1]) : ev(args[2]);
    case 'round': {
      arity('round', args, 1, 2);
      const p = args[1] ? asNumber(ev(args[1])) : 0;
      const f = 10 ** Math.round(p);
      return Math.round(asNumber(ev(args[0])) * f) / f;
    }
    case 'floor': arity('floor', args, 1); return Math.floor(asNumber(ev(args[0])));
    case 'ceil': arity('ceil', args, 1); return Math.ceil(asNumber(ev(args[0])));
    case 'abs': arity('abs', args, 1); return Math.abs(asNumber(ev(args[0])));
    case 'min': case 'max': {
      arity(name, args, 1, Infinity);
      const n = nums();
      return n.length ? (name === 'min' ? Math.min(...n) : Math.max(...n)) : null;
    }
    case 'concat': return args.map((a) => asText(ev(a))).join('');
    case 'length': { arity('length', args, 1); const v = ev(args[0]); return Array.isArray(v) ? v.length : asText(v).length; }
    case 'lower': arity('lower', args, 1); return asText(ev(args[0])).toLowerCase();
    case 'upper': arity('upper', args, 1); return asText(ev(args[0])).toUpperCase();
    case 'contains': {
      arity('contains', args, 2);
      const [hay, needle] = [ev(args[0]), asText(ev(args[1])).toLowerCase()];
      return Array.isArray(hay) ? hay.some((x) => asText(x).toLowerCase() === needle) || asText(hay).toLowerCase().includes(needle) : asText(hay).toLowerCase().includes(needle);
    }
    case 'format': arity('format', args, 1); return asText(ev(args[0]));
    case 'tonumber': arity('toNumber', args, 1); { const v = ev(args[0]); return v instanceof Date ? v.getTime() : isEmpty(v) ? null : asNumber(v); }
    case 'now': arity('now', args, 0); return env.now?.() ?? new Date();
    case 'today': { arity('today', args, 0); const d = env.now?.() ?? new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
    case 'datebetween': {
      arity('dateBetween', args, 3);
      const [a, b] = [ev(args[0]), ev(args[1])];
      if (isEmpty(a) || isEmpty(b)) return null;
      return between(asDate(a), asDate(b), asText(ev(args[2])));
    }
    case 'empty': arity('empty', args, 1); return isEmpty(ev(args[0]));
  }
  throw new FormulaError(`There's no function called ${name}()`);
}

const truthy = (v: FValue) => (typeof v === 'boolean' ? v : typeof v === 'number' ? v !== 0 : !isEmpty(v));

function run(n: Node, env: Env): FValue {
  switch (n.t) {
    case 'num': return n.v;
    case 'str': return n.v;
    case 'bool': return n.v;
    case 'field': return env.field(n.name);
    case 'call': return call(n.name, n.args, env);
    case 'un': return n.op === 'not' ? !truthy(run(n.a, env)) : -asNumber(run(n.a, env));
    case 'bin': {
      if (n.op === 'and') return truthy(run(n.a, env)) && truthy(run(n.b, env));
      if (n.op === 'or') return truthy(run(n.a, env)) || truthy(run(n.b, env));
      const a = run(n.a, env);
      const b = run(n.b, env);
      switch (n.op) {
        case '==': return equal(a, b);
        case '!=': return !equal(a, b);
        case '<': return order(a, b) < 0;
        case '>': return order(a, b) > 0;
        case '<=': return order(a, b) <= 0;
        case '>=': return order(a, b) >= 0;
        case '+':
          if (typeof a === 'string' || typeof b === 'string' || Array.isArray(a) || Array.isArray(b)) return asText(a) + asText(b);
          return asNumber(a) + asNumber(b);
        case '-': return asNumber(a) - asNumber(b);
        case '*': return asNumber(a) * asNumber(b);
        case '/': case '%': {
          const d = asNumber(b);
          if (d === 0) throw new FormulaError('Division by zero');
          return n.op === '/' ? asNumber(a) / d : asNumber(a) % d;
        }
      }
    }
  }
  throw new FormulaError('Unreadable formula');
}

/** Evaluates a formula. Throws a FormulaError when it can't. */
export function evaluate(src: string, env: Env): FValue {
  const v = run(parse(src), env);
  if (typeof v === 'number' && !Number.isFinite(v)) throw new FormulaError('The result is not a number');
  return v;
}

/** Whether a name is one of the functions (for colouring). */
export const isFunction = (name: string) => FNS.includes(name.toLowerCase()) || name.toLowerCase() === 'prop';
