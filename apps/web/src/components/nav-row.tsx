// nav-row.tsx: a row that leads somewhere: the entries of More, the Settings drill-down (SPEC Section 8.10), and the
// Family list. A link when it has an href, a button otherwise, with a chevron so the row reads as a way in.

// Rows sit in a NavList, which draws them as one card with rules between. An `external` row, a page outside Lantern,
// opens in a new tab and shows an arrow out instead.

"use client";

import { ArrowUpRightIcon, ChevronRightIcon } from "lucide-react";
import type { ComponentProps, MouseEvent, ReactNode } from "react";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { cn } from "@/lib/utils";

export interface NavRowProps {
  readonly children: ReactNode;
  readonly description?: ReactNode;
  /** An icon or avatar before the text. */
  readonly leading?: ReactNode;
  /** Where the row goes. The row is a link when set. */
  readonly href?: string;
  /** With `href`: called instead of following the link, so the app can move itself. */
  readonly onNavigate?: (href: string) => void;
  /**
   * With `href`: a page outside Lantern, opened in a new tab (in the phone app, the phone's browser), sending no
   * referrer, with an arrow out instead of the chevron. Say so in the row's words.
   */
  readonly external?: boolean;
  /** Without `href`: what the row does, given the press, whose `currentTarget` is the row. */
  readonly onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
  readonly className?: string;
}

/** A tappable row with a title, an optional description and leading glyph, and a chevron: shadcn's Item. */
export function NavRow({
  children,
  description,
  leading,
  href,
  onNavigate,
  external = false,
  onClick,
  className,
}: NavRowProps) {
  const inner = (
    <>
      {leading !== undefined && (
        <ItemMedia aria-hidden className="[&_svg:not([class*='size-'])]:size-4">
          {leading}
        </ItemMedia>
      )}
      <ItemContent>
        <ItemTitle className="text-sm font-semibold">{children}</ItemTitle>
        {description !== undefined && <ItemDescription>{description}</ItemDescription>}
      </ItemContent>
      <ItemActions>
        {external ? (
          <ArrowUpRightIcon aria-hidden className="size-4 text-text-muted" />
        ) : (
          <ChevronRightIcon aria-hidden className="size-4 text-text-muted" />
        )}
      </ItemActions>
    </>
  );
  const classes = cn("rounded-none hover:bg-muted", className);
  if (href !== undefined) {
    return (
      <Item
        className={classes}
        render={
          // eslint-disable-next-line jsx-a11y-x/anchor-has-content -- the component puts its children in the link
          <a
            href={href}
            data-slot="touch"
            {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
            onClick={(event: MouseEvent<HTMLAnchorElement>) => {
              if (onNavigate === undefined || event.metaKey || event.ctrlKey || event.shiftKey) {
                return;
              }
              event.preventDefault();
              onNavigate(href);
            }}
          />
        }
      >
        {inner}
      </Item>
    );
  }
  return (
    <Item
      className={cn(classes, "text-left")}
      render={<button type="button" data-slot="touch" onClick={onClick} />}
    >
      {inner}
    </Item>
  );
}

/** The rows' card: a `nav` (name it with `aria-label`) drawn as one bordered card with a rule between rows. */
export function NavList({ className, ...props }: ComponentProps<"nav">) {
  return (
    <nav
      className={cn(
        "flex flex-col divide-y divide-border overflow-hidden rounded-card border bg-card",
        className,
      )}
      {...props}
    />
  );
}
