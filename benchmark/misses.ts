/** Why the ranking gets these cases wrong. A test fails when this list and the results differ. */
export const WHY_MISSED: Record<string, string> = {
  T12: 'The crash names no file, function or word from the commit, so there is nothing to match.',
  T13: 'The commit changed a constant in another file. It shares a folder and one word with the error, which is too little to name it.',
  T15: 'The helper is not in the stack trace, because it returned a wrong value instead of failing.',
  H02: 'The error writes the module as scoring.utils.dates, the commit as scoring/utils/dates.py. The ranking puts it first but does not see that they are the same.',
  H05: 'A slow query does not say which index is missing, and the commit was seven hours old.',
  H06: 'The error was thrown inside a library, and the changed option is not named in it.',
  H07: 'The stack trace shows the timer that gave up, not the code that was blocking.',
  H08: 'PulseBoard goes by the time recorded in the commit and does not know when it was deployed. This one says three days ago, outside the 48 hours it looks at.',
  H10: 'The error names the library only as the short word got. Even counted, one shared word is too weak to name a commit or lift it into the top 3.',
  B02: 'The connection pool was cut in configuration, which is not in the stack trace. A harmless rename had just touched the failing line, so that commit was blamed.',
  B05: 'The renamed header matched only as separate words (user, token, header), not as one name. That is too weak to name the commit.',
  B06: 'An out-of-memory crash names no code, so nothing matches, and the commit was hours old.',
  B07: 'The stack trace points into a bundled file without source paths, so it cannot be compared with the changed files.',
  B08: 'The cause was a library upgrade in composer.json. A commit to the calling file, which is in the stack trace, was blamed instead.',
};
