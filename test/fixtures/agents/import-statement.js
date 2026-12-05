import { helper } from './helper.js';
// import-statement (AC-20): a static import, which a classic script cannot contain. Expected: load_error on line 1
// with the hint "ES modules are not supported", status Error.
function decideMove(state) {
  return helper(state);
}
