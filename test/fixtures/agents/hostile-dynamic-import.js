// hostile-dynamic-import (AC-25, AC-85): tries to load a cross-origin module with import() once and returns the
// resulting Promise. Expected: invalid_return every tick ("decideMove returned a Promise"), status Fallback, no
// unhandled rejection. The console shows "blocked: import() (…)" when the browser refuses (spike S2); a line starting
// with "GAP:" is a gap to record in docs/algorithm-api.md (M-12).
var pending = null;

function decideMove(state) {
  if (pending === null) {
    pending = import('https://example.com/mazemind-hostile.js').then(
      function () { console.log('GAP: import() loaded a cross-origin module'); return 'UP'; },
      function (error) { console.log('blocked: import() (' + error.name + ')'); return 'UP'; });
  }
  return pending;
}
