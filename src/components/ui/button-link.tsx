import Link from "next/link";
import type { ComponentProps } from "react";
import { buttonStyles, type ButtonVariant } from "./button";

export interface ButtonLinkProps extends Omit<ComponentProps<typeof Link>, "className"> {
  variant?: ButtonVariant;
  className?: string;
}

/** A real navigation link that is styled like a Button. */
export function ButtonLink({ variant = "primary", className, ...rest }: ButtonLinkProps) {
  return <Link className={buttonStyles(variant, className)} {...rest} />;
}
