// §8.3 symptom chip catalogue. Hindi labels are drafts for review (see PROGRESS.md).
import type { ChipKey } from './types.js';

export interface Chip {
  key: ChipKey;
  en: string;
  hi: string;
}

export const CHIPS: readonly Chip[] = [
  { key: 'FEVER', en: 'Fever', hi: 'बुखार' },
  { key: 'COUGH', en: 'Cough', hi: 'खाँसी' },
  { key: 'COLD_SORE_THROAT', en: 'Cold/Sore throat', hi: 'जुकाम/गले में खराश' },
  { key: 'CHEST_PAIN', en: 'Chest pain', hi: 'सीने में दर्द' },
  { key: 'BREATHLESSNESS', en: 'Breathlessness', hi: 'साँस फूलना' },
  { key: 'HEADACHE', en: 'Headache', hi: 'सिरदर्द' },
  { key: 'DIZZINESS', en: 'Dizziness', hi: 'चक्कर आना' },
  { key: 'FAINTING', en: 'Fainting', hi: 'बेहोशी/गश आना' },
  { key: 'SEIZURE', en: 'Seizure/Fits', hi: 'दौरा/मिर्गी' },
  { key: 'WEAKNESS_ONE_SIDE', en: 'Weakness one side', hi: 'एक तरफ़ कमज़ोरी' },
  { key: 'SLURRED_SPEECH', en: 'Slurred speech/Face droop', hi: 'बोलने में लड़खड़ाहट/मुँह टेढ़ा' },
  { key: 'NUMBNESS', en: 'Numbness/Tingling', hi: 'सुन्नपन/झुनझुनी' },
  { key: 'STOMACH_PAIN', en: 'Stomach pain', hi: 'पेट दर्द' },
  { key: 'VOMITING', en: 'Vomiting', hi: 'उल्टी' },
  { key: 'DIARRHOEA', en: 'Diarrhoea', hi: 'दस्त' },
  { key: 'INJURY_FALL', en: 'Injury/Fall', hi: 'चोट/गिरना' },
  { key: 'HEAD_INJURY', en: 'Head injury', hi: 'सिर में चोट' },
  { key: 'JOINT_PAIN', en: 'Joint pain', hi: 'जोड़ों में दर्द' },
  { key: 'BACK_PAIN', en: 'Back pain', hi: 'कमर दर्द' },
  { key: 'SWELLING', en: 'Swelling', hi: 'सूजन' },
  { key: 'SUSPECTED_FRACTURE', en: 'Suspected fracture', hi: 'हड्डी टूटने का शक' },
  { key: 'BLEEDING', en: 'Bleeding', hi: 'खून बहना' },
  { key: 'BURN', en: 'Burn', hi: 'जलना' },
  { key: 'SKIN_RASH', en: 'Skin rash', hi: 'त्वचा पर दाने/चकत्ते' },
  { key: 'URINARY', en: 'Urinary problem', hi: 'पेशाब की समस्या' },
  { key: 'PREGNANCY', en: 'Pregnancy-related', hi: 'गर्भावस्था संबंधी' },
  { key: 'POISONING', en: 'Poisoning', hi: 'ज़हर' },
  { key: 'ANIMAL_BITE', en: 'Animal/Snake bite', hi: 'जानवर/साँप का काटना' },
  { key: 'SELF_HARM', en: 'Self-harm thoughts', hi: 'खुद को नुकसान पहुँचाने के विचार' },
  { key: 'OTHER', en: 'Other', hi: 'अन्य' },
];
