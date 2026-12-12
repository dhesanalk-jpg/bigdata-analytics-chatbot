// Safe arithmetic evaluator used by the `calculate` function tool to validate numbers in answers.
// Recursive-descent parser: no eval(), only numbers, + - * / % ^, parentheses, and whitelisted functions.

const FUNCS = {
  sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, ceil: Math.ceil, floor: Math.floor, round: Math.round,
  exp: Math.exp, ln: Math.log, log: Math.log10, log10: Math.log10, log2: Math.log2,
  sin: Math.sin, cos: Math.cos, tan: Math.tan, min: Math.min, max: Math.max, pow: Math.pow,
};
const CONSTS = { pi: Math.PI, e: Math.E };
// Storage units (binary, as used in HDFS sizing): "128 MB" -> 128 * 2^20 bytes when written with a unit.
const UNITS = { b: 1, kb: 2 ** 10, mb: 2 ** 20, gb: 2 ** 30, tb: 2 ** 40, pb: 2 ** 50 };

function tokenize(src) {
  // Allow thousands separators like 1,000,000 unless commas are separating function arguments.
  const s = /[a-z]\s*\(/i.test(src) ? src : src.replace(/(\d),(?=\d{3}(?!\d))/g, "$1");
  const re = /\s*(?:(\d+(?:\.\d+)?(?:e[+-]?\d+)?|\.\d+)|([a-z_][a-z0-9_]*)|(\*\*|[-+*/%^(),]))\s*/giy;
  const tokens = [];
  let pos = 0;
  while (pos < s.length) {
    re.lastIndex = pos;
    const m = re.exec(s);
    if (!m || re.lastIndex === pos) throw new Error(`Unexpected character near "${s.slice(pos, pos + 10).trim()}"`);
    pos = re.lastIndex;
    if (m[1] !== undefined) tokens.push({ t: "num", v: parseFloat(m[1]) });
    else if (m[2] !== undefined) tokens.push({ t: "id", v: m[2].toLowerCase() });
    else if (m[3] !== undefined) tokens.push({ t: "op", v: m[3] === "**" ? "^" : m[3] });
  }
  return tokens;
}

export function evaluate(expression) {
  if (typeof expression !== "string" || !expression.trim()) throw new Error("Empty expression");
  if (expression.length > 500) throw new Error("Expression too long");
  const tokens = tokenize(expression);
  let i = 0;
  const peek = () => tokens[i];
  const take = (v) => {
    const tk = tokens[i];
    if (v !== undefined && (!tk || tk.v !== v)) throw new Error(`Expected "${v}"`);
    i++;
    return tk;
  };

  // expr := term (('+'|'-') term)*
  function expr() {
    let v = term();
    while (peek() && (peek().v === "+" || peek().v === "-")) v = take().v === "+" ? v + term() : v - term();
    return v;
  }
  // term := unary (('*'|'/'|'%') unary)*
  function term() {
    let v = unary();
    while (peek() && ["*", "/", "%"].includes(peek().v)) {
      const op = take().v;
      const r = unary();
      if (op === "*") v *= r;
      else if (op === "/") { if (r === 0) throw new Error("Division by zero"); v /= r; }
      else v %= r;
    }
    return v;
  }
  // unary := ('-'|'+') unary | power
  function unary() {
    if (peek() && (peek().v === "-" || peek().v === "+")) return take().v === "-" ? -unary() : unary();
    return power();
  }
  // power := primary ('^' unary)?   (right-associative)
  function power() {
    const base = primary();
    if (peek() && peek().v === "^") { take(); return base ** unary(); }
    return base;
  }
  function primary() {
    const tk = take();
    if (!tk) throw new Error("Unexpected end of expression");
    if (tk.t === "num") {
      // optional storage unit right after a number
      if (peek() && peek().t === "id" && UNITS[peek().v] !== undefined) return tk.v * UNITS[take().v];
      return tk.v;
    }
    if (tk.v === "(") { const v = expr(); take(")"); return v; }
    if (tk.t === "id") {
      if (CONSTS[tk.v] !== undefined) return CONSTS[tk.v];
      const fn = FUNCS[tk.v];
      if (!fn) throw new Error(`Unknown name "${tk.v}"`);
      take("(");
      const args = [expr()];
      while (peek() && peek().v === ",") { take(); args.push(expr()); }
      take(")");
      return fn(...args);
    }
    throw new Error(`Unexpected "${tk.v}"`);
  }

  const result = expr();
  if (i < tokens.length) throw new Error(`Unexpected "${tokens[i].v}"`);
  if (!Number.isFinite(result)) throw new Error("Result is not a finite number");
  return result;
}

export function formatNumber(n) {
  if (Number.isInteger(n)) return n.toLocaleString("en-US");
  return Number(n.toPrecision(10)).toLocaleString("en-US", { maximumFractionDigits: 6 });
}

// Tool wrapper: never throws, always returns a JSON-serialisable object.
export function calculate(expression) {
  try {
    const value = evaluate(expression);
    return { expression, result: value, formatted: formatNumber(value) };
  } catch (err) {
    return { expression, error: err.message };
  }
}

// Finds a standalone arithmetic expression in a question (used by the offline mode), e.g. "what is 1024/128*3".
export function findExpression(text) {
  const candidates = text.match(/[\d(][\d\s.+\-*/%^(),]*[\d)]/g) || [];
  const best = candidates.map((c) => c.trim()).filter((c) => /\d\s*[-+*/%^]\s*[\d(]/.test(c)).sort((a, b) => b.length - a.length)[0];
  if (!best) return null;
  const r = calculate(best);
  return r.error ? null : r;
}
