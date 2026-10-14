import type { ReactNode } from "react";

import { Icon, type IconName } from "./Icons";

/** Props of {@link Banner}. */
interface Props {
  /** `warn` for problems (an alert), `info` for results (a status). */
  tone: "warn" | "info";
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
    <div className={tone === "warn" ? "banner banner-warn" : "banner"} role={tone === "warn" ? "alert" : "status"}>
      <Icon name={icon} />
      <div>
        <div className="banner-title">{title}</div>
        <div className="banner-body">{children}</div>
      </div>
    </div>
  );
}
