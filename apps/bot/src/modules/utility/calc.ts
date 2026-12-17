export class CalcError extends Error {}

type Token =
  | { kind: "num"; value: number }
  | { kind: "op"; value: "+" | "-" | "*" | "/" | "%" | "^" | "!" }
  | { kind: "lparen" }
  | { kind: "rparen" }
  | { kind: "ident"; value: string };

const MAX_LENGTH = 300;
const MAX_DEPTH = 60;

const CONSTANTS: Record<string, number> = { pi: Math.PI, π: Math.PI, e: Math.E, tau: Math.PI * 2 };

const FUNCTIONS: Record<string, (x: number) => number> = {
  sqrt: (x) => {
    if (x < 0) throw new CalcError("Racine carrée d'un nombre négatif.");
    return Math.sqrt(x);
  },
  cbrt: Math.cbrt,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  log: (x) => {
    if (x <= 0) throw new CalcError("Logarithme d'un nombre négatif ou nul.");
    return Math.log10(x);
  },
  ln: (x) => {
    if (x <= 0) throw new CalcError("Logarithme d'un nombre négatif ou nul.");
    return Math.log(x);
  },
  abs: Math.abs,
  exp: Math.exp,
  round: Math.round,
  floor: Math.floor,
  ceil: Math.ceil,
};

const OP_ALIASES: Record<string, Token & { kind: "op" }> = {
  "+": { kind: "op", value: "+" },
  "-": { kind: "op", value: "-" },
  "−": { kind: "op", value: "-" },
  "*": { kind: "op", value: "*" },
  "×": { kind: "op", value: "*" },
  x: { kind: "op", value: "*" },
  "/": { kind: "op", value: "/" },
  "÷": { kind: "op", value: "/" },
  ":": { kind: "op", value: "/" },
  "%": { kind: "op", value: "%" },
  "^": { kind: "op", value: "^" },
  "!": { kind: "op", value: "!" },
};

export function tokenize(input: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  const src = input.replace(/\*\*/g, "^");
  while (i < src.length) {
    const ch = src[i]!;
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.,]/.test(ch)) {
      let j = i;
      while (j < src.length && /[0-9.,]/.test(src[j]!)) j++;
      let raw = src.slice(i, j).replace(",", ".");
      if (j < src.length && /[eE]/.test(src[j]!) && /[0-9+-]/.test(src[j + 1] ?? "")) {
        let k = j + 1;
        if (/[+-]/.test(src[k]!)) k++;
        if (/[0-9]/.test(src[k] ?? "")) {
          while (k < src.length && /[0-9]/.test(src[k]!)) k++;
          raw = src.slice(i, k).replace(",", ".");
          j = k;
        }
      }
      if (raw.includes(",") || (raw.match(/\./g)?.length ?? 0) > 1 || raw === ".") throw new CalcError(`Nombre invalide : \`${src.slice(i, j)}\``);
      out.push({ kind: "num", value: Number(raw) });
      i = j;
      continue;
    }
    if (ch === "(" || ch === "[") {
      out.push({ kind: "lparen" });
      i++;
      continue;
    }
    if (ch === ")" || ch === "]") {
      out.push({ kind: "rparen" });
      i++;
      continue;
    }
    if (/[a-zA-Zπ]/.test(ch)) {
      let j = i;
      while (j < src.length && /[a-zA-Zπ]/.test(src[j]!)) j++;
      const word = src.slice(i, j).toLowerCase();
      if (word === "x" || (word.length > 1 && /^x+$/.test(word))) {
        for (let k = 0; k < word.length; k++) out.push(OP_ALIASES.x!);
      } else out.push({ kind: "ident", value: word });
      i = j;
      continue;
    }
    const op = OP_ALIASES[ch];
    if (op) {
      out.push(op);
      i++;
      continue;
    }
    throw new CalcError(`Caractère inattendu : \`${ch}\``);
  }
  return out;
}

