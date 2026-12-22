import { waitingHeadline } from './headline-text.js';
import { agent, createOmega } from '@future-agi/omega-sdk';
import type { OmegaAppOptions } from '@future-agi/omega-core';
import { errorSummary, isModelDown } from './errors.js';
import { runOptions, throwIfStopped } from './run.js';
import { dataInstruction, repositoryInput } from './prompts.js';
import { headlineSchema, jsonSchema } from './schemas.js';
import type { CrewConfig, Headline, HeadlineFacts } from './types.js';

function counted(value: number, singular: string, plural = `${singular}s`): string {
  return `${String(value)} ${value === 1 ? singular : plural}`;
}

function placeholders(facts: HeadlineFacts): Record<string, { count: number; text: string }> {
  const entries: [string, number, string, string?][] = [
    ['tested rollbacks', facts.counts.ready ?? facts.counts.tested ?? 0, 'tested rollback'],
    ['of these Git could not do', facts.counts.readyHard ?? 0, 'of these Git could not do', 'of these Git could not do'],
    ['changes checked', facts.counts.checked ?? 0, 'change checked', 'changes checked'],
    ['must not be pulled', facts.counts.brings_back ?? 0, 'must not be pulled', 'must not be pulled'],
    ['tangled', facts.counts.tangled ?? 0, 'tangled rollback'],
    ['needs a person', facts.counts.needsPerson ?? facts.counts.not_checked ?? 0, 'needs a person', 'need a person'],
    ['hours worked', facts.hours, 'hour worked', 'hours worked'],
    ['restarts', facts.restarts, 'restart'],
  ];
  return Object.fromEntries(entries.map(([name, count, singular, plural]) => [name, { count, text: counted(count, singular, plural) }]));
}

const numberWords = new Set(('zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen '
  + 'sixteen seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred hundreds thousand thousands '
  + 'million millions billion billions trillion trillions dozen dozens half halves quarter quarters couple pair pairs single double triple '
  + 'once twice thrice first second third fourth fifth sixth seventh eighth ninth tenth').split(' '));

function groundedClaims(text: string): boolean {
  let previous: string | undefined;
  for (const match of text.matchAll(/\{([^{}]+)\}/gu)) {
    const key = match[1];
    if (key === 'of these Git could not do' && previous !== 'tested rollbacks') return false;
    previous = key;
  }
  const prose = text.replace(/(\{tested rollbacks\})\s+(?:are|is) ready\b/gu, '$1').replace(/\{[^{}]*\}/gu, '');
  return !/\b(?:ready|tested|passed|pass|passes|verified|succeeded|works|all|every|each|none|any|nothing|everything)\b/iu.test(prose);
}

function render(text: string, facts: HeadlineFacts): string | undefined {
  if (!groundedClaims(text)) return undefined;
  if (/\p{N}|\u2014/u.test(text) || [
    /\b(?:proven|guaranteed|safe|production)\b/iu,
    /\bmerg(?:e[ds]?|ing)\b/iu, /\bdeploy(?:s|ed|ing|ment|ments)?\b/iu,
    /\breleas(?:e[ds]?|ing)\b/iu, /\bship(?:s|ped|ping|ment|ments)?\b/iu,
    /\bland(?:s|ed|ing)?\b/iu, /\bapprov(?:e[ds]?|ing|al|als)\b/iu,
    /\bfix(?:es|ed|ing)?\b/iu, /\broll(?:s|ed|ing)?[ -]?outs?\b/iu,
  ].some(pattern => pattern.test(text))
    || (text.match(/\p{L}+/gu) ?? []).some(word => numberWords.has(word.toLowerCase()))) return undefined;
  const names = text.match(/\bc-[\p{L}\p{N}_-]+/gu) ?? [];
  if (names.some(name => !facts.names.includes(name))) return undefined;
  const allowed = placeholders(facts);
  const replaced = text.replace(/\{([^{}]+)\}/gu, (_match: string, key: string) => {
    const item = Object.hasOwn(allowed, key) ? allowed[key] : undefined;
    if (!item || !Number.isFinite(item.count) || item.count <= 0) return '{invalid}';
    return item.text;
  });
  return /[{}]/u.test(replaced) ? undefined : replaced;
}

export function validHeadline(text: string, facts: HeadlineFacts): boolean {
  return ((facts.counts.ready ?? facts.counts.tested ?? 0) === 0 || text.includes('{tested rollbacks}'))
    && render(text, facts) !== undefined;
}

function oneSentence(text: string): boolean {
  const withoutDecimals = text.replace(/(\d)\.(?=\d)/gu, '$1');
  return !/[.!?]\s*\S/u.test(withoutDecimals) && !/[\r\n]/u.test(text);
}

export function templateHeadline(facts: HeadlineFacts): Headline {
  const tested = facts.counts.ready ?? facts.counts.tested;
  const headline = tested === undefined ? 'Rollback checks recorded' : waitingHeadline(tested, facts.counts.readyHard);
  return { headline, sentence: 'Nothing was merged.', source: 'template' };
}

function renderedHeadline(value: unknown, facts: HeadlineFacts): Headline | undefined {
  const parsed = headlineSchema.parse(value);
  if (!validHeadline(parsed.headline, facts)) return undefined;
  const headline = render(parsed.headline, facts);
  const sentence = render(parsed.sentence, facts);
  if (headline === undefined || sentence === undefined || headline.length > 140 || sentence.length > 240
    || !oneSentence(headline) || !oneSentence(sentence)) return undefined;
  return { headline, sentence, source: 'scribe' };
}

export async function writeHeadline(facts: HeadlineFacts, config: CrewConfig, options: OmegaAppOptions): Promise<Headline> {
  const fallback = templateHeadline(facts);
  if ((facts.counts.ready ?? facts.counts.tested ?? 0) === 0) return { ...fallback, reason: 'No tested rollbacks are ready' };
  let reason = 'Scribe output was refused: use grounded positive-count placeholders and respect the text limits';
  const app = createOmega({ ...options, agents: [agent({ name: 'scribe', model: config.model, tools: [],
    output: jsonSchema(headlineSchema, 'input'), instructions: `${dataInstruction} Write a plain headline of at most 140 characters and one sentence of at most 240 after replacement. The headline must contain {tested rollbacks}. Never write digits or number words. Use only the supplied placeholders with positive counts. Do not invent placeholders or change names. No em dash. Never say proven, guaranteed or safe. Outside placeholders do not say ready, tested, passed, pass, passes, verified, succeeded, works, all, every, each, none, any, nothing or everything. Only is ready or are ready directly after {tested rollbacks} is allowed. Use {of these Git could not do} only after {tested rollbacks} with no intervening placeholder. Good examples: "{tested rollbacks} are ready, {of these Git could not do}." and "{changes checked} in {hours worked}."` })] });
  const prompt = repositoryInput({ facts, placeholders: placeholders(facts) });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const result = await app.runJson('scribe', attempt === 0 ? prompt : `${prompt}\nThe previous answer was refused. The headline must contain {tested rollbacks}. Use only allowed positive-count placeholders, no digits or number words, and keep the rendered length limits.`, { ...runOptions(), maxRepairs: 0 });
      const rendered = renderedHeadline(result.value, facts);
      if (rendered) return rendered;
    } catch (error) {
      throwIfStopped();
      reason = errorSummary(error, config.apiKey);
      if (isModelDown(error)) return { ...fallback, reason };
    }
  }
  return { ...fallback, reason };
}
