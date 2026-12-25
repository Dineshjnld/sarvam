export type TagKind = "emotion" | "sound";
export type TagReliability = "high" | "medium" | "multi-take";

export interface ExpressiveTagSpec {
  name: string;
  kind: TagKind;
  openToken: string;
  closeToken?: string;
  useCase: string;
  reliability: TagReliability;
  tip: string;
}

export const EMOTION_TAGS: readonly ExpressiveTagSpec[] = [
  {
    name: "happy",
    kind: "emotion",
    openToken: "<happy>",
    closeToken: "</happy>",
    useCase: "Joy, good news",
    reliability: "high",
    tip: "One of the most reliable tags; pair with exclamations or [LAUGH].",
  },
  {
    name: "sad",
    kind: "emotion",
    openToken: "<sad>",
    closeToken: "</sad>",
    useCase: "Grief, a goodbye",
    reliability: "medium",
    tip: "Close with </sad> where the neutral voice should return.",
  },
  {
    name: "angry",
    kind: "emotion",
    openToken: "<angry>",
    closeToken: "</angry>",
    useCase: "Anger, confrontation",
    reliability: "high",
    tip: "Performs strongly with short, punchy sentences.",
  },
  {
    name: "fear",
    kind: "emotion",
    openToken: "<fear>",
    closeToken: "</fear>",
    useCase: "Panic, suspense",
    reliability: "medium",
    tip: "Use ellipses (...) for natural hesitation and suspense pacing.",
  },
  {
    name: "confused",
    kind: "emotion",
    openToken: "<confused>",
    closeToken: "</confused>",
    useCase: "Doubt, puzzlement",
    reliability: "medium",
    tip: "Pairs well with rhetorical questions and mid-line pauses.",
  },
  {
    name: "lust",
    kind: "emotion",
    openToken: "<lust>",
    closeToken: "</lust>",
    useCase: "Romance between adults",
    reliability: "multi-take",
    tip: "Generate 2–3 takes and keep the strongest performance.",
  },
  {
    name: "whisper",
    kind: "emotion",
    openToken: "<whisper>",
    closeToken: "</whisper>",
    useCase: "Secrets, night scenes",
    reliability: "multi-take",
    tip: "Fades fastest in long lines. Keep under ~180 chars and test soft voices.",
  },
  {
    name: "shout",
    kind: "emotion",
    openToken: "<shout>",
    closeToken: "</shout>",
    useCase: "Warnings, calling out",
    reliability: "high",
    tip: "Reliable energy spike; works cleanly in sports and thriller lines.",
  },
] as const;

export const SOUND_TAGS: readonly ExpressiveTagSpec[] = [
  {
    name: "LAUGH",
    kind: "sound",
    openToken: "[LAUGH]",
    useCase: "Amusement, relief",
    reliability: "high",
    tip: "Never close sound tags; place directly at the pause point.",
  },
  {
    name: "CRY",
    kind: "sound",
    openToken: "[CRY]",
    useCase: "Grief, overwhelmed",
    reliability: "multi-take",
    tip: "Generate 2–3 takes for realistic delivery.",
  },
  {
    name: "SIGH",
    kind: "sound",
    openToken: "[SIGH]",
    useCase: "Tiredness, giving in",
    reliability: "high",
    tip: "Lands best after an ellipsis or at the end of a reflective sentence.",
  },
  {
    name: "COUGH",
    kind: "sound",
    openToken: "[COUGH]",
    useCase: "Illness, awkward pause",
    reliability: "multi-take",
    tip: "May need 2–3 takes; avoid closing syntax like [/COUGH].",
  },
] as const;

export const ALL_EXPRESSIVE_TAGS: readonly ExpressiveTagSpec[] = [
  ...EMOTION_TAGS,
  ...SOUND_TAGS,
];

export const EMOTION_TAG_SET = new Set(EMOTION_TAGS.map((t) => t.name));
export const SOUND_TAG_SET = new Set(SOUND_TAGS.map((t) => t.name));
export const ALL_TAG_WORDS_LOWER = new Set(
  ALL_EXPRESSIVE_TAGS.map((t) => t.name.toLowerCase())
);
