export const caseLabels = [
  "Именительный", "Родительный", "Дательный", "Винительный", "Творительный", "Предложный",
] as const;

export type Gender = "masculine" | "feminine" | "neuter";
export type AccusativeEnding = string | readonly [inanimate: string, animate: string];
export type CaseEndings = readonly [
  nominative: string, genitive: string, dative: string,
  accusative: AccusativeEnding, instrumental: string, prepositional: string,
];

interface Example {
  id: string;
  /** A real lemma the writer can choose as the inflection model. */
  example: string;
  /** Remove this suffix from the lemma before appending the endings. Empty retains the whole lemma. */
  ending: string;
  /** Several models may apply to the same spelling, depending on stress or stem alternation. */
  accepts: RegExp;
}

export interface NounParadigm extends Example {
  genders: readonly Gender[];
  singular: CaseEndings;
  plural: CaseEndings;
}

// More specific examples precede general ones that accept the same suffix.
export const nounParadigms: readonly NounParadigm[] = [
  {
    id: "citizen", example: "горожанин", ending: "ин", accepts: /[ая]нин$/iu, genders: ["masculine"],
    singular: ["ин", "ина", "ину", ["ин", "ина"], "ином", "ине"],
    plural: ["е", "", "ам", ["е", ""], "ами", "ах"],
  },
  {
    id: "spaniard", example: "испанец", ending: "ец", accepts: /[бвгджзклмнпрстфхцчшщ]ец$/iu, genders: ["masculine"],
    singular: ["ец", "ца", "цу", ["ец", "ца"], "цем", "це"],
    plural: ["цы", "цев", "цам", ["цы", "цев"], "цами", "цах"],
  },
  {
    id: "korean", example: "кореец", ending: "ец", accepts: /[аеи]ец$/iu, genders: ["masculine"],
    singular: ["ец", "йца", "йцу", ["ец", "йца"], "йцем", "йце"],
    plural: ["йцы", "йцев", "йцам", ["йцы", "йцев"], "йцами", "йцах"],
  },
  {
    id: "woman-iyka", example: "австрийка", ending: "йка", accepts: /ийка$/iu, genders: ["feminine"],
    singular: ["йка", "йки", "йке", "йку", "йкой", "йке"],
    plural: ["йки", "ек", "йкам", ["йки", "ек"], "йками", "йках"],
  },
  {
    id: "woman-ka", example: "горожанка", ending: "ка", accepts: /[бвдзлмнпрстф]ка$/iu, genders: ["feminine"],
    singular: ["ка", "ки", "ке", "ку", "кой", "ке"],
    plural: ["ки", "ок", "кам", ["ки", "ок"], "ками", "ках"],
  },
  {
    id: "siberian", example: "сибирячка", ending: "ка", accepts: /[жчшщ]ка$/iu, genders: ["feminine"],
    singular: ["ка", "ки", "ке", "ку", "кой", "ке"],
    plural: ["ки", "ек", "кам", ["ки", "ек"], "ками", "ках"],
  },
  {
    id: "genius", example: "гений", ending: "ий", accepts: /ий$/iu, genders: ["masculine"],
    singular: ["ий", "ия", "ию", ["ий", "ия"], "ием", "ии"],
    plural: ["ии", "иев", "иям", ["ии", "иев"], "иями", "иях"],
  },
  {
    id: "table", example: "стол", ending: "", accepts: /[бвдзлмнпрстф]$/iu, genders: ["masculine"],
    singular: ["", "а", "у", ["", "а"], "ом", "е"],
    plural: ["ы", "ов", "ам", ["ы", "ов"], "ами", "ах"],
  },
  {
    id: "lesson", example: "урок", ending: "", accepts: /[гкх]$/iu, genders: ["masculine"],
    singular: ["", "а", "у", ["", "а"], "ом", "е"],
    plural: ["и", "ов", "ам", ["и", "ов"], "ами", "ах"],
  },
  {
    id: "cloak", example: "плащ", ending: "", accepts: /[жчшщ]$/iu, genders: ["masculine"],
    singular: ["", "а", "у", ["", "а"], "ом", "е"],
    plural: ["и", "ей", "ам", ["и", "ей"], "ами", "ах"],
  },
  {
    id: "comrade", example: "товарищ", ending: "", accepts: /[жчшщ]$/iu, genders: ["masculine"],
    singular: ["", "а", "у", ["", "а"], "ем", "е"],
    plural: ["и", "ей", "ам", ["и", "ей"], "ами", "ах"],
  },
  {
    id: "hero", example: "герой", ending: "й", accepts: /[аеиоуыэюяё]й$/iu, genders: ["masculine"],
    singular: ["й", "я", "ю", ["й", "я"], "ем", "е"],
    plural: ["и", "ев", "ям", ["и", "ев"], "ями", "ях"],
  },
  {
    id: "guest", example: "гость", ending: "ь", accepts: /[бвдзлмнпрстф]ь$/iu, genders: ["masculine"],
    singular: ["ь", "я", "ю", ["ь", "я"], "ем", "е"],
    plural: ["и", "ей", "ям", ["и", "ей"], "ями", "ях"],
  },
  {
    id: "linden", example: "липа", ending: "а", accepts: /[бвдзлмнпрстф]а$/iu, genders: ["feminine", "masculine"],
    singular: ["а", "ы", "е", "у", "ой", "е"],
    plural: ["ы", "", "ам", ["ы", ""], "ами", "ах"],
  },
  {
    id: "book", example: "книга", ending: "а", accepts: /[гкх]а$/iu, genders: ["feminine", "masculine"],
    singular: ["а", "и", "е", "у", "ой", "е"],
    plural: ["и", "", "ам", ["и", ""], "ами", "ах"],
  },
  {
    id: "pear", example: "груша", ending: "а", accepts: /[жшчщ]а$/iu, genders: ["feminine", "masculine"],
    singular: ["а", "и", "е", "у", "ей", "е"],
    plural: ["и", "", "ам", ["и", ""], "ами", "ах"],
  },
  {
    id: "singer", example: "певица", ending: "а", accepts: /ица$/iu, genders: ["feminine"],
    singular: ["а", "ы", "е", "у", "ей", "е"],
    plural: ["ы", "", "ам", ["ы", ""], "ами", "ах"],
  },
  {
    id: "line", example: "линия", ending: "ия", accepts: /ия$/iu, genders: ["feminine", "masculine"],
    singular: ["ия", "ии", "ии", "ию", "ией", "ии"],
    plural: ["ии", "ий", "иям", ["ии", "ий"], "иями", "иях"],
  },
  {
    id: "fairy", example: "фея", ending: "я", accepts: /[аеёоуэюя]я$/iu, genders: ["feminine", "masculine"],
    singular: ["я", "и", "е", "ю", "ей", "е"],
    plural: ["и", "й", "ям", ["и", "й"], "ями", "ях"],
  },
  {
    id: "week", example: "неделя", ending: "я", accepts: /[бвдзлмнпрстф]я$/iu, genders: ["feminine", "masculine"],
    singular: ["я", "и", "е", "ю", "ей", "е"],
    plural: ["и", "ь", "ям", ["и", "ь"], "ями", "ях"],
  },
  {
    id: "notebook", example: "тетрадь", ending: "ь", accepts: /[бвдзлмнпрстф]ь$/iu, genders: ["feminine"],
    singular: ["ь", "и", "и", "ь", "ью", "и"],
    plural: ["и", "ей", "ям", ["и", "ей"], "ями", "ях"],
  },
  {
    id: "night", example: "ночь", ending: "ь", accepts: /[жчшщ]ь$/iu, genders: ["feminine"],
    singular: ["ь", "и", "и", "ь", "ью", "и"],
    plural: ["и", "ей", "ам", ["и", "ей"], "ами", "ах"],
  },
  {
    id: "word", example: "слово", ending: "о", accepts: /о$/iu, genders: ["neuter"],
    singular: ["о", "а", "у", "о", "ом", "е"],
    plural: ["а", "", "ам", ["а", ""], "ами", "ах"],
  },
  {
    id: "building", example: "здание", ending: "ие", accepts: /ие$/iu, genders: ["neuter"],
    singular: ["ие", "ия", "ию", "ие", "ием", "ии"],
    plural: ["ия", "ий", "иям", ["ия", "ий"], "иями", "иях"],
  },
  {
    id: "field", example: "поле", ending: "е", accepts: /[бвдзлмнпрстф]е$/iu, genders: ["neuter"],
    singular: ["е", "я", "ю", "е", "ем", "е"],
    plural: ["я", "ей", "ям", ["я", "ей"], "ями", "ях"],
  },
  {
    id: "indeclinable", example: "пальто", ending: "", accepts: /[а-яё]$/iu, genders: ["masculine", "feminine", "neuter"],
    singular: ["", "", "", "", "", ""],
    plural: ["", "", "", "", "", ""],
  },
];

