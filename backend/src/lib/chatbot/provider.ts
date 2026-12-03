/**
 * The language model behind the symptom chatbot. Its only job is to pick a
 * specialty (from the list it is given), an urgency, who the visit is for,
 * and optionally one pre-written follow-up question, as JSON matching
 * modelOutputSchema. It gets no tools and no patient data: only the
 * patient's (redacted) symptom text and the specialty list.
 *
 * A real provider is one new class plus a case in getTriageModel(). Ask the
 * product owner before adding a paid one.
 */
export interface TriageInput {
  /** The patient's messages, oldest first, with phone numbers, emails and known names redacted. */
  messages: string[];
  /** Specialties that exist in our database; the answer must be one of these. */
  specialties: string[];
  /** False once two follow-up questions have been asked. */
  followUpAllowed: boolean;
}

export interface TriageModel {
  readonly name: string;
  /**
   * Returns the model's raw output (an object or a JSON string). It is
   * validated by the caller, so a provider never needs to trust itself.
   * Must honour `signal` (aborted on timeout).
   */
  classify(input: TriageInput, signal: AbortSignal): Promise<unknown>;
  /** Estimated cost of one call in paise, counted against the daily cap before the call. */
  estimateCostPaise(input: TriageInput): number;
}
