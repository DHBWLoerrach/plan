import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/*
 * Every colour of the app is named once, in the :root block of app/globals.css, together with what it means. A literal
 * colour anywhere else is a second colour scheme in the making: this is how the day grid and the lecture calendar came
 * to draw their entries in pinks of their own.
 *
 * Allowed outside :root: white, which is the page itself; black or white with transparency, which only darkens or
 * lightens what lies beneath (shadows, the dialog backdrop, a label over moving bars); the system colours of forced
 * colours mode. An SVG inside a data URL cannot read a custom property, so a colour there has to be the value of a
 * token instead. The DHBW mark is artwork in the corporate colours and stays as it was drawn.
 *
 * Only values are read — of CSS declarations, of the colour props of TSX and of the Tailwind colour classes it names —
 * so a selector, a font name or a link to #abschnitt is never taken for a colour. A Tailwind colour is a colour of
 * Tailwind's scheme, not of ours: `text-red-500` as much as `bg-[#6b56f2]`; one that reads a token, `bg-[var(--red)]`,
 * is ours. The app styles through CSS modules and globals.css and uses no `@apply`, which is not read.
 */

const root = path.resolve(import.meta.dirname, "../..");
const globals = path.join("app", "globals.css");
const artwork = new Set([path.join("components", "dhbw-mark.tsx")]);

// Every CSS named colour. „transparent“ and „currentcolor“ are no colours of their own and stay allowed.
const namedColors = new Set(`aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet
  brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan
  darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred
  darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue
  dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green
  greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon
  lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon
  lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta
  maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen
  mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab
  orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum
  powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver
  skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat
  white whitesmoke yellow yellowgreen`.split(/\s+/));

const whites = new Set(["#fff", "#ffffff", "white"]);
const translucent = /^rgba?\(\s*(?:0\s+0\s+0|255\s+255\s+255)\s*\/\s*[\d.]+%?\s*\)$/i;
const colorFunction = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix|color)\([^()]*(?:\([^()]*\)[^()]*)*\)/gi;
const hexColor = /#[0-9a-f]{3,8}\b/gi;
const encodedHexColor = /%23([0-9a-f]{3,8})\b/gi;

const blank = (text: string) => text.replace(/[^\n]/g, " ");

/** The hex values of the :root block, which a data URL may repeat. */
function tokenValues(css: string): Set<string> {
  const block = css.match(/^:root \{[\s\S]*?^\}/m)?.[0] ?? "";
  return new Set([...block.matchAll(hexColor)].map((match) => match[0].slice(1).toLowerCase()));
}

