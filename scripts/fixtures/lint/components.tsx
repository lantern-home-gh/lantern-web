// components.tsx: components need a summary, but not @param or @returns tags.

/** Shows a member's name. */
export function MemberName({ name }: { name: string }): string {
  return name;
}

export function Undocumented({ name }: { name: string }): string {
  return name;
}
