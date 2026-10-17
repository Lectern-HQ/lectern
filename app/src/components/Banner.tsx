import type { ReactNode } from "react";

import { Icon, type IconName } from "./Icons";

/** Props of {@link Banner}. */
interface Props {
  /** `warn` for problems the user can fix and `err` for ones they cannot (both alerts), `info`
   *  for results (a status). */
  tone: "warn" | "err" | "info";
  /** The icon before the title. */
  icon: IconName;
  /** The first line, in bold. */
  title: string;
  /** The explanation under the title. */
  children: ReactNode;
}

/** A message in the page, with an icon and a word so it never relies on color alone. */
export function Banner({ tone, icon, title, children }: Props) {
  return (
    <div className={tone === "info" ? "banner" : `banner banner-${tone}`} role={tone === "info" ? "status" : "alert"}>
      <Icon name={icon} />
      <div>
        <div className="banner-title">{title}</div>
        <div className="banner-body">{children}</div>
      </div>
    </div>
  );
}
