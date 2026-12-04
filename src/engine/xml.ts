/**
 * A deliberately small XML reader for e-invoices.
 *
 * It refuses DOCTYPE and ENTITY declarations outright, supports only the five
 * predefined entities and numeric references, and enforces size, depth and
 * node limits. External entities and entity-expansion attacks cannot happen
 * because there is no feature that could express them.
 */

export type XNode = {
  name: string; // local name, namespace prefix removed
  attrs: Record<string, string>;
  children: XNode[];
  text: string; // direct text content, entities decoded
};

export type XmlErrorCode =
  | "doctype" | "entity" | "pi" | "mismatch" | "unclosed" | "trailing"
  | "size" | "depth" | "nodes" | "syntax" | "empty";

export class XmlError extends Error {
  constructor(public code: XmlErrorCode, message?: string) {
    super(message ?? code);
  }
}

export type XmlLimits = { maxBytes?: number; maxDepth?: number; maxNodes?: number };

const PREDEFINED: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

function decode(s: string): string {
  if (!s.includes("&")) return s;
  // every "&" must start a well-formed reference; a bare one is a syntax error
  if (s.replace(/&[^&;\s]{1,12};/g, "").includes("&")) throw new XmlError("entity");
  const out = s.replace(/&([^&;\s]{1,12});/g, (_m, body: string) => {
    if (body[0] === "#") {
      const hex = body[1] === "x" || body[1] === "X";
      const digits = hex ? body.slice(2) : body.slice(1);
      if (!(hex ? /^[0-9a-fA-F]+$/ : /^\d+$/).test(digits)) throw new XmlError("entity");
      const cp = parseInt(digits, hex ? 16 : 10);
      if (cp === 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) throw new XmlError("entity");
      return String.fromCodePoint(cp);
    }
    const v = PREDEFINED[body];
    if (v === undefined) throw new XmlError("entity");
    return v;
  });
  return out;
}

const NAME = /^[A-Za-z_][\w.\-:]*/;

function local(name: string): string {
  const i = name.indexOf(":");
  return i < 0 ? name : name.slice(i + 1);
}

export function parseXml(input: string, limits: XmlLimits = {}): XNode {
  const maxBytes = limits.maxBytes ?? 5_000_000;
  const maxDepth = limits.maxDepth ?? 64;
  const maxNodes = limits.maxNodes ?? 200_000;

  if (new TextEncoder().encode(input).length > maxBytes) throw new XmlError("size");
  let s = input;
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);

  let i = 0;
  const n = s.length;
  const stack: XNode[] = [];
  let root: XNode | null = null;
  let nodes = 0;

  // optional XML declaration, only at the very start
  if (s.startsWith("<?xml") && /^<\?xml[\s?]/.test(s)) {
    const end = s.indexOf("?>");
    if (end < 0) throw new XmlError("syntax");
    i = end + 2;
  }

  while (i < n) {
    if (s[i] !== "<") {
      const j = s.indexOf("<", i);
      const raw = j < 0 ? s.slice(i) : s.slice(i, j);
      if (stack.length) {
        stack[stack.length - 1].text += decode(raw);
      } else if (raw.trim() !== "") {
        throw new XmlError(root ? "trailing" : "syntax");
      }
      i = j < 0 ? n : j;
      continue;
    }
    if (s.startsWith("<!--", i)) {
      const end = s.indexOf("-->", i + 4);
      if (end < 0) throw new XmlError("unclosed");
      i = end + 3;
      continue;
    }
    if (s.startsWith("<![CDATA[", i)) {
      const end = s.indexOf("]]>", i + 9);
      if (end < 0) throw new XmlError("unclosed");
      if (!stack.length) throw new XmlError("syntax");
      stack[stack.length - 1].text += s.slice(i + 9, end);
      i = end + 3;
      continue;
    }
    if (s.startsWith("<!", i)) throw new XmlError("doctype");
    if (s.startsWith("<?", i)) throw new XmlError("pi");
    if (s.startsWith("</", i)) {
      const end = s.indexOf(">", i);
      if (end < 0) throw new XmlError("unclosed");
      const name = local(s.slice(i + 2, end).trim());
      const top = stack.pop();
      if (!top || top.name !== name) throw new XmlError("mismatch");
      i = end + 1;
      continue;
    }
    // start tag
    const m = NAME.exec(s.slice(i + 1, i + 200));
    if (!m) throw new XmlError("syntax");
    const qname = m[0];
    let k = i + 1 + qname.length;
    const attrs: Record<string, string> = {};
    let selfClose = false;
    for (;;) {
      while (k < n && /\s/.test(s[k])) k++;
      if (k >= n) throw new XmlError("unclosed");
      if (s[k] === ">") { k++; break; }
      if (s[k] === "/" && s[k + 1] === ">") { selfClose = true; k += 2; break; }
      const am = NAME.exec(s.slice(k, k + 200));
      if (!am) throw new XmlError("syntax");
      k += am[0].length;
      while (k < n && /\s/.test(s[k])) k++;
      if (s[k] !== "=") throw new XmlError("syntax");
      k++;
      while (k < n && /\s/.test(s[k])) k++;
      const q = s[k];
      if (q !== '"' && q !== "'") throw new XmlError("syntax");
      const e = s.indexOf(q, k + 1);
      if (e < 0) throw new XmlError("unclosed");
      const val = s.slice(k + 1, e);
      if (val.includes("<")) throw new XmlError("syntax");
      attrs[am[0]] = decode(val);
      k = e + 1;
    }
    if (++nodes > maxNodes) throw new XmlError("nodes");
    const node: XNode = { name: local(qname), attrs, children: [], text: "" };
    if (stack.length) stack[stack.length - 1].children.push(node);
    else if (root) throw new XmlError("trailing");
    else root = node;
    if (!selfClose) {
      stack.push(node);
      if (stack.length > maxDepth) throw new XmlError("depth");
    }
    i = k;
  }
  if (stack.length) throw new XmlError("unclosed");
  if (!root) throw new XmlError("empty");
  return root;
}

export const children = (n: XNode | undefined, name: string): XNode[] =>
  n ? n.children.filter((c) => c.name === name) : [];

export const child = (n: XNode | undefined, name: string): XNode | undefined =>
  n?.children.find((c) => c.name === name);

export function descend(n: XNode | undefined, path: string[]): XNode | undefined {
  let cur = n;
  for (const p of path) {
    cur = child(cur, p);
    if (!cur) return undefined;
  }
  return cur;
}

export const textOf = (n: XNode | undefined): string => (n ? n.text.trim() : "");