export interface AdjectiveParadigm extends Example {
  masculine: CaseEndings;
  feminine: CaseEndings;
  neuter: CaseEndings;
  plural: CaseEndings;
}

const hardFeminine: CaseEndings = ["ая", "ой", "ой", "ую", "ой", "ой"];
const hardPlural: CaseEndings = ["ые", "ых", "ым", ["ые", "ых"], "ыми", "ых"];
const mixedPlural: CaseEndings = ["ие", "их", "им", ["ие", "их"], "ими", "их"];

export const adjectiveParadigms: readonly AdjectiveParadigm[] = [
  {
    id: "new", example: "новый", ending: "ый", accepts: /ый$/iu,
    masculine: ["ый", "ого", "ому", ["ый", "ого"], "ым", "ом"],
    feminine: hardFeminine,
    neuter: ["ое", "ого", "ому", "ое", "ым", "ом"],
    plural: hardPlural,
  },
  {
    id: "large", example: "большой", ending: "ой", accepts: /[гкхжчшщ]ой$/iu,
    masculine: ["ой", "ого", "ому", ["ой", "ого"], "им", "ом"],
    feminine: hardFeminine,
    neuter: ["ое", "ого", "ому", "ое", "им", "ом"],
    plural: mixedPlural,
  },
  {
    id: "young", example: "молодой", ending: "ой", accepts: /[бвдзлмнпрстфц]ой$/iu,
    masculine: ["ой", "ого", "ому", ["ой", "ого"], "ым", "ом"],
    feminine: hardFeminine,
    neuter: ["ое", "ого", "ому", "ое", "ым", "ом"],
    plural: hardPlural,
  },
  {
    id: "quiet", example: "тихий", ending: "ий", accepts: /[гкх]ий$/iu,
    masculine: ["ий", "ого", "ому", ["ий", "ого"], "им", "ом"],
    feminine: hardFeminine,
    neuter: ["ое", "ого", "ому", "ое", "им", "ом"],
    plural: mixedPlural,
  },
  {
    id: "fresh", example: "свежий", ending: "ий", accepts: /[жчшщ]ий$/iu,
    masculine: ["ий", "его", "ему", ["ий", "его"], "им", "ем"],
    feminine: ["ая", "ей", "ей", "ую", "ей", "ей"],
    neuter: ["ее", "его", "ему", "ее", "им", "ем"],
    plural: mixedPlural,
  },
  {
    id: "blue", example: "синий", ending: "ий", accepts: /[бвдзлмнпрстф]ий$/iu,
    masculine: ["ий", "его", "ему", ["ий", "его"], "им", "ем"],
    feminine: ["яя", "ей", "ей", "юю", "ей", "ей"],
    neuter: ["ее", "его", "ему", "ее", "им", "ем"],
    plural: mixedPlural,
  },
  {
    id: "fox", example: "лисий", ending: "ий", accepts: /[а-яё]ий$/iu,
    masculine: ["ий", "ьего", "ьему", ["ий", "ьего"], "ьим", "ьем"],
    feminine: ["ья", "ьей", "ьей", "ью", "ьей", "ьей"],
    neuter: ["ье", "ьего", "ьему", "ье", "ьим", "ьем"],
    plural: ["ьи", "ьих", "ьим", ["ьи", "ьих"], "ьими", "ьих"],
  },
];

