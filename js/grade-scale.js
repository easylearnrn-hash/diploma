/* Grading scale of the college, the same as in the Student Handbook (policies/policies.md, "Assessment, Grading and Progression")
   and on the transcripts. 75.0 is the lowest passing grade. Load this file before the page's own scripts. */
window.ACNHS_GRADES = {
  PASS: 75,
  // Course grades: letter, lowest score, score range, grade points, national grade
  SCALE: [
    { letter: 'A',  min: 93, range: '93.0–100',   pts: 4.0, national: 5, desc: 'Excellent' },
    { letter: 'A-', min: 90, range: '90.0–92.9',  pts: 3.7, national: 5, desc: 'Excellent' },
    { letter: 'B+', min: 87, range: '87.0–89.9',  pts: 3.3, national: 4, desc: 'Good' },
    { letter: 'B',  min: 83, range: '83.0–86.9',  pts: 3.0, national: 4, desc: 'Good' },
    { letter: 'B-', min: 80, range: '80.0–82.9',  pts: 2.7, national: 4, desc: 'Good' },
    { letter: 'C+', min: 77, range: '77.0–79.9',  pts: 2.3, national: 3, desc: 'Satisfactory' },
    { letter: 'C',  min: 75, range: '75.0–76.9',  pts: 2.0, national: 3, desc: 'Satisfactory' },
    { letter: 'F',  min: 0,  range: 'Below 75.0', pts: 0.0, national: 2, desc: 'Not passed' }
  ],
  // The final grade is rounded once, to one decimal place
  round: score => Math.round((Number(score) + 1e-9) * 10) / 10,
  course(score) { return this.SCALE.find(grade => this.round(score) >= grade.min) || this.SCALE[this.SCALE.length - 1]; },

  // Practice tests show the letter without plus or minus
  letter: score => score >= 90 ? 'A' : score >= 80 ? 'B' : score >= 75 ? 'C' : 'F',
  // The letter follows the score; letters stored before December 27, 2026 used another scale (C from 70, D from 60)
  letterOf(row) { return typeof row.score_percent === 'number' ? this.letter(row.score_percent) : row.letter_grade || this.letter(Number(row.score_percent) || 0); },
  // One decimal, so that 74.9 is never shown as a passing 75
  average: scores => Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length * 10) / 10
};
