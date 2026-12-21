import React from "react";

type Part = string | { numerator: string; denominator: string };

function parseMath(text: string): Part[] {
  const source = text
    .replace(/\\\[|\\\]|\\\(|\\\)|\$\$?/g, "")
    .replace(/\\times/g, "×").replace(/\\cdot/g, "·")
    .replace(/\\div/g, "÷").replace(/\\leq?/g, "≤")
    .replace(/\\geq?/g, "≥").replace(/\\neq/g, "≠")
    .replace(/\\pi/g, "π").replace(/\\%/g, "%")
    .replace(/\\sqrt\{([^{}]+)\}/g, "√($1)");
  const parts: Part[] = [];
  const fractionPattern = /\\frac\{([^{}]+)\}\{([^{}]+)\}/g;
  let cursor = 0;
  for (const match of source.matchAll(fractionPattern)) {
    const index = match.index ?? 0;
    if (index > cursor) parts.push(source.slice(cursor, index));
    parts.push({ numerator: match[1], denominator: match[2] });
    cursor = index + match[0].length;
  }
  if (cursor < source.length) parts.push(source.slice(cursor));
  return parts.length ? parts : [source];
}

export default function MathText({ text }: { text: string }) {
  return <span className="math-text">{parseMath(text).map((part, index) =>
    typeof part === "string"
      ? <React.Fragment key={index}>{part.replace(/\^([0-9])/g, (_match, digit: string) => "⁰¹²³⁴⁵⁶⁷⁸⁹"[Number(digit)]).replace(/\^\{([^}]+)\}/g, "⁽$1⁾")}</React.Fragment>
      : <span className="math-fraction" key={index} role="math" aria-label={part.numerator + " per " + part.denominator}><span>{part.numerator}</span><i /><span>{part.denominator}</span></span>
  )}</span>;
}
