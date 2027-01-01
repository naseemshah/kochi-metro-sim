// SPDX-License-Identifier: GPL-3.0-or-later
import type { StationData } from '../types';

export type AnnouncementKind = 'next' | 'arriving' | 'doors_open' | 'doors_closing';
/** The languages spoken, in this order. */
export type AnnouncementLangMode = 'ml' | 'ml_en' | 'ml_en_hi' | 'off';
export const DEFAULT_LANG_MODE: AnnouncementLangMode = 'ml_en';

/** The choice kept from an earlier visit. Anything else, such as the old 'trilingual', becomes the default. */
export function parseLangMode(saved: unknown): AnnouncementLangMode {
  return saved === 'ml' || saved === 'ml_en' || saved === 'ml_en_hi' || saved === 'off' ? saved : DEFAULT_LANG_MODE;
}

export interface AnnouncementPayload {
  kind: AnnouncementKind;
  stationCode?: string;
  captionEn: string;
  captionMl: string;
  captionHi: string;
  /** Clip in public/audio/, without `.mp3` and the ending for its languages. */
  customAudioKey: string;
  /** Follow-up clips played after `customAudioKey` (the last-stop notice). */
  extraAudioKeys?: string[];
}

/** The clips to play for an announcement, in order. All are made by scripts/build-train-pa.py. */
export function announcementClips(payload: AnnouncementPayload, mode: AnnouncementLangMode): string[] {
  if (mode === 'off') return [];
  // The doors are announced in one language, to be done before they move
  const doors = payload.kind === 'doors_open' || payload.kind === 'doors_closing';
  const ending = mode === 'ml' ? '_ml' : doors ? '_en' : mode === 'ml_en' ? '_ml_en' : '';
  return [payload.customAudioKey, ...(payload.extraAudioKeys ?? [])].map((k) => k + ending);
}

/** Landmarks spoken on arrival. Keep in step with LANDMARKS in scripts/build-train-pa.py. */
const STATION_LANDMARKS: Record<string, { en: string; ml: string; hi: string }> = {
  ALVA: {
    en: 'Aluva Railway Station and KSRTC Bus Stand.',
    ml: 'ആലുവ റെയിൽവേ സ്റ്റേഷനും ബസ് സ്റ്റാൻഡും.',
    hi: 'आलुवा रेलवे स्टेशन और बस स्टैंड।',
  },
  CCUV: {
    en: 'Alight here for Cochin University of Science and Technology.',
    ml: 'കൊച്ചി ശാസ്ത്ര സാങ്കേതിക സർവ്വകലാശാലയിലേക്ക് ഇവിടെ ഇറങ്ങുക.',
    hi: 'कोचीन विज्ञान एवं प्रौद्योगिकी विश्वविद्यालय के लिए यहां उतरें।',
  },
  EDAP: {
    en: 'Change here for major shopping and bus interchange.',
    ml: 'ഷോപ്പിംഗ് മാളിലേക്കും ബസ് സ്റ്റോപ്പിലേക്കും ഇവിടെ ഇറങ്ങുക.',
    hi: 'प्रमुख शॉपिंग और बस इंटरचेंज के लिए यहां उतरें।',
  },
  JLSD: {
    en: 'Jawaharlal Nehru International Stadium.',
    ml: 'ജവഹർലാൽ നെഹ്റു ഇന്റർനാഷണൽ സ്റ്റേഡിയം.',
    hi: 'जवाहरलाल नेहरू अंतर्राष्ट्रीय स्टेडियम।',
  },
  LSSE: {
    en: 'Alight for Ernakulam Town Railway Station.',
    ml: 'എറണാകുളം ടൗൺ റെയിൽവേ സ്റ്റേഷനിലേക്ക് ഇവിടെ ഇറങ്ങുക.',
    hi: 'एर्नाकुलम टाउन रेलवे स्टेशन के लिए यहां उतरें।',
  },
  ERNS: {
    en: 'Alight for Ernakulam Junction Railway Station.',
    ml: 'എറണാകുളം ജംഗ്ഷൻ റെയിൽവേ സ്റ്റേഷനിലേക്ക് ഇവിടെ ഇറങ്ങുക.',
    hi: 'एर्नाकुलम जंक्शन रेलवे स्टेशन के लिए यहां उतरें।',
  },
  VYTL: {
    en: 'Alight for Vyttila Hub and Vyttila Water Metro Station.',
    ml: 'വൈറ്റില ഹബ്ബിലേക്കും വൈറ്റില വാട്ടർ മെട്രോ സ്റ്റേഷനിലേക്കും ഇവിടെ ഇറങ്ങുക.',
    hi: 'वैटिला हब और वैटिला वॉटर मेट्रो स्टेशन के लिए यहां उतरें।',
  },
  ARLY: {
    en: 'Alight for Nedumbassery Airport Railway Station.',
    ml: 'നെടുമ്പാശ്ശേരി എയർപോർട്ട് റെയിൽവേ സ്റ്റേഷനിലേക്ക് ഇവിടെ ഇറങ്ങുക.',
    hi: 'नेडुम्बाश्शेरी एयरपोर्ट रेलवे स्टेशन के लिए यहां उतरें।',
  },
  AIRP: {
    en: 'Cochin International Airport. Terminals 1, 2 and 3.',
    ml: 'കൊച്ചിൻ അന്താരാഷ്ട്ര വിമാനത്താവളം.',
    hi: 'कोचीन अंतर्राष्ट्रीय हवाई अड्डा।',
  },
};

