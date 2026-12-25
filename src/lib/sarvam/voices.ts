export type VoiceCategory =
  | "Horror & Suspense"
  | "Romantic Story"
  | "Soft & Whisper-like"
  | "Kids & Cartoons"
  | "Mythology & Devotional"
  | "Documentary"
  | "Ads & Promos"
  | "Celebrity-Style Host"
  | "Reels & Social Media"
  | "News & Anchors"
  | "Podcast & Casual Talk"
  | "Sports Commentary"
  | "Teaching & EdTech"
  | "Customer Care"
  | "Banking & Insurance"
  | "Payment Reminder & Recovery"
  | "Sales Calls"
  | "App Assistant"
  | "Friendly Companion"
  | "Regional Narration";

export interface VoiceSpec {
  id: string;
  label: string;
  category: VoiceCategory;
  localeHint: string;
  whisperFriendly?: boolean;
  notes?: string;
}

/**
 * Only used for the negative validation test in Torture Lab Suite 3.
 * Dec-2026 Flash-only voices are rejected with HTTP 400 on Sarvam's latest TTS model.
 */
export const FLASH_ONLY_TEST_SPEAKER = "ipsita_or_customer";

export const VOICE_CATEGORIES: readonly VoiceCategory[] = [
  "Horror & Suspense",
  "Romantic Story",
  "Soft & Whisper-like",
  "Kids & Cartoons",
  "Mythology & Devotional",
  "Documentary",
  "Ads & Promos",
  "Celebrity-Style Host",
  "Reels & Social Media",
  "News & Anchors",
  "Podcast & Casual Talk",
  "Sports Commentary",
  "Teaching & EdTech",
  "Customer Care",
  "Banking & Insurance",
  "Payment Reminder & Recovery",
  "Sales Calls",
  "App Assistant",
  "Friendly Companion",
  "Regional Narration",
];

function v(
  id: string,
  category: VoiceCategory,
  localeHint: string,
  opts?: { whisperFriendly?: boolean; notes?: string }
): VoiceSpec {
  const parts = id.split("_");
  const name = parts[0].charAt(0).toUpperCase() + parts[0].slice(1);
  const style = parts.slice(2).join(" ") || "voice";
  return {
    id,
    label: `${name} — ${style}`,
    category,
    localeHint,
    whisperFriendly: opts?.whisperFriendly,
    notes: opts?.notes,
  };
}

