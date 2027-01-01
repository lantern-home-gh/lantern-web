// member-avatar.tsx: a member's avatar: their photo, or their buddy, emoji, or initial on their accent colour. The
// colours come from the design tokens, so they follow the theme.

// Colour is never the only signal, so the glyph is always there.
"use client";

import {
  MEMBER_PALETTE_LIGHT,
  avatarInitialColor,
  type Buddy as BuddyId,
  type MemberColor,
} from "@app/shared";
import { useState } from "react";
import { Buddy } from "@/components/buddy";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { reportImageFailure } from "@/lib/image-reports";
import { useImageRetry } from "@/lib/image-retry";
import { useMediaSrc } from "@/lib/media-src";

export interface MemberAvatarProps {
  /** The member's name; its first character is the fallback glyph, and it names the avatar for screen readers. */
  readonly name: string;
  readonly color: MemberColor;
  /** A single emoji, shown instead of the initial when set. */
  readonly emoji?: string | null;
  /** Their photo avatar's thumbnail (PHO-1), shown over the emoji or initial, which stay as its fallback. */
  readonly photoUrl?: string | null;
  /** Their buddy (THM-3), shown after a photo and instead of the emoji or initial. */
  readonly buddy?: BuddyId | null;
  /** sm 24 px, default 32 px, lg 40 px (shadcn's Avatar sizes); 1.5 times that on the display. */
  readonly size?: "sm" | "default" | "lg";
  /**
   * Hidden from screen readers, for an avatar beside the member's visible name, which would otherwise be read twice
   * ("Alex Alex"). Off, the avatar is an image named for the member.
   */
  readonly decorative?: boolean;
  readonly className?: string;
}

/**
 * The photo in an avatar. Base UI draws it only once it has loaded, so until then, and if it fails, the fallback shows.
 *
 * @param props - The photo.
 * @param props.src - Its address, already through `useMediaSrc`.
 *
 * Side effects: a photo that fails is reported (`reportImageFailure`), and asks again as other images do
 * (`useImageRetry`).
 */
function AvatarPhoto({ src }: { readonly src: string }) {
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useImageRetry(failed ? src : null, () => {
    setAttempt((count) => count + 1);
  });
  return (
    <AvatarImage
      // Base UI asks for an address once, so another attempt takes a new element.
      key={attempt}
      src={src}
      alt=""
      className="object-cover"
      onLoadingStatusChange={(status) => {
        setFailed(status === "error");
        if (status === "error") void reportImageFailure(src);
      }}
    />
  );
}

/**
 * A member's circle: their photo when they have one, else their buddy, emoji, or initial on their accent, with a readable
 * glyph colour chosen per accent; the photo falls back to the rest while it loads or if it fails. It's an image named
 * for the member, unless `decorative`.
 */
export function MemberAvatar({
  name,
  color,
  emoji,
  photoUrl = null,
  buddy = null,
  size = "default",
  decorative = false,
  className,
}: MemberAvatarProps) {
  const media = useMediaSrc();
  // Accents are the same in both themes (design-tokens.ts), so the light swatch decides the glyph colour.
  const glyph = avatarInitialColor(MEMBER_PALETTE_LIGHT[color]);
  // The first code point, so an emoji or a non-BMP letter at the start of a name isn't cut in half.
  const first = name.trim().codePointAt(0);
  const initial = first === undefined ? "?" : String.fromCodePoint(first).toUpperCase();
  return (
    <Avatar
      size={size}
      className={className}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : name}
      aria-hidden={decorative ? true : undefined}
      data-member-color={color}
    >
      {photoUrl !== null && <AvatarPhoto src={media(photoUrl)} />}
      <AvatarFallback
        style={{ backgroundColor: `var(--member-${color}-accent)`, color: glyph }}
        // Emoji carry their own colours; the initial uses the computed one.
        className={emoji ? "text-[1.15em]" : undefined}
        aria-hidden
      >
        {buddy === null ? (
          (emoji ?? initial)
        ) : (
          <Buddy buddy={buddy} color={color} className="size-full" />
        )}
      </AvatarFallback>
    </Avatar>
  );
}
