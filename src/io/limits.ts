/**
 * Deepest nesting of collections accepted in a YAML file or written by `stringifyYaml`.
 * A fixed limit keeps behaviour identical under Node and the Bun binary, whose stack sizes differ.
 */
export const MAX_YAML_DEPTH = 64;
