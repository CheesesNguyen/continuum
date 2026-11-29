export const EXIT_OK = 0;
/** A Gate ran and at least one check failed. */
export const EXIT_GATE_FAILED = 1;
/** Files under `.continuum/` are invalid or have been tampered with. */
export const EXIT_INVALID_FILES = 2;
/** Bad command-line usage. */
export const EXIT_USAGE = 3;
/** An unexpected internal error (a bug in the CLI, not in the user's files). */
export const EXIT_INTERNAL = 4;
