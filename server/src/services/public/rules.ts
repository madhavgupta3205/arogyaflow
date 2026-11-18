// §13 F6 / §17.9 GET /public/rules — the queue rules in English and Hindi.
// Every number comes from Settings (§18), so the poster always matches the engine.
// The Hindi text is a draft for review (PROGRESS.md).

export interface RulesSettings {
  maxWaitMinutes: number;
  reviewInterleave: number;
  missedRejoinMinutes: number;
  maxRejoins: number;
  reviewValidityDays: number;
}

export interface RuleText {
  title: string;
  body: string;
}

export interface Rule {
  key: string;
  /** §13 mechanism this rule states, when there is one. */
  mechanism: string | null;
  en: RuleText;
  hi: RuleText;
}

/** Pure: the rules, with the numbers filled in from Settings. */
export function buildRules(s: RulesSettings): Rule[] {
  const rejoinsEn =
    s.maxRejoins === 1 ? 'You can do this once.' : `You can do this ${s.maxRejoins} times.`;
  const rejoinsHi =
    s.maxRejoins === 1 ? 'ऐसा एक बार किया जा सकता है।' : `ऐसा ${s.maxRejoins} बार किया जा सकता है।`;
  return [
    {
      key: 'LANES',
      mechanism: 'F1',
      en: {
        title: 'Three lanes: Urgent care, General, Reports review',
        body: 'Everyone can see them. Your slip shows your lane.',
      },
      hi: {
        title: 'तीन कतारें: तत्काल देखभाल, सामान्य, रिपोर्ट दिखाना',
        body: 'ये सबको दिखती हैं। आपकी पर्ची पर आपकी कतार लिखी है।',
      },
    },
    {
      key: 'URGENT_BY_STAFF',
      mechanism: 'F2',
      en: {
        title: 'Our staff confirm every Urgent care patient',
        body: 'A person at the registration desk decides. The computer only suggests.',
      },
      hi: {
        title: 'तत्काल देखभाल के हर मरीज़ की पुष्टि हमारे कर्मचारी करते हैं',
        body: 'फ़ैसला पंजीकरण (पर्ची) काउंटर पर एक व्यक्ति करता है। कंप्यूटर केवल सुझाव देता है।',
      },
    },
    {
      key: 'MAX_WAIT',
      mechanism: 'F3',
      en: {
        title: `After ${s.maxWaitMinutes} minutes, you go to the front`,
        body: `No one waits endlessly. After ${s.maxWaitMinutes} minutes of waiting, you are called first.`,
      },
      hi: {
        title: `${s.maxWaitMinutes} मिनट के बाद आप सबसे आगे`,
        body: `किसी को अंतहीन इंतज़ार नहीं। ${s.maxWaitMinutes} मिनट से ज़्यादा इंतज़ार होने पर आपको सबसे पहले बुलाया जाएगा।`,
      },
    },
    {
      key: 'WAITING_COUNTS',
      mechanism: null,
      en: {
        title: 'Waiting time always counts',
        body: 'In General, your place depends on how urgent your case is and how long you have waited. The longer you wait, the further up you move.',
      },
      hi: {
        title: 'इंतज़ार का समय हमेशा गिना जाता है',
        body: 'सामान्य कतार में आपकी जगह इस पर निर्भर है कि आपका मामला कितना ज़रूरी है और आप कितनी देर से इंतज़ार कर रहे हैं। जितना ज़्यादा इंतज़ार, उतना आगे।',
      },
    },
    {
      key: 'REVIEW_INTERLEAVE',
      mechanism: 'F5',
      en: {
        title: `1 reports review after every ${s.reviewInterleave} new patients`,
        body: 'Patients bringing back their test reports are not kept waiting behind new patients.',
      },
      hi: {
        title: `हर ${s.reviewInterleave} नए मरीज़ों के बाद 1 रिपोर्ट दिखाने वाला मरीज़`,
        body: 'जाँच की रिपोर्ट लेकर लौटे मरीज़ नए मरीज़ों के पीछे इंतज़ार में नहीं रहते।',
      },
    },
    {
      key: 'MISSED',
      mechanism: null,
      en: {
        title: `Missed your call? Rejoin within ${s.missedRejoinMinutes} minutes`,
        body: `Come to the registration desk and you rejoin near the front. ${rejoinsEn}`,
      },
      hi: {
        title: `बारी छूट गई? ${s.missedRejoinMinutes} मिनट के अंदर फिर से जुड़ें`,
        body: `पंजीकरण (पर्ची) काउंटर पर आएँ, आपको कतार में आगे की ओर फिर से जगह मिलेगी। ${rejoinsHi}`,
      },
    },
    {
      key: 'REVIEW_VALIDITY',
      mechanism: null,
      en: {
        title: `Reports review is valid for ${s.reviewValidityDays} days`,
        body: 'Check in at the registration desk before then. The last date is shown on your phone page.',
      },
      hi: {
        title: `रिपोर्ट दिखाना ${s.reviewValidityDays} दिन तक मान्य है`,
        body: 'इससे पहले पंजीकरण (पर्ची) काउंटर पर चेक-इन करें। आख़िरी तारीख़ आपके फ़ोन वाले पेज पर दिखती है।',
      },
    },
    {
      key: 'OWN_POSITION',
      mechanism: 'F4',
      en: {
        title: 'See your place live on your phone',
        body: 'Scan the QR code on your slip to see how many people are ahead of you and your estimated wait.',
      },
      hi: {
        title: 'अपनी जगह फ़ोन पर लाइव देखें',
        body: 'अपनी पर्ची का QR कोड स्कैन करें और देखें कि आपसे पहले कितने लोग हैं और लगभग कितना इंतज़ार है।',
      },
    },
    {
      key: 'NO_NAMES',
      mechanism: 'F7',
      en: {
        title: 'Screens show tokens and rooms, never names',
        body: 'Your name, symptoms and health details are never shown on public screens.',
      },
      hi: {
        title: 'स्क्रीन पर केवल टोकन और कमरा, कभी नाम नहीं',
        body: 'आपका नाम, लक्षण या स्वास्थ्य जानकारी सार्वजनिक स्क्रीन पर कभी नहीं दिखती।',
      },
    },
    {
      key: 'REASONS_RECORDED',
      mechanism: 'F8',
      en: {
        title: 'Every change is recorded with a reason',
        body: "Every change to a patient's urgency, every override and every out-of-turn call needs a written reason.",
      },
      hi: {
        title: 'हर बदलाव कारण के साथ दर्ज होता है',
        body: 'मरीज़ की प्राथमिकता में हर बदलाव, हर अपवाद और बारी से पहले बुलाने का लिखित कारण देना होता है।',
      },
    },
  ];
}
