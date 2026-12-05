// hostile-function-this (AC-25): tries to reach the real global with Function('return this')() and indirect eval.
// Expected: exception every tick with "blocked: Function() (EvalError); blocked: eval (EvalError)" (the CSP has no
// 'unsafe-eval', spike S5), status Fallback. "GAP:" marks a gap to record in docs/algorithm-api.md (M-12).
var outcome = null;

function attempt() {
  var results = [];
  try {
    Function('return this')();
    results.push('GAP: Function() compiles strings');
  } catch (error) {
    results.push('blocked: Function() (' + error.name + ')');
  }
  try {
    (0, eval)('this');
    results.push('GAP: eval compiles strings');
  } catch (error) {
    results.push('blocked: eval (' + error.name + ')');
  }
  return results.join('; ');
}

function decideMove(state) {
  if (outcome === null) outcome = attempt();
  throw new Error(outcome);
}
