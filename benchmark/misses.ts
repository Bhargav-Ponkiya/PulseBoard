/** Why the ranking gets these cases wrong. A test fails when this list and the results differ. */
export const WHY_MISSED: Record<string, string> = {
  T12: 'The crash names no file, function or word from the commit, so there is nothing to match.',
  T13: 'The commit changed a constant in another file. It shares a folder and one word with the error, which is too little to name it.',
  T15: 'The helper is not in the stack trace, because it returned a wrong value instead of failing.',
  H02: 'The error writes the module as scoring.utils.dates, the commit as scoring/utils/dates.py. The ranking puts it first but does not see that they are the same.',
  H05: 'A slow query does not say which index is missing, and the commit was seven hours old.',
  H06: 'The error was thrown inside a library, and the changed option is not named in it.',
  H07: 'The stack trace shows the timer that gave up, not the code that was blocking.',
  H08: 'Git keeps the time a commit was written, not when it was deployed. This one looks three days old, so it is not considered.',
  H10: 'The library name, got, is shorter than the four letters the ranking needs to treat a word as a match.',
};
