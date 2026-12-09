// Spanish or English without calling any AI: counts frequent function words of each language.
// Used when a README must be published before Gemini can translate it (the guess only sets the
// page's `lang` and which tab is the original; it never replaces a translation).
const ES_WORDS = new Set(['el', 'la', 'los', 'las', 'de', 'del', 'que', 'y', 'en', 'un', 'una', 'para', 'con', 'por', 'es', 'se', 'su', 'al', 'como', 'más', 'este', 'esta', 'desde', 'sin', 'sobre']);
const EN_WORDS = new Set(['the', 'and', 'of', 'to', 'in', 'is', 'for', 'with', 'this', 'that', 'on', 'it', 'as', 'are', 'by', 'from', 'be', 'an', 'your', 'you', 'can', 'using', 'how', 'into', 'about']);

export function detectLanguageLocal(text: string): 'es' | 'en' {
  let es = 0;
  let en = 0;
  for (const word of text.toLowerCase().match(/[a-záéíóúñü]+/g) ?? []) {
    if (ES_WORDS.has(word)) es++;
    else if (EN_WORDS.has(word)) en++;
  }
  return es > en ? 'es' : 'en';
}
