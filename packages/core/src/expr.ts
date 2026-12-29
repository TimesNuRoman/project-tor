/**
 * Мини-вычислитель формул: числа, + - * / % ^, скобки, переменные и функции.
 * Переменные: w, h, x, y, r (радиус), a (угол), o (прозрачность), fs (кегль).
 * Функции: min, max, abs, round, floor, ceil, sqrt, sin, cos, pi.
 */
export interface ExprVars {
  [key: string]: number;
}

type Tok =
  | { t: 'num'; v: number }
  | { t: 'op'; v: string }
  | { t: 'name'; v: string }
  | { t: 'lp' }
  | { t: 'rp' }
  | { t: 'comma' };

/** Считает выражение; бросает исключение при ошибке, NaN/∞ не прячет. */
function compute(expr: string, vars: ExprVars): number {
  const tokens = tokenize(expr);
  let pos = 0;

  const peek = (): Tok | undefined => tokens[pos];
  const eat = () => tokens[pos++];

  function parseExpr(): number {
    let left = parseTerm();
    while (peek() && peek()!.t === 'op' && ((peek() as { v: string }).v === '+' || (peek() as { v: string }).v === '-')) {
      const op = eat() as { t: 'op'; v: string };
      const right = parseTerm();
      left = op.v === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number {
    let left = parsePower();
    while (peek() && peek()!.t === 'op' && ((peek() as { v: string }).v === '*' || (peek() as { v: string }).v === '/' || (peek() as { v: string }).v === '%')) {
      const op = eat() as { t: 'op'; v: string };
      const right = parsePower();
      if (op.v === '*') left *= right;
      else if (op.v === '/') left = right === 0 ? NaN : left / right;
      else left = right === 0 ? NaN : left % right;
    }
    return left;
  }

  function parsePower(): number {
    const base = parseUnary();
    if (peek() && peek()!.t === 'op' && (peek() as { v: string }).v === '^') {
      eat();
      const exp = parsePower();
      return Math.pow(base, exp);
    }
    return base;
  }

  function parseUnary(): number {
    if (peek() && peek()!.t === 'op' && ((peek() as { v: string }).v === '-' || (peek() as { v: string }).v === '+')) {
      const op = eat() as { t: 'op'; v: string };
      const v = parseUnary();
      return op.v === '-' ? -v : v;
    }
    return parseAtom();
  }

  function parseAtom(): number {
    const tok = eat();
    if (!tok) throw new Error('пустая формула');
    if (tok.t === 'num') return tok.v;
    if (tok.t === 'lp') {
      const v = parseExpr();
      if (peek() && peek()!.t === 'rp') eat();
      return v;
    }
    if (tok.t === 'name') {
      if (peek() && peek()!.t === 'lp') {
        eat();
        const args: number[] = [];
        while (peek() && peek()!.t !== 'rp') {
          args.push(parseExpr());
          if (peek() && peek()!.t === 'comma') eat();
        }
        if (peek() && peek()!.t === 'rp') eat();
        return callFn(tok.v, args);
      }
      const val = vars[tok.v];
      if (val === undefined) throw new Error('неизвестная переменная: ' + tok.v);
      return val;
    }
    throw new Error('некорректная формула');
  }

  return parseExpr();
}

export function evalExpr(expr: string, vars: ExprVars = {}): number {
  try {
    const v = compute(expr, vars);
    return Number.isFinite(v) ? v : 0;
  } catch {
    return 0;
  }
}

/** Строгий вариант: null, если формула некорректна, делит на ноль или даёт не число. */
export function evalExprStrict(expr: string, vars: ExprVars = {}): number | null {
  try {
    const v = compute(expr, vars);
    return Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

function callFn(name: string, args: number[]): number {
  const a = args[0] ?? 0;
  switch (name.toLowerCase()) {
    case 'min':
      return Math.min(...args);
    case 'max':
      return Math.max(...args);
    case 'abs':
      return Math.abs(a);
    case 'round':
      return Math.round(a);
    case 'floor':
      return Math.floor(a);
    case 'ceil':
      return Math.ceil(a);
    case 'sqrt':
      return Math.sqrt(a);
    case 'sin':
      return Math.sin((a * Math.PI) / 180);
    case 'cos':
      return Math.cos((a * Math.PI) / 180);
    case 'tan':
      return Math.tan((a * Math.PI) / 180);
    case 'pi':
      return Math.PI;
    default:
      throw new Error('неизвестная функция: ' + name);
  }
}

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      let j = i;
      while (j < src.length && /[0-9.]/.test(src[j])) j++;
      out.push({ t: 'num', v: Number(src.slice(i, j)) });
      i = j;
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let j = i;
      while (j < src.length && /[a-zA-Z0-9_]/.test(src[j])) j++;
      out.push({ t: 'name', v: src.slice(i, j) });
      i = j;
      continue;
    }
    if ('+-*/%^'.includes(ch)) {
      out.push({ t: 'op', v: ch });
      i++;
      continue;
    }
    if (ch === '(') {
      out.push({ t: 'lp' });
      i++;
      continue;
    }
    if (ch === ')') {
      out.push({ t: 'rp' });
      i++;
      continue;
    }
    if (ch === ',') {
      out.push({ t: 'comma' });
      i++;
      continue;
    }
    throw new Error('недопустимый символ: ' + ch);
  }
  return out;
}
