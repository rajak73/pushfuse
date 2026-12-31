/**
 * A small evaluator for GitHub Actions expressions.
 *
 * We read workflows without running them, so many values (secrets, step outputs, labels) are not known.
 * Those evaluate to UNKNOWN, which spreads through the expression the way NULL does in SQL.
 * Callers treat an UNKNOWN condition as "this may run", so estimates err on the expensive side.
 */
export const UNKNOWN = Symbol('unknown');
/** Whoever pushes. We know that it is a person and not a bot, but not which one. */
export const YOU = '(you)';
/** A list or a map, which only fromJSON() can make. */
export class Json {
  readonly value: object;
  constructor(value: object) {
    this.value = value;
  }
}
export type Value = string | number | boolean | null | Json | typeof UNKNOWN;
export type Context = Record<string, Value>;

type Token = { t: 'str' | 'num' | 'id' | 'op'; v: string };

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  const re = /\s*(?:'((?:[^']|'')*)'|(-?\d+(?:\.\d+)?)(?![\w.])|([A-Za-z_][\w-]*(?:\.(?:[A-Za-z_][\w-]*|\*)|\[(?:'[^']*'|\d+)\])*)|(&&|\|\||[=!<>]=|[!<>(),]))/y;
  let end = 0;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    end = re.lastIndex;
    if (m[1] !== undefined) out.push({ t: 'str', v: m[1].replaceAll("''", "'") });
    else if (m[2] !== undefined) out.push({ t: 'num', v: m[2] });
    else if (m[3] !== undefined) out.push({ t: 'id', v: m[3].replace(/\['([^']*)'\]/g, '.$1') });
    else out.push({ t: 'op', v: m[4]! });
  }
  if (src.slice(end).trim()) throw new SyntaxError(`cannot read expression: ${src}`);
  return out;
}

export const truthy = (v: Value): boolean | typeof UNKNOWN =>
  v === UNKNOWN ? UNKNOWN : !(v === null || v === false || v === '' || v === 0);

const toNumber = (v: Exclude<Value, typeof UNKNOWN>): number =>
  v === null || v === '' ? 0 : typeof v === 'number' ? v : v instanceof Json ? NaN : Number(v);

function looseEqual(a: Value, b: Value): Value {
  if (a === UNKNOWN || b === UNKNOWN) return UNKNOWN;
  if (typeof a === 'string' && typeof b === 'string') {
    const other = a === YOU ? b : b === YOU ? a : undefined;
    if (other && other !== YOU && !/bot\]?$/i.test(other)) return UNKNOWN;
    return a.toLowerCase() === b.toLowerCase();
  }
  if (a === null && b === null) return true;
  if (a instanceof Json || b instanceof Json) return a === b;
  return typeof a === typeof b ? a === b : toNumber(a) === toNumber(b);
}

class Parser {
  private i = 0;
  private readonly tokens: Token[];
  private readonly ctx: Context;
  private readonly guess: boolean;
  constructor(tokens: Token[], ctx: Context, guess: boolean) {
    this.tokens = tokens;
    this.ctx = ctx;
    this.guess = guess;
  }

