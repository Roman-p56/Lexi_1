
export enum LanguageLevel {
  A1 = 'A1',
  A2 = 'A2',
  B1 = 'B1',
  B2 = 'B2',
  C1 = 'C1',
  UNKNOWN = 'UNKNOWN'
}

export enum LearningMode {
  FREE_TALK = 'Free Talk',
  ROLEPLAY = 'Roleplay',
  Q_AND_A = 'Q&A',
  INTERVIEW = 'Interview Prep',
  LEVEL_CHECK = 'Level Check'
}

export interface Correction {
  original: string;
  corrected: string;
  explanation: string;
  rule: string;
}

export interface DetailedWordFeedback {
  word: string;
  phonetic: string;
  mouthPosition: string;
}

export interface PronunciationFeedback {
  score: number;
  feedback: string;
  detailedWords: DetailedWordFeedback[];
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'ai';
  text: string;
  timestamp: number;
  corrections?: Correction[];
  pronunciation?: PronunciationFeedback;
}
