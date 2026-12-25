#include <pebble.h>

int main(void) {
  Window *w = window_create();
  window_stack_push(w, true);

  // The globe needs more than the engine's default 32 kB. These sizes are fixed:
  // the engine does not grow past them.
  ModdableCreationRecord cr = {
    .recordSize = sizeof(cr),
    .stack = 6 * 1024,
    .slot = 28 * 1024,
    .chunk = 28 * 1024,
    .fxBuildFFI = fxBuildFFI,	// makes timezone.c callable from JavaScript
#ifdef PBL_DEBUG
    // Built with `pebble build --debug`: enable the xsbug JavaScript debugger.
    .flags = kModdableCreationFlagDebug,
#endif
  };
  moddable_createMachine(&cr);

  window_destroy(w);
}