  parse(): Value {
    const v = this.or();
    if (this.i < this.tokens.length) throw new SyntaxError('unexpected token');
    return v;
  }
  private take(op: string): boolean {
    const tok = this.tokens[this.i];
    if (tok?.t === 'op' && tok.v === op) {
      this.i++;
      return true;
    }
    return false;
  }
  private or(): Value {
    let a = this.and();
    while (this.take('||')) {
      const b = this.and();
      const t = truthy(a);
      // `unknown || 'x'` is how workflows write defaults, so 'x' is the best guess.
      a = t === true ? a : t === false ? b : this.guess && truthy(b) === true ? b : UNKNOWN;
    }
    return a;
  }
  private and(): Value {
    let a = this.compare();
    while (this.take('&&')) {
      const b = this.compare();
      const t = truthy(a);
      a = t === false ? a : t === true ? b : truthy(b) === false ? b : UNKNOWN;
    }
    return a;
  }
  private compare(): Value {
    const a = this.unary();
    for (const op of ['==', '!=', '<=', '>=', '<', '>']) {
      if (!this.take(op)) continue;
      const b = this.unary();
      if (op === '==') return looseEqual(a, b);
      if (op === '!=') {
        const eq = looseEqual(a, b);
        return eq === UNKNOWN ? UNKNOWN : !eq;
      }
      if (a === UNKNOWN || b === UNKNOWN) return UNKNOWN;
      const [x, y] = [toNumber(a), toNumber(b)];
      return op === '<' ? x < y : op === '>' ? x > y : op === '<=' ? x <= y : x >= y;
    }
    return a;
  }
  private unary(): Value {
    if (this.take('!')) {
      const t = truthy(this.unary());
      return t === UNKNOWN ? UNKNOWN : !t;
    }
    if (this.take('(')) {
      const v = this.or();
      if (!this.take(')')) throw new SyntaxError('missing )');
      return v;
    }
    const tok = this.tokens[this.i++];
    if (!tok || tok.t === 'op') throw new SyntaxError('unexpected end');
    if (tok.t === 'str') return tok.v;
    if (tok.t === 'num') return Number(tok.v);
    if (this.take('(')) {
      const args: Value[] = [];
      if (!this.take(')')) {
        do args.push(this.or());
        while (this.take(','));
        if (!this.take(')')) throw new SyntaxError('missing )');
      }
      return this.call(tok.v.toLowerCase(), args);
    }
    const name = tok.v.toLowerCase();
    if (name === 'true') return true;
    if (name === 'false') return false;
    if (name === 'null') return null;
    return name in this.ctx ? this.ctx[name]! : UNKNOWN;
  }
  private call(name: string, args: Value[]): Value {
    // Assume the steps and jobs before this one went well.
    if (name === 'always' || name === 'success') return true;
    if (name === 'failure' || name === 'cancelled') return false;
    if (args.includes(UNKNOWN)) return UNKNOWN;
    const [list] = args;
    if (name === 'fromjson') return parseJson(list);
    if (list instanceof Json) {
      const items = Object.values(list.value).map((v): Value => (v !== null && typeof v === 'object' ? new Json(v) : (v as Value)));
      if (name === 'contains') {
        const hits = items.map((v) => looseEqual(v, args[1] ?? null));
        return hits.includes(true) || (hits.includes(UNKNOWN) ? UNKNOWN : false);
      }
      if (name === 'join') return items.map((v) => String(v ?? '')).join(args[1] === undefined ? ',' : String(args[1]));
      return UNKNOWN;
    }
    if (args.some((a) => a instanceof Json)) return UNKNOWN;
    if (name === 'join') return String(list ?? '');
    const s = args.map((a) => String(a ?? '').toLowerCase());
    if (name === 'contains') return args[1] === YOU ? UNKNOWN : s[0]!.includes(s[1]!);
    if (name === 'startswith') return s[0]!.startsWith(s[1]!);
    if (name === 'endswith') return s[0]!.endsWith(s[1]!);
    if (name === 'format') return String(args[0]).replace(/\{(\d+)\}/g, (_, n) => String(args[Number(n) + 1] ?? ''));
    return UNKNOWN;
  }
}

function parseJson(text: Value | undefined): Value {
  if (typeof text !== 'string') return text ?? null;
  const value = JSON.parse(text) as unknown;
  return value !== null && typeof value === 'object' ? new Json(value) : (value as Value);
}

/**
 * Evaluate the inside of a `${{ }}`. Anything we cannot parse is UNKNOWN.
 * With `guess` off, a default behind an unknown value stays unknown.
 */
export function evaluate(src: string, ctx: Context, guess = true): Value {
  try {
    return new Parser(tokenize(src), ctx, guess).parse();
  } catch {
    return UNKNOWN;
  }
}

/** Evaluate a YAML scalar that may be, or may contain, `${{ }}`. */
export function resolve(raw: unknown, ctx: Context, guess = true): Value {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') return typeof raw === 'number' || typeof raw === 'boolean' ? raw : UNKNOWN;
  const whole = /^\s*\$\{\{((?:(?!\}\}).)*)\}\}\s*$/s.exec(raw);
  if (whole) return evaluate(whole[1]!, ctx, guess);
  let unknown = false;
  const text = raw.replace(/\$\{\{(.*?)\}\}/gs, (_, inner: string) => {
    const v = evaluate(inner, ctx, guess);
    if (v === UNKNOWN) unknown = true;
    return String(v === UNKNOWN ? '' : (v ?? ''));
  });
  return unknown ? UNKNOWN : text;
}

/** Evaluate a job's `if:`, where the `${{ }}` is optional. */
export function condition(raw: unknown, ctx: Context): boolean | typeof UNKNOWN {
  if (raw === undefined || raw === null) return true;
  if (typeof raw !== 'string') return truthy(resolve(raw, ctx));
  return truthy(raw.includes('${{') ? resolve(raw, ctx) : evaluate(raw, ctx));
}