type SixPersons = readonly [
  firstSingular: string, secondSingular: string, thirdSingular: string,
  firstPlural: string, secondPlural: string, thirdPlural: string,
];

export const personLabels: SixPersons = [
  "1-е лицо, ед. ч.", "2-е лицо, ед. ч.", "3-е лицо, ед. ч.",
  "1-е лицо, мн. ч.", "2-е лицо, мн. ч.", "3-е лицо, мн. ч.",
];

export const futureAuxiliaries: SixPersons = ["буду", "будешь", "будет", "будем", "будете", "будут"];

export interface VerbParadigm extends Example {
  conjugation: 1 | 2;
  /** Present for an imperfective or simple future for a perfective. Strip reflexive -ся/-сь first. */
  personal: SixPersons;
  past: readonly [masculine: string, feminine: string, neuter: string, plural: string];
  imperative: readonly [singular: string, plural: string];
}

export const verbParadigms: readonly VerbParadigm[] = [
  {
    id: "draw", example: "рисовать", ending: "овать", accepts: /овать$/iu, conjugation: 1,
    personal: ["ую", "уешь", "ует", "уем", "уете", "уют"],
    past: ["овал", "овала", "овало", "овали"], imperative: ["уй", "уйте"],
  },
  {
    id: "dance", example: "танцевать", ending: "евать", accepts: /евать$/iu, conjugation: 1,
    personal: ["ую", "уешь", "ует", "уем", "уете", "уют"],
    past: ["евал", "евала", "евало", "евали"], imperative: ["уй", "уйте"],
  },
  {
    id: "read", example: "читать", ending: "ть", accepts: /[аея]ть$/iu, conjugation: 1,
    personal: ["ю", "ешь", "ет", "ем", "ете", "ют"],
    past: ["л", "ла", "ло", "ли"], imperative: ["й", "йте"],
  },
  {
    id: "write", example: "писать", ending: "сать", accepts: /сать$/iu, conjugation: 1,
    personal: ["шу", "шешь", "шет", "шем", "шете", "шут"],
    past: ["сал", "сала", "сало", "сали"], imperative: ["ши", "шите"],
  },
  {
    id: "jump", example: "прыгнуть", ending: "нуть", accepts: /нуть$/iu, conjugation: 1,
    personal: ["ну", "нешь", "нет", "нем", "нете", "нут"],
    past: ["нул", "нула", "нуло", "нули"], imperative: ["ни", "ните"],
  },
  {
    id: "push", example: "толкнуть", ending: "нуть", accepts: /нуть$/iu, conjugation: 1,
    personal: ["ну", "нёшь", "нёт", "нём", "нёте", "нут"],
    past: ["нул", "нула", "нуло", "нули"], imperative: ["ни", "ните"],
  },
  {
    id: "lead", example: "водить", ending: "дить", accepts: /дить$/iu, conjugation: 2,
    personal: ["жу", "дишь", "дит", "дим", "дите", "дят"],
    past: ["дил", "дила", "дило", "дили"], imperative: ["ди", "дите"],
  },
  {
    id: "ask", example: "просить", ending: "сить", accepts: /сить$/iu, conjugation: 2,
    personal: ["шу", "сишь", "сит", "сим", "сите", "сят"],
    past: ["сил", "сила", "сило", "сили"], imperative: ["си", "сите"],
  },
  {
    id: "love", example: "любить", ending: "бить", accepts: /бить$/iu, conjugation: 2,
    personal: ["блю", "бишь", "бит", "бим", "бите", "бят"],
    past: ["бил", "била", "било", "били"], imperative: ["би", "бите"],
  },
  {
    id: "learn", example: "учить", ending: "ить", accepts: /[жшчщ]ить$/iu, conjugation: 2,
    personal: ["у", "ишь", "ит", "им", "ите", "ат"],
    past: ["ил", "ила", "ило", "или"], imperative: ["и", "ите"],
  },
  {
    id: "build", example: "строить", ending: "ить", accepts: /[аеёиоуыэюя]ить$/iu, conjugation: 2,
    personal: ["ю", "ишь", "ит", "им", "ите", "ят"],
    past: ["ил", "ила", "ило", "или"], imperative: ["й", "йте"],
  },
  {
    id: "speak", example: "говорить", ending: "ить", accepts: /[бвдзлмнпрстф]ить$/iu, conjugation: 2,
    personal: ["ю", "ишь", "ит", "им", "ите", "ят"],
    past: ["ил", "ила", "ило", "или"], imperative: ["и", "ите"],
  },
  {
    id: "believe", example: "верить", ending: "ить", accepts: /[бвдзлмнпрстф]ить$/iu, conjugation: 2,
    personal: ["ю", "ишь", "ит", "им", "ите", "ят"],
    past: ["ил", "ила", "ило", "или"], imperative: ["ь", "ьте"],
  },
];
