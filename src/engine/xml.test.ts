import { describe, expect, it } from "vitest";
import { parseXml, XmlError, child, children, textOf, descend } from "./xml";

describe("parseXml basics", () => {
  it("parses nested elements, attributes and text", () => {
    const r = parseXml(`<?xml version="1.0"?><a x="1"><b>hi</b><b>there</b></a>`);
    expect(r.name).toBe("a");
    expect(r.attrs.x).toBe("1");
    expect(children(r, "b").map(textOf)).toEqual(["hi", "there"]);
  });
  it("strips namespace prefixes to local names", () => {
    const r = parseXml(`<ns:a xmlns:ns="urn:x"><ns:b>1</ns:b></ns:a>`);
    expect(r.name).toBe("a");
    expect(textOf(child(r, "b"))).toBe("1");
  });
  it("handles self-closing tags, comments and CDATA", () => {
    const r = parseXml(`<a><!-- note --><b/><c><![CDATA[1 < 2 & 3]]></c></a>`);
    expect(child(r, "b")).toBeDefined();
    expect(textOf(child(r, "c"))).toBe("1 < 2 & 3");
  });
  it("decodes the five predefined entities and numeric references", () => {
    const r = parseXml(`<a>&lt;x&gt; &amp; &quot;q&quot; &apos; &#65;&#x42;</a>`);
    expect(textOf(r)).toBe(`<x> & "q" ' AB`);
  });
  it("descend follows a path of local names", () => {
    const r = parseXml(`<a><b><c>deep</c></b></a>`);
    expect(textOf(descend(r, ["b", "c"]))).toBe("deep");
    expect(descend(r, ["b", "zzz"])).toBeUndefined();
  });
});

describe("parseXml rejects hostile or malformed input", () => {
  const code = (s: string, opts?: object) => {
    try {
      parseXml(s, opts);
    } catch (e) {
      return e instanceof XmlError ? e.code : "other";
    }
    return "none";
  };
  it("rejects any DOCTYPE, which is where XXE and billion-laughs live", () => {
    expect(code(`<!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><a>&x;</a>`)).toBe("doctype");
    expect(code(`<!DOCTYPE a><a/>`)).toBe("doctype");
  });
  it("rejects a stray ENTITY declaration and undefined entities", () => {
    expect(code(`<a><!ENTITY x "y"></a>`)).toBe("doctype");
    expect(code(`<a>&x;</a>`)).toBe("entity");
  });
  it("rejects processing instructions other than the XML declaration", () => {
    expect(code(`<?xml-stylesheet href="x"?><a/>`)).toBe("pi");
  });
  it("rejects mismatched and unclosed tags", () => {
    expect(code(`<a><b></a></b>`)).toBe("mismatch");
    expect(code(`<a><b>`)).toBe("unclosed");
  });
  it("rejects trailing content after the root", () => {
    expect(code(`<a/><b/>`)).toBe("trailing");
  });
  it("enforces size, depth and node limits", () => {
    expect(code("<a>" + "x".repeat(100) + "</a>", { maxBytes: 50 })).toBe("size");
    expect(code("<a>".repeat(10) + "</a>".repeat(10), { maxDepth: 5 })).toBe("depth");
    expect(code("<a>" + "<b/>".repeat(100) + "</a>", { maxNodes: 50 })).toBe("nodes");
  });
  it("rejects a bare ampersand", () => {
    expect(code(`<a>fish & chips</a>`)).toBe("entity");
    expect(code(`<a>&amp; ok</a>`)).toBe("none");
  });
  it("rejects a huge numeric character reference", () => {
    expect(code(`<a>&#x110000;</a>`)).toBe("entity");
  });
});
