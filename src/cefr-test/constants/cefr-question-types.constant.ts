import { CefrSkill } from '../types/cefr-test.type';

const { GRAMMAR, VOCABULARY } = CefrSkill;

export interface CefrQuestionTypeSpec {
  /** Matches screens Q01 to Q30 in the app. */
  type: number;
  name: string;
  skill: CefrSkill;
  /** What the writer must do, beyond the general rules. */
  rule: string;
  /** Correct sample. Its shape is the exact shape the app can draw. */
  example: {
    content: Record<string, unknown>;
    answer: Record<string, unknown>;
  };
}

export const CEFR_QUESTION_TYPES: readonly CefrQuestionTypeSpec[] = [
  {
    type: 1,
    name: 'Multiple choice',
    skill: GRAMMAR,
    rule: 'One sentence with one ___ blank and 4 options.',
    example: {
      content: {
        sentence: 'Domani mattina ___ il treno per Firenze alle 8:15.',
        options: ['prenderò', 'ho preso', 'prendevo', 'prendere'],
      },
      answer: { values: ['prenderò'] },
    },
  },
  {
    type: 2,
    name: 'Fill in the blanks',
    skill: VOCABULARY,
    rule: 'One sentence with exactly two ___ blanks and a bank of 4 words. values lists the words in blank order.',
    example: {
      content: {
        sentence:
          'Per arrivare in centro, devi ___ l’autobus 14 e ___ alla terza fermata.',
        bank: ['prendere', 'scendere', 'guidare', 'partire'],
      },
      answer: { values: ['prendere', 'scendere'] },
    },
  },
  {
    type: 3,
    name: 'Sentence unscrambling',
    skill: GRAMMAR,
    rule: '4 to 7 tiles that form one sentence. meaning is the English translation. No two tiles may be equal. orders lists EVERY order that is correct Italian.',
    example: {
      content: {
        meaning: 'On Sundays I always have breakfast at the bar.',
        tiles: ['La domenica', 'faccio', 'sempre', 'colazione', 'al bar'],
      },
      answer: {
        orders: [['La domenica', 'faccio', 'sempre', 'colazione', 'al bar']],
      },
    },
  },
  {
    type: 4,
    name: 'Directional ranking',
    skill: VOCABULARY,
    rule: '4 Italian words with one clear order (frequency, time, size, intensity). If two words could change places, do not use them. values lists them from top to bottom.',
    example: {
      content: {
        instruction:
          'Rank from least frequent (top) to most frequent (bottom):',
        topLabel: '0% · NEVER',
        bottomLabel: '100% · ALWAYS',
        items: ['mai', 'qualche volta', 'spesso', 'sempre'],
      },
      answer: { values: ['mai', 'qualche volta', 'spesso', 'sempre'] },
    },
  },
  {
    type: 5,
    name: 'Grouped categorization',
    skill: GRAMMAR,
    rule: '2 grammatical groups and 4 words. Each word fits only one group. For higher levels use harder groups, such as verbs followed by the congiuntivo or the indicativo. values gives the group of each word, in word order.',
    example: {
      content: {
        instruction:
          'Sort each Italian noun into its correct grammatical group:',
        buckets: ['Maschile (il / lo)', 'Femminile (la)'],
        words: ['problema', 'stazione', 'giorno', 'notte'],
      },
      answer: {
        values: [
          'Maschile (il / lo)',
          'Femminile (la)',
          'Maschile (il / lo)',
          'Femminile (la)',
        ],
      },
    },
  },
  {
    type: 6,
    name: 'Matching matrices',
    skill: VOCABULARY,
    rule: '4 Italian phrases on the left and their 4 English meanings on the right. values gives the meaning of each left phrase, in left order.',
    example: {
      content: {
        left: [
          'Quanto costa?',
          'Mi scusi',
          'Il conto, per favore',
          'Dov’è l’uscita?',
        ],
        right: [
          'How much is it?',
          'Excuse me',
          'The bill, please',
          'Where is the exit?',
        ],
      },
      answer: {
        values: [
          'How much is it?',
          'Excuse me',
          'The bill, please',
          'Where is the exit?',
        ],
      },
    },
  },
  {
    type: 7,
    name: 'Error spotting',
    skill: GRAMMAR,
    rule: 'One sentence cut into 4 to 6 segments, in reading order. Exactly one segment contains a grammar error.',
    example: {
      content: {
        segments: [
          'Ieri pomeriggio',
          'Maria ha telefonato',
          'al suo amico',
          'e lo ha invitato',
          'di venire a cena.',
        ],
      },
      answer: { values: ['di venire a cena.'] },
    },
  },
  {
    type: 8,
    name: 'Synonym matching',
    skill: VOCABULARY,
    rule: 'One Italian word, an example sentence using it and 4 Italian options. Only one option is a synonym in that sentence.',
    example: {
      content: {
        word: 'cominciare',
        example: 'La lezione sta per cominciare.',
        options: ['iniziare', 'finire', 'aspettare', 'dimenticare'],
      },
      answer: { values: ['iniziare'] },
    },
  },
  {
    type: 9,
    name: 'Word association chain',
    skill: VOCABULARY,
    rule: 'A chain of 4 Italian words where exactly one is null, plus 4 options. Use a fixed sequence. Every wrong option must come from a different topic.',
    example: {
      content: {
        chain: ['stazione', 'biglietto', null, 'partenza'],
        options: ['binario', 'forchetta', 'cuscino', 'quaderno'],
      },
      answer: { values: ['binario'] },
    },
  },
  {
    type: 10,
    name: 'Prefix-suffix blocks',
    skill: VOCABULARY,
    rule: 'A root, 3 prefixes and 3 suffixes. meaning is in English and names the word class. Only one prefix with one suffix may form a real Italian word with that meaning. values is [prefix, suffix].',
    example: {
      content: {
        meaning: 'the adverb “unhappily”',
        root: 'felice',
        prefixes: ['in-', 'ri-', 'dis-'],
        suffixes: ['-mente', '-zione', '-oso'],
      },
      answer: { values: ['in-', '-mente'] },
    },
  },
  {
    type: 11,
    name: 'Scrambled definition',
    skill: VOCABULARY,
    rule: 'An Italian word and its Italian definition cut into 4 short chunks with only one correct order.',
    example: {
      content: {
        word: 'la farmacia',
        tiles: ['Negozio', 'dove', 'si vendono', 'le medicine'],
      },
      answer: {
        orders: [['Negozio', 'dove', 'si vendono', 'le medicine']],
      },
    },
  },
  {
    type: 12,
    name: 'Root word analysis',
    skill: GRAMMAR,
    rule: 'An Italian word split into 2 to 4 morphemes, in order, plus 3 English meanings of the root. values is [root morpheme, meaning].',
    example: {
      content: {
        morphemes: ['ri-', 'scriv', '-ere'],
        options: [
          'to write (scrivere)',
          'to read (leggere)',
          'to repeat (ripetere)',
        ],
      },
      answer: { values: ['scriv', 'to write (scrivere)'] },
    },
  },
  {
    type: 13,
    name: 'Sentence completion grid',
    skill: GRAMMAR,
    rule: '3 rows. Each row has a sentence with one ___ blank and 3 choices. values lists the answers in row order.',
    example: {
      content: {
        rows: [
          { sentence: 'Tu dove ___ stasera?', choices: ['vai', 'vado', 'andate'] },
          {
            sentence: 'Noi ___ una pizza.',
            choices: ['mangiamo', 'mangia', 'mangi'],
          },
          {
            sentence: 'Loro ___ alle nove.',
            choices: ['partono', 'parte', 'partiamo'],
          },
        ],
      },
      answer: { values: ['vai', 'mangiamo', 'partono'] },
    },
  },
  {
    type: 14,
    name: 'Conjugation ladder',
    skill: GRAMMAR,
    rule: 'One verb and one tense with the 6 persons in order. Exactly 2 rows have choices (2 each); the other 4 have form. Pick a tense or mood that fits the level. values lists the 2 missing forms in row order.',
    example: {
      content: {
        verb: 'andare',
        tense: 'presente',
        rows: [
          { pronoun: 'io', form: 'vado' },
          { pronoun: 'tu', form: 'vai' },
          { pronoun: 'lui / lei', choices: ['va', 'anda'] },
          { pronoun: 'noi', form: 'andiamo' },
          { pronoun: 'voi', form: 'andate' },
          { pronoun: 'loro', choices: ['vanno', 'andano'] },
        ],
      },
      answer: { values: ['va', 'vanno'] },
    },
  },
  {
    type: 15,
    name: 'Cloze passage',
    skill: VOCABULARY,
    rule: 'A short message of 2 to 4 sentences with exactly three ___ blanks and a bank of 4 words. values lists the words in blank order.',
    example: {
      content: {
        sentence:
          'Ciao Giulia, sabato prossimo ___ una festa a casa mia. Se vuoi, ___ portare un dolce. Ti aspetto ___ otto!',
        bank: ['organizzo', 'puoi', 'alle', 'nelle'],
      },
      answer: { values: ['organizzo', 'puoi', 'alle'] },
    },
  },
  {
    type: 16,
    name: 'Idiom reconstruction',
    skill: VOCABULARY,
    rule: 'A real, common Italian expression cut into 3 to 7 tiles. meaning is in English, hint is the literal English translation. Idioms are allowed here.',
    example: {
      content: {
        meaning: 'Good luck!',
        hint: 'Into the mouth of the wolf',
        tiles: ['In', 'bocca', 'al', 'lupo'],
      },
      answer: { orders: [['In', 'bocca', 'al', 'lupo']] },
    },
  },
  {
    type: 17,
    name: 'Structural skeleton',
    skill: GRAMMAR,
    rule: '3 slots with Italian grammar labels. One slot has fixed text, two are open. 4 options, 2 for each open slot; slot is the 0-based index of the open slot. meaning is the English sentence. values lists the 2 answers in slot order.',
    example: {
      content: {
        meaning: 'She arrived',
        slots: [
          { label: 'SOGGETTO', fixed: 'Lei' },
          { label: 'AUSILIARE' },
          { label: 'PARTICIPIO' },
        ],
        options: [
          { text: 'è', slot: 1 },
          { text: 'ha', slot: 1 },
          { text: 'arrivata', slot: 2 },
          { text: 'arrivato', slot: 2 },
        ],
      },
      answer: { values: ['è', 'arrivata'] },
    },
  },
  {
    type: 18,
    name: 'False cognate',
    skill: VOCABULARY,
    rule: 'An Italian sentence split into before, word and after, where word looks like an English word with another meaning. 3 English options: the true meaning, the false friend and one more.',
    example: {
      content: {
        before: '',
        word: 'Attualmente',
        after: ' lavoro in un ufficio a Milano.',
        options: [
          'Currently / At the moment',
          'Actually / In fact',
          'Eventually / Later on',
        ],
      },
      answer: { values: ['Currently / At the moment'] },
    },
  },
  {
    type: 19,
    name: 'Prefix-root matching',
    skill: VOCABULARY,
    rule: '4 prefixes on the left and 4 Italian words on the right. Only one complete pairing may give four real Italian words. values gives the word for each prefix, in left order.',
    example: {
      content: {
        left: ['ri-', 'in-', 's-', 'dis-'],
        right: ['fare', 'utile', 'contento', 'ordine'],
      },
      answer: { values: ['fare', 'utile', 'contento', 'ordine'] },
    },
  },
  {
    type: 20,
    name: 'Preposition gap fills',
    skill: GRAMMAR,
    rule: '3 short rows. Each row has a phrase with one ___ blank for a preposition and 3 choices. The phrase must make only one preposition possible. values lists the answers in row order.',
    example: {
      content: {
        rows: [
          { sentence: 'Vado ___ Roma', choices: ['a', 'in', 'su'] },
          { sentence: 'Abito ___ Italia', choices: ['in', 'a', 'su'] },
          {
            sentence: 'Il libro è ___ tavolo',
            choices: ['sul', 'al', 'dal'],
          },
        ],
      },
      answer: { values: ['a', 'in', 'sul'] },
    },
  },
  {
    type: 21,
    name: 'Register identification',
    skill: VOCABULARY,
    rule: 'A short Italian message in quote and 3 registers. sub is a short English explanation that does not give the answer away.',
    example: {
      content: {
        quote:
          'Gentile Signora Bianchi, Le scrivo per confermare il nostro appuntamento di giovedì.',
        options: [
          { text: 'Formale (Lei)', sub: 'Professional / respectful' },
          { text: 'Informale (Tu)', sub: 'Friends & family' },
          { text: 'Colloquiale / Slang', sub: 'Casual spoken' },
        ],
      },
      answer: { values: ['Formale (Lei)'] },
    },
  },
  {
    type: 22,
    name: 'Collocation pairing',
    skill: VOCABULARY,
    rule: '3 Italian verbs on the left and 3 noun partners on the right. Each verb goes naturally with only one of the nouns shown. values gives the noun for each verb, in left order.',
    example: {
      content: {
        left: ['prendere', 'fare', 'avere'],
        right: ['un caffè', 'una passeggiata', 'fretta'],
      },
      answer: { values: ['un caffè', 'una passeggiata', 'fretta'] },
    },
  },
  {
    type: 23,
    name: 'Relative pronoun',
    skill: GRAMMAR,
    rule: 'One sentence with one ___ blank for the word that links two clauses, and 4 options.',
    example: {
      content: {
        sentence: 'Il libro ___ ho comprato ieri è molto bello.',
        options: ['che', 'cui', 'chi', 'dove'],
      },
      answer: { values: ['che'] },
    },
  },
  {
    type: 24,
    name: 'Boundary segmentation',
    skill: GRAMMAR,
    rule: 'An Italian phrase without spaces, cut into 5 to 10 pieces in order. At least one word must be cut into two pieces, so that not every gap is a word break. Avoid apostrophes. values lists the real words in order.',
    example: {
      content: {
        segments: ['vor', 'rei', 'un', 'bigl', 'ietto', 'di', 'andata'],
      },
      answer: { values: ['vorrei', 'un', 'biglietto', 'di', 'andata'] },
    },
  },
  {
    type: 25,
    name: 'Summarization',
    skill: GRAMMAR,
    rule: 'A short Italian text that can be summarised in 2 to 8 Italian words. sample is a model summary; keyPoints lists 1 to 3 facts, in English, that a correct summary must contain.',
    example: {
      content: {
        source:
          'Avviso: La biblioteca comunale resterà chiusa venerdì 15 maggio per lavori di manutenzione.',
      },
      answer: {
        sample: 'La biblioteca è chiusa venerdì.',
        keyPoints: ['the library is closed', 'on Friday 15 May'],
      },
    },
  },
  {
    type: 26,
    name: 'Modal verb precision',
    skill: GRAMMAR,
    rule: 'One sentence with one ___ blank and 3 modal verb forms (dovere, potere, volere). sub gives the general meaning in English. The sentence must make only one possible.',
    example: {
      content: {
        sentence: 'Ho finito i soldi: ___ andare in banca subito.',
        options: [
          { text: 'devo', sub: 'Obligation (dovere)' },
          { text: 'posso', sub: 'Ability / Permission (potere)' },
          { text: 'voglio', sub: 'Desire (volere)' },
        ],
      },
      answer: { values: ['devo'] },
    },
  },
  {
    type: 27,
    name: 'Comparative analysis',
    skill: GRAMMAR,
    rule: 'Two things with one short value each, a sentence with one ___ blank comparing them and 3 options. The values must make only one option true.',
    example: {
      content: {
        left: 'TRENO',
        leftValue: '1h 10m',
        right: 'AUTOBUS',
        rightValue: '2h 30m',
        sentence: 'Il treno è ___ dell’autobus.',
        options: ['più veloce', 'meno veloce', 'più lento'],
      },
      answer: { values: ['più veloce'] },
    },
  },
  {
    type: 28,
    name: 'Synonym-antonym matrix',
    skill: VOCABULARY,
    rule: 'One Italian word, 3 possible synonyms and 3 possible antonyms. Exactly one of each is right. values is [synonym, antonym].',
    example: {
      content: {
        word: 'facile',
        synonyms: ['semplice', 'caro', 'lento'],
        antonyms: ['difficile', 'leggero', 'chiaro'],
      },
      answer: { values: ['semplice', 'difficile'] },
    },
  },
  {
    type: 29,
    name: 'Discourse marker',
    skill: VOCABULARY,
    rule: 'One sentence with one ___ blank for a connector and 4 options.',
    example: {
      content: {
        sentence: 'Piove molto forte oggi; ___ prendo l’ombrello.',
        options: ['quindi', 'però', 'inoltre', 'invece'],
      },
      answer: { values: ['quindi'] },
    },
  },
  {
    type: 30,
    name: 'Sentence transformation',
    skill: GRAMMAR,
    rule: 'An informal Italian sentence (tu) that the student rewrites in the formal register (Lei). sample is the model answer; keyPoints lists, in English, the 1 to 3 changes that must be made.',
    example: {
      content: { source: 'Scusa, puoi ripetere il tuo numero?' },
      answer: {
        sample: 'Mi scusi, può ripetere il Suo numero?',
        keyPoints: ['scusa becomes scusi', 'puoi becomes può', 'tuo becomes Suo'],
      },
    },
  },
];
