/**
 * Minimal IEC 61131-3 Structured Text tokenizer for display: syntax
 * highlighting and finding variable names to monitor. Not a parser.
 */

export type TokKind = 'kw' | 'type' | 'cm' | 'str' | 'num' | 'id' | 'enum' | 'txt';

export interface Tok {
  k: TokKind;
  s: string;
}

const KEYWORDS = new Set(
  (
    'PROGRAM END_PROGRAM FUNCTION_BLOCK END_FUNCTION_BLOCK FUNCTION END_FUNCTION VAR VAR_INPUT VAR_OUTPUT VAR_IN_OUT VAR_GLOBAL VAR_TEMP ' +
    'CONSTANT PERSISTENT RETAIN END_VAR IF THEN ELSIF ELSE END_IF CASE OF END_CASE FOR TO BY DO END_FOR WHILE END_WHILE REPEAT UNTIL ' +
    'END_REPEAT RETURN EXIT AND OR XOR NOT MOD TRUE FALSE TYPE END_TYPE STRUCT END_STRUCT ARRAY AT'
  ).split(' '),
);

const TYPES = new Set(
  ('BOOL BYTE WORD DWORD SINT USINT INT UINT DINT UDINT LINT ULINT REAL LREAL TIME STRING R_TRIG F_TRIG TON TOF TP ' +
    'ADR SIZEOF MEMSET MAX MIN ABS TO_INT INT_TO_USINT UINT_TO_UDINT TIME_TO_UDINT REAL_TO_TIME').split(' '),
);

const ID_CHAIN = /^[A-Za-z_][A-Za-z0-9_]*(?:\[\d+\])?(?:\.[A-Za-z_][A-Za-z0-9_]*(?:\[\d+\])?)*/;

/** Tokenize a whole file and split it into lines (comments may span lines). */
export function tokenize(src: string): Tok[][] {
  const toks: Tok[] = [];
  let i = 0;
  const push = (k: TokKind, s: string) => {
    const last = toks.at(-1);
    if (last && last.k === k && (k === 'txt' || k === 'cm')) last.s += s;
    else toks.push({ k, s });
  };
  while (i < src.length) {
    const c = src[i]!;
    const rest = src.slice(i, i + 200);
    if (src.startsWith('(*', i)) {
      const end = src.indexOf('*)', i + 2);
      const j = end < 0 ? src.length : end + 2;
      push('cm', src.slice(i, j));
      i = j;
    } else if (src.startsWith('//', i)) {
      const end = src.indexOf('\n', i);
      const j = end < 0 ? src.length : end;
      push('cm', src.slice(i, j));
      i = j;
    } else if (c === '{') {
      const end = src.indexOf('}', i);
      const j = end < 0 ? src.length : end + 1;
      push('cm', src.slice(i, j));
      i = j;
    } else if (c === "'") {
      const end = src.indexOf("'", i + 1);
      const j = end < 0 ? src.length : end + 1;
      push('str', src.slice(i, j));
      i = j;
    } else if (/^T#[0-9A-Za-z_.]+/.test(rest)) {
      const m = /^T#[0-9A-Za-z_.]+/.exec(rest)![0];
      push('num', m);
      i += m.length;
    } else if (/[0-9]/.test(c)) {
      const m = /^[0-9][0-9_.]*(?:[eE][-+]?[0-9]+)?/.exec(rest)![0];
      push('num', m);
      i += m.length;
    } else if (/[A-Za-z_]/.test(c)) {
      const m = ID_CHAIN.exec(rest)![0];
      if (KEYWORDS.has(m)) push('kw', m);
      else if (TYPES.has(m)) push('type', m);
      else if (/^E_[A-Za-z]+\.[A-Z_]+$/.test(m)) push('enum', m);
      else if (/^(E_|ST_|FB_|GVL_)[A-Za-z_]+$/.test(m)) push('type', m);
      else push('id', m);
      i += m.length;
    } else {
      push('txt', c);
      i += 1;
    }
  }
  // split into lines
  const lines: Tok[][] = [[]];
  for (const t of toks) {
    const parts = t.s.split('\n');
    parts.forEach((p, n) => {
      if (n > 0) lines.push([]);
      if (p) lines.at(-1)!.push({ k: t.k, s: p.replace(/\r$/, '') });
    });
  }
  return lines;
}

/** `E_CycleStep.WAIT:` at the start of a line: a CASE branch label. */
export function caseLabel(line: Tok[]): string | null {
  const first = line.find((t) => !(t.k === 'txt' && t.s.trim() === ''));
  if (!first || first.k !== 'enum') return null;
  const after = line.slice(line.indexOf(first) + 1).find((t) => !(t.k === 'txt' && t.s.trim() === ''));
  return after && after.k === 'txt' && after.s.trim().startsWith(':') && !after.s.trim().startsWith(':=') ? first.s : null;
}