class Parser {
  private pos = 0;
  private depth = 0;

  constructor(private tokens: Token[]) {}

  parse(): number {
    if (this.tokens.length === 0) throw new CalcError("Expression vide.");
    const value = this.expr();
    if (this.pos < this.tokens.length) throw new CalcError("Expression mal formée.");
    return value;
  }

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private isOp(value: string): boolean {
    const t = this.peek();
    return t?.kind === "op" && t.value === value;
  }

  private enter(): void {
    if (++this.depth > MAX_DEPTH) throw new CalcError("Expression trop imbriquée.");
  }

  private expr(): number {
    this.enter();
    let left = this.term();
    while (this.isOp("+") || this.isOp("-")) {
      const op = (this.tokens[this.pos++] as { value: string }).value;
      const right = this.term();
      left = op === "+" ? left + right : left - right;
    }
    this.depth--;
    return left;
  }

  private term(): number {
    let left = this.unary();
    for (;;) {
      const t = this.peek();
      if (t?.kind === "op" && (t.value === "*" || t.value === "/" || t.value === "%")) {
        this.pos++;
        const right = this.unary();
        if ((t.value === "/" || t.value === "%") && right === 0) throw new CalcError("Division par zéro.");
        left = t.value === "*" ? left * right : t.value === "/" ? left / right : left % right;
      } else if (t && (t.kind === "lparen" || t.kind === "ident" || t.kind === "num")) {
        left *= this.unary();
      } else return left;
    }
  }

  private unary(): number {
    this.enter();
    let value: number;
    if (this.isOp("-")) {
      this.pos++;
      value = -this.unary();
    } else if (this.isOp("+")) {
      this.pos++;
      value = this.unary();
    } else value = this.power();
    this.depth--;
    return value;
  }

  private power(): number {
    const base = this.postfix();
    if (this.isOp("^")) {
      this.pos++;
      const exponent = this.unary();
      return base ** exponent;
    }
    return base;
  }

  private postfix(): number {
    let value = this.primary();
    while (this.isOp("!")) {
      this.pos++;
      value = factorial(value);
    }
    return value;
  }

  private primary(): number {
    const t = this.tokens[this.pos++];
    if (!t) throw new CalcError("Expression incomplète.");
    if (t.kind === "num") return t.value;
    if (t.kind === "lparen") {
      const value = this.expr();
      if (this.tokens[this.pos++]?.kind !== "rparen") throw new CalcError("Parenthèse fermante manquante.");
      return value;
    }
    if (t.kind === "ident") {
      if (t.value in CONSTANTS) return CONSTANTS[t.value]!;
      const fn = FUNCTIONS[t.value];
      if (!fn) throw new CalcError(`Fonction ou constante inconnue : \`${t.value}\``);
      return fn(this.peek()?.kind === "lparen" ? this.primary() : this.power());
    }
    if (t.kind === "rparen") throw new CalcError("Parenthèse fermante inattendue.");
    throw new CalcError(`Opérateur inattendu : \`${t.value}\``);
  }
}

function factorial(n: number): number {
  if (!Number.isInteger(n) || n < 0) throw new CalcError("La factorielle n'existe que pour les entiers positifs.");
  if (n > 170) throw new CalcError("Factorielle trop grande.");
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}

export function evaluate(input: string): number {
  if (input.length > MAX_LENGTH) throw new CalcError(`Expression trop longue (${MAX_LENGTH} caractères max).`);
  const result = new Parser(tokenize(input)).parse();
  if (!Number.isFinite(result)) throw new CalcError("Résultat non fini (infini ou indéfini).");
  return result;
}

export function formatResult(value: number): string {
  if (Object.is(value, -0)) return "0";
  const rounded = Number(value.toPrecision(12));
  if (Math.abs(rounded) >= 1e15 || (Math.abs(rounded) < 1e-9 && rounded !== 0)) return rounded.toExponential(8).replace(/\.?0+e/, "e");
  return String(rounded);
}
