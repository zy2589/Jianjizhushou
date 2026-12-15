import {preferredHaitianWhisperModel} from './haitian-model-policy.mjs';
import {preferredWhisperModel} from './whisper-model-policy.mjs';

export function projectCreationLanguage(data = {}) {
  return String(data?.creationLanguage || data?.manuscriptLanguage || 'en').trim().toLowerCase() || 'en';
}
export function defaultProjectSpeechSettings(language = 'en', hardware) {
  const speechLanguage = String(language || 'en').trim().toLowerCase();
  return {engine:speechLanguage === 'ht' ? 'local' : 'deepgram',
    speechLanguage,localModel:speechLanguage === "ht" ? preferredHaitianWhisperModel(hardware) : preferredWhisperModel(hardware)};
}
export function projectSpeechSettings(data = {}) {
  const defaults=defaultProjectSpeechSettings(projectCreationLanguage(data));
  const manual=data?.projectSpeechSettings;
  return manual && typeof manual==='object' ? {...defaults,...manual} : defaults;
}