/**
 * Generates authentic trilingual Kochi Metro PA announcement dialogues
 * (Malayalam -> English -> Hindi) matching real-world wording and phrasing.
 */
export function buildAnnouncement(
  kind: AnnouncementKind,
  station?: StationData,
  side: 'left' | 'right' = 'left'
): AnnouncementPayload {
  const sideEn = side === 'left' ? 'left' : 'right';
  const sideMl = side === 'left' ? 'ഇടതുവശത്ത്' : 'വലതുവശത്ത്';
  const sideHi = side === 'left' ? 'बाईं' : 'दाईं';

  if (kind === 'doors_closing') {
    const en = 'Doors are closing. Please stand clear of the doors.';
    const ml = 'വാതിലുകൾ അടയുന്നു. ദയവായി വാതിലുകളിൽ നിന്ന് മാറി നിൽക്കുക.';
    const hi = 'दरवाजे बंद हो रहे हैं। कृपया दरवाजों से दूर रहें।';
    return {
      kind,
      captionEn: en,
      captionMl: ml,
      captionHi: hi,
      customAudioKey: 'doors_closing',
    };
  }

  const nameEn = station?.name ?? '';
  const nameMl = station?.nameMl ?? nameEn;
  const nameHi = station?.nameHi ?? nameEn;
  const code = station?.code ?? 'STN';
  const landmark = STATION_LANDMARKS[code];

  if (kind === 'doors_open') {
    const en = `Doors are opening on the ${sideEn}. Please mind the gap between the train and the platform.`;
    const ml = `വാതിലുകൾ ${sideMl} തുറക്കുന്നു. ട്രെയിനും പ്ലാറ്റ്‌ഫോമും തമ്മിലുള്ള ഗ്യാപ് ശ്രദ്ധിക്കുക.`;
    const hi = `दरवाजे ${sideHi} ओर खुल रहे हैं। कृपया ट्रेन और प्लेटफॉर्म के बीच की दूरी का ध्यान रखें।`;
    return {
      kind,
      stationCode: code,
      captionEn: en,
      captionMl: ml,
      captionHi: hi,
      customAudioKey: 'doors_open',
    };
  }

  if (kind === 'arriving') {
    const termEn = station?.isTerminal
      ? ' This is the terminal station. All passengers are requested to alight.'
      : '';
    const termMl = station?.isTerminal
      ? ' ഇത് അവസാന സ്റ്റേഷനാണ്. എല്ലാ യാത്രക്കാരും ഇവിടെ ഇറങ്ങുക.'
      : '';
    const termHi = station?.isTerminal
      ? ' यह अंतिम स्टेशन है। कृपया सभी यात्री यहीं उतरें।'
      : '';

    const lmEn = landmark ? ` ${landmark.en}` : '';
    const lmMl = landmark ? ` ${landmark.ml}` : '';
    const lmHi = landmark ? ` ${landmark.hi}` : '';

    const en = `Arriving at ${nameEn}.${lmEn} Doors will open on the ${sideEn}.${termEn}`;
    const ml = `അടുത്ത സ്റ്റേഷൻ ${nameMl}.${lmMl} വാതിലുകൾ ${sideMl} തുറക്കുന്നു.${termMl}`;
    const hi = `अगला स्टेशन ${nameHi} है।${lmHi} दरवाजे ${sideHi} ओर खुलेंगे।${termHi}`;

    return {
      kind,
      stationCode: code,
      captionEn: en,
      captionMl: ml,
      captionHi: hi,
      customAudioKey: `stations/${code}_arrive`,
      ...(station?.isTerminal ? { extraAudioKeys: ['terminal'] } : {}),
    };
  }

  // kind === 'next'
  const en = `Next station is ${nameEn}.`;
  const ml = `അടുത്ത സ്റ്റേഷൻ ${nameMl}.`;
  const hi = `अगला स्टेशन ${nameHi} है।`;
  return {
    kind: 'next',
    stationCode: code,
    captionEn: en,
    captionMl: ml,
    captionHi: hi,
    customAudioKey: `stations/${code}_next`,
  };
}
