import { createHash, randomInt } from 'node:crypto';

type Json = Record<string, unknown>;

/** The answer sent back by the AI does not fit the question. */
export class InvalidCefrQuestionError extends Error {}

export type CefrQuestionAnswer =
  | { values: string[] }
  | { orders: string[][] }
  | { sample: string; keyPoints: string[] };

interface BuiltContent {
  /** Only the fields the app needs, so an answer can never leak through. */
  content: Json;
  /** Allowed choices for every position of answer.values. */
  choices?: string[][];
  /** Every value must be used at most once. */
  distinct?: boolean;
  /** List shown to the student, when showing it in answer order is a leak. */
  shown?: string[];
  tiles?: string[];
  segments?: string[];
}

const fail = (message: string): never => {
  throw new InvalidCefrQuestionError(message);
};

export const asJson = (value: unknown): Json =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Json)
    : fail('object expected');

export const normalizeCefrText = (value: string): string =>
  value
    .normalize('NFC')
    .replace(/[’‘`]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

const text = (value: unknown, name: string, max = 400): string => {
  const result = typeof value === 'string' ? value.trim() : '';
  if (!result || result.length > max) fail(`${name} is missing or too long`);
  return result;
};

const array = (
  value: unknown,
  name: string,
  min: number,
  max = min,
): unknown[] => {
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    return fail(`${name} has the wrong size`);
  }
  return value as unknown[];
};

const unique = (values: string[], name: string): string[] => {
  if (new Set(values.map(normalizeCefrText)).size !== values.length) {
    fail(`${name} has repeated entries`);
  }
  return values;
};

const texts = (
  value: unknown,
  name: string,
  min: number,
  max = min,
): string[] =>
  unique(
    array(value, name, min, max).map((entry) => text(entry, name, 160)),
    name,
  );

const shuffle = <T>(values: T[]): T[] => {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = randomInt(index + 1);
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
};

const sentence = (value: unknown, blanks: number): string => {
  const result = text(value, 'sentence', 600).replace(/_{3,}/g, '___');
  if (result.split('___').length - 1 !== blanks) {
    fail(`sentence needs ${blanks} blank(s)`);
  }
  return result;
};

const optionsWithSub = (value: unknown, count: number) => {
  const options = array(value, 'options', count).map((entry) => {
    const option = asJson(entry);
    return {
      text: text(option.text, 'option', 160),
      sub: text(option.sub, 'option sub', 160),
    };
  });
  unique(
    options.map((option) => option.text),
    'options',
  );
  return shuffle(options);
};

const buildContent = (type: number, raw: Json): BuiltContent => {
  switch (type) {
    case 1:
    case 23:
    case 29: {
      const options = shuffle(texts(raw.options, 'options', 4));
      return {
        content: { sentence: sentence(raw.sentence, 1), options },
        choices: [options],
      };
    }
    case 2:
    case 15: {
      const blanks = type === 2 ? 2 : 3;
      const bank = shuffle(texts(raw.bank, 'bank', 4));
      return {
        content: { sentence: sentence(raw.sentence, blanks), bank },
        choices: Array.from({ length: blanks }, () => bank),
        distinct: true,
      };
    }
    case 3: {
      const tiles = shuffle(texts(raw.tiles, 'tiles', 4, 7));
      return {
        content: { meaning: text(raw.meaning, 'meaning'), tiles },
        tiles,
      };
    }
    case 4: {
      const items = shuffle(texts(raw.items, 'items', 4));
      return {
        content: {
          instruction: text(raw.instruction, 'instruction', 160),
          topLabel: text(raw.topLabel, 'topLabel', 40),
          bottomLabel: text(raw.bottomLabel, 'bottomLabel', 40),
          items,
        },
        choices: items.map(() => items),
        distinct: true,
        shown: items,
      };
    }
    case 5: {
      const buckets = texts(raw.buckets, 'buckets', 2);
      const words = texts(raw.words, 'words', 4);
      return {
        content: {
          instruction: text(raw.instruction, 'instruction', 160),
          buckets,
          words,
        },
        choices: words.map(() => buckets),
      };
    }
    case 6:
    case 19:
    case 22: {
      const count = type === 22 ? 3 : 4;
      const left = texts(raw.left, 'left', count);
      const right = shuffle(texts(raw.right, 'right', count));
      return {
        content: { left, right },
        choices: left.map(() => right),
        distinct: true,
        shown: right,
      };
    }
    case 7: {
      const segments = texts(raw.segments, 'segments', 4, 6);
      return { content: { segments }, choices: [segments] };
    }
    case 8: {
      const options = shuffle(texts(raw.options, 'options', 4));
      return {
        content: {
          word: text(raw.word, 'word', 80),
          example: text(raw.example, 'example'),
          options,
        },
        choices: [options],
      };
    }
    case 9: {
      const chain = array(raw.chain, 'chain', 4).map((entry) =>
        entry === null ? null : text(entry, 'chain', 80),
      );
      if (chain.filter((entry) => entry === null).length !== 1) {
        fail('chain needs one missing link');
      }
      const options = shuffle(texts(raw.options, 'options', 4));
      return { content: { chain, options }, choices: [options] };
    }
    case 10: {
      const prefixes = shuffle(texts(raw.prefixes, 'prefixes', 3));
      const suffixes = shuffle(texts(raw.suffixes, 'suffixes', 3));
      return {
        content: {
          meaning: text(raw.meaning, 'meaning', 160),
          root: text(raw.root, 'root', 80),
          prefixes,
          suffixes,
        },
        choices: [prefixes, suffixes],
      };
    }
    case 11: {
      const tiles = shuffle(texts(raw.tiles, 'tiles', 4));
      return { content: { word: text(raw.word, 'word', 80), tiles }, tiles };
    }
    case 12: {
      const morphemes = texts(raw.morphemes, 'morphemes', 2, 4);
      const options = shuffle(texts(raw.options, 'options', 3));
      return {
        content: { morphemes, options },
        choices: [morphemes, options],
      };
    }
    case 13:
    case 20: {
      const rows = array(raw.rows, 'rows', 3).map((entry) => {
        const row = asJson(entry);
        return {
          sentence: sentence(row.sentence, 1),
          choices: shuffle(texts(row.choices, 'choices', 3)),
        };
      });
      return { content: { rows }, choices: rows.map((row) => row.choices) };
    }
    case 14: {
      const choices: string[][] = [];
      const rows = array(raw.rows, 'rows', 6).map((entry) => {
        const row = asJson(entry);
        const pronoun = text(row.pronoun, 'pronoun', 20);
        if (row.choices === undefined || row.choices === null) {
          return { pronoun, form: text(row.form, 'form', 60) };
        }
        const rowChoices = shuffle(texts(row.choices, 'choices', 2));
        choices.push(rowChoices);
        return { pronoun, choices: rowChoices };
      });
      if (choices.length !== 2) fail('two rows need choices');
      return {
        content: {
          verb: text(raw.verb, 'verb', 60),
          tense: text(raw.tense, 'tense', 60),
          rows,
        },
        choices,
      };
    }
    case 16: {
      const tiles = shuffle(texts(raw.tiles, 'tiles', 3, 7));
      return {
        content: {
          meaning: text(raw.meaning, 'meaning', 160),
          hint: text(raw.hint, 'hint', 160),
          tiles,
        },
        tiles,
      };
    }
    case 17: {
      const slots = array(raw.slots, 'slots', 3).map((entry) => {
        const slot = asJson(entry);
        const label = text(slot.label, 'label', 40);
        return slot.fixed === undefined || slot.fixed === null
          ? { label }
          : { label, fixed: text(slot.fixed, 'fixed', 80) };
      });
      const open = slots.flatMap((slot, index) =>
        'fixed' in slot ? [] : [index],
      );
      if (open.length !== 2) fail('two slots must be open');
      const options = shuffle(
        array(raw.options, 'options', 4).map((entry) => {
          const option = asJson(entry);
          return {
            text: text(option.text, 'option', 80),
            slot: Number(option.slot),
          };
        }),
      );
      const choices = open.map((slot) =>
        unique(
          options
            .filter((option) => option.slot === slot)
            .map((option) => option.text),
          'options',
        ),
      );
      if (choices.some((entries) => entries.length !== 2)) {
        fail('each open slot needs two options');
      }
      return {
        content: { meaning: text(raw.meaning, 'meaning'), slots, options },
        choices,
      };
    }
    case 18: {
      const part = (value: unknown) =>
        typeof value === 'string' ? value.slice(0, 300) : '';
      const options = shuffle(texts(raw.options, 'options', 3));
      const before = part(raw.before);
      const after = part(raw.after);
      if (!before.trim() && !after.trim()) fail('sentence is missing');
      return {
        content: { before, word: text(raw.word, 'word', 80), after, options },
        choices: [options],
      };
    }
    case 21: {
      const options = optionsWithSub(raw.options, 3);
      return {
        content: { quote: text(raw.quote, 'quote', 600), options },
        choices: [options.map((option) => option.text)],
      };
    }
    case 24: {
      const segments = array(raw.segments, 'segments', 5, 10).map((entry) =>
        text(entry, 'segment', 30),
      );
      if (segments.some((segment) => /[\s'’]/.test(segment))) {
        fail('segments cannot contain spaces or apostrophes');
      }
      return { content: { segments }, segments };
    }
    case 25:
    case 30:
      return { content: { source: text(raw.source, 'source', 600) } };
    case 26: {
      const options = optionsWithSub(raw.options, 3);
      return {
        content: { sentence: sentence(raw.sentence, 1), options },
        choices: [options.map((option) => option.text)],
      };
    }
    case 27: {
      const options = shuffle(texts(raw.options, 'options', 3));
      return {
        content: {
          left: text(raw.left, 'left', 40),
          leftValue: text(raw.leftValue, 'leftValue', 40),
          right: text(raw.right, 'right', 40),
          rightValue: text(raw.rightValue, 'rightValue', 40),
          sentence: sentence(raw.sentence, 1),
          options,
        },
        choices: [options],
      };
    }
    case 28: {
      const synonyms = shuffle(texts(raw.synonyms, 'synonyms', 3));
      const antonyms = shuffle(texts(raw.antonyms, 'antonyms', 3));
      return {
        content: { word: text(raw.word, 'word', 80), synonyms, antonyms },
        choices: [synonyms, antonyms],
      };
    }
    default:
      return fail(`unknown question type ${type}`);
  }
};

const pick = (value: unknown, allowed: string[]): string => {
  const wanted = normalizeCefrText(text(value, 'answer', 160));
  return (
    allowed.find((entry) => normalizeCefrText(entry) === wanted) ??
    fail('answer is not one of the choices')
  );
};

const same = (left: string[], right: string[]): boolean =>
  left.length === right.length &&
  left.every((entry, index) => entry === right[index]);

const parseAnswer = (built: BuiltContent, raw: Json): CefrQuestionAnswer => {
  const { choices, tiles, segments } = built;
  if (tiles) {
    const orders = array(raw.orders, 'orders', 1, 12).map((entry) =>
      unique(
        array(entry, 'order', tiles.length).map((tile) => pick(tile, tiles)),
        'order',
      ),
    );
    return { orders };
  }
  if (segments) {
    const words = array(raw.values, 'values', 2, segments.length).map((word) =>
      text(word, 'word', 60),
    );
    const breaks = (parts: string[]) => {
      let length = 0;
      return parts.map((part) => (length += part.length));
    };
    if (
      normalizeCefrText(words.join('')) !== normalizeCefrText(segments.join(''))
    ) {
      fail('words do not match the segments');
    }
    const gaps = new Set(breaks(segments));
    if (
      words.length === segments.length ||
      breaks(words).some((end) => !gaps.has(end))
    ) {
      fail('word breaks do not match the segments');
    }
    return { values: words };
  }
  if (choices) {
    const values = array(raw.values, 'values', choices.length).map(
      (value, index) => pick(value, choices[index]),
    );
    return { values: built.distinct ? unique(values, 'values') : values };
  }
  return {
    sample: text(raw.sample, 'sample'),
    keyPoints: texts(raw.keyPoints, 'keyPoints', 1, 3),
  };
};

/** Validates one AI question and mixes its options. Throws when unusable. */
export const createCefrQuestion = (
  type: number,
  rawContent: Json,
  rawAnswer: Json,
): { content: Json; answer: CefrQuestionAnswer } => {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const built = buildContent(type, rawContent);
    const answer = parseAnswer(built, rawAnswer);
    const { shown, tiles } = built;
    const alreadySolved =
      ('orders' in answer &&
        answer.orders.some((order) => same(order, tiles ?? []))) ||
      ('values' in answer && !!shown && same(answer.values, shown));
    if (!alreadySolved) return { content: built.content, answer };
  }
  return fail('question could not be mixed');
};

/**
 * Compares the checker's own solution with the saved answer. Returns the
 * answer to store, or null when they disagree.
 */
export const reconcileCefrAnswer = (
  content: Json,
  answer: CefrQuestionAnswer,
  checkerAnswer: Json,
): CefrQuestionAnswer | null => {
  if ('sample' in answer) return answer;
  if ('values' in answer) {
    const values = Array.isArray(checkerAnswer.values)
      ? checkerAnswer.values.map((value) => normalizeCefrText(String(value)))
      : [];
    return same(answer.values.map(normalizeCefrText), values) ? answer : null;
  }
  try {
    const tiles = content.tiles as string[];
    const checked = parseAnswer({ content, tiles }, checkerAnswer);
    if (!('orders' in checked)) return null;
    const key = (order: string[]) => JSON.stringify(order);
    const known = new Set(answer.orders.map(key));
    if (!checked.orders.some((order) => known.has(key(order)))) return null;
    // Any order the checker also accepts must count as correct for students.
    const extra = checked.orders.filter((order) => !known.has(key(order)));
    return { orders: [...answer.orders, ...extra] };
  } catch (error) {
    if (error instanceof InvalidCefrQuestionError) return null;
    throw error;
  }
};

const collectTexts = (value: unknown): string[] => {
  if (typeof value === 'string') return [normalizeCefrText(value)];
  if (value && typeof value === 'object') {
    return Object.values(value).flatMap(collectTexts);
  }
  return [];
};

/** The same question gives the same hash, however its options are mixed. */
export const hashCefrQuestion = (type: number, content: Json): string =>
  createHash('sha256')
    .update(JSON.stringify([type, ...collectTexts(content).sort()]))
    .digest('hex');

/** Returns null for a written answer, which the AI has to grade. */
export const markCefrAnswer = (
  answer: CefrQuestionAnswer,
  response: { values?: string[]; text?: string },
): boolean | null => {
  if ('sample' in answer) return response.text?.trim() ? null : false;
  const given = (response.values ?? []).map(normalizeCefrText);
  const accepted = 'orders' in answer ? answer.orders : [answer.values];
  return accepted.some((entry) => same(entry.map(normalizeCefrText), given));
};
