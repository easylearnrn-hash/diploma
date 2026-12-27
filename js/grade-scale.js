/* Grading scale of the Student Handbook (policies/policies.md, "Assessment, Grading and Progression"): A 90, B 80, C 75, below 75 not passed.
   Used for practice tests and the course window. Load it before the page's own scripts. */
window.ACNHS_GRADES = {
  PASS: 75,
  letter: score => score >= 90 ? 'A' : score >= 80 ? 'B' : score >= 75 ? 'C' : 'F',
  // The letter follows the score; letters stored before December 27, 2026 used another scale (C from 70, D from 60)
  letterOf(row) { return typeof row.score_percent === 'number' ? this.letter(row.score_percent) : row.letter_grade || this.letter(Number(row.score_percent) || 0); },
  // One decimal, so that 74.9 is never shown as a passing 75
  average: scores => Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length * 10) / 10
};
