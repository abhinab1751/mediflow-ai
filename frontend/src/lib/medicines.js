// Demo mode only. The live check is agents/safety/medicines.py, with the same rules file.
import RULES from '../../../agents/safety/medicine_rules.json';

const plain = (text) => text.toLowerCase().replace(/\s+/g, ' ').trim();
const escape = (word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const has = (text, word) => new RegExp(`(?<![a-z])${escape(word)}s?(?![a-z])`).test(text);
const groupsOf = (text) =>
  new Set(
    Object.entries(RULES.groups)
      .filter(([, words]) => words.some((word) => has(text, word)))
      .map(([group]) => group),
  );

export function checkMedicines(medicines, { allergies, age_years, pregnancy_status, current = [] }) {
  const blocked = [];
  const warnings = [];
  const warn = (kind, message) => {
    if (!warnings.some((w) => w.message === message)) {
      warnings.push({ id: `${kind}:${plain(message)}`, kind, message });
    }
  };
  const read = (list) => list.map((m) => ({ m, text: plain(`${m.name} ${m.brand || ''}`) }))
    .map((x) => ({ ...x, groups: groupsOf(x.text) }));
  const found = read(medicines);
  const earlier = read(current);
  const allergy = plain(allergies || '');
  const allergyGroups = [...groupsOf(allergy)].filter((g) => RULES.allergy.includes(g));

  for (const { m, text, groups } of found) {
    const name = m.name.toUpperCase();
    if (groups.has(RULES.paper_only.group)) blocked.push(`${name} ${RULES.paper_only.message}`);
    const named = (allergy.match(/[a-z]{4,}/g) || []).some((w) => has(text, w));
    if (allergy && (named || allergyGroups.some((g) => groups.has(g)))) {
      warn('allergy', `${name}: the patient's allergies say "${allergies.trim()}".`);
    }
    if (pregnancy_status === 'pregnant' && RULES.pregnancy.groups.some((g) => groups.has(g))) {
      warn('pregnancy', `${name} ${RULES.pregnancy.message}`);
    }
    for (const rule of RULES.age) {
      if (groups.has(rule.group) && age_years < rule.under) warn('age', `${name} ${rule.message}`);
    }
    if (groups.has(RULES.weekly.group) && m.frequency !== 'weekly') {
      warn('weekly', `${name} ${RULES.weekly.message}`);
    }
  }
  found.forEach(({ m, groups }, index) => {
    const name = m.name.toUpperCase();
    const others = [
      ...found.slice(index + 1).map((x) => ({ ...x, where: '' })),
      ...earlier.map((x) => ({ ...x, where: x.m.where || ' (from an earlier prescription)' })),
    ];
    for (const other of others) {
      const otherName = `${other.m.name.toUpperCase()}${other.where}`;
      if (plain(other.m.name) === plain(m.name)) {
        warn('same', other.where ? `${name} is given twice: also ${otherName}.` : `${name} is written twice.`);
        continue;
      }
      for (const { a, b, message } of RULES.together) {
        if ((groups.has(a) && other.groups.has(b)) || (groups.has(b) && other.groups.has(a))) {
          warn('together', `${name} and ${otherName} ${message}`);
        }
      }
    }
  });
  return { blocked, warnings, rules_version: RULES.version };
}
