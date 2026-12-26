// Demo mode only. The live reports are read by agents/report_summary/agent.py, with the same rules.
const FLAG =
  '(?<![\\w-])(?:high|low|elevated|abnormal|positive|critical|borderline|deficient|increased|decreased|reactive|flagged|outside range|above|below)(?![\\w-])';
const FLAG_RE = new RegExp(FLAG, 'i');
const MARK_AT_END_RE = new RegExp(`${FLAG}[\\s)\\]*.!]*$`, 'i');
const MED_RE =
  /\b[a-z][a-z-]{2,}(?:\s+[a-z][a-z-]{2,})?\s+\d+(?:\.\d+)?\s*(?:mg|mcg|g|ml|iu|units?|tablets?|cap(?:sule)?s?)\b/gi;
const RANGE_RE = /\d\s*(?:-|–|—|to)\s*\d|[<>≤≥]\s*\d/i;
const SENTENCE_WORD_RE = /\b(?:the|a|an|is|are|was|were|shows?|this|these|which)\b/i;

function isMedicine(line) {
  return [...line.matchAll(MED_RE)].some((match) => {
    const rest = line.slice(match.index + match[0].length);
    if (/^\s*\/\s*d?l\b/i.test(rest)) return false; // "10.8 g/dL" is a test result
    return !(/^\s*\/\s*ml\b/i.test(rest) && (RANGE_RE.test(rest) || FLAG_RE.test(rest)));
  });
}

function isSentence(line) {
  return (
    line.split(/\s+/).length >= 7 &&
    SENTENCE_WORD_RE.test(line) &&
    !(/\d/.test(line) && MARK_AT_END_RE.test(line))
  );
}

export function readReport(rawText) {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/^[-*•]\s*/, ''))
    .filter(Boolean);
  const others = [];
  const paragraphs = [];
  let isOpen = false;
  for (const line of lines) {
    const goesOn = isOpen && /^\p{Ll}/u.test(line) && !MARK_AT_END_RE.test(line);
    if (isSentence(line) || goesOn) {
      if (isOpen) paragraphs[paragraphs.length - 1] += ` ${line}`;
      else paragraphs.push(line);
      isOpen = !/[.!?:]$/.test(line);
    } else {
      others.push(line);
      isOpen = false;
    }
  }
  const sentences = paragraphs.flatMap((p) => p.split(/(?<=[.!?])\s+(?=[A-Z0-9])/));
  const unique = (list) => [...new Set(list)];
  const medications = unique(lines.filter(isMedicine));
  return {
    medications,
    flagged_values: unique(others.filter((l) => FLAG_RE.test(l))),
    flagged_text: unique(sentences.filter((s) => FLAG_RE.test(s))),
    key_findings: [...others, ...sentences]
      .filter((l) => !FLAG_RE.test(l) && !medications.includes(l))
      .slice(0, 6),
  };
}