/** The CSS with everything but declaration values blanked out; line breaks stay, so line numbers still match. */
function declarationValues(file: string, css: string): string {
  let text = css.replace(/\/\*[\s\S]*?\*\//g, blank);
  if (file === globals) text = text.replace(/^:root \{[\s\S]*?^\}/m, blank);
  // A selector or at-rule prelude runs from the end of the previous rule or declaration up to its opening brace.
  text = text.replace(/(^|[{};])([^{};]*)(?=\{)/g, (_match, end: string, prelude: string) => end + blank(prelude));
  // A font family may be named like a colour („Crimson Text“) and never paints one: those declarations go whole.
  text = text.replace(/(^|[{};])(\s*font(?:-family)?\s*:[^;{}]*)/gi, (_match, end: string, declaration: string) => end + blank(declaration));
  // In each declaration the property up to the first colon goes; a data URL keeps its colon, being part of the value.
  return text.replace(/(^|[{};])(\s*[-a-zA-Z]+\s*:)/g, (_match, end: string, property: string) => end + blank(property));
}

type Found = { color: string; index: number };

/** The colours in a stretch of CSS values, with their offsets. Every stripping keeps the length, so offsets stay true. */
function colorsInValue(value: string, tokens: Set<string>): Found[] {
  const found: Found[] = [];
  const add = (match: RegExpMatchArray, color = match[0]) => found.push({ color, index: match.index! });
  for (const match of value.matchAll(encodedHexColor)) if (!tokens.has(match[1].toLowerCase())) add(match);
  const withoutUrls = value.replace(/url\([^)]*\)/gi, blank).replace(/"[^"]*"|'[^']*'/g, blank);
  for (const match of withoutUrls.matchAll(colorFunction)) if (!translucent.test(match[0].replace(/\s+/g, " "))) add(match);
  // A custom property name such as --red is no colour; its value was checked where it is defined. A fallback after the
  // name stays and is read like any other value.
  const rest = withoutUrls.replace(colorFunction, blank).replace(/var\(\s*--[\w-]+\s*(?:\)|,)/gi, blank);
  for (const match of rest.matchAll(hexColor)) if (!whites.has(match[0].toLowerCase())) add(match);
  for (const match of rest.matchAll(/[a-z]+/gi)) {
    if (namedColors.has(match[0].toLowerCase()) && !whites.has(match[0].toLowerCase())) add(match);
  }
  return found.sort((a, b) => a.index - b.index);
}

const lineAt = (text: string, index: number) => text.slice(0, index).split("\n").length;

/** Read as a whole rather than line by line, so a value broken over lines — rgb(\n 200 0 0) — is still one value. */
function cssColors(file: string, css: string, tokens: Set<string>): string[] {
  return colorsInValue(declarationValues(file, css), tokens)
    .map(({ color, index }) => `${file}:${lineAt(css, index)} ${color.replace(/\s+/g, " ")}`);
}

// TSX paints through SVG presentation attributes and through style objects. An attribute counts only under its own
// name — data-color is data, not paint — and a style object is read whole, so a shorthand such as border is not missed.
const svgColorAttribute = /(?<![-\w])(?:fill|stroke|color|stopColor|floodColor|lightingColor)\s*=\s*\{?\s*(["'`])([^"'`]*)\1/g;
// A style object is the object literal in style={…}, cast or not, and any object literal typed or cast as CSSProperties
// — the form a style built ahead of its element takes.
const styleObjects = [
  /(?<![-\w])style\s*=\s*\{\s*\{([\s\S]*?)\}\s*(?:as\s+[\w.]+\s*)?\}/g,
  /\{([^{}]*(?:\$\{[^{}]*\}[^{}]*)*)\}\s*as\s+(?:React\.)?CSSProperties\b/g,
  /:\s*(?:React\.)?CSSProperties\s*=\s*\{([^{}]*(?:\$\{[^{}]*\}[^{}]*)*)\}/g,
];
// A string value under its key, bare or quoted as a custom property has to be; a font family may be named like a
// colour and is passed over, as in CSS.
const styleEntry = /(?:([\w$]+)|(["'])([^"'\n]+)\2)\s*:\s*(["'`])([^"'`]*)\4/g;

const tailwindPalette = "slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose";
// A colour utility, after any variants (`hover:`, `md:`), with a colour of the palette, black, or an arbitrary value.
const tailwindColorClass = new RegExp(String.raw`(?<![\w\-\[])(?:[\w-]+:)*!?(?:text|bg|border(?:-[xytrblse])?|ring(?:-offset)?|outline|fill|stroke|from|via|to|decoration|accent|caret|shadow|divide|placeholder)-(?:((?:${tailwindPalette})-\d{2,3}|black)|\[([^\]\s]+)\])(?:\/[\w.\[\]%]+)?(?![\w-])`, "g");

function tsxColors(file: string, source: string, tokens: Set<string>): string[] {
  const values: { text: string; start: number }[] = [];
  const named: { color: string; index: number }[] = [];
  for (const match of source.matchAll(tailwindColorClass)) {
    if (match[1]) named.push({ color: match[0], index: match.index! });
    else values.push({ text: match[2].replace(/_/g, " "), start: match.index! + match[0].indexOf("[") + 1 });
  }
  for (const match of source.matchAll(svgColorAttribute)) {
    values.push({ text: match[2], start: match.index! + match[0].length - match[2].length - 1 });
  }
  const bodies = new Map<number, string>();
  for (const pattern of styleObjects) {
    for (const style of source.matchAll(pattern)) bodies.set(style.index! + style[0].indexOf(style[1]), style[1]);
  }
  for (const [bodyStart, body] of bodies) {
    for (const entry of body.matchAll(styleEntry)) {
      const key = entry[1] ?? entry[3];
      const value = entry[5];
      if (!/^font/i.test(key)) values.push({ text: value, start: bodyStart + entry.index! + entry[0].length - value.length - 1 });
    }
  }
  return values
    .flatMap(({ text, start }) => colorsInValue(text, tokens).map(({ color, index }) => ({ color, index: start + index })))
    .concat(named)
    .sort((a, b) => a.index - b.index)
    .map(({ color, index }) => `${file}:${lineAt(source, index)} ${color.replace(/\s+/g, " ")}`);
}

function sourceFiles(): string[] {
  return ["app", "components"].flatMap((directory) =>
    readdirSync(path.join(root, directory), { withFileTypes: true, recursive: true })
      .filter((entry) => entry.isFile() && /\.(css|tsx)$/.test(entry.name))
      .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name))));
}

describe("colour tokens", () => {
  it("names every colour in the :root block of globals.css and nowhere else", () => {
    const files = sourceFiles().filter((file) => !artwork.has(file));
    expect(files).toContain(globals);
    const tokens = tokenValues(readFileSync(path.join(root, globals), "utf8"));

    const found = files.flatMap((file) => {
      const text = readFileSync(path.join(root, file), "utf8");
      return file.endsWith(".css") ? cssColors(file, text, tokens) : tsxColors(file, text, tokens);
    });

    expect(found).toEqual([]);
  });

  it("finds hex, functional, named and data-URL colours in declarations", () => {
    const tokens = new Set(["333333"]);
    const css = [
      ":root {",
      "  --red: #e2001a;",
      "}",
      "/* was #f3dfdf */",
      ".a:hover { background: #fff; box-shadow: 0 6px 16px rgb(0 0 0 / .12); color: var(--red); }",
      ".b { background: #f3dfdf; color: rgb(200 0 0); border-color: tomato; outline-color: color-mix(in srgb, var(--red) 50%, #fff); }",
      ".e { color: var(--ink, #ff00ff); background: var(--surface); font-family: Crimson Text, serif; font: 700 1rem Tan; }",
      ".c { background: url(\"data:image/svg+xml,%3Csvg stroke='%23333333' fill='%23e2001a'%3E\"); }",
      "@media (forced-colors: active) { .d { outline: 2px solid Highlight; font-family: \"Red Hat\", sans-serif; } }",
      ".f { color: rgb(",
      "  10 20 30); box-shadow: 0 1px 2px rgb(",
      "  0 0 0 / .2); }",
    ].join("\n");

    expect(cssColors(globals, css, tokens)).toEqual([
      `${globals}:6 #f3dfdf`, `${globals}:6 rgb(200 0 0)`, `${globals}:6 tomato`, `${globals}:6 color-mix(in srgb, var(--red) 50%, #fff)`,
      `${globals}:7 #ff00ff`, `${globals}:8 %23e2001a`, `${globals}:10 rgb( 10 20 30)`,
    ]);
    expect(cssColors("components/x.module.css", ":root {\n  --red: #e2001a;\n}", tokens)).toEqual(["components/x.module.css:2 #e2001a"]);
  });

  it("reads paint in TSX but not links to an anchor or data attributes", () => {
    const source = [
      "<a href=\"#abc\">Sprung</a>",
      "<path fill=\"#e2001a\" stroke=\"#fff\" />",
      "<div style={{ backgroundColor: \"red\", fontFamily: \"Crimson Text\" }} />",
      "<path\n  fill=\"#123456\" />",
      "<div data-color=\"red\" style={{ border: \"1px solid tomato\" }} />",
      "<div style={{ color: \"teal\", \"--x\": `${1}px` } as CSSProperties} />",
      "const placement: CSSProperties = { outlineColor: \"#00ff00\" };",
      "<div style={{ \"color\": \"tomato\", \"--status-color\": \"navy\", \"--span-end\": `${2}px` } as CSSProperties} />",
      "<p className=\"text-red-500 bg-[#6b56f2] hover:border-sky-200/50 text-white text-[1.2rem] bg-[var(--red)] w-[3rem]\" />",
      "<p className={`shadow-[0_1px_2px_rgb(200_0_0)] md:bg-black`} />",
    ].join("\n");

    expect(tsxColors("components/x.tsx", source, new Set())).toEqual(["components/x.tsx:2 #e2001a", "components/x.tsx:3 red", "components/x.tsx:5 #123456", "components/x.tsx:6 tomato", "components/x.tsx:7 teal", "components/x.tsx:8 #00ff00", "components/x.tsx:9 tomato", "components/x.tsx:9 navy",
      "components/x.tsx:10 text-red-500", "components/x.tsx:10 #6b56f2", "components/x.tsx:10 hover:border-sky-200/50",
      "components/x.tsx:11 rgb(200 0 0)", "components/x.tsx:11 md:bg-black"]);
  });
});
