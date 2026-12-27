// SPDX-License-Identifier: GPL-3.0-or-later
import type { StationData } from '../types';

export type AnnouncementKind = 'next' | 'arriving' | 'doors_open' | 'doors_closing' | 'welcome';
export type AnnouncementLangMode = 'trilingual' | 'english' | 'off';

export interface AnnouncementSegment {
  lang: 'ml-IN' | 'en-IN' | 'hi-IN';
  text: string;
  label: 'ML' | 'EN' | 'HI';
}

export interface AnnouncementPayload {
  kind: AnnouncementKind;
  stationCode?: string;
  segments: AnnouncementSegment[];
  captionEn: string;
  captionMl: string;
  captionHi: string;
  customAudioKey: string;
  /** Optional follow-up clips played after `customAudioKey` (e.g. terminal alight notice). */
  extraAudioKeys?: string[];
}

export interface BuildAnnouncementOptions {
  line?: 'Blue' | 'Pink';
}

/** Authentic station landmark notes heard on Kochi Metro Blue Line announcements */
const STATION_LANDMARKS: Record<string, { en: string; ml: string; hi: string }> = {
  ALVA: {
    en: 'Aluva Railway Station and KSRTC Bus Stand.',
    ml: 'ആലുവ റെയിൽവേ സ്റ്റേഷനും ബസ് സ്റ്റാൻഡും.',
    hi: 'आलुवा रेलवे स्टेशन और बस स्टैंड।',
  },
  CCUV: {
    en: 'Cochin University of Science and Technology.',
    ml: 'കൊച്ചിൻ യൂണിവേഴ്സിറ്റി ഓഫ് സയൻസ് ആൻഡ് ടെക്നോളജി.',
    hi: 'कोचीन विज्ञान एवं प्रौद्योगिकी विश्वविद्यालय।',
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
  ERNS: {
    en: 'Ernakulam Junction South Railway Station.',
    ml: 'എറണാകുളം ജംഗ്ഷൻ സൗത്ത് റെയിൽവേ സ്റ്റേഷൻ.',
    hi: 'एर्नाकुलम जंक्शन साउथ रेलवे स्टेशन।',
  },
  VYTL: {
    en: 'Vyttila Mobility Hub and Water Metro connection.',
    ml: 'വൈറ്റില മൊബിലിറ്റി ഹബ്ബും വാട്ടർ മെട്രോ കണക്ഷനും.',
    hi: 'वैट्टिला मोबिलिटी हब और वॉटर मेट्रो कनेक्शन।',
  },
  MGRD: {
    en: 'Central commercial district.',
    ml: 'എം ജി റോഡ് വാണിജ്യ മേഖല.',
    hi: 'मुख्य व्यावसायिक क्षेत्र।',
  },
};

/**
 * Generates authentic trilingual Kochi Metro PA announcement dialogues
 * (Malayalam -> English -> Hindi) matching real-world wording and phrasing.
 */
export function buildAnnouncement(
  kind: AnnouncementKind,
  station?: StationData,
  side: 'left' | 'right' = 'right',
  options?: BuildAnnouncementOptions
): AnnouncementPayload {
  const sideEn = side === 'left' ? 'left' : 'right';
  const sideMl = side === 'left' ? 'ഇടതുവശത്ത്' : 'വലതുവശത്ത്';
  const sideHi = side === 'left' ? 'बाईं' : 'दाईं';

  if (kind === 'welcome') {
    const destEn = station?.name ?? 'Thrippunithura Terminal';
    const destMl = station?.nameMl ?? 'തൃപ്പൂണിത്തുറ ടെർമിനൽ';
    const destHi = station?.nameHi ?? 'त्रिप्पुनिथुरा टर्मिनल';
    const code = station?.code ?? 'TRPT';
    const line = options?.line ?? (code === 'INFO' || code === 'JLSD' ? 'Pink' : 'Blue');
    const en = `Welcome aboard Kochi Metro ${line} Line. This train terminates at ${destEn}.`;
    const ml = `കൊച്ചി മെട്രോയിലേക്ക് സ്വാഗതം. ഈ ട്രെയിൻ ${destMl} വരെ പോകുന്നു.`;
    const hi = `कोच्चि मेट्रो में आपका स्वागत है। यह ट्रेन ${destHi} तक जाएगी।`;
    const customAudioKey = line === 'Blue' && code === 'TRPT' ? 'welcome' : `welcome/${line.toLowerCase()}_${code}`;
    return {
      kind,
      stationCode: station?.code,
      captionEn: en,
      captionMl: ml,
      captionHi: hi,
      customAudioKey,
      segments: [
        { lang: 'ml-IN', text: ml, label: 'ML' },
        { lang: 'en-IN', text: en, label: 'EN' },
        { lang: 'hi-IN', text: hi, label: 'HI' },
      ],
    };
  }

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
      segments: [
        { lang: 'ml-IN', text: ml, label: 'ML' },
        { lang: 'en-IN', text: en, label: 'EN' },
        { lang: 'hi-IN', text: hi, label: 'HI' },
      ],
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
      segments: [
        { lang: 'ml-IN', text: ml, label: 'ML' },
        { lang: 'en-IN', text: en, label: 'EN' },
        { lang: 'hi-IN', text: hi, label: 'HI' },
      ],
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
      ...(station?.isTerminal && code !== 'TRPT' ? { extraAudioKeys: ['terminal'] } : {}),
      segments: [
        { lang: 'ml-IN', text: ml, label: 'ML' },
        { lang: 'en-IN', text: en, label: 'EN' },
        { lang: 'hi-IN', text: hi, label: 'HI' },
      ],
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
    segments: [
      { lang: 'ml-IN', text: ml, label: 'ML' },
      { lang: 'en-IN', text: en, label: 'EN' },
      { lang: 'hi-IN', text: hi, label: 'HI' },
    ],
  };
}
