// export-statement (AC-20): a static export, which a classic script cannot contain. Expected: load_error with the
// hint "ES modules are not supported", status Error.
export function decideMove(state) {
  return state.availableMoves[0];
}
