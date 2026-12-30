import type { ReactNode } from "react";
export interface PageHeaderProps {
  title: string;
  description?: string;
  eyebrow?: string;
  children?: ReactNode;
}
export function PageHeader({ title, description, eyebrow, children }: PageHeaderProps) {
  return (
    <header className="page-heading">
      <div>
        {eyebrow && <p className="overline">{eyebrow}</p>}
        <h1>{title}</h1>
        {description && <p className="intro">{description}</p>}
      </div>
      {children}
    </header>
  );
}
