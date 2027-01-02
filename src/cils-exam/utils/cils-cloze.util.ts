const EXAMPLE = /\{([^{}]+)\}/g;

/** The word in {braces} is blank (0), solved for the student. */
export const readExample = (passage: string): string | null =>
  [...passage.matchAll(EXAMPLE)][0]?.[1].trim() ?? null;

/** True for two examples, an empty "{}" or a brace without its partner. */
export const hasBrokenExample = (passage: string): boolean => {
  const examples = [...passage.matchAll(EXAMPLE)];
  return (
    examples.length > 1 ||
    examples.some((match) => !match[1].trim() || /[[\]]/.test(match[1])) ||
    /[{}]/.test(passage.replace(EXAMPLE, ''))
  );
};

/** The passage without its example. */
export const hideExample = (passage: string): string =>
  passage.replace(EXAMPLE, '');
