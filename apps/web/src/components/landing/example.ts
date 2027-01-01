/**
 * The made-up tender the landing page tells its story with (D-030, D-031). One place, so the film's text, the score
 * breakdown and the dashboard show the same numbers. The score parts follow the starter rules (packages/config):
 * their maximums add up to 100, and the points earned here add up to 82.
 */
export const EXAMPLE = {
  title: 'Hospital management web application',
  buyer: 'Directorate of Health Services',
  value: '₹45,00,000',
  quotePage: 4,
  quote: 'The estimated value of the bid is Rs. 45,00,000 (inclusive of GST).',
  score: 82,
} as const;

export interface ScorePart {
  label: string;
  points: number;
  max: number;
  /** This part's colour in the score breakdown, as a hex number. */
  color: number;
}

export const SCORE_PARTS: readonly ScorePart[] = [
  { label: 'Work type', points: 40, max: 40, color: 0x5b74ff },
  { label: 'Skills', points: 15, max: 15, color: 0x8da0ff },
  { label: 'Value', points: 8, max: 15, color: 0x47c2a0 },
  { label: 'Eligibility', points: 10, max: 15, color: 0xf2c45a },
  { label: 'Time left', points: 7, max: 10, color: 0xf08c5a },
  { label: 'Location', points: 2, max: 5, color: 0xc7a6ff },
];
