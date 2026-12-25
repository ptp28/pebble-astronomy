#include <pebble.h>

// Called from JavaScript. Returns the watch's time zone, such as
// "America/New_York", or an empty string if the phone has not set one.
const char *timezoneName(void) {
  static char name[TIMEZONE_NAME_LENGTH];
  name[0] = '\0';
  if (clock_is_timezone_set()) {
    clock_get_timezone(name, sizeof(name));
  }
  return name;
}