export const VOICE_CATALOG: readonly VoiceSpec[] = [
  // Horror & Suspense
  v("mukul_hi_suspense", "Horror & Suspense", "hi-IN"),
  v("rustom_en_suspense", "Horror & Suspense", "en-IN"),
  v("aravind_ta_suspense", "Horror & Suspense", "ta-IN"),
  v("varun_en_suspense", "Horror & Suspense", "en-IN"),
  v("bimal_bn_suspense", "Horror & Suspense", "bn-IN"),
  v("shubh_hi_stories_mixed", "Horror & Suspense", "hi-IN"),

  // Romantic Story
  v("sanchita_hi_romantic", "Romantic Story", "hi-IN"),
  v("ishita_enhi_companion", "Romantic Story", "en-IN / hi-IN"),
  v("chandrika_en_stories", "Romantic Story", "en-IN", { whisperFriendly: true }),
  v("ratan_hi_latenight", "Romantic Story", "hi-IN", { whisperFriendly: true }),
  v("simran_hi_latenight", "Romantic Story", "hi-IN", { whisperFriendly: true }),
  v("neha_en_latenight", "Romantic Story", "en-IN", { whisperFriendly: true }),

  // Soft & Whisper-like
  v("ratan_hi_latenight_warm", "Soft & Whisper-like", "hi-IN", {
    whisperFriendly: true,
    notes: "Recommended starting point for <whisper> takes",
  }),
  v("roopa_hi_narration", "Soft & Whisper-like", "hi-IN", { whisperFriendly: true }),
  v("sanchita_enhi_companion", "Soft & Whisper-like", "en-IN / hi-IN", {
    whisperFriendly: true,
  }),

  // Kids & Cartoons
  v("chhavi_hi_kids", "Kids & Cartoons", "hi-IN"),
  v("kunal_hi_kids", "Kids & Cartoons", "hi-IN"),
  v("ashok_hi_character", "Kids & Cartoons", "hi-IN"),
  v("ritu_hi_kids", "Kids & Cartoons", "hi-IN"),
  v("advait_hi_character", "Kids & Cartoons", "hi-IN"),
  v("nupur_en_kids", "Kids & Cartoons", "en-IN"),

  // Mythology & Devotional
  v("girish_hi_devotional", "Mythology & Devotional", "hi-IN"),
  v("nachiket_hi_devotional", "Mythology & Devotional", "hi-IN"),
  v("ratan_hi_devotional", "Mythology & Devotional", "hi-IN"),
  v("mani_hi_devotional", "Mythology & Devotional", "hi-IN"),
  v("ishita_hi_devotional", "Mythology & Devotional", "hi-IN"),
  v("shubh_hi_devotional", "Mythology & Devotional", "hi-IN"),

  // Documentary
  v("anand_hi_documentary", "Documentary", "hi-IN"),
  v("mahesh_hi_documentary", "Documentary", "hi-IN"),
  v("ratan_hi_documentary", "Documentary", "hi-IN"),
  v("simran_hi_narration", "Documentary", "hi-IN"),
  v("girish_en_documentary", "Documentary", "en-IN"),
  v("shubh_en_narration", "Documentary", "en-IN"),

  // Ads & Promos
  v("ishita_hi_ads_informal", "Ads & Promos", "hi-IN"),
  v("shubh_hi_ads", "Ads & Promos", "hi-IN"),
  v("sunny_hi_ads", "Ads & Promos", "hi-IN"),
  v("ritu_hi_ads_informal", "Ads & Promos", "hi-IN"),
  v("sanchita_hi_ads_formal", "Ads & Promos", "hi-IN"),
  v("mukul_hi_ads", "Ads & Promos", "hi-IN"),
  v("varun_en_ads", "Ads & Promos", "en-IN"),

  // Celebrity-Style Host
  v("aryaman_hi_ads", "Celebrity-Style Host", "hi-IN"),
  v("ratan_hi_social", "Celebrity-Style Host", "hi-IN"),
  v("nachiket_en_ads", "Celebrity-Style Host", "en-IN"),
  v("ishita_hi_ads", "Celebrity-Style Host", "hi-IN"),
  v("simran_en_ads", "Celebrity-Style Host", "en-IN"),

  // Reels & Social Media
  v("rehan_hi_social", "Reels & Social Media", "hi-IN"),
  v("shalini_hi_social", "Reels & Social Media", "hi-IN"),
  v("chirag_hi_social", "Reels & Social Media", "hi-IN"),
  v("ritu_hi_social_lively", "Reels & Social Media", "hi-IN"),
  v("sunny_hi_reels", "Reels & Social Media", "hi-IN"),
  v("vipul_hi_social", "Reels & Social Media", "hi-IN"),
  v("suhani_hi_social", "Reels & Social Media", "hi-IN"),
  v("ojas_en_social", "Reels & Social Media", "en-IN"),

  // News & Anchors
  v("ashok_hi_news", "News & Anchors", "hi-IN"),
  v("shreya_hi_news", "News & Anchors", "hi-IN"),
  v("anand_hi_news", "News & Anchors", "hi-IN"),
  v("simran_hi_news", "News & Anchors", "hi-IN"),
  v("simran_hi_news_breaking", "News & Anchors", "hi-IN"),

  // Podcast & Casual Talk
  v("ritu_hi_conversation", "Podcast & Casual Talk", "hi-IN"),
  v("simran_hi_conversation", "Podcast & Casual Talk", "hi-IN"),
  v("mohit_hi_conversational", "Podcast & Casual Talk", "hi-IN"),
  v("sarika_hi_conversation", "Podcast & Casual Talk", "hi-IN"),
  v("roopa_hi_conversational", "Podcast & Casual Talk", "hi-IN"),
  v("dev_en_conversational", "Podcast & Casual Talk", "en-IN"),
  v("deven_en_conversation", "Podcast & Casual Talk", "en-IN"),

  // Sports Commentary
  v("ratan_hi_sports", "Sports Commentary", "hi-IN"),
  v("ashwin_en_sports_energetic", "Sports Commentary", "en-IN"),
  v("ashwin_en_sports", "Sports Commentary", "en-IN"),
  v("shubh_en_sports", "Sports Commentary", "en-IN"),

  // Teaching & EdTech
  v("shruti_hi_edtech", "Teaching & EdTech", "hi-IN"),
  v("ishita_hi_edtech", "Teaching & EdTech", "hi-IN"),
  v("ritu_hi_edtech", "Teaching & EdTech", "hi-IN"),
  v("sanchita_hi_edtech", "Teaching & EdTech", "hi-IN"),
  v("payal_en_edtech", "Teaching & EdTech", "en-IN"),
  v("shabana_en_edtech", "Teaching & EdTech", "en-IN"),
  v("kalpit_en_edtech", "Teaching & EdTech", "en-IN"),

  // Customer Care
  v("ishita_enhi_customer_expressive", "Customer Care", "en-IN / hi-IN"),
  v("aarti_hi_customer", "Customer Care", "hi-IN"),
  v("ratan_hi_customer_expressive", "Customer Care", "hi-IN"),
  v("aparna_hi_customer", "Customer Care", "hi-IN"),
  v("ritu_hi_customer_warm", "Customer Care", "hi-IN"),
  v("neha_en_customer", "Customer Care", "en-IN"),
  v("simran_en_customer", "Customer Care", "en-IN"),
  v("ishita_en_customer", "Customer Care", "en-IN"),

  // Banking & Insurance
  v("ishita_hi_banking", "Banking & Insurance", "hi-IN"),
  v("shubh_enhi_banking", "Banking & Insurance", "en-IN / hi-IN"),
  v("simran_enhi_banking_expressive", "Banking & Insurance", "en-IN / hi-IN"),
  v("ritu_hi_banking", "Banking & Insurance", "hi-IN"),
  v("sanchita_hi_banking", "Banking & Insurance", "hi-IN"),
  v("ritu_hi_insurance", "Banking & Insurance", "hi-IN"),
  v("sanchita_en_insurance", "Banking & Insurance", "en-IN"),

  // Payment Reminder & Recovery
  v("roopa_hi_recovery", "Payment Reminder & Recovery", "hi-IN"),
  v("ratan_hi_recovery", "Payment Reminder & Recovery", "hi-IN"),
  v("simran_hi_recovery", "Payment Reminder & Recovery", "hi-IN"),
  v("shubh_en_recovery", "Payment Reminder & Recovery", "en-IN"),
  v("rohan_en_recovery", "Payment Reminder & Recovery", "en-IN"),
  v("dev_en_recovery", "Payment Reminder & Recovery", "en-IN"),
  v("simran_en_recovery", "Payment Reminder & Recovery", "en-IN"),

  // Sales Calls
  v("tarun_hi_sales", "Sales Calls", "hi-IN"),
  v("simran_hi_sales", "Sales Calls", "hi-IN"),
  v("ritu_hi_sales", "Sales Calls", "hi-IN"),
  v("simran_en_sales", "Sales Calls", "en-IN"),

  // App Assistant
  v("simran_hi_assistant", "App Assistant", "hi-IN"),
  v("sanchita_hi_assistant", "App Assistant", "hi-IN"),
  v("sanchita_hi_interview", "App Assistant", "hi-IN"),
  v("sanchita_hi_feedback", "App Assistant", "hi-IN"),

  // Friendly Companion
  v("aparna_en_companion", "Friendly Companion", "en-IN"),
  v("roopa_hi_companion", "Friendly Companion", "hi-IN"),
  v("suman_hi_companion", "Friendly Companion", "hi-IN"),
  v("shalini_hi_companion", "Friendly Companion", "hi-IN"),
  v("shubh_enhi_companion", "Friendly Companion", "en-IN / hi-IN"),
  v("simran_en_therapist", "Friendly Companion", "en-IN"),

  // Regional Narration
  v("mrunal_mr_narration", "Regional Narration", "mr-IN"),
  v("mukul_mr_stories", "Regional Narration", "mr-IN"),
  v("gokul_ta_narration", "Regional Narration", "ta-IN"),
  v("kavitha_te_narration", "Regional Narration", "te-IN"),
  v("tarun_te_narration", "Regional Narration", "te-IN"),
  v("suchitra_kn_narration", "Regional Narration", "kn-IN"),
  v("harpreet_pa_narration", "Regional Narration", "pa-IN"),
];
